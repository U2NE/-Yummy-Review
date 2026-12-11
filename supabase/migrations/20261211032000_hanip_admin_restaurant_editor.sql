begin;

create table private.hanip_restaurant_fact_log (
    id bigint generated always as identity primary key,
    restaurant_id bigint not null references public.restaurants(id) on delete restrict,
    actor_id uuid references auth.users(id) on delete set null,
    previous_facts jsonb,
    updated_facts jsonb not null,
    reason text not null check(char_length(trim(reason)) between 1 and 500),
    created_at timestamptz not null default clock_timestamp()
);
alter table private.hanip_restaurant_fact_log enable row level security;
revoke all on private.hanip_restaurant_fact_log from public,anon,authenticated,service_role;

create function public.hanip_save_restaurant_facts(p_id bigint,p_expected timestamptz,p_data jsonb,p_location_id bigint,p_food_ids bigint[],
    p_reason text,p_admin_only boolean default true)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid:=private.hanip_require_author(false);
    existing public.restaurants;
    saved public.restaurants;
    location public.hanip_catalog_categories;
    input record;
    codes text[];
    food_count integer;
    normalized_name text;
    previous_facts jsonb;
begin
    if p_id is null or p_admin_only is distinct from false then
        if not private.is_server_admin() then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    else
        perform private.hanip_require_manager(p_id);
    end if;
    if jsonb_typeof(p_data) is distinct from 'object' or p_food_ids is null or cardinality(p_food_ids) not between 1 and 8
        or (select count(distinct id) from unnest(p_food_ids) ids(id))<>cardinality(p_food_ids)
        or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    select trim(x.name) as name,trim(x.address) as address,x.walk_minutes,nullif(trim(x.phone),'') as phone,
        coalesce(x.is_cafeteria,false) as is_cafeteria,nullif(trim(x.building),'') as building,
        nullif(trim(x.contractor),'') as contractor,x.solo_friendly into input
    from jsonb_to_record(p_data) as x(name text,address text,walk_minutes integer,phone text,is_cafeteria boolean,building text,contractor text,solo_friendly boolean);
    if coalesce(char_length(input.name),0) not between 1 and 160 or coalesce(char_length(input.address),0) not between 1 and 300
        or input.walk_minutes<0 or char_length(input.phone)>32 or input.phone !~ '^[0-9+() .-]+$'
        or char_length(input.building)>160 or char_length(input.contractor)>160 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    normalized_name:=regexp_replace(lower(input.name),'[[:space:]]','','g');
    perform pg_advisory_xact_lock(hashtextextended(normalized_name,0));
    if p_id is not null then
        select * into existing from public.restaurants where id=p_id and hanip_merged_into is null for update;
        if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
        if existing.updated_at is distinct from p_expected then raise sqlstate 'PT409' using message='STALE_WRITE'; end if;
        previous_facts:=jsonb_build_object('name',existing.name,'address',existing.address,'region',existing.region,
            'walk_minutes',existing.hanip_walk_minutes,'phone',existing.hanip_phone,'is_cafeteria',existing.hanip_is_cafeteria,
            'building',existing.hanip_building,'contractor',existing.hanip_contractor,'solo_friendly',existing.hanip_solo_friendly,
            'food_category_ids',array(select category_id from public.hanip_restaurant_food_categories where restaurant_id=p_id order by category_id));
    end if;
    if (p_id is null or normalized_name<>regexp_replace(lower(existing.name),'[[:space:]]','','g')) and exists (
        select 1 from public.restaurants r where r.id is distinct from p_id and r.hanip_merged_into is null
            and regexp_replace(lower(r.name),'[[:space:]]','','g')=normalized_name) then
        raise sqlstate 'PT409' using message='RESTAURANT_ALREADY_LISTED';
    end if;
    select * into location from public.hanip_catalog_categories where kind='locations' and id=p_location_id for share;
    if not found then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
    perform 1 from public.hanip_catalog_categories where kind='foods' and id=any(p_food_ids) order by id for share;
    select count(*),coalesce(array_agg(legacy_value order by id) filter(where legacy_value is not null),array['OTHER']::text[])
    into food_count,codes from public.hanip_catalog_categories where kind='foods' and id=any(p_food_ids);
    if food_count<>cardinality(p_food_ids) then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
    if p_id is null then
        insert into public.restaurants(name,address,region,hanip_cuisine_category,hanip_food_codes,hanip_walk_minutes,
            hanip_phone,hanip_is_cafeteria,hanip_building,hanip_contractor,hanip_solo_friendly)
        values(input.name,input.address,location.legacy_value,codes[1],codes,input.walk_minutes,input.phone,input.is_cafeteria,
            case when input.is_cafeteria then input.building end,case when input.is_cafeteria then input.contractor end,input.solo_friendly)
        returning * into saved;
    else
        update public.restaurants set name=input.name,address=input.address,region=location.legacy_value,
            hanip_cuisine_category=codes[1],hanip_food_codes=codes,hanip_walk_minutes=input.walk_minutes,hanip_phone=input.phone,
            hanip_is_cafeteria=input.is_cafeteria,hanip_building=case when input.is_cafeteria then input.building end,
            hanip_contractor=case when input.is_cafeteria then input.contractor end,hanip_solo_friendly=input.solo_friendly,
            updated_at=clock_timestamp() where id=p_id returning * into saved;
    end if;
    delete from public.hanip_restaurant_food_categories where restaurant_id=saved.id and not(category_id=any(p_food_ids));
    insert into public.hanip_restaurant_food_categories(restaurant_id,category_id)
    select saved.id,id from unnest(p_food_ids) ids(id) on conflict do nothing;
    insert into private.hanip_restaurant_fact_log(restaurant_id,actor_id,previous_facts,updated_facts,reason)
    values(saved.id,caller,previous_facts,jsonb_build_object('name',saved.name,'address',saved.address,'region',saved.region,
        'walk_minutes',saved.hanip_walk_minutes,'phone',saved.hanip_phone,'is_cafeteria',saved.hanip_is_cafeteria,
        'building',saved.hanip_building,'contractor',saved.hanip_contractor,'solo_friendly',saved.hanip_solo_friendly,
        'food_category_ids',p_food_ids),trim(p_reason));
    return jsonb_build_object('id',saved.id::text,'updated_at',saved.updated_at);
exception when unique_violation then raise sqlstate 'PT409' using message='RESTAURANT_ALREADY_LISTED';
end;
$$;
revoke all on function public.hanip_save_restaurant_facts(bigint,timestamptz,jsonb,bigint,bigint[],text,boolean) from public,anon,authenticated,service_role;
grant execute on function public.hanip_save_restaurant_facts(bigint,timestamptz,jsonb,bigint,bigint[],text,boolean) to authenticated;

create or replace view private.hanip_audit_events with (security_barrier=true) as
    select 'member_details:'||id as id,'member_details'::text as resource_type,target_id::text as resource_id,
        actor_id,'read'::text as action,field,reason,created_at from private.hanip_member_access_log
    union all select 'review_moderation:'||id,'review',review_id::text,actor_id,action,null,reason,created_at
        from private.hanip_review_moderation_events
    union all select 'rating_hold:'||id,'review',review_id::text,actor_id,case when hold then 'hold_rating' else 'release_rating' end,null,reason,created_at
        from private.hanip_rating_hold_events
    union all select 'reply_report:'||id,'reply',review_id::text,resolved_by,outcome,null,outcome_reason,resolved_at
        from private.hanip_reply_reports where resolved_at is not null
    union all select 'account_action:'||id,'account',target_id::text,requested_by,action,null,reason,created_at
        from private.hanip_account_actions
    union all select 'account_approval:'||a.id||':'||v.administrator_id,'account',a.target_id::text,v.administrator_id,'approve_suspend',null,null,v.approved_at
        from private.hanip_account_approvals v join private.hanip_account_actions a on a.id=v.action_id
    union all select 'review_appeal:'||id,'review_appeal',id::text,decided_by,state,null,decision_reason,decided_at
        from private.hanip_review_appeals where decided_at is not null
    union all select 'account_appeal:'||id,'account_appeal',id::text,decided_by,state,null,decision_reason,decided_at
        from private.hanip_account_appeals where decided_at is not null
    union all select 'price:'||id,'menu',menu_id::text,changed_by,'change_price',null,null,changed_at
        from private.hanip_menu_price_history
    union all select 'category:'||id,'category',kind||'/'||category_id,actor_id,action,null,null,created_at
        from private.hanip_catalog_category_log
    union all select 'restaurant_status:'||id,'restaurant',restaurant_id::text,actor_id,case when is_closed then 'close' else 'reopen' end,null,reason,created_at
        from private.hanip_restaurant_status_log
    union all select 'restaurant_manager:'||id,'restaurant',restaurant_id::text,actor_id,action,manager_role,reason,created_at
        from private.hanip_restaurant_access_log
    union all select 'hours:'||id,case when restaurant_id is null then 'service_calendar' else 'restaurant' end,
        restaurant_id::text,actor_id,operation,null,null,changed_at from private.hanip_hours_history
    union all select 'restaurant_tags:'||id,'restaurant',restaurant_id::text,actor_id,'replace_tags',null,null,created_at
        from private.hanip_restaurant_tag_changes
    union all select 'correction:'||id,'correction',id::text,decided_by,state,field_name,decision_reason,decided_at
        from private.hanip_corrections where decided_at is not null
    union all select 'merge:'||id,kind,source_id::text,actor_id,'merge','target '||target_id,reason,created_at
        from private.hanip_merge_history
    union all select 'restaurant_facts:'||id,'restaurant',restaurant_id::text,actor_id,
        case when previous_facts is null then 'create_restaurant' else 'update_restaurant' end,null,reason,created_at
        from private.hanip_restaurant_fact_log;

notify pgrst, 'reload schema';
commit;
