import type { DateCorrection, HoursCorrection, ScheduleCorrection } from '../api/corrections'
import type { DayOverride, RestaurantHours } from '../types'
import { dotDate, todayKst } from './format'

export const weekdayLabels = ['일', '월', '화', '수', '목', '금', '토']
export const seasonLabels = { semester: '학기 중', vacation: '방학 중' }

export function hoursCorrection(season: HoursCorrection['season'], hours: RestaurantHours[]): HoursCorrection {
  return { season, slots: hours.filter((slot) => slot.season === season).map((slot) => ({
    weekday: slot.weekday, slot_no: slot.slotNo, opens_at: slot.opensAt, closes_at: slot.closesAt, closes_next_day: slot.closesNextDay,
  })) }
}

export function dateCorrection(overrides: DayOverride[], service_date = todayKst()): DateCorrection {
  const current = overrides.find((value) => value.serviceDate === service_date)
  return { service_date, is_closed: current?.isClosed ?? true, opens_at: current?.opensAt ?? null,
    closes_at: current?.closesAt ?? null, closes_next_day: current?.closesNextDay ?? false }
}

export function scheduleLabel(value: ScheduleCorrection) {
  const interval = (opens: string | null, closes: string | null, overnight: boolean) => (
    `${opens?.slice(0, 5) ?? ''}–${overnight ? '다음 날 ' : ''}${closes?.slice(0, 5) ?? ''}`
  )
  if ('slots' in value) {
    const ranges = value.slots.map((slot) => `${weekdayLabels[slot.weekday]} ${interval(slot.opens_at, slot.closes_at, slot.closes_next_day)}`)
    return `${seasonLabels[value.season]} · ${ranges.join(' / ') || '영업 구간 없음'}`
  }
  const status = 'remove' in value ? '정기 시간표 적용' : value.is_closed ? '임시 휴무' : interval(value.opens_at, value.closes_at, value.closes_next_day)
  return `${dotDate(value.service_date)} · ${status}`
}
