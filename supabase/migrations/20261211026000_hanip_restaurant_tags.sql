begin;

alter table public.hanip_catalog_categories drop constraint hanip_catalog_categories_kind_check,
    add constraint hanip_catalog_categories_kind_check check(kind in ('locations','foods','tags'));
alter table private.hanip_category_suggestions drop constraint hanip_category_suggestions_kind_check,
    add constraint hanip_category_suggestions_kind_check check(kind in ('locations','foods','menu_types','tags'));

create table public.hanip_restaurant_tags (
    restaurant_id bigint not null references public.restaurants(id) on delete cascade,
    tag_id bigint not null,
    kind text generated always as ('tags'::text) stored,
    primary key(restaurant_id,tag_id),
    foreign key(kind,tag_id) references public.hanip_catalog_categories(kind,id)
);
create index hanip_restaurants_for_tag on public.hanip_restaurant_tags(tag_id,restaurant_id);
alter table public.hanip_restaurant_tags enable row level security;
revoke all on public.hanip_restaurant_tags from public,anon,authenticated,service_role;
grant select on public.hanip_restaurant_tags to anon,authenticated;
create policy hanip_read_restaurant_tags on public.hanip_restaurant_tags for select to anon,authenticated
    using (exists (select 1 from public.restaurants r where r.id=restaurant_id));

create table private.hanip_restaurant_tag_changes (
    id bigint generated always as identity primary key,
    restaurant_id bigint not null references public.restaurants(id) on delete cascade,
    actor_id uuid references auth.users(id) on delete set null,
    previous_ids bigint[] not null,
    new_ids bigint[] not null,
    created_at timestamptz not null default clock_timestamp()
);
alter table private.hanip_restaurant_tag_changes enable row level security;
revoke all on private.hanip_restaurant_tag_changes from public,anon,authenticated,service_role;

create function public.hanip_replace_restaurant_tags(p_restaurant_id bigint,p_ids bigint[],p_expected bigint[])
returns bigint[] language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid:=private.hanip_require_manager(p_restaurant_id);
    previous bigint[];
    selected bigint[];
    expected bigint[];
begin
    if p_ids is null or p_expected is null
        or (select count(distinct id) from unnest(p_ids) items(id))<>cardinality(p_ids) then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    perform 1 from public.restaurants where id=p_restaurant_id and hanip_merged_into is null for update;
    if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
    select array(select tag_id from public.hanip_restaurant_tags where restaurant_id=p_restaurant_id order by tag_id) into previous;
    select array(select id from unnest(p_expected) items(id) order by id) into expected;
    if previous is distinct from expected then raise sqlstate 'PT409' using message='STALE_WRITE'; end if;
    perform 1 from public.hanip_catalog_categories where kind='tags' and id=any(p_ids) order by id for key share;
    select array(select id from public.hanip_catalog_categories where kind='tags' and id=any(p_ids) order by id) into selected;
    if cardinality(selected)<>cardinality(p_ids) then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
    if previous=selected then return selected; end if;
    delete from public.hanip_restaurant_tags where restaurant_id=p_restaurant_id and not(tag_id=any(selected));
    insert into public.hanip_restaurant_tags(restaurant_id,tag_id) select p_restaurant_id,id from unnest(selected) items(id) on conflict do nothing;
    insert into private.hanip_restaurant_tag_changes(restaurant_id,actor_id,previous_ids,new_ids)
    values(p_restaurant_id,caller,previous,selected);
    return selected;
end;
$$;
revoke all on function public.hanip_replace_restaurant_tags(bigint,bigint[],bigint[]) from public,anon,authenticated,service_role;
grant execute on function public.hanip_replace_restaurant_tags(bigint,bigint[],bigint[]) to authenticated;

create function private.hanip_move_merged_restaurant_tags()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin
    with moved as (delete from public.hanip_restaurant_tags where restaurant_id=old.id returning tag_id)
    insert into public.hanip_restaurant_tags(restaurant_id,tag_id)
    select new.hanip_merged_into,tag_id from moved on conflict do nothing;
    return new;
end;
$$;
revoke all on function private.hanip_move_merged_restaurant_tags() from public,anon,authenticated,service_role;
create trigger hanip_move_merged_restaurant_tags after update of hanip_merged_into on public.restaurants
for each row when (old.hanip_merged_into is null and new.hanip_merged_into is not null)
execute function private.hanip_move_merged_restaurant_tags();

create or replace function public.hanip_change_catalog_category(p_kind text,p_id bigint,p_name text,p_delete boolean)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    current_category public.hanip_catalog_categories;
    saved public.hanip_catalog_categories;
    action text;
begin
    if not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message = 'ADMIN_REQUIRED'; end if;
    if p_kind is null or p_kind not in ('foods','locations','tags') or p_delete is null
       or (p_delete and p_id is null)
       or (not p_delete and (p_name is null or char_length(trim(p_name)) not between 1 and 80)) then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;

    if p_id is null then
        action := 'create';
        insert into public.hanip_catalog_categories(kind,name,legacy_value)
        values (p_kind,trim(p_name),case when p_kind='locations' then gen_random_uuid()::text end) returning * into saved;
    else
        select * into current_category from public.hanip_catalog_categories where kind=p_kind and id=p_id for update;
        if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
        if p_delete then
            if exists (select 1 from private.hanip_restaurant_requests q where q.publication_status='pending' and (
                    (p_kind='locations' and (q.location_category_id=p_id or q.region=current_category.legacy_value))
                    or (p_kind='foods' and (p_id=any(q.food_category_ids) or current_category.legacy_value=any(q.food_codes)))))
                or (p_kind='locations' and exists (select 1 from public.restaurants r where r.region=current_category.legacy_value))
                or (p_kind='tags' and exists (select 1 from public.hanip_restaurant_tags t where t.tag_id=p_id))
                or (p_kind='foods' and (
                    exists (select 1 from public.hanip_restaurant_food_categories f where f.category_id=p_id)
                    or exists (select 1 from public.menus m where m.cuisine_category=current_category.legacy_value)
                    or exists (select 1 from public.restaurants r where r.hanip_cuisine_category=current_category.legacy_value
                        or current_category.legacy_value=any(r.hanip_food_codes))
                )) then
                raise sqlstate 'PT409' using message = 'CATEGORY_IN_USE';
            end if;
            action := 'delete';
            delete from public.hanip_catalog_categories where kind=p_kind and id=p_id;
        else
            action := 'rename';
            if current_category.name=trim(p_name) then return jsonb_build_object('id',p_id,'name',current_category.name); end if;
            update public.hanip_catalog_categories set name=trim(p_name) where kind=p_kind and id=p_id returning * into saved;
        end if;
    end if;
    insert into private.hanip_catalog_category_log(actor_id,kind,category_id,action,previous_name,new_name)
    values(caller,p_kind,coalesce(p_id,saved.id),action,current_category.name,saved.name);
    return jsonb_build_object('id',coalesce(p_id,saved.id),'name',saved.name);
end;
$$;

create or replace function public.hanip_submit_category_suggestion(p_kind text,p_name text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    saved private.hanip_category_suggestions;
begin
    if p_kind is null or p_kind not in ('locations','foods','menu_types','tags') or p_name is null or
        char_length(trim(p_name)) not between 1 and 60 then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
    if private.hanip_find_category_by_name(p_kind,p_name) is not null then
        raise sqlstate 'PT409' using message='CATEGORY_ALREADY_EXISTS';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(caller::text,31288));
    if (select count(*) from private.hanip_category_suggestions s where s.author_id=caller
        and s.created_at > now()-interval '24 hours') >= 10 then
        raise sqlstate 'PT429' using message='CATEGORY_SUGGESTION_RATE_LIMIT';
    end if;
    insert into private.hanip_category_suggestions(author_id,kind,name) values(caller,p_kind,trim(p_name)) returning * into saved;
    return private.hanip_category_suggestion_json(saved);
exception when unique_violation then raise sqlstate 'PT409' using message='CATEGORY_SUGGESTION_EXISTS';
end;
$$;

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
    end if;
    return result;
end;
$$;

notify pgrst, 'reload schema';
commit;
