import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { moderationApi } from '../api/moderation'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { ReviewItem } from '../components/ReviewItem'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'

export default function AdminRatingHolds() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <RatingHoldQueue />
}

function RatingHoldQueue() {
  const [params] = useSearchParams()
  const [page, setPage] = useState(1)
  const result = useAsync(() => moderationApi.ratingHolds(page), [page])
  const target = params.get('review') ?? ''

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '신고 검토', to: '/admin' }, { label: '평점 집계 검토' }]} />
    <h1>평점 집계 검토</h1>
    <section className="panel">
      <h2>집계 보류</h2>
      <p>보류된 평가는 평점 계산에서 제외됩니다. 공개된 리뷰는 계속 열람할 수 있습니다.</p>
      <RatingHoldForm key={target} initialId={target} hold onDone={result.reload} />
    </section>
    {result.error ? <ErrorBox error={result.error} /> : !result.data ? <Loading /> : <>
      {result.data.data.length === 0 && <p>현재 보류 중인 리뷰가 없어요.</p>}
      {result.data.data.map((entry) => <article className="panel" key={entry.review.id}>
        <div className="mini-head">
          <h2>리뷰 {entry.review.id}</h2>
          {entry.overdue && <span className="tag red">검토 기한 지남</span>}
        </div>
        <ReviewItem review={entry.review} />
        <p>보류 사유 · {entry.reason}</p>
        <p>검토 기한 · {dotDateTime(entry.due_at)}</p>
        <RatingHoldForm initialId={String(entry.review.id)} hold={false} onDone={() => {
          if (page > 1 && result.data?.data.length === 1) setPage(page - 1)
          else result.reload()
        }} />
      </article>)}
      {(page > 1 || result.data.meta.total > result.data.meta.page_size) && <nav className="form-actions" aria-label="보류 목록 페이지">
        <button className="btn outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page}페이지</span>
        <button className="btn outline" disabled={page * result.data.meta.page_size >= result.data.meta.total}
          onClick={() => setPage(page + 1)}>다음</button>
      </nav>}
    </>}
  </div>
}

function RatingHoldForm({ initialId, hold, onDone }: { initialId: string; hold: boolean; onDone: () => void }) {
  const [id, setId] = useState(initialId)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()
  const valid = /^[1-9][0-9]*$/.test(id.trim()) && Boolean(reason.trim())

  async function submit() {
    if (!valid || busy) return
    setBusy(true)
    setError('')
    try {
      await moderationApi.setRatingHold(id.trim(), hold, reason.trim())
      setReason('')
      toast(hold ? '평점 집계를 보류했어요.' : '평점 집계 보류를 해제했어요.')
      onDone()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
    {hold && <label className="field">리뷰 번호
      <input value={id} onChange={(event) => setId(event.target.value)} inputMode="numeric" required disabled={busy} />
    </label>}
    <label className="field">{hold ? '보류 사유' : '해제 사유'}
      <textarea required maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} disabled={busy} />
    </label>
    {error && <p role="alert">{error}</p>}
    <button className="btn" disabled={!valid || busy}>{hold ? '집계 보류' : '보류 해제'}</button>
  </form>
}
