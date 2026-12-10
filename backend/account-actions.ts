import { readPage } from './catalog.ts'
import { ApiError, validUuid, type Supabase } from './supabase.ts'

export function createAccountActions(db: Supabase) {
  return {
    change(input: Record<string, unknown>, token?: string) {
      const { user_id: id, action, reason } = input
      if (typeof id !== 'string' || !validUuid(id.trim().toLowerCase())
        || (action !== 'suspend' && action !== 'restore' && action !== 'grant_admin' && action !== 'revoke_admin')
        || typeof reason !== 'string' || !reason.trim() || [...reason.trim()].length > 500) {
        throw new ApiError(422, 'INVALID_INPUT', '계정 ID, 조치와 사유를 확인해 주세요.')
      }
      return db.rpc('hanip_change_account', { p_user_id: id.trim(), p_action: action, p_reason: reason.trim() }, token)
    },
    async list(admin: boolean, params: URLSearchParams, token?: string) {
      const { page, page_size, offset } = readPage(params)
      if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.')
      const { items, total } = await db.rpc<{ items: object[]; total: number }>('hanip_account_action_list', {
        p_admin: admin, p_limit: page_size, p_offset: offset,
      }, token)
      return { data: items, meta: { page, page_size, total } }
    },
    approve: (id: number, token?: string) => db.rpc('hanip_approve_account_suspension', { p_id: id }, token),
  }
}
