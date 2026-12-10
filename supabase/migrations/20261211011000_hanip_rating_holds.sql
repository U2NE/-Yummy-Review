begin;

create table private.hanip_review_rating_holds (
    review_id bigint primary key references private.hanip_reviews(id) on delete cascade,
    actor_id uuid references auth.users(id) on delete set null,
    reason text not null check (char_length(reason) between 1 and 500),
    held_at timestamptz not null default clock_timestamp()
);
create table private.hanip_rating_hold_events (
    id bigint generated always as identity primary key,
    review_id bigint not null references private.hanip_reviews(id) on delete cascade,
    actor_id uuid references auth.users(id) on delete set null,
    hold boolean not null,
    reason text not null check (char_length(reason) between 1 and 500),
    created_at timestamptz not null default clock_timestamp()
);
alter table private.hanip_review_rating_holds enable row level security;
alter table private.hanip_rating_hold_events enable row level security;
revoke all on private.hanip_review_rating_holds,private.hanip_rating_hold_events from public,anon,authenticated,service_role;

create function public.hanip_set_rating_hold(p_review_id bigint,p_hold boolean,p_reason text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    target private.hanip_reviews;
    changed boolean;
begin
    if not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_hold is null or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    select * into target from private.hanip_reviews where id=p_review_id for update;
    if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
    if p_hold then
        if target.deleted_at is not null or target.moderation_status<>'published' then
            raise sqlstate 'PT409' using message='TARGET_NOT_REVIEWABLE';
        end if;
        insert into private.hanip_review_rating_holds(review_id,actor_id,reason) values(p_review_id,caller,trim(p_reason))
        on conflict do nothing;
        changed := found;
    else
        delete from private.hanip_review_rating_holds where review_id=p_review_id;
        changed := found;
    end if;
    if changed then
        insert into private.hanip_rating_hold_events(review_id,actor_id,hold,reason)
        values(p_review_id,caller,p_hold,trim(p_reason));
    end if;
    return private.hanip_review_json(target);
end;
$$;

create function public.hanip_rating_hold_queue(p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
begin
    perform private.hanip_require_author(false);
    if not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    return (
        select jsonb_build_object('total',(select count(*) from private.hanip_review_rating_holds),'items',coalesce(jsonb_agg(
            jsonb_build_object('review',private.hanip_review_json(r),'reason',h.reason,'held_at',h.held_at,
                'due_at',h.held_at+interval '24 hours','overdue',h.held_at+interval '24 hours' <= now())
            order by h.held_at,h.review_id
        ),'[]'::jsonb))
        from (select * from private.hanip_review_rating_holds order by held_at,review_id limit p_limit offset p_offset) h
        join private.hanip_reviews r on r.id=h.review_id
    );
end;
$$;
revoke all on function public.hanip_set_rating_hold(bigint,boolean,text),public.hanip_rating_hold_queue(integer,integer)
    from public,anon,authenticated,service_role;
grant execute on function public.hanip_set_rating_hold(bigint,boolean,text),public.hanip_rating_hold_queue(integer,integer)
    to authenticated;

create or replace function public.hanip_menu_ratings(p_menu_ids bigint[])
returns table (
    menu_id text, review_count bigint, rater_count bigint,
    rating numeric, taste_rating numeric, value_rating numeric, portion_rating numeric
) language sql stable security definer set search_path = pg_catalog as $$
    with requested as (
        select m.id from public.menus m where private.hanip_menu_is_public(m.id, m.active) and m.id = any(p_menu_ids) and cardinality(p_menu_ids) <= 100
    ), latest as (
        select distinct on (r.menu_id, r.author_id) r.*
        from private.hanip_reviews r join requested m on m.id = r.menu_id
        order by r.menu_id, r.author_id, r.created_at desc, r.id desc
    ), eligible as (
        select * from latest r where r.deleted_at is null and r.moderation_status = 'published'
          and not exists (select 1 from private.hanip_review_rating_holds h where h.review_id=r.id)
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


create or replace function public.hanip_restaurant_ratings(p_ids bigint[])
returns table (restaurant_id text, review_count bigint, rater_count bigint, rating numeric, items jsonb)
language sql stable security definer set search_path = pg_catalog as $$
    with requested as (
        select id from public.restaurants where id = any(p_ids) and cardinality(p_ids) <= 100
    ), latest as (
        select distinct on (r.restaurant_id, r.author_id) r.*
        from private.hanip_reviews r join requested rq on rq.id = r.restaurant_id
        order by r.restaurant_id, r.author_id, r.created_at desc, r.id desc
    ), eligible as (
        select * from latest r where r.deleted_at is null and r.moderation_status = 'published'
          and not exists (select 1 from private.hanip_review_rating_holds h where h.review_id=r.id)
    ), counts as (
        select r.restaurant_id, count(*) as total
        from private.hanip_reviews r join requested rq on rq.id = r.restaurant_id
        where r.deleted_at is null and r.moderation_status = 'published' group by r.restaurant_id
    ), ratings as (
        select restaurant_id, count(*) as members, round(avg(overall_score), 1) as score from eligible group by restaurant_id
    ), item_ratings as (
        select e.restaurant_id, x.key, count(*) as count, round(avg(x.val::numeric), 1) as score
        from eligible e cross join lateral jsonb_each(e.restaurant_scores) x(key,val) group by e.restaurant_id, x.key
    )
    select rq.id::text, coalesce(c.total,0), coalesce(r.members,0),
        case when r.members >= 3 then r.score end,
        coalesce((select jsonb_object_agg(i.key, jsonb_build_object('rater_count',i.count,'rating',
            case when i.count >= 3 and r.members >= 3 then i.score end))
            from item_ratings i where i.restaurant_id = rq.id), '{}')
    from requested rq left join counts c on c.restaurant_id = rq.id left join ratings r on r.restaurant_id = rq.id;
$$;


create or replace function private.hanip_review_json(r private.hanip_reviews)
returns jsonb language sql stable security definer set search_path = pg_catalog as $$
    select jsonb_build_object(
        'id', r.id::text, 'menu_id', r.menu_id::text, 'overall_score', r.overall_score,
        'restaurant_id', r.restaurant_id::text, 'restaurant_scores', r.restaurant_scores,
        'review_type', case when r.menu_id is null then 'restaurant' else 'menu' end,
        'reply', (select jsonb_build_object('review_id', p.review_id::text, 'body', p.body, 'created_at', p.created_at, 'updated_at', p.updated_at, 'owned_by_me', coalesce(p.author_id = auth.uid(), false))
            from private.hanip_owner_replies p where p.review_id = r.id and p.moderation_status = 'published' and r.deleted_at is null and r.moderation_status = 'published'),
        'taste_score', r.taste_score, 'value_score', r.value_score, 'portion_score', r.portion_score,
        'comment', r.comment, 'sponsored', r.sponsored, 'price_at_write', r.price_at_write,
        'photo_ids', coalesce((select jsonb_agg(p.media_id order by p.sort_order) from private.hanip_review_photo_links p
            where p.review_id = r.id and r.content_purged_at is null
                and ((r.deleted_at is null and r.moderation_status = 'published') or r.author_id = auth.uid()
                    or (private.is_server_admin() and exists (
                        select 1 from private.hanip_review_reports reports where reports.review_id = r.id
                    )))), '[]'::jsonb),
        'nickname', coalesce((select p.display_name from public.profiles p where p.user_id = r.author_id), '회원'),
        'owned_by_me', coalesce(r.author_id = auth.uid(), false), 'is_edited', r.is_edited,
        'created_at', r.created_at, 'updated_at', r.updated_at, 'deleted_at', r.deleted_at,
        'moderation_status', r.moderation_status,
        'rating_hold', exists(select 1 from private.hanip_review_rating_holds h where h.review_id=r.id),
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
