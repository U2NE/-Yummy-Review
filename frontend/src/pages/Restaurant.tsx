import { useState } from 'react'
import { Link, Navigate, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { api, isLive } from '../api'
import { useAsync } from '../lib/useAsync'
import { dotDate, money, score1, starString, todayKst, walkLabel } from '../lib/format'
import { Breadcrumbs, ExamplePhoto, ExamplePhotoCredit, InstagramPhoto, MenuPhoto } from '../components/ui'
import { restaurantPhotoExample } from '../lib/catalog-photo-examples'
import { ErrorBox, Loading } from '../components/feedback'
import { ReviewItem } from '../components/ReviewItem'
import { CorrectionDialog, LiveCorrectionDialog } from '../components/CorrectionDialog'
import type { Restaurant, RestaurantHours } from '../types'
import { hasLiveReviewMedia, hasLiveReviews } from '../api/reviews'
import { hasLiveModeration } from '../api/moderation'
import { hasLiveManagement } from '../api/management'
import { useAccount } from '../lib/account'

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

const slotText = (slots: Array<Pick<RestaurantHours, 'opensAt' | 'closesAt' | 'closesNextDay'>>) =>
  slots.map((s) => `${s.opensAt} – ${s.closesNextDay ? '다음 날 ' : ''}${s.closesAt}`).join(' / ')

/** S-05: 오늘 영업 여부. 날짜별 예외가 정기 영업시간보다 우선한다. */
function todayInfo(r: Restaurant) {
  const today = todayKst()
  const override = r.overrides.find((o) => o.serviceDate === today)
  if (r.status === 'closed_permanently') return { open: false, label: '폐업', hours: '' }
  if (r.todayHours) {
    const info = r.todayHours
    return { open: info.status === 'open',
      label: info.override === 'closed' ? '임시 휴무' : info.status === 'open' ? '영업 중'
        : info.status === 'unknown' ? '영업시간 정보 없음' : info.intervals.length ? '영업시간 외' : '휴무일',
      hours: slotText(info.intervals) + (info.override === 'hours' ? ' (오늘만)' : '') }
  }
  if (override) {
    return override.isClosed
      ? { open: false, label: '임시 휴무', hours: '' }
      : { open: true, label: '영업 중', hours: `${override.opensAt} – ${override.closesAt} (오늘만)` }
  }
  if (!r.hours.length) return { open: false, label: '영업시간 정보 없음', hours: '' }
  const weekday = new Date(today + 'T12:00:00Z').getUTCDay() // today는 KST 날짜
  const slots = r.hours.filter((h) => h.season === 'semester' && h.weekday === weekday)
  return slots.length ? { open: true, label: '영업일', hours: slotText(slots) } : { open: false, label: '휴무일', hours: '' }
}

function hoursTable(r: Restaurant, season: RestaurantHours['season']) {
  const rows: Array<[string, string]> = []
  const hours = r.hours.filter((slot) => slot.season === season)
  for (let d = 1; d <= 7; d++) {
    const wd = d % 7
    const slots = hours.filter((h) => h.weekday === wd)
    rows.push([`${WEEKDAYS[wd]}요일`, slots.length ? slotText(slots) : hours.length ? '정기 휴무' : '정보 없음'])
  }
  return rows
}

export default function RestaurantPage() {
  const id = Number(useParams().id)
  const { search } = useLocation()
  const [params] = useSearchParams()
  const [tab, setTab] = useState<'menus' | 'archive' | 'reviews' | 'hours'>(() => {
    const initial = params.get('tab')
    return initial === 'reviews' || initial === 'archive' ? initial : 'menus'
  })
  const { member } = useAccount()
  const [hoursSeason, setHoursSeason] = useState<RestaurantHours['season'] | null>(null)
  const [correction, setCorrection] = useState(false)
  const info = useAsync(() => api.getRestaurant(id), [id])
  const menuArchive = tab === 'archive' || info.data?.restaurant.status === 'closed_permanently'
  const menus = useAsync(() => api.listRestaurantMenus(id, menuArchive), [id, menuArchive])
  const reviews = useAsync(() => api.listRestaurantReviews(id), [id])

  if (info.error) return <ErrorBox error={info.error} />
  if (!info.data) return <Loading />
  const { restaurant: r, rating, locationName, categoryNames, reviewItems } = info.data
  if (r.id !== id) return <Navigate to={`/restaurants/${r.id}${search}`} replace />
  const example = restaurantPhotoExample(r, info.data.menuPhoto)
  const today = todayInfo(r)
  const todayStr = todayKst()

  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: r.name }]} />
      {r.images.length > 0 && <div className="restaurant-banner" data-single={r.images.length === 1 ? '' : undefined}>
        {r.images.map((src, i) => (
          <img key={i} src={src} alt={i === 0 && r.photoCaption ? r.photoCaption : `${r.name} 사진 ${i + 1}`} />
        ))}
      </div>}
      {example && <>
        <div className="restaurant-banner" data-single=""><ExamplePhoto example={example} /></div>
        <ExamplePhotoCredit example={example} />
      </>}
      {r.photoCaption && r.photoSourceUrl && (
        <a className="inline-link" href={r.photoSourceUrl} target="_blank" rel="noreferrer">{r.photoCaption}</a>
      )}
      {r.additionalInstagramPosts?.map((code) => <InstagramPhoto postCode={code} title={r.name} key={code} />)}
      <div className="restaurant-intro">
        <div>
          <div className="tagrow">
            <span className={`tag ${today.open ? 'mint' : 'red'}`}>{today.label}</span>
            {categoryNames.map((c) => (
              <span key={c} className="tag gray">
                {c}
              </span>
            ))}
            {r.tagIds?.map((tagId, index) => <Link className="tag" key={tagId} to={`/search?mode=restaurants&tag=${tagId}`}>{r.tags[index]}</Link>)}
            <span className="tag gray">{locationName}</span>
            {r.isCafeteria && <span className="tag gray">학식당</span>}
            {r.tags.map((t) => (
              <span key={t} className="tag gray">
                {t}
              </span>
            ))}
          </div>
          <h1>{r.name}</h1>
          <p>
            {r.tagline}　⌖ {[r.address, walkLabel(r)].filter(Boolean).join(' · ')}
          </p>
          {(r.building || r.contractor) && <p>{[r.building, r.contractor].filter(Boolean).join(' · ')}</p>}
          <div className="tagrow">
            {r.catalogSourceUrl && <a className="inline-link" href={r.catalogSourceUrl} target="_blank" rel="noreferrer">가게 정보 출처 ↗</a>}
            {r.instagramPostCode && <a className="inline-link" href="#restaurant-photo">사진 보기 ↓</a>}
          </div>
        </div>
        <div className="restaurant-rating">
          <div>
            <div className="stars">{starString(rating.average)}</div>
            <small>
              가게 평가 {rating.raters}명 · 리뷰 {rating.reviewCount}건
            </small>
          </div>
          <b>{rating.average != null ? score1(rating.average) : `평가 ${rating.raters}명`}</b>
        </div>
      </div>

      {r.instagramPostCode && <div id="restaurant-photo"><InstagramPhoto postCode={r.instagramPostCode} title={r.name} /></div>}

      <div className="two-col">
        <section>
          <div className="tabbar">
            {r.status !== 'closed_permanently' && <button className={tab === 'menus' ? 'active' : ''} onClick={() => setTab('menus')}>
              메뉴 <span>{!menuArchive ? menus.data?.length : ''}</span>
            </button>}
            <button className={tab === 'archive' || (tab === 'menus' && menuArchive) ? 'active' : ''} onClick={() => setTab('archive')}>
              메뉴 기록
            </button>
            <button className={tab === 'reviews' ? 'active' : ''} onClick={() => setTab('reviews')}>
              가게 리뷰 <span>{rating.reviewCount}</span>
            </button>
            <button className={tab === 'hours' ? 'active' : ''} onClick={() => setTab('hours')}>
              영업 정보
            </button>
          </div>

          {(tab === 'menus' || tab === 'archive') && (
            <>
              <div className="mini-head">
                <h2>{menuArchive ? '이전 메뉴 기록' : '이 가게의 메뉴'}</h2>
                {hasLiveReviewMedia && !menuArchive && <Link className="btn outline" to={`/write/add-menu?restaurant=${r.id}`}>
                  목록에 없는 메뉴 추가 ↗
                </Link>}
              </div>
              {menus.error && <ErrorBox error={menus.error} />}
              {!menus.data && !menus.error && <Loading />}
              {menus.data?.length === 0 && <p className="muted">{menuArchive ? '판매 종료 메뉴가 없어요.' : '등록된 메뉴 정보가 없어요.'}</p>}
              {menus.data?.map(({ menu: m, rating: mr, categoryName }) => {
                const soldOut = !menuArchive && m.soldOutDates.includes(todayStr)
                const ended = m.saleStatus === 'discontinued'
                return (
                  <div className="menu-row" key={m.id}>
                    <MenuPhoto menu={m} />
                    <div className="row-info">
                      <h3>
                        {m.name} <span className="tag gray">{categoryName}</span>
                        {soldOut && <span className="tag red">오늘 품절</span>}
                        {ended && <span className="tag gray">판매 종료</span>}
                        {m.unverified && <span className="tag yellow">확인 전</span>}
                      </h3>
                      <p>{soldOut ? '오늘은 준비한 수량이 모두 나갔어요.' : '맛 · 가성비 · 양을 메뉴별로 확인해요.'}</p>
                      <b>{money(m.priceKrw)}</b>
                    </div>
                    <div className="row-rating">
                      <span className="stars">★</span> <b>{mr.average != null ? score1(mr.average) : `평가 ${mr.raters}명`}</b>
                      <small>{mr.average != null ? `평가 ${mr.raters}명` : '평점 집계 전'}</small>
                    </div>
                    <Link className="btn outline" to={`/menus/${m.id}`}>
                      메뉴 보기 ↗
                    </Link>
                  </div>
                )
              })}
            </>
          )}

          {tab === 'reviews' && (
            <>
              <div className="mini-head">
                <h2>가게에 대한 솔직한 이야기</h2>
                {hasLiveReviews && r.status === 'open' && <Link className="btn outline" to={`/write/restaurant/${r.id}`}>가게 리뷰 쓰기 ↗</Link>}
              </div>
              {reviewItems && <div className="tagrow">
                {[['청결', 'cleanliness_score'], ['서비스', 'service_score'], ['대기', 'waiting_score'], ['혼밥', 'solo_score'],
                  ['분위기', 'atmosphere_score'], ['회전', 'turnover_score']].map(([label, key]) => {
                  const item = reviewItems[key]
                  return item && <span className="tag gray" key={key}>{label} {item.rating === null ? `${item.rater_count}명` : score1(item.rating)}</span>
                })}
              </div>}
              {reviews.error && <ErrorBox error={reviews.error} />}
              {!reviews.error && !reviews.data && <Loading />}
              {reviews.data?.length === 0 && <p className="muted">아직 가게 리뷰가 없어요.</p>}
              {reviews.data?.map((rv) => <ReviewItem key={rv.id} review={rv}
                onChanged={() => { reviews.reload(); info.reload() }}
                onReported={hasLiveModeration && member?.writing_enabled && !rv.ownedByMe
                  ? () => { reviews.reload(); info.reload() } : undefined}
                canReviewRating={hasLiveModeration && member?.is_server_admin}
                onReplyReported={hasLiveModeration && member?.writing_enabled ? reviews.reload : undefined} />)}
            </>
          )}

          {tab === 'hours' && (
            <div className="panel">
              <div className="mini-head"><h2>정기 영업시간</h2>
                <label>기간 <select value={hoursSeason ?? r.todayHours?.season ?? 'semester'}
                  onChange={(event) => setHoursSeason(event.target.value as RestaurantHours['season'])}>
                  <option value="semester">학기 중</option><option value="vacation">방학 중</option>
                </select></label>
              </div>
              <dl className="info-grid">
                {hoursTable(r, hoursSeason ?? r.todayHours?.season ?? 'semester').map(([d, h]) => (
                  <span key={d} style={{ display: 'contents' }}>
                    <dt>{d}</dt>
                    <dd>{h}</dd>
                  </span>
                ))}
              </dl>
              <div className="notice">정보 확인: {dotDate(r.infoVerifiedAt)} · 당일 예외 영업이 있으면 우선 적용해요.</div>
            </div>
          )}
        </section>

        <aside>
          <div className="panel">
            <div className="mini-head">
              <h2>오늘의 영업 안내</h2>
              <span className={`tag ${today.open ? 'mint' : 'red'}`}>{today.label}</span>
            </div>
            <dl className="info-grid">
              <dt>오늘</dt>
              <dd>{today.hours || today.label}</dd>
              {r.phone && (
                <>
                  <dt>전화</dt>
                  <dd>{r.phone}</dd>
                </>
              )}
              <dt>정보 확인</dt>
              <dd>{dotDate(r.infoVerifiedAt)}</dd>
            </dl>
            {r.hours.length > 0 && <div className="notice">
              임시 휴무 등 당일 예외가 우선 적용됩니다.
            </div>}
            <div className="map" aria-label="가게 위치를 표시한 약도">
              <span>⌖ {r.name}</span>
            </div>
            {(!isLive || hasLiveReviewMedia) && <div className="line" />}
            {(!isLive || hasLiveReviewMedia) && <button className="inline-link" onClick={() => setCorrection(true)}>
              정보가 달라요 · 정정 제보 →
            </button>}
            {hasLiveManagement && r.status === 'open' && !member?.owner_restaurant_ids?.includes(r.id) &&
              <p><Link className="inline-link" to={`/restaurants/${r.id}/ownership-request`}>이 가게의 사장 계정 연결 신청 →</Link></p>}
          </div>
        </aside>
      </div>
      {!isLive && <CorrectionDialog open={correction} onClose={() => setCorrection(false)} target={{ restaurantId: r.id }} />}
      {hasLiveReviewMedia && <LiveCorrectionDialog key={r.id} open={correction} onClose={() => setCorrection(false)}
        target={{ restaurantId: r.id }} hours={r.hours} overrides={r.overrides}
        values={{ name: r.name, address: r.address, phone: r.phone, walk_minutes: r.walkMinutes }} />}
    </div>
  )
}
