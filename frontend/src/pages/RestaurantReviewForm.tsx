import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { api } from '../api'
import { hasLiveReviewMedia, reviewsApi } from '../api/reviews'
import { Breadcrumbs } from '../components/ui'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { ReviewPhotoInput } from '../components/ReviewPhotoInput'
import { useAsync } from '../lib/useAsync'
import type { Restaurant, RestaurantReview, ReviewPhoto } from '../types'

const aspects = [
  ['cleanliness_score', '청결', 'cleanlinessScore'], ['service_score', '서비스', 'serviceScore'],
  ['waiting_score', '대기', 'waitScore'], ['solo_score', '혼밥', 'soloScore'],
  ['atmosphere_score', '분위기', 'atmosphereScore'], ['turnover_score', '회전', 'turnoverScore'],
] as const

export default function NewRestaurantReview() {
  const restaurantId = Number(useParams().restaurantId)
  const detail = useAsync(() => api.getRestaurant(restaurantId), [restaurantId])
  if (detail.error) return <ErrorBox error={detail.error} />
  if (!detail.data) return <Loading />
  return <RestaurantReviewForm key={restaurantId} restaurant={detail.data.restaurant} />
}

export function RestaurantReviewForm({ restaurant, review }: { restaurant: Restaurant; review?: RestaurantReview }) {
  const [rating, setRating] = useState(review?.overallScore ?? 0)
  const [scores, setScores] = useState<Record<string, number>>(() =>
    Object.fromEntries(aspects.flatMap(([key, , field]) => review?.[field] === undefined ? [] : [[key, review[field]]])))
  const [comment, setComment] = useState(review?.comment ?? '')
  const [photos, setPhotos] = useState<ReviewPhoto[]>(review?.photoAssets ?? [])
  const [uploading, setUploading] = useState(false)
  const [sponsored, setSponsored] = useState(review?.sponsored ?? false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()
  const navigate = useNavigate()

  async function save() {
    if (rating < 1 || busy || uploading) return
    setBusy(true)
    setError('')
    try {
      await reviewsApi.saveRestaurant(restaurant.id, { overall_score: rating, scores,
        comment: comment.trim() || undefined, sponsored,
        photo_ids: hasLiveReviewMedia ? photos.map(({ id }) => id) : undefined }, review)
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
    <form className="panel" onSubmit={(event) => { event.preventDefault(); void save() }}>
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
          onChange={setPhotos} onUploading={setUploading} />}
        <label className="checkline"><input type="checkbox" checked={sponsored}
          onChange={(event) => setSponsored(event.target.checked)} />광고·협찬</label>
      </fieldset>
      {error && <p className="notice" role="alert">{error}</p>}
      <div className="form-actions">
        <Link className="btn outline" to={`/restaurants/${restaurant.id}?tab=reviews`}>취소</Link>
        <button className="btn" disabled={busy || uploading || rating < 1}>{review ? '수정 저장' : '가게 리뷰 등록'}</button>
      </div>
    </form>
  </div>
}
