import { accountRequest } from './reviews'
import type { Id } from '../types'

export type PublicationStatus = 'pending' | 'published' | 'rejected'

interface Input {
  name: string
  address: string
  location_category_id: Id
  walk_minutes: number
  food_category_ids: Id[]
  phone?: string
  is_cafeteria: boolean
  building?: string
  contractor?: string
  solo_friendly: boolean | null
}

export interface RestaurantRequest {
  id: string
  name: string
  address: string
  region: string
  location_label?: string | null
  walk_minutes: number
  food_codes: string[]
  food_labels?: string[] | null
  phone: string | null
  is_cafeteria: boolean
  building: string | null
  contractor: string | null
  solo_friendly: boolean | null
  publication_status: PublicationStatus
  restaurant_id: string | null
  reason: string | null
  created_at: string
}

export const restaurantRequestsApi = {
  async submit(input: Input) {
    return (await accountRequest<{ data: RestaurantRequest }>('/restaurant-requests', 'POST', input)).data
  },
  list: (page: number, admin = false) => accountRequest<{ data: RestaurantRequest[]; meta: { total: number; page_size: number } }>(
    `/${admin ? 'admin' : 'me'}/restaurant-requests?page=${page}`),
  decide: (id: string, decision: 'approve' | 'reject', reason: string) => accountRequest(
    `/admin/restaurant-requests/${encodeURIComponent(id)}/${decision}`, 'POST', { reason }),
}
