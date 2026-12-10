begin;

create function public.hanip_change_nickname(p_nickname text)
returns jsonb language plpgsql security definer set search_path=pg_catalog as $$
declare
    caller uuid:=private.hanip_require_author(false);
    nickname text:=trim(p_nickname);
begin
    if private.hanip_is_suspended(caller) then raise sqlstate 'PT403' using message='ACCOUNT_SUSPENDED'; end if;
    if nickname is null or char_length(nickname) not between 1 and 40 then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    insert into public.profiles(user_id,display_name) values(caller,nickname)
    on conflict(user_id) do update set display_name=excluded.display_name
    where profiles.display_name is distinct from excluded.display_name;
    return public.hanip_me();
end;
$$;

revoke all on function public.hanip_change_nickname(text) from public,anon,authenticated,service_role;
grant execute on function public.hanip_change_nickname(text) to authenticated;
notify pgrst, 'reload schema';
commit;
