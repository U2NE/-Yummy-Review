import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { managementApi, managedStatuses, menuCategories } from '../api/management'
import { hasLiveReviewMedia } from '../api/reviews'
import { api } from '../api'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { ReviewPhotoInput } from '../components/ReviewPhotoInput'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { useAsync } from '../lib/useAsync'
import { dotDate, dotDateTime, money, todayKst } from '../lib/format'
import type { Id, Menu, Restaurant, ReviewPhoto } from '../types'
import OwnerHours from './OwnerHours'
import OwnerReviews from './OwnerReviews'
import OwnerManagers from './OwnerManagers'
import { CorrectionList } from './LiveCorrections'
import OwnerInsights from './OwnerInsights'
import OwnerTags from './OwnerTags'

export default function LiveOwner() {
  const { member } = useAccount()
  const [params] = useSearchParams()
  const restaurants = useAsync(managementApi.restaurants, [])
  const [selected, setSelected] = useState<Id | null>(null)
  const [tab, setTab] = useState<'menus' | 'hours' | 'reviews' | 'managers' | 'corrections' | 'stats' | 'tags'>(() => params.get('tab') === 'managers' ? 'managers' : 'menus')
  if (restaurants.error) return <ErrorBox error={restaurants.error} />
  if (!restaurants.data) return <Loading />
  const restaurant = restaurants.data.find((item) => item.id === selected) ?? restaurants.data[0]
  const canDelegate = Boolean(restaurant && (member?.is_server_admin || member?.owner_restaurant_ids?.includes(restaurant.id)))
  const currentTab = tab === 'managers' && !canDelegate ? 'menus' : tab

  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: '가게 관리' }]} />
      <div className="management-head">
        <h1>가게 관리</h1>
        {restaurant && restaurants.data.length > 1 && (
          <label>가게 <select value={restaurant.id} onChange={(event) => setSelected(Number(event.target.value))}>
            {restaurants.data.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
        )}
      </div>
      {restaurant ? <>
        <p><Link className="inline-link" to={`/owner/${restaurant.id}/info`}>가게 기본 정보 수정 →</Link></p>
        <div className="tabbar" aria-label="가게 관리 항목">
          <button className={currentTab === 'menus' ? 'active' : ''} onClick={() => setTab('menus')}>메뉴</button>
          <button className={currentTab === 'hours' ? 'active' : ''} onClick={() => setTab('hours')}>영업시간</button>
          <button className={currentTab === 'tags' ? 'active' : ''} onClick={() => setTab('tags')}>가게 태그</button>
          <button className={currentTab === 'reviews' ? 'active' : ''} onClick={() => setTab('reviews')}>리뷰·답글</button>
          {hasLiveReviewMedia && <button className={currentTab === 'corrections' ? 'active' : ''} onClick={() => setTab('corrections')}>정정 제보</button>}
          <button className={currentTab === 'stats' ? 'active' : ''} onClick={() => setTab('stats')}>평점·후기 통계</button>
          {canDelegate && <button className={currentTab === 'managers' ? 'active' : ''} onClick={() => setTab('managers')}>관리 권한</button>}
        </div>
        {currentTab === 'menus' && <OwnerMenus key={restaurant.id} restaurant={restaurant} />}
        {currentTab === 'hours' && <>
          {member?.is_server_admin && <RestaurantStatusEditor key={`status-${restaurant.id}`} restaurant={restaurant} onSaved={restaurants.reload} />}
          <OwnerHours key={restaurant.id} restaurantId={restaurant.id} />
        </>}
        {currentTab === 'reviews' && <OwnerReviews key={restaurant.id} restaurantId={restaurant.id} />}
        {currentTab === 'tags' && <OwnerTags key={`${restaurant.id}:${restaurant.tagIds?.join(',') ?? ''}`}
          restaurant={restaurant} onDone={restaurants.reload} />}
        {currentTab === 'corrections' && <CorrectionList key={restaurant.id} scope="owner" restaurantId={restaurant.id} />}
        {currentTab === 'stats' && <OwnerInsights key={restaurant.id} restaurantId={restaurant.id} />}
        {currentTab === 'managers' && <OwnerManagers key={restaurant.id} restaurant={restaurant} isAdmin={Boolean(member?.is_server_admin)} />}
      </> : <p className="notice">관리 권한이 연결된 가게가 없어요.</p>}
    </div>
  )
}

function RestaurantStatusEditor({ restaurant, onSaved }: { restaurant: Restaurant; onSaved: () => void }) {
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const closed = restaurant.status === 'closed_permanently'

  async function submit() {
    if (!reason.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await managementApi.setClosed(restaurant.id, !closed, reason)
      setReason('')
      toast(closed ? '영업 재개를 등록했어요.' : '폐업 상태를 등록했어요.')
      onSaved()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <section className="panel">
    <h2>가게 운영 상태</h2>
    <p>{closed ? '폐업' : '운영 중'}</p>
    <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <div className="field"><label htmlFor="restaurant-status-reason">{closed ? '영업 재개 사유' : '폐업 처리 사유'}</label>
        <textarea id="restaurant-status-reason" required maxLength={500} value={reason} disabled={busy}
          onChange={(event) => setReason(event.target.value)} />
      </div>
      {error && <p role="alert">{error}</p>}
      <button className="btn outline" disabled={busy || !reason.trim()}>{closed ? '영업 재개' : '폐업 처리'}</button>
    </form>
  </section>
}

function OwnerMenus({ restaurant }: { restaurant: Restaurant }) {
  const menus = useAsync(() => managementApi.menus(restaurant.id), [restaurant.id])
  const [target, setTarget] = useState<Id | 'new' | null>(null)
  const selected = target === 'new' ? null : menus.data?.find((menu) => menu.id === target)

  return (
    <div className="manage-layout">
      <div className="panel table-panel">
        <div className="mini-head">
          <div>
            <h2>{restaurant.name} 메뉴</h2>
            <Link to={`/restaurants/${restaurant.id}`}>손님 화면 보기 →</Link>
          </div>
          <button className="btn small ink" onClick={() => setTarget('new')}>메뉴 추가</button>
        </div>
        {menus.error && <p role="alert">{menus.error.message}{' '}<button className="text-btn" onClick={menus.reload}>다시 시도</button></p>}
        {!menus.data && !menus.error && <Loading />}
        {menus.data?.length === 0 && <p>등록된 메뉴가 없어요.</p>}
        {menus.data?.map((menu) => (
          <div className="menu-row" key={menu.id}>
            {menu.image && <img src={menu.image} alt={menu.name} />}
            <div className="row-info">
              <h3>{menu.name}</h3>
              <p>{money(menu.priceKrw)} · {managedStatuses.find(([value]) => value === menu.saleStatus)?.[1]}
                {menu.soldOutDates.includes(todayKst()) && ' · 오늘 품절'}</p>
              <small>가격 확인일 {dotDate(menu.priceVerifiedAt)}</small>
            </div>
            <button className="btn outline" onClick={() => setTarget(menu.id)}>수정</button>
          </div>
        ))}
      </div>
      {(target === 'new' || selected) && (
        <MenuEditor key={selected ? `${selected.id}:${selected.updatedAt}` : 'new'} restaurantId={restaurant.id}
          menu={selected ?? null} onCancel={() => setTarget(null)} onSaved={() => { setTarget(null); menus.reload() }} />
      )}
    </div>
  )
}

function MenuEditor({ restaurantId, menu, onCancel, onSaved }: { restaurantId: Id; menu: Menu | null; onCancel: () => void; onSaved: () => void }) {
  const [name, setName] = useState(menu?.name ?? '')
  const [price, setPrice] = useState(menu?.priceKrw?.toString() ?? '')
  const [status, setStatus] = useState<typeof managedStatuses[number][0]>(
    menu?.saleStatus ?? 'on_sale',
  )
  const [category, setCategory] = useState<typeof menuCategories[number][0]>('OTHER')
  const [typeId, setTypeId] = useState(menu?.menuTypeId ?? null)
  const [portion, setPortion] = useState(menu?.portion ?? '')
  const [levels, setLevels] = useState({
    spiciness: menu?.spiciness ?? null, saltiness: menu?.saltiness ?? null, oiliness: menu?.oiliness ?? null,
  })
  const [options, setOptions] = useState({ solo_order: menu?.soloOrder ?? null, small_portion: menu?.smallPortion ?? null })
  const [components, setComponents] = useState(menu?.components?.join('\n') ?? '')
  const [seasonStart, setSeasonStart] = useState(menu?.seasonStart ?? '')
  const [seasonEnd, setSeasonEnd] = useState(menu?.seasonEnd ?? '')
  const seasonal = status === 'seasonal'
  const canSell = status === 'on_sale' || seasonal
  const [photos, setPhotos] = useState<ReviewPhoto[]>(menu?.catalogPhoto ? [menu.catalogPhoto] : [])
  const [photoChanged, setPhotoChanged] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [soldout, setSoldout] = useState(() => menu?.soldOutDates.includes(todayKst()) ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()
  const history = useAsync(() => menu ? managementApi.history(menu.id) : Promise.resolve([]), [menu?.id])
  const types = useAsync(api.listMenuTypes, [])

  async function submit() {
    if (busy || uploading || !price || !name.trim()) return
    setBusy(true)
    setError('')
    try {
      await managementApi.save(restaurantId, menu, {
        name: name.trim(), price_krw: Number(price), sale_status: status,
        soldout_today: canSell && soldout, cuisine_category: menu ? undefined : category,
        menu_type_id: typeId, portion: portion.trim() || null,
        photo_id: photoChanged ? photos[0]?.id ?? null : undefined,
        details: {
          ...levels, ...options, components: components.split('\n').map((item) => item.trim()).filter(Boolean),
          season_start: seasonal ? seasonStart : null, season_end: seasonal ? seasonEnd : null,
        },
      })
      toast(menu ? '변경 내용을 저장했어요.' : '메뉴를 추가했어요.')
      onSaved()
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel">
      <h2>{menu ? '메뉴 수정' : '메뉴 추가'}</h2>
      <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
        <div className="field"><label htmlFor="manage-name">메뉴 이름</label>
          <input id="manage-name" maxLength={160} value={name} onChange={(event) => setName(event.target.value)} required /></div>
        <div className="field"><label htmlFor="manage-price">가격 (원)</label>
          <input id="manage-price" type="number" min={0} step={1} max={2147483647} value={price} onChange={(event) => setPrice(event.target.value)} required /></div>
        <div className="field"><label htmlFor="manage-sale">판매 상태</label>
          <select id="manage-sale" value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
            {managedStatuses.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        {seasonal && <div className="optional-scores">
          <label>시즌 시작일 <input type="date" required value={seasonStart} max={seasonEnd || undefined}
            onChange={(event) => setSeasonStart(event.target.value)} /></label>
          <label>시즌 종료일 <input type="date" required value={seasonEnd} min={seasonStart || undefined}
            onChange={(event) => setSeasonEnd(event.target.value)} /></label>
        </div>}
        {!menu && <div className="field"><label htmlFor="manage-category">음식 분류</label>
          <select id="manage-category" value={category} onChange={(event) => setCategory(event.target.value as typeof category)}>
            {menuCategories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>}
        <div className="field"><label htmlFor="manage-menu-type">비교 메뉴 종류</label>
          <select id="manage-menu-type" disabled={!types.data || busy} value={typeId ?? ''}
            onChange={(event) => setTypeId(event.target.value ? Number(event.target.value) : null)}>
            <option value="">미분류</option>
            {!types.data && typeId !== null && <option value={typeId}>현재 분류</option>}
            {types.data?.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
          </select>
          {types.error && <p role="alert">{types.error.message}</p>}
        </div>
        <div className="field"><label htmlFor="manage-portion">제공량</label>
          <input id="manage-portion" maxLength={80} value={portion} onChange={(event) => setPortion(event.target.value)} placeholder="예: 2인분" />
        </div>
        <div className="optional-scores">
          {([['spiciness', '맵기'], ['saltiness', '간'], ['oiliness', '기름짐']] as const).map(([key, label]) =>
            <label key={key}>{label}
              <select value={levels[key] ?? ''} onChange={(event) =>
                setLevels({ ...levels, [key]: event.target.value === '' ? null : Number(event.target.value) })}>
                <option value="">정보 없음</option>
                {['없음', '약함', '보통', '강함'].map((item, value) => <option key={value} value={value}>{item}</option>)}
              </select>
            </label>)}
        </div>
        <div className="optional-scores">
          {([['solo_order', '1인 주문'], ['small_portion', '소량 주문']] as const).map(([key, label]) =>
            <label key={key}>{label}
              <select value={options[key] == null ? '' : String(options[key])} onChange={(event) =>
                setOptions({ ...options, [key]: event.target.value === '' ? null : event.target.value === 'true' })}>
                <option value="">정보 없음</option><option value="true">가능</option><option value="false">불가</option>
              </select>
            </label>)}
        </div>
        <div className="field"><label htmlFor="manage-components">세트 구성품</label>
          <textarea id="manage-components" maxLength={1514} value={components} onChange={(event) => setComponents(event.target.value)}
            placeholder="구성품을 한 줄에 하나씩 입력해 주세요." />
        </div>
        {hasLiveReviewMedia && <fieldset disabled={busy}>
          {photos.length === 0 && menu?.image && <div className="review-thumbs"><img src={menu.image} alt="기존 메뉴 사진" /></div>}
          <ReviewPhotoInput photos={photos} max={1} uploading={uploading} onUploading={setUploading}
            purpose={{ restaurantId, memberSubmission: false }} onChange={(value) => { setPhotos(value); setPhotoChanged(true) }} />
        </fieldset>}
        {canSell && <label className="checkline"><input type="checkbox" checked={soldout} onChange={(event) => setSoldout(event.target.checked)} />오늘 품절</label>}
        {error && <p role="alert">{error}</p>}
        <div className="form-actions">
          <button className="btn outline" type="button" disabled={busy || uploading} onClick={onCancel}>취소</button>
          <button className="btn" disabled={busy || uploading || !name.trim() || !price}>{busy ? '저장 중…' : '저장하기'}</button>
        </div>
      </form>
      {menu && <section>
        <h3>가격 변경 이력</h3>
        {history.error && <p role="alert">{history.error.message}</p>}
        {!history.error && !history.data && <Loading />}
        {history.data?.length === 0 && <p>변경 이력이 없어요.</p>}
        {history.data?.map((item, index) => (
          <p key={`${item.changed_at}:${index}`}>{money(item.old_price)} → {money(item.new_price)} · {dotDateTime(item.changed_at)} · {item.actor_name}</p>
        ))}
      </section>}
    </section>
  )
}
