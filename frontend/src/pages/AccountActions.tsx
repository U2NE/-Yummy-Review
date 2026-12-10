import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { accountActionsApi, type AccountAction, type AccountActionEntry } from '../api/account-actions'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'

const actions: Record<AccountAction, string> = {
  suspend: '작성 권한 정지', restore: '정지 해제', grant_admin: '서비스 관리자 권한 부여', revoke_admin: '서비스 관리자 권한 회수',
}

export function AdminAccountActions() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <AccountActionList admin />
}

export function MyAccountActions() {
  return <AccountActionList admin={false} />
}

function AccountActionList({ admin }: { admin: boolean }) {
  const [page, setPage] = useState(1)
  const result = useAsync(() => accountActionsApi.list(admin, page), [admin, page])
  const { member } = useAccount()
  const title = admin ? '회원 권한·정지 관리' : '내 계정 조치'

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: admin ? '신고 검토' : '내 리뷰', to: admin ? '/admin' : '/me/reviews' }, { label: title }]} />
    <h1>{title}</h1>
    <Link className="inline-link" to={admin ? '/admin/account-appeals' : '/me/account-appeals'}>
      {admin ? '계정 정지 이의제기 검토 →' : '내 계정 정지 이의제기 →'}
    </Link>
    {admin && <AccountActionForm onDone={() => { setPage(1); result.reload() }} />}
    {!admin && member?.writing_suspended && <p className="notice">운영팀의 결정으로 작성 권한이 정지됐어요.</p>}
    {result.error ? <ErrorBox error={result.error} /> : !result.data ? <Loading /> : <>
      {result.data.data.length === 0 && <p>계정 조치 내역이 없어요.</p>}
      {result.data.data.map((entry) => <article className="panel" key={entry.id}>
        <div className="mini-head">
          <h2>{actions[entry.action]}</h2>
          <span className="tag gray">{entry.executed_at ? '처리됨' : `승인 ${entry.approvals}/2`}</span>
        </div>
        {admin && <p>{entry.nickname} · <code>{entry.target_id}</code></p>}
        <p>{entry.reason}</p>
        <p>{dotDateTime(entry.executed_at ?? entry.created_at)}</p>
        {!admin && entry.active_suspension && <Link className="inline-link" to={`/me/account-appeals?action=${entry.id}`}>이 정지에 이의제기 →</Link>}
        {admin && !entry.executed_at && member?.user_id !== entry.target_id && (
          <ApproveAction entry={entry} onDone={result.reload} />
        )}
      </article>)}
      {(page > 1 || result.data.meta.total > result.data.meta.page_size) && <nav className="form-actions" aria-label="계정 조치 목록 페이지">
        <button className="btn outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page}페이지</span>
        <button className="btn outline" disabled={page * result.data.meta.page_size >= result.data.meta.total}
          onClick={() => setPage(page + 1)}>다음</button>
      </nav>}
    </>}
  </div>
}

function AccountActionForm({ onDone }: { onDone: () => void }) {
  const [params] = useSearchParams()
  const [user, setUser] = useState(params.get('user') ?? '')
  const [action, setAction] = useState<AccountAction>('suspend')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  async function submit() {
    if (!user.trim() || !reason.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await accountActionsApi.change(user.trim(), action, reason.trim())
      setReason('')
      toast(action === 'suspend' ? '정지 요청을 등록했어요.' : '계정 조치를 기록했어요.')
      onDone()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <form className="panel" onSubmit={(event) => { event.preventDefault(); void submit() }}>
    <h2>계정 조치 등록</h2>
    <label className="field">대상 계정 ID
      <input required value={user} maxLength={36} disabled={busy} onChange={(event) => setUser(event.target.value)} />
    </label>
    <label className="field">조치
      <select value={action} disabled={busy} onChange={(event) => setAction(event.target.value as AccountAction)}>
        {Object.entries(actions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>
    {action === 'suspend' && <p>현재 권한이 유효한 관리자 두 명의 승인이 있어야 정지됩니다.</p>}
    <label className="field">처리 사유
      <textarea required maxLength={500} value={reason} disabled={busy} onChange={(event) => setReason(event.target.value)} />
    </label>
    {error && <p role="alert">{error}</p>}
    <button className="btn" disabled={busy || !user.trim() || !reason.trim()}>
      {action === 'suspend' ? '정지 요청 등록' : '조치 적용'}
    </button>
  </form>
}

function ApproveAction({ entry, onDone }: { entry: AccountActionEntry; onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  async function approve() {
    if (busy || entry.approved_by_me) return
    setBusy(true)
    setError('')
    try {
      const { data } = await accountActionsApi.approve(entry.id)
      toast(data.executed_at ? '작성 권한을 정지했어요.' : '승인을 기록했어요.')
      onDone()
    } catch (problem) {
      setError((problem as Error).message)
      onDone()
    } finally {
      setBusy(false)
    }
  }

  return <div>
    {error && <p role="alert">{error}</p>}
    <button className="btn" type="button" disabled={busy || entry.approved_by_me} onClick={() => void approve()}>
      {entry.approved_by_me ? '이미 승인함' : '정지 승인'}
    </button>
  </div>
}
