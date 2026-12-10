begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('hanip-reviewed-photos', 'hanip-reviewed-photos', false, 10485760, array['image/webp']);

create table private.hanip_media_items (
    id uuid primary key default gen_random_uuid(),
    uploader_id uuid references auth.users(id) on delete set null,
    status text not null default 'pending' check (status in ('pending', 'ready', 'cleaning')),
    created_at timestamptz not null default clock_timestamp(),
    touched_at timestamptz not null default clock_timestamp()
);
create index hanip_media_upload_rate on private.hanip_media_items (uploader_id, created_at desc);
create index hanip_media_cleanup on private.hanip_media_items (touched_at, id);

create table private.hanip_review_photo_links (
    media_id uuid primary key references private.hanip_media_items(id),
    review_id bigint not null references private.hanip_reviews(id) on delete cascade,
    sort_order integer not null check (sort_order between 1 and 5),
    unique (review_id, sort_order)
);
create table private.hanip_draft_photo_links (
    media_id uuid primary key references private.hanip_media_items(id),
    draft_id bigint not null references private.hanip_review_drafts(id) on delete cascade,
    sort_order integer not null check (sort_order between 1 and 5),
    unique (draft_id, sort_order)
);
alter table private.hanip_media_items enable row level security;
alter table private.hanip_review_photo_links enable row level security;
alter table private.hanip_draft_photo_links enable row level security;
revoke all on private.hanip_media_items, private.hanip_review_photo_links, private.hanip_draft_photo_links
    from public, anon, authenticated, service_role;

create function public.hanip_begin_review_media(p_rights_confirmed boolean)
returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    media_id uuid;
begin
    if p_rights_confirmed is not true then raise sqlstate 'PT422' using message = 'MEDIA_RIGHTS_REQUIRED'; end if;
    perform pg_advisory_xact_lock(hashtextextended(caller::text, 4078));
    if (select count(*) from private.hanip_media_items where uploader_id = caller
        and created_at > clock_timestamp() - interval '1 minute') >= 15 then
        raise sqlstate 'PT429' using message = 'MEDIA_RATE_LIMIT';
    end if;
    insert into private.hanip_media_items (uploader_id) values (caller) returning id into media_id;
    return media_id;
end;
$$;

create function public.hanip_finish_review_media(p_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog as $$
begin
    update private.hanip_media_items set status = 'ready', touched_at = clock_timestamp()
    where id = p_id and status = 'pending' and exists (
        select 1 from storage.objects where bucket_id = 'hanip-reviewed-photos' and name = p_id::text || '.webp'
    );
    if not found then raise sqlstate 'PT409' using message = 'MEDIA_NOT_READY'; end if;
end;
$$;

create function private.hanip_can_read_review_photo(p_path text)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
    select exists (
        select 1 from private.hanip_media_items m
        left join private.hanip_review_photo_links l on l.media_id = m.id
        left join private.hanip_reviews r on r.id = l.review_id
        left join public.menus menu on menu.id = r.menu_id
        where m.id = case when p_path ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]webp$'
                         then left(p_path,36)::uuid end and m.status = 'ready'
          and (
            (m.uploader_id = auth.uid() and r.content_purged_at is null)
            or (r.deleted_at is null and r.content_purged_at is null and r.moderation_status = 'published'
                and (r.restaurant_id is not null or private.hanip_menu_is_public(menu.id, menu.active)))
            or (r.content_purged_at is null and private.is_server_admin() and exists (
                select 1 from private.hanip_review_reports reports where reports.review_id = r.id
            ))
          )
    );
$$;
revoke all on function private.hanip_can_read_review_photo(text) from public, anon, authenticated, service_role;
grant execute on function private.hanip_can_read_review_photo(text) to anon, authenticated;
create policy hanip_review_photo_read on storage.objects for select to anon, authenticated using (
    bucket_id = 'hanip-reviewed-photos' and private.hanip_can_read_review_photo(name)
);

create function private.hanip_check_photo_links(
    p_ids uuid[], p_caller uuid, p_review bigint, p_draft bigint
) returns void language plpgsql set search_path = pg_catalog as $$
declare
    known integer;
begin
    if p_ids is null then return; end if;
    if cardinality(p_ids) > 5 or array_position(p_ids, null) is not null
        or (select count(distinct id) from unnest(p_ids) ids(id)) <> cardinality(p_ids) then
        raise sqlstate 'PT422' using message = 'INVALID_REVIEW_PHOTOS';
    end if;
    perform 1 from private.hanip_media_items where id = any(p_ids) order by id for update;
    select count(*) into known from private.hanip_media_items m where m.id = any(p_ids) and m.status = 'ready'
        and m.uploader_id = p_caller and exists (
            select 1 from storage.objects s where s.bucket_id = 'hanip-reviewed-photos' and s.name = m.id::text || '.webp'
        )
        and not exists (select 1 from private.hanip_review_photo_links l where l.media_id = m.id and l.review_id is distinct from p_review)
        and not exists (select 1 from private.hanip_draft_photo_links l where l.media_id = m.id and l.draft_id is distinct from p_draft);
    if known <> cardinality(p_ids) then raise sqlstate 'PT403' using message = 'MEDIA_NOT_ATTACHABLE'; end if;
    update private.hanip_media_items set touched_at = clock_timestamp() where id = any(p_ids);
end;
$$;

create function private.hanip_retire_photo_link() returns trigger language plpgsql set search_path = pg_catalog as $$
begin
    update private.hanip_media_items set touched_at = clock_timestamp() where id = old.media_id;
    return old;
end;
$$;
create trigger hanip_review_photo_unlink after delete on private.hanip_review_photo_links
for each row execute function private.hanip_retire_photo_link();
create trigger hanip_draft_photo_unlink after delete on private.hanip_draft_photo_links
for each row execute function private.hanip_retire_photo_link();

create function private.hanip_purge_review_photo_links() returns trigger language plpgsql set search_path = pg_catalog as $$
begin
    delete from private.hanip_review_photo_links where review_id = new.id;
    return new;
end;
$$;
create trigger hanip_purge_review_photo_links after update of content_purged_at on private.hanip_reviews
for each row when (old.content_purged_at is null and new.content_purged_at is not null)
execute function private.hanip_purge_review_photo_links();

create function public.hanip_claim_unused_review_media()
returns table (id uuid) language sql security definer set search_path = pg_catalog as $$
    with pending_cleanup as (
        select m.id from private.hanip_media_items m
        where m.touched_at < clock_timestamp() -
            case when m.status = 'cleaning' then interval '5 minutes' else interval '24 hours' end
          and not exists (select 1 from private.hanip_review_photo_links p where p.media_id = m.id)
          and not exists (select 1 from private.hanip_draft_photo_links p where p.media_id = m.id)
        order by m.touched_at, m.id limit 50 for update skip locked
    )
    update private.hanip_media_items m set status = 'cleaning', touched_at = clock_timestamp()
    from pending_cleanup c where m.id = c.id returning m.id;
$$;

create function public.hanip_finish_review_media_cleanup(p_ids uuid[])
returns void language sql security definer set search_path = pg_catalog as $$
    delete from private.hanip_media_items m where m.id = any(p_ids) and m.status = 'cleaning'
        and not exists (select 1 from storage.objects o where o.bucket_id = 'hanip-reviewed-photos' and o.name = m.id::text || '.webp');
$$;

revoke all on function public.hanip_begin_review_media(boolean), public.hanip_finish_review_media(uuid),
    public.hanip_claim_unused_review_media(), public.hanip_finish_review_media_cleanup(uuid[]),
    private.hanip_check_photo_links(uuid[],uuid,bigint,bigint), private.hanip_retire_photo_link(),
    private.hanip_purge_review_photo_links() from public, anon, authenticated, service_role;
grant execute on function public.hanip_begin_review_media(boolean) to authenticated;
grant execute on function public.hanip_finish_review_media(uuid), public.hanip_claim_unused_review_media(),
    public.hanip_finish_review_media_cleanup(uuid[]) to service_role;
create or replace function private.hanip_review_json(r private.hanip_reviews)
returns jsonb language sql stable security definer set search_path = pg_catalog as $$
    select jsonb_build_object(
        'id', r.id::text, 'menu_id', r.menu_id::text, 'overall_score', r.overall_score,
        'restaurant_id', r.restaurant_id::text, 'restaurant_scores', r.restaurant_scores,
        'review_type', case when r.menu_id is null then 'restaurant' else 'menu' end,
        'reply', (select jsonb_build_object('review_id', p.review_id::text, 'body', p.body, 'created_at', p.created_at, 'updated_at', p.updated_at, 'owned_by_me', coalesce(p.author_id = auth.uid(), false))
            from private.hanip_owner_replies p where p.review_id = r.id and p.moderation_status = 'published' and r.deleted_at is null and r.moderation_status = 'published'),
        'taste_score', r.taste_score, 'value_score', r.value_score, 'portion_score', r.portion_score,
        'comment', r.comment, 'sponsored', r.sponsored, 'price_at_write', r.price_at_write,
        'photo_ids', coalesce((select jsonb_agg(p.media_id order by p.sort_order) from private.hanip_review_photo_links p
            where p.review_id = r.id and r.content_purged_at is null
                and ((r.deleted_at is null and r.moderation_status = 'published') or r.author_id = auth.uid()
                    or (private.is_server_admin() and exists (
                        select 1 from private.hanip_review_reports reports where reports.review_id = r.id
                    )))), '[]'::jsonb),
        'nickname', coalesce((select p.display_name from public.profiles p where p.user_id = r.author_id), '회원'),
        'owned_by_me', coalesce(r.author_id = auth.uid(), false), 'is_edited', r.is_edited,
        'created_at', r.created_at, 'updated_at', r.updated_at, 'deleted_at', r.deleted_at,
        'moderation_status', r.moderation_status,
        'decision_reason', case when r.author_id = auth.uid() then (
            select e.reason from private.hanip_review_moderation_events e
            where e.review_id = r.id and e.action <> 'temp_hide'
            order by e.created_at desc, e.id desc limit 1
        ) end,
        'restorable_until', case when r.moderation_status <> 'removed' then r.deleted_at + interval '14 days' end
    );
$$;



create or replace function private.hanip_draft_json(d private.hanip_review_drafts)
returns jsonb language sql stable set search_path = pg_catalog as $$
    select jsonb_build_object(
        'id', d.id::text, 'review_type', 'menu', 'menu_id', d.menu_id::text, 'menu_name', m.name,
        'restaurant_name', r.name, 'updated_at', d.updated_at,
        'photo_ids', coalesce((select jsonb_agg(p.media_id order by p.sort_order) from private.hanip_draft_photo_links p
            where p.draft_id = d.id), '[]'::jsonb),
        'payload', jsonb_build_object('overall_score', d.overall_score, 'taste_score', d.taste_score,
            'value_score', d.value_score, 'portion_score', d.portion_score, 'comment', d.comment, 'sponsored', d.sponsored))
    from public.menus m join public.restaurants r on r.id = m.restaurant_id where m.id = d.menu_id;
$$;

create function private.hanip_set_review_photos(
    p_review_id bigint, p_caller uuid, p_expected_updated_at timestamptz, p_editing boolean, p_ids uuid[]
) returns jsonb language plpgsql set search_path = pg_catalog as $$
declare
    current_review private.hanip_reviews;
    current_ids uuid[];
begin
    select * into current_review from private.hanip_reviews where id = p_review_id for update;
    if p_ids is null then return private.hanip_review_json(current_review); end if;
    if current_review.moderation_status <> 'published' then
        raise sqlstate 'PT409' using message = 'REVIEW_UNDER_MODERATION';
    end if;
    select coalesce(array_agg(media_id order by sort_order), '{}'::uuid[]) into current_ids
    from private.hanip_review_photo_links where review_id = p_review_id;
    if current_ids = p_ids then return private.hanip_review_json(current_review); end if;

    perform private.hanip_check_photo_links(p_ids, p_caller, p_review_id, null);
    if p_editing then
        if current_review.updated_at = p_expected_updated_at then
            insert into private.hanip_review_revisions(review_id, revision_no, snapshot)
            select p_review_id, coalesce(max(revision_no),0)+1, private.hanip_review_json(current_review)
            from private.hanip_review_revisions where review_id = p_review_id;
            update private.hanip_reviews set is_edited = true, updated_at = clock_timestamp()
            where id = p_review_id returning * into current_review;
        else
            update private.hanip_review_revisions set snapshot = snapshot || jsonb_build_object('photo_ids', current_ids)
            where review_id = p_review_id and revision_no = (
                select max(revision_no) from private.hanip_review_revisions where review_id = p_review_id
            );
        end if;
    end if;
    delete from private.hanip_review_photo_links where review_id = p_review_id;
    insert into private.hanip_review_photo_links(media_id, review_id, sort_order)
    select id, p_review_id, position from unnest(p_ids) with ordinality as photos(id, position);
    return private.hanip_review_json(current_review);
end;
$$;

create function public.hanip_save_review_with_photos(
    p_menu_id bigint, p_review_id bigint, p_expected_updated_at timestamptz,
    p_draft_id bigint, p_expected_draft_updated_at timestamptz,
    p_overall_score numeric, p_taste_score numeric, p_value_score numeric, p_portion_score numeric,
    p_comment text, p_sponsored boolean, p_photo_ids uuid[]
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(true);
    posted jsonb;
    draft private.hanip_review_drafts;
begin
    if p_draft_id is null then
        posted := public.hanip_save_review(p_menu_id, p_review_id, p_expected_updated_at, p_overall_score,
            p_taste_score, p_value_score, p_portion_score, p_comment, p_sponsored);
    else
        if p_review_id is not null then raise sqlstate 'PT422' using message = 'INVALID_INPUT'; end if;
        select * into draft from private.hanip_review_drafts where id = p_draft_id and author_id = caller for update;
        if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
        if draft.menu_id is distinct from p_menu_id or draft.updated_at is distinct from p_expected_draft_updated_at then
            raise sqlstate 'PT409' using message = 'STALE_WRITE';
        end if;
        if p_photo_ids is null then
            select coalesce(array_agg(media_id order by sort_order), '{}'::uuid[]) into p_photo_ids
            from private.hanip_draft_photo_links where draft_id = p_draft_id;
        end if;
        posted := public.hanip_post_draft(p_draft_id, p_menu_id, p_expected_draft_updated_at, p_overall_score,
            p_taste_score, p_value_score, p_portion_score, p_comment, p_sponsored);
    end if;
    return private.hanip_set_review_photos((posted->>'id')::bigint, caller, p_expected_updated_at, p_review_id is not null, p_photo_ids);
end;
$$;

create function public.hanip_save_restaurant_review_with_photos(
    p_restaurant_id bigint, p_review_id bigint, p_expected_updated_at timestamptz,
    p_rating numeric, p_scores jsonb, p_comment text, p_sponsored boolean, p_photo_ids uuid[]
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(true);
    posted jsonb;
begin
    posted := public.hanip_save_restaurant_review(p_restaurant_id, p_review_id, p_expected_updated_at,
        p_rating, p_scores, p_comment, p_sponsored);
    return private.hanip_set_review_photos((posted->>'id')::bigint, caller, p_expected_updated_at, p_review_id is not null, p_photo_ids);
end;
$$;

create function public.hanip_save_draft_with_photos(
    p_draft_id bigint, p_menu_id bigint, p_expected_updated_at timestamptz,
    p_overall_score numeric, p_taste_score numeric, p_value_score numeric, p_portion_score numeric,
    p_comment text, p_sponsored boolean, p_photo_ids uuid[]
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    saved jsonb;
    saved_id bigint;
begin
    saved := public.hanip_save_draft(p_draft_id, p_menu_id, p_expected_updated_at, p_overall_score,
        p_taste_score, p_value_score, p_portion_score, p_comment, p_sponsored);
    if p_photo_ids is null then return saved; end if;
    saved_id := (saved->>'id')::bigint;
    perform private.hanip_check_photo_links(p_photo_ids, caller, null, saved_id);
    delete from private.hanip_draft_photo_links where draft_id = saved_id;
    insert into private.hanip_draft_photo_links(media_id, draft_id, sort_order)
    select id, saved_id, position from unnest(p_photo_ids) with ordinality as photos(id, position);
    return saved || jsonb_build_object('photo_ids', p_photo_ids);
end;
$$;

revoke all on function private.hanip_set_review_photos(bigint,uuid,timestamptz,boolean,uuid[]),
    public.hanip_save_review_with_photos(bigint,bigint,timestamptz,bigint,timestamptz,numeric,numeric,numeric,numeric,text,boolean,uuid[]),
    public.hanip_save_restaurant_review_with_photos(bigint,bigint,timestamptz,numeric,jsonb,text,boolean,uuid[]),
    public.hanip_save_draft_with_photos(bigint,bigint,timestamptz,numeric,numeric,numeric,numeric,text,boolean,uuid[])
    from public, anon, authenticated, service_role;
grant execute on function public.hanip_save_review_with_photos(bigint,bigint,timestamptz,bigint,timestamptz,numeric,numeric,numeric,numeric,text,boolean,uuid[]),
    public.hanip_save_restaurant_review_with_photos(bigint,bigint,timestamptz,numeric,jsonb,text,boolean,uuid[]),
    public.hanip_save_draft_with_photos(bigint,bigint,timestamptz,numeric,numeric,numeric,numeric,text,boolean,uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;
