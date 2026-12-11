import { readPage } from './catalog.ts'
import { ApiError, type Supabase } from './supabase.ts'

export function createCategorySuggestions(db: Supabase) {
  return {
    submit(input: Record<string, unknown>, token?: string) {
      const { kind, name } = input
      if ((kind !== 'locations' && kind !== 'foods' && kind !== 'menu_types' && kind !== 'tags')
        || typeof name !== 'string' || !name.trim() || [...name.trim()].length > 60) {
        throw new ApiError(422, 'INVALID_INPUT', '제안할 분류와 이름을 확인해 주세요.')
      }
      return db.rpc('hanip_submit_category_suggestion', { p_kind: kind, p_name: name.trim() }, token)
    },
    async list(admin: boolean, params: URLSearchParams, token?: string) {
      const { page, page_size, offset } = readPage(params)
      if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.')
      const { items, total } = await db.rpc<{ items: object[]; total: number }>('hanip_list_category_suggestions', {
        p_admin: admin, p_limit: page_size, p_offset: offset,
      }, token)
      return { data: items, meta: { page, page_size, total } }
    },
    resolve(id: number, input: Record<string, unknown>, token?: string) {
      const { decision, reason } = input
      if ((decision !== 'apply' && decision !== 'reject') || typeof reason !== 'string'
        || !reason.trim() || [...reason.trim()].length > 500) {
        throw new ApiError(422, 'INVALID_INPUT', '처리 방식과 사유를 확인해 주세요.')
      }
      return db.rpc('hanip_resolve_category_suggestion', { p_id: id, p_decision: decision, p_reason: reason.trim() }, token)
    },
  }
}
