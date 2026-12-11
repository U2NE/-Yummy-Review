begin;

alter table private.hanip_review_drafts alter column menu_id drop not null,
    add column restaurant_id bigint references public.restaurants(id) on delete cascade,
    add column restaurant_scores jsonb not null default '{}'::jsonb,
    add constraint hanip_draft_restaurant_owner unique(author_id,restaurant_id),
    add constraint hanip_draft_one_target check (
        (menu_id is not null and restaurant_id is null and restaurant_scores='{}'::jsonb) or
        (menu_id is null and restaurant_id is not null and taste_score is null and value_score is null and portion_score is null
            and private.hanip_valid_restaurant_scores(restaurant_scores))
    );

create or replace function private.hanip_draft_json(d private.hanip_review_drafts)
returns jsonb language sql stable set search_path=pg_catalog as $$
    select jsonb_build_object('id',d.id::text,'review_type',case when d.menu_id is null then 'restaurant' else 'menu' end,
        'menu_id',d.menu_id::text,'menu_name',m.name,'restaurant_id',r.id::text,'restaurant_name',r.name,'updated_at',d.updated_at,
        'photo_ids',coalesce((select jsonb_agg(p.media_id order by p.sort_order) from private.hanip_draft_photo_links p
            where p.draft_id=d.id),'[]'::jsonb),
        'payload',jsonb_build_object('overall_score',d.overall_score,'taste_score',d.taste_score,'value_score',d.value_score,
            'portion_score',d.portion_score,'scores',d.restaurant_scores,'comment',d.comment,'sponsored',d.sponsored))
    from public.restaurants r left join public.menus m on m.id=d.menu_id
    where r.id=coalesce(d.restaurant_id,m.restaurant_id);
$$;

create function public.hanip_list_restaurant_drafts(p_restaurant_id bigint,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare caller uuid:=private.hanip_require_author(false);
begin
    if p_restaurant_id is null or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset<0 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    return jsonb_build_object('total',(select count(*) from private.hanip_review_drafts d
         where d.author_id=caller and d.restaurant_id=p_restaurant_id),
        'items',(select coalesce(jsonb_agg(private.hanip_draft_json(d) order by d.updated_at desc,d.id desc),'[]')
         from (select * from private.hanip_review_drafts where author_id=caller and restaurant_id=p_restaurant_id
             order by updated_at desc,id desc limit p_limit offset p_offset) d));
end;
$$;

create function private.hanip_replace_draft_photos(p_id bigint,p_caller uuid,p_photo_ids uuid[])
returns void language plpgsql set search_path=pg_catalog as $$
begin
    if p_photo_ids is null then return; end if;
    perform private.hanip_check_photo_links(p_photo_ids,p_caller,null,p_id);
    delete from private.hanip_draft_photo_links where draft_id=p_id;
    insert into private.hanip_draft_photo_links(media_id,draft_id,sort_order)
    select id,p_id,position from unnest(p_photo_ids) with ordinality as photos(id,position);
end;
$$;
revoke all on function private.hanip_replace_draft_photos(bigint,uuid,uuid[]) from public,anon,authenticated,service_role;

create or replace function public.hanip_save_draft(
    p_draft_id bigint,p_menu_id bigint,p_expected_updated_at timestamptz,
    p_overall_score numeric,p_taste_score numeric,p_value_score numeric,p_portion_score numeric,
    p_comment text,p_sponsored boolean
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare caller uuid:=private.hanip_require_author(false); draft private.hanip_review_drafts;
begin
    if p_draft_id is null then
        if not exists(select 1 from public.menus where id=p_menu_id and active) then
            raise sqlstate 'PT409' using message='TARGET_NOT_REVIEWABLE';
        end if;
        insert into private.hanip_review_drafts(author_id,menu_id,overall_score,taste_score,value_score,portion_score,comment,sponsored)
        values(caller,p_menu_id,p_overall_score,p_taste_score,p_value_score,p_portion_score,p_comment,p_sponsored) returning * into draft;
    else
        select * into draft from private.hanip_review_drafts where id=p_draft_id and author_id=caller and menu_id is not null for update;
        if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
        if draft.updated_at is distinct from p_expected_updated_at then raise sqlstate 'PT409' using message='STALE_WRITE'; end if;
        update private.hanip_review_drafts set overall_score=p_overall_score,taste_score=p_taste_score,value_score=p_value_score,
            portion_score=p_portion_score,comment=p_comment,sponsored=p_sponsored,updated_at=clock_timestamp()
        where id=draft.id returning * into draft;
    end if;
    return private.hanip_draft_json(draft);
exception when unique_violation then raise sqlstate 'PT409' using message='DRAFT_EXISTS';
end;
$$;

create or replace function public.hanip_save_draft_with_photos(
    p_draft_id bigint,p_menu_id bigint,p_expected_updated_at timestamptz,
    p_overall_score numeric,p_taste_score numeric,p_value_score numeric,p_portion_score numeric,
    p_comment text,p_sponsored boolean,p_photo_ids uuid[]
) returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid:=private.hanip_require_author(false);
    saved jsonb;
begin
    saved:=public.hanip_save_draft(p_draft_id,p_menu_id,p_expected_updated_at,p_overall_score,
        p_taste_score,p_value_score,p_portion_score,p_comment,p_sponsored);
    if p_photo_ids is null then return saved; end if;
    perform private.hanip_replace_draft_photos((saved->>'id')::bigint,caller,p_photo_ids);
    return saved || jsonb_build_object('photo_ids',p_photo_ids);
end;
$$;

create function public.hanip_save_restaurant_draft(p_draft_id bigint,p_restaurant_id bigint,p_expected_updated_at timestamptz,
    p_rating numeric,p_scores jsonb,p_comment text,p_sponsored boolean,p_photo_ids uuid[])
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid:=private.hanip_require_author(false);
    saved private.hanip_review_drafts;
begin
    if not coalesce(private.hanip_valid_restaurant_scores(p_scores),false) or p_sponsored is null then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    if p_draft_id is null then
        perform 1 from public.restaurants where id=p_restaurant_id and hanip_closed_at is null and hanip_merged_into is null for share;
        if not found then raise sqlstate 'PT409' using message='TARGET_NOT_REVIEWABLE'; end if;
        insert into private.hanip_review_drafts(author_id,restaurant_id,overall_score,restaurant_scores,comment,sponsored)
        values(caller,p_restaurant_id,p_rating,p_scores,nullif(trim(p_comment),''),p_sponsored) returning * into saved;
    else
        select * into saved from private.hanip_review_drafts where id=p_draft_id and author_id=caller and restaurant_id is not null for update;
        if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
        if saved.updated_at is distinct from p_expected_updated_at then raise sqlstate 'PT409' using message='STALE_WRITE'; end if;
        update private.hanip_review_drafts set overall_score=p_rating,restaurant_scores=p_scores,comment=nullif(trim(p_comment),''),
            sponsored=p_sponsored,updated_at=clock_timestamp() where id=p_draft_id returning * into saved;
    end if;
    perform private.hanip_replace_draft_photos(saved.id,caller,p_photo_ids);
    return private.hanip_draft_json(saved);
exception when unique_violation then raise sqlstate 'PT409' using message='DRAFT_EXISTS';
end;
$$;

create function public.hanip_post_restaurant_draft(p_draft_id bigint,p_restaurant_id bigint,p_expected_updated_at timestamptz,
    p_rating numeric,p_scores jsonb,p_comment text,p_sponsored boolean,p_photo_ids uuid[])
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid:=private.hanip_require_author(true);
    draft private.hanip_review_drafts;
    posted jsonb;
begin
    perform 1 from public.restaurants where id=p_restaurant_id and hanip_closed_at is null and hanip_merged_into is null for share;
    if not found then raise sqlstate 'PT409' using message='TARGET_NOT_REVIEWABLE'; end if;
    select * into draft from private.hanip_review_drafts where id=p_draft_id and author_id=caller and restaurant_id is not null for update;
    if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
    if draft.restaurant_id is distinct from p_restaurant_id or draft.updated_at is distinct from p_expected_updated_at then
        raise sqlstate 'PT409' using message='STALE_WRITE';
    end if;
    if p_photo_ids is null then
        select coalesce(array_agg(media_id order by sort_order),'{}'::uuid[]) into p_photo_ids
        from private.hanip_draft_photo_links where draft_id=p_draft_id;
    end if;
    posted:=public.hanip_save_restaurant_review(p_restaurant_id,null,null,p_rating,p_scores,p_comment,p_sponsored);
    delete from private.hanip_review_drafts where id=p_draft_id;
    return private.hanip_set_review_photos((posted->>'id')::bigint,caller,null,false,p_photo_ids);
end;
$$;

create function private.hanip_move_merged_restaurant_drafts()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin
    update private.hanip_review_drafts set restaurant_id=new.hanip_merged_into,updated_at=clock_timestamp() where restaurant_id=old.id;
    return new;
exception when unique_violation then raise sqlstate 'PT409' using message='CATALOG_MERGE_BLOCKED';
end;
$$;
revoke all on function private.hanip_move_merged_restaurant_drafts() from public,anon,authenticated,service_role;
create trigger hanip_move_merged_restaurant_drafts after update of hanip_merged_into on public.restaurants
for each row when (old.hanip_merged_into is null and new.hanip_merged_into is not null)
execute function private.hanip_move_merged_restaurant_drafts();

create or replace function public.hanip_merge_preview(p_type text,p_source bigint,p_target bigint)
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
    if p_type='restaurant' and result ? 'source' then
        result:=jsonb_set(result,'{counts,tags}',to_jsonb((select count(*) from public.hanip_restaurant_tags where restaurant_id=p_source)));
        result:=jsonb_set(result,'{counts,drafts}',to_jsonb((select count(*) from private.hanip_review_drafts where restaurant_id=p_source)));
        if exists(select 1 from private.hanip_review_drafts a join private.hanip_review_drafts b using(author_id)
            where a.restaurant_id=p_source and b.restaurant_id=p_target) then
            result:=result || jsonb_build_object('can_merge',false,'blocked',(result->'blocked') || jsonb_build_array('overlapping_drafts'));
        end if;
    end if;
    return result;
end;
$$;

revoke all on function public.hanip_list_restaurant_drafts(bigint,integer,integer),
    public.hanip_save_restaurant_draft(bigint,bigint,timestamptz,numeric,jsonb,text,boolean,uuid[]),
    public.hanip_post_restaurant_draft(bigint,bigint,timestamptz,numeric,jsonb,text,boolean,uuid[])
    from public,anon,authenticated,service_role;
grant execute on function public.hanip_list_restaurant_drafts(bigint,integer,integer),
    public.hanip_save_restaurant_draft(bigint,bigint,timestamptz,numeric,jsonb,text,boolean,uuid[]),
    public.hanip_post_restaurant_draft(bigint,bigint,timestamptz,numeric,jsonb,text,boolean,uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;
