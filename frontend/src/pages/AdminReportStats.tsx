import { useState } from 'react'
import { Link } from 'react-router-dom'
import { moderationActions, moderationApi, reportReasons } from '../api/moderation'
import { ErrorBox, Loading } from '../components/feedback'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { todayKst } from '../lib/format'
import { useAsync } from '../lib/useAsync'

const reasons = new Map(reportReasons)
const actions = new Map([...moderationActions, ['temp_hide', '자동 임시 숨김'], ['restore', '이의 인정 후 복원']] as const)

export default function AdminReportStats() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <ReportStats />
}

function ReportStats() {
  const currentMonth = todayKst().slice(0, 7)
  const [month, setMonth] = useState(currentMonth)
  const stats = useAsync(() => moderationApi.stats(month), [month])

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '신고 검토', to: '/admin' }, { label: '월별 신고 통계' }]} />
    <h1>월별 신고 통계</h1>
    <label className="field">조회할 월
      <input type="month" max={currentMonth} value={month} onChange={(event) => setMonth(event.target.value || currentMonth)} />
    </label>
    {stats.error ? <ErrorBox error={stats.error} /> : !stats.data ? <Loading /> : <div className="hours-editor">
      <section className="panel">
        <h2>접수된 신고 {stats.data.reports}건</h2>
        {stats.data.report_reasons.map((row) => <p key={row.reason_code}>{reasons.get(row.reason_code)} · {row.count}건</p>)}
      </section>
      <section className="panel">
        <h2>리뷰 조치</h2>
        {!stats.data.review_actions.length && <p>이 달에 기록된 조치가 없어요.</p>}
        {stats.data.review_actions.map((row) => <p key={row.action}>{actions.get(row.action)} · {row.count}건</p>)}
      </section>
      <section className="panel">
        <h2>신고가 많은 가게</h2>
        {!stats.data.top_restaurants.length && <p>신고가 접수된 가게가 없어요.</p>}
        {stats.data.top_restaurants.map((row) => <p key={row.restaurant_id}>
          <Link to={`/restaurants/${row.restaurant_id}`}>{row.name}</Link> · {row.count}건
        </p>)}
      </section>
      <section className="panel">
        <h2>신고가 많은 계정</h2>
        {!stats.data.top_members.length && <p>신고가 접수된 계정이 없어요.</p>}
        {stats.data.top_members.map((row) => <p key={row.user_id}>{row.nickname} · {row.count}건</p>)}
      </section>
      <section className="panel">
        <h2>홍보 사유로 신고된 계정</h2>
        {!stats.data.promotion_candidates.length && <p>이 달에는 접수된 홍보 신고가 없어요.</p>}
        {stats.data.promotion_candidates.map((row) => <p key={row.user_id}>
          {row.nickname} · 홍보 신고 {row.count}건 · 신고한 회원 {row.reporters}명
        </p>)}
      </section>
    </div>}
  </div>
}
