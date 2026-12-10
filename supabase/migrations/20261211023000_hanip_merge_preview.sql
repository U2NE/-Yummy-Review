begin;

create function public.hanip_merge_preview(p_type text,p_source bigint,p_target bigint)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare
    a public.menus; b public.menus;
    r public.restaurants; s public.restaurants;
    source_data jsonb; target_data jsonb; counts jsonb;
    conflicts text[]:='{}'; blocked text[]:='{}';
begin
    perform private.hanip_require_author(false);
    if not private.is_server_admin() then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_type is null or p_type not in ('menu','restaurant') or p_source is null or p_target is null or p_source<1 or p_target<1 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    if p_source=p_target then
        return jsonb_build_object('can_merge',false,'counts','{}'::jsonb,'conflicts','[]'::jsonb,'blocked',jsonb_build_array('same_record'));
    end if;
    if p_type='menu' then
        select * into a from public.menus where id=p_source;
        select * into b from public.menus where id=p_target;
        if a.id is null or b.id is null then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
        if a.restaurant_id<>b.restaurant_id then blocked:=array_append(blocked,'different_restaurant'); end if;
        if exists(select 1 from private.hanip_menu_contributions c where c.menu_id in (p_source,p_target) and c.state<>'approved') then
            blocked:=array_append(blocked,'unverified_menu');
        end if;
        if exists(select 1 from private.hanip_review_drafts d join private.hanip_review_drafts e using(author_id)
            where d.menu_id=p_source and e.menu_id=p_target) then blocked:=array_append(blocked,'overlapping_drafts'); end if;
        if exists(select 1 from public.reviews d where d.menu_id=p_source) then blocked:=array_append(blocked,'legacy_reviews'); end if;
        if a.price_krw is distinct from b.price_krw then conflicts:=array_append(conflicts,'price'); end if;
        if a.name is distinct from b.name then conflicts:=array_append(conflicts,'name'); end if;
        if a.active is distinct from b.active or (select sale_status from private.hanip_menu_operations where menu_id=p_source)
            is distinct from (select sale_status from private.hanip_menu_operations where menu_id=p_target) then
            conflicts:=array_append(conflicts,'sale_status');
        end if;
        if (select components from private.hanip_menu_details where menu_id=p_source)
            is distinct from (select components from private.hanip_menu_details where menu_id=p_target) then
            conflicts:=array_append(conflicts,'components');
        end if;
        source_data:=jsonb_build_object('id',a.id::text,'name',a.name,'restaurant_id',a.restaurant_id::text,'price_krw',a.price_krw,'updated_at',a.updated_at);
        target_data:=jsonb_build_object('id',b.id::text,'name',b.name,'restaurant_id',b.restaurant_id::text,'price_krw',b.price_krw,'updated_at',b.updated_at);
        counts:=jsonb_build_object('reviews',(select count(*) from private.hanip_reviews where menu_id=p_source),
            'drafts',(select count(*) from private.hanip_review_drafts where menu_id=p_source),
            'corrections',(select count(*) from private.hanip_corrections where menu_id=p_source),
            'price_history',(select count(*) from private.hanip_menu_price_history where menu_id=p_source),
            'photos',(select count(*) from private.hanip_catalog_menu_photos where menu_id=p_source)
                +(a.photo_media_id is not null)::integer+(a.hanip_instagram_post_code is not null)::integer);
    else
        select * into r from public.restaurants where id=p_source;
        select * into s from public.restaurants where id=p_target;
        if r.id is null or s.id is null then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
        if r.name is distinct from s.name then conflicts:=array_append(conflicts,'name'); end if;
        if r.address is distinct from s.address then conflicts:=array_append(conflicts,'address'); end if;
        if r.hanip_phone is distinct from s.hanip_phone then conflicts:=array_append(conflicts,'phone'); end if;
        if (r.hanip_closed_at is null)<>(s.hanip_closed_at is null) then conflicts:=array_append(conflicts,'business_status'); end if;
        if exists(select 1 from private.hanip_restaurant_hours old_hours join private.hanip_restaurant_hours kept_hours using(season)
            where old_hours.restaurant_id=p_source and kept_hours.restaurant_id=p_target) or exists (
            select 1 from private.hanip_restaurant_day_overrides old_day join private.hanip_restaurant_day_overrides kept_day using(service_date)
            where old_day.restaurant_id=p_source and kept_day.restaurant_id=p_target) then conflicts:=array_append(conflicts,'hours'); end if;
        if exists(select 1 from private.restaurant_owners where restaurant_id=p_source) or exists (
            select 1 from private.hanip_restaurant_staff where restaurant_id=p_source and revoked_at is null) then
            conflicts:=array_append(conflicts,'manager_access');
        end if;
        source_data:=jsonb_build_object('id',r.id::text,'name',r.name,'address',r.address,'updated_at',r.updated_at);
        target_data:=jsonb_build_object('id',s.id::text,'name',s.name,'address',s.address,'updated_at',s.updated_at);
        counts:=jsonb_build_object('menus',(select count(*) from public.menus where restaurant_id=p_source),
            'reviews',(select count(*) from private.hanip_reviews where restaurant_id=p_source),
            'corrections',(select count(*) from private.hanip_corrections where restaurant_id=p_source),
            'categories',(select count(*) from public.hanip_restaurant_food_categories where restaurant_id=p_source),
            'hours',(select count(*) from private.hanip_restaurant_hours where restaurant_id=p_source)
                +(select count(*) from private.hanip_restaurant_day_overrides where restaurant_id=p_source),
            'photos',(r.hanip_photo_url is not null)::integer+(r.hanip_instagram_post_code is not null)::integer);
    end if;
    return jsonb_build_object('type',p_type,'source',source_data,'target',target_data,'counts',counts,
        'conflicts',conflicts,'blocked',blocked,'can_merge',cardinality(blocked)=0);
end;
$$;

revoke all on function public.hanip_merge_preview(text,bigint,bigint) from public,anon,authenticated,service_role;
grant execute on function public.hanip_merge_preview(text,bigint,bigint) to authenticated;
notify pgrst, 'reload schema';
commit;
