import { useState } from 'react'
import { Link } from 'react-router-dom'
import { hasLiveReviewMedia, reviewsApi } from '../api/reviews'
import { hasLiveManagement } from '../api/management'
import { hasLiveModeration } from '../api/moderation'
import { Breadcrumbs, PageHeading } from '../components/ui'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { ReviewItem } from '../components/ReviewItem'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import { useAccount } from '../lib/account'

export default function MyReviews() {
  const { member } = useAccount()
  const reviews = useAsync(reviewsApi.listMine, [])
  const [restoring, setRestoring] = useState<number | null>(null)
  const [openedAt] = useState(() => Date.now())
  const toast = useToast()

  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: '내 리뷰' }]} />
      <PageHeading eyebrow="My reviews" title="내 리뷰" />
      <div className="tagrow">
        <Link className="inline-link" to="/account/profile">회원 정보와 학교 이메일 인증 →</Link>
        <Link className="inline-link" to="/me/drafts">임시 저장한 리뷰 →</Link>
        <Link className="inline-link" to="/me/restaurant-requests">내 가게 등록 요청 →</Link>
        {hasLiveManagement && <Link className="inline-link" to="/me/owner-requests">내 사장 연결 신청 →</Link>}
        {hasLiveManagement && <Link className="inline-link" to="/me/category-suggestions">내 분류 건의 →</Link>}
        {hasLiveModeration && <Link className="inline-link" to="/me/appeals">내 이의제기 →</Link>}
        {hasLiveModeration && <Link className="inline-link" to="/me/account-actions">내 계정 조치 →</Link>}
        {hasLiveReviewMedia && <Link className="inline-link" to="/me/corrections">내 정정 제보 →</Link>}
      </div>
      {hasLiveManagement && member && <details className="panel">
        <summary>가게 관리 권한을 받을 때 사용하는 계정 ID</summary>
        <p><code>{member.user_id}</code></p>
        <button className="btn outline" type="button" onClick={async () => {
          try {
            await navigator.clipboard.writeText(member.user_id)
            toast('계정 ID를 복사했어요.')
          } catch {
            toast('표시된 계정 ID를 선택해 복사해 주세요.')
          }
        }}>계정 ID 복사</button>
      </details>}
      {reviews.error ? <ErrorBox error={reviews.error} /> : !reviews.data ? <Loading /> : (
        <div className="panel">
          {reviews.data.length === 0 && <p>아직 작성한 리뷰가 없어요.</p>}
          {reviews.data.map((review) => (
            <div key={review.id}>
              {review.reviewType === 'menu'
                ? <Link className="inline-link" to={`/menus/${review.menuId}`}>메뉴 보기 →</Link>
                : <Link className="inline-link" to={`/restaurants/${review.restaurantId}`}>가게 보기 →</Link>}
              <ReviewItem review={review} onChanged={review.status === 'public' ? reviews.reload : undefined} />
              {review.edited && <Link className="inline-link" to={`/me/reviews/${review.id}/revisions`}>수정 이력 보기 →</Link>}
              {review.status === 'hidden' && <div className="notice">{review.moderationStatus === 'temp_hidden' ? '신고 검토 중' : '운영팀 숨김 처리'}</div>}
              {review.decisionReason && <p className="notice">운영팀 처리 사유 · {review.decisionReason}</p>}
              {hasLiveModeration && (review.moderationStatus === 'hidden' || review.moderationStatus === 'removed') &&
                <Link className="inline-link" to={`/me/appeals?review=${review.id}`}>이 조치에 이의제기 →</Link>}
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
