begin;

alter table private.hanip_review_moderation_events drop constraint hanip_review_moderation_events_action_check,
    add constraint hanip_review_moderation_events_action_check check (action in ('temp_hide','keep','hide','remove','restore'));

create table private.hanip_review_appeals (
    id bigint generated always as identity primary key,
    review_id bigint not null references private.hanip_reviews(id) on delete restrict,
    action_id bigint not null references private.hanip_review_moderation_events(id) on delete restrict,
    applicant_id uuid references auth.users(id) on delete set null,
    reason text not null check (char_length(reason) between 1 and 500),
    state text not null default 'pending' check (state in ('pending','accepted','rejected')),
    created_at timestamptz not null default clock_timestamp(),
    decided_at timestamptz,
    decided_by uuid references auth.users(id) on delete set null,
    decision_reason text check (char_length(decision_reason) between 1 and 500),
    unique (action_id,applicant_id),
    check ((state='pending') = (decided_at is null) and (decided_at is null) = (decision_reason is null))
);
create index hanip_appeals_by_applicant on private.hanip_review_appeals(applicant_id,created_at desc,id desc);
create index hanip_appeals_queue on private.hanip_review_appeals(created_at,id) where state='pending';
alter table private.hanip_review_appeals enable row level security;
revoke all on private.hanip_review_appeals from public,anon,authenticated,service_role;

create function private.hanip_review_appeal_json(v private.hanip_review_appeals,p_admin boolean)
returns jsonb language sql stable set search_path = pg_catalog as $$
    select jsonb_build_object(
        'id',v.id::text,'review_id',v.review_id::text,'action',e.action,'action_reason',e.reason,'action_at',e.created_at,
        'reason',v.reason,'state',v.state,'created_at',v.created_at,'decided_at',v.decided_at,'decision_reason',v.decision_reason,
        'review',case when p_admin and r.content_purged_at is null then private.hanip_review_json(r) end
    )
    from private.hanip_review_moderation_events e join private.hanip_reviews r on r.id=e.review_id where e.id=v.action_id;
$$;

create function public.hanip_submit_review_appeal(p_review_id bigint,p_reason text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    target private.hanip_reviews;
    action private.hanip_review_moderation_events;
    saved private.hanip_review_appeals;
    restaurant_id bigint;
begin
    if p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    select * into target from private.hanip_reviews r where r.id=p_review_id and r.content_purged_at is null for share;
    if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;

    select * into action from private.hanip_review_moderation_events e
    where e.review_id=p_review_id order by e.created_at desc,e.id desc limit 1;
    restaurant_id := coalesce(target.restaurant_id,(select m.restaurant_id from public.menus m where m.id=target.menu_id));
    if caller is distinct from target.author_id and not coalesce(private.hanip_can_manage_restaurant(restaurant_id),false)
        and not exists (
            select 1 from private.hanip_review_reports p where p.review_id=p_review_id and p.reporter_id=caller
                and p.outcome=action.action and action.id=(
                    select e.id from private.hanip_review_moderation_events e where e.review_id=p.review_id
                        and e.action=p.outcome and e.created_at>=p.resolved_at order by e.created_at,e.id limit 1
                )
        ) then raise sqlstate 'PT403' using message='APPEAL_FORBIDDEN'; end if;
    if action.id is null or action.action not in ('hide','remove') or target.moderation_status not in ('hidden','removed') then
        raise sqlstate 'PT409' using message='APPEAL_NOT_AVAILABLE';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(caller::text,18814));
    if (select count(*) from private.hanip_review_appeals a where a.applicant_id=caller
        and a.created_at > clock_timestamp()-interval '24 hours') >= 10 then
        raise sqlstate 'PT429' using message='APPEAL_RATE_LIMIT';
    end if;
    insert into private.hanip_review_appeals(review_id,action_id,applicant_id,reason)
    values(p_review_id,action.id,caller,trim(p_reason)) returning * into saved;
    return private.hanip_review_appeal_json(saved,false);
exception when unique_violation then raise sqlstate 'PT409' using message='APPEAL_EXISTS';
end;
$$;

create function public.hanip_list_review_appeals(p_admin boolean,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
begin
    if p_admin is true and not coalesce(private.is_server_admin(),false) then
        raise sqlstate 'PT403' using message='ADMIN_REQUIRED';
    end if;
    if p_admin is null or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    return (
        with matched as (
            select * from private.hanip_review_appeals a where (p_admin and a.state='pending') or (not p_admin and a.applicant_id=caller)
        )
        select jsonb_build_object('total',(select count(*) from matched),'items',(
            select coalesce(jsonb_agg(private.hanip_review_appeal_json(a,p_admin) order by a.created_at desc,a.id desc),'[]'::jsonb)
            from (select * from matched order by created_at desc,id desc limit p_limit offset p_offset) a
        ))
    );
end;
$$;

create function public.hanip_resolve_review_appeal(p_id bigint,p_accept boolean,p_reason text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    target private.hanip_review_appeals;
    original private.hanip_reviews;
    latest_action bigint;
begin
    if not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_accept is null or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    select * into target from private.hanip_review_appeals where id=p_id for update;
    if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
    if target.state <> 'pending' then raise sqlstate 'PT409' using message='ALREADY_PROCESSED'; end if;

    if p_accept then
        select * into original from private.hanip_reviews where id=target.review_id for update;
        select id into latest_action from private.hanip_review_moderation_events e
        where e.review_id=target.review_id order by e.created_at desc,e.id desc limit 1;
        if latest_action is distinct from target.action_id or original.moderation_status not in ('hidden','removed')
            or original.content_purged_at is not null then raise sqlstate 'PT409' using message='APPEAL_ACTION_CHANGED'; end if;
        update private.hanip_reviews set moderation_status='published',updated_at=clock_timestamp() where id=original.id;
        insert into private.hanip_review_moderation_events(review_id,actor_id,action,reason)
        values(original.id,caller,'restore',trim(p_reason));
    end if;

    update private.hanip_review_appeals set state=case when p_accept then 'accepted' else 'rejected' end,
        decided_at=clock_timestamp(),decided_by=caller,decision_reason=trim(p_reason)
    where id=p_id returning * into target;
    return private.hanip_review_appeal_json(target,true);
end;
$$;

revoke all on function private.hanip_review_appeal_json(private.hanip_review_appeals,boolean),
    public.hanip_submit_review_appeal(bigint,text),public.hanip_list_review_appeals(boolean,integer,integer),
    public.hanip_resolve_review_appeal(bigint,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.hanip_submit_review_appeal(bigint,text),public.hanip_list_review_appeals(boolean,integer,integer),
    public.hanip_resolve_review_appeal(bigint,boolean,text) to authenticated;

notify pgrst, 'reload schema';
commit;
