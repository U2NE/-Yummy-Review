import { ApiError, validUuid, type Supabase } from './supabase.ts'
import type { SaleStatus } from '../frontend/src/types.ts'
import { readId } from './catalog.ts'
import { validDate } from './hours.ts'

interface Access {
  is_server_admin: boolean
  owner_restaurant_ids: number[]
  managed_restaurant_ids: number[]
}

interface Operations {
  menu_id: string
  sale_status: SaleStatus
  price_verified_at: string | null
  soldout_on: string | null
}

function menuDetails(value: unknown, seasonal: boolean) {
  if (value === undefined && !seasonal) return null
  const invalid = () => new ApiError(422, 'INVALID_INPUT', '메뉴 특징과 시즌 판매 날짜를 확인해 주세요.')
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw invalid()
  const { spiciness, saltiness, oiliness, solo_order, small_portion, components, season_start, season_end } =
    value as Record<string, unknown>
  if ([spiciness, saltiness, oiliness].some((item) => item != null
    && (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > 3))
    || [solo_order, small_portion].some((item) => item != null && typeof item !== 'boolean')
    || !Array.isArray(components) || components.length > 15
    || components.some((item) => typeof item !== 'string' || !item.trim() || [...item.trim()].length > 100)) throw invalid()
  if (seasonal && (typeof season_start !== 'string' || typeof season_end !== 'string'
    || !/^\d{4}-\d{2}-\d{2}$/.test(season_start) || !/^\d{4}-\d{2}-\d{2}$/.test(season_end)
    || season_start > season_end)) throw invalid()
  return {
    spiciness, saltiness, oiliness, solo_order, small_portion, components: components.map((item: string) => item.trim()),
    season_start: seasonal ? season_start : null, season_end: seasonal ? season_end : null,
  }
}

export function createManagement(db: Supabase) {
  async function access(token: string | undefined): Promise<Access> {
    const [roles] = await db.rpc<Access[]>('hanip_management_access', {}, token)
    return roles ?? { is_server_admin: false, owner_restaurant_ids: [], managed_restaurant_ids: [] }
  }

  return {
    access,
    insights(restaurantId: number, params: URLSearchParams, token?: string) {
      const from = params.get('from'), to = params.get('to')
      if (!validDate(from) || !validDate(to) || from > to) {
        throw new ApiError(422, 'INVALID_INPUT', '통계 조회 기간을 확인해 주세요.')
      }
      return db.rpc('hanip_restaurant_insights', { p_restaurant_id: restaurantId, p_from: from, p_to: to }, token)
    },
    async requireRestaurant(restaurantId: number, token: string | undefined) {
      const roles = await access(token)
      if (!roles.is_server_admin && !roles.managed_restaurant_ids.includes(restaurantId)) {
        throw new ApiError(403, 'FORBIDDEN', '이 가게를 관리할 권한이 없어요.')
      }
    },
    managers(id: number, token: string | undefined) {
      return db.rpc('hanip_restaurant_managers', { p_restaurant_id: id }, token)
    },
    setClosed(id: number, input: Record<string, unknown>, token: string | undefined) {
      const { closed, reason } = input
      if (typeof closed !== 'boolean' || typeof reason !== 'string' || !reason.trim() || [...reason.trim()].length > 500) {
        throw new ApiError(422, 'INVALID_INPUT', '폐업 처리 또는 영업 재개 사유를 입력해 주세요.')
      }
      return db.rpc('hanip_set_restaurant_closed', { p_restaurant_id: id, p_closed: closed, p_reason: reason.trim() }, token)
    },
    changeManager(id: number, grant: boolean, input: Record<string, unknown>, token: string | undefined) {
      const { user_id: user, manager_role: role, phone_verified: verified, reason } = input
      if (typeof user !== 'string' || !validUuid(user.trim().toLowerCase())
        || (role !== 'owner' && role !== 'staff' && role !== 'contractor')
        || typeof reason !== 'string' || !reason.trim() || [...reason.trim()].length > 500) {
        throw new ApiError(422, 'INVALID_INPUT', '계정 ID, 권한과 처리 사유를 확인해 주세요.')
      }
      return db.rpc('hanip_change_restaurant_manager', {
        p_restaurant_id: id, p_user_id: user.trim(), p_role: role, p_grant: grant,
        p_phone_verified: verified === true, p_reason: reason.trim(),
      }, token)
    },
    async operations(ids: number[], token?: string) {
      const result = new Map<number, Operations>()
      for (let start = 0; start < ids.length; start += 100) {
        const rows = await db.rpc<Operations[]>('hanip_menu_operations', { p_menu_ids: ids.slice(start, start + 100) }, token)
        for (const row of rows) result.set(Number(row.menu_id), row)
      }
      return result
    },
    async save(restaurantId: number | null, menuId: number | null, input: Record<string, unknown>, token: string | undefined) {
      const { name, price_krw: price, sale_status: saleStatus, soldout_today: soldout,
        expected_updated_at: updatedAt, cuisine_category: category, menu_type_id: type, portion, photo_id: photo,
        details } = input
      if (typeof name !== 'string' || !name.trim() || [...name.trim()].length > 160
        || typeof price !== 'number' || !Number.isInteger(price) || price < 0 || price > 2_147_483_647
        || (saleStatus !== 'on_sale' && saleStatus !== 'discontinued' && saleStatus !== 'unreleased' && saleStatus !== 'seasonal')
        || typeof soldout !== 'boolean' || (soldout && saleStatus !== 'on_sale' && saleStatus !== 'seasonal')
        || (photo != null && !validUuid(photo))
        || (portion != null && (typeof portion !== 'string' || [...portion.trim()].length > 80))
        || (menuId !== null && (typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt))))
        || (category !== undefined && (typeof category !== 'string'
          || !['KOREAN', 'WESTERN', 'CHINESE', 'JAPANESE', 'SNACK', 'PUB', 'CAFE', 'OTHER'].includes(category)))) {
        throw new ApiError(422, 'INVALID_INPUT', '메뉴 이름, 가격과 판매 상태를 확인해 주세요.')
      }
      const args = {
        p_restaurant_id: restaurantId, p_menu_id: menuId, p_expected_updated_at: updatedAt ?? null,
        p_name: name.trim(), p_price: price, p_sale_status: saleStatus, p_soldout_today: soldout, p_category: category ?? null,
        p_set_type: type !== undefined, p_menu_type_id: type == null ? null : readId(String(type)),
        p_set_portion: portion !== undefined, p_portion: portion ?? null,
      }
      const validatedDetails = menuDetails(details, saleStatus === 'seasonal')
      if (validatedDetails) return db.rpc<object>('hanip_save_menu_details', {
        ...args, p_set_photo: photo !== undefined, p_photo_id: photo ?? null, p_details: validatedDetails,
      }, token)
      return photo === undefined ? db.rpc<object>('hanip_save_menu_with_type', args, token)
        : db.rpc<object>('hanip_managed_menu_save_photo', { ...args, p_set_photo: true, p_photo_id: photo }, token)
    },
    changeCategory(kind: 'menu_types' | 'locations' | 'foods' | 'tags', id: number | null, name: unknown, remove: boolean, token?: string) {
      if (!remove && (typeof name !== 'string' || !name.trim() || [...name.trim()].length > 80)) {
        throw new ApiError(422, 'INVALID_INPUT', '분류 이름을 확인해 주세요.')
      }
      const args = { p_id: id, p_name: name ?? null, p_delete: remove }
      return kind === 'menu_types' ? db.rpc('hanip_change_menu_type', args, token)
        : db.rpc('hanip_change_catalog_category', { ...args, p_kind: kind }, token)
    },
    replaceTags(id: number, input: Record<string, unknown>, token?: string) {
      const { tag_ids: tags, expected_tag_ids: expected } = input
      if (!Array.isArray(tags) || !Array.isArray(expected)) {
        throw new ApiError(422, 'INVALID_INPUT', '가게 태그 선택을 확인해 주세요.')
      }
      return db.rpc('hanip_replace_restaurant_tags', {
        p_restaurant_id: id, p_ids: tags.map((value) => readId(String(value))),
        p_expected: expected.map((value) => readId(String(value))),
      }, token)
    },
    reply(id: number, action: 'create' | 'update' | 'remove', body: unknown, token?: string) {
      if (action !== 'remove' && (typeof body !== 'string' || !body.trim() || [...body.trim()].length > 500)) {
        throw new ApiError(422, 'INVALID_INPUT', '답글을 1자부터 500자까지 입력해 주세요.')
      }
      return db.rpc('hanip_change_owner_reply', { p_review_id: id, p_action: action, p_body: body }, token)
    },
    async history(id: number, token: string | undefined) {
      const rows: unknown[] = []
      for (let offset = 0; ; offset += 100) {
        const page = await db.rpc<unknown[]>('hanip_menu_price_history', { p_menu_id: id, p_limit: 100, p_offset: offset }, token)
        rows.push(...page)
        if (page.length < 100) return rows
      }
    },
  }
}

export type Management = ReturnType<typeof createManagement>
