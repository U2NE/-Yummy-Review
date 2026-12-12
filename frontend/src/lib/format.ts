import type { RatingSummary, Restaurant } from '../types'

export const MIN_RATERS = 3 // R-01

export const money = (n: number | null) => n === null ? '가격 정보 없음' : n.toLocaleString('ko-KR') + '원'

export function walkLabel({ walkMinutes, estimatedWalkMinutes }: Pick<Restaurant, 'walkMinutes' | 'estimatedWalkMinutes'>) {
  if (walkMinutes !== null) return `도보 ${walkMinutes}분`
  return estimatedWalkMinutes === undefined ? '' : `도보 약 ${estimatedWalkMinutes}분`
}

/** 한국 날짜 'YYYY-MM-DD' (당일 품절 판단용) */
export const todayKst = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date())

/** '2026-11-05' 또는 ISO 시각 → '2026.11.05' */
const kstDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' })
export const dotDate = (iso: string | null) => {
  if (!iso) return '정보 없음'
  const date = iso.includes('T') ? kstDate.format(new Date(iso)) : iso
  return date.replaceAll('-', '.')
}

/** ISO 시각 → '2026.11.04 14:20' (KST) */
export const dotDateTime = (iso: string) => {
  const d = new Date(iso)
  const p = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(d)
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? ''
  return `${g('year')}.${g('month')}.${g('day')} ${g('hour')}:${g('minute')}`
}

export const score1 = (n: number) => n.toFixed(1)

/** 서버가 준 평균/인원으로 R-01 규칙을 적용한 요약을 만든다. */
export const toRating = (avg: number, raters: number, reviewCount: number): RatingSummary => ({
  average: raters >= MIN_RATERS ? avg : null,
  raters,
  reviewCount,
})

export const starString = (score: number | null) => {
  if (score == null) return '☆☆☆☆☆'
  const full = Math.round(score)
  return '★'.repeat(full) + '☆'.repeat(5 - full)
}
