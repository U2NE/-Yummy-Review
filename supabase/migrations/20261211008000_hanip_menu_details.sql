begin;

create table private.hanip_menu_details (
    menu_id bigint primary key references public.menus(id) on delete cascade,
    spiciness smallint check (spiciness between 0 and 3),
    saltiness smallint check (saltiness between 0 and 3),
    oiliness smallint check (oiliness between 0 and 3),
    solo_order boolean,
    small_portion boolean,
    components text[] not null default '{}',
    season_start date,
    season_end date,
    check ((season_start is null and season_end is null)
        or (season_start is not null and season_end is not null and season_start <= season_end)),
    check (cardinality(components) <= 15 and array_position(components,null) is null)
);
alter table private.hanip_menu_details enable row level security;
revoke all on private.hanip_menu_details from public, anon, authenticated, service_role;

create view public.hanip_menu_details with (security_barrier = true) as
    select d.menu_id,d.spiciness,d.saltiness,d.oiliness,d.solo_order,d.small_portion,d.components,d.season_start,d.season_end
    from private.hanip_menu_details d join public.menus m on m.id=d.menu_id where private.hanip_menu_is_public(m.id,m.active);
revoke all on public.hanip_menu_details from public, anon, authenticated, service_role;
grant select on public.hanip_menu_details to anon, authenticated;

create function public.hanip_managed_menu_details(p_restaurant_id bigint,p_after_id bigint)
returns setof public.hanip_menu_details language plpgsql stable security definer set search_path = pg_catalog as $$
begin
    perform private.hanip_require_manager(p_restaurant_id);
    return query select d.* from private.hanip_menu_details d join public.menus m on m.id=d.menu_id
    where m.restaurant_id=p_restaurant_id and m.id>coalesce(p_after_id,0) order by m.id limit 100;
end;
$$;

create function public.hanip_save_menu_details(
    p_restaurant_id bigint,p_menu_id bigint,p_expected_updated_at timestamptz,
    p_name text,p_price integer,p_sale_status text,p_soldout_today boolean,p_category text,
    p_set_type boolean,p_menu_type_id bigint,p_set_portion boolean,p_portion text,p_set_photo boolean,p_photo_id uuid,
    p_details jsonb
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    saved jsonb;
    details private.hanip_menu_details;
begin
    if p_details is not null then
        select * into details from jsonb_populate_record(null::private.hanip_menu_details,p_details);
        if exists (select 1 from unnest(details.components) name where char_length(trim(name)) not between 1 and 100)
           or (p_sale_status='seasonal' and (details.season_start is null or details.season_end is null))
           or (p_sale_status<>'seasonal' and (details.season_start is not null or details.season_end is not null)) then
            raise sqlstate 'PT422' using message = 'INVALID_INPUT';
        end if;
    elsif p_sale_status='seasonal' then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    saved := public.hanip_managed_menu_save_photo(p_restaurant_id,p_menu_id,p_expected_updated_at,
        p_name,p_price,case when p_sale_status='seasonal' then 'on_sale' else p_sale_status end,
        p_soldout_today,p_category,p_set_type,p_menu_type_id,p_set_portion,p_portion,p_set_photo,p_photo_id);
    if p_details is not null then
        insert into private.hanip_menu_details(menu_id,spiciness,saltiness,oiliness,solo_order,small_portion,components,season_start,season_end)
        values ((saved->>'id')::bigint,details.spiciness,details.saltiness,details.oiliness,details.solo_order,details.small_portion,
            coalesce(details.components,'{}'),details.season_start,details.season_end)
        on conflict (menu_id) do update set spiciness=excluded.spiciness,saltiness=excluded.saltiness,
            oiliness=excluded.oiliness,solo_order=excluded.solo_order,small_portion=excluded.small_portion,
            components=excluded.components,season_start=excluded.season_start,season_end=excluded.season_end;
    end if;
    return saved;
end;
$$;

create or replace function private.hanip_guard_closed_restaurant_review()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare
    target_restaurant bigint := new.restaurant_id;
    service_date date := (now() at time zone 'Asia/Seoul')::date;
begin
    if target_restaurant is null then
        select restaurant_id into target_restaurant from public.menus where id = new.menu_id and active for share;
        if exists (select 1 from private.hanip_menu_details d where d.menu_id=new.menu_id and d.season_start is not null
            and service_date not between d.season_start and d.season_end) then
            raise sqlstate 'PT409' using message = 'TARGET_NOT_REVIEWABLE';
        end if;
    end if;
    perform 1 from public.restaurants where id = target_restaurant and hanip_closed_at is null for share;
    if not found then raise sqlstate 'PT409' using message = 'TARGET_NOT_REVIEWABLE'; end if;
    return new;
end;
$$;

revoke all on function public.hanip_managed_menu_details(bigint,bigint),
    public.hanip_save_menu_details(bigint,bigint,timestamptz,text,integer,text,boolean,text,boolean,bigint,boolean,text,boolean,uuid,jsonb)
    from public, anon, authenticated, service_role;
grant execute on function public.hanip_managed_menu_details(bigint,bigint),
    public.hanip_save_menu_details(bigint,bigint,timestamptz,text,integer,text,boolean,text,boolean,bigint,boolean,text,boolean,uuid,jsonb)
    to authenticated;

notify pgrst, 'reload schema';
commit;
