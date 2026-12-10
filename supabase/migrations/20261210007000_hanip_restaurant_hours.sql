begin;

create table private.hanip_restaurant_hours (
    restaurant_id bigint not null references public.restaurants(id) on delete cascade,
    season text not null check (season in ('semester', 'vacation')),
    weekday integer not null check (weekday between 0 and 6),
    slot_no integer not null check (slot_no between 1 and 8),
    opens_at time(0) not null,
    closes_at time(0) not null,
    closes_next_day boolean not null,
    primary key (restaurant_id, season, weekday, slot_no),
    check (opens_at < time '24:00' and closes_at < time '24:00'
        and case when closes_next_day then closes_at < opens_at else closes_at > opens_at end)
);

create table private.hanip_restaurant_day_overrides (
    restaurant_id bigint not null references public.restaurants(id) on delete cascade,
    service_date date not null,
    is_closed boolean not null,
    opens_at time(0),
    closes_at time(0),
    closes_next_day boolean not null default false,
    primary key (restaurant_id, service_date),
    check (case when is_closed then opens_at is null and closes_at is null and not closes_next_day
        else opens_at is not null and closes_at is not null and opens_at < time '24:00' and closes_at < time '24:00'
        and case when closes_next_day then closes_at < opens_at else closes_at > opens_at end end)
);

create table private.hanip_service_seasons (
    start_date date primary key,
    end_date date not null check (end_date >= start_date),
    season text not null check (season in ('semester', 'vacation')),
    exclude using gist (daterange(start_date, end_date, '[]') with &&)
);

create table private.hanip_hours_history (
    id bigint generated always as identity primary key,
    restaurant_id bigint references public.restaurants(id) on delete set null,
    actor_id uuid references auth.users(id) on delete set null,
    operation text not null,
    value jsonb not null,
    changed_at timestamptz not null default clock_timestamp()
);

alter table public.restaurants add column hanip_hours_verified_at timestamptz;
grant select (hanip_hours_verified_at) on public.restaurants to anon, authenticated;

alter table private.hanip_restaurant_hours enable row level security;
alter table private.hanip_restaurant_day_overrides enable row level security;
alter table private.hanip_service_seasons enable row level security;
alter table private.hanip_hours_history enable row level security;
revoke all on private.hanip_restaurant_hours, private.hanip_restaurant_day_overrides,
    private.hanip_service_seasons, private.hanip_hours_history from public, anon, authenticated;

create function public.hanip_hours_catalog()
returns jsonb language sql stable security definer set search_path = pg_catalog as $$
    select jsonb_build_object(
        'slots', (select coalesce(jsonb_agg(to_jsonb(h) order by h.restaurant_id, h.season, h.weekday, h.slot_no), '[]')
            from private.hanip_restaurant_hours h),
        'overrides', (select coalesce(jsonb_agg(to_jsonb(o) order by o.restaurant_id, o.service_date), '[]')
            from private.hanip_restaurant_day_overrides o where o.service_date >= (now() at time zone 'Asia/Seoul')::date - 1),
        'seasons', (select coalesce(jsonb_agg(to_jsonb(s) order by s.start_date), '[]')
            from private.hanip_service_seasons s)
    );
$$;

create function public.hanip_replace_hours(p_restaurant_id bigint, p_season text, p_slots jsonb, p_expected timestamptz)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_manager(p_restaurant_id);
    current_version timestamptz;
begin
    if p_season not in ('semester', 'vacation') or p_season is null
        or jsonb_typeof(p_slots) is distinct from 'array' or jsonb_array_length(p_slots) > 56 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;

    select hanip_hours_verified_at into current_version from public.restaurants where id = p_restaurant_id for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    if current_version is distinct from p_expected then raise sqlstate 'PT409' using message = 'STALE_WRITE'; end if;

    delete from private.hanip_restaurant_hours where restaurant_id = p_restaurant_id and season = p_season;
    insert into private.hanip_restaurant_hours
    select p_restaurant_id, p_season, s.weekday, s.slot_no, s.opens_at, s.closes_at, s.closes_next_day
    from jsonb_to_recordset(p_slots) as s(weekday integer, slot_no integer, opens_at time, closes_at time, closes_next_day boolean);

    if exists (
        with ranges as (
            select weekday, slot_no, extract(epoch from opens_at)::int + weekday * 86400 as starts,
                extract(epoch from closes_at)::int + (weekday + closes_next_day::int) * 86400 as ends
            from private.hanip_restaurant_hours where restaurant_id = p_restaurant_id and season = p_season
        )
        select 1 from ranges a join ranges b on (a.weekday, a.slot_no) <> (b.weekday, b.slot_no)
        cross join (values (-604800), (0), (604800)) shifts(delta)
        where int4range(a.starts, a.ends) && int4range(b.starts + delta, b.ends + delta)
    ) then raise sqlstate 'PT422' using message = 'OVERLAPPING_HOURS'; end if;

    update public.restaurants set hanip_hours_verified_at = clock_timestamp() where id = p_restaurant_id;
    insert into private.hanip_hours_history(restaurant_id, actor_id, operation, value)
    values (p_restaurant_id, caller, 'replace_hours', jsonb_build_object('season', p_season, 'slots', p_slots));
exception when unique_violation or invalid_datetime_format or datetime_field_overflow then
    raise sqlstate 'PT422' using message = 'INVALID_INPUT';
end;
$$;

create function public.hanip_change_day_override(p_restaurant_id bigint, p_service_date date, p_override jsonb, p_expected timestamptz)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_manager(p_restaurant_id);
    current_version timestamptz;
begin
    select hanip_hours_verified_at into current_version from public.restaurants where id = p_restaurant_id for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    if current_version is distinct from p_expected then raise sqlstate 'PT409' using message = 'STALE_WRITE'; end if;
    if p_service_date is null then raise sqlstate 'PT422' using message = 'INVALID_INPUT'; end if;

    if p_override is null then
        delete from private.hanip_restaurant_day_overrides where restaurant_id = p_restaurant_id and service_date = p_service_date;
    else
        insert into private.hanip_restaurant_day_overrides
        select p_restaurant_id, p_service_date, s.is_closed, s.opens_at, s.closes_at, s.closes_next_day
        from jsonb_to_record(p_override) as s(is_closed boolean, opens_at time, closes_at time, closes_next_day boolean)
        on conflict (restaurant_id, service_date) do update set is_closed = excluded.is_closed,
            opens_at = excluded.opens_at, closes_at = excluded.closes_at, closes_next_day = excluded.closes_next_day;
    end if;
    update public.restaurants set hanip_hours_verified_at = clock_timestamp() where id = p_restaurant_id;
    insert into private.hanip_hours_history(restaurant_id, actor_id, operation, value)
    values (p_restaurant_id, caller, 'change_override', jsonb_build_object('service_date', p_service_date, 'override', p_override));
exception when invalid_datetime_format or datetime_field_overflow then
    raise sqlstate 'PT422' using message = 'INVALID_INPUT';
end;
$$;

create function public.hanip_replace_service_seasons(p_periods jsonb)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
begin
    if not coalesce(private.is_server_admin(), false) then raise sqlstate 'PT403' using message = 'FORBIDDEN'; end if;
    if jsonb_typeof(p_periods) is distinct from 'array' or jsonb_array_length(p_periods) > 100 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    lock table private.hanip_service_seasons in share row exclusive mode;
    delete from private.hanip_service_seasons;
    insert into private.hanip_service_seasons
    select s.start_date, s.end_date, s.season from jsonb_to_recordset(p_periods) as s(start_date date, end_date date, season text);
    insert into private.hanip_hours_history(actor_id, operation, value) values (caller, 'replace_seasons', p_periods);
exception when exclusion_violation or unique_violation or invalid_datetime_format or datetime_field_overflow then
    raise sqlstate 'PT422' using message = 'INVALID_INPUT';
end;
$$;

revoke all on function public.hanip_hours_catalog() from public, anon, authenticated;
grant execute on function public.hanip_hours_catalog() to anon, authenticated;
revoke all on function public.hanip_replace_hours(bigint,text,jsonb,timestamptz),
    public.hanip_change_day_override(bigint,date,jsonb,timestamptz), public.hanip_replace_service_seasons(jsonb) from public, anon, authenticated;
grant execute on function public.hanip_replace_hours(bigint,text,jsonb,timestamptz),
    public.hanip_change_day_override(bigint,date,jsonb,timestamptz), public.hanip_replace_service_seasons(jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
