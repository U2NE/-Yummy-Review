begin;

create table private.hanip_account_appeals (
    id bigint generated always as identity primary key,
    action_id bigint not null unique references private.hanip_account_actions(id) on delete restrict,
    applicant_id uuid references auth.users(id) on delete set null,
    reason text not null check (char_length(reason) between 1 and 500),
    state text not null default 'pending' check (state in ('pending','accepted','rejected')),
    created_at timestamptz not null default clock_timestamp(),
    decided_at timestamptz,
    decided_by uuid references auth.users(id) on delete set null,
    decision_reason text check (char_length(decision_reason) between 1 and 500),
    restoration_id bigint references private.hanip_account_actions(id) on delete restrict,
    check ((state='pending') = (decided_at is null) and (decided_at is null) = (decision_reason is null)),
    check ((state='accepted') = (restoration_id is not null))
);
create index hanip_account_appeal_applicant on private.hanip_account_appeals(applicant_id,created_at desc,id desc);
create index hanip_account_appeal_queue on private.hanip_account_appeals(created_at,id) where state='pending';
alter table private.hanip_account_appeals enable row level security;
revoke all on private.hanip_account_appeals from public,anon,authenticated,service_role;

create function private.hanip_account_appeal_json(v private.hanip_account_appeals)
returns jsonb language sql stable set search_path=pg_catalog as $$
    select jsonb_build_object(
        'id',v.id::text,'action_id',a.id::text,'action_at',a.executed_at,'action_reason',a.reason,
        'nickname',coalesce((select p.display_name from public.profiles p where p.user_id=v.applicant_id),'회원'),
        'reason',v.reason,'state',v.state,'created_at',v.created_at,'decision_reason',v.decision_reason
    ) from private.hanip_account_actions a where a.id=v.action_id;
$$;

create function public.hanip_submit_account_appeal(p_action_id bigint,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid:=private.hanip_require_author(false);
    saved private.hanip_account_appeals;
begin
    if p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    perform pg_advisory_xact_lock(28411,773);
    if not exists(select 1 from private.hanip_member_suspensions s where s.user_id=caller and s.action_id=p_action_id) then
        raise sqlstate 'PT409' using message='APPEAL_NOT_AVAILABLE';
    end if;
    insert into private.hanip_account_appeals(action_id,applicant_id,reason)
    values(p_action_id,caller,trim(p_reason)) returning * into saved;
    return private.hanip_account_appeal_json(saved);
exception when unique_violation then raise sqlstate 'PT409' using message='APPEAL_EXISTS';
end;
$$;

create function public.hanip_list_account_appeals(p_admin boolean,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare caller uuid:=private.hanip_require_author(false);
begin
    if p_admin is true and not coalesce(private.is_server_admin(),false) then
        raise sqlstate 'PT403' using message='ADMIN_REQUIRED';
    end if;
    if p_admin is null or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset<0 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    return (
        with matched as (
            select * from private.hanip_account_appeals a where (p_admin and a.state='pending') or (not p_admin and a.applicant_id=caller)
        )
        select jsonb_build_object('total',(select count(*) from matched),'items',(
            select coalesce(jsonb_agg(private.hanip_account_appeal_json(a) order by a.created_at desc,a.id desc),'[]'::jsonb)
            from (select * from matched order by created_at desc,id desc limit p_limit offset p_offset) a
        ))
    );
end;
$$;

create function public.hanip_resolve_account_appeal(p_id bigint,p_accept boolean,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid:=private.hanip_require_author(false);
    target private.hanip_account_appeals;
    restoration bigint;
begin
    perform pg_advisory_xact_lock(28411,773);
    if not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_accept is null or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    select * into target from private.hanip_account_appeals where id=p_id for update;
    if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
    if target.state<>'pending' then raise sqlstate 'PT409' using message='ALREADY_PROCESSED'; end if;
    if p_accept then
        if not exists(select 1 from private.hanip_member_suspensions s
            where s.user_id=target.applicant_id and s.action_id=target.action_id) then
            raise sqlstate 'PT409' using message='APPEAL_ACTION_CHANGED';
        end if;
        restoration := (public.hanip_change_account(target.applicant_id,'restore',trim(p_reason))->>'id')::bigint;
    end if;
    update private.hanip_account_appeals set state=case when p_accept then 'accepted' else 'rejected' end,
        decided_at=clock_timestamp(),decided_by=caller,decision_reason=trim(p_reason),restoration_id=restoration
    where id=p_id returning * into target;
    return private.hanip_account_appeal_json(target);
end;
$$;

revoke all on function private.hanip_account_appeal_json(private.hanip_account_appeals),
    public.hanip_submit_account_appeal(bigint,text),public.hanip_list_account_appeals(boolean,integer,integer),
    public.hanip_resolve_account_appeal(bigint,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.hanip_submit_account_appeal(bigint,text),public.hanip_list_account_appeals(boolean,integer,integer),
    public.hanip_resolve_account_appeal(bigint,boolean,text) to authenticated;

create or replace function private.hanip_account_action_json(a private.hanip_account_actions)
returns jsonb language sql stable set search_path=pg_catalog as $$
    select jsonb_build_object(
        'id',a.id::text,'target_id',a.target_id,'nickname',coalesce((select p.display_name from public.profiles p where user_id=a.target_id),'회원'),
        'action',a.action,'reason',a.reason,'created_at',a.created_at,'executed_at',a.executed_at,
        'approvals',coalesce(a.executed_approvals,(select count(*) from private.hanip_account_approvals v
            join private.user_roles r on r.user_id=v.administrator_id and r.role_code='SERVER_ADMIN'
            where v.action_id=a.id and not private.hanip_is_suspended(v.administrator_id))),
        'active_suspension',exists(select 1 from private.hanip_member_suspensions s where s.action_id=a.id),
        'approved_by_me',exists (select 1 from private.hanip_account_approvals v
            where v.action_id=a.id and v.administrator_id=auth.uid())
    );
$$;


notify pgrst, 'reload schema';
commit;
