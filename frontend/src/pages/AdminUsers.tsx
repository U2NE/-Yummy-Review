import { useState } from 'react'
import { Link } from 'react-router-dom'
import { accountRequest } from '../api/reviews'
import { Dialog, ErrorBox, Loading } from '../components/feedback'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'

interface AccountRow {
  user_id: string
  nickname: string
  roles: ('member' | 'admin')[]
  writing_enabled: boolean
  withdrawn_at: string | null
}

interface AuditRow {
  id: string
  actor_id: string
  field: PrivateField
  reason: string
  created_at: string
}

interface Page<T> { data: T[]; meta: { total: number; page_size: number } }

const fields = {
  verification: '학교 인증 일시', school_email: '학교 이메일', real_name: '실명',
  student_no: '학번', department: '학과', contact: '연락처',
} as const
type PrivateField = keyof typeof fields

export default function AdminUsers() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <UserSearch />
}

function UserSearch() {
  const [search, setSearch] = useState('')
  const [q, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [selected, select] = useState<AccountRow | null>(null)
  const searchResult = useAsync(() => accountRequest<Page<AccountRow>>(
    `/admin/users?${new URLSearchParams({ q, page: String(page) })}`,
  ), [q, page])

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '운영 관리', to: '/admin' }, { label: '회원 검색' }]} />
    <h1>회원 검색</h1>
    <form className="panel" onSubmit={(event) => { event.preventDefault(); setPage(1); setQuery(search.trim()) }}>
      <label className="field">닉네임 또는 계정 ID
        <input value={search} onChange={(event) => setSearch(event.target.value)} maxLength={100} />
      </label>
      <button className="btn" type="submit">검색</button>
    </form>
    {searchResult.error ? <ErrorBox error={searchResult.error} /> : !searchResult.data ? <Loading /> : <>
      {!searchResult.data.data.length && <p>검색 조건에 맞는 회원이 없어요.</p>}
      {searchResult.data.data.map((user) => <article className="panel" key={user.user_id}>
        <h2>{user.nickname}</h2>
        <p><code>{user.user_id}</code></p>
        <p>{user.withdrawn_at ? `탈퇴 · ${dotDateTime(user.withdrawn_at)}` : (
          `${user.roles.includes('admin') ? '서비스 관리자' : '회원'} · ${user.writing_enabled ? '작성 가능' : '작성 제한'}`
        )}</p>
        {!user.withdrawn_at && <div className="form-actions">
          <Link className="btn outline" to={`/admin/account-actions?user=${encodeURIComponent(user.user_id)}`}>계정 조치</Link>
          <button className="btn outline" onClick={() => select(user)}>비공개 정보 열람</button>
        </div>}
      </article>)}
      <nav className="form-actions" aria-label="회원 검색 결과 페이지">
        <button className="btn outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page}페이지</span>
        <button className="btn outline" disabled={page * searchResult.data.meta.page_size >= searchResult.data.meta.total}
          onClick={() => setPage(page + 1)}>다음</button>
      </nav>
    </>}
    {selected && <MemberPrivate key={selected.user_id} user={selected} close={() => select(null)} />}
  </div>
}

function MemberPrivate({ user, close }: { user: AccountRow; close: () => void }) {
  const [field, setField] = useState<PrivateField>('verification')
  const [reason, setReason] = useState('')
  const [result, setResult] = useState<{ field: PrivateField; value: string | null } | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [busy, setBusy] = useState(false)
  const [auditPage, setAuditPage] = useState(1)
  const audit = useAsync(() => accountRequest<Page<AuditRow>>(`/admin/audit?${new URLSearchParams({
    resource_type: 'member_details', resource_id: user.user_id, page: String(auditPage), page_size: '5',
  })}`), [user.user_id, auditPage])

  async function read() {
    if (busy) return
    setError(null)
    setResult(null)
    setBusy(true)
    try {
      const { data } = await accountRequest<{ data: NonNullable<typeof result> }>(
        `/admin/users/${encodeURIComponent(user.user_id)}/private`, 'POST', { field, reason },
      )
      setResult(data)
      setReason('')
      setAuditPage(1)
      audit.reload()
    } catch (e) {
      setError(e as Error)
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open onClose={close}>
    <h2>{user.nickname} 회원 정보</h2>
    <p>업무에 필요한 항목을 하나씩 조회할 수 있어요. 조회한 항목과 업무 사유가 기록돼요.</p>
    <form onSubmit={(event) => { event.preventDefault(); void read() }}>
      <label className="field">조회 항목
        <select value={field} disabled={busy} onChange={(event) => { setField(event.target.value as PrivateField); setResult(null) }}>
          {Object.entries(fields).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </label>
      <label className="field">업무 사유
        <textarea value={reason} maxLength={500} disabled={busy} required onChange={(event) => setReason(event.target.value)} />
      </label>
      <button className="btn" disabled={busy || !reason.trim()}>조회</button>
    </form>
    {error && <p className="notice coral" role="alert">{error.message}</p>}
    {result && <p className="notice" role="status">{fields[result.field]} · {result.value
      ? result.field === 'verification' ? dotDateTime(result.value) : result.value
      : '등록된 정보 없음'}</p>}
    <h3>열람 기록</h3>
    {audit.error ? <p role="alert">{audit.error.message}</p> : !audit.data ? <p>불러오는 중…</p> : <>
      {!audit.data.data.length && <p>기록이 없어요.</p>}
      <ul>{audit.data.data.map((entry) => <li key={entry.id}>
        <p>{dotDateTime(entry.created_at)} · {fields[entry.field]}</p>
        <p>{entry.reason}</p>
        <p>열람자 {entry.actor_id}</p>
      </li>)}</ul>
      {(auditPage > 1 || audit.data.meta.total > audit.data.meta.page_size) && <div className="form-actions">
        <button className="btn outline" disabled={auditPage <= 1} onClick={() => setAuditPage(auditPage - 1)}>이전</button>
        <button className="btn outline" disabled={auditPage * audit.data.meta.page_size >= audit.data.meta.total} onClick={() => setAuditPage(auditPage + 1)}>다음</button>
      </div>}
    </>}
  </Dialog>
}
