begin;

create table private.hanip_member_access_log (
    id bigint generated always as identity primary key,
    actor_id uuid not null,
    target_id uuid not null,
    field text not null check(field in ('verification','school_email','real_name','student_no','department','contact')),
    reason text not null check(char_length(trim(reason)) between 1 and 500),
    created_at timestamptz not null default clock_timestamp()
);
create index hanip_member_access_target on private.hanip_member_access_log (target_id, created_at desc, id desc);
create index hanip_member_access_date on private.hanip_member_access_log (created_at desc, id desc);
alter table private.hanip_member_access_log enable row level security;
revoke all on private.hanip_member_access_log from public,anon,authenticated,service_role;

create function public.hanip_admin_users(p_q text,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare result jsonb;
begin
    perform private.hanip_require_author(false);
    if not private.is_server_admin() then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_q is null or char_length(p_q)>100 or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset<0 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    with matched as (
        select u.id,coalesce(p.display_name,'회원') as nickname,p.withdrawn_at
        from auth.users u left join public.profiles p on p.user_id=u.id
        where (u.deleted_at is null or p.withdrawn_at is not null) and (
            p_q='' or strpos(lower(coalesce(p.display_name,'회원')),lower(p_q))>0 or u.id::text=lower(p_q)
        )
    ), page as (
        select m.id as user_id,m.nickname,m.withdrawn_at,
            case when m.withdrawn_at is not null then '[]'::jsonb when exists (
                select 1 from private.user_roles r where r.user_id=m.id and r.role_code='SERVER_ADMIN'
            ) then '["member","admin"]'::jsonb else '["member"]'::jsonb end as roles,
            m.withdrawn_at is null and not private.hanip_is_suspended(m.id) and not exists (
                select 1 from private.legacy_user_identity l where l.auth_user_id=m.id and l.legacy_must_change_password
            ) as writing_enabled
        from matched m order by m.nickname,m.id limit p_limit offset p_offset
    )
    select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(p) order by p.nickname,p.user_id) from page p),'[]'),
        'total',(select count(*) from matched)) into result;
    return result;
end;
$$;

create function public.hanip_admin_member_private(p_user_id uuid,p_field text,p_reason text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare caller uuid:=private.hanip_require_author(false); details private.hanip_member_details; value jsonb;
begin
    if not private.is_server_admin() then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_user_id is null or p_field is null or p_field not in ('verification','school_email','real_name','student_no','department','contact')
        or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,64199));
    if private.hanip_is_withdrawn(p_user_id) or not exists(select 1 from auth.users u where u.id=p_user_id and u.deleted_at is null) then
        raise sqlstate 'PT404' using message='NOT_FOUND';
    end if;
    select * into details from private.hanip_member_details m where m.user_id=p_user_id;
    if p_field='verification' then
        value:=to_jsonb(coalesce(details.verified_at,(select verified_at from private.hanip_confirmed_login_school_email(p_user_id))));
    elsif p_field='school_email' then
        value:=to_jsonb(coalesce(details.school_email,(select email from private.hanip_confirmed_login_school_email(p_user_id))));
    else
        value:=to_jsonb(details)->p_field;
    end if;
    insert into private.hanip_member_access_log(actor_id,target_id,field,reason) values(caller,p_user_id,p_field,trim(p_reason));
    return jsonb_build_object('field',p_field,'value',value);
end;
$$;

create function public.hanip_admin_member_access_log(p_target uuid,p_actor uuid,p_from timestamptz,p_to timestamptz,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare result jsonb;
begin
    perform private.hanip_require_author(false);
    if not private.is_server_admin() then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset<0 or p_from>p_to then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    with matched as (
        select id,actor_id,target_id,field,reason,created_at from private.hanip_member_access_log l
        where (p_target is null or l.target_id=p_target) and (p_actor is null or l.actor_id=p_actor)
          and (p_from is null or l.created_at>=p_from) and (p_to is null or l.created_at<=p_to)
    ), page as (
        select id::text,actor_id,target_id as resource_id,'member_details'::text as resource_type,field,reason,created_at
        from matched order by created_at desc,matched.id desc limit p_limit offset p_offset
    )
    select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc,p.id::bigint desc) from page p),'[]'),
        'total',(select count(*) from matched)) into result;
    return result;
end;
$$;

revoke all on function public.hanip_admin_users(text,integer,integer),public.hanip_admin_member_private(uuid,text,text),
    public.hanip_admin_member_access_log(uuid,uuid,timestamptz,timestamptz,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.hanip_admin_users(text,integer,integer),public.hanip_admin_member_private(uuid,text,text),
    public.hanip_admin_member_access_log(uuid,uuid,timestamptz,timestamptz,integer,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
