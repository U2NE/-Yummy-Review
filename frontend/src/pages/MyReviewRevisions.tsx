import { useParams, useSearchParams } from 'react-router-dom'
import { reviewsApi } from '../api/reviews'
import { Breadcrumbs } from '../components/ui'
import { ErrorBox, Loading } from '../components/feedback'
import { dotDateTime, score1 } from '../lib/format'
import { useAsync } from '../lib/useAsync'

const restaurantScores = {
  cleanliness_score: '청결', service_score: '서비스', waiting_score: '대기',
  solo_score: '혼밥', atmosphere_score: '분위기', turnover_score: '회전',
} as const

export default function MyReviewRevisions() {
  const { id = '' } = useParams()
  const [params, setParams] = useSearchParams()
  const requested = Number(params.get('page'))
  const page = Number.isSafeInteger(requested) && requested > 0 ? requested : 1
  const history = useAsync(() => reviewsApi.revisions(id, page), [id, page])

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '내 리뷰', to: '/me/reviews' }, { label: '수정 이력' }]} />
    <h1>리뷰 수정 이력</h1>
    {history.error ? <ErrorBox error={history.error} /> : !history.data ? <Loading /> : (
      <div className="panel">
        {!history.data.data.length && <p>확인할 수 있는 수정 이력이 없어요.</p>}
        {history.data.data.map(({ revision_no, snapshot, edited_at }) => {
          const scores = [
            ['전체', snapshot.overall_score], ['맛', snapshot.taste_score], ['가격', snapshot.value_score], ['양', snapshot.portion_score],
            ...Object.entries(restaurantScores).map(([key, label]) => [label, snapshot.restaurant_scores?.[key]] as const),
          ] as const
          return <article className="review-item" key={revision_no}>
            <h2>{dotDateTime(edited_at)} 수정 전</h2>
            <p>{scores.flatMap(([label, rating]) => rating == null ? [] : [`${label} ${score1(rating)}`]).join(' · ')}</p>
            {snapshot.comment && <p>{snapshot.comment}</p>}
            {snapshot.sponsored && <span className="tag gray">광고·협찬</span>}
            {Boolean(snapshot.photo_ids?.length) && <p>당시 첨부 사진 {snapshot.photo_ids?.length}장</p>}
          </article>
        })}
        <div className="form-actions">
          {page > 1 && <button className="btn outline" onClick={() => setParams({ page: String(page - 1) })}>이전</button>}
          {page * history.data.meta.page_size < history.data.meta.total && (
            <button className="btn outline" onClick={() => setParams({ page: String(page + 1) })}>다음</button>
          )}
        </div>
      </div>
    )}
  </div>
}
