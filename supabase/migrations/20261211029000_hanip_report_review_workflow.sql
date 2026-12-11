begin;

alter table private.hanip_review_reports add column review_started_at timestamptz,
    add column review_started_by uuid references auth.users(id) on delete set null;
alter table private.hanip_reply_reports add column review_started_at timestamptz,
    add column review_started_by uuid references auth.users(id) on delete set null;

create function public.hanip_begin_report_review(p_type text,p_id bigint)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare caller uuid:=private.hanip_require_author(false); reply private.hanip_reply_reports;
begin
    if not private.is_server_admin() then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_type='review' then
        perform 1 from private.hanip_reviews where id=p_id for update;
        if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
        update private.hanip_review_reports set review_started_at=coalesce(review_started_at,statement_timestamp()),
            review_started_by=case when review_started_at is null then caller else review_started_by end
        where review_id=p_id and outcome is null;
    elsif p_type='reply' then
        select * into reply from private.hanip_reply_reports where id=p_id;
        if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
        perform 1 from private.hanip_reviews where id=reply.review_id for update;
        if not exists(select 1 from private.hanip_reply_reports where id=p_id and outcome is null) then
            raise sqlstate 'PT409' using message='ALREADY_PROCESSED';
        end if;
        update private.hanip_reply_reports set review_started_at=coalesce(review_started_at,statement_timestamp()),
            review_started_by=case when review_started_at is null then caller else review_started_by end
        where review_id=reply.review_id and reply_created_at=reply.reply_created_at and reply_updated_at=reply.reply_updated_at and outcome is null;
    else raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    if not found then raise sqlstate 'PT409' using message='ALREADY_PROCESSED'; end if;
end;
$$;

create function public.hanip_filtered_report_queue(p_type text,p_status text,p_priority text,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare result jsonb;
begin
    perform private.hanip_require_author(false);
    if not private.is_server_admin() then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_type is null or p_type not in ('review','reply') or p_status is null or p_status not in ('active','pending','reviewing','resolved')
        or p_priority is null or p_priority not in ('all','high','normal') or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset<0 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    with reports as (
        select q.id,q.review_id,q.reason_code,q.detail,q.created_at,q.review_started_at,q.outcome,q.resolved_at,
            null::text as reply_body,null::timestamptz as reply_created_at,null::timestamptz as reply_updated_at
        from private.hanip_review_reports q where p_type='review' and (q.outcome is not null)=(p_status='resolved')
        union all
        select q.id,q.review_id,q.reason_code,q.detail,q.created_at,q.review_started_at,q.outcome,q.resolved_at,
            q.reply_body,q.reply_created_at,q.reply_updated_at
        from private.hanip_reply_reports q where p_type='reply' and (q.outcome is not null)=(p_status='resolved')
    ), cases as (
        select q.review_id,min(q.id) as anchor_id,min(q.created_at) as first_report,max(q.resolved_at) as resolved_at,q.reply_body,
            case when p_status='resolved' then 'resolved' when count(q.review_started_at)>0 then 'reviewing' else 'pending' end as state,
            jsonb_agg(jsonb_build_object('id',q.id::text,'reason_code',q.reason_code,'detail',q.detail,
                'created_at',q.created_at,'outcome',q.outcome) order by q.created_at,q.id) as entries
        from reports q group by q.review_id,q.reply_body,q.reply_created_at,q.reply_updated_at
    ), eligible as (
        select c.*,r.moderation_status='temp_hidden' and p_type='review' as high_priority
        from cases c join private.hanip_reviews r on r.id=c.review_id
        where (p_status='active' or c.state=p_status)
          and (p_priority='all' or (p_priority='high')=(r.moderation_status='temp_hidden' and p_type='review'))
    ), page as (
        select e.anchor_id,e.first_report,e.resolved_at,e.high_priority,jsonb_build_object(
            'id',case when p_type='reply' then e.anchor_id::text end,'anchor_id',e.anchor_id::text,'state',e.state,
            'review',case when p_type='reply' then private.hanip_review_json(r)-'reply' else private.hanip_review_json(r) end,
            'reports',e.entries,'reply_body',case when r.content_purged_at is null then e.reply_body end,
            'restore_action_id',case when p_type='review' and e.state='resolved' and r.moderation_status in ('hidden','removed')
              and r.deleted_at is null and r.content_purged_at is null and latest.action in ('hide','remove') then latest.id::text end) as payload
        from (select * from eligible order by high_priority desc,resolved_at desc nulls last,first_report,anchor_id limit p_limit offset p_offset) e
        join private.hanip_reviews r on r.id=e.review_id
        left join lateral (select v.id,v.action from private.hanip_review_moderation_events v where v.review_id=r.id
            order by v.created_at desc,v.id desc limit 1) latest on p_type='review' and e.state='resolved'
    )
    select jsonb_build_object('total',(select count(*) from eligible),
        'items',coalesce((select jsonb_agg(payload order by high_priority desc,resolved_at desc nulls last,first_report,anchor_id) from page),'[]')) into result;
    return result;
end;
$$;

create or replace function public.hanip_moderate_reply(p_report_id bigint,p_action text,p_reason text)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare caller uuid:=private.hanip_require_author(false); target private.hanip_reply_reports;
begin
    if not private.is_server_admin() then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_action is null or p_action not in ('keep','hide','remove') or p_reason is null
        or char_length(trim(p_reason)) not between 1 and 500 then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
    select * into target from private.hanip_reply_reports where id=p_report_id;
    if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
    perform 1 from private.hanip_reviews where id=target.review_id for update;
    if not exists(select 1 from private.hanip_reply_reports where id=p_report_id and outcome is null) then
        raise sqlstate 'PT409' using message='ALREADY_PROCESSED';
    end if;
    update private.hanip_reply_reports set outcome=p_action,outcome_reason=trim(p_reason),resolved_at=statement_timestamp(),resolved_by=caller
    where review_id=target.review_id and reply_created_at=target.reply_created_at and reply_updated_at=target.reply_updated_at and outcome is null;
    if p_action<>'keep' then
        update private.hanip_owner_replies set moderation_status=case p_action when 'hide' then 'hidden' else 'removed' end
        where review_id=target.review_id and created_at=target.reply_created_at and updated_at=target.reply_updated_at and moderation_status='published';
    end if;
end;
$$;

create function public.hanip_resolve_active_report(p_type text,p_id bigint,p_anchor bigint,p_decision text,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare reply private.hanip_reply_reports;
begin
    perform private.hanip_require_author(false);
    if not private.is_server_admin() then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_type='review' then
        perform 1 from private.hanip_reviews where id=p_id for update;
        if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
        if not exists(select 1 from private.hanip_review_reports where id=p_anchor and review_id=p_id and outcome is null) then
            raise sqlstate 'PT409' using message='STALE_WRITE';
        end if;
        return public.hanip_moderate_review(p_id,p_decision,p_reason);
    elsif p_type='reply' then
        select * into reply from private.hanip_reply_reports where id=p_id;
        if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
        perform 1 from private.hanip_reviews where id=reply.review_id for update;
        if p_id is distinct from p_anchor or not exists(select 1 from private.hanip_reply_reports where id=p_id and outcome is null) then
            raise sqlstate 'PT409' using message='STALE_WRITE';
        end if;
        perform public.hanip_moderate_reply(p_id,p_decision,p_reason);
        return jsonb_build_object('id',p_id::text);
    end if;
    raise sqlstate 'PT422' using message='INVALID_INPUT';
end;
$$;

create function public.hanip_restore_moderated_review(p_id bigint,p_action_id bigint,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid:=private.hanip_require_author(false);
    review private.hanip_reviews;
    latest private.hanip_review_moderation_events;
begin
    if not private.is_server_admin() then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_action_id is null or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    select * into review from private.hanip_reviews where id=p_id for update;
    if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
    select * into latest from private.hanip_review_moderation_events where review_id=p_id order by created_at desc,id desc limit 1;
    if latest.id is distinct from p_action_id or latest.action not in ('hide','remove') or review.moderation_status not in ('hidden','removed')
        or review.deleted_at is not null or review.content_purged_at is not null then raise sqlstate 'PT409' using message='STALE_WRITE'; end if;
    update private.hanip_reviews set moderation_status='published',updated_at=clock_timestamp() where id=p_id returning * into review;
    insert into private.hanip_review_moderation_events(review_id,actor_id,action,reason) values(p_id,caller,'restore',trim(p_reason));
    return private.hanip_review_json(review);
end;
$$;

revoke all on function public.hanip_begin_report_review(text,bigint),public.hanip_filtered_report_queue(text,text,text,integer,integer),
    public.hanip_resolve_active_report(text,bigint,bigint,text,text),public.hanip_restore_moderated_review(bigint,bigint,text)
    from public,anon,authenticated,service_role;
grant execute on function public.hanip_begin_report_review(text,bigint),public.hanip_filtered_report_queue(text,text,text,integer,integer),
    public.hanip_resolve_active_report(text,bigint,bigint,text,text),public.hanip_restore_moderated_review(bigint,bigint,text) to authenticated;
notify pgrst, 'reload schema';
commit;
