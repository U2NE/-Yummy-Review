import { useState } from 'react'
import { Link } from 'react-router-dom'
import { hasLiveManagement } from '../api/management'
import { moderationActions, moderationApi, reportReasons, type Action } from '../api/moderation'
import { ReviewItem } from '../components/ReviewItem'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'

const reasons = new Map(reportReasons)
const actions = new Map(moderationActions)

function ReportPages({ page, setPage, last }: { page: number; setPage: (value: number) => void; last: boolean }) {
  if (page === 1 && last) return null
  return (
    <div className="form-actions">
      <button className="btn outline" disabled={page < 2} onClick={() => setPage(page - 1)}>이전</button>
      <span>{page}페이지</span>
      <button className="btn outline" disabled={last} onClick={() => setPage(page + 1)}>다음</button>
    </div>
  )
}

export function MyReports() {
  const [page, setPage] = useState(1)
  const reports = useAsync(() => moderationApi.mine(page), [page])
  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: '내 신고' }]} />
      <h1>내 신고</h1>
      {reports.error ? <ErrorBox error={reports.error} /> : !reports.data ? <Loading /> : (
        <div className="panel">
          {!reports.data.length && <p>이 페이지에 신고가 없어요.</p>}
          {reports.data.map((row) => <p key={row.id}>
            <b>{reasons.get(row.reason_code)}</b> · {dotDateTime(row.created_at)} · {row.outcome ? actions.get(row.outcome) : '접수됨'}
          </p>)}
          <ReportPages page={page} setPage={setPage} last={reports.data.length < 20} />
        </div>
      )}
    </div>
  )
}

export function LiveAdmin() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <ReportQueue />
}

function ReportQueue() {
  const [page, setPage] = useState(1)
  const queue = useAsync(() => moderationApi.queue(page), [page])
  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: '신고 검토' }]} />
      <h1>신고 검토</h1>
      {hasLiveManagement && <div className="tagrow">
        <Link className="inline-link" to="/admin/service-seasons">학기·방학 운영 기간 →</Link>
        <Link className="inline-link" to="/admin/categories/menu-types">메뉴 종류 관리 →</Link>
        <Link className="inline-link" to="/owner?tab=managers">가게 사장 계정 연결 →</Link>
      </div>}
      <Link className="inline-link" to="/admin/restaurant-requests">가게 등록 요청 검토 →</Link>
      {queue.error ? <ErrorBox error={queue.error} /> : !queue.data ? <Loading /> : (
        <>
          {!queue.data.length && <p>이 페이지에 미처리 신고가 없어요.</p>}
          {queue.data.map((row) => <ReportedReview key={row.review.id} row={row} onDone={queue.reload} />)}
          <ReportPages page={page} setPage={setPage} last={queue.data.length < 20} />
        </>
      )}
    </div>
  )
}

function ReportedReview({ row, onDone }: { row: Awaited<ReturnType<typeof moderationApi.queue>>[number]; onDone: () => void }) {
  const [action, setAction] = useState<Action>('keep')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()
  const id = row.review.id

  async function submit() {
    if (busy || !reason.trim()) return
    setBusy(true)
    setError('')
    try {
      await moderationApi.decide(id, action, reason.trim())
      toast('신고를 처리했어요.')
      onDone()
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="panel" style={{ marginTop: 16 }}>
      <h2>리뷰 신고 {row.reports.length}건 {row.review.moderationStatus === 'temp_hidden' && <span className="tag yellow">임시 숨김</span>}</h2>
      <ReviewItem review={row.review} />
      {row.reports.map((report) => <p key={report.id}>{reasons.get(report.reason_code)} · {dotDateTime(report.created_at)}{report.detail && ` · ${report.detail}`}</p>)}
      <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
        <div className="field">
          <label htmlFor={`action-${id}`}>처리 방식</label>
          <select id={`action-${id}`} value={action} onChange={(event) => setAction(event.target.value as Action)}>
            {moderationActions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>
        <div className="field"><label htmlFor={`decision-${id}`}>처리 사유</label>
          <textarea id={`decision-${id}`} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} required />
        </div>
        {error && <p role="alert">{error}</p>}
        <button className="btn" disabled={busy || !reason.trim()}>{busy ? '처리 중…' : '신고 처리'}</button>
      </form>
    </article>
  )
}
