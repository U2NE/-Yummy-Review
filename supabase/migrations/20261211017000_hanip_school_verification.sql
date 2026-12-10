begin;

create table private.hanip_member_details (
    user_id uuid primary key references auth.users(id) on delete cascade,
    school_email text not null unique check (school_email=lower(trim(school_email)) and char_length(school_email)<=320),
    verified_at timestamptz not null,
    verification_type text not null check(verification_type in ('login','school_code')),
    real_name text not null check (char_length(trim(real_name)) between 1 and 80),
    student_no text not null check (char_length(trim(student_no)) between 1 and 30),
    department text not null check (char_length(trim(department)) between 1 and 80),
    contact text not null check (char_length(trim(contact)) between 1 and 40)
);
create table private.hanip_school_challenges (
    id uuid primary key,
    user_id uuid not null references auth.users(id) on delete cascade,
    school_email text not null,
    digest text not null check (digest ~ '^[a-f0-9]{64}$'),
    attempts smallint not null default 0 check(attempts between 0 and 5),
    created_at timestamptz not null default clock_timestamp(),
    expires_at timestamptz not null default (clock_timestamp()+interval '10 minutes'),
    finished_at timestamptz
);
create index hanip_school_challenges_user on private.hanip_school_challenges(user_id,created_at desc);
create index hanip_school_challenges_address on private.hanip_school_challenges(school_email,created_at desc);
create index hanip_school_challenges_time on private.hanip_school_challenges(created_at);
alter table private.hanip_member_details enable row level security;
alter table private.hanip_school_challenges enable row level security;
revoke all on private.hanip_member_details,private.hanip_school_challenges from public,anon,authenticated,service_role;

create function private.hanip_confirmed_login_school_email(p_user_id uuid)
returns table (email text, verified_at timestamptz)
language sql stable security definer set search_path=pg_catalog as $$
    select lower(u.email),u.email_confirmed_at from auth.users u join private.hanip_school_domains d
        on d.domain=split_part(lower(u.email),'@',2)
    where u.id=p_user_id and u.email_confirmed_at is not null and not exists (
        select 1 from private.hanip_member_details m where m.school_email=lower(u.email) and m.user_id<>p_user_id
    );
$$;
revoke all on function private.hanip_confirmed_login_school_email(uuid) from public,anon,authenticated,service_role;

create or replace function private.hanip_school_verified()
returns boolean language sql stable security definer set search_path=pg_catalog as $$
    select exists(select 1 from private.hanip_member_details m where m.user_id=auth.uid())
        or exists(select 1 from private.hanip_confirmed_login_school_email(auth.uid()));
$$;

create function public.hanip_private_profile()
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare
    caller uuid:=private.hanip_require_author(false);
    result jsonb;
begin
    select to_jsonb(m)-'user_id' into result from private.hanip_member_details m where m.user_id=caller;
    return coalesce(result,(
        select jsonb_build_object('school_email',v.email,'verified_at',v.verified_at,'verification_type','login')
        from private.hanip_confirmed_login_school_email(caller) v
    ),'{}'::jsonb);
end;
$$;

create function public.hanip_change_private_profile(p_data jsonb)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid:=private.hanip_require_author(false);
    previous private.hanip_member_details;
    next_values private.hanip_member_details;
    mail text;
    confirmed_at timestamptz;
begin
    if private.hanip_is_suspended(caller) then raise sqlstate 'PT403' using message='ACCOUNT_SUSPENDED'; end if;
    if not private.hanip_school_verified() then raise sqlstate 'PT403' using message='SCHOOL_VERIFICATION_REQUIRED'; end if;
    if jsonb_typeof(p_data) is distinct from 'object' or exists(select 1 from jsonb_object_keys(p_data) name
        where name not in ('real_name','student_no','department','contact')) then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(caller::text,64199));
    select * into previous from private.hanip_member_details where user_id=caller for update;
    if found then
        mail:=previous.school_email; confirmed_at:=previous.verified_at;
    else
        select v.email,v.verified_at into mail,confirmed_at from private.hanip_confirmed_login_school_email(caller) v;
    end if;
    select * into next_values from jsonb_populate_record(previous,p_data);
    if exists(select 1 from (values (next_values.real_name,80),(next_values.student_no,30),
        (next_values.department,80),(next_values.contact,40)) v(value,max_length)
        where v.value is null or char_length(trim(v.value)) not between 1 and v.max_length) then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    insert into private.hanip_member_details(user_id,school_email,verified_at,verification_type,real_name,student_no,department,contact)
    values(caller,mail,confirmed_at,coalesce(previous.verification_type,'login'),
        trim(next_values.real_name),trim(next_values.student_no),trim(next_values.department),trim(next_values.contact))
    on conflict(user_id) do update set real_name=excluded.real_name,student_no=excluded.student_no,
        department=excluded.department,contact=excluded.contact
    returning * into next_values;
    return to_jsonb(next_values)-'user_id';
end;
$$;

create function public.hanip_issue_school_code(p_user_id uuid,p_email text,p_id uuid,p_digest text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
    mail text:=lower(trim(p_email));
    saved private.hanip_school_challenges;
begin
    if p_user_id is null or not exists(select 1 from auth.users where id=p_user_id) then
        raise sqlstate 'PT401' using message='AUTH_REQUIRED';
    end if;
    if private.hanip_is_suspended(p_user_id) then raise sqlstate 'PT403' using message='ACCOUNT_SUSPENDED'; end if;
    if p_id is null or p_digest is null or p_digest !~ '^[a-f0-9]{64}$' or mail is null or char_length(mail)>320
       or mail !~ '^[a-z0-9._%+-]+@[a-z0-9.-]+$'
       or not exists(select 1 from private.hanip_school_domains d where d.domain=split_part(mail,'@',2)) then
        raise sqlstate 'PT422' using message='SCHOOL_DOMAIN_NOT_ALLOWED';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,64199));
    perform pg_advisory_xact_lock(hashtextextended(mail,64201));
    delete from private.hanip_school_challenges where id in (
        select c.id from private.hanip_school_challenges c
        where c.created_at<clock_timestamp()-interval '24 hours' order by c.created_at limit 50 for update skip locked
    );
    if exists (select 1 from private.hanip_school_challenges c where (c.user_id=p_user_id or c.school_email=mail)
        and c.created_at>clock_timestamp()-interval '1 minute')
       or (select count(*) from private.hanip_school_challenges c where c.user_id=p_user_id
        and c.created_at>clock_timestamp()-interval '1 hour')>=5
       or (select count(*) from private.hanip_school_challenges c where c.school_email=mail
        and c.created_at>clock_timestamp()-interval '1 hour')>=5 then
        raise sqlstate 'PT429' using message='SCHOOL_CODE_RATE_LIMIT';
    end if;
    update private.hanip_school_challenges set finished_at=clock_timestamp() where user_id=p_user_id and finished_at is null;
    insert into private.hanip_school_challenges(id,user_id,school_email,digest)
    values(p_id,p_user_id,mail,p_digest) returning * into saved;
    return jsonb_build_object('challenge_id',saved.id,'expires_at',saved.expires_at,'retry_after_seconds',60);
end;
$$;

create function public.hanip_cancel_school_code(p_user_id uuid,p_id uuid)
returns void language sql security definer set search_path=pg_catalog as $$
    update private.hanip_school_challenges set finished_at=clock_timestamp()
    where user_id=p_user_id and id=p_id and finished_at is null;
$$;

create function public.hanip_confirm_school_code(p_user_id uuid,p_id uuid,p_digest text,p_details jsonb)
returns text language plpgsql security definer set search_path=pg_catalog as $$
declare
    target private.hanip_school_challenges;
    details private.hanip_member_details;
begin
    if private.hanip_is_suspended(p_user_id) then raise sqlstate 'PT403' using message='ACCOUNT_SUSPENDED'; end if;
    if jsonb_typeof(p_details) is distinct from 'object' then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text,64199));
    select * into target from private.hanip_school_challenges c where c.id=p_id and c.user_id=p_user_id for update;
    if not found or target.finished_at is not null or target.expires_at<=clock_timestamp() or target.attempts>=5 then return 'invalid'; end if;
    if target.digest is distinct from p_digest then
        update private.hanip_school_challenges set attempts=attempts+1 where id=p_id;
        return 'invalid';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(target.school_email,64201));
    if exists(select 1 from auth.users u where lower(u.email)=target.school_email and u.email_confirmed_at is not null and u.id<>p_user_id)
        or exists(select 1 from private.hanip_member_details m where m.school_email=target.school_email and m.user_id<>p_user_id) then
        update private.hanip_school_challenges set finished_at=clock_timestamp() where id=p_id;
        return 'used';
    end if;
    select * into details from jsonb_populate_record(null::private.hanip_member_details,p_details);
    insert into private.hanip_member_details(user_id,school_email,verified_at,verification_type,real_name,student_no,department,contact)
    values(p_user_id,target.school_email,clock_timestamp(),'school_code',
        trim(details.real_name),trim(details.student_no),trim(details.department),trim(details.contact))
    on conflict(user_id) do update set school_email=excluded.school_email,verified_at=excluded.verified_at,
        verification_type='school_code',real_name=excluded.real_name,student_no=excluded.student_no,
        department=excluded.department,contact=excluded.contact;
    update private.hanip_school_challenges set finished_at=clock_timestamp() where id=p_id;
    return 'verified';
exception when unique_violation then return 'used';
end;
$$;

revoke all on function public.hanip_private_profile(),public.hanip_change_private_profile(jsonb),
    public.hanip_issue_school_code(uuid,text,uuid,text),public.hanip_cancel_school_code(uuid,uuid),
    public.hanip_confirm_school_code(uuid,uuid,text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.hanip_private_profile(),public.hanip_change_private_profile(jsonb) to authenticated;
grant execute on function public.hanip_issue_school_code(uuid,text,uuid,text),public.hanip_cancel_school_code(uuid,uuid),
    public.hanip_confirm_school_code(uuid,uuid,text,jsonb) to service_role;

notify pgrst, 'reload schema';
commit;
