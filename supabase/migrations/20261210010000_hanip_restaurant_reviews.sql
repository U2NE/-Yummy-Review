begin;

create function private.hanip_valid_restaurant_scores(payload jsonb)
returns boolean language sql immutable set search_path = pg_catalog as $$
    select case when jsonb_typeof(payload) = 'object' then not exists (
        select 1 from jsonb_each(payload) x(key, val)
        where key not in ('cleanliness_score','service_score','waiting_score','solo_score','atmosphere_score','turnover_score')
           or case when jsonb_typeof(val) = 'number' then
                  (val::numeric not between 1 and 5 or mod(val::numeric * 2, 1) <> 0)
               else true end
    ) else false end;
$$;
revoke all on function private.hanip_valid_restaurant_scores(jsonb) from public, anon, authenticated;

alter table private.hanip_reviews
    alter column menu_id drop not null,
    add column restaurant_id bigint references public.restaurants(id) on delete restrict,
    add column restaurant_scores jsonb not null default '{}',
    add constraint hanip_one_review_target check (
        (menu_id is not null and restaurant_id is null and restaurant_scores = '{}')
        or (menu_id is null and restaurant_id is not null and taste_score is null and value_score is null
            and portion_score is null and price_at_write is null and private.hanip_valid_restaurant_scores(restaurant_scores))
    );
create index hanip_restaurant_reviews_latest on private.hanip_reviews(restaurant_id, created_at desc, id desc)
    where restaurant_id is not null;
create index hanip_restaurant_review_author_latest on private.hanip_reviews(restaurant_id, author_id, created_at desc, id desc)
    where restaurant_id is not null;

create table private.hanip_owner_replies (
    review_id bigint primary key references private.hanip_reviews(id) on delete cascade,
    author_id uuid references auth.users(id) on delete set null,
    body text not null check (char_length(trim(body)) between 1 and 500),
    created_at timestamptz not null default clock_timestamp(),
    updated_at timestamptz not null default clock_timestamp()
);
alter table private.hanip_owner_replies enable row level security;
revoke all on private.hanip_owner_replies from public, anon, authenticated;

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
        'restorable_until', case when r.moderation_status <> 'removed' then r.deleted_at + interval '14 days' end
    );
$$;

create or replace function public.hanip_report_review(p_review_id bigint, p_reason_code text, p_detail text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    target private.hanip_reviews;
    report_id bigint;
begin
    select * into target from private.hanip_reviews where id = p_review_id for update;
    if not found or target.deleted_at is not null
        or (target.menu_id is not null and not exists (select 1 from public.menus where id = target.menu_id and active)) then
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

create function public.hanip_restaurant_ratings(p_ids bigint[])
returns table (restaurant_id text, review_count bigint, rater_count bigint, rating numeric, items jsonb)
language sql stable security definer set search_path = pg_catalog as $$
    with requested as (
        select id from public.restaurants where id = any(p_ids) and cardinality(p_ids) <= 100
    ), latest as (
        select distinct on (r.restaurant_id, r.author_id) r.*
        from private.hanip_reviews r join requested rq on rq.id = r.restaurant_id
        order by r.restaurant_id, r.author_id, r.created_at desc, r.id desc
    ), eligible as (
        select * from latest where deleted_at is null and moderation_status = 'published'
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

create function public.hanip_restaurant_reviews(p_restaurant_id bigint, p_limit integer, p_offset integer, p_managed boolean default false)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare results jsonb;
begin
    if p_managed then perform private.hanip_require_manager(p_restaurant_id); end if;
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    if not exists (select 1 from public.restaurants where id = p_restaurant_id) then
        raise sqlstate 'PT404' using message = 'NOT_FOUND';
    end if;
    with visible as (
        select r.* from private.hanip_reviews r left join public.menus m on m.id = r.menu_id
        where (r.restaurant_id = p_restaurant_id or (p_managed and m.restaurant_id = p_restaurant_id))
          and r.deleted_at is null and r.moderation_status = 'published'
    )
    select jsonb_build_object('total', (select count(*) from visible), 'items',
        (select coalesce(jsonb_agg(private.hanip_review_json(r) order by r.created_at desc,r.id desc),'[]')
            from (select * from visible order by created_at desc,id desc limit p_limit offset p_offset) r))
    into results;
    return results;
end;
$$;

create function public.hanip_save_restaurant_review(
    p_restaurant_id bigint, p_review_id bigint, p_expected_updated_at timestamptz,
    p_rating numeric, p_scores jsonb, p_comment text, p_sponsored boolean
)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(true);
    old_review private.hanip_reviews;
    saved private.hanip_reviews;
begin
    if p_rating is null or p_sponsored is null or not private.hanip_valid_restaurant_scores(p_scores)
        or char_length(p_comment) > 1000 then raise sqlstate 'PT422' using message = 'INVALID_INPUT'; end if;
    if p_review_id is not null then
        select * into old_review from private.hanip_reviews
        where id = p_review_id and author_id = caller and restaurant_id is not null and content_purged_at is null for update;
        if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
        if old_review.deleted_at is not null or old_review.updated_at is distinct from p_expected_updated_at then
            raise sqlstate 'PT409' using message = 'STALE_WRITE';
        end if;
        if old_review.moderation_status <> 'published' then raise sqlstate 'PT409' using message = 'REVIEW_UNDER_MODERATION'; end if;
        p_restaurant_id := old_review.restaurant_id;
    end if;
    perform 1 from public.restaurants where id = p_restaurant_id for share;
    if not found then raise sqlstate 'PT409' using message = 'TARGET_NOT_REVIEWABLE'; end if;

    if p_review_id is null then
        insert into private.hanip_reviews(author_id, restaurant_id, overall_score, restaurant_scores, comment, sponsored)
        values (caller,p_restaurant_id,p_rating,p_scores,nullif(trim(p_comment),''),p_sponsored) returning * into saved;
    else
        if row(old_review.overall_score,old_review.restaurant_scores,old_review.comment,old_review.sponsored)
            is not distinct from row(p_rating,p_scores,nullif(trim(p_comment),''),p_sponsored) then return private.hanip_review_json(old_review); end if;
        insert into private.hanip_review_revisions(review_id,revision_no,snapshot)
        select p_review_id, coalesce(max(revision_no),0)+1,
            jsonb_build_object('overall_score',old_review.overall_score,'restaurant_scores',old_review.restaurant_scores,
                'comment',old_review.comment,'sponsored',old_review.sponsored,'updated_at',old_review.updated_at)
        from private.hanip_review_revisions where review_id = p_review_id;
        update private.hanip_reviews set overall_score=p_rating, restaurant_scores=p_scores, comment=nullif(trim(p_comment),''),
            sponsored=p_sponsored, is_edited=true, updated_at=clock_timestamp() where id=p_review_id returning * into saved;
    end if;
    return private.hanip_review_json(saved);
end;
$$;

create function private.hanip_clear_restaurant_scores()
returns trigger language plpgsql set search_path = pg_catalog as $$
begin
    if new.content_purged_at is not null and old.content_purged_at is null then new.restaurant_scores := '{}'; end if;
    return new;
end;
$$;
create trigger hanip_clear_restaurant_scores before update of content_purged_at on private.hanip_reviews
    for each row execute function private.hanip_clear_restaurant_scores();
revoke all on function private.hanip_clear_restaurant_scores() from public, anon, authenticated;

create function public.hanip_change_owner_reply(p_review_id bigint, p_action text, p_body text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    review private.hanip_reviews;
    target_restaurant bigint;
    caller uuid;
    reply private.hanip_owner_replies;
begin
    select * into review from private.hanip_reviews where id = p_review_id for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    select coalesce(review.restaurant_id,(select restaurant_id from public.menus where id = review.menu_id)) into target_restaurant;
    caller := private.hanip_require_manager(target_restaurant);
    if review.deleted_at is not null or review.moderation_status <> 'published' then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    if p_action is null or p_action not in ('create','update','remove') or (p_action <> 'remove' and
        (p_body is null or char_length(trim(p_body)) not between 1 and 500)) then raise sqlstate 'PT422' using message = 'INVALID_INPUT'; end if;
    if p_action = 'create' then
        insert into private.hanip_owner_replies(review_id,author_id,body) values (p_review_id,caller,trim(p_body)) returning * into reply;
    elsif p_action = 'update' then
        update private.hanip_owner_replies set body=trim(p_body),updated_at=clock_timestamp()
        where review_id=p_review_id returning * into reply;
        if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    else
        delete from private.hanip_owner_replies where review_id=p_review_id;
        if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
        return null;
    end if;
    return jsonb_build_object('review_id',reply.review_id::text,'body',reply.body,'created_at',reply.created_at,'updated_at',reply.updated_at);
exception when unique_violation then raise sqlstate 'PT409' using message = 'DUPLICATE_REPLY';
end;
$$;

revoke all on function public.hanip_restaurant_ratings(bigint[]), public.hanip_restaurant_reviews(bigint,integer,integer,boolean),
    public.hanip_save_restaurant_review(bigint,bigint,timestamptz,numeric,jsonb,text,boolean),
    public.hanip_change_owner_reply(bigint,text,text) from public, anon, authenticated;
grant execute on function public.hanip_restaurant_ratings(bigint[]), public.hanip_restaurant_reviews(bigint,integer,integer,boolean) to anon, authenticated;
grant execute on function public.hanip_save_restaurant_review(bigint,bigint,timestamptz,numeric,jsonb,text,boolean),
    public.hanip_change_owner_reply(bigint,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
