begin;

alter table public.restaurants
    add column hanip_catalog_source_url text check (hanip_catalog_source_url like 'https://%'),
    add column hanip_cuisine_category text check (hanip_cuisine_category in
        ('KOREAN', 'WESTERN', 'CHINESE', 'JAPANESE', 'SNACK', 'PUB', 'CAFE', 'OTHER')),
    add column hanip_photo_url text check (hanip_photo_url like 'https://%'),
    add column hanip_photo_source_url text check (hanip_photo_source_url like 'https://%'),
    add column hanip_photo_caption text,
    add constraint hanip_restaurant_photo_attribution check (
        hanip_photo_url is null or (hanip_photo_source_url is not null and nullif(trim(hanip_photo_caption), '') is not null)
    );

grant select (hanip_catalog_source_url, hanip_cuisine_category, hanip_photo_url, hanip_photo_source_url, hanip_photo_caption)
    on public.restaurants to anon, authenticated;

notify pgrst, 'reload schema';
commit;
