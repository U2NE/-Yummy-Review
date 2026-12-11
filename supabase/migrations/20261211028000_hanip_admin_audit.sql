begin;

create view private.hanip_audit_events with (security_barrier=true) as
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
        from private.hanip_merge_history;
revoke all on private.hanip_audit_events from public,anon,authenticated,service_role;

create function public.hanip_admin_audit(p_kind text,p_resource text,p_actor uuid,p_from timestamptz,p_to timestamptz,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare result jsonb;
begin
    perform private.hanip_require_author(false);
    if not private.is_server_admin() then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset<0 or p_from>p_to
        or char_length(p_resource)>100 or (p_kind is not null and p_kind not in ('member_details','review','reply','account',
            'review_appeal','account_appeal','menu','category','restaurant','service_calendar','correction')) then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    with matched as (
        select e.* from private.hanip_audit_events e
        where (p_kind is null or e.resource_type=p_kind) and (p_resource is null or e.resource_id=p_resource)
            and (p_actor is null or e.actor_id=p_actor)
            and (p_from is null or e.created_at>=p_from) and (p_to is null or e.created_at<=p_to)
    ), page as (
        select * from matched order by created_at desc,id desc limit p_limit offset p_offset
    )
    select jsonb_build_object('total',(select count(*) from matched),
        'items',coalesce((select jsonb_agg(to_jsonb(p) order by p.created_at desc,p.id desc) from page p),'[]'::jsonb)) into result;
    return result;
end;
$$;
revoke all on function public.hanip_admin_audit(text,text,uuid,timestamptz,timestamptz,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.hanip_admin_audit(text,text,uuid,timestamptz,timestamptz,integer,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
