import { useState } from 'react'
import { Link } from 'react-router-dom'
import { managementApi } from '../api/management'
import { ErrorBox, Loading } from '../components/feedback'
import { dotDate, score1, todayKst } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import type { Id } from '../types'

function recentPeriod() {
  const to = todayKst()
  const from = new Date(Date.parse(`${to}T00:00:00Z`) - 55 * 86_400_000).toISOString().slice(0, 10)
  return { from, to }
}

function shownRating(rating: number | null, raters: number) {
  return rating === null ? `평가 ${raters}명` : `${score1(rating)}점 · 평가 ${raters}명`
}

export default function OwnerInsights({ restaurantId }: { restaurantId: Id }) {
  const [period, setPeriod] = useState(recentPeriod)
  const [target, setTarget] = useState('restaurant')
  const stats = useAsync(() => managementApi.insights(restaurantId, period.from, period.to), [restaurantId, period])
  const weekly = stats.data?.weekly.filter((row) => target === 'restaurant' ? row.review_type === 'restaurant' : row.menu_id === target)

  return <div className="hours-editor">
    <section className="panel">
      <h2>주간 평점</h2>
      <form onSubmit={(event) => {
        event.preventDefault()
        const dates = new FormData(event.currentTarget)
        setPeriod({ from: String(dates.get('from')), to: String(dates.get('to')) })
      }}>
        <div className="optional-scores">
          <label>시작일 <input name="from" type="date" defaultValue={period.from} max={todayKst()} required /></label>
          <label>종료일 <input name="to" type="date" defaultValue={period.to} max={todayKst()} required /></label>
        </div>
        <button className="btn outline">기간 조회</button>
      </form>
      <label className="field">평가 대상
        <select value={target} onChange={(event) => setTarget(event.target.value)}>
          <option value="restaurant">가게 평점</option>
          {stats.data?.menus.map((menu) => <option key={menu.menu_id} value={menu.menu_id}>{menu.name}</option>)}
        </select>
      </label>
      {stats.error ? <ErrorBox error={stats.error} /> : !stats.data ? <Loading /> : <>
        {!weekly?.length && <p>이 기간에 집계된 주간 평가가 없어요.</p>}
        <dl className="info-grid">
          {weekly?.map((week) => <div key={week.week_start} style={{ display: 'contents' }}>
            <dt>{dotDate(week.week_start)} 주</dt><dd>{shownRating(week.rating, week.rater_count)}</dd>
          </div>)}
        </dl>
      </>}
    </section>
    {stats.data && <>
      <section className="panel">
        <h2>최근 7일 평가가 많은 메뉴</h2>
        {!stats.data.popular.length && <p>최근 7일에 공개 리뷰가 없어요.</p>}
        {stats.data.popular.map((menu) => <p key={menu.menu_id}>
          <Link to={`/menus/${menu.menu_id}`}>{menu.name}</Link> · {menu.rater_count}명
        </p>)}
      </section>
      <section className="panel">
        <h2>메뉴별 평점</h2>
        {stats.data.menus.length === 0 && <p>조회할 메뉴가 없어요.</p>}
        {stats.data.menus.map((menu) => <div className="menu-row" key={menu.menu_id}>
          <div className="row-info"><h3><Link to={`/menus/${menu.menu_id}`}>{menu.name}</Link></h3>
            <p>{shownRating(menu.rating, menu.rater_count)} · 공개 리뷰 {menu.review_count}건</p>
          </div>
        </div>)}
      </section>
      <section className="panel">
        <h2>공개 후기에 자주 나온 표현</h2>
        {!stats.data.phrases.length && <p>선택한 기간에 집계된 표현이 없어요.</p>}
        <ul>{stats.data.phrases.map((phrase) => <li key={phrase.text}>{phrase.text} · {phrase.count}건</li>)}</ul>
      </section>
    </>}
  </div>
}
