import { readId, readPage } from './catalog.ts'
import { validDate } from './hours.ts'
import { ApiError, type Supabase } from './supabase.ts'

const reasons = new Set(['abuse', 'privacy', 'promotion', 'false_info', 'other'])
const decisions = new Set(['keep', 'hide', 'remove'])

export function createModeration(db: Supabase) {
  async function list(rpc: string, params: URLSearchParams, token: string | undefined) {
    const { page, page_size, offset } = readPage(params)
    if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위가 올바르지 않아요.')
    const data = await db.rpc<object[]>(rpc, { p_limit: page_size, p_offset: offset }, token)
    return { data, meta: { page, page_size } }
  }

  return {
    stats(params: URLSearchParams, token?: string) {
      const month = params.get('month')
      const date = `${month ?? ''}-01`
      if (!validDate(date)) throw new ApiError(422, 'INVALID_INPUT', '신고 통계를 조회할 월을 확인해 주세요.')
      return db.rpc('hanip_report_month_summary', { p_month: date }, token)
    },
    async queue(type: 'review' | 'reply', params: URLSearchParams, token: string | undefined) {
      const { page, page_size, offset } = readPage(params)
      const status = params.get('status') ?? 'active'
      const priority = params.get('priority') ?? 'all'
      if (offset > 2_147_483_647 || !['active', 'pending', 'reviewing', 'resolved'].includes(status)
        || !['all', 'high', 'normal'].includes(priority)) {
        throw new ApiError(422, 'INVALID_INPUT', '신고 검색 조건을 확인해 주세요.')
      }
      const { items, total } = await db.rpc<{ items: object[]; total: number }>('hanip_filtered_report_queue', {
        p_type: type, p_status: status, p_priority: priority, p_limit: page_size, p_offset: offset,
      }, token)
      return { data: items, meta: { page, page_size, total } }
    },
    mine: (params: URLSearchParams, token: string | undefined) => list('hanip_my_report_outcomes', params, token),
    myReplyReports: (params: URLSearchParams, token: string | undefined) => list('hanip_my_reply_reports', params, token),
    start(type: 'review' | 'reply', id: number, token?: string) {
      return db.rpc('hanip_begin_report_review', { p_type: type, p_id: id }, token)
    },
    resolve(type: 'review' | 'reply', id: number, input: Record<string, unknown>, token?: string) {
      const { decision, reason, anchor_id: anchor, expected_action_id: expectedAction } = input
      if (typeof decision !== 'string' || typeof reason !== 'string' || !reason.trim() || [...reason.trim()].length > 500) {
        throw new ApiError(422, 'INVALID_INPUT', '처리 방식과 사유를 입력해 주세요.')
      }
      if (type === 'review' && decision === 'restore') {
        return db.rpc('hanip_restore_moderated_review', {
          p_id: id, p_action_id: readId(String(expectedAction ?? '')), p_reason: reason.trim(),
        }, token)
      }
      const action = decision === 'delete' ? 'remove' : decision
      if (!decisions.has(action)) throw new ApiError(422, 'INVALID_INPUT', '처리 방식을 확인해 주세요.')
      return db.rpc('hanip_resolve_active_report', {
        p_type: type, p_id: id, p_anchor: readId(String(anchor ?? '')), p_decision: action, p_reason: reason.trim(),
      }, token)
    },
    async ratingHolds(params: URLSearchParams, token: string | undefined) {
      const { page, page_size, offset } = readPage(params)
      if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.')
      const { items, total } = await db.rpc<{ items: object[]; total: number }>('hanip_rating_hold_queue',
        { p_limit: page_size, p_offset: offset }, token)
      return { data: items, meta: { page, page_size, total } }
    },
    setRatingHold(id: number, input: Record<string, unknown>, token: string | undefined) {
      const { hold, reason } = input
      if (typeof hold !== 'boolean' || typeof reason !== 'string' || !reason.trim() || [...reason.trim()].length > 500) {
        throw new ApiError(422, 'INVALID_INPUT', '집계 상태와 처리 사유를 확인해 주세요.')
      }
      return db.rpc('hanip_set_rating_hold', { p_review_id: id, p_hold: hold, p_reason: reason.trim() }, token)
    },
    detail: (id: number, token: string | undefined) => db.rpc<object>('hanip_review_report_detail', { p_review_id: id }, token),
    report(input: Record<string, unknown>, token: string | undefined) {
      const { review_id: id, reply_review_id: reply, reply_updated_at: updatedAt, reason_code: reason, detail } = input
      if (typeof reason !== 'string' || !reasons.has(reason)
        || (detail != null && (typeof detail !== 'string' || [...detail].length > 500))
        || (id == null) === (reply == null)
        || (reply != null && (typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt))))) {
        throw new ApiError(422, 'INVALID_INPUT', '신고 사유와 내용을 확인해 주세요.')
      }
      if (reply != null) return db.rpc<object>('hanip_report_reply', {
        p_review_id: readId(String(reply)), p_reply_updated_at: updatedAt, p_reason_code: reason, p_detail: detail ?? null,
      }, token)
      return db.rpc<object>('hanip_report_review', {
        p_review_id: readId(String(id ?? '')), p_reason_code: reason, p_detail: detail ?? null,
      }, token)
    },
    decide(id: number, input: Record<string, unknown>, token: string | undefined, reply = false) {
      const { action, reason } = input
      if (typeof action !== 'string' || !decisions.has(action) || typeof reason !== 'string'
        || !reason.trim() || [...reason.trim()].length > 500) {
        throw new ApiError(422, 'INVALID_INPUT', '처리 방식과 사유를 입력해 주세요.')
      }
      return db.rpc<object>(reply ? 'hanip_moderate_reply' : 'hanip_moderate_review', {
        [reply ? 'p_report_id' : 'p_review_id']: id, p_action: action, p_reason: reason.trim(),
      }, token)
    },
  }
}
