import type { Id } from '../types'
import { accountRequest } from './reviews'

export interface OwnerRequest {
  id: string
  restaurant_id: string
  restaurant_name: string
  restaurant_address: string | null
  restaurant_phone: string | null
  note: string | null
  state: 'pending' | 'approved' | 'rejected'
  created_at: string
  decided_at: string | null
  decision_reason: string | null
  has_applicant: boolean
}

export const ownerRequestsApi = {
  submit: (id: Id, note: string) =>
    accountRequest('/owner-requests', 'POST', { restaurant_id: id, note }),
  list: (admin: boolean, page: number) =>
    accountRequest<{ data: OwnerRequest[]; meta: { total: number; page_size: number } }>(
      `/${admin ? 'admin' : 'me'}/owner-requests?page=${page}`,
    ),
  decide: (id: string, approve: boolean, phoneVerified: boolean, reason: string) =>
    accountRequest(`/admin/owner-requests/${id}/decision`, 'POST', { approve, phone_verified: phoneVerified, reason }),
}
