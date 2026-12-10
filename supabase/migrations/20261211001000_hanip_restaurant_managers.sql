begin;

create table private.hanip_restaurant_staff (
    restaurant_id bigint not null references public.restaurants(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    manager_role text not null check (manager_role in ('staff', 'contractor')),
    granted_at timestamptz not null default clock_timestamp(),
    revoked_at timestamptz,
    primary key (restaurant_id, user_id)
);
create index hanip_active_staff_restaurants on private.hanip_restaurant_staff (user_id, restaurant_id)
    where revoked_at is null;

create table private.hanip_restaurant_access_log (
    id bigint generated always as identity primary key,
    restaurant_id bigint not null references public.restaurants(id) on delete cascade,
    user_id uuid not null,
    actor_id uuid,
    manager_role text not null check (manager_role in ('owner', 'staff', 'contractor')),
    action text not null check (action in ('grant', 'revoke')),
    phone_verified_at timestamptz,
    reason text not null check (char_length(reason) between 1 and 500),
    created_at timestamptz not null default clock_timestamp()
);
create index hanip_restaurant_access_log_latest on private.hanip_restaurant_access_log (restaurant_id, user_id, id desc);

alter table private.hanip_restaurant_staff enable row level security;
alter table private.hanip_restaurant_access_log enable row level security;
revoke all on private.hanip_restaurant_staff, private.hanip_restaurant_access_log from public, anon, authenticated, service_role;

create function private.hanip_can_manage_restaurant(p_restaurant_id bigint)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
    select auth.uid() is not null and not private.legacy_password_change_required()
       and (private.is_server_admin() or private.owns_restaurant(p_restaurant_id) or exists (
           select 1 from private.hanip_restaurant_staff s where s.restaurant_id = p_restaurant_id
               and s.user_id = auth.uid() and s.revoked_at is null
       ));
$$;
revoke all on function private.hanip_can_manage_restaurant(bigint) from public, anon, authenticated, service_role;

create or replace function private.hanip_require_manager(p_restaurant_id bigint)
returns uuid language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
begin
    if not private.hanip_can_manage_restaurant(p_restaurant_id) then
        raise sqlstate 'PT403' using message = 'FORBIDDEN';
    end if;
    return caller;
end;
$$;

create function public.hanip_management_access()
returns table (is_server_admin boolean, owner_restaurant_ids bigint[], managed_restaurant_ids bigint[])
language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid := auth.uid();
begin
    if caller is null then raise sqlstate 'PT401' using message = 'AUTH_REQUIRED'; end if;
    return query select a.is_server_admin, a.owner_restaurant_ids, array(
        select unnest(a.owner_restaurant_ids)
        union
        select s.restaurant_id from private.hanip_restaurant_staff s
        where s.user_id = caller and s.revoked_at is null
        order by 1
    ) from public.get_my_access() a;
end;
$$;

create or replace function public.hanip_menu_operations(p_menu_ids bigint[])
returns table (menu_id text, sale_status text, price_verified_at timestamptz, soldout_on date)
language sql stable security definer set search_path = pg_catalog as $$
    select m.id::text, o.sale_status, o.price_verified_at,
        case when o.soldout_on = (now() at time zone 'Asia/Seoul')::date then o.soldout_on end
    from public.menus m join private.hanip_menu_operations o on o.menu_id = m.id
    where m.id = any(p_menu_ids) and cardinality(p_menu_ids) <= 100
      and (m.active or private.hanip_can_manage_restaurant(m.restaurant_id));
$$;

create function public.hanip_managed_menu_rows(p_restaurant_id bigint, p_after_id bigint)
returns table (
    id bigint, restaurant_id bigint, name text, description text, price_krw integer,
    cuisine_category text, photo_media_id uuid, hanip_instagram_post_code text, active boolean,
    hanip_menu_type_id bigint, hanip_portion text, updated_at timestamptz
)
language plpgsql stable security definer set search_path = pg_catalog as $$
begin
    perform private.hanip_require_manager(p_restaurant_id);
    return query select m.id, m.restaurant_id, m.name::text, m.description::text, m.price_krw,
        m.cuisine_category::text, m.photo_media_id, m.hanip_instagram_post_code::text, m.active,
        m.hanip_menu_type_id, m.hanip_portion::text, m.updated_at
    from public.menus m where m.restaurant_id = p_restaurant_id and m.id > coalesce(p_after_id, 0)
    order by m.id limit 100;
end;
$$;

create function public.hanip_restaurant_managers(p_restaurant_id bigint)
returns table (user_id uuid, nickname text, manager_role text, granted_at timestamptz, phone_verified_at timestamptz)
language plpgsql stable security definer set search_path = pg_catalog as $$
begin
    perform private.hanip_require_author(false);
    if not (private.is_server_admin() or private.owns_restaurant(p_restaurant_id)) then
        raise sqlstate 'PT403' using message = 'FORBIDDEN';
    end if;
    return query
    select o.user_id, coalesce(p.display_name, '회원')::text, 'owner'::text, o.created_at, event.phone_verified_at
    from private.restaurant_owners o
    left join public.profiles p on p.user_id = o.user_id
    left join lateral (
        select l.phone_verified_at from private.hanip_restaurant_access_log l
        where l.restaurant_id = o.restaurant_id and l.user_id = o.user_id and l.manager_role = 'owner'
            and l.action = 'grant' and l.created_at >= o.created_at
        order by l.id desc limit 1
    ) event on true
    where o.restaurant_id = p_restaurant_id
    union all
    select s.user_id, coalesce(p.display_name, '회원')::text, s.manager_role, s.granted_at, null::timestamptz
    from private.hanip_restaurant_staff s left join public.profiles p on p.user_id = s.user_id
    where s.restaurant_id = p_restaurant_id and s.revoked_at is null
      and not exists (select 1 from private.restaurant_owners o where o.restaurant_id = s.restaurant_id and o.user_id = s.user_id)
    order by 3, 4, 1;
end;
$$;

create function public.hanip_change_restaurant_manager(
    p_restaurant_id bigint, p_user_id uuid, p_role text, p_grant boolean, p_phone_verified boolean, p_reason text
)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    verified_at timestamptz;
begin
    if p_role is null or p_role not in ('owner', 'staff', 'contractor') or p_user_id is null or p_grant is null
       or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    -- Serialize ownership and delegation changes for this restaurant.
    perform 1 from public.restaurants where id = p_restaurant_id for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    if not (private.is_server_admin() or (p_role <> 'owner' and private.owns_restaurant(p_restaurant_id))) then
        raise sqlstate 'PT403' using message = 'FORBIDDEN';
    end if;
    if p_grant and not exists (select 1 from auth.users u where u.id = p_user_id) then
        raise sqlstate 'PT404' using message = 'ACCOUNT_NOT_FOUND';
    end if;

    if p_role = 'owner' then
        if p_grant then
            if p_phone_verified is not true then
                raise sqlstate 'PT422' using message = 'OWNER_PHONE_VERIFICATION_REQUIRED';
            end if;
            verified_at := clock_timestamp();
            insert into private.restaurant_owners (restaurant_id, user_id, assigned_by, created_at)
            values (p_restaurant_id, p_user_id, caller, verified_at) on conflict do nothing;
            if not found then return; end if;
            update private.hanip_restaurant_staff set revoked_at = verified_at
            where restaurant_id = p_restaurant_id and user_id = p_user_id and revoked_at is null;
        else
            delete from private.restaurant_owners where restaurant_id = p_restaurant_id and user_id = p_user_id;
            if not found then return; end if;
        end if;
    elsif p_grant then
        if exists (select 1 from private.restaurant_owners o where o.restaurant_id = p_restaurant_id and o.user_id = p_user_id) then
            raise sqlstate 'PT409' using message = 'ALREADY_RESTAURANT_OWNER';
        end if;
        insert into private.hanip_restaurant_staff as s (restaurant_id, user_id, manager_role)
        values (p_restaurant_id, p_user_id, p_role)
        on conflict (restaurant_id, user_id) do update
        set manager_role = excluded.manager_role, granted_at = excluded.granted_at, revoked_at = null
        where s.revoked_at is not null or s.manager_role <> excluded.manager_role;
        if not found then return; end if;
    else
        update private.hanip_restaurant_staff set revoked_at = clock_timestamp()
        where restaurant_id = p_restaurant_id and user_id = p_user_id and manager_role = p_role and revoked_at is null;
        if not found then return; end if;
    end if;

    insert into private.hanip_restaurant_access_log (restaurant_id, user_id, actor_id, manager_role, action, phone_verified_at, reason)
    values (p_restaurant_id, p_user_id, caller, p_role, case when p_grant then 'grant' else 'revoke' end, verified_at, trim(p_reason));
end;
$$;

revoke all on function public.hanip_management_access(), public.hanip_managed_menu_rows(bigint, bigint),
    public.hanip_restaurant_managers(bigint), public.hanip_change_restaurant_manager(bigint, uuid, text, boolean, boolean, text)
    from public, anon, authenticated, service_role;
grant execute on function public.hanip_management_access(), public.hanip_managed_menu_rows(bigint, bigint),
    public.hanip_restaurant_managers(bigint), public.hanip_change_restaurant_manager(bigint, uuid, text, boolean, boolean, text)
    to authenticated;

notify pgrst, 'reload schema';
commit;
