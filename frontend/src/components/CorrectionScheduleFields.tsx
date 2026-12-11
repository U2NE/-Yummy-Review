import type { CorrectionSlot, HoursCorrection, ScheduleCorrection } from '../api/corrections'
import { dateCorrection, hoursCorrection, seasonLabels, weekdayLabels } from '../lib/correction-schedule'
import type { DayOverride, RestaurantHours } from '../types'

const defaultSlot: CorrectionSlot = { weekday: 1, slot_no: 1, opens_at: '11:00', closes_at: '20:00', closes_next_day: false }

export function CorrectionScheduleFields({ value, hours, overrides, onChange }: {
  value: ScheduleCorrection
  hours: RestaurantHours[]
  overrides: DayOverride[]
  onChange: (value: ScheduleCorrection) => void
}) {
  if ('slots' in value) {
    const { season, slots } = value
    function changeSlots(next: CorrectionSlot[]) {
      const positions = new Map<number, number>()
      onChange({ season, slots: next.map((slot) => {
        const position = (positions.get(slot.weekday) ?? 0) + 1
        positions.set(slot.weekday, position)
        return { ...slot, slot_no: position }
      }) })
    }
    function editSlot(index: number, patch: Partial<CorrectionSlot>) {
      changeSlots(slots.map((slot, row) => row === index ? { ...slot, ...patch } : slot))
    }
    return <>
      <label className="field">기간
        <select value={season} onChange={(event) => onChange(hoursCorrection(event.target.value as HoursCorrection['season'], hours))}>
          {Object.entries(seasonLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <p>등록된 시간표를 불러왔어요. 선택한 기간의 요일별 영업 구간을 제안해 주세요.</p>
      {slots.map((slot, index) => <fieldset className="hours-fields" key={index}>
        <legend>영업 구간 {index + 1}</legend>
        <label>요일 <select value={slot.weekday} onChange={(event) => editSlot(index, { weekday: Number(event.target.value) })}>
          {weekdayLabels.map((label, day) => <option key={label} value={day}>{label}요일</option>)}
        </select></label>
        <label>시작 <input type="time" required value={slot.opens_at} onChange={(event) => editSlot(index, { opens_at: event.target.value })} /></label>
        <label>종료 <input type="time" required value={slot.closes_at} onChange={(event) => editSlot(index, { closes_at: event.target.value })} /></label>
        <label className="checkline"><input type="checkbox" checked={slot.closes_next_day}
          onChange={(event) => editSlot(index, { closes_next_day: event.target.checked })} />다음 날 종료</label>
        <button type="button" className="text-btn" onClick={() => changeSlots(slots.filter((_, row) => row !== index))}>구간 삭제</button>
      </fieldset>)}
      {!slots.length && <p>제안한 영업 구간이 없어요.</p>}
      <button type="button" className="btn outline" disabled={slots.length >= 56}
        onClick={() => changeSlots([...slots, defaultSlot])}>영업 구간 추가</button>
    </>
  }

  const mode = 'remove' in value ? 'regular' : value.is_closed ? 'closed' : 'open'
  const { service_date } = value
  function changeMode(mode: string) {
    if (mode === 'regular') onChange({ service_date, remove: true })
    else if (mode === 'closed') onChange({ service_date, is_closed: true, opens_at: null, closes_at: null, closes_next_day: false })
    else onChange({ service_date, is_closed: false, opens_at: '11:00', closes_at: '20:00', closes_next_day: false })
  }
  return <>
    <label className="field">적용 날짜
      <input type="date" required value={value.service_date} onChange={(event) => onChange(dateCorrection(overrides, event.target.value))} />
    </label>
    <label className="field">제안하는 영업 상태
      <select value={mode} onChange={(event) => changeMode(event.target.value)}>
        <option value="closed">임시 휴무</option><option value="open">영업시간 변경</option><option value="regular">정기 시간표로 복원</option>
      </select>
    </label>
    {'is_closed' in value && !value.is_closed && <fieldset className="hours-fields">
      <legend>변경할 영업시간</legend>
      <label>시작 <input type="time" required value={value.opens_at ?? ''} onChange={(event) => onChange({ ...value, opens_at: event.target.value })} /></label>
      <label>종료 <input type="time" required value={value.closes_at ?? ''} onChange={(event) => onChange({ ...value, closes_at: event.target.value })} /></label>
      <label className="checkline"><input type="checkbox" checked={value.closes_next_day}
        onChange={(event) => onChange({ ...value, closes_next_day: event.target.checked })} />다음 날 종료</label>
    </fieldset>}
  </>
}
