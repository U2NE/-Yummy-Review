import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { hasLiveReviewMedia, reviewsApi, type ReviewDraft } from '../api/reviews'
import { Breadcrumbs } from '../components/ui'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { ReviewPhotoInput } from '../components/ReviewPhotoInput'
import { useAsync } from '../lib/useAsync'
import { useAccount } from '../lib/account'
import type { Restaurant, RestaurantReview, ReviewPhoto } from '../types'

const aspects = [
  ['cleanliness_score', '청결', 'cleanlinessScore'], ['service_score', '서비스', 'serviceScore'],
  ['waiting_score', '대기', 'waitScore'], ['solo_score', '혼밥', 'soloScore'],
  ['atmosphere_score', '분위기', 'atmosphereScore'], ['turnover_score', '회전', 'turnoverScore'],
] as const

export default function NewRestaurantReview() {
  const restaurantId = Number(useParams().restaurantId)
  const { search } = useLocation()
  const detail = useAsync(() => api.getRestaurant(restaurantId), [restaurantId])
  const canonical = detail.data?.restaurant.id
  const initial = useAsync(async () => ({ draft: canonical === restaurantId ? await reviewsApi.findRestaurantDraft(restaurantId) : null }),
    [canonical, restaurantId])
  if (detail.error) return <ErrorBox error={detail.error} />
  if (!detail.data) return <Loading />
  if (canonical !== restaurantId) return <Navigate to={`/write/restaurant/${canonical}${search}`} replace />
  if (initial.error) return <ErrorBox error={initial.error} />
  if (!initial.data) return <Loading />
  return <RestaurantReviewForm key={restaurantId} restaurant={detail.data.restaurant} initialDraft={initial.data.draft} />
}

export function RestaurantReviewForm({ restaurant, review, initialDraft = null }: {
  restaurant: Restaurant; review?: RestaurantReview; initialDraft?: ReviewDraft | null
}) {
  const { member } = useAccount()
  const [draft, setDraft] = useState(initialDraft)
  const [rating, setRating] = useState(review?.overallScore ?? initialDraft?.payload.overall_score ?? 0)
  const [scores, setScores] = useState<Record<string, number>>(() =>
    review ? Object.fromEntries(aspects.flatMap(([key, , field]) => review[field] === undefined ? [] : [[key, review[field]]]))
      : initialDraft?.payload.scores ?? {})
  const [comment, setComment] = useState(review?.comment ?? initialDraft?.payload.comment ?? '')
  const [photos, setPhotos] = useState<ReviewPhoto[]>(review?.photoAssets ?? initialDraft?.photo_assets ?? [])
  const [uploading, setUploading] = useState(false)
  const [sponsored, setSponsored] = useState(review?.sponsored ?? initialDraft?.payload.sponsored ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [dirty, setDirty] = useState(false)
  const toast = useToast()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const profilePath = `/account/profile?next=${encodeURIComponent(pathname + search)}`
  const canPublish = Boolean(member?.writing_enabled && member.school_verified && (review || restaurant.status === 'open'))
  const canSaveDraft = Boolean(!review && member?.writing_enabled && (draft || restaurant.status === 'open'))
  const payload = { overall_score: rating || null, scores, comment: comment.trim() || undefined, sponsored }
  const photoIds = hasLiveReviewMedia ? photos.map(({ id }) => id) : undefined

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  async function saveDraft(next?: string) {
    if (!canSaveDraft || busy || uploading) return
    setBusy(true)
    setError('')
    try {
      setDraft(await reviewsApi.saveRestaurantDraft(restaurant.id, payload, draft, photoIds))
      setDirty(false)
      toast('가게 리뷰를 임시 저장했어요.')
      if (next) navigate(next)
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (!canPublish || rating < 1 || busy || uploading) return
    setBusy(true)
    setError('')
    try {
      await reviewsApi.saveRestaurant(restaurant.id, { ...payload, overall_score: rating, photo_ids: photoIds }, review, draft)
      setDirty(false)
      toast(review ? '가게 리뷰를 수정했어요.' : '가게 리뷰를 등록했어요.')
      navigate(`/restaurants/${restaurant.id}?tab=reviews`)
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: restaurant.name, to: `/restaurants/${restaurant.id}` }, { label: '가게 리뷰' }]} />
    <h1>{review ? '가게 리뷰 수정' : `${restaurant.name} 리뷰 쓰기`}</h1>
    <form className="panel" onChange={() => setDirty(true)} onSubmit={(event) => { event.preventDefault(); void save() }}>
      <fieldset className="review-inputs" disabled={busy}>
        <div className="field">
          <label htmlFor="restaurant-review-rating">전체 별점 <span className="required">필수</span></label>
          <select id="restaurant-review-rating" value={rating} onChange={(event) => setRating(Number(event.target.value))}>
            <option value={0}>별점을 선택해 주세요</option>
            {Array.from({ length: 9 }, (_, i) => i / 2 + 1).map((value) => <option key={value} value={value}>{value.toFixed(1)}점</option>)}
          </select>
        </div>
        <div className="optional-scores">
          {aspects.map(([key, label]) => <div key={key}>
            <label htmlFor={key}>{label}</label>
            <select id={key} value={scores[key] ?? ''} onChange={(event) => {
              const value = Number(event.target.value)
              setScores((previous) => {
                const next = { ...previous }
                if (value > 0) next[key] = value
                else delete next[key]
                return next
              })
            }}>
              <option value="">평가 안 함</option>
              {Array.from({ length: 9 }, (_, i) => i / 2 + 1).map((value) => <option key={value} value={value}>{value.toFixed(1)}점</option>)}
            </select>
          </div>)}
        </div>
        <div className="field"><label htmlFor="restaurant-review-comment">후기</label>
          <textarea id="restaurant-review-comment" maxLength={1000} value={comment} onChange={(event) => setComment(event.target.value)} />
        </div>
        {hasLiveReviewMedia && <ReviewPhotoInput photos={photos} uploading={uploading}
          onChange={(next) => { setPhotos(next); setDirty(true) }} onUploading={setUploading} />}
        <label className="checkline"><input type="checkbox" checked={sponsored}
          onChange={(event) => setSponsored(event.target.checked)} />광고·협찬</label>
      </fieldset>
      {member?.writing_suspended ? <p className="notice">작성 권한이 정지됐어요.</p>
        : !member?.writing_enabled ? <p><Link to="/account/password">비밀번호 변경하기 →</Link></p>
        : !member.school_verified && <p className="notice">학교 이메일을 인증하면 게시할 수 있어요.{' '}
          {dirty && canSaveDraft ? <button type="button" className="text-btn" disabled={busy || uploading}
            onClick={() => void saveDraft(profilePath)}>초안 저장 후 인증하기 →</button>
            : <Link to={profilePath}>학교 이메일 인증하기 →</Link>}</p>}
      {error && <p className="notice" role="alert">{error}</p>}
      <div className="form-actions">
        <Link className="btn outline" to={`/restaurants/${restaurant.id}?tab=reviews`} onClick={(event) => {
          if (busy || uploading || (dirty && !window.confirm('저장하지 않은 작성 내용이 있어요. 나갈까요?'))) event.preventDefault()
        }}>취소</Link>
        {canSaveDraft && <button type="button" className="btn outline" disabled={busy || uploading} onClick={() => void saveDraft()}>임시 저장</button>}
        <button className="btn" disabled={busy || uploading || rating < 1 || !canPublish}>{review ? '수정 저장' : '가게 리뷰 등록'}</button>
      </div>
    </form>
  </div>
}
