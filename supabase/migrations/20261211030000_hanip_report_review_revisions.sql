begin;

create function private.hanip_review_revision_page(p_review_id bigint,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable set search_path=pg_catalog as $$
declare result jsonb;
begin
    if p_limit is null or p_limit not between 1 and 100 or p_offset is null or p_offset<0 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    with available as (
        select h.* from private.hanip_review_revisions h join private.hanip_reviews r on r.id=h.review_id
        where h.review_id=p_review_id and r.content_purged_at is null
            and (r.deleted_at is null or r.deleted_at>statement_timestamp()-interval '14 days')
    ), page as (
        select h.revision_no,h.edited_at,jsonb_strip_nulls(jsonb_build_object(
            'overall_score',h.snapshot->'overall_score','taste_score',h.snapshot->'taste_score',
            'value_score',h.snapshot->'value_score','portion_score',h.snapshot->'portion_score',
            'restaurant_scores',h.snapshot->'restaurant_scores','comment',h.snapshot->'comment',
            'sponsored',h.snapshot->'sponsored','photo_ids',h.snapshot->'photo_ids',
            'updated_at',h.snapshot->'updated_at')) as snapshot
        from available h order by h.revision_no desc limit p_limit offset p_offset
    )
    select jsonb_build_object('items',coalesce((select jsonb_agg(to_jsonb(p) order by p.revision_no desc) from page p),'[]'::jsonb),
        'total',(select count(*) from available)) into result;
    return result;
end;
$$;
revoke all on function private.hanip_review_revision_page(bigint,integer,integer) from public,anon,authenticated,service_role;

create or replace function public.hanip_my_review_revisions(p_review_id bigint,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare caller uuid:=private.hanip_require_author(false);
begin
    if not exists(select 1 from private.hanip_reviews r where r.id=p_review_id and r.author_id=caller) then
        raise sqlstate 'PT404' using message='REVIEW_NOT_FOUND';
    end if;
    return private.hanip_review_revision_page(p_review_id,p_limit,p_offset);
end;
$$;

create function public.hanip_reported_review_revisions(p_review_id bigint,p_limit integer,p_offset integer)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
begin
    perform private.hanip_require_author(false);
    if not private.is_server_admin() then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if not exists(select 1 from private.hanip_review_reports where review_id=p_review_id)
        and not exists(select 1 from private.hanip_reply_reports where review_id=p_review_id) then
        raise sqlstate 'PT404' using message='NOT_FOUND';
    end if;
    return private.hanip_review_revision_page(p_review_id,p_limit,p_offset);
end;
$$;
revoke all on function public.hanip_reported_review_revisions(bigint,integer,integer) from public,anon,authenticated,service_role;
grant execute on function public.hanip_reported_review_revisions(bigint,integer,integer) to authenticated;
notify pgrst, 'reload schema';
commit;
