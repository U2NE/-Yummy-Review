import { accountRequest } from './reviews'
import type { Id, RestaurantHours, ReviewPhoto } from '../types'

export const menuCorrectionFields = [
  ['price_krw', '가격'], ['name', '메뉴 이름'], ['portion', '제공량'], ['sale_status', '판매 상태'],
] as const
export const restaurantCorrectionFields = [
  ['address', '주소'], ['phone', '대표 전화'], ['name', '가게 이름'], ['walk_minutes', '도보 시간'],
  ['hours', '정기 영업시간'], ['day_override', '임시 휴무·영업시간 변경'],
] as const

export type CorrectionField = (typeof menuCorrectionFields | typeof restaurantCorrectionFields)[number][0]
export type CorrectionDecision = 'apply' | 'reject' | 'escalate'
export interface CorrectionSlot {
  weekday: number
  slot_no: number
  opens_at: string
  closes_at: string
  closes_next_day: boolean
}

export interface HoursCorrection { season: RestaurantHours['season']; slots: CorrectionSlot[] }
export type DateCorrection = { service_date: string } & ({ remove: true } | {
  is_closed: boolean
  opens_at: string | null
  closes_at: string | null
  closes_next_day: boolean
})
export type ScheduleCorrection = HoursCorrection | DateCorrection
export type CorrectionValue = number | string | ScheduleCorrection | null

export interface CorrectionEntry {
  id: string
  restaurant_id: string
  restaurant_name: string
  menu_id: string | null
  menu_name: string | null
  field_name: CorrectionField
  state: 'pending' | 'applied' | 'rejected'
  original_value: CorrectionValue
  proposed_value: CorrectionValue
  current_value: CorrectionValue
  needs_admin: boolean
  created_at: string
  due_at: string
  decided_at: string | null
  decision_reason: string | null
  escalation_reason: string | null
  photo_assets: ReviewPhoto[]
}

export const correctionsApi = {
  submit: (target: { restaurantId?: Id; menuId?: Id }, field: CorrectionField, proposed: CorrectionValue, ids: string[]) =>
    accountRequest('/corrections', 'POST', {
      ...(target.menuId ? { menu_id: target.menuId } : { restaurant_id: target.restaurantId }),
      field_name: field, proposed_value: proposed, media_ids: ids,
    }),
  list: (scope: 'mine' | 'owner' | 'admin', page: number, restaurantId?: Id) => {
    const path = scope === 'owner' ? `/manage/restaurants/${restaurantId}/corrections`
      : scope === 'admin' ? '/admin/corrections' : '/me/corrections'
    return accountRequest<{ data: CorrectionEntry[] }>(`${path}?page=${page}`)
  },
  resolve: (id: string, decision: CorrectionDecision, reason: string, current: CorrectionValue) =>
    accountRequest(`/manage/corrections/${id}/resolve`, 'POST', { decision, reason, expected_current_value: current }),
}
