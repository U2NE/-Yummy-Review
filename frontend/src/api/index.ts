// 백엔드가 준비되면 이 줄만 실제 구현(예: supabaseApi)으로 바꾼다.
import { mockApi } from './mock'
import type { HanipApi } from './types'

export const api: HanipApi = mockApi
export type * from './types'
