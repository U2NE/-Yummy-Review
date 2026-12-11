import { readPage } from './catalog.ts'
import { ApiError, validUuid, type Supabase } from './supabase.ts'

export function createAccountActions(db: Supabase) {
  async function userPage(rpc: string, input: object, params: URLSearchParams, token?: string) {
    const { page, page_size, offset } = readPage(params)
    if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.')
    const { items, total } = await db.rpc<{ items: object[]; total: number }>(rpc, { ...input, p_limit: page_size, p_offset: offset }, token)
    return { data: items, meta: { page, page_size, total } }
  }

  return {
    users(params: URLSearchParams, token?: string) {
      const q = params.get('q')?.trim() ?? ''
      if ([...q].length > 100) throw new ApiError(422, 'INVALID_INPUT', '검색어는 100자 이내로 입력해 주세요.')
      return userPage('hanip_admin_users', { p_q: q }, params, token)
    },
    memberPrivate(id: string, input: Record<string, unknown>, token?: string) {
      const { field = 'verification', reason } = input
      const fields = ['verification', 'school_email', 'real_name', 'student_no', 'department', 'contact']
      if (!validUuid(id) || typeof field !== 'string' || !fields.includes(field)
        || typeof reason !== 'string' || !reason.trim() || [...reason.trim()].length > 500) {
        throw new ApiError(422, 'INVALID_INPUT', '대상 회원, 조회 항목과 업무 사유를 확인해 주세요.')
      }
      return db.rpc('hanip_admin_member_private', { p_user_id: id, p_field: field, p_reason: reason.trim() }, token)
    },
    audit(params: URLSearchParams, token?: string) {
      const kind = params.get('resource_type')?.trim() || null
      const target = params.get('resource_id')?.trim() || null
      const actor = params.get('actor_id')?.trim().toLowerCase() || null
      const from = params.get('from'), to = params.get('to')
      if ((target !== null && [...target].length > 100) || (actor !== null && !validUuid(actor))
        || (from !== null && !Number.isFinite(Date.parse(from))) || (to !== null && !Number.isFinite(Date.parse(to)))) {
        throw new ApiError(422, 'INVALID_INPUT', '감사 기록의 검색 조건을 확인해 주세요.')
      }
      return userPage('hanip_admin_audit', { p_kind: kind, p_resource: target, p_actor: actor, p_from: from, p_to: to }, params, token)
    },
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
