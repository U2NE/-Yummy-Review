import { useState } from 'react'
import { Link } from 'react-router-dom'
import { categorySuggestionsApi, type CategorySuggestion, type SuggestionDecision } from '../api/category-suggestions'
import type { CategoryKind } from '../api/management'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'

const categories: Record<CategoryKind, string> = { locations: '위치 분류', foods: '음식 분류', menu_types: '메뉴 종류', tags: '가게 태그' }
const searchParams: Record<CategoryKind, string> = { locations: 'location', foods: 'food', menu_types: 'type', tags: 'tag' }
const statuses = { pending: '검토 중', applied: '반영됨', rejected: '반려됨' }

export function MyCategorySuggestions() {
  return <SuggestionList admin={false} />
}

export function AdminCategorySuggestions() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <SuggestionList admin />
}

function SuggestionList({ admin }: { admin: boolean }) {
  const [page, setPage] = useState(1)
  const suggestions = useAsync(() => categorySuggestionsApi.list(admin, page), [admin, page])
  const title = admin ? '분류 건의 검토' : '내 분류 건의'
  const result = suggestions.data
  return <div className="wrap page">
    <Breadcrumbs items={[{ label: admin ? '신고 검토' : '내 리뷰', to: admin ? '/admin' : '/me/reviews' }, { label: title }]} />
    <h1>{title}</h1>
    {!admin && <SuggestionForm onDone={() => { setPage(1); suggestions.reload() }} />}
    {suggestions.error ? <ErrorBox error={suggestions.error} /> : !result ? <Loading /> : <>
      {!result.data.length && <p>{admin ? '검토할 건의가 없어요.' : '보낸 건의가 없어요.'}</p>}
      {result.data.map((row) => <article className="panel" key={row.id}>
        <div className="mini-head"><h2>{row.name}</h2><span className="tag gray">{statuses[row.state]}</span></div>
        <p>{categories[row.kind]} · {dotDateTime(row.created_at)}</p>
        {row.reason && <p>처리 사유 · {row.reason}</p>}
        {row.category_id && <Link to={`/search?${searchParams[row.kind]}=${row.category_id}`}>반영된 분류로 검색 →</Link>}
        {admin && <ResolveSuggestion row={row} onDone={() => {
          if (page > 1 && result.data.length === 1) setPage(page - 1)
          else suggestions.reload()
        }} />}
      </article>)}
      {(page > 1 || result.meta.total > result.meta.page_size) && <nav aria-label="분류 건의 목록 페이지" className="form-actions">
        <button className="btn outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page}페이지</span>
        <button className="btn outline" disabled={page * result.meta.page_size >= result.meta.total}
          onClick={() => setPage(page + 1)}>다음</button>
      </nav>}
    </>}
  </div>
}

function SuggestionForm({ onDone }: { onDone: () => void }) {
  const [kind, setKind] = useState<CategoryKind>('foods')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  async function submit() {
    if (!name.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await categorySuggestionsApi.submit(kind, name.trim())
      setName('')
      toast('분류 건의를 접수했어요.')
      onDone()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <section className="panel">
    <h2>새 분류 건의</h2>
    <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <label className="field">항목
        <select value={kind} disabled={busy} onChange={(event) => setKind(event.target.value as CategoryKind)}>
          {Object.entries(categories).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
        </select>
      </label>
      <label className="field">분류 이름
        <input value={name} maxLength={60} required disabled={busy} onChange={(event) => setName(event.target.value)} />
      </label>
      {error && <p role="alert">{error}</p>}
      <button className="btn" disabled={busy || !name.trim()}>건의 보내기</button>
    </form>
  </section>
}

function ResolveSuggestion({ row, onDone }: { row: CategorySuggestion; onDone: () => void }) {
  const [decision, setDecision] = useState<SuggestionDecision>('apply')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  async function submit() {
    if (!reason.trim() || busy) return
    setBusy(true)
    setError('')
    try {
      await categorySuggestionsApi.resolve(row.id, decision, reason.trim())
      toast('분류 건의를 처리했어요.')
      onDone()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
    <label className="field">처리 방식
      <select value={decision} disabled={busy} onChange={(event) => setDecision(event.target.value as SuggestionDecision)}>
        <option value="apply">반영</option><option value="reject">반려</option>
      </select>
    </label>
    <label className="field">처리 사유
      <textarea value={reason} maxLength={500} required disabled={busy} onChange={(event) => setReason(event.target.value)} />
    </label>
    {error && <p role="alert">{error}</p>}
    <button className="btn" disabled={busy || !reason.trim()}>처리 저장</button>
  </form>
}
