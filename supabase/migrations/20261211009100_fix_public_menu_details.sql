begin;

-- Keep public visibility in the view without requiring callers to execute a private helper.
create or replace view public.hanip_menu_details with (security_barrier = true) as
    select d.menu_id,d.spiciness,d.saltiness,d.oiliness,d.solo_order,d.small_portion,d.components,d.season_start,d.season_end
    from private.hanip_menu_details d join public.menus m on m.id=d.menu_id
    where m.active or exists (
        select 1 from private.hanip_menu_operations o where o.menu_id=m.id and o.sale_status='discontinued'
    );

notify pgrst, 'reload schema';
commit;
