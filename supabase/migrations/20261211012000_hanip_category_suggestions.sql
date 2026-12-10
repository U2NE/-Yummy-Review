begin;

create table private.hanip_category_suggestions (
    id bigint generated always as identity primary key,
    author_id uuid references auth.users(id) on delete set null,
    kind text not null check (kind in ('locations','foods','menu_types')),
    name text not null check (name=trim(name) and char_length(name) between 1 and 60),
    state text not null default 'pending' check (state in ('pending','applied','rejected')),
    category_id bigint,
    created_at timestamptz not null default clock_timestamp(),
    handled_at timestamptz,
    handled_by uuid references auth.users(id) on delete set null,
    reason text check (char_length(reason) between 1 and 500),
    check ((state='pending') = (handled_at is null) and (handled_at is null) = (reason is null)),
    check ((state='applied') = (category_id is not null))
);
create index hanip_category_suggestion_queue on private.hanip_category_suggestions(created_at,id) where state='pending';
create index hanip_category_suggestion_history on private.hanip_category_suggestions(author_id,created_at desc,id desc);
create unique index hanip_category_suggestion_pending_name
    on private.hanip_category_suggestions(author_id,kind,lower(name)) where state='pending';
alter table private.hanip_category_suggestions enable row level security;
revoke all on private.hanip_category_suggestions from public,anon,authenticated,service_role;

create function private.hanip_find_category_by_name(p_kind text,p_name text)
returns bigint language sql stable set search_path = pg_catalog as $$
    select case when p_kind='menu_types' then (
        select id from public.hanip_menu_types where lower(name)=lower(trim(p_name))
    ) else (
        select id from public.hanip_catalog_categories where kind=p_kind and lower(name)=lower(trim(p_name))
    ) end;
$$;

create function private.hanip_category_suggestion_json(s private.hanip_category_suggestions)
returns jsonb language sql stable set search_path = pg_catalog as $$
    select (to_jsonb(s)-'author_id'-'handled_by') || jsonb_build_object('id',s.id::text,'category_id',s.category_id::text);
$$;

create function public.hanip_submit_category_suggestion(p_kind text,p_name text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    saved private.hanip_category_suggestions;
begin
    if p_kind is null or p_kind not in ('locations','foods','menu_types') or p_name is null or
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

create function public.hanip_list_category_suggestions(p_admin boolean,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
begin
    if p_admin is true and not coalesce(private.is_server_admin(),false) then
        raise sqlstate 'PT403' using message='ADMIN_REQUIRED';
    end if;
    if p_admin is null or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    return (
        with matched as (
            select * from private.hanip_category_suggestions s where (p_admin and s.state='pending') or (not p_admin and s.author_id=caller)
        )
        select jsonb_build_object('total',(select count(*) from matched),'items',(
            select coalesce(jsonb_agg(private.hanip_category_suggestion_json(s) order by s.created_at desc,s.id desc),'[]'::jsonb)
            from (select * from matched order by created_at desc,id desc limit p_limit offset p_offset) s
        ))
    );
end;
$$;

create function public.hanip_resolve_category_suggestion(p_id bigint,p_decision text,p_reason text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    target private.hanip_category_suggestions;
    chosen_id bigint;
    category jsonb;
begin
    if not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_decision is null or p_decision not in ('apply','reject') or p_reason is null or
        char_length(trim(p_reason)) not between 1 and 500 then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
    select * into target from private.hanip_category_suggestions where id=p_id for update;
    if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
    if target.state <> 'pending' then raise sqlstate 'PT409' using message='ALREADY_PROCESSED'; end if;
    if p_decision='apply' then
        perform pg_advisory_xact_lock(hashtextextended(target.kind||':'||lower(target.name),31289));
        chosen_id := private.hanip_find_category_by_name(target.kind,target.name);
        if chosen_id is null then
            begin
                category := case when target.kind='menu_types'
                    then public.hanip_change_menu_type(null,target.name,false)
                    else public.hanip_change_catalog_category(target.kind,null,target.name,false) end;
                chosen_id := (category->>'id')::bigint;
            exception when unique_violation then
                chosen_id := private.hanip_find_category_by_name(target.kind,target.name);
                if chosen_id is null then raise; end if;
            end;
        end if;
    end if;
    update private.hanip_category_suggestions set state=case when p_decision='apply' then 'applied' else 'rejected' end,
        category_id=chosen_id,handled_at=clock_timestamp(),handled_by=caller,reason=trim(p_reason)
    where id=p_id returning * into target;
    return private.hanip_category_suggestion_json(target);
end;
$$;

revoke all on function private.hanip_find_category_by_name(text,text),
    private.hanip_category_suggestion_json(private.hanip_category_suggestions),
    public.hanip_submit_category_suggestion(text,text),public.hanip_list_category_suggestions(boolean,integer,integer),
    public.hanip_resolve_category_suggestion(bigint,text,text) from public,anon,authenticated,service_role;
grant execute on function public.hanip_submit_category_suggestion(text,text),public.hanip_list_category_suggestions(boolean,integer,integer),
    public.hanip_resolve_category_suggestion(bigint,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
