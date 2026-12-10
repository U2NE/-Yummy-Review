import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { appealsApi } from '../api/appeals'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { ReviewItem } from '../components/ReviewItem'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'

const statuses = { pending: '검토 중', accepted: '이의 인정', rejected: '기각' }

export function MyReviewAppeals() {
  return <AppealList admin={false} />
}

export function AdminReviewAppeals() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <AppealList admin />
}

function AppealList({ admin }: { admin: boolean }) {
  const [params] = useSearchParams()
  const [page, setPage] = useState(1)
  const appeals = useAsync(() => appealsApi.list(admin, page), [admin, page])
  const result = appeals.data
  const target = params.get('review') ?? ''
  const title = admin ? '리뷰 이의제기 검토' : '내 이의제기'

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: admin ? '신고 검토' : '내 리뷰', to: admin ? '/admin' : '/me/reviews' }, { label: title }]} />
    <h1>{title}</h1>
    {!admin && <AppealForm key={target} initialId={target} onDone={() => { setPage(1); appeals.reload() }} />}
    {appeals.error ? <ErrorBox error={appeals.error} /> : !result ? <Loading /> : <>
      {result.data.length === 0 && <p>{admin ? '검토할 이의제기가 없어요.' : '신청한 이의제기가 없어요.'}</p>}
      {result.data.map((row) => <article className="panel" key={row.id}>
        <div className="mini-head"><h2>리뷰 {row.review_id}</h2><span className="tag gray">{statuses[row.state]}</span></div>
        {row.review && <ReviewItem review={row.review} />}
        <dl className="info-grid">
          <dt>기존 조치</dt><dd>{row.action === 'hide' ? '숨김' : '운영 삭제'} · {dotDateTime(row.action_at)}</dd>
          <dt>조치 사유</dt><dd>{row.action_reason}</dd>
          <dt>이의제기</dt><dd>{row.reason}</dd>
          {row.decision_reason && <><dt>처리 사유</dt><dd>{row.decision_reason}</dd></>}
        </dl>
        {admin && <AppealForm initialId={row.id} resolve onDone={() => {
          if (page > 1 && result.data.length === 1) setPage(page - 1)
          else appeals.reload()
        }} />}
      </article>)}
      {(page > 1 || result.meta.total > result.meta.page_size) && <nav aria-label="이의제기 목록 페이지" className="form-actions">
        <button className="btn outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page}페이지</span>
        <button className="btn outline" disabled={page * result.meta.page_size >= result.meta.total}
          onClick={() => setPage(page + 1)}>다음</button>
      </nav>}
    </>}
  </div>
}

function AppealForm({ initialId, resolve = false, onDone, account = false }: {
  initialId: string; resolve?: boolean; onDone: () => void; account?: boolean
}) {
  const [id, setId] = useState(initialId)
  const [accept, setAccept] = useState(true)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()
  const ready = /^[1-9][0-9]*$/.test(id.trim()) && Boolean(reason.trim())

  async function submit() {
    if (!ready || busy) return
    setBusy(true)
    setError('')
    try {
      if (resolve) await (account ? appealsApi.resolveAccount : appealsApi.resolve)(id.trim(), accept, reason.trim())
      else await (account ? appealsApi.submitAccount : appealsApi.submit)(id.trim(), reason.trim())
      setReason('')
      toast(resolve ? '이의제기를 처리했어요.' : '이의제기를 접수했어요.')
      onDone()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <form className={resolve ? undefined : 'panel'} onSubmit={(event) => { event.preventDefault(); void submit() }}>
    {resolve ? <label className="field">처리 방식
      <select disabled={busy} value={String(accept)} onChange={(event) => setAccept(event.target.value === 'true')}>
        <option value="true">{account ? '이의 인정 및 정지 해제' : '이의 인정 및 숨김·삭제 해제'}</option><option value="false">기각</option>
      </select>
    </label> : <label className="field">{account ? '정지 조치 번호' : '조치를 받은 리뷰 번호'}
      <input required value={id} inputMode="numeric" disabled={busy} onChange={(event) => setId(event.target.value)} />
    </label>}
    <label className="field">{resolve ? '처리 사유' : '이의제기 사유'}
      <textarea value={reason} maxLength={500} required disabled={busy} onChange={(event) => setReason(event.target.value)} />
    </label>
    {error && <p role="alert">{error}</p>}
    <button className="btn" disabled={busy || !ready}>{resolve ? '처리 저장' : '이의제기 보내기'}</button>
  </form>
}

export function MyAccountAppeals() {
  return <AccountAppealList admin={false} />
}

export function AdminAccountAppeals() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <AccountAppealList admin />
}

function AccountAppealList({ admin }: { admin: boolean }) {
  const [params] = useSearchParams()
  const [page, setPage] = useState(1)
  const appeals = useAsync(() => appealsApi.accountList(admin, page), [admin, page])
  const result = appeals.data
  const action = params.get('action') ?? ''
  const title = admin ? '계정 정지 이의제기 검토' : '내 계정 정지 이의제기'
  return <div className="wrap page">
    <Breadcrumbs items={[{ label: admin ? '계정·권한 관리' : '내 계정 조치', to: admin ? '/admin/account-actions' : '/me/account-actions' }, { label: title }]} />
    <h1>{title}</h1>
    {!admin && action && <AppealForm key={action} initialId={action} account onDone={() => { setPage(1); appeals.reload() }} />}
    {appeals.error ? <ErrorBox error={appeals.error} /> : !result ? <Loading /> : <>
      {result.data.length === 0 && <p>{admin ? '검토할 이의제기가 없어요.' : '신청한 이의제기가 없어요.'}</p>}
      {result.data.map((row) => <article key={row.id} className="panel">
        <div className="mini-head"><h2>{admin ? row.nickname : '작성 권한 정지'}</h2><span className="tag gray">{statuses[row.state]}</span></div>
        <dl className="info-grid">
          <dt>정지 처리</dt><dd>{dotDateTime(row.action_at)} · {row.action_reason}</dd>
          <dt>이의제기</dt><dd>{row.reason}</dd>
          {row.decision_reason && <><dt>처리 사유</dt><dd>{row.decision_reason}</dd></>}
        </dl>
        {admin && <AppealForm initialId={row.id} account resolve onDone={() => {
          if (page > 1 && result.data.length === 1) setPage(page - 1)
          else appeals.reload()
        }} />}
      </article>)}
      {(page > 1 || result.meta.total > result.meta.page_size) && <nav aria-label="이의제기 목록 페이지" className="form-actions">
        <button className="btn outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page}페이지</span>
        <button className="btn outline" disabled={page * result.meta.page_size >= result.meta.total}
          onClick={() => setPage(page + 1)}>다음</button>
      </nav>}
    </>}
  </div>
}
