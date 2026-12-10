begin;

create table private.hanip_review_drafts (
    id bigint generated always as identity primary key,
    author_id uuid not null references auth.users(id) on delete cascade,
    menu_id bigint not null references public.menus(id) on delete cascade,
    overall_score numeric check (overall_score between 1 and 5 and mod(overall_score * 2, 1) = 0),
    taste_score numeric check (taste_score between 1 and 5 and mod(taste_score * 2, 1) = 0),
    value_score numeric check (value_score between 1 and 5 and mod(value_score * 2, 1) = 0),
    portion_score numeric check (portion_score between 1 and 5 and mod(portion_score * 2, 1) = 0),
    comment text check (char_length(comment) <= 1000),
    sponsored boolean not null default false,
    updated_at timestamptz not null default clock_timestamp(),
    unique (author_id, menu_id)
);

create index hanip_review_drafts_recent on private.hanip_review_drafts (author_id, updated_at desc, id desc);
alter table private.hanip_review_drafts enable row level security;
revoke all on private.hanip_review_drafts from public, anon, authenticated;

create function private.hanip_draft_json(d private.hanip_review_drafts)
returns jsonb language sql stable set search_path = pg_catalog as $$
    select jsonb_build_object(
        'id', d.id::text, 'review_type', 'menu', 'menu_id', d.menu_id::text, 'menu_name', m.name,
        'restaurant_name', r.name, 'updated_at', d.updated_at,
        'payload', jsonb_build_object('overall_score', d.overall_score, 'taste_score', d.taste_score,
            'value_score', d.value_score, 'portion_score', d.portion_score, 'comment', d.comment, 'sponsored', d.sponsored))
    from public.menus m join public.restaurants r on r.id = m.restaurant_id where m.id = d.menu_id;
$$;
revoke all on function private.hanip_draft_json(private.hanip_review_drafts) from public, anon, authenticated;

create function public.hanip_list_drafts(p_menu_id bigint, p_limit integer, p_offset integer)
returns jsonb language plpgsql stable security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
begin
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset < 0 then
        raise sqlstate 'PT422' using message = 'INVALID_INPUT';
    end if;
    return jsonb_build_object('total',
        (select count(*) from private.hanip_review_drafts d where d.author_id = caller and (p_menu_id is null or d.menu_id = p_menu_id)),
        'items', (select coalesce(jsonb_agg(private.hanip_draft_json(d) order by d.updated_at desc, d.id desc), '[]')
            from (select * from private.hanip_review_drafts
                where author_id = caller and (p_menu_id is null or menu_id = p_menu_id)
                order by updated_at desc, id desc limit p_limit offset p_offset) d));
end;
$$;

create function public.hanip_save_draft(
    p_draft_id bigint, p_menu_id bigint, p_expected_updated_at timestamptz,
    p_overall_score numeric, p_taste_score numeric, p_value_score numeric, p_portion_score numeric,
    p_comment text, p_sponsored boolean
)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    draft private.hanip_review_drafts;
begin
    if p_draft_id is null then
        if not exists (select 1 from public.menus where id = p_menu_id and active) then
            raise sqlstate 'PT409' using message = 'TARGET_NOT_REVIEWABLE';
        end if;
        insert into private.hanip_review_drafts (author_id, menu_id, overall_score, taste_score, value_score, portion_score, comment, sponsored)
        values (caller, p_menu_id, p_overall_score, p_taste_score, p_value_score, p_portion_score, p_comment, p_sponsored)
        returning * into draft;
    else
        select * into draft from private.hanip_review_drafts where id = p_draft_id and author_id = caller for update;
        if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
        if draft.updated_at is distinct from p_expected_updated_at then raise sqlstate 'PT409' using message = 'STALE_WRITE'; end if;
        update private.hanip_review_drafts set overall_score = p_overall_score, taste_score = p_taste_score,
            value_score = p_value_score, portion_score = p_portion_score, comment = p_comment,
            sponsored = p_sponsored, updated_at = clock_timestamp() where id = draft.id returning * into draft;
    end if;
    return private.hanip_draft_json(draft);
exception when unique_violation then raise sqlstate 'PT409' using message = 'DRAFT_EXISTS';
end;
$$;

create function public.hanip_delete_draft(p_draft_id bigint)
returns void language plpgsql security definer set search_path = pg_catalog as $$
declare caller uuid := private.hanip_require_author(false);
begin
    delete from private.hanip_review_drafts where id = p_draft_id and author_id = caller;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
end;
$$;

create function public.hanip_post_draft(
    p_draft_id bigint, p_menu_id bigint, p_expected_draft_updated_at timestamptz,
    p_overall_score numeric, p_taste_score numeric, p_value_score numeric, p_portion_score numeric,
    p_comment text, p_sponsored boolean
)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(true);
    draft private.hanip_review_drafts;
    posted jsonb;
begin
    select * into draft from private.hanip_review_drafts where id = p_draft_id and author_id = caller for update;
    if not found then raise sqlstate 'PT404' using message = 'NOT_FOUND'; end if;
    if draft.menu_id is distinct from p_menu_id or draft.updated_at is distinct from p_expected_draft_updated_at then
        raise sqlstate 'PT409' using message = 'STALE_WRITE';
    end if;
    posted := public.hanip_save_review(p_menu_id, null, null,
        p_overall_score, p_taste_score, p_value_score, p_portion_score, p_comment, p_sponsored);
    delete from private.hanip_review_drafts where id = draft.id;
    return posted;
end;
$$;

revoke all on function public.hanip_list_drafts(bigint,integer,integer), public.hanip_delete_draft(bigint),
    public.hanip_save_draft(bigint,bigint,timestamptz,numeric,numeric,numeric,numeric,text,boolean),
    public.hanip_post_draft(bigint,bigint,timestamptz,numeric,numeric,numeric,numeric,text,boolean) from public, anon, authenticated;
grant execute on function public.hanip_list_drafts(bigint,integer,integer), public.hanip_delete_draft(bigint),
    public.hanip_save_draft(bigint,bigint,timestamptz,numeric,numeric,numeric,numeric,text,boolean),
    public.hanip_post_draft(bigint,bigint,timestamptz,numeric,numeric,numeric,numeric,text,boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
