import { readId, readPage } from './catalog.ts'
import { ApiError, type Supabase } from './supabase.ts'

function reason(input: Record<string, unknown>) {
  const value = input.reason
  if (typeof value !== 'string' || !value.trim() || [...value.trim()].length > 500) {
    throw new ApiError(422, 'INVALID_INPUT', '사유를 1자부터 500자까지 입력해 주세요.')
  }
  return value.trim()
}

export function createAppeals(db: Supabase) {
  return {
    submit(input: Record<string, unknown>, token?: string, account = false) {
      const target = readId(String((account ? input.action_id : input.review_id) ?? ''))
      return db.rpc(account ? 'hanip_submit_account_appeal' : 'hanip_submit_review_appeal', {
        [account ? 'p_action_id' : 'p_review_id']: target, p_reason: reason(input),
      }, token)
    },
    async list(admin: boolean, params: URLSearchParams, token?: string, account = false) {
      const { page, page_size, offset } = readPage(params)
      if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.')
      const { items, total } = await db.rpc<{ items: object[]; total: number }>(account ? 'hanip_list_account_appeals' : 'hanip_list_review_appeals', {
        p_admin: admin, p_limit: page_size, p_offset: offset,
      }, token)
      return { data: items, meta: { page, page_size, total } }
    },
    resolve(id: number, input: Record<string, unknown>, token?: string, account = false) {
      if (typeof input.accept !== 'boolean') throw new ApiError(422, 'INVALID_INPUT', '처리 방식을 선택해 주세요.')
      return db.rpc(account ? 'hanip_resolve_account_appeal' : 'hanip_resolve_review_appeal', {
        p_id: id, p_accept: input.accept, p_reason: reason(input),
      }, token)
    },
  }
}
