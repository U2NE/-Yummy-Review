import { useState } from 'react'
import { Link } from 'react-router-dom'
import { managementApi } from '../api/management'
import { reviewsApi } from '../api/reviews'
import { hasLiveModeration } from '../api/moderation'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { ReviewItem } from '../components/ReviewItem'
import { useAsync } from '../lib/useAsync'
import type { Id, Review } from '../types'

export default function OwnerReviews({ restaurantId }: { restaurantId: Id }) {
  const [page, setPage] = useState(1)
  const reviews = useAsync(() => reviewsApi.managedReviews(restaurantId, page), [restaurantId, page])
  return <section className="panel">
    <h2>가게와 메뉴 리뷰</h2>
    {hasLiveModeration && <Link className="inline-link" to="/me/appeals">리뷰 조치에 이의제기 →</Link>}
    {reviews.error ? <ErrorBox error={reviews.error} /> : !reviews.data ? <Loading /> : <>
      {reviews.data.data.length === 0 && <p>공개 리뷰가 없어요.</p>}
      {reviews.data.data.map((review) => <section key={review.id}>
        <Link className="inline-link" to={review.reviewType === 'menu' ? `/menus/${review.menuId}` : `/restaurants/${restaurantId}?tab=reviews`}>
          {review.reviewType === 'menu' ? '리뷰 메뉴 보기 ↗' : '가게 리뷰 보기 ↗'}
        </Link>
        <ReviewItem review={review} onReported={hasLiveModeration && !review.ownedByMe ? reviews.reload : undefined} />
        <ReplyEditor key={review.reply?.body ?? 'new'} review={review} onSaved={reviews.reload} />
      </section>)}
      {(page > 1 || page * reviews.data.meta.page_size < reviews.data.meta.total) && <div className="form-actions">
        <button className="btn outline" disabled={page <= 1} onClick={() => setPage(page - 1)}>이전</button>
        <span>{page}페이지</span>
        <button className="btn outline" disabled={page * reviews.data.meta.page_size >= reviews.data.meta.total}
          onClick={() => setPage(page + 1)}>다음</button>
      </div>}
    </>}
  </section>
}

const suggestions = ['방문과 후기 감사합니다.', '남겨 주신 의견을 반영하겠습니다.']

function ReplyEditor({ review, onSaved }: { review: Review; onSaved: () => void }) {
  const [open, setOpen] = useState(false)
  const [body, setBody] = useState(review.reply?.body ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()
  async function submit(remove = false) {
    if (busy || (!remove && !body.trim())) return
    if (remove && !window.confirm('답글을 삭제할까요?')) return
    setBusy(true)
    setError('')
    try {
      await managementApi.changeReply(review.id, remove ? 'DELETE' : review.reply ? 'PATCH' : 'POST', body)
      setOpen(false)
      onSaved()
      toast(remove ? '답글을 삭제했어요.' : '답글을 저장했어요.')
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!open) return <button type="button" className="btn outline" onClick={() => setOpen(true)}>{review.reply ? '답글 수정' : '사장님 답글 달기'}</button>
  return <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
    <div className="field">
      <label htmlFor={`reply-${review.id}`}>사장님 답글</label>
      <textarea id={`reply-${review.id}`} value={body} required maxLength={500} disabled={busy} onChange={(event) => setBody(event.target.value)} />
    </div>
    {!review.reply && <div className="tagrow">
      {suggestions.map((text) => <button key={text} type="button" className="text-btn" disabled={busy} onClick={() => setBody(text)}>{text}</button>)}
    </div>}
    {error && <p className="notice" role="alert">{error}</p>}
    <div className="form-actions">
      <button className="btn outline" type="button" disabled={busy} onClick={() => setOpen(false)}>닫기</button>
      {review.reply && <button className="text-btn" type="button" disabled={busy} onClick={() => void submit(true)}>삭제</button>}
      <button className="btn" disabled={busy || !body.trim()}>저장</button>
    </div>
  </form>
}
