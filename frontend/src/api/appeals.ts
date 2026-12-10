import { accountRequest, fromRow, type ReviewRow } from './reviews'

export interface ReviewAppeal {
  id: string
  review_id: string
  action: 'hide' | 'remove'
  action_reason: string
  action_at: string
  reason: string
  state: 'pending' | 'accepted' | 'rejected'
  created_at: string
  decided_at: string | null
  decision_reason: string | null
  review: ReviewRow | null
}

export const appealsApi = {
  submit: (id: string, reason: string) => accountRequest('/appeals', 'POST', { review_id: id, reason }),
  async list(admin: boolean, page: number) {
    const result = await accountRequest<{ data: ReviewAppeal[]; meta: { total: number; page_size: number } }>(
      `/${admin ? 'admin' : 'me'}/appeals?page=${page}`,
    )
    return { ...result, data: result.data.map((row) => ({ ...row, review: row.review ? fromRow(row.review) : null })) }
  },
  resolve: (id: string, accept: boolean, reason: string) =>
    accountRequest(`/admin/appeals/${id}/resolve`, 'POST', { accept, reason }),
}
