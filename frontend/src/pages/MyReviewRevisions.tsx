import { useParams, useSearchParams } from 'react-router-dom'
import { reviewsApi } from '../api/reviews'
import { Breadcrumbs } from '../components/ui'
import { ErrorBox, Loading } from '../components/feedback'
import { useAsync } from '../lib/useAsync'
import { ReviewRevisionList } from '../components/ReviewRevisionList'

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
        <ReviewRevisionList items={history.data.data} page={page} pageSize={history.data.meta.page_size}
          total={history.data.meta.total} onPage={(next) => setParams(next === 1 ? {} : { page: String(next) })} />
      </div>
    )}
  </div>
}
