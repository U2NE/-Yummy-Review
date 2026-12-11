begin;

alter table public.menus add column hanip_merged_into bigint references public.menus(id) on delete restrict,
    add constraint hanip_menu_merge_distinct check (hanip_merged_into is null or (hanip_merged_into<>id and not active));
alter table public.restaurants add column hanip_merged_into bigint references public.restaurants(id) on delete restrict,
    add constraint hanip_restaurant_merge_distinct check (hanip_merged_into<>id);
create index hanip_merged_menu_target on public.menus(hanip_merged_into) where hanip_merged_into is not null;
create index hanip_merged_restaurant_target on public.restaurants(hanip_merged_into) where hanip_merged_into is not null;
create policy hanip_hide_merged_restaurants on public.restaurants as restrictive for select to anon,authenticated
    using (hanip_merged_into is null);

create table private.hanip_merge_history (
    id bigint generated always as identity primary key,
    kind text not null check(kind in ('menu','restaurant')),
    source_id bigint not null,
    target_id bigint not null check(target_id<>source_id),
    actor_id uuid references auth.users(id) on delete set null,
    reason text not null check(char_length(trim(reason)) between 1 and 500),
    preview jsonb not null,
    created_at timestamptz not null default clock_timestamp(),
    unique(kind,source_id)
);
alter table private.hanip_merge_history enable row level security;
revoke all on private.hanip_merge_history from public,anon,authenticated,service_role;

create function private.hanip_guard_merged_catalog()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin
    if old.hanip_merged_into is not null and (new.hanip_merged_into is null or new.hanip_merged_into=old.hanip_merged_into) then
        raise sqlstate 'PT409' using message='CATALOG_ALREADY_MERGED';
    end if;
    return new;
end;
$$;
revoke all on function private.hanip_guard_merged_catalog() from public,anon,authenticated,service_role;
create trigger hanip_guard_merged_menu before update on public.menus for each row execute function private.hanip_guard_merged_catalog();
create trigger hanip_guard_merged_restaurant before update on public.restaurants for each row execute function private.hanip_guard_merged_catalog();

create function private.hanip_guard_old_restaurant_target()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
begin
    if new.restaurant_id is not null and exists(select 1 from public.restaurants r where r.id=new.restaurant_id and r.hanip_merged_into is not null) then
        raise sqlstate 'PT409' using message='CATALOG_ALREADY_MERGED';
    end if;
    return new;
end;
$$;
revoke all on function private.hanip_guard_old_restaurant_target() from public,anon,authenticated,service_role;
create trigger hanip_guard_old_menu_restaurant before insert or update of restaurant_id on public.menus
for each row execute function private.hanip_guard_old_restaurant_target();
create trigger hanip_guard_old_correction_restaurant before insert or update of restaurant_id on private.hanip_corrections
for each row execute function private.hanip_guard_old_restaurant_target();
create trigger hanip_guard_old_owner_request_restaurant before insert on private.hanip_owner_requests
for each row execute function private.hanip_guard_old_restaurant_target();
create trigger hanip_guard_old_owner_restaurant before insert or update on private.restaurant_owners
for each row execute function private.hanip_guard_old_restaurant_target();
create trigger hanip_guard_old_staff_restaurant before insert or update of restaurant_id on private.hanip_restaurant_staff
for each row execute function private.hanip_guard_old_restaurant_target();

create or replace function private.hanip_menu_is_public(p_menu_id bigint,p_active boolean)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
    select exists(select 1 from public.menus m where m.id=p_menu_id and m.hanip_merged_into is null)
      and (p_active or exists (select 1 from private.hanip_menu_operations where menu_id=p_menu_id and sale_status='discontinued'));
$$;
create or replace view public.hanip_archived_menus with (security_barrier=true) as
    select m.id,m.restaurant_id,m.name,m.description,m.price_krw,m.cuisine_category,m.photo_media_id,
        m.hanip_instagram_post_code,m.active,m.hanip_menu_type_id,m.hanip_portion,m.updated_at
    from public.menus m join private.hanip_menu_operations o on o.menu_id=m.id
    where not m.active and o.sale_status='discontinued' and m.hanip_merged_into is null;

alter function public.hanip_merge_preview(text,bigint,bigint) set schema private;
revoke all on function private.hanip_merge_preview(text,bigint,bigint) from public,anon,authenticated,service_role;

create function public.hanip_merge_preview(p_type text,p_source bigint,p_target bigint)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare result jsonb;
begin
    result:=private.hanip_merge_preview(p_type,p_source,p_target);
    if (p_type='menu' and exists(select 1 from public.menus m where m.id in (p_source,p_target) and m.hanip_merged_into is not null))
        or (p_type='restaurant' and exists(select 1 from public.restaurants r where r.id in (p_source,p_target) and r.hanip_merged_into is not null)) then
        result:=result || jsonb_build_object('can_merge',false,'blocked',(result->'blocked') || jsonb_build_array('already_merged'));
    end if;
    if p_type='menu' and exists(select 1 from public.menus m where m.id=p_target and m.hanip_merged_into is null
        and not private.hanip_menu_is_public(m.id,m.active)) then
        result:=result || jsonb_build_object('can_merge',false,'blocked',(result->'blocked') || jsonb_build_array('target_unpublished'));
    end if;
    return result;
end;
$$;

create function public.hanip_merge_catalog(p_type text,p_source bigint,p_target bigint,p_reason text,p_preview jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid:=private.hanip_require_author(false);
    current_preview jsonb;
    merge_id bigint;
    merged_at timestamptz:=clock_timestamp();
begin
    if not private.is_server_admin() then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_type is null or p_type not in ('menu','restaurant') or p_source is null or p_target is null
        or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 or jsonb_typeof(p_preview) is distinct from 'object' then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    perform pg_advisory_xact_lock(28411,774);
    if p_type='menu' then
        perform 1 from public.menus where id in (p_source,p_target) order by id for update;
    else
        perform 1 from public.restaurants where id in (p_source,p_target) order by id for update;
    end if;
    current_preview:=public.hanip_merge_preview(p_type,p_source,p_target);
    if not coalesce((current_preview->>'can_merge')::boolean,false) then raise sqlstate 'PT409' using message='CATALOG_MERGE_BLOCKED'; end if;
    if current_preview is distinct from p_preview then raise sqlstate 'PT409' using message='STALE_WRITE'; end if;

    if p_type='menu' then
        update private.hanip_reviews set menu_id=p_target where menu_id=p_source;
        update private.hanip_review_drafts set menu_id=p_target where menu_id=p_source;
        update private.hanip_menu_price_history set menu_id=p_target where menu_id=p_source;
        update private.hanip_corrections set menu_id=p_target where menu_id=p_source;
        update private.hanip_menu_operations kept set soldout_on=old.soldout_on
        from private.hanip_menu_operations old where old.menu_id=p_source and kept.menu_id=p_target
            and kept.soldout_on is null and kept.sale_status='on_sale' and old.soldout_on=(merged_at at time zone 'Asia/Seoul')::date;
        insert into public.menu_wishlists(user_id,menu_id)
        select user_id,p_target from public.menu_wishlists where menu_id=p_source on conflict do nothing;
        delete from public.menu_wishlists where menu_id=p_source;
        update public.menus set hanip_merged_into=p_target where hanip_merged_into=p_source;
        update public.menus set hanip_merged_into=p_target,active=false where id=p_source;
    else
        update public.menus set restaurant_id=p_target where restaurant_id=p_source and hanip_merged_into is null;
        update private.hanip_reviews set restaurant_id=p_target where restaurant_id=p_source;
        update private.hanip_corrections set restaurant_id=p_target where restaurant_id=p_source;
        with restaurant_codes as (
            select unnest(r.hanip_food_codes) as code from public.restaurants r where r.id in (p_source,p_target)
            union select hanip_cuisine_category from public.restaurants where id in (p_source,p_target)
            union select cuisine_category from public.menus where restaurant_id=p_target and active
        ), categories as (
            select category_id from public.hanip_restaurant_food_categories where restaurant_id in (p_source,p_target)
            union select c.id from public.hanip_catalog_categories c join restaurant_codes f on c.legacy_value=f.code where c.kind='foods'
        )
        insert into public.hanip_restaurant_food_categories(restaurant_id,category_id)
        select p_target,category_id from categories on conflict do nothing;
        insert into private.hanip_restaurant_hours(restaurant_id,season,weekday,slot_no,opens_at,closes_at,closes_next_day)
        select p_target,old.season,old.weekday,old.slot_no,old.opens_at,old.closes_at,old.closes_next_day
        from private.hanip_restaurant_hours old where old.restaurant_id=p_source and not exists (
            select 1 from private.hanip_restaurant_hours kept where kept.restaurant_id=p_target and kept.season=old.season
        );
        insert into private.hanip_restaurant_day_overrides(restaurant_id,service_date,is_closed,opens_at,closes_at,closes_next_day)
        select p_target,service_date,is_closed,opens_at,closes_at,closes_next_day from private.hanip_restaurant_day_overrides
        where restaurant_id=p_source on conflict do nothing;
        with owners as (
            delete from private.restaurant_owners where restaurant_id=p_source returning user_id
        ), staff as (
            update private.hanip_restaurant_staff set revoked_at=merged_at where restaurant_id=p_source and revoked_at is null
            returning user_id,manager_role
        )
        insert into private.hanip_restaurant_access_log(restaurant_id,user_id,actor_id,manager_role,action,reason)
        select p_source,user_id,caller,'owner','revoke','가게 병합' from owners
        union all select p_source,user_id,caller,manager_role,'revoke','가게 병합' from staff;
        update public.restaurants dest set
            hanip_photo_url=coalesce(dest.hanip_photo_url,orig.hanip_photo_url),
            hanip_photo_source_url=case when dest.hanip_photo_url is null then orig.hanip_photo_source_url else dest.hanip_photo_source_url end,
            hanip_photo_caption=case when dest.hanip_photo_url is null then orig.hanip_photo_caption else dest.hanip_photo_caption end,
            hanip_instagram_post_code=coalesce(dest.hanip_instagram_post_code,orig.hanip_instagram_post_code),
            hanip_hours_verified_at=coalesce(dest.hanip_hours_verified_at,orig.hanip_hours_verified_at)
        from public.restaurants orig where orig.id=p_source and dest.id=p_target;
        update public.restaurants set hanip_merged_into=p_target where hanip_merged_into=p_source;
        update public.restaurants set hanip_merged_into=p_target,hanip_closed_at=coalesce(hanip_closed_at,merged_at) where id=p_source;
    end if;
    insert into private.hanip_merge_history(kind,source_id,target_id,actor_id,reason,preview)
    values(p_type,p_source,p_target,caller,trim(p_reason),current_preview) returning id into merge_id;
    return jsonb_build_object('source_id',p_source::text,'target_id',p_target::text,'merge_id',merge_id::text);
end;
$$;

create function public.hanip_catalog_redirect(p_type text,p_source bigint)
returns text language sql stable security definer set search_path=pg_catalog as $$
    select case p_type
        when 'menu' then (select hanip_merged_into::text from public.menus where id=p_source)
        when 'restaurant' then (select hanip_merged_into::text from public.restaurants where id=p_source)
    end;
$$;

create function private.hanip_can_read_merged_legacy_photo(p_id uuid)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
    select exists(select 1 from public.media_assets asset
        join public.menus source on source.photo_media_id=asset.id
        join public.menus target on target.id=source.hanip_merged_into
        where asset.id=p_id and asset.media_kind='MENU' and asset.lifecycle_status='ACTIVE'
            and private.hanip_menu_is_public(target.id,target.active));
$$;
create function private.hanip_can_read_merged_photo_path(p_bucket text,p_name text)
returns boolean language sql stable security definer set search_path=pg_catalog as $$
    select case p_bucket
        when 'yum-review-media' then exists(select 1 from public.media_assets asset
            where asset.object_path=p_name and private.hanip_can_read_merged_legacy_photo(asset.id))
        when 'hanip-reviewed-photos' then exists(select 1 from private.hanip_catalog_menu_photos l
            join private.hanip_media_items a on a.id=l.media_id and a.purpose='catalog' and a.status='ready'
            join public.menus source on source.id=l.menu_id join public.menus target on target.id=source.hanip_merged_into
            where l.media_id=case when p_name ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]webp$' then left(p_name,36)::uuid end
                and private.hanip_menu_is_public(target.id,target.active))
        else false end;
$$;
revoke all on function private.hanip_can_read_merged_legacy_photo(uuid),private.hanip_can_read_merged_photo_path(text,text)
    from public,anon,authenticated,service_role;
grant execute on function private.hanip_can_read_merged_legacy_photo(uuid),private.hanip_can_read_merged_photo_path(text,text) to anon,authenticated;
create policy hanip_merged_menu_legacy_assets on public.media_assets for select to anon,authenticated
    using (private.hanip_can_read_merged_legacy_photo(id));
create policy hanip_merged_catalog_photo_read on storage.objects for select to anon,authenticated
    using (bucket_id in ('hanip-reviewed-photos','yum-review-media') and private.hanip_can_read_merged_photo_path(bucket_id,name));

create function public.hanip_merged_menu_photos(p_menu_id bigint)
returns table(legacy_photo uuid,catalog_photo uuid,instagram_code text)
language sql stable security definer set search_path=pg_catalog as $$
    select source.photo_media_id,l.media_id,source.hanip_instagram_post_code
    from public.menus target join public.menus source on source.hanip_merged_into=target.id
    left join private.hanip_catalog_menu_photos l on l.menu_id=source.id
    where target.id=p_menu_id and private.hanip_menu_is_public(target.id,target.active)
        and (source.photo_media_id is not null or l.media_id is not null or source.hanip_instagram_post_code is not null)
    order by source.id;
$$;
create function public.hanip_merged_restaurant_photos(p_restaurant_id bigint)
returns table(photo_url text,instagram_code text)
language sql stable security definer set search_path=pg_catalog as $$
    select source.hanip_photo_url,source.hanip_instagram_post_code
    from public.restaurants source where source.hanip_merged_into=p_restaurant_id
        and (source.hanip_photo_url is not null or source.hanip_instagram_post_code is not null)
    order by source.id;
$$;

revoke all on function public.hanip_merge_preview(text,bigint,bigint),public.hanip_merge_catalog(text,bigint,bigint,text,jsonb),
    public.hanip_catalog_redirect(text,bigint),public.hanip_merged_menu_photos(bigint),public.hanip_merged_restaurant_photos(bigint)
    from public,anon,authenticated,service_role;
grant execute on function public.hanip_merge_preview(text,bigint,bigint),public.hanip_merge_catalog(text,bigint,bigint,text,jsonb) to authenticated;
grant execute on function public.hanip_catalog_redirect(text,bigint),public.hanip_merged_menu_photos(bigint),
    public.hanip_merged_restaurant_photos(bigint) to anon,authenticated;
notify pgrst, 'reload schema';
commit;
