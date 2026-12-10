begin;

create table public.hanip_menu_types (
    id bigint generated always as identity primary key,
    name text not null check (name = trim(name) and char_length(name) between 1 and 80)
);
create unique index hanip_menu_types_unique_name on public.hanip_menu_types (lower(name));
alter table public.hanip_menu_types enable row level security;
revoke all on public.hanip_menu_types from public, anon, authenticated;
grant select on public.hanip_menu_types to anon, authenticated;
create policy hanip_public_menu_types on public.hanip_menu_types for select to anon, authenticated using (true);

alter table public.menus
    add column hanip_menu_type_id bigint references public.hanip_menu_types(id) on delete restrict,
    add column hanip_portion text check (char_length(trim(hanip_portion)) between 1 and 80);
create index hanip_menu_type_active on public.menus (hanip_menu_type_id, restaurant_id, id) where active and hanip_menu_type_id is not null;
grant select (hanip_menu_type_id, hanip_portion) on public.menus to anon, authenticated;

create table private.hanip_menu_type_events (
    id bigint generated always as identity primary key,
    actor_id uuid references auth.users(id) on delete set null,
    action text not null,
    entity_id bigint not null,
    before_data jsonb,
    after_data jsonb,
    created_at timestamptz not null default clock_timestamp()
);
alter table private.hanip_menu_type_events enable row level security;
revoke all on private.hanip_menu_type_events from public, anon, authenticated;

insert into public.hanip_menu_types(name)
values ('아메리카노'), ('카페라떼'), ('김치찌개'), ('까르보나라'), ('고르곤졸라 피자'), ('페퍼로니 피자'), ('등심 돈카츠');

with named as (
    select id, case
        when name ~ '^([(](L|EX)[)](ICED|HOT) |아이스 )?아메리카노( 500ml)?$' then '아메리카노'
        when name ~ '^([(](L|EX)[)](ICED|HOT) |아이스 )?카페라떼( 500ml)?$' then '카페라떼'
        when name in ('김치찌개','생고기 김치찌개','[값찌개] 돼지김치찌개(밥포함)') then '김치찌개'
        when name in ('까르보나라', '까르보나라(베이컨크림파스타)') then '까르보나라'
        when name in ('고르곤졸라 피자','[10인치] 고르곤졸라 피자(10인치)') then '고르곤졸라 피자'
        when name in ('페퍼로니 피자','[10인치] 페퍼로니 피자(10인치)') then '페퍼로니 피자'
        when name in ('돈카츠(로스카츠)','등심돈까스정식(2장)') then '등심 돈카츠'
    end as type_name
    from public.menus where active
)
update public.menus m set hanip_menu_type_id = t.id
from named n join public.hanip_menu_types t on t.name = n.type_name
where m.id = n.id and m.hanip_menu_type_id is null;

create function public.hanip_change_menu_type(p_id bigint, p_name text, p_delete boolean)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    old_type public.hanip_menu_types;
    new_type public.hanip_menu_types;
    op text;
begin
    if not coalesce(private.is_server_admin(), false) then raise sqlstate 'PT403' using message = 'FORBIDDEN'; end if;
    if p_delete is null or (p_delete and p_id is null) then raise sqlstate 'PT422' using message = 'INVALID_INPUT'; end if;
    if p_id is not null then
        select * into old_type from public.hanip_menu_types where id = p_id for update;
        if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    end if;
    if p_delete then
        op := 'delete';
        delete from public.hanip_menu_types where id = p_id;
    elsif p_id is null then
        op := 'create';
        insert into public.hanip_menu_types(name) values (trim(p_name)) returning * into new_type;
    else
        op := 'rename';
        update public.hanip_menu_types set name = trim(p_name) where id = p_id returning * into new_type;
    end if;
    insert into private.hanip_menu_type_events(actor_id, action, entity_id, before_data, after_data)
    values (caller, op, coalesce(p_id,new_type.id), case when old_type.id is not null then to_jsonb(old_type) end,
        case when new_type.id is not null then to_jsonb(new_type) end);
    return case when new_type.id is not null then to_jsonb(new_type) else null end;
exception when foreign_key_violation then raise sqlstate 'PT409' using message = 'CATEGORY_IN_USE';
end;
$$;

create function public.hanip_save_menu_with_type(
    p_restaurant_id bigint, p_menu_id bigint, p_expected_updated_at timestamptz,
    p_name text, p_price integer, p_sale_status text, p_soldout_today boolean, p_category text,
    p_set_type boolean, p_menu_type_id bigint, p_set_portion boolean, p_portion text
)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare saved jsonb;
begin
    saved := public.hanip_save_menu(p_restaurant_id,p_menu_id,p_expected_updated_at,p_name,p_price,p_sale_status,p_soldout_today,p_category);
    if p_set_type or p_set_portion then
        perform private.hanip_update_menu_comparison((saved ->> 'id')::bigint, p_set_type, p_menu_type_id, p_set_portion, p_portion);
        saved := saved || jsonb_build_object('updated_at', (select updated_at from public.menus where id = (saved ->> 'id')::bigint));
    end if;
    return saved;
end;
$$;

create function private.hanip_update_menu_comparison(
    p_id bigint, p_set_type boolean, p_type_id bigint, p_set_portion boolean, p_portion text
)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare
    target public.menus;
    caller uuid;
    next_type bigint;
    next_portion text;
begin
    select * into target from public.menus where id = p_id for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    caller := private.hanip_require_manager(target.restaurant_id);
    next_type := case when p_set_type then p_type_id else target.hanip_menu_type_id end;
    next_portion := case when p_set_portion then nullif(trim(p_portion),'') else target.hanip_portion end;
    if next_type is not distinct from target.hanip_menu_type_id and next_portion is not distinct from target.hanip_portion then
        return;
    end if;
    update public.menus set hanip_menu_type_id = next_type, hanip_portion = next_portion where id = p_id;
    insert into private.hanip_menu_type_events(actor_id, action, entity_id, before_data, after_data)
    values (caller, 'assign_menu', p_id, jsonb_build_object('type_id',target.hanip_menu_type_id,'portion',target.hanip_portion),
        jsonb_build_object('type_id',next_type,'portion',next_portion));
exception when foreign_key_violation then raise sqlstate 'PT422' using message = 'INVALID_INPUT';
end;
$$;

revoke all on function public.hanip_change_menu_type(bigint,text,boolean),
    public.hanip_save_menu_with_type(bigint,bigint,timestamptz,text,integer,text,boolean,text,boolean,bigint,boolean,text),
    private.hanip_update_menu_comparison(bigint,boolean,bigint,boolean,text) from public, anon, authenticated;
grant execute on function public.hanip_change_menu_type(bigint,text,boolean),
    public.hanip_save_menu_with_type(bigint,bigint,timestamptz,text,integer,text,boolean,text,boolean,bigint,boolean,text) to authenticated;

notify pgrst, 'reload schema';
commit;
