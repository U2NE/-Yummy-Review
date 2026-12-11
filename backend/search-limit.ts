import { ApiError } from './supabase.ts'

export function createSearchLimit(requestsPerMinute: number) {
  let window = -1
  const counts = new Map<string, number>()
  return (address: string, now = Date.now()) => {
    const minute = Math.floor(now / 60_000)
    if (minute !== window) {
      window = minute
      counts.clear()
    }
    const used = counts.get(address) ?? 0
    if (used >= requestsPerMinute) {
      throw new ApiError(429, 'SEARCH_RATE_LIMIT', '검색 요청이 많아요. 잠시 뒤 다시 시도해 주세요.')
    }
    counts.set(address, used + 1)
  }
}
