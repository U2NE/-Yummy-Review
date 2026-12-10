import { accountRequest } from './reviews'

export type AccountAction = 'suspend' | 'restore' | 'grant_admin' | 'revoke_admin'

export interface AccountActionEntry {
  id: string
  target_id: string
  nickname: string
  action: AccountAction
  reason: string
  created_at: string
  executed_at: string | null
  approvals: number
  active_suspension?: boolean
  approved_by_me: boolean
}

export const accountActionsApi = {
  change: (user: string, action: AccountAction, reason: string) =>
    accountRequest<{ data: AccountActionEntry }>('/admin/account-actions', 'POST', { user_id: user, action, reason }),
  list: (admin: boolean, page: number) =>
    accountRequest<{ data: AccountActionEntry[]; meta: { total: number; page_size: number } }>(
      `/${admin ? 'admin' : 'me'}/account-actions?page=${page}`,
    ),
  approve: (id: string) => accountRequest<{ data: AccountActionEntry }>(`/admin/account-actions/${id}/approve`, 'POST'),
}
