import { accountRequest, fromRow, hasLiveReviews, type ReviewRow } from './reviews'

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

interface Report {
  id: string
  reason_code: Reason
  created_at: string
}

interface QueueRow {
  review_id: string
  review: ReviewRow
  reports: Array<Report & { detail: string | null }>
}

interface ReportDetail {
  restaurant_id: string
  restaurant_name: string
  menu_name: string | null
  reports: Array<Report & { detail: string | null; outcome: Action | null }>
  nearby_reviews: ReviewRow[]
  author_reviews: ReviewRow[]
  history: Array<{ action: Action | 'temp_hide'; reason: string; actor_name: string | null; created_at: string }>
}

export const moderationApi = {
  async report(id: number, reason: Reason, detail: string) {
    await accountRequest('/reports', 'POST', { review_id: String(id), reason_code: reason, detail })
  },
  async mine(page: number) {
    return (await accountRequest<{ data: Array<Report & {
      review_id: string; outcome: Action | null; outcome_reason: string | null
    }> }>(`/me/reports?page=${page}`)).data
  },
  async queue(page: number) {
    const { data } = await accountRequest<{ data: QueueRow[] }>(`/admin/reports?page=${page}`)
    return data.map((row) => ({ review: fromRow(row.review), reports: row.reports }))
  },
  async decide(id: number, action: Action, reason: string) {
    await accountRequest(`/admin/reports/${id}/decision`, 'POST', { action, reason })
  },
  async detail(id: number) {
    const { data } = await accountRequest<{ data: ReportDetail }>(`/admin/reports/${id}`)
    return { ...data, nearby: data.nearby_reviews.map(fromRow), previous: data.author_reviews.map(fromRow) }
  },
}
