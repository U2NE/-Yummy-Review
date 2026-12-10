begin;

alter table public.restaurants
    add column hanip_instagram_post_code text
    check (hanip_instagram_post_code ~ '^[A-Za-z0-9_-]{11}$');

alter table public.menus
    add column hanip_instagram_post_code text
    check (hanip_instagram_post_code ~ '^[A-Za-z0-9_-]{11}$');

grant select (hanip_instagram_post_code) on public.restaurants, public.menus to anon, authenticated;

notify pgrst, 'reload schema';
commit;
