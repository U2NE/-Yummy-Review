begin;

create function private.hanip_limit_report_rate()
returns trigger language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid:=new.reporter_id;
    window_start timestamptz;
begin
    if caller is null then return new; end if;
    perform pg_advisory_xact_lock(hashtextextended(caller::text,45817));
    window_start:=clock_timestamp()-interval '1 hour';
    if (select count(*) from private.hanip_review_reports where reporter_id=caller and created_at>=window_start)
        +(select count(*) from private.hanip_reply_reports where reporter_id=caller and created_at>=window_start)>=10 then
        raise sqlstate 'PT429' using message='REPORT_RATE_LIMIT';
    end if;
    return new;
end;
$$;
revoke all on function private.hanip_limit_report_rate() from public,anon,authenticated,service_role;
create trigger hanip_review_report_rate before insert on private.hanip_review_reports
for each row execute function private.hanip_limit_report_rate();
create trigger hanip_reply_report_rate before insert on private.hanip_reply_reports
for each row execute function private.hanip_limit_report_rate();
notify pgrst, 'reload schema';
commit;
