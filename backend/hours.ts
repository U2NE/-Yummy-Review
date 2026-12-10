import type { DayOverride, RestaurantHours, TodayHours } from '../frontend/src/types.ts'
import { ApiError, type Supabase } from './supabase.ts'

export interface ServiceSeason {
  start_date: string
  end_date: string
  season: RestaurantHours['season']
}

interface HoursRow {
  restaurant_id: number
  season: RestaurantHours['season']
  weekday: number
  slot_no: number
  opens_at: string
  closes_at: string
  closes_next_day: boolean
}

interface OverrideRow {
  restaurant_id: number
  service_date: string
  is_closed: boolean
  opens_at: string | null
  closes_at: string | null
  closes_next_day: boolean
}

interface HoursCatalog {
  slots: HoursRow[]
  overrides: OverrideRow[]
  seasons: ServiceSeason[]
}

const missing = () => new ApiError(422, 'INVALID_INPUT', '영업 날짜와 시간을 확인해 주세요.')
const isoDate = (date: Date) => date.toISOString().slice(0, 10)
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const minute = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5))
const seasonAt = (date: string, seasons: ServiceSeason[]) =>
  seasons.find((period) => period.start_date <= date && period.end_date >= date)?.season ?? 'semester'

export function todayHours(slots: RestaurantHours[], overrides: DayOverride[], seasons: ServiceSeason[], now = new Date()): TodayHours {
  const kst = new Date(now.valueOf() + 9 * 60 * 60 * 1000)
  const date = isoDate(kst)
  const yesterday = isoDate(new Date(kst.valueOf() - 86_400_000))
  const season = seasonAt(date, seasons)
  const override = overrides.find((row) => row.serviceDate === date)
  const nowMinute = kst.getUTCHours() * 60 + kst.getUTCMinutes()
  const segments = (day: string, weekday: number, daySeason: RestaurantHours['season']) => {
    const exception = overrides.find((row) => row.serviceDate === day)
    if (exception) {
      return exception.isClosed || !exception.opensAt || !exception.closesAt ? [] : [{
        opensAt: exception.opensAt, closesAt: exception.closesAt, closesNextDay: Boolean(exception.closesNextDay),
      }]
    }
    return slots.filter((row) => row.season === daySeason && row.weekday === weekday)
  }

  const today = segments(date, kst.getUTCDay(), season)
  const carry = override ? [] : segments(yesterday, (kst.getUTCDay() + 6) % 7, seasonAt(yesterday, seasons))
    .filter((row) => row.closesNextDay && minute(row.closesAt) > 0)
    .map((row) => ({ opensAt: '00:00', closesAt: row.closesAt, closesNextDay: false }))
  const intervals = [...carry, ...today]
  const isOpen = intervals.some((row) => nowMinute >= minute(row.opensAt)
    && nowMinute < minute(row.closesAt) + (row.closesNextDay ? 1440 : 0))
  const known = Boolean(override) || intervals.length > 0 || slots.some((row) => row.season === season)
  return { date, season, override: override?.isClosed ? 'closed' : override ? 'hours' : null,
    status: isOpen ? 'open' : known ? 'closed' : 'unknown', intervals }
}

export function validDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(value + 'T00:00:00Z')
  return Number.isFinite(date.valueOf()) && isoDate(date) === value
}

function expected(value: unknown) {
  if (value === null || (typeof value === 'string' && Number.isFinite(Date.parse(value)))) return value
  throw missing()
}

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw missing()
  return value as Record<string, unknown>
}

function timeFields(input: Record<string, unknown>) {
  const { opens_at: opens, closes_at: closes, closes_next_day: nextDay } = input
  if (typeof opens !== 'string' || !timePattern.test(opens) || typeof closes !== 'string'
    || !timePattern.test(closes) || typeof nextDay !== 'boolean' || (nextDay ? closes >= opens : closes <= opens)) throw missing()
  return { opens_at: opens, closes_at: closes, closes_next_day: nextDay }
}

export async function readHoursCatalog(db: Supabase) {
  const data = await db.rpc<HoursCatalog>('hanip_hours_catalog', {})
  const byRestaurant = new Map<number, { hours: RestaurantHours[]; overrides: DayOverride[] }>()
  const forRestaurant = (id: number) => {
    let row = byRestaurant.get(id)
    if (!row) {
      row = { hours: [], overrides: [] }
      byRestaurant.set(id, row)
    }
    return row
  }
  for (const row of data.slots) forRestaurant(row.restaurant_id).hours.push({
    season: row.season, weekday: row.weekday, slotNo: row.slot_no, opensAt: row.opens_at.slice(0, 5),
    closesAt: row.closes_at.slice(0, 5), closesNextDay: row.closes_next_day,
  })
  for (const row of data.overrides) forRestaurant(row.restaurant_id).overrides.push({
    serviceDate: row.service_date, isClosed: row.is_closed, opensAt: row.opens_at?.slice(0, 5),
    closesAt: row.closes_at?.slice(0, 5), closesNextDay: row.closes_next_day,
  })
  return { byRestaurant, seasons: data.seasons }
}

export function createHoursManagement(db: Supabase) {
  return {
    async replace(id: number, input: Record<string, unknown>, token?: string) {
      const { season, slots } = input
      if ((season !== 'semester' && season !== 'vacation') || !Array.isArray(slots) || slots.length > 56) throw missing()
      const rows = slots.map((row) => {
        const entry = object(row)
        if (typeof entry.weekday !== 'number' || !Number.isInteger(entry.weekday) || entry.weekday < 0 || entry.weekday > 6
          || typeof entry.slot_no !== 'number' || !Number.isInteger(entry.slot_no) || entry.slot_no < 1 || entry.slot_no > 8) throw missing()
        return { weekday: entry.weekday, slot_no: entry.slot_no, ...timeFields(entry) }
      })
      await db.rpc('hanip_replace_hours', { p_restaurant_id: id, p_season: season, p_slots: rows,
        p_expected: expected(input.expected_verified_at) }, token)
    },
    async override(id: number, date: string, input: Record<string, unknown>, token?: string) {
      if (!validDate(date) || (input.remove !== true && typeof input.is_closed !== 'boolean')) throw missing()
      const override = input.remove === true ? null : input.is_closed
        ? { is_closed: true, opens_at: null, closes_at: null, closes_next_day: false }
        : { is_closed: false, ...timeFields(input) }
      await db.rpc('hanip_change_day_override', { p_restaurant_id: id, p_service_date: date,
        p_override: override, p_expected: expected(input.expected_verified_at) }, token)
    },
    async replaceSeasons(input: Record<string, unknown>, token?: string) {
      if (!Array.isArray(input.periods) || input.periods.length > 100) throw missing()
      const periods = input.periods.map((value) => {
        const { start_date, end_date, season } = object(value)
        if (!validDate(start_date) || !validDate(end_date) || start_date > end_date
          || (season !== 'semester' && season !== 'vacation')) throw missing()
        return { start_date, end_date, season }
      })
      await db.rpc('hanip_replace_service_seasons', { p_periods: periods }, token)
    },
  }
}
