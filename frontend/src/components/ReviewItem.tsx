import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { api } from '../api'
import { hasLiveReviews, reviewsApi } from '../api/reviews'
import type { Review } from '../types'
import { dotDate, money, score1, starString } from '../lib/format'
import { Dialog, useToast } from './feedback'
import { UserIcon } from './ui'
import { ReportReview } from './ReportReview'

/**
 * 리뷰 한 건. onChanged를 주면 작성자용 수정·삭제 버튼이 보인다(비밀번호 확인).
 */
export function ReviewItem({ review, onChanged, onReported, onReplyReported, canReviewRating }: {
  review: Review; onChanged?: () => void; onReported?: () => void; onReplyReported?: () => void; canReviewRating?: boolean
}) {
  const [mode, setMode] = useState<'edit' | 'delete' | null>(null)
  const navigate = useNavigate()
  const change = onChanged && (!hasLiveReviews || review.ownedByMe) ? onChanged : undefined
  const name = review.author.nickname
  const meta =
    review.reviewType === 'menu'
      ? [review.priceAtWrite === null ? null : `작성 당시 가격 ${money(review.priceAtWrite)}`, review.sponsored ? '광고·협찬' : null]
      : [
          '가게 리뷰',
          review.sponsored ? '광고·협찬' : null,
          [
            review.cleanlinessScore != null && `청결 ${score1(review.cleanlinessScore)}`,
            review.serviceScore != null && `서비스 ${score1(review.serviceScore)}`,
            review.waitScore != null && `대기 ${score1(review.waitScore)}`,
            review.soloScore != null && `혼밥 ${score1(review.soloScore)}`,
            review.atmosphereScore != null && `분위기 ${score1(review.atmosphereScore)}`,
            review.turnoverScore != null && `회전 ${score1(review.turnoverScore)}`,
          ]
            .filter(Boolean)
            .join(' / ') || null,
        ]
  return (
    <article className="review-item">
      <div className="review-top">
        <UserIcon name={name} />
        <div>
          <b>{name}</b>
          <small>
            {dotDate(review.createdAt)}
            {review.edited && ' · 수정됨'}
          </small>
        </div>
        <span className="stars">
          {starString(review.overallScore)} <b>{review.overallScore == null ? '–' : score1(review.overallScore)}</b>
        </span>
      </div>
      {review.comment && <p>{review.comment}</p>}
      {review.photos.length > 0 && (
        <div className="review-thumbs">
          {review.photos.map((src, i) => (
            <img key={i} src={src} alt="리뷰에 첨부된 음식 사진" />
          ))}
        </div>
      )}
      <div className="review-price" style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
        <span>{meta.filter(Boolean).join('　·　')}</span>
        {change && (
          <span style={{ display: 'flex', gap: 12 }}>
            {(hasLiveReviews || review.reviewType === 'menu') && (
              <button className="text-btn" onClick={() => hasLiveReviews ? navigate(`/reviews/${review.id}/edit`) : setMode('edit')}>
                수정
              </button>
            )}
            <button className="text-btn" onClick={() => setMode('delete')}>
              삭제
            </button>
          </span>
        )}
      </div>
      {onReported && <ReportReview id={review.id} onReported={onReported} />}
      {review.ratingHold && <small className="tag yellow">평점 집계 검토 중</small>}
      {canReviewRating && <Link className="inline-link" to={`/admin/rating-holds?review=${review.id}`}>평점 집계 검토 →</Link>}
      {review.reply && (
        <div className="notice" style={{ marginTop: 12 }}>
          <b>사장님 답글</b> · {dotDate(review.reply.createdAt)}
          <br />
          {review.reply.body}
          {onReplyReported && review.reply.updatedAt && !review.reply.ownedByMe && (
            <ReportReview key={review.reply.updatedAt} id={review.id} replyUpdatedAt={review.reply.updatedAt} onReported={onReplyReported} />
          )}
        </div>
      )}
      {change && <ReviewActionDialog review={review} mode={mode} onClose={() => setMode(null)} onDeleted={change} />}
    </article>
  )
}

function ReviewActionDialog({ review, mode, onClose, onDeleted }: { review: Review; mode: 'edit' | 'delete' | null; onClose: () => void; onDeleted: () => void }) {
  const toast = useToast()
  const navigate = useNavigate()
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    setBusy(true)
    try {
      if (mode === 'edit') {
        await api.checkReviewPassword(review.id, pw)
        navigate(`/reviews/${review.id}/edit`, { state: { password: pw } })
      } else {
        if (hasLiveReviews) await reviewsApi.remove(review.id)
        else await api.deleteReview(review.id, pw)
        toast('리뷰를 삭제했어요.')
        onClose()
        onDeleted()
      }
      setPw('')
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={mode != null} onClose={onClose}>
      <div className="eyebrow coral">{mode === 'edit' ? '리뷰 수정' : '리뷰 삭제'}</div>
      <h2 style={{ marginTop: 15 }}>{hasLiveReviews ? '이 리뷰를 삭제할까요?' : '비밀번호를 입력해 주세요.'}</h2>
      {hasLiveReviews ? <p>삭제하면 공개 화면에서 사라집니다. 14일 이내에 내 리뷰에서 복구할 수 있어요.</p> : <p>
        ‘{review.author.nickname}’ 리뷰를 쓸 때 정한 비밀번호예요.
        {mode === 'delete' && (
          <>
            <br />
            삭제한 리뷰는 화면에서 바로 사라져요.
          </>
        )}
      </p>}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        {!hasLiveReviews && <div className="field">
          <label htmlFor={`pw-${review.id}`}>비밀번호</label>
          <input id={`pw-${review.id}`} type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" />
        </div>}
        <div className="dialog-actions">
          <button className="btn wide" disabled={busy || (!hasLiveReviews && !pw)}>
            {mode === 'edit' ? '수정하러 가기' : '삭제하기'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}
