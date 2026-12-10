begin;

alter table private.hanip_reviews add column moderation_status text not null default 'published'
    check (moderation_status in ('published', 'temp_hidden', 'hidden', 'removed'));

create table private.hanip_review_reports (
    id bigint generated always as identity primary key,
    review_id bigint not null references private.hanip_reviews(id) on delete cascade,
    reporter_id uuid references auth.users(id) on delete set null,
    reason_code text not null check (reason_code in ('abuse', 'privacy', 'promotion', 'false_info', 'other')),
    detail text check (char_length(detail) <= 500),
    created_at timestamptz not null default clock_timestamp(),
    outcome text check (outcome in ('keep', 'hide', 'remove')),
    resolved_at timestamptz,
    check ((outcome is null) = (resolved_at is null))
);

create unique index hanip_review_reports_open_unique on private.hanip_review_reports (review_id, reporter_id) where outcome is null;
create index hanip_review_reports_reporter_recent on private.hanip_review_reports (reporter_id, created_at desc);

create table private.hanip_review_moderation_events (
    id bigint generated always as identity primary key,
    review_id bigint not null references private.hanip_reviews(id) on delete cascade,
    actor_id uuid references auth.users(id) on delete set null,
    action text not null check (action in ('temp_hide','keep','hide','remove')),
    reason text not null check (char_length(trim(reason)) between 1 and 500),
    created_at timestamptz not null default clock_timestamp()
);

alter table private.hanip_review_reports enable row level security;
alter table private.hanip_review_moderation_events enable row level security;
revoke all on private.hanip_review_reports, private.hanip_review_moderation_events from public, anon, authenticated, service_role;

create or replace function private.hanip_review_json(r private.hanip_reviews)
returns jsonb language sql stable security definer set search_path = pg_catalog as $$
    select jsonb_build_object(
        'id', r.id::text, 'menu_id', r.menu_id::text, 'overall_score', r.overall_score,
        'taste_score', r.taste_score, 'value_score', r.value_score, 'portion_score', r.portion_score,
        'comment', r.comment, 'sponsored', r.sponsored, 'price_at_write', r.price_at_write,
        'nickname', coalesce((select p.display_name from public.profiles p where p.user_id = r.author_id), '회원'),
        'owned_by_me', coalesce(r.author_id = auth.uid(), false), 'is_edited', r.is_edited,
        'created_at', r.created_at, 'updated_at', r.updated_at, 'deleted_at', r.deleted_at,
        'moderation_status', r.moderation_status,
        'restorable_until', case when r.moderation_status <> 'removed' then r.deleted_at + interval '14 days' end
    );
$$;

create or replace function public.hanip_menu_ratings(p_menu_ids bigint[])
returns table (
    menu_id text, review_count bigint, rater_count bigint,
    rating numeric, taste_rating numeric, value_rating numeric, portion_rating numeric
) language sql stable security definer set search_path = pg_catalog as $$
    with requested as (
        select id from public.menus where active and id = any(p_menu_ids) and cardinality(p_menu_ids) <= 100
    ), latest as (
        select distinct on (r.menu_id, r.author_id) r.*
        from private.hanip_reviews r join requested m on m.id = r.menu_id
        order by r.menu_id, r.author_id, r.created_at desc, r.id desc
    ), eligible as (
        select * from latest where deleted_at is null and moderation_status = 'published'
    ), counts as (
        select r.menu_id, count(*) as total
        from private.hanip_reviews r join requested m on m.id = r.menu_id
        where r.deleted_at is null and r.moderation_status = 'published' group by r.menu_id
    )
    select m.id::text, coalesce(c.total, 0), count(e.id),
        case when count(e.id) >= 3 then round(avg(e.overall_score), 1) end,
        case when count(e.taste_score) >= 3 then round(avg(e.taste_score), 1) end,
        case when count(e.value_score) >= 3 then round(avg(e.value_score), 1) end,
        case when count(e.portion_score) >= 3 then round(avg(e.portion_score), 1) end
    from requested m left join eligible e on e.menu_id = m.id left join counts c on c.menu_id = m.id
    group by m.id, c.total;
$$;

create or replace function public.hanip_menu_reviews(p_menu_id bigint, p_limit integer, p_offset integer, p_mine boolean default false)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid;
    total bigint;
    items jsonb;
begin
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    if p_mine then
        caller := auth.uid();
        if caller is null then raise sqlstate 'PT401' using message = 'AUTH_REQUIRED'; end if;
    elsif not exists (select 1 from public.menus where id = p_menu_id and active) then
        raise sqlstate 'PT404' using message = 'NOT_FOUND';
    end if;
    with visible as (
        select r.* from private.hanip_reviews r
        where (p_mine and r.author_id = caller and r.content_purged_at is null) or
              (not p_mine and r.menu_id = p_menu_id and r.deleted_at is null and r.moderation_status = 'published')
    )
    select (select count(*) from visible),
        coalesce((select jsonb_agg(private.hanip_review_json(r) order by r.created_at desc, r.id desc)
                  from (select * from visible order by created_at desc, id desc limit p_limit offset p_offset) r), '[]'::jsonb)
    into total, items;
    return jsonb_build_object('items', items, 'total', total);
end;
$$;

create function private.hanip_guard_moderated_review_edit()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
    if old.moderation_status = 'removed' and old.deleted_at is not null and new.deleted_at is null then
        raise sqlstate 'PT409' using message = 'RESTORE_BLOCKED';
    end if;
    if old.moderation_status <> 'published' and new.content_purged_at is null then
        raise sqlstate 'PT409' using message = 'REVIEW_UNDER_MODERATION';
    end if;
    return new;
end;
$$;

revoke all on function private.hanip_guard_moderated_review_edit() from public, anon, authenticated, service_role;
create trigger hanip_guard_moderated_review_edit before update of overall_score, taste_score, value_score, portion_score, comment, sponsored
    on private.hanip_reviews for each row execute function private.hanip_guard_moderated_review_edit();
create trigger hanip_guard_moderated_review_restore before update of deleted_at
    on private.hanip_reviews for each row
    when (old.moderation_status = 'removed' and old.deleted_at is not null and new.deleted_at is null)
    execute function private.hanip_guard_moderated_review_edit();

create function public.hanip_report_review(p_review_id bigint, p_reason_code text, p_detail text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    target private.hanip_reviews;
    report_id bigint;
begin
    select * into target from private.hanip_reviews where id = p_review_id for update;
    if not found or target.deleted_at is not null
        or not exists (select 1 from public.menus where id = target.menu_id and active) then
        raise sqlstate 'PT404' using message = 'NOT_FOUND';
    end if;
    if caller = target.author_id then raise sqlstate 'PT403' using message = 'REPORT_OWN_REVIEW'; end if;
    if exists (select 1 from private.hanip_review_reports where review_id = p_review_id and reporter_id = caller and outcome is null) then
        raise sqlstate 'PT409' using message = 'DUPLICATE_REPORT';
    end if;
    if target.moderation_status <> 'published' then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    if p_reason_code is null or p_reason_code not in ('abuse', 'privacy', 'promotion', 'false_info', 'other')
        or char_length(p_detail) > 500 then raise sqlstate 'PT422' using message = 'INVALID_INPUT'; end if;

    insert into private.hanip_review_reports (review_id, reporter_id, reason_code, detail)
    values (p_review_id, caller, p_reason_code, nullif(trim(p_detail), '')) returning id into report_id;
    if (select count(distinct reporter_id) from private.hanip_review_reports where review_id = p_review_id and outcome is null) >= 3 then
        update private.hanip_reviews set moderation_status = 'temp_hidden', updated_at = clock_timestamp() where id = p_review_id;
        insert into private.hanip_review_moderation_events (review_id, action, reason)
        values (p_review_id, 'temp_hide', '서로 다른 회원 3명의 신고');
    end if;
    return jsonb_build_object('id', report_id::text);
end;
$$;

create function public.hanip_my_reports(p_limit integer, p_offset integer)
returns table (id text, review_id text, reason_code text, created_at timestamptz, outcome text)
language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid := auth.uid();
begin
    if caller is null then raise sqlstate 'PT401' using message = 'AUTH_REQUIRED'; end if;
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    return query select r.id::text, r.review_id::text, r.reason_code, r.created_at, r.outcome
    from private.hanip_review_reports r where r.reporter_id = caller
    order by r.created_at desc, r.id desc limit p_limit offset p_offset;
end;
$$;

create function public.hanip_report_queue(p_limit integer, p_offset integer)
returns table (review_id text, review jsonb, reports jsonb)
language plpgsql stable security definer set search_path = pg_catalog as $$
begin
    if auth.uid() is null then raise sqlstate 'PT401' using message = 'AUTH_REQUIRED'; end if;
    if not coalesce(private.is_server_admin(), false) then raise sqlstate 'PT403' using message = 'ADMIN_REQUIRED'; end if;
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    return query
    with open_reports as (
        select p.review_id, min(p.created_at) as first_report,
            jsonb_agg(jsonb_build_object('id', p.id::text, 'reason_code', p.reason_code,
                'detail', p.detail, 'created_at', p.created_at) order by p.created_at, p.id) as entries
        from private.hanip_review_reports p where p.outcome is null group by p.review_id
    )
    select r.id::text, private.hanip_review_json(r), o.entries
    from private.hanip_reviews r join open_reports o on o.review_id = r.id
    order by (r.moderation_status = 'temp_hidden') desc, o.first_report, r.id limit p_limit offset p_offset;
end;
$$;

create function public.hanip_moderate_review(p_review_id bigint, p_action text, p_reason text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    target private.hanip_reviews;
begin
    if not coalesce(private.is_server_admin(), false) then raise sqlstate 'PT403' using message = 'ADMIN_REQUIRED'; end if;
    if p_action is null or p_action not in ('keep', 'hide', 'remove') or p_reason is null
        or char_length(trim(p_reason)) not between 1 and 500 then raise sqlstate 'PT422' using message = 'INVALID_INPUT'; end if;

    select * into target from private.hanip_reviews where id = p_review_id for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    if not exists (select 1 from private.hanip_review_reports where review_id = p_review_id and outcome is null) then
        raise sqlstate 'PT409' using message = 'ALREADY_PROCESSED';
    end if;
    update private.hanip_reviews set moderation_status = case p_action when 'keep' then 'published' when 'hide' then 'hidden' else 'removed' end,
        updated_at = clock_timestamp() where id = p_review_id returning * into target;
    update private.hanip_review_reports set outcome = p_action, resolved_at = clock_timestamp()
    where review_id = p_review_id and outcome is null;
    insert into private.hanip_review_moderation_events (review_id, actor_id, action, reason)
    values (p_review_id, caller, p_action, trim(p_reason));
    return private.hanip_review_json(target);
end;
$$;

revoke all on function public.hanip_report_review(bigint, text, text), public.hanip_my_reports(integer, integer),
    public.hanip_report_queue(integer, integer), public.hanip_moderate_review(bigint, text, text)
    from public, anon, authenticated, service_role;
grant execute on function public.hanip_report_review(bigint, text, text), public.hanip_my_reports(integer, integer),
    public.hanip_report_queue(integer, integer), public.hanip_moderate_review(bigint, text, text) to authenticated;

notify pgrst, 'reload schema';
commit;
