begin;

create table private.hanip_account_actions (
    id bigint generated always as identity primary key,
    target_id uuid not null references auth.users(id) on delete restrict,
    requested_by uuid references auth.users(id) on delete set null,
    action text not null check(action in ('suspend','restore','grant_admin','revoke_admin')),
    reason text not null check(char_length(reason) between 1 and 500),
    created_at timestamptz not null default clock_timestamp(),
    executed_at timestamptz,
    executed_approvals integer check (executed_approvals >= 2),
    check ((executed_approvals is not null) = (action='suspend' and executed_at is not null))
);
create unique index hanip_one_pending_account_action on private.hanip_account_actions(target_id) where executed_at is null;

create table private.hanip_account_approvals (
    action_id bigint not null references private.hanip_account_actions(id) on delete cascade,
    administrator_id uuid not null references auth.users(id) on delete restrict,
    approved_at timestamptz not null default clock_timestamp(),
    primary key(action_id,administrator_id)
);
create table private.hanip_member_suspensions (
    user_id uuid primary key references auth.users(id) on delete cascade,
    action_id bigint not null references private.hanip_account_actions(id) on delete restrict
);
alter table private.hanip_account_actions enable row level security;
alter table private.hanip_account_approvals enable row level security;
alter table private.hanip_member_suspensions enable row level security;
revoke all on private.hanip_account_actions,private.hanip_account_approvals,private.hanip_member_suspensions
    from public,anon,authenticated,service_role;

create function private.hanip_is_suspended(p_user_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
    select exists(select 1 from private.hanip_member_suspensions where user_id=p_user_id);
$$;
revoke all on function private.hanip_is_suspended(uuid) from public,anon,authenticated,service_role;

create or replace function private.is_server_admin()
returns boolean language sql stable security definer set search_path=pg_catalog as $$
    select not private.hanip_is_suspended(auth.uid()) and exists(
        select 1 from private.user_roles r where r.user_id=auth.uid() and r.role_code='SERVER_ADMIN'
    );
$$;

create or replace function private.owns_restaurant(p_restaurant_id bigint)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
    select not private.hanip_is_suspended(auth.uid()) and exists (
        select 1 from private.restaurant_owners o where o.user_id=auth.uid() and o.restaurant_id=p_restaurant_id
    );
$$;

create or replace function private.hanip_can_manage_restaurant(p_restaurant_id bigint)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
    select auth.uid() is not null and not private.legacy_password_change_required()
       and not private.hanip_is_suspended(auth.uid())
       and (private.is_server_admin() or private.owns_restaurant(p_restaurant_id) or exists (
           select 1 from private.hanip_restaurant_staff s where s.restaurant_id=p_restaurant_id
               and s.user_id=auth.uid() and s.revoked_at is null
       ));
$$;

create or replace function public.hanip_management_access()
returns table(is_server_admin boolean,owner_restaurant_ids bigint[],managed_restaurant_ids bigint[])
language plpgsql stable security definer set search_path=pg_catalog as $$
declare caller uuid := auth.uid();
begin
    if caller is null then raise sqlstate 'PT401' using message='AUTH_REQUIRED'; end if;
    if private.hanip_is_suspended(caller) then
        return query select false,'{}'::bigint[],'{}'::bigint[];
        return;
    end if;
    return query select a.is_server_admin,a.owner_restaurant_ids,array(
        select unnest(a.owner_restaurant_ids)
        union
        select s.restaurant_id from private.hanip_restaurant_staff s
        where s.user_id=caller and s.revoked_at is null order by 1
    ) from public.get_my_access() a;
end;
$$;

create or replace function public.hanip_me()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare
    caller uuid := auth.uid();
    suspended boolean;
begin
    if caller is null or not exists (select 1 from auth.users where id=caller) then
        raise sqlstate 'PT401' using message='AUTH_REQUIRED';
    end if;
    suspended := private.hanip_is_suspended(caller);
    return jsonb_build_object(
        'user_id',caller,'nickname',coalesce((select display_name from public.profiles where user_id=caller),'회원'),
        'school_verified',private.hanip_school_verified(),
        'writing_enabled',not private.legacy_password_change_required() and not suspended,
        'writing_suspended',suspended
    );
end;
$$;

create function private.hanip_guard_suspended_write() returns trigger
language plpgsql security definer set search_path=pg_catalog as $$
begin
    if private.hanip_is_suspended(auth.uid()) then raise sqlstate 'PT403' using message='ACCOUNT_SUSPENDED'; end if;
    if tg_op='DELETE' then return old; end if;
    return new;
end;
$$;
revoke all on function private.hanip_guard_suspended_write() from public,anon,authenticated,service_role;

do $guards$
declare relation regclass;
begin
    foreach relation in array array[
        'public.restaurants','public.menus','private.restaurant_owners','private.hanip_restaurant_staff',
        'private.hanip_reviews','private.hanip_review_drafts','private.hanip_owner_replies','private.hanip_media_items',
        'private.hanip_review_reports','private.hanip_reply_reports','private.hanip_corrections','private.hanip_restaurant_requests',
        'private.hanip_owner_requests','private.hanip_menu_contributions','private.hanip_category_suggestions'
    ]::regclass[] loop
        execute format('create trigger hanip_guard_suspended_actor before insert or update or delete on %s for each row execute function private.hanip_guard_suspended_write()',relation);
    end loop;
end;
$guards$;

create function private.hanip_account_action_json(a private.hanip_account_actions)
returns jsonb language sql stable set search_path=pg_catalog as $$
    select jsonb_build_object(
        'id',a.id::text,'target_id',a.target_id,'nickname',coalesce((select p.display_name from public.profiles p where user_id=a.target_id),'회원'),
        'action',a.action,'reason',a.reason,'created_at',a.created_at,'executed_at',a.executed_at,
        'approvals',coalesce(a.executed_approvals,(select count(*) from private.hanip_account_approvals v
            join private.user_roles r on r.user_id=v.administrator_id and r.role_code='SERVER_ADMIN'
            where v.action_id=a.id and not private.hanip_is_suspended(v.administrator_id))),
        'approved_by_me',exists (select 1 from private.hanip_account_approvals v
            where v.action_id=a.id and v.administrator_id=auth.uid())
    );
$$;

create function public.hanip_change_account(p_user_id uuid,p_action text,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    saved private.hanip_account_actions;
    applied_at timestamptz;
begin
    perform pg_advisory_xact_lock(28411,773);
    if not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_user_id is null or p_action is null or p_action not in ('suspend','restore','grant_admin','revoke_admin')
        or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    if not exists(select 1 from auth.users where id=p_user_id) then raise sqlstate 'PT404' using message='ACCOUNT_NOT_FOUND'; end if;
    if p_action='suspend' then
        if p_user_id=caller then raise sqlstate 'PT403' using message='ACCOUNT_ACTION_SELF'; end if;
        if private.hanip_is_suspended(p_user_id) then raise sqlstate 'PT409' using message='ACCOUNT_ACTION_UNCHANGED'; end if;
    elsif p_action='restore' then
        delete from private.hanip_member_suspensions where user_id=p_user_id;
        if not found then raise sqlstate 'PT409' using message='ACCOUNT_ACTION_UNCHANGED'; end if;
    elsif p_action='grant_admin' then
        insert into private.user_roles(user_id,role_code) values(p_user_id,'SERVER_ADMIN') on conflict do nothing;
        if not found then raise sqlstate 'PT409' using message='ACCOUNT_ACTION_UNCHANGED'; end if;
    else
        perform 1 from private.user_roles r where r.role_code='SERVER_ADMIN' order by r.user_id for share;
        if not exists(select 1 from private.user_roles r where r.role_code='SERVER_ADMIN' and r.user_id<>p_user_id
            and not private.hanip_is_suspended(r.user_id)) then raise sqlstate 'PT409' using message='LAST_ACTIVE_ADMIN'; end if;
        delete from private.user_roles where user_id=p_user_id and role_code='SERVER_ADMIN';
        if not found then raise sqlstate 'PT409' using message='ACCOUNT_ACTION_UNCHANGED'; end if;
    end if;
    if p_action<>'suspend' then applied_at:=clock_timestamp(); end if;
    insert into private.hanip_account_actions(target_id,requested_by,action,reason,executed_at)
    values(p_user_id,caller,p_action,trim(p_reason),applied_at) returning * into saved;
    return private.hanip_account_action_json(saved);
exception when unique_violation then raise sqlstate 'PT409' using message='ACCOUNT_ACTION_EXISTS';
end;
$$;

create function public.hanip_approve_account_suspension(p_id bigint)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    target private.hanip_account_actions;
    approvals integer;
begin
    perform pg_advisory_xact_lock(28411,773);
    perform 1 from private.user_roles r where r.role_code='SERVER_ADMIN' order by r.user_id for share;
    if not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    select * into target from private.hanip_account_actions where id=p_id and action='suspend' for update;
    if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
    if target.executed_at is not null then raise sqlstate 'PT409' using message='ALREADY_PROCESSED'; end if;
    if target.target_id=caller then raise sqlstate 'PT403' using message='ACCOUNT_ACTION_SELF'; end if;
    insert into private.hanip_account_approvals(action_id,administrator_id) values(p_id,caller) on conflict do nothing;
    if not found then raise sqlstate 'PT409' using message='ACCOUNT_ACTION_ALREADY_APPROVED'; end if;
    select count(*) into approvals from private.hanip_account_approvals v
    join private.user_roles r on r.user_id=v.administrator_id and r.role_code='SERVER_ADMIN'
    where v.action_id=p_id and not private.hanip_is_suspended(v.administrator_id);
    if approvals>=2 then
        insert into private.hanip_member_suspensions(user_id,action_id) values(target.target_id,p_id);
        update private.hanip_account_actions set executed_at=clock_timestamp(),executed_approvals=approvals
        where id=p_id returning * into target;
    end if;
    return private.hanip_account_action_json(target);
end;
$$;

create function public.hanip_account_action_list(p_admin boolean,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare caller uuid := private.hanip_require_author(false);
begin
    if p_admin is true and not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_admin is null or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset<0 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    return (
        with matched as (
            select * from private.hanip_account_actions a where p_admin or (a.target_id=caller and a.executed_at is not null)
        )
        select jsonb_build_object('total',(select count(*) from matched),'items',(
            select coalesce(jsonb_agg(private.hanip_account_action_json(a) order by (a.executed_at is null) desc,a.created_at desc,a.id desc),'[]'::jsonb)
            from (select * from matched order by (executed_at is null) desc,created_at desc,id desc limit p_limit offset p_offset) a
        ))
    );
end;
$$;

revoke all on function private.hanip_account_action_json(private.hanip_account_actions),
    public.hanip_change_account(uuid,text,text),public.hanip_approve_account_suspension(bigint),public.hanip_account_action_list(boolean,integer,integer)
    from public,anon,authenticated,service_role;
grant execute on function public.hanip_change_account(uuid,text,text),public.hanip_approve_account_suspension(bigint),
    public.hanip_account_action_list(boolean,integer,integer) to authenticated;

notify pgrst, 'reload schema';
commit;
