begin;

-- Straight-line meters from the gate bus stop. The first three use adjacent
-- street addresses as a proxy where the original records have no coordinates.
alter table public.restaurants add column hanip_walk_estimate_minutes integer
    check (hanip_walk_estimate_minutes > 0);
grant select (hanip_walk_estimate_minutes) on public.restaurants to anon, authenticated;

with estimates (name, distance_m) as (
    values
        ('곰포차 죽전점', 100),
        ('크리에이티브커피 단국대점', 90),
        ('볶신단국대점', 90),
        ('병천순대국', 79),
        ('일삼일구', 83),
        ('베이크슈', 94),
        ('보통카페', 94),
        ('포후에', 95),
        ('밥과함께라면 단국대점', 98),
        ('옹고집 단대점', 101),
        ('니하오마라탕 죽전단국대점', 103),
        ('쥬씨 죽전단국대점', 103),
        ('내가찜한닭 단국대점', 108),
        ('신쭈꾸미', 109),
        ('짬뽕관 용인죽전점', 109),
        ('해피팬', 112),
        ('동북숯불양꼬치', 116),
        ('미슐랭겹', 116),
        ('컴포즈커피 단대죽전점', 116),
        ('텐퍼센트커피 죽전단대점', 116),
        ('피펜', 116),
        ('김기룽쟝족발덮밥 단국대점', 121),
        ('고래심줄', 122),
        ('더진국 단국대점', 126),
        ('현지한식뷔페', 126),
        ('카페168', 127),
        ('고수찜닭', 133),
        ('브런치하우스', 147),
        ('매취랑 단국대점', 151),
        ('빨강파이프', 151),
        ('역전우동0410 죽전단대점', 151),
        ('이디야 단대죽전점', 151),
        ('태국식당 팟퐁', 151),
        ('홍콩반점0410 죽전단대점', 151),
        ('백소정 죽전단국대점', 154),
        ('이삭토스트 단대점', 154),
        ('다린', 160),
        ('감탄샌드위치', 126),
        ('박가네명가순두부 죽전단국대점', 170),
        ('타코하라', 182),
        ('고씨네카레 죽전단국대점', 186),
        ('부리또 정거장 단국대점', 188),
        ('퍼스트네팔', 190),
        ('단대골목', 204),
        ('동아리2029', 210),
        ('맛의전쟁', 213),
        ('손가네칼국수', 233),
        ('호식당 단국대점', 256),
        ('구들장흑도야지', 333),
        ('1847 마이샐러드 단국대죽전캠퍼스점', 638),
        ('1947 Commons 학생식당', 638),
        ('르호봇 커피점', 638),
        ('아름다운커피 단국대점', 638)
)
update public.restaurants r
set hanip_walk_estimate_minutes = ceil(e.distance_m / 60.0)::integer
from estimates e
where r.name = e.name and r.hanip_closed_at is null
    and r.hanip_walk_minutes is null and r.hanip_walk_estimate_minutes is null;

update public.restaurants
set address = '경기도 용인시 수지구 죽전로144번길 10 1층'
where name = '곰포차 죽전점' and address is null;

commit;
