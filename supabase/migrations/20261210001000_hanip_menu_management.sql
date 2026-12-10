begin;

create table private.hanip_menu_operations (
    menu_id bigint primary key references public.menus(id) on delete cascade,
    sale_status text not null check (sale_status in ('on_sale', 'discontinued', 'unreleased')),
    price_verified_at timestamptz not null,
    soldout_on date
);

create table private.hanip_menu_price_history (
    id bigint generated always as identity primary key,
    menu_id bigint not null references public.menus(id) on delete cascade,
    old_price integer check (old_price >= 0),
    new_price integer not null check (new_price >= 0),
    changed_at timestamptz not null default clock_timestamp(),
    changed_by uuid references auth.users(id) on delete set null
);

create index hanip_price_history_menu_latest on private.hanip_menu_price_history (menu_id, changed_at desc, id desc);

alter table private.hanip_menu_operations enable row level security;
alter table private.hanip_menu_price_history enable row level security;
revoke all on private.hanip_menu_operations, private.hanip_menu_price_history from public, anon, authenticated, service_role;

create function private.hanip_require_manager(p_restaurant_id bigint)
returns uuid language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
begin
    if not coalesce(private.is_server_admin() or private.owns_restaurant(p_restaurant_id), false) then
        raise sqlstate 'PT403' using message = 'FORBIDDEN';
    end if;
    return caller;
end;
$$;

revoke all on function private.hanip_require_manager(bigint) from public, anon, authenticated, service_role;

create function public.hanip_menu_operations(p_menu_ids bigint[])
returns table (menu_id text, sale_status text, price_verified_at timestamptz, soldout_on date)
language sql stable security definer set search_path = pg_catalog as $$
    select m.id::text, o.sale_status, o.price_verified_at,
        case when o.soldout_on = (now() at time zone 'Asia/Seoul')::date then o.soldout_on end
    from public.menus m join private.hanip_menu_operations o on o.menu_id = m.id
    where m.id = any(p_menu_ids) and cardinality(p_menu_ids) <= 100
      and (m.active or (auth.uid() is not null and (private.is_server_admin() or private.owns_restaurant(m.restaurant_id))));
$$;

create function public.hanip_save_menu(
    p_restaurant_id bigint, p_menu_id bigint, p_expected_updated_at timestamptz,
    p_name text, p_price integer, p_sale_status text, p_soldout_today boolean, p_category text
)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    target_restaurant bigint := p_restaurant_id;
    caller uuid;
    current_menu public.menus;
    checked_at timestamptz;
begin
    if p_menu_id is not null then
        select restaurant_id into target_restaurant from public.menus where id = p_menu_id;
        if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    end if;
    caller := private.hanip_require_manager(target_restaurant);
    if p_name is null or char_length(trim(p_name)) not between 1 and 160 or p_price is null or p_price < 0
       or p_sale_status is null or p_sale_status not in ('on_sale', 'discontinued', 'unreleased')
       or p_soldout_today is null or (p_soldout_today and p_sale_status <> 'on_sale') then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;

    if p_menu_id is null then
        if not exists (select 1 from public.restaurants where id = target_restaurant) then
            raise sqlstate 'PT404' using message = 'NOT_FOUND';
        end if;
        insert into public.menus (restaurant_id, name, price_krw, cuisine_category, active)
        values (target_restaurant, trim(p_name), p_price, coalesce(p_category, 'OTHER'), p_sale_status = 'on_sale')
        returning * into current_menu;
    else
        select * into current_menu from public.menus where id = p_menu_id for update;
        if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
        if current_menu.restaurant_id is distinct from target_restaurant or current_menu.updated_at is distinct from p_expected_updated_at then
            raise sqlstate 'PT409' using message = 'STALE_WRITE';
        end if;
        if p_price is distinct from current_menu.price_krw then
            insert into private.hanip_menu_price_history (menu_id, old_price, new_price, changed_by)
            values (current_menu.id, current_menu.price_krw, p_price, caller);
        end if;
        update public.menus set name = trim(p_name), price_krw = p_price, active = p_sale_status = 'on_sale'
        where id = p_menu_id returning * into current_menu;
    end if;

    checked_at := clock_timestamp();
    insert into private.hanip_menu_operations (menu_id, sale_status, price_verified_at, soldout_on)
    values (current_menu.id, p_sale_status, checked_at, case when p_soldout_today then (checked_at at time zone 'Asia/Seoul')::date end)
    on conflict (menu_id) do update set sale_status = excluded.sale_status, price_verified_at = excluded.price_verified_at,
        soldout_on = excluded.soldout_on;

    return jsonb_build_object('id', current_menu.id::text, 'restaurant_id', target_restaurant::text, 'updated_at', current_menu.updated_at);
end;
$$;

create function public.hanip_menu_price_history(p_menu_id bigint, p_limit integer, p_offset integer)
returns table (old_price integer, new_price integer, changed_at timestamptz, actor_name text)
language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    target_restaurant bigint;
begin
    select restaurant_id into target_restaurant from public.menus where id = p_menu_id;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    perform private.hanip_require_manager(target_restaurant);
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    return query select h.old_price, h.new_price, h.changed_at, coalesce(p.display_name, '가게 관리자')
    from private.hanip_menu_price_history h left join public.profiles p on p.user_id = h.changed_by
    where h.menu_id = p_menu_id order by h.changed_at desc, h.id desc limit p_limit offset p_offset;
end;
$$;

revoke all on function public.hanip_menu_operations(bigint[]),
    public.hanip_save_menu(bigint, bigint, timestamptz, text, integer, text, boolean, text),
    public.hanip_menu_price_history(bigint, integer, integer) from public, anon, authenticated, service_role;
grant execute on function public.hanip_menu_operations(bigint[]) to anon, authenticated;
grant execute on function public.hanip_save_menu(bigint, bigint, timestamptz, text, integer, text, boolean, text),
    public.hanip_menu_price_history(bigint, integer, integer) to authenticated;

notify pgrst, 'reload schema';
commit;
