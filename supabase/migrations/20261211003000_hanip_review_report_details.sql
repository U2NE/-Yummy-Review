begin;

create index hanip_review_author_timeline on private.hanip_reviews (author_id, created_at desc, id desc)
where deleted_at is null and content_purged_at is null and moderation_status = 'published';

create function public.hanip_review_report_detail(p_review_id bigint)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    target private.hanip_reviews;
    restaurant_id bigint;
    menu_name text;
    restaurant_name text;
    reports jsonb;
    nearby_reviews jsonb;
    author_reviews jsonb;
    history jsonb;
begin
    perform private.hanip_require_author(false);
    if not coalesce(private.is_server_admin(), false) then raise sqlstate 'PT403' using message = 'ADMIN_REQUIRED'; end if;

    select r.* into target from private.hanip_reviews r where r.id = p_review_id;
    if not found or not exists (select 1 from private.hanip_review_reports p where p.review_id = p_review_id) then
        raise sqlstate 'PT404' using message = 'NOT_FOUND';
    end if;

    if target.menu_id is null then
        restaurant_id := target.restaurant_id;
    else
        select m.restaurant_id, m.name into restaurant_id, menu_name
        from public.menus m where m.id = target.menu_id;
    end if;
    select r.name into restaurant_name from public.restaurants r where r.id = restaurant_id;

    select coalesce(jsonb_agg(jsonb_build_object(
        'id', p.id::text, 'reason_code', p.reason_code, 'detail', p.detail, 'created_at', p.created_at,
        'outcome', p.outcome, 'resolved_at', p.resolved_at
    ) order by p.created_at desc, p.id desc), '[]'::jsonb) into reports
    from (select * from private.hanip_review_reports r where r.review_id = p_review_id
        order by r.created_at desc, r.id desc limit 100) p;

    with visible as not materialized (
        select r.* from private.hanip_reviews r
        where r.deleted_at is null and r.content_purged_at is null and r.moderation_status = 'published'
          and ((target.menu_id is not null and r.menu_id = target.menu_id)
            or (target.restaurant_id is not null and r.restaurant_id = target.restaurant_id))
    ), surrounding as (
        (select r.* from visible r where (r.created_at, r.id) < (target.created_at, target.id)
            order by r.created_at desc, r.id desc limit 3)
        union all
        (select r.* from visible r where (r.created_at, r.id) > (target.created_at, target.id)
            order by r.created_at, r.id limit 3)
    )
    select coalesce(jsonb_agg(private.hanip_review_json(r) order by r.created_at desc, r.id desc), '[]'::jsonb)
    into nearby_reviews from surrounding r;

    select coalesce(jsonb_agg(private.hanip_review_json(r) order by r.created_at desc, r.id desc), '[]'::jsonb)
    into author_reviews from (
        select r.* from private.hanip_reviews r
        where r.author_id = target.author_id and (r.created_at, r.id) < (target.created_at, target.id)
          and r.deleted_at is null and r.content_purged_at is null and r.moderation_status = 'published'
        order by r.created_at desc, r.id desc limit 5
    ) r;

    select coalesce(jsonb_agg(jsonb_build_object(
        'action', e.action, 'reason', e.reason, 'created_at', e.created_at,
        'actor_name', case when e.actor_id is null then null else coalesce(p.display_name, '서비스 관리자') end
    ) order by e.created_at desc, e.id desc), '[]'::jsonb)
    into history from (
        select * from private.hanip_review_moderation_events l where l.review_id = p_review_id
        order by l.created_at desc, l.id desc limit 30
    ) e left join public.profiles p on p.user_id = e.actor_id;

    return jsonb_build_object(
        'review', private.hanip_review_json(target), 'restaurant_id', restaurant_id::text,
        'restaurant_name', restaurant_name, 'menu_name', menu_name,
        'reports', reports, 'nearby_reviews', nearby_reviews, 'author_reviews', author_reviews, 'history', history
    );
end;
$$;
revoke all on function public.hanip_review_report_detail(bigint) from public, anon, authenticated, service_role;
grant execute on function public.hanip_review_report_detail(bigint) to authenticated;

create function public.hanip_my_report_outcomes(p_limit integer, p_offset integer)
returns table (id text, review_id text, reason_code text, created_at timestamptz,
    outcome text, outcome_reason text, resolved_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid := auth.uid();
begin
    if caller is null then raise sqlstate 'PT401' using message = 'AUTH_REQUIRED'; end if;
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    return query select r.id::text, r.review_id::text, r.reason_code, r.created_at, r.outcome, decision.reason, r.resolved_at
    from private.hanip_review_reports r
    left join lateral (
        select e.reason from private.hanip_review_moderation_events e
        where e.review_id = r.review_id and e.action = r.outcome and e.created_at >= r.resolved_at
        order by e.created_at, e.id limit 1
    ) decision on true
    where r.reporter_id = caller
    order by r.created_at desc, r.id desc limit p_limit offset p_offset;
end;
$$;
revoke all on function public.hanip_my_report_outcomes(integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.hanip_my_report_outcomes(integer, integer) to authenticated;

create or replace function private.hanip_review_json(r private.hanip_reviews)
returns jsonb language sql stable security definer set search_path = pg_catalog as $$
    select jsonb_build_object(
        'id', r.id::text, 'menu_id', r.menu_id::text, 'overall_score', r.overall_score,
        'restaurant_id', r.restaurant_id::text, 'restaurant_scores', r.restaurant_scores,
        'review_type', case when r.menu_id is null then 'restaurant' else 'menu' end,
        'reply', (select jsonb_build_object('review_id', p.review_id::text, 'body', p.body, 'created_at', p.created_at, 'updated_at', p.updated_at)
            from private.hanip_owner_replies p where p.review_id = r.id and r.deleted_at is null and r.moderation_status = 'published'),
        'taste_score', r.taste_score, 'value_score', r.value_score, 'portion_score', r.portion_score,
        'comment', r.comment, 'sponsored', r.sponsored, 'price_at_write', r.price_at_write,
        'nickname', coalesce((select p.display_name from public.profiles p where p.user_id = r.author_id), '회원'),
        'owned_by_me', coalesce(r.author_id = auth.uid(), false), 'is_edited', r.is_edited,
        'created_at', r.created_at, 'updated_at', r.updated_at, 'deleted_at', r.deleted_at,
        'moderation_status', r.moderation_status,
        'decision_reason', case when r.author_id = auth.uid() then (
            select e.reason from private.hanip_review_moderation_events e
            where e.review_id = r.id and e.action <> 'temp_hide'
            order by e.created_at desc, e.id desc limit 1
        ) end,
        'restorable_until', case when r.moderation_status <> 'removed' then r.deleted_at + interval '14 days' end
    );
$$;

notify pgrst, 'reload schema';
commit;
