import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { ownerRequestsApi, type OwnerRequest } from '../api/owner-requests'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'

const status = { pending: '검토 중', approved: '연결됨', rejected: '반려됨' }

export function NewOwnerRequest() {
  const restaurantId = Number(useParams().id)
  const restaurant = useAsync(() => api.getRestaurant(restaurantId), [restaurantId])
  const { member } = useAccount()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const toast = useToast()
  if (restaurant.error) return <ErrorBox error={restaurant.error} />
  if (!restaurant.data) return <Loading />
  const r = restaurant.data.restaurant
  const alreadyOwns = member?.owner_restaurant_ids?.includes(r.id)

  async function submit() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await ownerRequestsApi.submit(r.id, note)
      toast('사장 계정 연결을 신청했어요.')
      navigate('/me/owner-requests')
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: r.name, to: `/restaurants/${r.id}` }, { label: '사장 계정 연결 신청' }]} />
    <h1>사장 계정 연결 신청</h1>
    <section className="panel">
      <h2>{r.name}</h2>
      <p>{r.address}</p>
      {r.phone && <p>등록된 대표 전화 {r.phone}</p>}
      {alreadyOwns ? <Link className="btn" to="/owner">가게 관리 열기 →</Link>
        : r.status === 'closed_permanently' ? <p>폐업 가게는 연결 신청을 받지 않아요.</p>
          : <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
            <p>운영팀이 가게의 대표 전화로 연락해 확인한 뒤 신청을 처리합니다.</p>
            <div className="field"><label htmlFor="owner-request-note">운영팀에 남길 메모 (선택)</label>
              <textarea id="owner-request-note" maxLength={500} value={note} disabled={busy}
                onChange={(event) => setNote(event.target.value)} />
              <small>통화 가능한 시간처럼 확인에 필요한 내용만 적어 주세요.</small>
            </div>
            {error && <p role="alert">{error}</p>}
            <button className="btn" disabled={busy}>{busy ? '신청 중…' : '연결 신청'}</button>
          </form>}
    </section>
  </div>
}

export function MyOwnerRequests() {
  return <OwnerRequestList admin={false} />
}

export function AdminOwnerRequests() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <OwnerRequestList admin />
}

function OwnerRequestList({ admin }: { admin: boolean }) {
  const [page, setPage] = useState(1)
  const requests = useAsync(() => ownerRequestsApi.list(admin, page), [admin, page])
  const title = admin ? '사장 계정 연결 신청 검토' : '내 사장 연결 신청'

  function refresh() {
    if (page > 1 && requests.data?.data.length === 1) setPage(page - 1)
    else requests.reload()
  }

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: admin ? '신고 검토' : '내 리뷰', to: admin ? '/admin' : '/me/reviews' }, { label: title }]} />
    <h1>{title}</h1>
    {requests.error ? <ErrorBox error={requests.error} /> : !requests.data ? <Loading /> : <>
      {requests.data.data.length === 0 && <p>{admin ? '검토할 신청이 없어요.' : '보낸 신청이 없어요.'}</p>}
      {requests.data.data.map((request) => <article className="panel" key={request.id}>
        <div className="mini-head">
          <h2><Link to={`/restaurants/${request.restaurant_id}`}>{request.restaurant_name}</Link></h2>
          <span className="tag gray">{status[request.state]}</span>
        </div>
        <p>{request.restaurant_address} · {dotDateTime(request.created_at)}</p>
        {request.note && <p>{request.note}</p>}
        {request.decision_reason && <p className="notice">처리 사유 · {request.decision_reason}</p>}
        {!admin && request.state === 'approved' && <Link className="btn outline" to="/owner" reloadDocument>가게 관리 열기 →</Link>}
        {admin && <DecideOwnerRequest request={request} onDone={refresh} />}
      </article>)}
      {(page > 1 || requests.data.meta.total > requests.data.meta.page_size) && <nav className="form-actions" aria-label="신청 목록 페이지">
        <button className="btn outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page}페이지</span>
        <button className="btn outline" disabled={page * requests.data.meta.page_size >= requests.data.meta.total}
          onClick={() => setPage(page + 1)}>다음</button>
      </nav>}
    </>}
  </div>
}

function DecideOwnerRequest({ request, onDone }: { request: OwnerRequest; onDone: () => void }) {
  const [approve, setApprove] = useState(request.has_applicant)
  const [phoneVerified, setPhoneVerified] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  async function submit() {
    if (!reason.trim() || busy || (approve && !phoneVerified)) return
    setBusy(true)
    setError('')
    try {
      await ownerRequestsApi.decide(request.id, approve, phoneVerified, reason)
      toast(approve ? '사장 계정을 연결했어요.' : '신청을 반려했어요.')
      onDone()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
    <div className="field"><label htmlFor={`owner-action-${request.id}`}>처리 방식</label>
      <select id={`owner-action-${request.id}`} value={String(approve)} disabled={busy}
        onChange={(event) => { setApprove(event.target.value === 'true'); setPhoneVerified(false) }}>
        {request.has_applicant && <option value="true">승인하고 사장 권한 연결</option>}
        <option value="false">반려</option>
      </select>
    </div>
    {approve && <>
      {request.restaurant_phone && <p>등록된 대표 전화 <a href={`tel:${request.restaurant_phone}`}>{request.restaurant_phone}</a></p>}
      <label className="checkline"><input type="checkbox" checked={phoneVerified} disabled={busy}
        onChange={(event) => setPhoneVerified(event.target.checked)} />가게 대표 전화로 직접 연락해 사장임을 확인했어요.</label>
    </>}
    <div className="field"><label htmlFor={`owner-reason-${request.id}`}>신청자에게 보여줄 사유</label>
      <textarea id={`owner-reason-${request.id}`} required value={reason} maxLength={500} disabled={busy}
        onChange={(event) => setReason(event.target.value)} />
    </div>
    {error && <p role="alert">{error}</p>}
    <button className="btn" disabled={busy || !reason.trim() || (approve && !phoneVerified)}>처리 저장</button>
  </form>
}
