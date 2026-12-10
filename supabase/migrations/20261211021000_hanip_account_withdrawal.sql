begin;

alter table public.profiles add column withdrawn_at timestamptz;
create index hanip_withdrawn_profiles on public.profiles(withdrawn_at, user_id) where withdrawn_at is not null;
create policy hanip_active_public_profile on public.profiles as restrictive for select to anon,authenticated
    using (withdrawn_at is null);
create policy hanip_active_profile_updates on public.profiles as restrictive for update to authenticated
    using (withdrawn_at is null) with check (withdrawn_at is null);

create function private.hanip_is_withdrawn(p_user_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
    select exists (select 1 from public.profiles p where p.user_id=p_user_id and p.withdrawn_at is not null);
$$;
revoke all on function private.hanip_is_withdrawn(uuid) from public,anon,authenticated,service_role;

create or replace function private.hanip_require_author(p_school_required boolean)
returns uuid language plpgsql stable security definer set search_path=pg_catalog as $$
declare caller uuid:=auth.uid();
begin
    if caller is null or private.hanip_is_withdrawn(caller)
        or not exists(select 1 from auth.users where id=caller and deleted_at is null) then
        raise sqlstate 'PT401' using message='AUTH_REQUIRED';
    end if;
    if private.legacy_password_change_required() then raise sqlstate 'PT403' using message='PASSWORD_CHANGE_REQUIRED'; end if;
    if p_school_required and not private.hanip_school_verified() then raise sqlstate 'PT403' using message='SCHOOL_VERIFICATION_REQUIRED'; end if;
    return caller;
end;
$$;

create or replace function public.hanip_me()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare caller uuid:=auth.uid(); suspended boolean;
begin
    if caller is null or private.hanip_is_withdrawn(caller)
        or not exists(select 1 from auth.users where id=caller and deleted_at is null) then
        raise sqlstate 'PT401' using message='AUTH_REQUIRED';
    end if;
    suspended:=private.hanip_is_suspended(caller);
    return jsonb_build_object(
        'user_id',caller,'nickname',coalesce((select display_name from public.profiles where user_id=caller),'회원'),
        'school_verified',private.hanip_school_verified(),
        'writing_enabled',not private.legacy_password_change_required() and not suspended,
        'writing_suspended',suspended
    );
end;
$$;

create or replace function private.hanip_guard_suspended_write()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
    if private.hanip_is_withdrawn(auth.uid()) then raise sqlstate 'PT401' using message='AUTH_REQUIRED'; end if;
    if private.hanip_is_suspended(auth.uid()) then raise sqlstate 'PT403' using message='ACCOUNT_SUSPENDED'; end if;
    if tg_op='DELETE' then return old; end if;
    return new;
end;
$$;

create function private.hanip_guard_withdrawn_user()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
    if private.hanip_is_withdrawn(new.user_id) then raise sqlstate 'PT409' using message='ACCOUNT_WITHDRAWN'; end if;
    return new;
end;
$$;
revoke all on function private.hanip_guard_withdrawn_user() from public,anon,authenticated,service_role;
create trigger hanip_guard_withdrawn_role before insert or update on private.user_roles
for each row execute function private.hanip_guard_withdrawn_user();
create trigger hanip_guard_withdrawn_owner before insert or update on private.restaurant_owners
for each row execute function private.hanip_guard_withdrawn_user();
create trigger hanip_guard_withdrawn_staff before insert or update of user_id on private.hanip_restaurant_staff
for each row execute function private.hanip_guard_withdrawn_user();
create trigger hanip_guard_withdrawn_school before insert or update on private.hanip_school_challenges
for each row execute function private.hanip_guard_withdrawn_user();
create trigger hanip_guard_withdrawn_details before insert or update on private.hanip_member_details
for each row execute function private.hanip_guard_withdrawn_user();

create function public.hanip_begin_withdrawal(p_user_id uuid,p_delete_reviews boolean)
returns void language plpgsql security definer set search_path=pg_catalog as $$
declare withdrawn timestamptz:=clock_timestamp();
begin
    if p_user_id is null or p_delete_reviews is null then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
    perform pg_advisory_xact_lock(28411,773);
    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,64199));
    if private.hanip_is_withdrawn(p_user_id) then return; end if;
    if not exists(select 1 from auth.users where id=p_user_id and deleted_at is null) then
        raise sqlstate 'PT401' using message='AUTH_REQUIRED';
    end if;
    if exists(select 1 from private.user_roles where user_id=p_user_id and role_code='SERVER_ADMIN')
        and not exists(select 1 from private.user_roles r join auth.users u on u.id=r.user_id
            where r.user_id<>p_user_id and r.role_code='SERVER_ADMIN' and u.deleted_at is null
                and not private.hanip_is_suspended(r.user_id) and not private.hanip_is_withdrawn(r.user_id)) then
        raise sqlstate 'PT409' using message='LAST_ACTIVE_ADMIN';
    end if;

    insert into public.profiles(user_id,display_name,withdrawn_at) values(p_user_id,'탈퇴한 사용자',withdrawn)
    on conflict(user_id) do update set display_name=excluded.display_name,withdrawn_at=excluded.withdrawn_at;
    delete from private.hanip_member_details where user_id=p_user_id;
    delete from private.hanip_school_challenges where user_id=p_user_id;
    delete from private.legacy_user_identity where auth_user_id=p_user_id;
    delete from private.hanip_review_drafts where author_id=p_user_id;
    delete from private.user_roles where user_id=p_user_id;
    with owners as (
        delete from private.restaurant_owners where user_id=p_user_id returning restaurant_id
    ), staff as (
        update private.hanip_restaurant_staff set revoked_at=withdrawn where user_id=p_user_id and revoked_at is null
        returning restaurant_id,manager_role
    )
    insert into private.hanip_restaurant_access_log(restaurant_id,user_id,actor_id,manager_role,action,reason)
    select restaurant_id,p_user_id,p_user_id,'owner','revoke','계정 탈퇴' from owners
    union all
    select restaurant_id,p_user_id,p_user_id,manager_role,'revoke','계정 탈퇴' from staff;
    update private.hanip_media_items set uploader_id=null where uploader_id=p_user_id;
    if p_delete_reviews then
        update private.hanip_reviews set deleted_at=withdrawn,updated_at=withdrawn
        where author_id=p_user_id and deleted_at is null;
    end if;
end;
$$;

create function public.hanip_pending_withdrawals()
returns table (user_id uuid) language sql stable security definer set search_path=pg_catalog as $$
    select p.user_id from public.profiles p join auth.users u on u.id=p.user_id
    where p.withdrawn_at is not null and u.deleted_at is null order by p.withdrawn_at,p.user_id limit 20;
$$;
revoke all on function public.hanip_begin_withdrawal(uuid,boolean),public.hanip_pending_withdrawals()
    from public,anon,authenticated,service_role;
grant execute on function public.hanip_begin_withdrawal(uuid,boolean),public.hanip_pending_withdrawals() to service_role;
notify pgrst, 'reload schema';
commit;
