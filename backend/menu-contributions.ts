import { readId, readPage } from './catalog.ts'
import { withReviewPhotos } from './review-media.ts'
import { ApiError, validMediaId, type Supabase } from './supabase.ts'

const cuisines = new Set(['KOREAN', 'WESTERN', 'CHINESE', 'JAPANESE', 'SNACK', 'PUB', 'CAFE', 'OTHER'])

export function createMenuContributions(db: Supabase) {
  return {
    submit(input: Record<string, unknown>, token?: string) {
      const { restaurant_id: restaurant, name, price_krw: price, cuisine_category: category, photo_id: photo } = input
      if (typeof name !== 'string' || !name.trim() || [...name.trim()].length > 100
        || typeof price !== 'number' || !Number.isSafeInteger(price) || price < 0 || price > 2_147_483_647
        || typeof category !== 'string' || !cuisines.has(category) || !validMediaId(photo)) {
        throw new ApiError(422, 'INVALID_INPUT', '메뉴 이름, 가격, 음식 분류와 사진을 확인해 주세요.')
      }
      return db.rpc<object>('hanip_contribute_menu', {
        p_restaurant_id: readId(String(restaurant ?? '')), p_name: name.trim(), p_price: price,
        p_category: category, p_photo_id: photo,
      }, token)
    },
    async list(params: URLSearchParams, token?: string) {
      const { page, page_size, offset } = readPage(params)
      if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.')
      const data = await db.rpc<Array<{ photo_ids?: string[] }>>('hanip_pending_menu_contributions', {
        p_limit: page_size, p_offset: offset,
      }, token)
      return { data: await withReviewPhotos(db, data, token), meta: { page, page_size } }
    },
    decide(id: number, input: Record<string, unknown>, token?: string) {
      const { approve, reason, expected_updated_at: expected } = input
      if (typeof approve !== 'boolean' || typeof reason !== 'string' || !reason.trim() || [...reason.trim()].length > 500
        || typeof expected !== 'string' || !Number.isFinite(Date.parse(expected))) {
        throw new ApiError(422, 'INVALID_INPUT', '승인 여부와 처리 사유를 확인해 주세요.')
      }
      return db.rpc('hanip_decide_menu_contribution', {
        p_menu_id: id, p_approve: approve, p_reason: reason.trim(), p_expected_updated_at: expected,
      }, token)
    },
  }
}
