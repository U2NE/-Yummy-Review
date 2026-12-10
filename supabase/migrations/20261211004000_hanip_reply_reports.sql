begin;

alter table private.hanip_owner_replies add column moderation_status text not null default 'published'
    check (moderation_status in ('published', 'hidden', 'removed'));

create table private.hanip_reply_reports (
    id bigint generated always as identity primary key,
    review_id bigint not null references private.hanip_reviews(id) on delete cascade,
    reply_created_at timestamptz not null,
    reply_updated_at timestamptz not null,
    reply_body text not null check (char_length(reply_body) between 1 and 500),
    reporter_id uuid references auth.users(id) on delete set null,
    reason_code text not null check (reason_code in ('abuse', 'privacy', 'promotion', 'false_info', 'other')),
    detail text check (char_length(detail) <= 500),
    created_at timestamptz not null default clock_timestamp(),
    outcome text check (outcome in ('keep', 'hide', 'remove')),
    outcome_reason text check (char_length(trim(outcome_reason)) between 1 and 500),
    resolved_at timestamptz,
    resolved_by uuid references auth.users(id) on delete set null,
    check ((outcome is null) = (resolved_at is null) and (outcome is null) = (outcome_reason is null))
);
create unique index hanip_open_reply_report_per_member
    on private.hanip_reply_reports (review_id, reply_created_at, reply_updated_at, reporter_id) where outcome is null;
create index hanip_reply_reports_mine on private.hanip_reply_reports (reporter_id, created_at desc, id desc);
alter table private.hanip_reply_reports enable row level security;
revoke all on private.hanip_reply_reports from public, anon, authenticated, service_role;

create function public.hanip_report_reply(
    p_review_id bigint, p_reply_updated_at timestamptz, p_reason_code text, p_detail text
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    reply private.hanip_owner_replies;
    report_id bigint;
begin
    if p_reason_code is null or p_reason_code not in ('abuse','privacy','promotion','false_info','other')
        or char_length(p_detail) > 500 or p_reply_updated_at is null then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    perform 1 from private.hanip_reviews
    where id = p_review_id and deleted_at is null and moderation_status = 'published' for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    select * into reply from private.hanip_owner_replies
    where review_id = p_review_id and moderation_status = 'published';
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    if reply.updated_at <> p_reply_updated_at then raise sqlstate 'PT409' using message = 'STALE_WRITE'; end if;
    if caller = reply.author_id then raise sqlstate 'PT403' using message = 'REPORT_OWN_REPLY'; end if;
    insert into private.hanip_reply_reports (
        review_id, reply_created_at, reply_updated_at, reply_body, reporter_id, reason_code, detail
    ) values (p_review_id, reply.created_at, reply.updated_at, reply.body, caller, p_reason_code, nullif(trim(p_detail), ''))
    on conflict do nothing returning id into report_id;
    if report_id is null then raise sqlstate 'PT409' using message = 'DUPLICATE_REPORT'; end if;
    return jsonb_build_object('id', report_id::text);
end;
$$;

create function public.hanip_reply_report_queue(p_limit integer, p_offset integer)
returns table (id text, review jsonb, reply_body text, reports jsonb)
language plpgsql stable security definer set search_path = pg_catalog as $$
begin
    perform private.hanip_require_author(false);
    if not coalesce(private.is_server_admin(), false) then raise sqlstate 'PT403' using message = 'ADMIN_REQUIRED'; end if;
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    return query
    with pending as (
        select r.review_id, min(r.id) as report_id, min(r.created_at) as report_date, r.reply_body,
            jsonb_agg(jsonb_build_object('id', r.id::text, 'reason_code', r.reason_code, 'detail', r.detail,
                 'created_at', r.created_at) order by r.created_at, r.id) as entries
        from private.hanip_reply_reports r where r.outcome is null
        group by r.review_id, r.reply_created_at, r.reply_updated_at, r.reply_body
    )
    select p.report_id::text, private.hanip_review_json(r) - 'reply', p.reply_body, p.entries
    from pending p join private.hanip_reviews r on r.id = p.review_id
    order by p.report_date, p.report_id limit p_limit offset p_offset;
end;
$$;

create function public.hanip_my_reply_reports(p_limit integer, p_offset integer)
returns table (id text, review_id text, reason_code text, created_at timestamptz, outcome text, outcome_reason text)
language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid := auth.uid();
begin
    if caller is null then raise sqlstate 'PT401' using message = 'AUTH_REQUIRED'; end if;
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    return query select r.id::text, r.review_id::text, r.reason_code, r.created_at, r.outcome, r.outcome_reason
    from private.hanip_reply_reports r where r.reporter_id = caller
    order by r.created_at desc, r.id desc limit p_limit offset p_offset;
end;
$$;

create function public.hanip_moderate_reply(p_report_id bigint, p_action text, p_reason text)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    target private.hanip_reply_reports;
begin
    if not coalesce(private.is_server_admin(), false) then raise sqlstate 'PT403' using message = 'ADMIN_REQUIRED'; end if;
    if p_action is null or p_action not in ('keep','hide','remove') or p_reason is null
        or char_length(trim(p_reason)) not between 1 and 500 then raise sqlstate 'PT422' using message = 'INVALID_INPUT'; end if;
    select * into target from private.hanip_reply_reports where id = p_report_id;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    perform 1 from private.hanip_reviews where id = target.review_id for update;
    update private.hanip_reply_reports set outcome = p_action, outcome_reason = trim(p_reason),
        resolved_at = clock_timestamp(), resolved_by = caller
    where review_id = target.review_id and reply_created_at = target.reply_created_at
        and reply_updated_at = target.reply_updated_at and outcome is null;
    if not found then raise sqlstate 'PT409' using message = 'ALREADY_PROCESSED'; end if;

    if p_action <> 'keep' then
        update private.hanip_owner_replies set moderation_status = case p_action when 'hide' then 'hidden' else 'removed' end
        where review_id = target.review_id and created_at = target.reply_created_at and updated_at = target.reply_updated_at
            and moderation_status = 'published';
    end if;
end;
$$;

revoke all on function public.hanip_report_reply(bigint,timestamptz,text,text), public.hanip_reply_report_queue(integer,integer),
    public.hanip_my_reply_reports(integer,integer), public.hanip_moderate_reply(bigint,text,text)
    from public, anon, authenticated, service_role;
grant execute on function public.hanip_report_reply(bigint,timestamptz,text,text), public.hanip_reply_report_queue(integer,integer),
    public.hanip_my_reply_reports(integer,integer), public.hanip_moderate_reply(bigint,text,text)
    to authenticated;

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


create or replace function public.hanip_change_owner_reply(p_review_id bigint, p_action text, p_body text)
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
    if exists (select 1 from private.hanip_owner_replies
        where review_id = p_review_id and moderation_status <> 'published') then
        raise sqlstate 'PT409' using message = 'REPLY_UNDER_MODERATION';
    end if;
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


notify pgrst, 'reload schema';
commit;
