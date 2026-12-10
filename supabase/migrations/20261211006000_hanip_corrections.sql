begin;

alter table private.hanip_media_items add column purpose text not null default 'review'
    check (purpose in ('review', 'evidence'));

create table private.hanip_corrections (
    id bigint generated always as identity primary key,
    author_id uuid references auth.users(id) on delete set null,
    restaurant_id bigint not null references public.restaurants(id) on delete restrict,
    menu_id bigint references public.menus(id) on delete restrict,
    field_name text not null,
    original_value jsonb not null,
    proposed_value jsonb not null,
    state text not null default 'pending' check (state in ('pending', 'applied', 'rejected')),
    created_at timestamptz not null default clock_timestamp(),
    due_at timestamptz not null default (clock_timestamp() + interval '72 hours'),
    escalated_at timestamptz,
    escalation_reason text,
    decided_at timestamptz,
    decided_by uuid references auth.users(id) on delete set null,
    decision_reason text,
    check ((menu_id is null and field_name in ('name','address','phone','walk_minutes')) or
           (menu_id is not null and field_name in ('name','price_krw','portion','sale_status'))),
    check ((state = 'pending') = (decided_at is null) and (decided_at is null) = (decision_reason is null))
);
create index hanip_corrections_author_time on private.hanip_corrections (author_id, created_at desc, id desc);
create index hanip_corrections_restaurant_time on private.hanip_corrections (restaurant_id, created_at desc, id desc);

create table private.hanip_correction_evidence (
    media_id uuid primary key references private.hanip_media_items(id),
    correction_id bigint not null references private.hanip_corrections(id) on delete cascade,
    sort_order integer not null check (sort_order between 1 and 5),
    unique (correction_id, sort_order)
);
alter table private.hanip_corrections enable row level security;
alter table private.hanip_correction_evidence enable row level security;
revoke all on private.hanip_corrections, private.hanip_correction_evidence from public, anon, authenticated, service_role;
create trigger hanip_correction_photo_unlink after delete on private.hanip_correction_evidence
for each row execute function private.hanip_retire_photo_link();

create function public.hanip_begin_evidence_media(p_rights_confirmed boolean)
returns uuid language plpgsql security definer set search_path = pg_catalog as $$
declare
    media_id uuid;
begin
    perform private.hanip_require_author(true);
    media_id := public.hanip_begin_review_media(p_rights_confirmed);
    update private.hanip_media_items set purpose = 'evidence' where id = media_id;
    return media_id;
end;
$$;

create function private.hanip_correction_current(p_restaurant_id bigint, p_menu_id bigint, p_field text)
returns jsonb language sql stable set search_path = pg_catalog as $$
    select coalesce(case when p_menu_id is not null then (
        select case p_field
            when 'name' then to_jsonb(m.name)
            when 'price_krw' then to_jsonb(m.price_krw)
            when 'portion' then to_jsonb(m.hanip_portion)
            when 'sale_status' then to_jsonb(coalesce(o.sale_status, case when m.active then 'on_sale' else 'discontinued' end))
        end
        from public.menus m left join private.hanip_menu_operations o on o.menu_id = m.id
        where m.id = p_menu_id and m.restaurant_id = p_restaurant_id
    ) else (
        select case p_field
            when 'name' then to_jsonb(r.name)
            when 'address' then to_jsonb(r.address)
            when 'phone' then to_jsonb(r.hanip_phone)
            when 'walk_minutes' then to_jsonb(r.hanip_walk_minutes)
        end from public.restaurants r where r.id = p_restaurant_id
    ) end, 'null'::jsonb);
$$;

create function private.hanip_correction_json(c private.hanip_corrections, p_show_current boolean)
returns jsonb language sql stable set search_path = pg_catalog as $$
    select jsonb_build_object(
        'id', c.id::text, 'restaurant_id', c.restaurant_id::text, 'restaurant_name', r.name,
        'menu_id', c.menu_id::text, 'menu_name', m.name, 'field_name', c.field_name, 'state', c.state,
        'original_value', c.original_value, 'proposed_value', c.proposed_value,
        'current_value', case when p_show_current then coalesce(info.value, c.original_value) end,
        'needs_admin', c.state = 'pending' and (c.escalated_at is not null or c.due_at <= now()
            or info.value is distinct from c.original_value),
        'created_at', c.created_at, 'due_at', c.due_at, 'decided_at', c.decided_at,
        'decision_reason', c.decision_reason, 'escalation_reason', c.escalation_reason,
        'photo_ids', coalesce((select jsonb_agg(e.media_id order by e.sort_order)
            from private.hanip_correction_evidence e where e.correction_id = c.id), '[]'::jsonb)
    )
    from public.restaurants r left join public.menus m on m.id = c.menu_id
    cross join lateral (select private.hanip_correction_current(c.restaurant_id,c.menu_id,c.field_name) as value) info
    where r.id = c.restaurant_id;
$$;

create function public.hanip_submit_correction(
    p_restaurant_id bigint, p_menu_id bigint, p_field text, p_value jsonb, p_photo_ids uuid[]
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(true);
    target_restaurant bigint := p_restaurant_id;
    original jsonb;
    text_value text;
    saved private.hanip_corrections;
    valid_ids integer;
begin
    if (p_restaurant_id is null) = (p_menu_id is null) or p_field is null or p_value is null
        or p_field not in ('name','address','phone','walk_minutes','price_krw','portion','sale_status')
        or (p_restaurant_id is not null and p_field not in ('name','address','phone','walk_minutes'))
        or (p_menu_id is not null and p_field not in ('name','price_krw','portion','sale_status')) then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    text_value := trim(p_value #>> '{}');
    if p_field in ('price_krw','walk_minutes') then
        if jsonb_typeof(p_value) <> 'number' or text_value !~ '^(0|[1-9][0-9]*)$'
            or text_value::numeric > (case when p_field = 'walk_minutes' then 180 else 2147483647 end) then
            raise sqlstate 'PT422' using message = 'INVALID_INPUT';
        end if;
    elsif jsonb_typeof(p_value) <> 'string' or char_length(text_value) not between 1 and
        (case p_field when 'address' then 300 when 'portion' then 80 when 'phone' then 32 else 160 end)
        or (p_field = 'sale_status' and text_value not in ('on_sale','discontinued'))
        or (p_field = 'phone' and text_value !~ '^[+0-9() -]+$') then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    else
        p_value := to_jsonb(text_value);
    end if;
    if p_photo_ids is null or cardinality(p_photo_ids) not between 1 and 5
        or (select count(distinct id) from unnest(p_photo_ids) ids(id)) <> cardinality(p_photo_ids) then
        raise sqlstate 'PT422' using message = 'EVIDENCE_REQUIRED';
    end if;

    if p_menu_id is not null then
        select m.restaurant_id into target_restaurant from public.menus m
        where m.id = p_menu_id and private.hanip_menu_is_public(m.id,m.active) for share;
        if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    else
        perform 1 from public.restaurants r where r.id = target_restaurant for share;
        if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    end if;
    original := private.hanip_correction_current(target_restaurant,p_menu_id,p_field);
    if original = p_value then raise sqlstate 'PT409' using message = 'NO_CORRECTION_CHANGE'; end if;

    perform pg_advisory_xact_lock(hashtextextended(caller::text, 9045));
    if (select count(*) from private.hanip_corrections c where c.author_id = caller
        and c.created_at > clock_timestamp() - interval '1 hour') >= 10 then
        raise sqlstate 'PT429' using message = 'CORRECTION_RATE_LIMIT';
    end if;
    if exists (select 1 from private.hanip_corrections c
        where c.author_id = caller and c.restaurant_id = target_restaurant and c.menu_id is not distinct from p_menu_id
            and c.field_name = p_field and c.proposed_value = p_value and c.state = 'pending') then
        raise sqlstate 'PT409' using message = 'DUPLICATE_CORRECTION';
    end if;
    perform 1 from private.hanip_media_items m where m.id = any(p_photo_ids) order by m.id for update;
    select count(*) into valid_ids from private.hanip_media_items m
    where m.id = any(p_photo_ids) and m.uploader_id = caller and m.purpose = 'evidence' and m.status = 'ready'
        and not exists (select 1 from private.hanip_correction_evidence e where e.media_id = m.id)
        and exists (select 1 from storage.objects o where o.bucket_id = 'hanip-reviewed-photos' and o.name = m.id::text || '.webp');
    if valid_ids <> cardinality(p_photo_ids) then raise sqlstate 'PT403' using message = 'MEDIA_NOT_ATTACHABLE'; end if;
    update private.hanip_media_items set touched_at = clock_timestamp() where id = any(p_photo_ids);

    insert into private.hanip_corrections (author_id, restaurant_id, menu_id, field_name, original_value, proposed_value)
    values (caller, target_restaurant, p_menu_id, p_field, original, p_value) returning * into saved;
    insert into private.hanip_correction_evidence (media_id, correction_id, sort_order)
    select id, saved.id, position from unnest(p_photo_ids) with ordinality evidence(id,position);
    return private.hanip_correction_json(saved,false);
end;
$$;

create function public.hanip_list_corrections(p_scope text, p_restaurant_id bigint, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid := auth.uid();
    items jsonb;
begin
    if caller is null then raise sqlstate 'PT401' using message = 'AUTH_REQUIRED'; end if;
    if p_scope is null or p_scope not in ('mine','owner','admin') or p_limit is null or p_limit not between 1 and 100
       or p_offset is null or p_offset < 0 then raise sqlstate 'PT422' using message = 'INVALID_INPUT'; end if;
    if p_scope = 'admin' and not private.is_server_admin() then raise sqlstate 'PT403' using message = 'ADMIN_REQUIRED'; end if;
    if p_scope = 'owner' then perform private.hanip_require_manager(p_restaurant_id); end if;

    select coalesce(jsonb_agg(q.payload order by q.priority desc,q.created_at desc,q.id desc),'[]'::jsonb) into items
    from (
        select c.id, c.created_at, (c.state = 'pending' and (c.due_at <= now() or c.escalated_at is not null
                 or private.hanip_correction_current(c.restaurant_id,c.menu_id,c.field_name) is distinct from c.original_value)) as priority,
            private.hanip_correction_json(c,p_scope <> 'mine') as payload
        from private.hanip_corrections c
        where (p_scope = 'mine' and c.author_id = caller)
           or (p_scope = 'owner' and c.restaurant_id = p_restaurant_id)
           or (p_scope = 'admin')
        order by priority desc,c.created_at desc,c.id desc limit p_limit offset p_offset
    ) q;
    return items;
end;
$$;

alter table private.hanip_menu_operations alter column price_verified_at drop not null;

create function public.hanip_resolve_correction(
    p_id bigint, p_decision text, p_reason text, p_expected jsonb
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    admin boolean := coalesce(private.is_server_admin(),false);
    target private.hanip_corrections;
    active_menu public.menus;
    value_now jsonb;
    value_text text;
begin
    if p_decision is null or p_decision not in ('apply','reject','escalate')
       or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    select * into target from private.hanip_corrections c where c.id = p_id for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    perform private.hanip_require_manager(target.restaurant_id);
    if target.state <> 'pending' then raise sqlstate 'PT409' using message = 'CORRECTION_ALREADY_DECIDED'; end if;
    if p_decision = 'escalate' then
        if target.escalated_at is not null then raise sqlstate 'PT409' using message = 'CORRECTION_ADMIN_REVIEW'; end if;
        update private.hanip_corrections set escalated_at = clock_timestamp(), escalation_reason = trim(p_reason)
        where id = p_id returning * into target;
        return private.hanip_correction_json(target,true);
    end if;

    if target.menu_id is not null then
        select * into active_menu from public.menus m where m.id = target.menu_id and m.restaurant_id = target.restaurant_id for update;
        if not found then raise sqlstate 'PT409' using message = 'STALE_WRITE'; end if;
    else
        perform 1 from public.restaurants r where r.id = target.restaurant_id for update;
    end if;
    value_now := private.hanip_correction_current(target.restaurant_id,target.menu_id,target.field_name);
    if not admin and (target.due_at <= clock_timestamp() or target.escalated_at is not null
        or value_now is distinct from target.original_value) then
        raise sqlstate 'PT409' using message = 'CORRECTION_ADMIN_REVIEW';
    end if;

    if p_decision = 'apply' then
        if value_now is distinct from coalesce(p_expected,'null'::jsonb) then raise sqlstate 'PT409' using message = 'STALE_WRITE'; end if;
        value_text := target.proposed_value #>> '{}';
        if target.menu_id is not null then
            case target.field_name
                when 'price_krw' then
                    if active_menu.price_krw is distinct from value_text::integer then
                        insert into private.hanip_menu_price_history(menu_id,old_price,new_price,changed_by)
                        values (active_menu.id,active_menu.price_krw,value_text::integer,caller);
                        update public.menus set price_krw = value_text::integer where id = active_menu.id;
                    end if;
                    insert into private.hanip_menu_operations(menu_id,sale_status,price_verified_at)
                    values (active_menu.id,case when active_menu.active then 'on_sale' else 'discontinued' end,clock_timestamp())
                    on conflict (menu_id) do update set price_verified_at = excluded.price_verified_at;
                when 'name' then update public.menus set name = value_text where id = active_menu.id;
                when 'portion' then update public.menus set hanip_portion = value_text where id = active_menu.id;
                when 'sale_status' then
                    update public.menus set active = value_text = 'on_sale' where id = active_menu.id;
                    insert into private.hanip_menu_operations(menu_id,sale_status,soldout_on)
                    values (active_menu.id,value_text,null)
                    on conflict (menu_id) do update set sale_status = excluded.sale_status, soldout_on = null;
            end case;
        else
            case target.field_name
                when 'name' then update public.restaurants set name = value_text where id = target.restaurant_id;
                when 'address' then update public.restaurants set address = value_text where id = target.restaurant_id;
                when 'phone' then update public.restaurants set hanip_phone = value_text where id = target.restaurant_id;
                when 'walk_minutes' then update public.restaurants set hanip_walk_minutes = value_text::integer where id = target.restaurant_id;
            end case;
        end if;
    end if;

    update private.hanip_corrections
    set state = case when p_decision = 'apply' then 'applied' else 'rejected' end,
        decided_at = clock_timestamp(), decided_by = caller, decision_reason = trim(p_reason)
    where id = p_id returning * into target;
    return private.hanip_correction_json(target,true);
end;
$$;
create or replace function private.hanip_check_photo_links(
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
    select count(*) into known from private.hanip_media_items m where m.id = any(p_ids) and m.status = 'ready' and m.purpose = 'review'
        and m.uploader_id = p_caller and exists (
            select 1 from storage.objects s where s.bucket_id = 'hanip-reviewed-photos' and s.name = m.id::text || '.webp'
        )
        and not exists (select 1 from private.hanip_review_photo_links l where l.media_id = m.id and l.review_id is distinct from p_review)
        and not exists (select 1 from private.hanip_draft_photo_links l where l.media_id = m.id and l.draft_id is distinct from p_draft);
    if known <> cardinality(p_ids) then raise sqlstate 'PT403' using message = 'MEDIA_NOT_ATTACHABLE'; end if;
    update private.hanip_media_items set touched_at = clock_timestamp() where id = any(p_ids);
end;
$$;


create or replace function private.hanip_can_read_review_photo(p_path text)
returns boolean language sql stable security definer set search_path = pg_catalog as $$
    select exists (
        select 1 from private.hanip_media_items m
        left join private.hanip_review_photo_links l on l.media_id = m.id
        left join private.hanip_reviews r on r.id = l.review_id
        left join public.menus menu on menu.id = r.menu_id
        left join private.hanip_correction_evidence evidence on evidence.media_id = m.id
        left join private.hanip_corrections correction on correction.id = evidence.correction_id
        where m.id = case when p_path ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}[.]webp$'
                         then left(p_path,36)::uuid end and m.status = 'ready'
          and (
            (m.uploader_id = auth.uid() and r.content_purged_at is null)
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
        order by m.touched_at, m.id limit 50 for update skip locked
    )
    update private.hanip_media_items m set status = 'cleaning', touched_at = clock_timestamp()
    from pending_cleanup c where m.id = c.id returning m.id;
$$;


revoke all on function public.hanip_begin_evidence_media(boolean),
    private.hanip_correction_current(bigint,bigint,text), private.hanip_correction_json(private.hanip_corrections,boolean),
    public.hanip_submit_correction(bigint,bigint,text,jsonb,uuid[]), public.hanip_list_corrections(text,bigint,integer,integer),
    public.hanip_resolve_correction(bigint,text,text,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.hanip_begin_evidence_media(boolean),
    public.hanip_submit_correction(bigint,bigint,text,jsonb,uuid[]), public.hanip_list_corrections(text,bigint,integer,integer),
    public.hanip_resolve_correction(bigint,text,text,jsonb) to authenticated;

notify pgrst, 'reload schema';
commit;
