import { useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { hasLiveManagement, menuCategories } from '../api/management'
import { restaurantRequestsApi, type RestaurantRequest } from '../api/restaurant-requests'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'

export function NewRestaurantRequest() {
  const categories = useAsync(() => Promise.all([api.listLocations(), api.listFoodCategories()]), [])
  const [cafeteria, setCafeteria] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const toast = useToast()

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = new FormData(event.currentTarget)
    const text = (name: string) => String(form.get(name) ?? '').trim()
    const selected = form.getAll('food').map(Number)
    const solo = text('solo')
    if (!selected.length || selected.length > 8) { setError('음식 분류를 1개부터 8개까지 골라 주세요.'); return }
    setBusy(true)
    setError('')
    try {
      await restaurantRequestsApi.submit({
        name: text('name'), address: text('address'), location_category_id: Number(text('location')),
        walk_minutes: Number(text('walk')), food_category_ids: selected, phone: text('phone') || undefined,
        is_cafeteria: cafeteria, building: cafeteria ? text('building') || undefined : undefined,
        contractor: cafeteria ? text('contractor') || undefined : undefined,
        solo_friendly: solo === '' ? null : solo === 'yes',
      })
      toast('가게 등록 요청을 접수했어요.')
      navigate('/me/restaurant-requests')
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '새 가게 등록 요청' }]} />
    <h1>새 가게 등록 요청</h1>
    {categories.error ? <ErrorBox error={categories.error} /> : !categories.data ? <Loading /> : <form className="panel" onSubmit={submit}>
      <fieldset className="review-inputs" disabled={busy}>
        <div className="field"><label htmlFor="request-name">가게 이름</label><input id="request-name" name="name" required maxLength={160} /></div>
        <div className="field"><label htmlFor="request-address">주소</label><input id="request-address" name="address" required maxLength={300} /></div>
        <div className="field"><label htmlFor="request-location">위치 분류</label>
          <select id="request-location" name="location" required defaultValue="">
            <option value="" disabled>선택해 주세요</option>
            {categories.data[0].map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor="request-walk">단국대 정문에서 도보 (분)</label>
          <input id="request-walk" name="walk" type="number" min={0} max={2147483647} step={1} required />
        </div>
        <fieldset className="hours-fields"><legend>음식 분류 (1~8개)</legend>
          {categories.data[1].map((item) => <label className="checkline" key={item.id}>
            <input type="checkbox" name="food" value={item.id} />{item.name}</label>)}
        </fieldset>
        {hasLiveManagement && <Link className="inline-link" to="/me/category-suggestions">목록에 없는 분류 건의 →</Link>}
        <div className="field"><label htmlFor="request-phone">대표 전화 (선택)</label><input id="request-phone" name="phone" type="tel" maxLength={32} /></div>
        <div className="field"><label htmlFor="request-solo">혼자 방문하기</label>
          <select id="request-solo" name="solo" defaultValue=""><option value="">정보 없음</option><option value="yes">가능</option><option value="no">어려움</option></select>
        </div>
        <label className="checkline"><input type="checkbox" checked={cafeteria} onChange={(event) => setCafeteria(event.target.checked)} />교내 학식당</label>
        {cafeteria && <>
          <div className="field"><label htmlFor="request-building">건물 (선택)</label><input id="request-building" name="building" maxLength={160} /></div>
          <div className="field"><label htmlFor="request-contractor">운영 업체 (선택)</label><input id="request-contractor" name="contractor" maxLength={160} /></div>
        </>}
      </fieldset>
      {error && <p className="notice" role="alert">{error}</p>}
      <div className="form-actions"><Link className="btn outline" to="/">취소</Link><button className="btn" disabled={busy}>등록 요청 보내기</button></div>
    </form>}
  </div>
}

const status = { pending: '검토 대기', published: '공개됨', rejected: '반려됨' }
const cuisine = new Map<string, string>(menuCategories)

export function MyRestaurantRequests() {
  return <RestaurantRequestsList />
}

export function AdminRestaurantRequests() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <RestaurantRequestsList admin />
}

function RestaurantRequestsList({ admin = false }: { admin?: boolean }) {
  const [page, setPage] = useState(1)
  const requests = useAsync(() => restaurantRequestsApi.list(page, admin), [page, admin])
  const title = admin ? '가게 등록 요청 검토' : '내 가게 등록 요청'
  function onDecided() {
    if (page > 1 && requests.data?.data.length === 1) setPage(page - 1)
    else requests.reload()
  }

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: title }]} />
    <div className="mini-head"><h1>{title}</h1>
      {!admin && <Link className="btn outline" to="/restaurant-requests/new">새 가게 요청 ↗</Link>}
    </div>
    {requests.error ? <ErrorBox error={requests.error} /> : !requests.data ? <Loading /> : <div className="hours-editor">
      {requests.data.data.length === 0 && <p className="notice">{admin ? '검토할 요청이 없어요.' : '보낸 요청이 없어요.'}</p>}
      {requests.data.data.map((request) => <article className="panel" key={request.id}>
        <div className="mini-head"><h2>{request.name}</h2><span className="tag gray">{status[request.publication_status]}</span></div>
        <p>{request.address} · 정문에서 도보 {request.walk_minutes}분</p>
        <p>{request.location_label ?? request.region} · {(request.food_labels ?? request.food_codes.map((code) => cuisine.get(code) ?? code)).join(', ')}</p>
        {request.phone && <p>{request.phone}</p>}
        {request.is_cafeteria && <p>학식당 {[request.building, request.contractor].filter(Boolean).join(' · ')}</p>}
        <small>{dotDateTime(request.created_at)}</small>
        {request.reason && <p className="notice">{request.reason}</p>}
        {request.restaurant_id && <Link className="inline-link" to={`/restaurants/${request.restaurant_id}`}>공개된 가게 보기 ↗</Link>}
        {admin && <RequestDecision request={request} onDecided={onDecided} />}
      </article>)}
      {(page > 1 || requests.data.meta.total > requests.data.meta.page_size) && <div className="form-actions">
        <button className="btn outline" disabled={page === 1} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page}페이지</span>
        <button className="btn outline" disabled={page * requests.data.meta.page_size >= requests.data.meta.total}
          onClick={() => setPage(page + 1)}>다음</button>
      </div>}
    </div>}
  </div>
}

function RequestDecision({ request, onDecided }: { request: RestaurantRequest; onDecided: () => void }) {
  const [decision, setDecision] = useState<'approve' | 'reject'>('approve')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  async function submit() {
    if (busy || !reason.trim()) return
    setBusy(true)
    setError('')
    try {
      await restaurantRequestsApi.decide(request.id, decision, reason.trim())
      toast(decision === 'approve' ? '가게를 공개했어요.' : '요청을 반려했어요.')
      onDecided()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
    <div className="field"><label htmlFor={`request-decision-${request.id}`}>처리 결과</label>
      <select id={`request-decision-${request.id}`} value={decision} onChange={(event) => setDecision(event.target.value === 'reject' ? 'reject' : 'approve')}>
        <option value="approve">승인하고 공개</option><option value="reject">반려</option>
      </select>
    </div>
    <div className="field"><label htmlFor={`request-reason-${request.id}`}>요청자에게 보여줄 사유</label>
      <textarea id={`request-reason-${request.id}`} value={reason} maxLength={500} required onChange={(event) => setReason(event.target.value)} />
    </div>
    {error && <p className="notice" role="alert">{error}</p>}
    <button className="btn" disabled={busy || !reason.trim()}>처리 저장</button>
  </form>
}
