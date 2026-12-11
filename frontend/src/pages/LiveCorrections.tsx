import { useState } from 'react'
import { Link } from 'react-router-dom'
import { correctionsApi, menuCorrectionFields, restaurantCorrectionFields, type CorrectionDecision, type CorrectionEntry, type CorrectionValue } from '../api/corrections'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { dotDateTime, money } from '../lib/format'
import { scheduleLabel } from '../lib/correction-schedule'
import { useAsync } from '../lib/useAsync'
import type { Id } from '../types'

const statuses = { pending: '검토 중', applied: '반영됨', rejected: '반려됨' }

export function MyCorrections() {
  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '내 리뷰', to: '/me/reviews' }, { label: '내 제보' }]} />
    <h1>내 제보</h1>
    <CorrectionList scope="mine" />
  </div>
}

export function AdminCorrections() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '신고 검토', to: '/admin' }, { label: '정정 제보 검토' }]} />
    <h1>정정 제보 검토</h1>
    <CorrectionList scope="admin" />
  </div>
}

export function CorrectionList({ scope, restaurantId }: { scope: 'mine' | 'owner' | 'admin'; restaurantId?: Id }) {
  const [page, setPage] = useState(1)
  const queue = useAsync(() => correctionsApi.list(scope, page, restaurantId), [scope, page, restaurantId])
  if (queue.error) return <ErrorBox error={queue.error} />
  if (!queue.data) return <Loading />
  const rows = queue.data.data
  return <div>
    {!rows.length && <p>이 페이지에 정정 제보가 없어요.</p>}
    {rows.map((row) => <CorrectionCard key={row.id} row={row} scope={scope} onDone={queue.reload} />)}
    {(page > 1 || rows.length >= 20) && <div className="form-actions">
      <button className="btn outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button>
      <span>{page}페이지</span>
      <button className="btn outline" disabled={rows.length < 20} onClick={() => setPage(page + 1)}>다음</button>
    </div>}
  </div>
}

function CorrectionCard({ row, scope, onDone }: { row: CorrectionEntry; scope: 'mine' | 'owner' | 'admin'; onDone: () => void }) {
  const [decision, setDecision] = useState<CorrectionDecision>('apply')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const showForm = row.state === 'pending' && (scope === 'admin' || (scope === 'owner' && !row.needs_admin))
  const choices = row.menu_id ? menuCorrectionFields : restaurantCorrectionFields
  const label = choices.find(([key]) => key === row.field_name)?.[1] ?? row.field_name

  function displayValue(value: CorrectionValue) {
    if (value == null) return '등록값 없음'
    if (typeof value === 'object') return scheduleLabel(value)
    if (row.field_name === 'price_krw' && typeof value === 'number') return money(value)
    if (row.field_name === 'walk_minutes') return `${value}분`
    if (row.field_name === 'sale_status') return value === 'on_sale' ? '판매 중' : value === 'unreleased' ? '출시 전' : '판매 종료'
    return value
  }

  async function resolve() {
    if (!reason.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await correctionsApi.resolve(row.id, decision, reason.trim(), row.current_value)
      toast('정정 제보를 처리했어요.')
      onDone()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <article className="panel">
    <div className="mini-head">
      <h2><Link to={row.menu_id ? `/menus/${row.menu_id}` : `/restaurants/${row.restaurant_id}`}>
        {row.restaurant_name}{row.menu_name && ` · ${row.menu_name}`}
      </Link></h2>
      <span className="tag gray">{row.needs_admin ? '운영팀 검토 중' : statuses[row.state]}</span>
    </div>
    <dl className="info-grid">
      <dt>{label} · 접수 당시</dt><dd>{displayValue(row.original_value)}</dd>
      {scope !== 'mine' && JSON.stringify(row.current_value) !== JSON.stringify(row.original_value) && <>
        <dt>현재 등록값</dt><dd>{displayValue(row.current_value)}</dd>
      </>}
      <dt>제보 내용</dt><dd>{displayValue(row.proposed_value)}</dd>
      <dt>접수</dt><dd>{dotDateTime(row.created_at)}</dd>
      {row.state === 'pending' && !row.needs_admin && <><dt>가게 처리 기한</dt><dd>{dotDateTime(row.due_at)}</dd></>}
      {row.escalation_reason && <><dt>운영팀 검토 사유</dt><dd>{row.escalation_reason}</dd></>}
      {row.decision_reason && <><dt>처리 사유</dt><dd>{row.decision_reason}</dd></>}
    </dl>
    <div className="review-thumbs">
      {row.photo_assets.filter(({ url }) => url).map(({ id, url }) =>
        <a href={url} key={id} target="_blank" rel="noreferrer"><img src={url} alt="정정 제보 근거 사진 열기" /></a>)}
    </div>
    {showForm && <form onSubmit={(event) => { event.preventDefault(); void resolve() }}>
      <div className="field"><label htmlFor={`correction-decision-${row.id}`}>처리 방식</label>
        <select id={`correction-decision-${row.id}`} value={decision} onChange={(event) => setDecision(event.target.value as CorrectionDecision)}>
          <option value="apply">반영</option><option value="reject">반려</option>
          {scope === 'owner' && <option value="escalate">운영팀에 검토 요청</option>}
        </select>
      </div>
      <div className="field"><label htmlFor={`correction-reason-${row.id}`}>처리 사유</label>
        <textarea id={`correction-reason-${row.id}`} required maxLength={500} value={reason}
          onChange={(event) => setReason(event.target.value)} />
      </div>
      {error && <p role="alert">{error}</p>}
      <button className="btn" disabled={busy || !reason.trim()}>저장</button>
    </form>}
  </article>
}
