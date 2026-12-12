begin;

-- Public schedules checked on December 12, 2026 (KST). Skip restaurants
-- with existing hours or date overrides, including owner-managed data.
with schedules (name, source_url, season, weekdays, intervals) as (
    values
        ('옹고집 단대점', 'https://www.diningcode.com/profile.php?rid=3Ra1LqkfvG7O', 'semester', array[0,1,2,3,4,5,6], '11:00-15:00,17:00-20:30'),
        ('옹고집 단대점', 'https://www.diningcode.com/profile.php?rid=3Ra1LqkfvG7O', 'vacation', array[0,1,2,3,4,5,6], '11:00-15:00,17:00-20:30'),
        ('브런치하우스', 'https://www.diningcode.com/profile.php?rid=4kXNPLFkpTpg', 'semester', array[1,2,3,4,5], '10:00-20:30'),
        ('브런치하우스', 'https://www.diningcode.com/profile.php?rid=4kXNPLFkpTpg', 'semester', array[0], '10:00-20:00'),
        ('브런치하우스', 'https://www.diningcode.com/profile.php?rid=4kXNPLFkpTpg', 'vacation', array[1,2,3,4,5], '10:00-20:30'),
        ('브런치하우스', 'https://www.diningcode.com/profile.php?rid=4kXNPLFkpTpg', 'vacation', array[0], '10:00-20:00'),
        ('부리또 정거장 단국대점', 'https://www.diningcode.com/profile.php?rid=6KElPcpLZLnl', 'semester', array[1,2,3,4,5], '11:00-21:00'),
        ('부리또 정거장 단국대점', 'https://www.diningcode.com/profile.php?rid=6KElPcpLZLnl', 'semester', array[6], '11:00-20:00'),
        ('부리또 정거장 단국대점', 'https://www.diningcode.com/profile.php?rid=6KElPcpLZLnl', 'vacation', array[1,2,3,4,5], '11:00-21:00'),
        ('부리또 정거장 단국대점', 'https://www.diningcode.com/profile.php?rid=6KElPcpLZLnl', 'vacation', array[6], '11:00-20:00'),
        ('고씨네카레 죽전단국대점', 'https://www.diningcode.com/profile.php?rid=DjNYVO6SvzUC', 'semester', array[0,1,2,3,4,5], '10:20-20:00'),
        ('고씨네카레 죽전단국대점', 'https://www.diningcode.com/profile.php?rid=DjNYVO6SvzUC', 'vacation', array[0,1,2,3,4,5], '10:20-20:00'),
        ('이디야 단대죽전점', 'https://www.diningcode.com/profile.php?rid=JgKPAl1TDDnU', 'semester', array[0,1,2,3,4,5,6], '08:00-23:00'),
        ('이디야 단대죽전점', 'https://www.diningcode.com/profile.php?rid=JgKPAl1TDDnU', 'vacation', array[0,1,2,3,4,5,6], '08:00-23:00'),
        ('동아리2029', 'https://www.diningcode.com/profile.php?rid=JUgeVzsASOVV', 'semester', array[0,1,2,3,4,5,6], '17:00-04:00'),
        ('동아리2029', 'https://www.diningcode.com/profile.php?rid=JUgeVzsASOVV', 'vacation', array[0,1,2,3,4,5,6], '17:00-04:00'),
        ('박가네명가순두부 죽전단국대점', 'https://www.diningcode.com/profile.php?rid=KZMQ3SbZQMPv', 'semester', array[1,2,3,4,5], '11:00-15:00,17:00-21:00'),
        ('박가네명가순두부 죽전단국대점', 'https://www.diningcode.com/profile.php?rid=KZMQ3SbZQMPv', 'semester', array[6], '11:00-15:00,17:00-20:30'),
        ('박가네명가순두부 죽전단국대점', 'https://www.diningcode.com/profile.php?rid=KZMQ3SbZQMPv', 'vacation', array[1,2,3,4,5], '11:00-15:00,17:00-21:00'),
        ('박가네명가순두부 죽전단국대점', 'https://www.diningcode.com/profile.php?rid=KZMQ3SbZQMPv', 'vacation', array[6], '11:00-15:00,17:00-20:30'),
        ('백소정 죽전단국대점', 'https://www.diningcode.com/profile.php?rid=m2HNObK9615Y', 'semester', array[1,2,3,4,5,6], '10:30-15:00,16:30-20:20'),
        ('백소정 죽전단국대점', 'https://www.diningcode.com/profile.php?rid=m2HNObK9615Y', 'vacation', array[1,2,3,4,5,6], '10:30-15:00,16:30-20:20'),
        ('포후에', 'https://www.diningcode.com/profile.php?rid=NyPwmcsAALxY', 'semester', array[0,1,2,3,4,6], '10:30-21:00'),
        ('포후에', 'https://www.diningcode.com/profile.php?rid=NyPwmcsAALxY', 'semester', array[5], '10:30-15:00'),
        ('포후에', 'https://www.diningcode.com/profile.php?rid=NyPwmcsAALxY', 'vacation', array[0,1,2,3,4,6], '10:30-21:00'),
        ('포후에', 'https://www.diningcode.com/profile.php?rid=NyPwmcsAALxY', 'vacation', array[5], '10:30-15:00'),
        ('감탄샌드위치', 'https://www.diningcode.com/profile.php?rid=qS0SYNfiiCXR', 'semester', array[1,2,3,4,5,6], '11:00-20:00'),
        ('감탄샌드위치', 'https://www.diningcode.com/profile.php?rid=qS0SYNfiiCXR', 'vacation', array[1,2,3,4,5,6], '11:00-20:00'),
        ('타코하라', 'https://www.diningcode.com/profile.php?rid=qZNaXiOK0aTa', 'semester', array[1,2,3,4,5,6], '13:00-23:30'),
        ('타코하라', 'https://www.diningcode.com/profile.php?rid=qZNaXiOK0aTa', 'vacation', array[1,2,3,4,5,6], '13:00-23:30'),
        ('보통카페', 'https://www.diningcode.com/profile.php?rid=SA7IwvChgHCJ', 'semester', array[1,2,3,4,5], '10:00-22:00'),
        ('보통카페', 'https://www.diningcode.com/profile.php?rid=SA7IwvChgHCJ', 'semester', array[0,6], '12:00-20:30'),
        ('이삭토스트 단대점', 'https://www.diningcode.com/profile.php?rid=SKrppfSwemQp', 'semester', array[1,2,3,4,5], '08:30-20:00'),
        ('이삭토스트 단대점', 'https://www.diningcode.com/profile.php?rid=SKrppfSwemQp', 'semester', array[6], '09:00-18:30'),
        ('이삭토스트 단대점', 'https://www.diningcode.com/profile.php?rid=SKrppfSwemQp', 'semester', array[0], '09:00-14:00'),
        ('이삭토스트 단대점', 'https://www.diningcode.com/profile.php?rid=SKrppfSwemQp', 'vacation', array[1,2,3,4,5], '08:30-20:00'),
        ('이삭토스트 단대점', 'https://www.diningcode.com/profile.php?rid=SKrppfSwemQp', 'vacation', array[6], '09:00-18:30'),
        ('이삭토스트 단대점', 'https://www.diningcode.com/profile.php?rid=SKrppfSwemQp', 'vacation', array[0], '09:00-14:00'),
        ('손가네칼국수', 'https://www.diningcode.com/profile.php?rid=sLsOwkiQtOyz', 'semester', array[1,2,3,4,5,6], '10:30-16:00,17:00-20:30'),
        ('손가네칼국수', 'https://www.diningcode.com/profile.php?rid=sLsOwkiQtOyz', 'vacation', array[1,2,3,4,5,6], '10:30-16:00,17:00-20:30'),
        ('니하오마라탕 죽전단국대점', 'https://www.diningcode.com/profile.php?rid=sTRgbvILqshB', 'semester', array[1,2,3,4,5], '10:30-22:00'),
        ('니하오마라탕 죽전단국대점', 'https://www.diningcode.com/profile.php?rid=sTRgbvILqshB', 'semester', array[0,6], '11:00-21:00'),
        ('니하오마라탕 죽전단국대점', 'https://www.diningcode.com/profile.php?rid=sTRgbvILqshB', 'vacation', array[1,2,3,4,5], '10:30-22:00'),
        ('니하오마라탕 죽전단국대점', 'https://www.diningcode.com/profile.php?rid=sTRgbvILqshB', 'vacation', array[0,6], '11:00-21:00'),
        ('더진국 단국대점', 'https://www.diningcode.com/profile.php?rid=Tc5lHUHjRyKP', 'semester', array[0,1,2,3,4,5,6], '08:00-22:00'),
        ('더진국 단국대점', 'https://www.diningcode.com/profile.php?rid=Tc5lHUHjRyKP', 'vacation', array[0,1,2,3,4,5,6], '08:00-22:00'),
        ('역전우동0410 죽전단대점', 'https://www.diningcode.com/profile.php?rid=TpGrVpU9O81R', 'semester', array[1,2,3,4,5,6], '10:30-22:00'),
        ('역전우동0410 죽전단대점', 'https://www.diningcode.com/profile.php?rid=TpGrVpU9O81R', 'semester', array[0], '10:30-21:00'),
        ('역전우동0410 죽전단대점', 'https://www.diningcode.com/profile.php?rid=TpGrVpU9O81R', 'vacation', array[1,2,3,4,5,6], '10:30-22:00'),
        ('역전우동0410 죽전단대점', 'https://www.diningcode.com/profile.php?rid=TpGrVpU9O81R', 'vacation', array[0], '10:30-21:00'),
        ('단대골목', 'https://www.diningcode.com/profile.php?rid=ufpSqHkT1mGg', 'semester', array[1,2,3,4,5], '17:00-04:00'),
        ('단대골목', 'https://www.diningcode.com/profile.php?rid=ufpSqHkT1mGg', 'semester', array[0,6], '17:00-03:00'),
        ('단대골목', 'https://www.diningcode.com/profile.php?rid=ufpSqHkT1mGg', 'vacation', array[1,2,3,4,5], '17:00-04:00'),
        ('단대골목', 'https://www.diningcode.com/profile.php?rid=ufpSqHkT1mGg', 'vacation', array[0,6], '17:00-03:00'),
        ('구들장흑도야지', 'https://www.diningcode.com/profile.php?rid=VGAGH3szC7df', 'semester', array[1,2,3,4,5,6], '11:15-14:00,17:30-21:00'),
        ('구들장흑도야지', 'https://www.diningcode.com/profile.php?rid=VGAGH3szC7df', 'vacation', array[1,2,3,4,5,6], '11:15-14:00,17:30-21:00'),
        ('홍콩반점0410 죽전단대점', 'https://www.diningcode.com/profile.php?rid=YbvTnb6eCy1X', 'semester', array[0,2,3,4,5,6], '11:00-16:00,17:00-22:30'),
        ('홍콩반점0410 죽전단대점', 'https://www.diningcode.com/profile.php?rid=YbvTnb6eCy1X', 'semester', array[1], '11:00-21:00'),
        ('홍콩반점0410 죽전단대점', 'https://www.diningcode.com/profile.php?rid=YbvTnb6eCy1X', 'vacation', array[0,2,3,4,5,6], '11:00-16:00,17:00-22:30'),
        ('홍콩반점0410 죽전단대점', 'https://www.diningcode.com/profile.php?rid=YbvTnb6eCy1X', 'vacation', array[1], '11:00-21:00'),
        ('1947 Commons 학생식당', 'https://www.diningcode.com/profile.php?rid=zouqpRLBZlrb', 'semester', array[1,2,3,4,5], '08:00-19:30'),
        ('1947 Commons 학생식당', 'https://www.diningcode.com/profile.php?rid=zouqpRLBZlrb', 'semester', array[6], '10:00-15:00'),
        ('퍼스트네팔', 'https://www.diningcode.com/profile.php?rid=XKLAqGPL9RHd', 'semester', array[0,1,2,3,4,5,6], '11:00-22:00'),
        ('퍼스트네팔', 'https://www.diningcode.com/profile.php?rid=XKLAqGPL9RHd', 'vacation', array[0,1,2,3,4,5,6], '11:00-22:00'),
        ('짬뽕관 용인죽전점', 'https://www.xn--zb0bq16amwh.com/shopinfo/130', 'semester', array[0,1,2,3,4,5,6], '11:00-22:30'),
        ('짬뽕관 용인죽전점', 'https://www.xn--zb0bq16amwh.com/shopinfo/130', 'vacation', array[0,1,2,3,4,5,6], '11:00-22:30'),
        ('1847 마이샐러드 단국대죽전캠퍼스점', 'https://klc.dankook.ac.kr/ko/web/kor/-525', 'semester', array[1,2,3,4,5], '08:30-20:00'),
        ('1847 마이샐러드 단국대죽전캠퍼스점', 'https://klc.dankook.ac.kr/ko/web/kor/-525', 'semester', array[6], '09:00-13:00'),
        ('1847 마이샐러드 단국대죽전캠퍼스점', 'https://klc.dankook.ac.kr/ko/web/kor/-525', 'vacation', array[1,2,3,4,5], '09:00-18:00'),
        ('르호봇 커피점', 'https://klc.dankook.ac.kr/ko/web/kor/-525', 'semester', array[1,2,3,4,5,6], '09:00-19:00'),
        ('르호봇 커피점', 'https://klc.dankook.ac.kr/ko/web/kor/-525', 'vacation', array[1,2,3,4,5], '09:00-17:00'),
        ('아름다운커피 단국대점', 'https://klc.dankook.ac.kr/ko/web/kor/-525', 'semester', array[1,2,3,4], '08:00-19:00'),
        ('아름다운커피 단국대점', 'https://klc.dankook.ac.kr/ko/web/kor/-525', 'semester', array[5], '08:00-18:00')
), eligible as (
    select r.id, s.name, s.source_url, s.season, s.weekdays, s.intervals
    from schedules s join public.restaurants r on r.name = s.name
    where r.hanip_closed_at is null and r.hanip_hours_verified_at is null
        and not exists (select 1 from private.hanip_restaurant_hours h where h.restaurant_id = r.id)
        and not exists (select 1 from private.hanip_restaurant_day_overrides o where o.restaurant_id = r.id)
), inserted as (
    insert into private.hanip_restaurant_hours
        (restaurant_id, season, weekday, slot_no, opens_at, closes_at, closes_next_day)
    select e.id, e.season, day, slot.ordinality::integer, limits.opens_at, limits.closes_at,
        limits.closes_at < limits.opens_at
    from eligible e
    cross join lateral unnest(e.weekdays) as weekdays(day)
    cross join lateral unnest(string_to_array(e.intervals, ',')) with ordinality as slot(period, ordinality)
    cross join lateral (
        select split_part(slot.period,'-',1)::time as opens_at,
            split_part(slot.period,'-',2)::time as closes_at
    ) limits
    on conflict do nothing
    returning restaurant_id
), verified as (
    update public.restaurants r
    set hanip_hours_verified_at = '2026-12-12 00:00:00+09'::timestamptz
    where r.id in (select restaurant_id from inserted)
    returning r.id
)
insert into private.hanip_hours_history (restaurant_id, operation, value)
select v.id, 'public_schedule_import',
    jsonb_build_object('sources', jsonb_agg(distinct e.source_url), 'checked_on', '2026-12-12')
from verified v join eligible e on e.id = v.id
group by v.id;

commit;
