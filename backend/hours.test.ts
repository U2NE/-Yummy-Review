import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { RestaurantHours } from '../frontend/src/types.ts'
import { todayHours } from './hours.ts'

const fri: RestaurantHours = {
  season: 'semester', weekday: 5, slotNo: 1, opensAt: '21:00', closesAt: '01:30', closesNextDay: true,
}
const sat: RestaurantHours = {
  season: 'semester', weekday: 6, slotNo: 1, opensAt: '11:00', closesAt: '15:00', closesNextDay: false,
}
const at = (time: string) => new Date(`2026-12-12T${time}:00+09:00`)

test('KST carryover ends at the closing minute and breaks stay closed', () => {
  assert.equal(todayHours([fri, sat], [], [], at('00:00')).status, 'open')
  assert.equal(todayHours([fri, sat], [], [], at('01:30')).status, 'closed')
  assert.equal(todayHours([fri, sat], [], [], at('11:00')).status, 'open')
  assert.equal(todayHours([fri, sat], [], [], at('15:00')).status, 'closed')
})

test('a date override beats weekly hours and the previous day', () => {
  const closure = [{ serviceDate: '2026-12-12', isClosed: true }]
  assert.equal(todayHours([fri, sat], closure, [], at('00:40')).status, 'closed')
  assert.equal(todayHours([fri, sat], closure, [], at('12:00')).override, 'closed')
  const shorter = [{ serviceDate: '2026-12-12', isClosed: false, opensAt: '11:00', closesAt: '13:00' }]
  assert.equal(todayHours([fri, sat], shorter, [], at('12:00')).status, 'open')
  assert.equal(todayHours([fri, sat], shorter, [], at('13:00')).status, 'closed')
})

test('a vacation uses its own schedule, including across a season boundary', () => {
  const seasons = [{ start_date: '2026-12-12', end_date: '2027-02-28', season: 'vacation' as const }]
  assert.equal(todayHours([fri, sat], [], seasons, at('00:30')).status, 'open')
  assert.equal(todayHours([fri, sat], [], seasons, at('12:00')).status, 'closed')
  assert.equal(todayHours([fri, sat], [], seasons, new Date('2026-12-13T12:00:00+09:00')).status, 'unknown')
  assert.equal(todayHours([{ ...sat, season: 'vacation' }], [], seasons, at('12:00')).status, 'open')
})
