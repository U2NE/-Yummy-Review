begin;

alter table public.restaurants add column hanip_closed_at timestamptz;

create table private.hanip_restaurant_status_log (
    id bigint generated always as identity primary key,
    restaurant_id bigint not null references public.restaurants(id) on delete restrict,
    actor_id uuid references auth.users(id) on delete set null,
    is_closed boolean not null,
    reason text not null check (char_length(reason) between 1 and 500),
    created_at timestamptz not null default clock_timestamp()
);
alter table private.hanip_restaurant_status_log enable row level security;
revoke all on private.hanip_restaurant_status_log from public, anon, authenticated, service_role;

create function public.hanip_set_restaurant_closed(p_restaurant_id bigint, p_closed boolean, p_reason text)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    currently_closed boolean;
begin
    if not private.is_server_admin() then raise sqlstate 'PT403' using message = 'ADMIN_REQUIRED'; end if;
    if p_closed is null or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    select hanip_closed_at is not null into currently_closed from public.restaurants
    where id = p_restaurant_id for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    if currently_closed = p_closed then return; end if;
    update public.restaurants set hanip_closed_at = case when p_closed then clock_timestamp() end
    where id = p_restaurant_id;
    insert into private.hanip_restaurant_status_log (restaurant_id, actor_id, is_closed, reason)
    values (p_restaurant_id, caller, p_closed, trim(p_reason));
end;
$$;
revoke all on function public.hanip_set_restaurant_closed(bigint, boolean, text) from public, anon, authenticated, service_role;
grant execute on function public.hanip_set_restaurant_closed(bigint, boolean, text) to authenticated;

create function private.hanip_menu_is_public(p_menu_id bigint, p_active boolean)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
    select p_active or exists (select 1 from private.hanip_menu_operations
        where menu_id = p_menu_id and sale_status = 'discontinued');
$$;
revoke all on function private.hanip_menu_is_public(bigint, boolean) from public, anon, authenticated, service_role;

create view public.hanip_archived_menus with (security_barrier = true) as
    select m.id, m.restaurant_id, m.name, m.description, m.price_krw, m.cuisine_category, m.photo_media_id,
        m.hanip_instagram_post_code, m.active, m.hanip_menu_type_id, m.hanip_portion, m.updated_at
    from public.menus m join private.hanip_menu_operations o on o.menu_id = m.id
    where not m.active and o.sale_status = 'discontinued';
revoke all on public.hanip_archived_menus from public, anon, authenticated, service_role;
grant select on public.hanip_archived_menus to anon, authenticated;

create function private.hanip_guard_closed_restaurant_review()
returns trigger language plpgsql security definer set search_path = pg_catalog as $$
declare
    target_restaurant bigint := new.restaurant_id;
begin
    if target_restaurant is null then
        select restaurant_id into target_restaurant from public.menus where id = new.menu_id and active for share;
    end if;
    perform 1 from public.restaurants where id = target_restaurant and hanip_closed_at is null for share;
    if not found then raise sqlstate 'PT409' using message = 'TARGET_NOT_REVIEWABLE'; end if;
    return new;
end;
$$;
revoke all on function private.hanip_guard_closed_restaurant_review() from public, anon, authenticated, service_role;
create trigger hanip_guard_closed_restaurant_review before insert on private.hanip_reviews
for each row execute function private.hanip_guard_closed_restaurant_review();

create or replace function public.hanip_menu_ratings(p_menu_ids bigint[])
returns table (
    menu_id text, review_count bigint, rater_count bigint,
    rating numeric, taste_rating numeric, value_rating numeric, portion_rating numeric
) language sql stable security definer set search_path = pg_catalog as $$
    with requested as (
        select m.id from public.menus m where private.hanip_menu_is_public(m.id, m.active) and m.id = any(p_menu_ids) and cardinality(p_menu_ids) <= 100
    ), latest as (
        select distinct on (r.menu_id, r.author_id) r.*
        from private.hanip_reviews r join requested m on m.id = r.menu_id
        order by r.menu_id, r.author_id, r.created_at desc, r.id desc
    ), eligible as (
        select * from latest where deleted_at is null and moderation_status = 'published'
    ), counts as (
        select r.menu_id, count(*) as total
        from private.hanip_reviews r join requested m on m.id = r.menu_id
        where r.deleted_at is null and r.moderation_status = 'published' group by r.menu_id
    )
    select m.id::text, coalesce(c.total, 0), count(e.id),
        case when count(e.id) >= 3 then round(avg(e.overall_score), 1) end,
        case when count(e.taste_score) >= 3 then round(avg(e.taste_score), 1) end,
        case when count(e.value_score) >= 3 then round(avg(e.value_score), 1) end,
        case when count(e.portion_score) >= 3 then round(avg(e.portion_score), 1) end
    from requested m left join eligible e on e.menu_id = m.id left join counts c on c.menu_id = m.id
    group by m.id, c.total;
$$;

create or replace function public.hanip_menu_reviews(p_menu_id bigint, p_limit integer, p_offset integer, p_mine boolean default false)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid;
    total bigint;
    items jsonb;
begin
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    if p_mine then
        caller := auth.uid();
        if caller is null then raise sqlstate 'PT401' using message = 'AUTH_REQUIRED'; end if;
    elsif not exists (select 1 from public.menus m where m.id = p_menu_id and private.hanip_menu_is_public(m.id, m.active)) then
        raise sqlstate 'PT404' using message = 'NOT_FOUND';
    end if;
    with visible as (
        select r.* from private.hanip_reviews r
        where (p_mine and r.author_id = caller and r.content_purged_at is null) or
              (not p_mine and r.menu_id = p_menu_id and r.deleted_at is null and r.moderation_status = 'published')
    )
    select (select count(*) from visible),
        coalesce((select jsonb_agg(private.hanip_review_json(r) order by r.created_at desc, r.id desc)
                  from (select * from visible order by created_at desc, id desc limit p_limit offset p_offset) r), '[]'::jsonb)
    into total, items;
    return jsonb_build_object('items', items, 'total', total);
end;
$$;


create or replace function public.hanip_menu_operations(p_menu_ids bigint[])
returns table (menu_id text, sale_status text, price_verified_at timestamptz, soldout_on date)
language sql stable security definer set search_path = pg_catalog as $$
    select m.id::text, o.sale_status, o.price_verified_at,
        case when o.soldout_on = (now() at time zone 'Asia/Seoul')::date then o.soldout_on end
    from public.menus m join private.hanip_menu_operations o on o.menu_id = m.id
    where m.id = any(p_menu_ids) and cardinality(p_menu_ids) <= 100
      and (m.active or o.sale_status = 'discontinued' or private.hanip_can_manage_restaurant(m.restaurant_id));
$$;


create or replace function private.is_public_media_id(p_media_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.media_assets AS a
        WHERE a.id = p_media_id
          AND a.lifecycle_status = 'ACTIVE'
          AND (
              (a.media_kind = 'MENU' AND EXISTS (
                  SELECT 1 FROM public.menus AS m
                  WHERE m.photo_media_id = a.id AND private.hanip_menu_is_public(m.id, m.active)
              ))
              OR
              (a.media_kind = 'REVIEW' AND EXISTS (
                  SELECT 1
                  FROM public.review_photos AS rp
                  JOIN public.reviews AS r ON r.id = rp.review_id
                  JOIN public.menus AS m ON m.id = r.menu_id
                  WHERE rp.media_id = a.id AND m.active = true
              ))
          )
    );
$$;


notify pgrst, 'reload schema';
commit;
