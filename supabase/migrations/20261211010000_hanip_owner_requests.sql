begin;

create table private.hanip_owner_requests (
    id bigint generated always as identity primary key,
    author_id uuid references auth.users(id) on delete set null,
    restaurant_id bigint not null references public.restaurants(id) on delete restrict,
    note text check (char_length(note) between 1 and 500),
    state text not null default 'pending' check (state in ('pending','approved','rejected')),
    created_at timestamptz not null default clock_timestamp(),
    decided_at timestamptz,
    decided_by uuid references auth.users(id) on delete set null,
    decision_reason text check (char_length(decision_reason) between 1 and 500),
    check ((state='pending') = (decided_at is null) and (decided_at is null) = (decision_reason is null))
);
create unique index hanip_pending_owner_request on private.hanip_owner_requests(restaurant_id,author_id) where state='pending';
create index hanip_owner_requests_by_author on private.hanip_owner_requests(author_id,created_at desc,id desc);
create index hanip_owner_requests_queue on private.hanip_owner_requests(created_at,id) where state='pending';
alter table private.hanip_owner_requests enable row level security;
revoke all on private.hanip_owner_requests from public,anon,authenticated,service_role;

create function private.hanip_owner_request_json(q private.hanip_owner_requests)
returns jsonb language sql stable set search_path = pg_catalog as $$
    select jsonb_build_object(
        'id',q.id::text,'restaurant_id',r.id::text,'restaurant_name',r.name,'restaurant_address',r.address,
        'restaurant_phone',r.hanip_phone,'note',q.note,'state',q.state,'created_at',q.created_at,
        'decided_at',q.decided_at,'decision_reason',q.decision_reason,'has_applicant',q.author_id is not null
    ) from public.restaurants r where r.id=q.restaurant_id;
$$;

create function public.hanip_submit_owner_request(p_restaurant_id bigint,p_note text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    saved private.hanip_owner_requests;
begin
    if char_length(trim(p_note)) > 500 then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
    perform 1 from public.restaurants where id=p_restaurant_id and hanip_closed_at is null for share;
    if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
    if private.owns_restaurant(p_restaurant_id) then raise sqlstate 'PT409' using message='ALREADY_RESTAURANT_OWNER'; end if;
    perform pg_advisory_xact_lock(hashtextextended(caller::text,27196));
    if (select count(*) from private.hanip_owner_requests q where q.author_id=caller
        and q.created_at > clock_timestamp()-interval '24 hours') >= 5 then
        raise sqlstate 'PT429' using message='OWNER_REQUEST_RATE_LIMIT';
    end if;
    insert into private.hanip_owner_requests(author_id,restaurant_id,note)
    values(caller,p_restaurant_id,nullif(trim(p_note),'')) returning * into saved;
    return private.hanip_owner_request_json(saved);
exception when unique_violation then raise sqlstate 'PT409' using message='OWNER_REQUEST_EXISTS';
end;
$$;

create function public.hanip_list_owner_requests(p_admin boolean,p_limit integer,p_offset integer)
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
        with matches as (
            select * from private.hanip_owner_requests q
            where (p_admin and q.state='pending') or (not p_admin and q.author_id=caller)
        )
        select jsonb_build_object('total',(select count(*) from matches),'items',(
            select coalesce(jsonb_agg(private.hanip_owner_request_json(m) order by m.created_at desc,m.id desc),'[]'::jsonb)
            from (select * from matches order by created_at desc,id desc limit p_limit offset p_offset) m
        ))
    );
end;
$$;

create function public.hanip_decide_owner_request(p_id bigint,p_approve boolean,p_phone_verified boolean,p_reason text)
returns jsonb language plpgsql security definer set search_path = pg_catalog as $$
declare
    caller uuid := private.hanip_require_author(false);
    target private.hanip_owner_requests;
begin
    if not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_approve is null or p_reason is null or char_length(trim(p_reason)) not between 1 and 500 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    select * into target from private.hanip_owner_requests where id=p_id for update;
    if not found then raise sqlstate 'PT404' using message='NOT_FOUND'; end if;
    if target.state<>'pending' then raise sqlstate 'PT409' using message='ALREADY_PROCESSED'; end if;
    if p_approve then
        if target.author_id is null then raise sqlstate 'PT404' using message='ACCOUNT_NOT_FOUND'; end if;
        perform 1 from public.restaurants where id=target.restaurant_id and hanip_closed_at is null for update;
        if not found then raise sqlstate 'PT409' using message='RESTAURANT_CLOSED'; end if;
        perform public.hanip_change_restaurant_manager(target.restaurant_id,target.author_id,'owner',true,p_phone_verified,p_reason);
    end if;
    update private.hanip_owner_requests set state=case when p_approve then 'approved' else 'rejected' end,
        decided_at=clock_timestamp(),decided_by=caller,decision_reason=trim(p_reason)
    where id=p_id returning * into target;
    return private.hanip_owner_request_json(target);
end;
$$;

revoke all on function private.hanip_owner_request_json(private.hanip_owner_requests),
    public.hanip_submit_owner_request(bigint,text),public.hanip_list_owner_requests(boolean,integer,integer),
    public.hanip_decide_owner_request(bigint,boolean,boolean,text) from public,anon,authenticated,service_role;
grant execute on function public.hanip_submit_owner_request(bigint,text),public.hanip_list_owner_requests(boolean,integer,integer),
    public.hanip_decide_owner_request(bigint,boolean,boolean,text) to authenticated;

notify pgrst, 'reload schema';
commit;
