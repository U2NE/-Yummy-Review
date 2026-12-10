import { readId, readPage, type Catalog } from './catalog.ts'
import { ApiError, type Supabase } from './supabase.ts'

function invalid() {
  return new ApiError(422, 'INVALID_INPUT', '가게 이름, 주소, 위치와 음식 분류를 확인해 주세요.')
}

function optional(value: unknown, limit: number) {
  if (value == null) return null
  if (typeof value !== 'string' || [...value.trim()].length > limit) throw invalid()
  return value.trim() || null
}

export function createRestaurantRequests(db: Supabase, catalog: Catalog) {
  return {
    async submit(input: Record<string, unknown>, token?: string) {
      const name = optional(input.name, 160)
      const address = optional(input.address, 300)
      const phone = optional(input.phone, 32)
      const { walk_minutes: walk, is_cafeteria: cafeteria = false, solo_friendly: solo, food_category_ids: food } = input
      if (!name || !address || (phone && !/^[0-9+() .-]+$/.test(phone)) || typeof walk !== 'number'
        || !Number.isInteger(walk) || walk < 0 || walk > 2147483647 || typeof cafeteria !== 'boolean'
        || (solo != null && typeof solo !== 'boolean') || !Array.isArray(food) || food.length < 1 || food.length > 8) throw invalid()
      const { region, codes } = await catalog.requestCategories(readId(String(input.location_category_id ?? '')),
        [...new Set(food.map((value) => readId(String(value))))])
      return db.rpc('hanip_request_restaurant', { p_data: { name, address, region, walk_minutes: walk, food_codes: codes, phone,
        is_cafeteria: cafeteria, building: optional(input.building, 160), contractor: optional(input.contractor, 160),
        solo_friendly: solo ?? null } }, token)
    },
    async list(admin: boolean, params: URLSearchParams, token?: string) {
      const { page, page_size, offset } = readPage(params)
      if (offset > 2147483647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.')
      const { items, total } = await db.rpc<{ items: object[]; total: number }>('hanip_list_restaurant_requests',
        { p_admin: admin, p_limit: page_size, p_offset: offset }, token)
      return { data: items, meta: { page, page_size, total } }
    },
    decide(id: number, accept: boolean, body: Record<string, unknown>, token?: string) {
      const reason = optional(body.reason, 500)
      if (!reason) throw new ApiError(422, 'INVALID_INPUT', '처리 사유를 입력해 주세요.')
      return db.rpc('hanip_decide_restaurant_request', { p_id: id, p_status: accept ? 'published' : 'rejected', p_reason: reason }, token)
    },
  }
}
