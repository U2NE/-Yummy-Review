-- Public photo posts displayed through Instagram's own embed.
-- See lists/dankook-jukjeon-food-catalog.md for each source.
begin;

update public.restaurants
set address = '경기도 용인시 수지구 죽전로168번길 20 단대성지프라자 5층 502호'
where name = '감탄샌드위치' and address = '경기도 용인시 수지구 죽전로 150';

update public.restaurants as restaurant
set hanip_instagram_post_code = catalog.post_code
from (values
    ('베이크슈', 'Dd3VZMCCQ-T'),
    ('포후에', 'DC3iBmeTRMX'),
    ('옹고집 단대점', 'ClQGjYmSm1-'),
    ('내가찜한닭 단국대점', 'Dc2wdrAIAUT'),
    ('짬뽕관 용인죽전점', 'DXL3iYAicjV'),
    ('피펜', 'DL9a1bMhWqD'),
    ('더진국 단국대점', 'BS3j4zslnPy'),
    ('고수찜닭', 'Cg8pNwDv9-F'),
    ('브런치하우스', 'C0Jo98crC4R'),
    ('매취랑 단국대점', 'DDWwfwXvhlI'),
    ('빨강파이프', 'Cy2zz3pRzRe'),
    ('태국식당 팟퐁', 'B8BbEcbFPy3'),
    ('백소정 죽전단국대점', 'CzbMZGgynHI'),
    ('다린', 'C55a81KPyRS'),
    ('감탄샌드위치', 'DY0w_mlkpwP'),
    ('박가네명가순두부 죽전단국대점', 'CySczR3rwwQ'),
    ('타코하라', 'CxPzqajOu_v'),
    ('단대골목', 'CwUvTf1yvOI'),
    ('동아리2029', 'DdTyL8sSCq3'),
    ('호식당 단국대점', 'Dd0F1CGE4LC'),
    ('구들장흑도야지', 'Dgq7SiXSFEP')
) as catalog (restaurant_name, post_code)
where restaurant.name = catalog.restaurant_name
  and restaurant.hanip_photo_url is null
  and restaurant.hanip_instagram_post_code is null;

update public.menus as menu
set hanip_instagram_post_code = catalog.post_code
from (values
    ('베이크슈', '휘낭시에', 'DMHHnsZv3JG'),
    ('베이크슈', '후르츠 산도(계절과일 변동)', 'DgEU8adgFuK'),
    ('베이크슈', '일본식 우유 푸딩(계절과일변동)', 'DgEU8adgFuK'),
    ('베이크슈', '카야버터 소금빵', 'DaMT6i3kmcW'),
    ('베이크슈', '쿠키', 'DawXBzgkrIX'),
    ('포후에', '퍼보(소고기쌀국수)', 'DC3iBmeTRMX'),
    ('옹고집 단대점', '두루치기 백반', 'ClQGjYmSm1-'),
    ('내가찜한닭 단국대점', '순살 안동찜닭(소)', 'Dc2wdrAIAUT'),
    ('피펜', '시저피자', 'C00KYfCywb6'),
    ('더진국 단국대점', '수육국밥', 'BS3j4zslnPy'),
    ('브런치하우스', '[10인치] 페퍼로니 피자(10인치)', 'C0Jo98crC4R'),
    ('브런치하우스', '볼로네제파스타(하우스st)', 'C0Jo98crC4R'),
    ('빨강파이프', '즉석떡볶이', 'Cy2zz3pRzRe'),
    ('백소정 죽전단국대점', '마제소바+돈카츠', 'CzbMZGgynHI'),
    ('다린', '고르곤졸라 피자', 'DGux3OihBNK'),
    ('감탄샌드위치', '불고기 치아바타 샌드위치', 'DfCEI5rEd0j'),
    ('타코하라', '정통 왕 타코야끼', 'CxPzqajOu_v'),
    ('타코하라', '청양고추먹은 불닭 왕 타코야끼', 'CxPzqajOu_v'),
    ('단대골목', '국내산 육회', 'CwUvTf1yvOI'),
    ('호식당 단국대점', '등심돈까스정식(2장)', 'Dd0F1CGE4LC'),
    ('호식당 단국대점', '한우대창덮밥스페셜', 'Dd0F1CGE4LC'),
    ('호식당 단국대점', '반반덮밥(연어/새우)', 'C5rvJIUSdyg'),
    ('호식당 단국대점', '로제베이컨새우우동', 'C5rvJIUSdyg')
) as catalog (restaurant_name, menu_name, post_code)
join public.restaurants as restaurant on restaurant.name = catalog.restaurant_name
where menu.restaurant_id = restaurant.id
  and menu.name = catalog.menu_name
  and menu.active
  and menu.photo_media_id is null
  and menu.hanip_instagram_post_code is null;

commit;
