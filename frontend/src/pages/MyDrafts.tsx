import { useState } from 'react'
import { Link } from 'react-router-dom'
import { reviewsApi } from '../api/reviews'
import { Breadcrumbs } from '../components/ui'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'

export default function MyDrafts() {
  const [page, setPage] = useState(1)
  const [busy, setBusy] = useState(false)
  const drafts = useAsync(() => reviewsApi.drafts(page), [page])
  const toast = useToast()

  async function remove(id: string) {
    if (busy || !window.confirm('이 초안을 삭제할까요?')) return
    setBusy(true)
    try {
      await reviewsApi.removeDraft(id)
      if (page > 1 && drafts.data?.data.length === 1) setPage(page - 1)
      else drafts.reload()
      toast('초안을 삭제했어요.')
    } catch (error) {
      toast((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '내 리뷰', to: '/me/reviews' }, { label: '임시 저장한 리뷰' }]} />
    <h1>임시 저장한 리뷰</h1>
    {drafts.error ? <ErrorBox error={drafts.error} /> : !drafts.data ? <Loading /> : <div className="panel">
      {drafts.data.data.length === 0 && <p>임시 저장한 리뷰가 없어요.</p>}
      {drafts.data.data.map((draft) => <div className="menu-row" key={draft.id}>
        <div className="row-info">
          <h3>{draft.menu_name ?? draft.restaurant_name}</h3>
          <p>{draft.menu_id ? draft.restaurant_name : '가게 리뷰'} · {dotDateTime(draft.updated_at)}</p>
          {draft.payload.comment && <p>{draft.payload.comment.length > 100 ? draft.payload.comment.slice(0, 100) + '…' : draft.payload.comment}</p>}
        </div>
        <Link className="btn outline" to={draft.menu_id ? `/write/${encodeURIComponent(draft.menu_id)}`
          : `/write/restaurant/${encodeURIComponent(draft.restaurant_id)}`}>이어쓰기 ↗</Link>
        <button className="text-btn" type="button" disabled={busy} onClick={() => void remove(draft.id)}>삭제</button>
      </div>)}
      {(page > 1 || drafts.data.meta.total > drafts.data.meta.page_size) && <div className="form-actions">
        <button className="btn outline" disabled={page === 1 || busy} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page}페이지</span>
        <button className="btn outline" disabled={busy || page * drafts.data.meta.page_size >= drafts.data.meta.total}
          onClick={() => setPage(page + 1)}>다음</button>
      </div>}
    </div>}
  </div>
}
