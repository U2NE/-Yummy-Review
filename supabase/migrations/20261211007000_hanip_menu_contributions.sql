begin;

alter table private.hanip_media_items drop constraint hanip_media_items_purpose_check,
    add constraint hanip_media_items_purpose_check check (purpose in ('review', 'evidence', 'catalog'));

create table private.hanip_catalog_menu_photos (
    menu_id bigint primary key references public.menus(id) on delete cascade,
    media_id uuid not null unique references private.hanip_media_items(id)
);
create table private.hanip_menu_contributions (
    menu_id bigint primary key references public.menus(id) on delete restrict,
    author_id uuid references auth.users(id) on delete set null,
    state text not null default 'pending' check (state in ('pending', 'approved', 'rejected')),
    created_at timestamptz not null default clock_timestamp(),
    decided_at timestamptz,
    decided_by uuid references auth.users(id) on delete set null,
    reason text,
    check ((state = 'pending') = (decided_at is null) and (decided_at is null) = (reason is null))
);
create index hanip_contributed_menus_pending on private.hanip_menu_contributions(created_at,menu_id) where state = 'pending';
create index hanip_contributed_menus_by_author on private.hanip_menu_contributions(author_id,created_at desc);
alter table private.hanip_catalog_menu_photos enable row level security;
alter table private.hanip_menu_contributions enable row level security;
revoke all on private.hanip_catalog_menu_photos, private.hanip_menu_contributions from public, anon, authenticated, service_role;

create trigger hanip_catalog_menu_photo_unlink after delete on private.hanip_catalog_menu_photos
for each row execute function private.hanip_retire_photo_link();

create function private.hanip_guard_rejected_menu() returns trigger
language plpgsql security definer set search_path = pg_catalog as $$
begin
    if exists (select 1 from private.hanip_menu_contributions c where c.menu_id=new.id and c.state='rejected') then
        raise sqlstate 'PT409' using message = 'CONTRIBUTION_ALREADY_DECIDED';
    end if;
    return new;
end;
$$;
revoke all on function private.hanip_guard_rejected_menu() from public, anon, authenticated, service_role;
create trigger hanip_guard_rejected_menu before update of active on public.menus for each row
when (new.active and not old.active) execute function private.hanip_guard_rejected_menu();

create function public.hanip_begin_catalog_media(p_restaurant_id bigint, p_member_submission boolean, p_rights_confirmed boolean)
returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare
    media_id uuid;
begin
    if p_member_submission is true then
        perform private.hanip_require_author(true);
        if not exists (select 1 from public.restaurants where id = p_restaurant_id and hanip_closed_at is null) then
            raise sqlstate 'PT404' using message = 'NOT_FOUND';
        end if;
    else
        perform private.hanip_require_manager(p_restaurant_id);
    end if;
    media_id := public.hanip_begin_review_media(p_rights_confirmed);
    update private.hanip_media_items set purpose = 'catalog' where id = media_id;
    return media_id;
end;
$$;

create function private.hanip_set_catalog_menu_photo(p_menu_id bigint, p_photo_id uuid, p_caller uuid)
returns void language plpgsql set search_path = pg_catalog as $$
declare
    current_photo uuid;
begin
    select media_id into current_photo from private.hanip_catalog_menu_photos where menu_id = p_menu_id;
    if current_photo is not distinct from p_photo_id then return; end if;
    if p_photo_id is not null then
        perform 1 from private.hanip_media_items where id = any(array[current_photo,p_photo_id]) order by id for update;
        if not exists (select 1 from private.hanip_media_items m
            where m.id = p_photo_id and m.purpose = 'catalog' and m.uploader_id = p_caller and m.status = 'ready'
                and not exists (select 1 from private.hanip_catalog_menu_photos l where l.media_id = m.id)
                and exists (select 1 from storage.objects o where o.bucket_id = 'hanip-reviewed-photos' and o.name = m.id::text || '.webp')
        ) then raise sqlstate 'PT403' using message = 'MEDIA_NOT_ATTACHABLE'; end if;
        update private.hanip_media_items set touched_at = clock_timestamp() where id = p_photo_id;
    end if;
    delete from private.hanip_catalog_menu_photos where menu_id = p_menu_id;
    if p_photo_id is not null then
        insert into private.hanip_catalog_menu_photos(menu_id,media_id) values(p_menu_id,p_photo_id);
    end if;
end;
$$;

create function public.hanip_contribute_menu(p_restaurant_id bigint,p_name text,p_price integer,p_category text,p_photo_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(true);
    new_id bigint;
begin
    if p_name is null or char_length(trim(p_name)) not between 1 and 100 or p_price is null or p_price < 0
        or p_category is null or p_category not in ('KOREAN','WESTERN','CHINESE','JAPANESE','SNACK','PUB','CAFE','OTHER')
        or p_photo_id is null then raise sqlstate 'PT422' using message = 'INVALID_INPUT'; end if;
    perform 1 from public.restaurants where id = p_restaurant_id and hanip_closed_at is null for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    if exists (select 1 from public.menus m
        where m.restaurant_id = p_restaurant_id and private.hanip_menu_is_public(m.id,m.active)
            and lower(regexp_replace(m.name,'[[:space:]]+','','g')) = lower(regexp_replace(trim(p_name),'[[:space:]]+','','g'))) then
        raise sqlstate 'PT409' using message = 'MENU_ALREADY_LISTED';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(caller::text, 27191));
    if (select count(*) from private.hanip_menu_contributions c where c.author_id = caller
        and c.created_at > clock_timestamp() - interval '1 day') >= 10 then
        raise sqlstate 'PT429' using message = 'MENU_CONTRIBUTION_RATE_LIMIT';
    end if;
    insert into public.menus(restaurant_id,name,price_krw,cuisine_category,active)
    values(p_restaurant_id,trim(p_name),p_price,p_category,true) returning id into new_id;
    perform private.hanip_set_catalog_menu_photo(new_id,p_photo_id,caller);
    insert into private.hanip_menu_contributions(menu_id,author_id) values(new_id,caller);
    return jsonb_build_object('id',new_id::text,'restaurant_id',p_restaurant_id::text);
end;
$$;

create function public.hanip_managed_menu_save_photo(
    p_restaurant_id bigint, p_menu_id bigint, p_expected_updated_at timestamptz,
    p_name text, p_price integer, p_sale_status text, p_soldout_today boolean, p_category text,
    p_set_type boolean, p_menu_type_id bigint, p_set_portion boolean, p_portion text,
    p_set_photo boolean, p_photo_id uuid
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    result jsonb;
begin
    result := public.hanip_save_menu_with_type(p_restaurant_id,p_menu_id,p_expected_updated_at,p_name,p_price,p_sale_status,
        p_soldout_today,p_category,p_set_type,p_menu_type_id,p_set_portion,p_portion);
    if p_set_photo then perform private.hanip_set_catalog_menu_photo((result->>'id')::bigint,p_photo_id,caller); end if;
    return result;
end;
$$;

create function public.hanip_menu_catalog_metadata(p_ids bigint[])
returns table (menu_id bigint, photo_id uuid, unverified boolean)
language sql stable security definer set search_path = pg_catalog as $$
    select m.id,l.media_id,coalesce(c.state='pending',false)
    from public.menus m
    left join private.hanip_catalog_menu_photos l on l.menu_id = m.id
    left join private.hanip_menu_contributions c on c.menu_id = m.id
    where cardinality(p_ids) <= 100 and m.id=any(p_ids)
        and (l.media_id is not null or c.state='pending')
        and (private.hanip_menu_is_public(m.id,m.active) or private.hanip_can_manage_restaurant(m.restaurant_id));
$$;

create function public.hanip_pending_menu_contributions(p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
begin
    perform private.hanip_require_author(false);
    if not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message = 'ADMIN_REQUIRED'; end if;
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    return (select coalesce(jsonb_agg(jsonb_build_object(
        'id',m.id::text,'restaurant_id',r.id::text,'restaurant_name',r.name,'name',m.name,'price_krw',m.price_krw,
        'created_at',c.created_at,'updated_at',m.updated_at,
        'photo_ids',case when l.media_id is null then '[]'::jsonb else jsonb_build_array(l.media_id) end
    ) order by c.created_at,c.menu_id),'[]'::jsonb)
    from (select * from private.hanip_menu_contributions where state='pending'
        order by created_at,menu_id limit p_limit offset p_offset) c
    join public.menus m on m.id=c.menu_id join public.restaurants r on r.id=m.restaurant_id
    left join private.hanip_catalog_menu_photos l on l.menu_id=m.id);
end;
$$;

create function public.hanip_decide_menu_contribution(
    p_menu_id bigint,p_approve boolean,p_reason text,p_expected_updated_at timestamptz
)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    current_menu public.menus;
begin
    if not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message = 'ADMIN_REQUIRED'; end if;
    if p_approve is null or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    select * into current_menu from public.menus where id=p_menu_id for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    if current_menu.updated_at is distinct from p_expected_updated_at then raise sqlstate 'PT409' using message = 'STALE_WRITE'; end if;
    update private.hanip_menu_contributions
    set state=case when p_approve then 'approved' else 'rejected' end,
        decided_at=clock_timestamp(),decided_by=caller,reason=trim(p_reason)
    where menu_id=p_menu_id and state='pending';
    if not found then raise sqlstate 'PT409' using message = 'CONTRIBUTION_ALREADY_DECIDED'; end if;
    if p_approve then
        insert into private.hanip_menu_operations(menu_id,sale_status,price_verified_at)
        values (p_menu_id,case when current_menu.active then 'on_sale' else 'unreleased' end,clock_timestamp())
        on conflict (menu_id) do update set price_verified_at=excluded.price_verified_at;
    else
        update public.menus set active=false where id=p_menu_id;
        insert into private.hanip_menu_operations(menu_id,sale_status) values (p_menu_id,'unreleased')
        on conflict (menu_id) do update set sale_status='unreleased',soldout_on=null;
    end if;
end;
$$;

revoke all on function public.hanip_begin_catalog_media(bigint,boolean,boolean),
    private.hanip_set_catalog_menu_photo(bigint,uuid,uuid), public.hanip_contribute_menu(bigint,text,integer,text,uuid),
    public.hanip_managed_menu_save_photo(bigint,bigint,timestamptz,text,integer,text,boolean,text,boolean,bigint,boolean,text,boolean,uuid),
    public.hanip_menu_catalog_metadata(bigint[]), public.hanip_pending_menu_contributions(integer,integer),
    public.hanip_decide_menu_contribution(bigint,boolean,text,timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.hanip_menu_catalog_metadata(bigint[]) to anon, authenticated;
grant execute on function public.hanip_begin_catalog_media(bigint,boolean,boolean), public.hanip_contribute_menu(bigint,text,integer,text,uuid),
    public.hanip_managed_menu_save_photo(bigint,bigint,timestamptz,text,integer,text,boolean,text,boolean,bigint,boolean,text,boolean,uuid),
    public.hanip_pending_menu_contributions(integer,integer), public.hanip_decide_menu_contribution(bigint,boolean,text,timestamptz) to authenticated;
create or replace function private.hanip_can_read_review_photo(p_path text)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
    select exists (
        select 1 from private.hanip_media_items m
        left join private.hanip_review_photo_links l on l.media_id = m.id
        left join private.hanip_reviews r on r.id = l.review_id
        left join public.menus menu on menu.id = r.menu_id
        left join private.hanip_catalog_menu_photos catalog on catalog.media_id = m.id
        left join public.menus catalog_menu on catalog_menu.id = catalog.menu_id
        left join private.hanip_correction_evidence evidence on evidence.media_id = m.id
        left join private.hanip_corrections correction on correction.id = evidence.correction_id
        where m.id = case when p_path ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]webp$'
                         then left(p_path,36)::uuid end and m.status = 'ready'
          and (
            (m.uploader_id = auth.uid() and r.content_purged_at is null)
            or (m.purpose = 'catalog' and catalog_menu.id is not null and (
                private.hanip_menu_is_public(catalog_menu.id,catalog_menu.active)
                or private.hanip_can_manage_restaurant(catalog_menu.restaurant_id)
            ))
            or (m.purpose = 'evidence' and correction.id is not null and private.hanip_can_manage_restaurant(correction.restaurant_id))
            or (r.deleted_at is null and r.content_purged_at is null and r.moderation_status = 'published'
                and (r.restaurant_id is not null or private.hanip_menu_is_public(menu.id, menu.active)))
            or (r.content_purged_at is null and private.is_server_admin() and exists (
                select 1 from private.hanip_review_reports reports where reports.review_id = r.id
            ))
          )
    );
$$;


create or replace function public.hanip_claim_unused_review_media()
returns table (id uuid) language sql security definer set search_path = pg_catalog as $$
    with pending_cleanup as (
        select m.id from private.hanip_media_items m
        where m.touched_at < clock_timestamp() -
            case when m.status = 'cleaning' then interval '5 minutes' else interval '24 hours' end
          and not exists (select 1 from private.hanip_review_photo_links p where p.media_id = m.id)
          and not exists (select 1 from private.hanip_draft_photo_links p where p.media_id = m.id)
          and not exists (select 1 from private.hanip_correction_evidence e where e.media_id = m.id)
          and not exists (select 1 from private.hanip_catalog_menu_photos l where l.media_id = m.id)
        order by m.touched_at, m.id limit 50 for update skip locked
    )
    update private.hanip_media_items m set status = 'cleaning', touched_at = clock_timestamp()
    from pending_cleanup c where m.id = c.id returning m.id;
$$;



notify pgrst, 'reload schema';
commit;
