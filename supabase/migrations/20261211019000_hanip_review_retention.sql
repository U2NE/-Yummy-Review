begin;

create function public.hanip_cleanup_expired_reviews()
returns integer language sql security definer set search_path=pg_catalog as $$
    select private.hanip_purge_review_content(500);
$$;

revoke all on function public.hanip_cleanup_expired_reviews() from public,anon,authenticated,service_role;
grant execute on function public.hanip_cleanup_expired_reviews() to service_role;
notify pgrst, 'reload schema';
commit;
