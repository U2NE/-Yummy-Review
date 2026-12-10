begin;

create schema if not exists private;

create table private.hanip_school_domains (
    domain text primary key check (domain = lower(trim(domain)) and domain ~ '^[a-z0-9][a-z0-9.-]+[.][a-z]{2,}$')
);

create table private.hanip_reviews (
    id bigint generated always as identity primary key,
    author_id uuid not null references auth.users(id) on delete cascade,
    menu_id bigint not null references public.menus(id) on delete restrict,
    overall_score numeric check (overall_score between 1 and 5 and mod(overall_score * 2, 1) = 0),
    taste_score numeric check (taste_score between 1 and 5 and mod(taste_score * 2, 1) = 0),
    value_score numeric check (value_score between 1 and 5 and mod(value_score * 2, 1) = 0),
    portion_score numeric check (portion_score between 1 and 5 and mod(portion_score * 2, 1) = 0),
    comment text check (char_length(comment) <= 1000),
    sponsored boolean not null default false,
    price_at_write integer check (price_at_write >= 0),
    is_edited boolean not null default false,
    created_at timestamptz not null default clock_timestamp(),
    updated_at timestamptz not null default clock_timestamp(),
    deleted_at timestamptz,
    content_purged_at timestamptz,
    check (
        (content_purged_at is null and overall_score is not null)
        or (content_purged_at is not null and deleted_at is not null and overall_score is null)
    )
);

create index hanip_reviews_menu_latest on private.hanip_reviews (menu_id, created_at desc, id desc);
create index hanip_reviews_menu_author_latest on private.hanip_reviews (menu_id, author_id, created_at desc, id desc);
create index hanip_reviews_author_latest on private.hanip_reviews (author_id, created_at desc, id desc);
create index hanip_reviews_pending_purge on private.hanip_reviews (deleted_at)
    where deleted_at is not null and content_purged_at is null;

create table private.hanip_review_revisions (
    review_id bigint not null references private.hanip_reviews(id) on delete cascade,
    revision_no integer not null,
    snapshot jsonb not null,
    edited_at timestamptz not null default clock_timestamp(),
    primary key (review_id, revision_no)
);

alter table private.hanip_school_domains enable row level security;
alter table private.hanip_reviews enable row level security;
alter table private.hanip_review_revisions enable row level security;
revoke all on private.hanip_school_domains, private.hanip_reviews, private.hanip_review_revisions
    from public, anon, authenticated, service_role;

create function private.hanip_school_verified()
returns boolean language sql stable security definer set search_path = pg_catalog as $$
    select exists (
        select 1 from auth.users u
        join private.hanip_school_domains d on d.domain = split_part(lower(u.email), '@', 2)
        where u.id = auth.uid() and u.email_confirmed_at is not null
    );
$$;

create function private.hanip_require_author(p_school_required boolean)
returns uuid language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid := auth.uid();
begin
    if caller is null or not exists (select 1 from auth.users where id = caller) then
        raise sqlstate 'PT401' using message = 'AUTH_REQUIRED';
    end if;
    if private.legacy_password_change_required() then
        raise sqlstate 'PT403' using message = 'PASSWORD_CHANGE_REQUIRED';
    end if;
    if p_school_required and not private.hanip_school_verified() then
        raise sqlstate 'PT403' using message = 'SCHOOL_VERIFICATION_REQUIRED';
    end if;
    return caller;
end;
$$;

create function private.hanip_review_json(r private.hanip_reviews)
returns jsonb language sql stable security definer set search_path = pg_catalog as $$
    select jsonb_build_object(
        'id', r.id::text, 'menu_id', r.menu_id::text, 'overall_score', r.overall_score,
        'taste_score', r.taste_score, 'value_score', r.value_score, 'portion_score', r.portion_score,
        'comment', r.comment, 'sponsored', r.sponsored, 'price_at_write', r.price_at_write,
        'nickname', coalesce((select p.display_name from public.profiles p where p.user_id = r.author_id), '회원'),
        'owned_by_me', coalesce(r.author_id = auth.uid(), false), 'is_edited', r.is_edited,
        'created_at', r.created_at, 'updated_at', r.updated_at, 'deleted_at', r.deleted_at,
        'restorable_until', r.deleted_at + interval '14 days'
    );
$$;

revoke all on function private.hanip_school_verified(),
    private.hanip_require_author(boolean), private.hanip_review_json(private.hanip_reviews)
    from public, anon, authenticated, service_role;

create function public.hanip_me()
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid := auth.uid();
begin
    if caller is null or not exists (select 1 from auth.users where id = caller) then
        raise sqlstate 'PT401' using message = 'AUTH_REQUIRED';
    end if;
    return jsonb_build_object(
        'user_id', caller,
        'nickname', coalesce((select display_name from public.profiles where user_id = caller), '회원'),
        'school_verified', private.hanip_school_verified(),
        'writing_enabled', not private.legacy_password_change_required()
    );
end;
$$;

create function public.hanip_menu_ratings(p_menu_ids bigint[])
returns table (
    menu_id text, review_count bigint, rater_count bigint,
    rating numeric, taste_rating numeric, value_rating numeric, portion_rating numeric
) language sql stable security definer set search_path = pg_catalog as $$
    with requested as (
        select id from public.menus where active and id = any(p_menu_ids) and cardinality(p_menu_ids) <= 100
    ), latest as (
        select distinct on (r.menu_id, r.author_id) r.*
        from private.hanip_reviews r join requested m on m.id = r.menu_id
        order by r.menu_id, r.author_id, r.created_at desc, r.id desc
    ), eligible as (
        select * from latest where deleted_at is null
    ), counts as (
        select r.menu_id, count(*) as total
        from private.hanip_reviews r join requested m on m.id = r.menu_id
        where r.deleted_at is null group by r.menu_id
    )
    select m.id::text, coalesce(c.total, 0), count(e.id),
        case when count(e.id) >= 3 then round(avg(e.overall_score), 1) end,
        case when count(e.taste_score) >= 3 then round(avg(e.taste_score), 1) end,
        case when count(e.value_score) >= 3 then round(avg(e.value_score), 1) end,
        case when count(e.portion_score) >= 3 then round(avg(e.portion_score), 1) end
    from requested m left join eligible e on e.menu_id = m.id left join counts c on c.menu_id = m.id
    group by m.id, c.total;
$$;

create function public.hanip_menu_reviews(p_menu_id bigint, p_limit integer, p_offset integer, p_mine boolean default false)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid;
    total bigint;
    items jsonb;
begin
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    if p_mine then
        caller := auth.uid();
        if caller is null then raise sqlstate 'PT401' using message = 'AUTH_REQUIRED'; end if;
    elsif not exists (select 1 from public.menus where id = p_menu_id and active) then
        raise sqlstate 'PT404' using message = 'NOT_FOUND';
    end if;

    with visible as (
        select r.* from private.hanip_reviews r
        where (p_mine and r.author_id = caller and r.content_purged_at is null) or
              (not p_mine and r.menu_id = p_menu_id and r.deleted_at is null)
    )
    select (select count(*) from visible),
           coalesce((select jsonb_agg(private.hanip_review_json(r) order by r.created_at desc, r.id desc)
                     from (select * from visible order by created_at desc, id desc limit p_limit offset p_offset) r), '[]'::jsonb)
    into total, items;
    return jsonb_build_object('items', items, 'total', total);
end;
$$;

create function public.hanip_my_review(p_review_id bigint)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    r private.hanip_reviews;
begin
    if auth.uid() is null then raise sqlstate 'PT401' using message = 'AUTH_REQUIRED'; end if;
    select * into r from private.hanip_reviews where id = p_review_id and author_id = auth.uid() and content_purged_at is null;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    return private.hanip_review_json(r);
end;
$$;

create function public.hanip_save_review(
    p_menu_id bigint, p_review_id bigint, p_expected_updated_at timestamptz,
    p_overall_score numeric, p_taste_score numeric, p_value_score numeric,
    p_portion_score numeric, p_comment text, p_sponsored boolean
)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(true);
    r private.hanip_reviews;
    saved_price integer;
begin
    if p_overall_score is null or p_sponsored is null then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    if p_review_id is not null then
        select * into r from private.hanip_reviews where id = p_review_id and author_id = caller for update;
        if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
        if r.deleted_at is not null or r.updated_at is distinct from p_expected_updated_at then
            raise sqlstate 'PT409' using message = 'STALE_WRITE';
        end if;
        p_menu_id := r.menu_id;
    end if;
    select price_krw into saved_price from public.menus where id = p_menu_id and active for share;
    if not found then raise sqlstate 'PT409' using message = 'TARGET_NOT_REVIEWABLE'; end if;

    if p_review_id is null then
        insert into private.hanip_reviews (author_id, menu_id, overall_score, taste_score, value_score, portion_score,
                                            comment, sponsored, price_at_write)
        values (caller, p_menu_id, p_overall_score, p_taste_score, p_value_score, p_portion_score,
                nullif(trim(p_comment), ''), p_sponsored, saved_price)
        returning * into r;
    else
        if row(r.overall_score, r.taste_score, r.value_score, r.portion_score, r.comment, r.sponsored)
            is not distinct from row(p_overall_score, p_taste_score, p_value_score, p_portion_score, nullif(trim(p_comment), ''), p_sponsored) then
            return private.hanip_review_json(r);
        end if;
        insert into private.hanip_review_revisions (review_id, revision_no, snapshot)
        select r.id, coalesce(max(revision_no), 0) + 1,
            jsonb_build_object('overall_score', r.overall_score, 'taste_score', r.taste_score,
                'value_score', r.value_score, 'portion_score', r.portion_score,
                'comment', r.comment, 'sponsored', r.sponsored, 'updated_at', r.updated_at)
        from private.hanip_review_revisions where review_id = r.id;
        update private.hanip_reviews set overall_score = p_overall_score, taste_score = p_taste_score,
            value_score = p_value_score, portion_score = p_portion_score, comment = nullif(trim(p_comment), ''),
            sponsored = p_sponsored, is_edited = true, updated_at = clock_timestamp()
        where id = r.id returning * into r;
    end if;
    return private.hanip_review_json(r);
end;
$$;

create function public.hanip_set_review_deleted(p_review_id bigint, p_deleted boolean)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    r private.hanip_reviews;
    changed_at timestamptz := clock_timestamp();
begin
    if p_deleted is null then raise sqlstate 'PT422' using message = 'INVALID_INPUT'; end if;
    select * into r from private.hanip_reviews where id = p_review_id and author_id = caller for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    if not p_deleted and (r.content_purged_at is not null or changed_at >= r.deleted_at + interval '14 days') then
        raise sqlstate 'PT409' using message = 'RESTORE_EXPIRED';
    end if;
    if p_deleted = (r.deleted_at is not null) then return private.hanip_review_json(r); end if;
    update private.hanip_reviews set deleted_at = case when p_deleted then changed_at end, updated_at = changed_at
    where id = p_review_id returning * into r;
    return private.hanip_review_json(r);
end;
$$;

create function private.hanip_purge_review_content(p_limit integer default 500)
returns integer language plpgsql security invoker set search_path = pg_catalog as $$
declare
    purge_at timestamptz := clock_timestamp();
    purged integer;
begin
    if p_limit is null or p_limit not between 1 and 1000 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    with expired as (
        select id from private.hanip_reviews
        where deleted_at <= purge_at - interval '14 days' and content_purged_at is null
        order by deleted_at, id limit p_limit for update skip locked
    ), marked as (
        update private.hanip_reviews r set overall_score = null, taste_score = null, value_score = null,
            portion_score = null, comment = null, sponsored = false, content_purged_at = purge_at
        from expired where r.id = expired.id returning r.id
    ), removed_revisions as (
        delete from private.hanip_review_revisions r using marked where r.review_id = marked.id
    )
    select count(*) into purged from marked;
    return purged;
end;
$$;

revoke all on function private.hanip_purge_review_content(integer) from public, anon, authenticated, service_role;

revoke all on function public.hanip_me(), public.hanip_menu_ratings(bigint[]),
    public.hanip_menu_reviews(bigint, integer, integer, boolean), public.hanip_my_review(bigint),
    public.hanip_save_review(bigint, bigint, timestamptz, numeric, numeric, numeric, numeric, text, boolean),
    public.hanip_set_review_deleted(bigint, boolean) from public, anon, authenticated, service_role;

grant execute on function public.hanip_menu_ratings(bigint[]),
    public.hanip_menu_reviews(bigint, integer, integer, boolean) to anon, authenticated;
grant execute on function public.hanip_me(), public.hanip_my_review(bigint),
    public.hanip_save_review(bigint, bigint, timestamptz, numeric, numeric, numeric, numeric, text, boolean),
    public.hanip_set_review_deleted(bigint, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
