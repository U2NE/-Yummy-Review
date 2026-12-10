import { readId, readPage } from './catalog.ts'
import { ApiError, type Supabase } from './supabase.ts'

export function createOwnerRequests(db: Supabase) {
  return {
    submit(input: Record<string, unknown>, token?: string) {
      const { restaurant_id: id, note } = input
      if (note != null && (typeof note !== 'string' || [...note.trim()].length > 500)) {
        throw new ApiError(422, 'INVALID_INPUT', '신청 내용을 500자 이내로 입력해 주세요.')
      }
      return db.rpc('hanip_submit_owner_request', {
        p_restaurant_id: readId(String(id ?? '')), p_note: typeof note === 'string' ? note.trim() || null : null,
      }, token)
    },
    async list(admin: boolean, params: URLSearchParams, token?: string) {
      const { page, page_size, offset } = readPage(params)
      if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.')
      const { items, total } = await db.rpc<{ items: object[]; total: number }>('hanip_list_owner_requests', {
        p_admin: admin, p_limit: page_size, p_offset: offset,
      }, token)
      return { data: items, meta: { page, page_size, total } }
    },
    decide(id: number, input: Record<string, unknown>, token?: string) {
      const { approve, phone_verified: phoneVerified, reason } = input
      if (typeof approve !== 'boolean' || typeof reason !== 'string' || !reason.trim() || [...reason.trim()].length > 500) {
        throw new ApiError(422, 'INVALID_INPUT', '승인 여부와 처리 사유를 확인해 주세요.')
      }
      return db.rpc('hanip_decide_owner_request', {
        p_id: id, p_approve: approve, p_phone_verified: phoneVerified === true, p_reason: reason.trim(),
      }, token)
    },
  }
}
