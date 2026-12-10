begin;

alter table public.restaurants
    add column hanip_walk_minutes integer check (hanip_walk_minutes >= 0),
    add column hanip_phone text check (char_length(hanip_phone) <= 32),
    add column hanip_is_cafeteria boolean not null default false,
    add column hanip_building text check (char_length(hanip_building) <= 160),
    add column hanip_contractor text check (char_length(hanip_contractor) <= 160),
    add column hanip_solo_friendly boolean,
    add column hanip_food_codes text[] not null default '{}' check (
        hanip_food_codes <@ array['KOREAN','WESTERN','CHINESE','JAPANESE','SNACK','PUB','CAFE','OTHER']::text[]);
grant select (hanip_walk_minutes,hanip_phone,hanip_is_cafeteria,hanip_building,hanip_contractor,
    hanip_solo_friendly,hanip_food_codes) on public.restaurants to anon, authenticated;

update public.restaurants set hanip_is_cafeteria = true, hanip_building = '혜당관 1층'
where name = '1947 Commons 학생식당' and address = '경기도 용인시 수지구 죽전로 152 혜당관 1층';

create table private.hanip_restaurant_requests (
    id bigint generated always as identity primary key,
    author_id uuid references auth.users(id) on delete set null,
    name text not null check (char_length(name) between 1 and 160),
    address text not null check (char_length(address) between 1 and 300),
    region text not null check (char_length(region) between 1 and 160),
    walk_minutes integer not null check (walk_minutes >= 0),
    food_codes text[] not null check (cardinality(food_codes) between 1 and 8 and
        food_codes <@ array['KOREAN','WESTERN','CHINESE','JAPANESE','SNACK','PUB','CAFE','OTHER']::text[]
        and array_position(food_codes, null) is null),
    phone text check (char_length(phone) <= 32 and phone ~ '^[0-9+() .-]+$'),
    is_cafeteria boolean not null default false,
    building text check (char_length(building) <= 160),
    contractor text check (char_length(contractor) <= 160),
    solo_friendly boolean,
    publication_status text not null default 'pending' check (publication_status in ('pending','published','rejected')),
    restaurant_id bigint references public.restaurants(id) on delete restrict,
    decided_by uuid references auth.users(id) on delete set null,
    reason text check (char_length(reason) between 1 and 500),
    created_at timestamptz not null default clock_timestamp(),
    decided_at timestamptz,
    check ((publication_status = 'published') = (restaurant_id is not null)),
    check ((publication_status = 'pending') = (decided_at is null and reason is null))
);

create unique index hanip_pending_restaurant_name_address on private.hanip_restaurant_requests
    (regexp_replace(lower(name),'[[:space:]]','','g'),regexp_replace(lower(address),'[[:space:]]','','g'))
    where publication_status = 'pending';
create index hanip_restaurant_requests_author_list on private.hanip_restaurant_requests (author_id,created_at desc,id desc);
alter table private.hanip_restaurant_requests enable row level security;
revoke all on private.hanip_restaurant_requests from public, anon, authenticated;

create function private.hanip_restaurant_request_json(r private.hanip_restaurant_requests)
returns jsonb language sql stable set search_path = pg_catalog as $$
    select (to_jsonb(r) - 'author_id' - 'decided_by') || jsonb_build_object('id',r.id::text,'restaurant_id',r.restaurant_id::text);
$$;
revoke all on function private.hanip_restaurant_request_json(private.hanip_restaurant_requests) from public, anon, authenticated;

create function public.hanip_request_restaurant(p_data jsonb)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(true);
    request private.hanip_restaurant_requests;
begin
    if jsonb_typeof(p_data) is distinct from 'object' then raise sqlstate 'PT422' using message = 'INVALID_INPUT'; end if;
    insert into private.hanip_restaurant_requests (author_id,name,address,region,walk_minutes,food_codes,phone,is_cafeteria,building,contractor,solo_friendly)
    select caller,trim(x.name),trim(x.address),x.region,x.walk_minutes,x.food_codes,nullif(trim(x.phone),''),
        coalesce(x.is_cafeteria,false),nullif(trim(x.building),''),nullif(trim(x.contractor),''),x.solo_friendly
    from jsonb_to_record(p_data) as x(name text,address text,region text,walk_minutes integer,food_codes text[],phone text,
        is_cafeteria boolean,building text,contractor text,solo_friendly boolean)
    where exists (select 1 from public.restaurants r where r.region = x.region)
    returning * into request;
    if not found then raise sqlstate 'PT422' using message = 'INVALID_INPUT'; end if;
    if exists (select 1 from public.restaurants r where regexp_replace(lower(r.name),'[[:space:]]','','g') =
        regexp_replace(lower(request.name),'[[:space:]]','','g')) then
        raise sqlstate 'PT409' using message = 'RESTAURANT_ALREADY_LISTED';
    end if;
    return private.hanip_restaurant_request_json(request);
exception when unique_violation then raise sqlstate 'PT409' using message = 'RESTAURANT_REQUEST_EXISTS';
end;
$$;

create function public.hanip_list_restaurant_requests(p_admin boolean,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    result jsonb;
begin
    if p_admin is true and not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message = 'ADMIN_REQUIRED'; end if;
    if p_admin is null or p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    with matches as (
        select * from private.hanip_restaurant_requests where
            (p_admin and publication_status = 'pending') or (not p_admin and author_id = caller)
    )
    select jsonb_build_object('total',(select count(*) from matches),'items',
        (select coalesce(jsonb_agg(private.hanip_restaurant_request_json(m) order by m.created_at desc,m.id desc),'[]')
            from (select * from matches order by created_at desc,id desc limit p_limit offset p_offset) m))
    into result;
    return result;
end;
$$;

create function public.hanip_decide_restaurant_request(p_id bigint,p_status text,p_reason text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    request private.hanip_restaurant_requests;
    published_id bigint;
begin
    if not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message = 'ADMIN_REQUIRED'; end if;
    if p_status is null or p_status not in ('published','rejected') or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    select * into request from private.hanip_restaurant_requests where id=p_id for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    if request.publication_status <> 'pending' then raise sqlstate 'PT409' using message = 'ALREADY_PROCESSED'; end if;
    if p_status = 'published' then
        perform pg_advisory_xact_lock(hashtextextended(regexp_replace(lower(request.name),'[[:space:]]','','g'),0));
        if exists (select 1 from public.restaurants r where regexp_replace(lower(r.name),'[[:space:]]','','g') =
            regexp_replace(lower(request.name),'[[:space:]]','','g')) then
            raise sqlstate 'PT409' using message = 'RESTAURANT_ALREADY_LISTED';
        end if;
        insert into public.restaurants(name,address,region,hanip_cuisine_category,hanip_food_codes,hanip_walk_minutes,
            hanip_phone,hanip_is_cafeteria,hanip_building,hanip_contractor,hanip_solo_friendly)
        values(request.name,request.address,request.region,request.food_codes[1],request.food_codes,request.walk_minutes,
            request.phone,request.is_cafeteria,request.building,request.contractor,request.solo_friendly)
        returning id into published_id;
    end if;
    update private.hanip_restaurant_requests set publication_status=p_status, reason=trim(p_reason), decided_by=caller,
        decided_at=clock_timestamp(),restaurant_id=published_id where id=p_id returning * into request;
    return private.hanip_restaurant_request_json(request);
exception when unique_violation then raise sqlstate 'PT409' using message = 'RESTAURANT_ALREADY_LISTED';
end;
$$;

revoke all on function public.hanip_request_restaurant(jsonb),public.hanip_list_restaurant_requests(boolean,integer,integer),
    public.hanip_decide_restaurant_request(bigint,text,text) from public, anon, authenticated;
grant execute on function public.hanip_request_restaurant(jsonb),public.hanip_list_restaurant_requests(boolean,integer,integer),
    public.hanip_decide_restaurant_request(bigint,text,text) to authenticated;

notify pgrst, 'reload schema';
commit;
