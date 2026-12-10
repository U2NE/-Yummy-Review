import { useState } from 'react'
import { Link } from 'react-router-dom'
import { managementApi, type ServicePeriod } from '../api/management'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { useAsync } from '../lib/useAsync'
import { todayKst } from '../lib/format'

export default function AdminSeasons() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자만 운영 기간을 설정할 수 있어요.')} />
  return <SeasonsPanel />
}

function SeasonsPanel() {
  const calendar = useAsync(managementApi.periods, [])
  if (calendar.error) return <ErrorBox error={calendar.error} />
  if (!calendar.data) return <Loading />
  return <SeasonsEditor key={JSON.stringify(calendar.data)} source={calendar.data} onSaved={calendar.reload} />
}

function SeasonsEditor({ source, onSaved }: { source: ServicePeriod[]; onSaved: () => void }) {
  const [periods, setPeriods] = useState(source)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()
  const change = (index: number, value: Partial<ServicePeriod>) => setPeriods((rows) =>
    rows.map((row, i) => i === index ? { ...row, ...value } : row))

  async function save() {
    setBusy(true)
    setError('')
    try {
      await managementApi.replacePeriods(periods)
      toast('운영 기간을 저장했어요.')
      onSaved()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '서비스 관리', to: '/admin' }, { label: '학기·방학 운영 기간' }]} />
    <section className="panel">
      <h1>학기·방학 운영 기간</h1>
      <p>기간이 등록되지 않은 날짜에는 학기 중 시간표가 적용됩니다.</p>
      <form onSubmit={(event) => { event.preventDefault(); void save() }}>
        {periods.length === 0 && <p className="muted">등록된 운영 기간이 없어요.</p>}
        {periods.map((period, i) => <fieldset key={i} className="hours-fields" disabled={busy}>
          <legend>운영 기간 {i + 1}</legend>
          <label>구분 <select value={period.season} onChange={(event) => change(i, { season: event.target.value as ServicePeriod['season'] })}>
            <option value="semester">학기 중</option><option value="vacation">방학 중</option>
          </select></label>
          <label>시작일 <input type="date" required value={period.start_date} onChange={(event) => change(i, { start_date: event.target.value })} /></label>
          <label>종료일 <input type="date" required min={period.start_date} value={period.end_date} onChange={(event) => change(i, { end_date: event.target.value })} /></label>
          <button type="button" className="text-btn" onClick={() => setPeriods((rows) => rows.filter((_, index) => index !== i))}>삭제</button>
        </fieldset>)}
        {error && <p className="notice" role="alert">{error}</p>}
        <div className="form-actions">
          <Link className="btn outline" to="/admin">돌아가기</Link>
          <button type="button" className="btn outline" disabled={busy || periods.length >= 100} onClick={() =>
            setPeriods((rows) => [...rows, { start_date: todayKst(), end_date: todayKst(), season: 'vacation' }])}>기간 추가</button>
          <button className="btn" disabled={busy}>기간 저장</button>
        </div>
      </form>
    </section>
  </div>
}
