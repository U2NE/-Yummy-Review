import { useState } from 'react'
import { Link } from 'react-router-dom'
import { reviewsApi } from '../api/reviews'
import { Breadcrumbs, PageHeading } from '../components/ui'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { ReviewItem } from '../components/ReviewItem'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'

export default function MyReviews() {
  const reviews = useAsync(reviewsApi.listMine, [])
  const [restoring, setRestoring] = useState<number | null>(null)
  const [openedAt] = useState(() => Date.now())
  const toast = useToast()

  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: '내 리뷰' }]} />
      <PageHeading eyebrow="My reviews" title="내 리뷰" />
      <div className="tagrow">
        <Link className="inline-link" to="/me/drafts">임시 저장한 리뷰 →</Link>
        <Link className="inline-link" to="/me/restaurant-requests">내 가게 등록 요청 →</Link>
      </div>
      {reviews.error ? <ErrorBox error={reviews.error} /> : !reviews.data ? <Loading /> : (
        <div className="panel">
          {reviews.data.length === 0 && <p>아직 작성한 리뷰가 없어요.</p>}
          {reviews.data.map((review) => (
            <div key={review.id}>
              {review.reviewType === 'menu'
                ? <Link className="inline-link" to={`/menus/${review.menuId}`}>메뉴 보기 →</Link>
                : <Link className="inline-link" to={`/restaurants/${review.restaurantId}`}>가게 보기 →</Link>}
              <ReviewItem review={review} onChanged={review.status === 'public' ? reviews.reload : undefined} />
              {review.status === 'hidden' && <div className="notice">{review.moderationStatus === 'temp_hidden' ? '신고 검토 중' : '운영팀 숨김 처리'}</div>}
              {review.status === 'deleted' && (
                <div className="notice">
                  {review.moderationStatus === 'removed' ? '운영팀 삭제 처리' : '삭제된 리뷰'}
                  {review.restorableUntil && Date.parse(review.restorableUntil) > openedAt && (
                    <>
                      {' · '}{dotDateTime(review.restorableUntil)}까지 복구 가능{' '}
                      <button className="text-btn" disabled={restoring !== null} onClick={async () => {
                        setRestoring(review.id)
                        try {
                          await reviewsApi.restore(review.id)
                          toast('리뷰를 복구했어요.')
                          reviews.reload()
                        } catch (error) {
                          toast((error as Error).message)
                        } finally {
                          setRestoring(null)
                        }
                      }}>{restoring === review.id ? '복구 중…' : '복구하기'}</button>
                    </>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
