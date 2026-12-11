import { accountRequest, fromRow, hasLiveReviews, type ReviewRevision, type ReviewRow } from './reviews'

export const hasLiveModeration = hasLiveReviews && import.meta.env.VITE_HANIP_MODERATION_ENABLED === 'true'

export const reportReasons = [
  ['abuse', '욕설·괴롭힘'], ['privacy', '개인정보 노출'], ['promotion', '홍보·광고'],
  ['false_info', '명백한 허위 정보'], ['other', '기타'],
] as const

export const moderationActions = [
  ['keep', '공개 유지'], ['hide', '숨김'], ['remove', '운영 삭제'],
] as const

export type Reason = typeof reportReasons[number][0]
export type Action = typeof moderationActions[number][0]
export type ReportStatus = 'active' | 'pending' | 'reviewing' | 'resolved'
export type ReportPriority = 'all' | 'high' | 'normal'

interface Report {
  id: string
  reason_code: Reason
  created_at: string
}

interface QueueRow {
  review: ReviewRow
  reports: Array<Report & { detail: string | null; outcome: Action | null }>
  anchor_id: string
  state: Exclude<ReportStatus, 'active'>
  restore_action_id: string | null
  id?: string
  reply_body?: string | null
}

interface ReportDetail {
  restaurant_id: string
  restaurant_name: string
  menu_name: string | null
  reports: Array<Report & { detail: string | null; outcome: Action | null }>
  nearby_reviews: ReviewRow[]
  author_reviews: ReviewRow[]
  history: Array<{ action: Action | 'temp_hide' | 'restore'; reason: string; actor_name: string | null; created_at: string }>
}

interface RatingHoldRow {
  review: ReviewRow
  reason: string
  held_at: string
  due_at: string
  overdue: boolean
}

interface ReportStats {
  month: string
  reports: number
  report_reasons: Array<{ reason_code: Reason; count: number }>
  review_actions: Array<{ action: Action | 'temp_hide' | 'restore'; count: number }>
  top_restaurants: Array<{ restaurant_id: string; name: string; count: number }>
  top_members: Array<{ user_id: string; nickname: string; count: number }>
  promotion_candidates: Array<{ user_id: string; nickname: string; count: number; reporters: number }>
}

export const moderationApi = {
  async stats(month: string) {
    return (await accountRequest<{ data: ReportStats }>(`/admin/stats?${new URLSearchParams({ month })}`)).data
  },
  async ratingHolds(page: number) {
    const result = await accountRequest<{ data: RatingHoldRow[]; meta: { total: number; page_size: number } }>(`/admin/rating-holds?page=${page}`)
    return { ...result, data: result.data.map((row) => ({ ...row, review: fromRow(row.review) })) }
  },
  setRatingHold: (id: string, hold: boolean, reason: string) =>
    accountRequest(`/admin/reviews/${id}/rating-hold`, 'POST', { hold, reason }),
  async report(id: number, reason: Reason, detail: string, replyUpdatedAt?: string) {
    const target = replyUpdatedAt ? { reply_review_id: String(id), reply_updated_at: replyUpdatedAt } : { review_id: String(id) }
    await accountRequest('/reports', 'POST', { ...target, reason_code: reason, detail })
  },
  async mine(page: number, target: 'review' | 'reply') {
    return (await accountRequest<{ data: Array<Report & {
      review_id: string; outcome: Action | null; outcome_reason: string | null
    }> }>(`/me/reports?page=${page}&target=${target}`)).data
  },
  async queue(page: number, target: 'review' | 'reply', status: ReportStatus, priority: ReportPriority) {
    const query = new URLSearchParams({ page: String(page), status, priority })
    const { data, meta } = await accountRequest<{ data: QueueRow[]; meta: { total: number; page_size: number } }>(
      `/admin/${target === 'reply' ? 'reply-reports' : 'reports'}?${query}`,
    )
    return { rows: data.map((row) => ({ ...row, review: fromRow(row.review),
      reply: row.id ? { id: row.id, body: row.reply_body } : undefined })), meta }
  },
  start(id: string, reply: boolean) {
    return accountRequest(`/admin/${reply ? 'reply-reports' : 'reports'}/${id}/start`, 'POST')
  },
  resolve(id: string, decision: Action | 'restore', reason: string, reply: boolean, anchor: string, actionId?: string | null) {
    return accountRequest(`/admin/${reply ? 'reply-reports' : 'reports'}/${id}/resolve`, 'POST', {
      decision, reason, anchor_id: anchor, expected_action_id: actionId ?? undefined,
    })
  },
  async detail(id: number) {
    const { data } = await accountRequest<{ data: ReportDetail }>(`/admin/reports/${id}`)
    return { ...data, nearby: data.nearby_reviews.map(fromRow), previous: data.author_reviews.map(fromRow) }
  },
  revisions: (id: number, page: number) => accountRequest<{ data: ReviewRevision[]; meta: { total: number; page_size: number } }>(
    `/admin/reports/${id}/revisions?page=${page}&page_size=5`,
  ),
}
