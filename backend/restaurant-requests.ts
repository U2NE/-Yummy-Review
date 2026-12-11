import { readId, readPage } from './catalog.ts'
import { ApiError, type Supabase } from './supabase.ts'

function invalid() {
  return new ApiError(422, 'INVALID_INPUT', '가게 이름, 주소, 위치와 음식 분류를 확인해 주세요.')
}

function optional(value: unknown, limit: number) {
  if (value == null) return null
  if (typeof value !== 'string' || [...value.trim()].length > limit) throw invalid()
  return value.trim() || null
}

function restaurantFields(input: Record<string, unknown>, allowUnknownDistance = false) {
  const name = optional(input.name, 160)
  const address = optional(input.address, 300)
  const phone = optional(input.phone, 32)
  const { walk_minutes: walk, is_cafeteria: cafeteria = false, solo_friendly: solo, food_category_ids: food } = input
  const validWalk = typeof walk === 'number' && Number.isInteger(walk) && walk >= 0 && walk <= 2147483647
  if (!name || !address || (phone && !/^[0-9+() .-]+$/.test(phone)) || !(validWalk || (allowUnknownDistance && walk == null))
    || typeof cafeteria !== 'boolean' || (solo != null && typeof solo !== 'boolean')
    || !Array.isArray(food) || food.length < 1 || food.length > 8) throw invalid()
  return { p_data: { name, address, walk_minutes: walk ?? null, phone, is_cafeteria: cafeteria,
    building: optional(input.building, 160), contractor: optional(input.contractor, 160), solo_friendly: solo ?? null },
    p_location_id: readId(String(input.location_category_id ?? '')), p_food_ids: [...new Set(food.map((value) => readId(String(value))))] }
}

export function createRestaurantRequests(db: Supabase) {
  return {
    async submit(input: Record<string, unknown>, token?: string) {
      return db.rpc('hanip_request_restaurant_with_categories', restaurantFields(input), token)
    },
    save(id: number | null, input: Record<string, unknown>, token?: string, adminOnly = true) {
      const expected = input.expected_updated_at
      const reason = optional(input.reason, 500)
      if (!reason || (id !== null && (typeof expected !== 'string' || !Number.isFinite(Date.parse(expected))))) {
        throw new ApiError(422, 'INVALID_INPUT', '가게 변경 사유와 수정 시각을 확인해 주세요.')
      }
      return db.rpc('hanip_save_restaurant_facts', {
        ...restaurantFields(input, true), p_id: id, p_expected: id === null ? null : expected, p_reason: reason, p_admin_only: adminOnly,
      }, token)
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
