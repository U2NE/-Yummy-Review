import type { DayOverride, Id, Menu, MenuType, Restaurant, RestaurantHours } from '../types'
import { accountRequest, hasLiveReviews } from './reviews'

export const hasLiveManagement = hasLiveReviews && import.meta.env.VITE_HANIP_MANAGEMENT_ENABLED === 'true'
export type CategoryKind = 'menu_types' | 'locations' | 'foods' | 'tags'

export const managedStatuses = [
  ['on_sale', '판매 중'], ['seasonal', '시즌 한정'], ['discontinued', '판매 종료'], ['unreleased', '출시 전 비공개'],
] as const

export const menuCategories = [
  ['KOREAN', '한식'], ['WESTERN', '양식'], ['CHINESE', '중식'], ['JAPANESE', '일식'],
  ['SNACK', '분식'], ['PUB', '주점'], ['CAFE', '카페'], ['OTHER', '기타'],
] as const

interface MenuInput {
  name: string
  price_krw: number
  sale_status: typeof managedStatuses[number][0]
  soldout_today: boolean
  cuisine_category?: typeof menuCategories[number][0]
  menu_type_id?: Id | null
  portion?: string | null
  photo_id?: string | null
  details?: {
    spiciness: number | null
    saltiness: number | null
    oiliness: number | null
    solo_order: boolean | null
    small_portion: boolean | null
    components: string[]
    season_start: string | null
    season_end: string | null
  }
}

interface PriceChange {
  old_price: number | null
  new_price: number
  changed_at: string
  actor_name: string
}

export interface HoursSnapshot {
  slots: RestaurantHours[]
  overrides: DayOverride[]
  verified_at: string | null
}

export interface ServicePeriod {
  start_date: string
  end_date: string
  season: RestaurantHours['season']
}

export type ManagerRole = 'owner' | 'staff' | 'contractor'

export interface RestaurantManager {
  user_id: string
  nickname: string
  manager_role: ManagerRole
  granted_at: string
  phone_verified_at: string | null
}

export interface RestaurantInsights {
  menus: Array<{ menu_id: string; name: string; rating: number | null; rater_count: number; review_count: number }>
  popular: Array<{ menu_id: string; name: string; rater_count: number }>
  weekly: Array<{ week_start: string; review_type: 'restaurant' | 'menu'; menu_id: string | null; rating: number | null; rater_count: number }>
  phrases: Array<{ text: string; count: number }>
}

export const managementApi = {
  async insights(id: Id, from: string, to: string) {
    return (await accountRequest<{ data: RestaurantInsights }>(`/manage/restaurants/${id}/stats?${new URLSearchParams({ from, to })}`)).data
  },
  async restaurants() {
    return (await accountRequest<{ data: Restaurant[] }>('/owner/restaurants')).data
  },
  async menus(id: Id) {
    return (await accountRequest<{ data: Menu[] }>(`/owner/restaurants/${id}/menus`)).data
  },
  async save(restaurantId: Id, menu: Menu | null, input: MenuInput) {
    const path = menu ? `/manage/menus/${menu.id}` : `/manage/restaurants/${restaurantId}/menus`
    await accountRequest(path, menu ? 'PATCH' : 'POST', { ...input, expected_updated_at: menu?.updatedAt })
  },
  async history(id: Id) {
    return (await accountRequest<{ data: PriceChange[] }>(`/manage/menus/${id}/price-history`)).data
  },
  async hours(id: Id) {
    return (await accountRequest<{ data: HoursSnapshot }>(`/manage/restaurants/${id}/hours`)).data
  },
  async replaceHours(id: Id, season: RestaurantHours['season'], slots: RestaurantHours[], expectedVerifiedAt: string | null) {
    return accountRequest(`/manage/restaurants/${id}/hours`, 'PUT', { season, expected_verified_at: expectedVerifiedAt,
      slots: slots.map(({ weekday, slotNo, opensAt, closesAt, closesNextDay }) => ({
        weekday, slot_no: slotNo, opens_at: opensAt, closes_at: closesAt, closes_next_day: closesNextDay,
      })) })
  },
  async changeOverride(id: Id, data: DayOverride, expectedVerifiedAt: string | null) {
    return accountRequest(`/manage/restaurants/${id}/overrides/${data.serviceDate}`, 'PUT', {
      is_closed: data.isClosed, opens_at: data.opensAt, closes_at: data.closesAt,
      closes_next_day: data.closesNextDay ?? false, expected_verified_at: expectedVerifiedAt,
    })
  },
  async removeOverride(id: Id, date: string, expectedVerifiedAt: string | null) {
    const query = expectedVerifiedAt ? `?expected_verified_at=${encodeURIComponent(expectedVerifiedAt)}` : ''
    return accountRequest(`/manage/restaurants/${id}/overrides/${date}${query}`, 'DELETE')
  },
  async periods() {
    return (await accountRequest<{ data: ServicePeriod[] }>('/admin/service-seasons')).data
  },
  async replacePeriods(periods: ServicePeriod[]) {
    return accountRequest('/admin/service-seasons', 'PUT', { periods })
  },
  async categories(kind: CategoryKind) {
    return (await accountRequest<{ data: MenuType[] }>(`/admin/categories/${kind}`)).data
  },
  async changeCategory(kind: CategoryKind, id: Id | null, name: string) {
    await accountRequest(id === null ? `/admin/categories/${kind}` : `/admin/categories/${kind}/${id}`,
      id === null ? 'POST' : 'PATCH', { name })
  },
  async removeCategory(kind: CategoryKind, id: Id) {
    await accountRequest(`/admin/categories/${kind}/${id}`, 'DELETE')
  },
  async replaceTags(id: Id, tags: Id[], expected: Id[]) {
    await accountRequest(`/manage/restaurants/${id}/tags`, 'PUT', { tag_ids: tags, expected_tag_ids: expected })
  },
  async changeReply(id: Id, method: 'POST' | 'PATCH' | 'DELETE', body: string) {
    await accountRequest(`/manage/reviews/${id}/reply`, method, method === 'DELETE' ? undefined : { body })
  },
  async managers(id: Id) {
    return (await accountRequest<{ data: RestaurantManager[] }>(`/manage/restaurants/${id}/managers`)).data
  },
  async setClosed(id: Id, closed: boolean, reason: string) {
    await accountRequest(`/manage/restaurants/${id}/status`, 'PUT', { closed, reason })
  },
  async changeManager(id: Id, grant: boolean, user: string, role: ManagerRole, reason: string, phoneVerified: boolean) {
    await accountRequest(`/manage/restaurants/${id}/managers`, grant ? 'POST' : 'DELETE', {
      user_id: user, manager_role: role, reason, phone_verified: phoneVerified,
    })
  },
}
