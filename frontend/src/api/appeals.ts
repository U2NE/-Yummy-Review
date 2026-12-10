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

interface AccountAppeal {
  id: string
  action_id: string
  action_at: string
  action_reason: string
  nickname: string
  reason: string
  state: ReviewAppeal['state']
  created_at: string
  decision_reason: string | null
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
  submitAccount: (id: string, reason: string) => accountRequest('/account-appeals', 'POST', { action_id: id, reason }),
  accountList: (admin: boolean, page: number) => accountRequest<{ data: AccountAppeal[]; meta: { total: number; page_size: number } }>(
    `/${admin ? 'admin' : 'me'}/account-appeals?page=${page}`,
  ),
  resolveAccount: (id: string, accept: boolean, reason: string) =>
    accountRequest(`/admin/account-appeals/${id}/resolve`, 'POST', { accept, reason }),
}
