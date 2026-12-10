begin;

create function public.hanip_restaurant_insights(p_restaurant_id bigint,p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare
    service_date date:=(now() at time zone 'Asia/Seoul')::date;
begin
    perform private.hanip_require_manager(p_restaurant_id);
    if p_from is null or p_to is null or p_from>p_to or p_to-p_from>=366 or p_to>service_date then
        raise sqlstate 'PT422' using message='INVALID_INPUT';
    end if;
    return (
        with menus as (
            select m.id,m.name from public.menus m where m.restaurant_id=p_restaurant_id
                and private.hanip_menu_is_public(m.id,m.active)
        ), menu_groups as (
            select array_agg(m.id) as ids from (
                select id,(row_number() over(order by id)-1)/100 as batch from menus
            ) m group by m.batch
        ), menu_scores as (
            select m.id,m.name,a.rating,a.rater_count,a.review_count
            from menu_groups b cross join lateral public.hanip_menu_ratings(b.ids) a
                join menus m on m.id=a.menu_id::bigint
        ), scoped as (
            select r.* from private.hanip_reviews r where r.restaurant_id=p_restaurant_id
                or exists(select 1 from menus m where m.id=r.menu_id)
        ), popular as (
            select m.id,m.name,count(distinct r.author_id) as rater_count
            from scoped r join menus m on m.id=r.menu_id
            where r.deleted_at is null and r.moderation_status='published'
                and r.created_at>=((service_date-6)::timestamp at time zone 'Asia/Seoul')
            group by m.id,m.name order by count(distinct r.author_id) desc,m.id limit 5
        ), latest_weekly as (
            select distinct on(bucket.week_start,r.menu_id,r.author_id) r.id,r.menu_id,r.author_id,
                r.deleted_at,r.moderation_status,r.overall_score,bucket.week_start
            from scoped r
            cross join lateral (select date_trunc('week',r.created_at at time zone 'Asia/Seoul')::date as week_start) bucket
            where r.created_at>=(p_from::timestamp at time zone 'Asia/Seoul')
                and r.created_at<((p_to+1)::timestamp at time zone 'Asia/Seoul')
            order by bucket.week_start,r.menu_id,r.author_id,r.created_at desc,r.id desc
        ), weekly as (
            select v.week_start,v.menu_id,count(*) as rater_count,
                case when count(*)>=3 then round(avg(v.overall_score),1) end as rating
            from latest_weekly v where v.deleted_at is null and v.moderation_status='published'
                and not exists(select 1 from private.hanip_review_rating_holds h where h.review_id=v.id)
            group by v.week_start,v.menu_id
        ), dictionary(label,pattern) as (
            values ('맛있어요','맛있|맛이 좋'),('양이 적어요','양이 적|양이 작|양이 부족'),
                ('양이 많아요','양이 많|푸짐'),('매워요','매워|맵[다네고]|매콤'),
                ('짜요','짜[다고네]|짠맛|간이 세'),('대기가 길어요','대기가 길|기다렸|오래 기다'),
                ('가격이 괜찮아요','가성비 좋|가성비가 좋|가격이 저렴'),
                ('친절해요','친절[해했하]|친절함')
        ), phrases as (
            select d.label,count(*) as uses
            from scoped r join dictionary d on r.comment ~ d.pattern
            where r.deleted_at is null and r.moderation_status='published'
                and r.created_at>=(p_from::timestamp at time zone 'Asia/Seoul')
                and r.created_at<((p_to+1)::timestamp at time zone 'Asia/Seoul')
            group by d.label
        )
        select jsonb_build_object(
            'menus',coalesce((select jsonb_agg(jsonb_build_object(
                'menu_id',s.id::text,'name',s.name,'rating',s.rating,'rater_count',s.rater_count,'review_count',s.review_count)
                order by s.review_count desc,s.id) from menu_scores s),'[]'::jsonb),
            'popular',coalesce((select jsonb_agg(jsonb_build_object('menu_id',p.id::text,'name',p.name,'rater_count',p.rater_count)
                order by p.rater_count desc,p.id) from popular p),'[]'::jsonb),
            'weekly',coalesce((select jsonb_agg(jsonb_build_object(
                'week_start',w.week_start,'review_type',case when w.menu_id is null then 'restaurant' else 'menu' end,
                'menu_id',w.menu_id::text,'rating',w.rating,'rater_count',w.rater_count)
                order by w.week_start,w.menu_id) from weekly w),'[]'::jsonb),
            'phrases',coalesce((select jsonb_agg(jsonb_build_object('text',p.label,'count',p.uses)
                order by p.uses desc,p.label) from phrases p),'[]'::jsonb)
        )
    );
end;
$$;

revoke all on function public.hanip_restaurant_insights(bigint,date,date) from public,anon,authenticated,service_role;
grant execute on function public.hanip_restaurant_insights(bigint,date,date) to authenticated;

create function public.hanip_report_month_summary(p_month date)
returns jsonb language plpgsql stable security definer set search_path=pg_catalog as $$
declare
    first_at timestamptz;
    next_at timestamptz;
begin
    perform private.hanip_require_author(false);
    if not coalesce(private.is_server_admin(),false) then raise sqlstate 'PT403' using message='ADMIN_REQUIRED'; end if;
    if p_month is null or extract(day from p_month)<>1 then raise sqlstate 'PT422' using message='INVALID_INPUT'; end if;
    first_at:=p_month::timestamp at time zone 'Asia/Seoul';
    next_at:=(p_month::timestamp+interval '1 month') at time zone 'Asia/Seoul';
    return (
        with cases as (
            select p.reason_code,p.reporter_id,p.review_id,r.author_id
            from private.hanip_review_reports p join private.hanip_reviews r on r.id=p.review_id
            where p.created_at>=first_at and p.created_at<next_at
            union all
            select p.reason_code,p.reporter_id,p.review_id,reply.author_id
            from private.hanip_reply_reports p
            left join private.hanip_owner_replies reply on reply.review_id=p.review_id and reply.created_at=p.reply_created_at
            where p.created_at>=first_at and p.created_at<next_at
        ), reasons as (
            select c.reason_code,count(*) as total from cases c group by c.reason_code
        ), actions as (
            select e.action,count(*) as total from private.hanip_review_moderation_events e
            where e.created_at>=first_at and e.created_at<next_at group by e.action
        ), locations as (
            select t.id,t.name,count(*) as total from cases c join private.hanip_reviews r on r.id=c.review_id
            left join public.menus m on m.id=r.menu_id join public.restaurants t on t.id=coalesce(r.restaurant_id,m.restaurant_id)
            group by t.id,t.name order by count(*) desc,t.id limit 10
        ), members as (
            select c.author_id,coalesce(p.display_name,'회원') as nickname,count(*) as total,
                count(*) filter(where c.reason_code='promotion') as promotion_reports,
                count(distinct c.reporter_id) filter(where c.reason_code='promotion') as promotion_reporters
            from cases c left join public.profiles p on p.user_id=c.author_id where c.author_id is not null
            group by c.author_id,p.display_name
        )
        select jsonb_build_object(
            'month',to_char(p_month,'YYYY-MM'),
            'reports',(select count(*) from cases),
            'report_reasons',coalesce((select jsonb_agg(jsonb_build_object('reason_code',s.reason_code,'count',s.total)
                order by s.total desc,s.reason_code) from reasons s),'[]'::jsonb),
            'review_actions',coalesce((select jsonb_agg(jsonb_build_object('action',s.action,'count',s.total)
                order by s.total desc,s.action) from actions s),'[]'::jsonb),
            'top_restaurants',coalesce((select jsonb_agg(jsonb_build_object('restaurant_id',s.id::text,'name',s.name,'count',s.total)
                order by s.total desc,s.id) from locations s),'[]'::jsonb),
            'top_members',coalesce((select jsonb_agg(jsonb_build_object('user_id',s.author_id,'nickname',s.nickname,'count',s.total)
                order by s.total desc,s.author_id) from (select * from members order by total desc,author_id limit 10) s),'[]'::jsonb),
            'promotion_candidates',coalesce((select jsonb_agg(jsonb_build_object('user_id',s.author_id,'nickname',s.nickname,
                'count',s.promotion_reports,'reporters',s.promotion_reporters) order by s.promotion_reports desc,s.author_id)
                from (select * from members where promotion_reports>0 order by promotion_reports desc,author_id limit 50) s),'[]'::jsonb)
        )
    );
end;
$$;
revoke all on function public.hanip_report_month_summary(date) from public,anon,authenticated,service_role;
grant execute on function public.hanip_report_month_summary(date) to authenticated;

notify pgrst, 'reload schema';
commit;
