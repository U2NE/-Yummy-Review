begin;

alter table private.hanip_corrections drop constraint hanip_corrections_check,
    add constraint hanip_correction_field_matches_target check (
        (menu_id is null and field_name in ('name','address','phone','walk_minutes','hours','day_override')) or
        (menu_id is not null and field_name in ('name','price_krw','portion','sale_status'))
    );

create function private.hanip_normalize_schedule_correction(p_field text,p_value jsonb)
returns jsonb language plpgsql immutable set search_path=pg_catalog as $$
declare result jsonb; service_day date; closed boolean; overnight boolean; opens time; closes time;
begin
    if jsonb_typeof(p_value) is distinct from 'object' then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
    if p_field='hours' then
        if coalesce(p_value->>'season','') not in ('semester','vacation') or jsonb_typeof(p_value->'slots') is distinct from 'array' then
            raise sqlstate 'PT422' using message='INVALID_INPUT';
        end if;
        if jsonb_array_length(p_value->'slots')>56 then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
        if exists(select 1 from jsonb_array_elements(p_value->'slots') slot
            where jsonb_typeof(slot) is distinct from 'object'
                or coalesce(slot->>'weekday','') !~ '^[0-6]$' or coalesce(slot->>'slot_no','') !~ '^[1-8]$'
                or coalesce(slot->>'opens_at','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
                or coalesce(slot->>'closes_at','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
                or jsonb_typeof(slot->'closes_next_day') is distinct from 'boolean') then
            raise sqlstate 'PT422' using message='INVALID_INPUT';
        end if;
        if exists (
            with slots as (
                select s.*,extract(epoch from s.opens_at)::integer+s.weekday*86400 as starts,
                    extract(epoch from s.closes_at)::integer+(s.weekday+s.closes_next_day::integer)*86400 as ends
                from jsonb_to_recordset(p_value->'slots') as s(weekday integer,slot_no integer,opens_at time,closes_at time,closes_next_day boolean)
            )
            select 1 from slots where (case when closes_next_day then closes_at>=opens_at else closes_at<=opens_at end)
            union all select 1 from slots group by weekday,slot_no having count(*)>1
            union all select 1 from slots a join slots b on (a.weekday,a.slot_no)<>(b.weekday,b.slot_no)
                cross join (values (-604800),(0),(604800)) shifts(delta)
                where a.starts<b.ends+delta and b.starts+delta<a.ends
        ) then raise sqlstate 'PT422' using message='OVERLAPPING_HOURS'; end if;
        select coalesce(jsonb_agg(to_jsonb(s) order by s.weekday,s.slot_no),'[]'::jsonb) into result
        from jsonb_to_recordset(p_value->'slots') as s(weekday integer,slot_no integer,opens_at time,closes_at time,closes_next_day boolean);
        return jsonb_build_object('season',p_value->>'season','slots',result);
    end if;

    if coalesce(p_value->>'service_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    service_day:=(p_value->>'service_date')::date;
    if p_value->'remove'='true'::jsonb then return jsonb_build_object('service_date',service_day,'remove',true); end if;
    if jsonb_typeof(p_value->'is_closed') is distinct from 'boolean' then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
    closed:=(p_value->>'is_closed')::boolean;
    if closed then
        return jsonb_build_object('service_date',service_day,'is_closed',true,'opens_at',null,'closes_at',null,'closes_next_day',false);
    end if;
    if coalesce(p_value->>'opens_at','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
        or coalesce(p_value->>'closes_at','') !~ '^([01][0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
        or jsonb_typeof(p_value->'closes_next_day') is distinct from 'boolean' then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    opens:=(p_value->>'opens_at')::time; closes:=(p_value->>'closes_at')::time;
    overnight:=(p_value->>'closes_next_day')::boolean;
    if (case when overnight then closes>=opens else closes<=opens end) then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
    return jsonb_build_object('service_date',service_day,'is_closed',false,'opens_at',opens,'closes_at',closes,'closes_next_day',overnight);
exception when invalid_datetime_format or datetime_field_overflow then
    raise sqlstate 'PT422' using message='INVALID_INPUT';
end;
$$;

create function private.hanip_correction_current(p_restaurant_id bigint,p_menu_id bigint,p_field text,p_proposed jsonb)
returns jsonb language sql stable set search_path=pg_catalog as $$
    select case p_field
        when 'hours' then jsonb_build_object('season',p_proposed->>'season','slots',coalesce((
            select jsonb_agg(to_jsonb(s)-'restaurant_id'-'season' order by s.weekday,s.slot_no)
            from private.hanip_restaurant_hours s where s.restaurant_id=p_restaurant_id and s.season=p_proposed->>'season'
        ),'[]'::jsonb))
        when 'day_override' then coalesce((select to_jsonb(d)-'restaurant_id' from private.hanip_restaurant_day_overrides d
            where d.restaurant_id=p_restaurant_id and d.service_date=(p_proposed->>'service_date')::date),
            jsonb_build_object('service_date',p_proposed->>'service_date','remove',true))
        else private.hanip_correction_current(p_restaurant_id,p_menu_id,p_field)
    end;
$$;

create function private.hanip_conflicting_schedule_correction(p_correction private.hanip_corrections)
returns boolean language sql stable set search_path=pg_catalog as $$
    select p_correction.state='pending' and p_correction.field_name in ('hours','day_override') and exists (
        select 1 from private.hanip_corrections other where other.restaurant_id=p_correction.restaurant_id
        and other.id<>p_correction.id and other.state='pending' and other.field_name=p_correction.field_name
        and other.proposed_value is distinct from p_correction.proposed_value
        and case p_correction.field_name
            when 'hours' then other.proposed_value->>'season'=p_correction.proposed_value->>'season'
            when 'day_override' then other.proposed_value->>'service_date'=p_correction.proposed_value->>'service_date'
        end
    );
$$;

revoke all on function private.hanip_normalize_schedule_correction(text,jsonb),
    private.hanip_correction_current(bigint,bigint,text,jsonb),
    private.hanip_conflicting_schedule_correction(private.hanip_corrections) from public,anon,authenticated,service_role;

create or replace function private.hanip_correction_json(c private.hanip_corrections, p_show_current boolean)
returns jsonb language sql stable set search_path = pg_catalog as $$
    select jsonb_build_object(
        'id', c.id::text, 'restaurant_id', c.restaurant_id::text, 'restaurant_name', r.name,
        'menu_id', c.menu_id::text, 'menu_name', m.name, 'field_name', c.field_name, 'state', c.state,
        'original_value', c.original_value, 'proposed_value', c.proposed_value,
        'current_value', case when p_show_current then coalesce(info.value, c.original_value) end,
        'needs_admin', c.state = 'pending' and (c.escalated_at is not null or c.due_at <= now()
            or info.value is distinct from c.original_value or private.hanip_conflicting_schedule_correction(c)),
        'created_at', c.created_at, 'due_at', c.due_at, 'decided_at', c.decided_at,
        'decision_reason', c.decision_reason, 'escalation_reason', c.escalation_reason,
        'photo_ids', coalesce((select jsonb_agg(e.media_id order by e.sort_order)
            from private.hanip_correction_evidence e where e.correction_id = c.id), '[]'::jsonb)
    )
    from public.restaurants r left join public.menus m on m.id = c.menu_id
    cross join lateral (select private.hanip_correction_current(c.restaurant_id,c.menu_id,c.field_name,c.proposed_value) as value) info
    where r.id = c.restaurant_id;
$$;

create or replace function public.hanip_submit_correction(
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
        or p_field not in ('name','address','phone','walk_minutes','hours','day_override','price_krw','portion','sale_status')
        or (p_restaurant_id is not null and p_field not in ('name','address','phone','walk_minutes','hours','day_override'))
        or (p_menu_id is not null and p_field not in ('name','price_krw','portion','sale_status')) then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    text_value := trim(p_value #>> '{}');
    if p_field in ('hours','day_override') then
        p_value := private.hanip_normalize_schedule_correction(p_field,p_value);
    elsif p_field in ('price_krw','walk_minutes') then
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
        perform 1 from public.restaurants r where r.id = target_restaurant and r.hanip_merged_into is null for share;
        if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    end if;
    original := private.hanip_correction_current(target_restaurant,p_menu_id,p_field,p_value);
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

create or replace function public.hanip_list_corrections(p_scope text, p_restaurant_id bigint, p_limit integer, p_offset integer)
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
                 or private.hanip_correction_current(c.restaurant_id,c.menu_id,c.field_name,c.proposed_value) is distinct from c.original_value
                 or private.hanip_conflicting_schedule_correction(c))) as priority,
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

create or replace function public.hanip_resolve_correction(
    p_id bigint, p_decision text, p_reason text, p_expected jsonb
) returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    admin boolean := coalesce(private.is_server_admin(),false);
    target private.hanip_corrections;
    active_menu public.menus;
    value_now jsonb;
    value_text text;
    hours_version timestamptz;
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
        select r.hanip_hours_verified_at into hours_version from public.restaurants r where r.id=target.restaurant_id and r.hanip_merged_into is null for update;
        if not found then raise sqlstate 'PT409' using message='STALE_WRITE'; end if;
    end if;
    value_now := private.hanip_correction_current(target.restaurant_id,target.menu_id,target.field_name,target.proposed_value);
    if not admin and (target.due_at <= clock_timestamp() or target.escalated_at is not null
        or value_now is distinct from target.original_value or private.hanip_conflicting_schedule_correction(target)) then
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
                when 'hours' then perform public.hanip_replace_hours(target.restaurant_id,target.proposed_value->>'season',target.proposed_value->'slots',hours_version);
                when 'day_override' then perform public.hanip_change_day_override(target.restaurant_id,(target.proposed_value->>'service_date')::date,
                    case when target.proposed_value->'remove'='true'::jsonb then null else target.proposed_value-'service_date' end,hours_version);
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

notify pgrst, 'reload schema';
commit;
