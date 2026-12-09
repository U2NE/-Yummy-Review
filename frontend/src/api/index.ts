import { createHttpApi } from './http'
import { mockApi } from './mock'
import type { HanipApi } from './types'

const base = import.meta.env.VITE_HANIP_API_BASE?.trim()
export const isLive = Boolean(base)
export const api: HanipApi = base ? createHttpApi(base) : mockApi
export type * from './types'
