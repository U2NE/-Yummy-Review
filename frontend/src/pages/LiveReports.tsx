import { useState } from 'react'
import { Link } from 'react-router-dom'
import { hasLiveManagement } from '../api/management'
import { hasLiveReviewMedia } from '../api/reviews'
import { moderationActions, moderationApi, reportReasons, type Action, type ReportPriority, type ReportStatus } from '../api/moderation'
import { ReviewItem } from '../components/ReviewItem'
import { ReviewRevisionList } from '../components/ReviewRevisionList'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'

const reasons = new Map(reportReasons)
const actions = new Map(moderationActions)
type ReportTarget = 'review' | 'reply'

function ReportTabs({ target, onChange }: { target: ReportTarget; onChange: (value: ReportTarget) => void }) {
  return <div className="tabbar" aria-label="신고 대상">
    <button className={target === 'review' ? 'active' : ''} onClick={() => onChange('review')}>리뷰 신고</button>
    <button className={target === 'reply' ? 'active' : ''} onClick={() => onChange('reply')}>답글 신고</button>
  </div>
}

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
  const [target, setTarget] = useState<ReportTarget>('review')
  const [page, setPage] = useState(1)
  const reports = useAsync(() => moderationApi.mine(page, target), [page, target])
  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: '내 신고' }]} />
      <h1>내 신고</h1>
      <ReportTabs target={target} onChange={(value) => { setTarget(value); setPage(1) }} />
      {reports.error ? <ErrorBox error={reports.error} /> : !reports.data ? <Loading /> : (
        <div className="panel">
          {!reports.data.length && <p>이 페이지에 신고가 없어요.</p>}
          {reports.data.map((row) => <p key={row.id}>
            <b>{reasons.get(row.reason_code)}</b> · {dotDateTime(row.created_at)} · {row.outcome ? actions.get(row.outcome) : '접수됨'}
            {row.outcome_reason && <><br />처리 사유 · {row.outcome_reason}</>}
            {target === 'review' && (row.outcome === 'hide' || row.outcome === 'remove') &&
              <>{' '}<Link to={`/me/appeals?review=${row.review_id}`}>이의제기 →</Link></>}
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
  const [target, setTarget] = useState<ReportTarget>('review')
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<ReportStatus>('active')
  const [priority, setPriority] = useState<ReportPriority>('all')
  const queue = useAsync(() => moderationApi.queue(page, target, status, target === 'review' ? priority : 'all'), [page, target, status, priority])
  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: '신고 검토' }]} />
      <h1>신고 검토</h1>
      {hasLiveManagement && <div className="tagrow">
        <Link className="inline-link" to="/admin/restaurants">가게 직접 등록·수정 →</Link>
        <Link className="inline-link" to="/admin/service-seasons">학기·방학 운영 기간 →</Link>
        <Link className="inline-link" to="/admin/categories/menu-types">메뉴 종류 관리 →</Link>
        <Link className="inline-link" to="/admin/categories/locations">위치 분류 관리 →</Link>
        <Link className="inline-link" to="/admin/categories/foods">음식 분류 관리 →</Link>
        <Link className="inline-link" to="/admin/category-suggestions">분류 건의 검토 →</Link>
        <Link className="inline-link" to="/owner?tab=managers">가게 사장 계정 연결 →</Link>
        <Link className="inline-link" to="/admin/owner-requests">사장 연결 신청 검토 →</Link>
        {hasLiveReviewMedia && <Link className="inline-link" to="/admin/corrections">정정 제보 검토 →</Link>}
      </div>}
      <Link className="inline-link" to="/admin/restaurant-requests">가게 등록 요청 검토 →</Link>
      <Link className="inline-link" to="/admin/rating-holds">평점 집계 검토 →</Link>
      <Link className="inline-link" to="/admin/appeals">리뷰 이의제기 검토 →</Link>
      <Link className="inline-link" to="/admin/account-actions">회원 권한·정지 관리 →</Link>
      <Link className="inline-link" to="/admin/users">회원 검색과 열람 기록 →</Link>
      <Link className="inline-link" to="/admin/audit">운영 감사 기록 →</Link>
      {hasLiveManagement && <Link className="inline-link" to="/admin/merges">중복 가게·메뉴 병합 →</Link>}
      {hasLiveManagement && <Link className="inline-link" to="/admin/categories/tags">가게 태그 관리 →</Link>}
      <Link className="inline-link" to="/admin/stats">월별 신고 통계 →</Link>
      {hasLiveReviewMedia && <Link className="inline-link" to="/admin/menu-contributions">메뉴 등록 검토 →</Link>}
      <ReportTabs target={target} onChange={(value) => { setTarget(value); setPage(1) }} />
      <div className="form-actions">
        <label className="field">처리 상태
          <select value={status} onChange={(event) => { setStatus(event.target.value as ReportStatus); setPage(1) }}>
            <option value="active">미처리 전체</option><option value="pending">접수됨</option>
            <option value="reviewing">검토 중</option><option value="resolved">처리 완료</option>
          </select>
        </label>
        {target === 'review' && <label className="field">우선 검토
          <select value={priority} onChange={(event) => { setPriority(event.target.value as ReportPriority); setPage(1) }}>
            <option value="all">전체</option><option value="high">임시 숨김</option><option value="normal">일반</option>
          </select>
        </label>}
      </div>
      {queue.error ? <ErrorBox error={queue.error} /> : !queue.data ? <Loading /> : (
        <>
          {!queue.data.rows.length && <p>검색 조건에 맞는 신고가 없어요.</p>}
          {queue.data.rows.map((row) => <ReportedReview key={`${target}-${row.anchor_id}-${row.state}`}
            row={row} onDone={queue.reload} />)}
          <ReportPages page={page} setPage={setPage} last={page * queue.data.meta.page_size >= queue.data.meta.total} />
        </>
      )}
    </div>
  )
}

type QueuedReview = Awaited<ReturnType<typeof moderationApi.queue>>['rows'][number]

function ReportedReview({ row, onDone }: { row: QueuedReview; onDone: () => void }) {
  const [action, setAction] = useState<Action>('keep')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [showContext, setShowContext] = useState(false)
  const toast = useToast()
  const id = row.review.id
  const caseId = row.reply?.id ?? String(id)
  const resolved = row.state === 'resolved'

  async function start() {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await moderationApi.start(caseId, Boolean(row.reply))
      toast('검토를 시작했어요.')
      onDone()
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function submit() {
    if (busy || !reason.trim()) return
    setBusy(true)
    setError('')
    try {
      await moderationApi.resolve(caseId, resolved ? 'restore' : action, reason.trim(), Boolean(row.reply), row.anchor_id, row.restore_action_id)
      toast(resolved ? '리뷰 공개 상태를 복원했어요.' : '신고를 처리했어요.')
      onDone()
    } catch (error) {
      setError((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <article className="panel" style={{ marginTop: 16 }}>
      <h2>{row.reply ? '답글 신고' : '리뷰 신고'} {row.reports.length}건
        {!row.reply && row.review.moderationStatus === 'temp_hidden' && <span className="tag yellow">임시 숨김</span>}
        <span className="tag gray">{resolved ? '처리 완료' : row.state === 'reviewing' ? '검토 중' : '접수됨'}</span>
      </h2>
      <ReviewItem review={row.review} canReviewRating={row.review.status === 'public'} />
      {row.reply?.body && <blockquote className="notice">{row.reply.body}</blockquote>}
      {row.reports.map((report) => <p key={report.id}>{reasons.get(report.reason_code)} · {dotDateTime(report.created_at)}
        {report.outcome && ` · ${actions.get(report.outcome)}`}{report.detail && ` · ${report.detail}`}</p>)}
      {row.state === 'pending' && <button className="btn outline" type="button" disabled={busy} onClick={() => void start()}>검토 시작</button>}
      {!row.reply && <button className="btn outline" type="button" aria-expanded={showContext} onClick={() => setShowContext(!showContext)}>
        {showContext ? '신고 맥락 닫기' : '신고 맥락 보기'}
      </button>}
      {showContext && <ReportContext id={id} />}
      {(!resolved || row.restore_action_id) && <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
        {!resolved && <div className="field">
          <label htmlFor={`action-${caseId}`}>처리 방식</label>
          <select id={`action-${caseId}`} value={action} onChange={(event) => setAction(event.target.value as Action)}>
            {moderationActions.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </div>}
        <div className="field"><label htmlFor={`decision-${caseId}`}>{resolved ? '복원 사유' : '처리 사유'}</label>
          <textarea id={`decision-${caseId}`} value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} required />
        </div>
        <button className="btn" disabled={busy || !reason.trim()}>{busy ? '처리 중…' : resolved ? '리뷰 복원' : '신고 처리'}</button>
      </form>}
      {error && <p role="alert">{error}</p>}
    </article>
  )
}

function ReportContext({ id }: { id: number }) {
  const result = useAsync(() => moderationApi.detail(id), [id])
  if (result.error) return <ErrorBox error={result.error} />
  if (!result.data) return <Loading />
  const { restaurant_id: restaurantId, restaurant_name: restaurantName, menu_name: menuName,
    history, nearby, previous, reports } = result.data
  const processed = reports.filter((report) => report.outcome)
  return <section>
    <p><Link to={`/restaurants/${restaurantId}`}>{restaurantName}</Link>{menuName && ` · ${menuName}`}</p>
    <ReportedReviewHistory id={id} />
    <h3>같은 대상의 전후 공개 리뷰</h3>
    {!nearby.length && <p>전후 공개 리뷰가 없어요.</p>}
    {nearby.map((review) => <ReviewItem key={review.id} review={review} />)}
    <h3>작성자의 이전 공개 리뷰</h3>
    {!previous.length && <p>이전 공개 리뷰가 없어요.</p>}
    {previous.map((review) => <div key={review.id}>
      {review.reviewType === 'menu' ? <Link to={`/menus/${review.menuId}`}>리뷰 대상 메뉴 ↗</Link>
        : <Link to={`/restaurants/${review.restaurantId}`}>리뷰 대상 가게 ↗</Link>}
      <ReviewItem review={review} />
    </div>)}
    <h3>이전 신고</h3>
    {!processed.length && <p>처리 완료한 신고가 없어요.</p>}
    {processed.map((report) => <p key={report.id}>
      {reasons.get(report.reason_code)} · {dotDateTime(report.created_at)} · {report.outcome && actions.get(report.outcome)}
      {report.detail && ` · ${report.detail}`}
    </p>)}
    <h3>조치 이력</h3>
    {!history.length && <p>조치 이력이 없어요.</p>}
    {history.map((event, index) => <p key={`${event.created_at}:${index}`}>
      {event.action === 'temp_hide' ? '자동 임시 숨김' : event.action === 'restore' ? '공개 복원' : actions.get(event.action)} · {dotDateTime(event.created_at)}
      {event.actor_name && ` · ${event.actor_name}`}<br />{event.reason}
    </p>)}
  </section>
}

function ReportedReviewHistory({ id }: { id: number }) {
  const [page, setPage] = useState(1)
  const result = useAsync(() => moderationApi.revisions(id, page), [id, page])
  return <section>
    <h3>신고된 리뷰의 수정 이력</h3>
    {result.error ? <ErrorBox error={result.error} /> : !result.data ? <Loading /> :
      <ReviewRevisionList items={result.data.data} page={page} pageSize={result.data.meta.page_size}
        total={result.data.meta.total} onPage={setPage} />}
  </section>
}
