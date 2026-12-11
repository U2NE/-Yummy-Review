begin;

create or replace function public.hanip_set_review_deleted(p_review_id bigint, p_deleted boolean)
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
    if not p_deleted and r.moderation_status = 'removed' then
        raise sqlstate 'PT409' using message = 'RESTORE_BLOCKED';
    end if;
    if p_deleted = (r.deleted_at is not null) then return private.hanip_review_json(r); end if;
    update private.hanip_reviews set deleted_at = case when p_deleted then changed_at end, updated_at = changed_at
    where id = p_review_id returning * into r;
    return private.hanip_review_json(r);
end;
$$;

commit;
