import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { api } from '../api'
import { menuCategories } from '../api/management'
import { menuContributionsApi } from '../api/menu-contributions'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { ReviewPhotoInput } from '../components/ReviewPhotoInput'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { dotDateTime, money } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import type { Id, ReviewPhoto } from '../types'

const normalize = (value: string) => value.toLocaleLowerCase('ko').replace(/\s+/g, '')

export function MenuContribution() {
  const [params] = useSearchParams()
  const initial = Number(params.get('restaurant'))
  const restaurants = useAsync(() => api.listRestaurants({ sort: 'name' }), [])
  const [restaurant, setRestaurant] = useState<Id | null>(Number.isSafeInteger(initial) && initial > 0 ? initial : null)
  const validRestaurant = restaurants.data?.some(({ restaurant: item }) => item.id === restaurant) ? restaurant : null
  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '리뷰 작성', to: '/write' }, { label: '새 메뉴 추가' }]} />
    <h1>새 메뉴 추가</h1>
    {restaurants.error ? <ErrorBox error={restaurants.error} /> : !restaurants.data ? <Loading /> : <div className="panel">
      <div className="field"><label htmlFor="contribution-restaurant">가게</label>
        <select id="contribution-restaurant" value={validRestaurant ?? ''} onChange={(event) =>
          setRestaurant(event.target.value ? Number(event.target.value) : null)}>
          <option value="">가게 선택</option>
          {restaurants.data.map(({ restaurant: item }) => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </div>
      {validRestaurant !== null && <ContributionForm key={validRestaurant} restaurantId={validRestaurant} />}
    </div>}
  </div>
}

function ContributionForm({ restaurantId }: { restaurantId: Id }) {
  const active = useAsync(() => api.listRestaurantMenus(restaurantId), [restaurantId])
  const archive = useAsync(() => api.listRestaurantMenus(restaurantId, true), [restaurantId])
  const [name, setName] = useState('')
  const [price, setPrice] = useState('')
  const [category, setCategory] = useState('OTHER')
  const [confirmed, setConfirmed] = useState(false)
  const [photos, setPhotos] = useState<ReviewPhoto[]>([])
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const needle = normalize(name)
  const existing = [...(active.data ?? []), ...(archive.data ?? [])]
  const exact = existing.some(({ menu }) => normalize(menu.name) === needle)
  const similar = needle ? existing.filter(({ menu }) => {
    const key = normalize(menu.name)
    return key.includes(needle) || needle.includes(key)
  }).slice(0, 6) : []
  const ready = Boolean(active.data && archive.data && needle && !exact && confirmed && price && photos[0])

  async function submit() {
    if (!ready || uploading || busy) return
    setBusy(true)
    setError('')
    try {
      const created = await menuContributionsApi.submit(restaurantId, name.trim(), Number(price), category, photos[0].id)
      navigate(`/write/${created.id}`)
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
    <fieldset disabled={busy}>
      <div className="field"><label htmlFor="contribution-name">메뉴 이름</label>
        <input id="contribution-name" required maxLength={100} value={name} onChange={(event) => {
          setName(event.target.value); setConfirmed(false)
        }} />
      </div>
      {active.error || archive.error ? <ErrorBox error={(active.error ?? archive.error)!} />
        : !active.data || !archive.data ? <Loading /> : needle && <div>
          <h2>비슷한 메뉴</h2>
          {similar.length === 0 && <p>같은 가게에서 비슷한 이름을 찾지 못했어요.</p>}
          {similar.map(({ menu }) => <p key={menu.id}>
            <Link to={menu.saleStatus === 'discontinued' ? `/menus/${menu.id}` : `/write/${menu.id}`}>
              {menu.name} · {money(menu.priceKrw)} {menu.saleStatus === 'discontinued' ? '· 판매 종료' : '· 리뷰 쓰기 →'}
            </Link>
          </p>)}
          {!exact && <label className="checkline">
            <input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            목록을 확인했고 새 메뉴를 추가할게요.
          </label>}
        </div>}
      {confirmed && !exact && <>
        <div className="field"><label htmlFor="contribution-price">가격 (원)</label>
          <input id="contribution-price" required type="number" min={0} step={1} max={2147483647} value={price}
            onChange={(event) => setPrice(event.target.value)} />
        </div>
        <div className="field"><label htmlFor="contribution-category">음식 분류</label>
          <select id="contribution-category" value={category} onChange={(event) => setCategory(event.target.value)}>
            {menuCategories.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <ReviewPhotoInput photos={photos} max={1} uploading={uploading} purpose={{ restaurantId, memberSubmission: true }}
          onUploading={setUploading} onChange={setPhotos} />
        <p>추가한 메뉴는 운영팀이 확인할 때까지 확인 전으로 표시돼요.</p>
      </>}
    </fieldset>
    {error && <p role="alert">{error}</p>}
    <button className="btn" disabled={!ready || uploading || busy}>메뉴 추가 후 리뷰 쓰기</button>
  </form>
}

export function AdminMenuContributions() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <MenuQueue />
}

function MenuQueue() {
  const [page, setPage] = useState(1)
  const pending = useAsync(() => menuContributionsApi.pending(page), [page])
  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '신고 검토', to: '/admin' }, { label: '메뉴 등록 검토' }]} />
    <h1>메뉴 등록 검토</h1>
    {pending.error ? <ErrorBox error={pending.error} /> : !pending.data ? <Loading /> : <>
      {pending.data.length === 0 && <p>검토를 기다리는 메뉴가 없어요.</p>}
      {pending.data.map((row) => <PendingMenu key={row.id} row={row} onDone={pending.reload} />)}
      {(page > 1 || pending.data.length >= 20) && <div className="form-actions">
        <button className="btn outline" disabled={page < 2} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page}페이지</span>
        <button className="btn outline" disabled={pending.data.length < 20} onClick={() => setPage(page + 1)}>다음</button>
      </div>}
    </>}
  </div>
}

function PendingMenu({ row, onDone }: { row: Awaited<ReturnType<typeof menuContributionsApi.pending>>[number]; onDone: () => void }) {
  const [reason, setReason] = useState('')
  const [approve, setApprove] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  async function decide() {
    if (busy || !reason.trim()) return
    setBusy(true)
    setError('')
    try {
      await menuContributionsApi.decide(row.id, approve, reason.trim(), row.updated_at)
      toast(approve ? '메뉴 등록을 승인했어요.' : '메뉴 등록을 반려했어요.')
      onDone()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <article className="panel">
    <h2><Link to={`/menus/${row.id}`}>{row.name}</Link></h2>
    <p>{row.restaurant_name} · {money(row.price_krw)} · {dotDateTime(row.created_at)}</p>
    <div className="review-thumbs">{row.photo_assets.filter(({ url }) => url)
      .map(({ id, url }) => <a key={id} href={url} target="_blank" rel="noreferrer"><img src={url} alt="메뉴 등록 사진" /></a>)}</div>
    <form onSubmit={(event) => { event.preventDefault(); void decide() }}>
      <div className="field"><label htmlFor={`menu-approval-${row.id}`}>처리 방식</label>
        <select id={`menu-approval-${row.id}`} value={String(approve)} onChange={(event) => setApprove(event.target.value === 'true')}>
          <option value="true">승인</option><option value="false">반려</option>
        </select>
      </div>
      <div className="field"><label htmlFor={`menu-approval-reason-${row.id}`}>처리 사유</label>
        <textarea id={`menu-approval-reason-${row.id}`} value={reason} required maxLength={500}
          onChange={(event) => setReason(event.target.value)} />
      </div>
      {error && <p role="alert">{error}</p>}
      <button className="btn" disabled={busy || !reason.trim()}>저장</button>
    </form>
  </article>
}
