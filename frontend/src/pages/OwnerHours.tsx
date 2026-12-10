import { useState } from 'react'
import { managementApi, type HoursSnapshot } from '../api/management'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { dotDate, todayKst } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import type { DayOverride, Id, RestaurantHours } from '../types'

const days = ['일', '월', '화', '수', '목', '금', '토']
const newSlot = (season: RestaurantHours['season']): RestaurantHours =>
  ({ season, weekday: 1, slotNo: 1, opensAt: '11:00', closesAt: '20:00', closesNextDay: false })

export default function OwnerHours({ restaurantId }: { restaurantId: Id }) {
  const hours = useAsync(() => managementApi.hours(restaurantId), [restaurantId])
  if (hours.error) return <ErrorBox error={hours.error} />
  if (!hours.data) return <Loading />
  return <HoursEditor key={hours.data.verified_at ?? 'initial'} restaurantId={restaurantId} data={hours.data} onSaved={hours.reload} />
}

function HoursEditor({ restaurantId, data, onSaved }: { restaurantId: Id; data: HoursSnapshot; onSaved: () => void }) {
  const [season, setSeason] = useState<RestaurantHours['season']>('semester')
  const [slots, setSlots] = useState(data.slots)
  const [exception, setException] = useState<DayOverride>({ serviceDate: todayKst(), isClosed: true, closesNextDay: false })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()
  const activeSlots = slots.map((slot, index) => ({ slot, index })).filter(({ slot }) => slot.season === season)
  const updateSlot = (index: number, patch: Partial<RestaurantHours>) => setSlots((previous) =>
    previous.map((slot, slotIndex) => slotIndex === index ? { ...slot, ...patch } : slot))
  const updateException = (patch: Partial<DayOverride>) => setException((previous) => ({ ...previous, ...patch }))

  async function save(work: () => Promise<unknown>) {
    setBusy(true)
    setError('')
    try {
      await work()
      toast('영업정보를 저장했어요.')
      onSaved()
    } catch (problem) {
      setError((problem as Error).message)
      setBusy(false)
    }
  }

  function replaceHours() {
    const occurrences = new Map<number, number>()
    const records = activeSlots.map(({ slot }) => {
      const slotNo = (occurrences.get(slot.weekday) ?? 0) + 1
      occurrences.set(slot.weekday, slotNo)
      return { ...slot, slotNo }
    })
    return save(() => managementApi.replaceHours(restaurantId, season, records, data.verified_at))
  }

  function changeDate(serviceDate: string) {
    setException(data.overrides.find((row) => row.serviceDate === serviceDate)
      ?? { serviceDate, isClosed: true, opensAt: '11:00', closesAt: '18:00', closesNextDay: false })
  }

  return (
    <div className="hours-editor">
      <section className="panel">
        <h2>정기 영업시간</h2>
        <p className="muted">수정 시각 {dotDate(data.verified_at)} · 같은 요일에 여러 영업 구간을 등록할 수 있어요.</p>
        <form onSubmit={(event) => { event.preventDefault(); void replaceHours() }}>
          <div className="field"><label htmlFor="hours-season">운영 기간</label>
            <select id="hours-season" value={season} onChange={(event) => setSeason(event.target.value as typeof season)}>
              <option value="semester">학기 중</option><option value="vacation">방학 중</option>
            </select>
          </div>
          {activeSlots.length === 0 && <p className="muted">등록한 영업시간이 없어요.</p>}
          {activeSlots.map(({ slot, index }, rowIndex) => (
            <fieldset key={index} className="hours-fields" disabled={busy}>
              <legend>영업 구간 {rowIndex + 1}</legend>
              <label>요일 <select value={slot.weekday} onChange={(event) => updateSlot(index, { weekday: Number(event.target.value) })}>
                {days.map((day, value) => <option key={day} value={value}>{day}요일</option>)}
              </select></label>
              <label>시작 <input type="time" required value={slot.opensAt} onChange={(event) => updateSlot(index, { opensAt: event.target.value })} /></label>
              <label>종료 <input type="time" required value={slot.closesAt} onChange={(event) => updateSlot(index, { closesAt: event.target.value })} /></label>
              <label className="checkline"><input type="checkbox" checked={slot.closesNextDay}
                onChange={(event) => updateSlot(index, { closesNextDay: event.target.checked })} />다음 날 종료</label>
              <button type="button" className="text-btn" onClick={() => setSlots((previous) => previous.filter((_, i) => i !== index))}>삭제</button>
            </fieldset>
          ))}
          <div className="form-actions">
            <button type="button" className="btn outline" disabled={busy || activeSlots.length >= 56}
              onClick={() => setSlots((previous) => [...previous, newSlot(season)])}>영업 구간 추가</button>
            <button className="btn" disabled={busy}>정기 시간 저장</button>
          </div>
        </form>
      </section>
      <section className="panel">
        <h2>임시 휴무·변경 시간</h2>
        <form onSubmit={(event) => {
          event.preventDefault()
          void save(() => managementApi.changeOverride(restaurantId, exception, data.verified_at))
        }}>
          <div className="field"><label htmlFor="override-date">적용 날짜</label>
            <input id="override-date" type="date" required value={exception.serviceDate}
              onChange={(event) => changeDate(event.target.value)} />
          </div>
          <label className="checkline"><input type="checkbox" checked={exception.isClosed}
            onChange={(event) => updateException({ isClosed: event.target.checked,
              opensAt: exception.opensAt ?? '11:00', closesAt: exception.closesAt ?? '18:00' })} />임시 휴무</label>
          {!exception.isClosed && <fieldset className="hours-fields" disabled={busy}>
            <legend>해당 날짜의 영업시간</legend>
            <label>시작 <input type="time" required value={exception.opensAt ?? ''} onChange={(event) => updateException({ opensAt: event.target.value })} /></label>
            <label>종료 <input type="time" required value={exception.closesAt ?? ''} onChange={(event) => updateException({ closesAt: event.target.value })} /></label>
            <label className="checkline"><input type="checkbox" checked={exception.closesNextDay ?? false}
              onChange={(event) => updateException({ closesNextDay: event.target.checked })} />다음 날 종료</label>
          </fieldset>}
          <div className="form-actions">
            <button type="button" className="btn outline"
              disabled={busy || !data.overrides.some((row) => row.serviceDate === exception.serviceDate)}
              onClick={() => void save(() => managementApi.removeOverride(restaurantId, exception.serviceDate, data.verified_at))}>정기 시간으로 복원</button>
            <button className="btn" disabled={busy}>변경 시간 저장</button>
          </div>
        </form>
        {data.overrides.length > 0 && <ul>
          {data.overrides.map((row) => <li key={row.serviceDate}><button className="text-btn" type="button" disabled={busy}
            onClick={() => changeDate(row.serviceDate)}>{dotDate(row.serviceDate)} · {row.isClosed ? '휴무' : `${row.opensAt} – ${row.closesAt}`}</button></li>)}
        </ul>}
      </section>
      {error && <p className="notice" role="alert">{error}{' '}<button type="button" className="text-btn" onClick={() => window.location.reload()}>새로고침</button></p>}
    </div>
  )
}
