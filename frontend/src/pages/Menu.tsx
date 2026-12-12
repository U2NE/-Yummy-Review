import { useState } from 'react'
import { Link, Navigate, useLocation, useParams } from 'react-router-dom'
import { api, isLive } from '../api'
import { hasLiveReviewMedia, hasLiveReviews } from '../api/reviews'
import { useAccount } from '../lib/account'
import { hasLiveModeration } from '../api/moderation'
import { useAsync } from '../lib/useAsync'
import { dotDate, money, score1, starString, todayKst, walkLabel } from '../lib/format'
import { Breadcrumbs, CatalogPhoto, ExamplePhotoCredit, InstagramPhoto, MenuPhoto } from '../components/ui'
import { menuPhotoExample } from '../lib/catalog-photo-examples'
import { ErrorBox, Loading } from '../components/feedback'
import { ReviewItem } from '../components/ReviewItem'
import { CorrectionDialog, LiveCorrectionDialog } from '../components/CorrectionDialog'

const intensityNames = ['없음', '약함', '보통', '강함']

export default function MenuPage() {
  const id = Number(useParams().id)
  const { search } = useLocation()
  const { signedIn, member } = useAccount()
  const [correction, setCorrection] = useState(false)
  const detail = useAsync(() => api.getMenu(id), [id])
  const reviews = useAsync(() => api.listMenuReviews(id), [id, signedIn])
  const reloadReviews = () => {
    reviews.reload()
    detail.reload()
  }
  const siblings = useAsync(
    () => (detail.data ? api.listRestaurantMenus(detail.data.restaurant.id) : Promise.resolve([])),
    [detail.data?.restaurant.id],
  )

  if (detail.error) return <ErrorBox error={detail.error} />
  if (!detail.data) return <Loading />
  const { menu: m, restaurant: r, rating, categoryName, aspectAverages, menuType } = detail.data
  const example = menuPhotoExample(m)
  if (m.id !== id) return <Navigate to={`/menus/${m.id}${search}`} replace />
  const archived = r.status === 'closed_permanently' || m.saleStatus === 'discontinued'
  const outOfSeason = m.saleStatus === 'seasonal' && m.inSeason === false
  const soldOut = !archived && !outOfSeason && m.soldOutDates.includes(todayKst())
  const aspects: Array<[string, number | null]> = [
    ['맛', aspectAverages.taste],
    ['가성비', aspectAverages.value],
    ['양', aspectAverages.portion],
  ]

  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: r.name, to: `/restaurants/${r.id}` }, { label: m.name }]} />
      <div className="menu-hero">
        <div className={m.instagramPostCode ? 'detail-photo-post' : 'detail-photo'}>
          {m.instagramPostCode
            ? <InstagramPhoto postCode={m.instagramPostCode} title={m.name} />
            : <MenuPhoto menu={m} />}
          <div className="tagrow">
            {m.recommended && <span className="tag coral">학생 추천</span>}
            {soldOut && <span className="tag red">오늘 품절</span>}
            {archived && <span className="tag gray">{r.status === 'closed_permanently' ? '폐업 가게 메뉴' : '판매 종료'}</span>}
            {m.saleStatus === 'seasonal' && <span className="tag gray">{outOfSeason ? '판매 기간 외' : '시즌 한정'}</span>}
            {m.unverified && <span className="tag yellow">확인 전</span>}
            <span className="tag">{categoryName}</span>
          </div>
        </div>
        <div className="detail-copy">
          <div className="eyebrow coral">Today's good bite</div>
          <h1>{m.name}</h1>
          <Link className="store-link" to={`/restaurants/${r.id}`}>
            ⌖ {[r.name, walkLabel(r)].filter(Boolean).join(' · ')}　↗
          </Link>
          {example && <ExamplePhotoCredit example={example} />}
          <p className="muted">
            {m.description}
            <br />
            메뉴 하나하나, 학생들의 솔직한 평가를 모았어요.
          </p>
          <span className="price">{money(m.priceKrw)}</span>
          <p className="muted">{archived ? '마지막 등록 가격' : r.catalogSourceUrl && !m.priceVerifiedAt
            ? '공개 메뉴 기준 · 매장 가격과 다를 수 있어요.'
            : `현재 가격 · 확인일 ${dotDate(m.priceVerifiedAt)}`}</p>
          {m.portion && <p className="muted">제공량 {m.portion}</p>}
          {m.saleStatus === 'seasonal' && m.seasonStart && m.seasonEnd &&
            <p className="muted">판매 기간 {dotDate(m.seasonStart)} ~ {dotDate(m.seasonEnd)}</p>}
          <div className="tagrow">
            {([['맵기', m.spiciness], ['간', m.saltiness], ['기름짐', m.oiliness]] as const).map(([label, level]) =>
              level != null && <span className="tag gray" key={label}>{label} {intensityNames[level]}</span>)}
            {m.soloOrder && <span className="tag gray">1인 주문 가능</span>}
            {m.smallPortion && <span className="tag gray">소량 주문 가능</span>}
          </div>
          {Boolean(m.components?.length) && <p className="muted">세트 구성 {m.components?.join(' · ')}</p>}
          <div className="score-banner">
            <span className="score">{rating.average != null ? score1(rating.average) : '–'}</span>
            <div>
              <div className="stars">{starString(rating.average)}</div>
              <small>{rating.average != null ? '메뉴 전체 평점' : '평가 3명부터 평점을 보여 드려요'}</small>
            </div>
            <div className="score-counts">
              평가 <b>{rating.raters}명</b>
              <br />
              리뷰 <b>{rating.reviewCount}건</b>
            </div>
          </div>
          <div className="head-actions">
            {!archived && !outOfSeason && (!isLive || hasLiveReviews) && <Link className="btn" to={`/write/${m.id}`}>
              이 메뉴 리뷰 쓰기 ↗
            </Link>}
            {!archived && !outOfSeason && menuType && (
              <Link className="btn outline" to={isLive ? `/compare/${menuType.id}?menu=${m.id}` : `/compare/${m.id}`}>
                같은 종류 비교
              </Link>
            )}
          </div>
        </div>
      </div>

      {Boolean(m.additionalPhotos?.length || m.additionalInstagramPosts?.length) && <section className="panel">
        <h2>메뉴 사진 더 보기</h2>
        <div className="review-thumbs">
          {m.additionalPhotos?.map((src) => <CatalogPhoto src={src} alt={`${m.name} 사진`} key={src} />)}
        </div>
        {m.additionalInstagramPosts?.map((code) => <InstagramPhoto postCode={code} title={m.name} key={code} />)}
      </section>}
      <div className="two-col">
        <section>
          <div className="tabbar">
            <button className="active">
              메뉴 리뷰 <span>{rating.reviewCount}</span>
            </button>
          </div>
          <div className="mini-head">
            <h2>한 입 먹어본 이야기</h2>
            <small>최신순</small>
          </div>
          {reviews.data?.length === 0 && <p className="muted">{archived ? '등록된 리뷰가 없어요.' : '아직 리뷰가 없어요. 첫 한입을 남겨 주세요.'}</p>}
          {reviews.error && <div className="notice" role="alert">
            {reviews.error.message}{' '}<button type="button" className="text-btn" onClick={reviews.reload}>다시 시도</button>
          </div>}
          {reviews.data?.map((rv) => <ReviewItem key={rv.id} review={rv} onChanged={reloadReviews}
            onReported={hasLiveModeration && member?.writing_enabled && !rv.ownedByMe ? reloadReviews : undefined}
            canReviewRating={hasLiveModeration && member?.is_server_admin}
            onReplyReported={hasLiveModeration && member?.writing_enabled ? reloadReviews : undefined} />)}
        </section>
        <aside>
          <div className="panel">
            <h2>이 메뉴, 어땠나요?</h2>
            <p className="muted" style={{ marginTop: 8 }}>
              전체 별점과 항목별 평가를 구분해요.
            </p>
            <div className="review-bars">
              {aspects.map(([n, v]) => (
                <div className="bar-row" key={n}>
                  <span>{n}</span>
                  <div className="bar-track">
                    <i style={{ width: `${v != null ? (v / 5) * 100 : 0}%` }} />
                  </div>
                  <b>{v != null ? score1(v) : '–'}</b>
                </div>
              ))}
            </div>
            <div className="notice">
              공개된 리뷰만 집계합니다.
              {(!isLive || hasLiveReviews) && <><br />같은 회원이 여러 번 리뷰할 수 있어 리뷰 수가 평가 인원보다 많을 수 있어요.</>}
            </div>
            {(!isLive || hasLiveReviewMedia) && <div className="line" />}
            {(!isLive || hasLiveReviewMedia) && <button className="inline-link" onClick={() => setCorrection(true)}>
              가격이나 메뉴 정보가 다른가요? →
            </button>}
          </div>
          <div className="panel" style={{ marginTop: 18 }}>
            <div className="eyebrow coral">More bites</div>
            <h2 style={{ marginTop: 12 }}>같은 가게, 다른 한입</h2>
            {siblings.data
              ?.filter((s) => s.menu.id !== m.id)
              .map((s) => (
                <Link className="menu-row" to={`/menus/${s.menu.id}`} key={s.menu.id}>
                  <MenuPhoto menu={s.menu} />
                  <div className="row-info">
                    <h3>{s.menu.name}</h3>
                    <b>{money(s.menu.priceKrw)}</b>
                    <p>{s.rating.average != null ? `★ ${score1(s.rating.average)} · 평가 ${s.rating.raters}명` : `평가 ${s.rating.raters}명`}</p>
                  </div>
                </Link>
              ))}
          </div>
        </aside>
      </div>
      {!isLive && <CorrectionDialog open={correction} onClose={() => setCorrection(false)} target={{ menuId: m.id }} />}
      {hasLiveReviewMedia && <LiveCorrectionDialog key={m.id} open={correction} onClose={() => setCorrection(false)}
        target={{ menuId: m.id }} values={{ price_krw: m.priceKrw, name: m.name, portion: m.portion, sale_status: m.saleStatus }} />}
    </div>
  )
}
