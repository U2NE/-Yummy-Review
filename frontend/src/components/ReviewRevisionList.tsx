import type { ReviewRevision } from '../api/reviews'
import { dotDateTime, score1 } from '../lib/format'

const restaurantScores = {
  cleanliness_score: '청결', service_score: '서비스', waiting_score: '대기',
  solo_score: '혼밥', atmosphere_score: '분위기', turnover_score: '회전',
} as const

export function ReviewRevisionList({ items, page, pageSize, total, onPage }: {
  items: ReviewRevision[]
  page: number
  pageSize: number
  total: number
  onPage: (page: number) => void
}) {
  return <>
    {!items.length && <p>확인할 수 있는 수정 이력이 없어요.</p>}
    {items.map(({ revision_no, snapshot, edited_at }) => {
      const scores = [
        ['전체', snapshot.overall_score], ['맛', snapshot.taste_score], ['가격', snapshot.value_score], ['양', snapshot.portion_score],
        ...Object.entries(restaurantScores).map(([key, label]) => [label, snapshot.restaurant_scores?.[key]] as const),
      ] as const
      const scoreText = scores.flatMap(([label, rating]) => rating == null ? [] : [`${label} ${score1(rating)}`]).join(' · ')
      return <article className="review-item" key={revision_no}>
        <p><b>{dotDateTime(edited_at)} 수정 전</b></p>
        {scoreText && <p>{scoreText}</p>}
        {snapshot.comment && <p>{snapshot.comment}</p>}
        {snapshot.sponsored && <span className="tag gray">광고·협찬</span>}
        {Boolean(snapshot.photo_ids?.length) && <p>당시 첨부 사진 {snapshot.photo_ids?.length}장</p>}
      </article>
    })}
    {(page > 1 || page * pageSize < total) && <nav className="form-actions" aria-label="수정 이력 페이지">
      <button className="btn outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>이전</button>
      <span>{page}페이지</span>
      <button className="btn outline" disabled={page * pageSize >= total} onClick={() => onPage(page + 1)}>다음</button>
    </nav>}
  </>
}
