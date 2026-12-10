import type { Id, ReviewPhoto } from '../types'
import { accountRequest } from './reviews'

interface PendingMenu {
  id: string
  restaurant_id: string
  restaurant_name: string
  name: string
  price_krw: number
  created_at: string
  updated_at: string
  photo_assets: ReviewPhoto[]
}

export const menuContributionsApi = {
  async submit(restaurantId: Id, name: string, price: number, category: string, photoId: string) {
    return (await accountRequest<{ data: { id: string } }>('/menu-contributions', 'POST', {
      restaurant_id: restaurantId, name, price_krw: price, cuisine_category: category, photo_id: photoId,
    })).data
  },
  async pending(page: number) {
    return (await accountRequest<{ data: PendingMenu[] }>(`/admin/menu-contributions?page=${page}`)).data
  },
  decide: (id: string, approve: boolean, reason: string, expected: string) =>
    accountRequest(`/admin/menu-contributions/${id}/decision`, 'POST', { approve, reason, expected_updated_at: expected }),
}
