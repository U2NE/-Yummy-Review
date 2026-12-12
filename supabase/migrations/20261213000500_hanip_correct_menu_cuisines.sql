begin;

-- These menu records were imported with their pub's cuisine code.
with corrections(restaurant_name, menu_name, cuisine) as (
    values
        ('곰포차 죽전점', '간장계란밥', 'KOREAN'),
        ('곰포차 죽전점', '돼지고기김치구이', 'KOREAN'),
        ('곰포차 죽전점', '모짜렐라김치볶음밥', 'KOREAN'),
        ('곰포차 죽전점', '미나리쌈장항정제육', 'KOREAN'),
        ('곰포차 죽전점', '봄동비빔밥', 'KOREAN'),
        ('곰포차 죽전점', '삼합두부김치', 'KOREAN'),
        ('곰포차 죽전점', '옛날부대찌개', 'KOREAN'),
        ('곰포차 죽전점', '우삼겹김치찌개', 'KOREAN'),
        ('볶신단국대점', '[밥도둑] 명란알곤이찜', 'KOREAN'),
        ('볶신단국대점', '[밥도둑] 돼지찌개', 'KOREAN'),
        ('볶신단국대점', '[밥도둑] 콩나물불고기', 'KOREAN'),
        ('볶신단국대점', '[작은국물요리] 김치냉국수', 'KOREAN'),
        ('볶신단국대점', '[튀김요리] 안심탕수육(소)', 'CHINESE'),
        ('볶신단국대점', '[튀김요리] 안심탕수육(중)', 'CHINESE'),
        ('볶신단국대점', '[튀김요리] 인절미탕수육(소)', 'CHINESE'),
        ('볶신단국대점', '[튀김요리] 인절미탕수육(중)', 'CHINESE'),
        ('볶신단국대점', '[볶음요리] 마라샹궈(소)', 'CHINESE'),
        ('볶신단국대점', '[볶음요리] 마라샹궈(중)', 'CHINESE'),
        ('볶신단국대점', '[식사] 짬뽕볶음밥', 'CHINESE'),
        ('단대골목', '국내산 육회', 'KOREAN'),
        ('동아리2029', '국내산육회', 'KOREAN'),
        ('동아리2029', '육회물회', 'KOREAN'),
        ('동아리2029', '새우듬뿍깐풍기', 'CHINESE'),
        ('동아리2029', '치즈김치볶음밥', 'KOREAN'),
        ('동아리2029', '소불고기육전', 'KOREAN'),
        ('동아리2029', '새우크림파스타', 'WESTERN'),
        ('동아리2029', '로제순살치킨파스타', 'WESTERN'),
        ('동아리2029', '소불고기전골', 'KOREAN'),
        ('동아리2029', '간장계란밥', 'KOREAN'),
        ('동아리2029', '우삼겹짬뽕탕', 'CHINESE'),
        ('동아리2029', '우삼겹된장술밥', 'KOREAN'),
        ('동아리2029', '김치수제비뚝배기', 'KOREAN')
)
update public.menus as menu
set cuisine_category = corrections.cuisine
from corrections
join public.restaurants as restaurant on restaurant.name = corrections.restaurant_name
where menu.restaurant_id = restaurant.id
  and menu.name = corrections.menu_name
  and menu.cuisine_category = 'PUB'
  and menu.active;

commit;
