import { readId, readPage } from './catalog.ts'
import { reviewPhotoIds, withReviewPhotos } from './review-media.ts'
import { ApiError, type Supabase } from './supabase.ts'

const fields = new Set(['name', 'price_krw', 'portion', 'sale_status', 'address', 'phone', 'walk_minutes', 'hours', 'day_override'])
type Correction = Record<string, unknown> & { photo_ids?: string[] }
const isRecord = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)

export function createCorrections(db: Supabase) {
  return {
    async submit(body: Record<string, unknown>, token?: string) {
      const { restaurant_id: restaurant, menu_id: menu, field_name: field, proposed_value: value } = body
      const photos = reviewPhotoIds(body.media_ids)
      const schedule = field === 'hours' || field === 'day_override'
      if ((restaurant == null) === (menu == null) || typeof field !== 'string' || !fields.has(field)
        || (schedule ? menu != null || !isRecord(value) : typeof value !== 'string' && typeof value !== 'number')) {
        throw new ApiError(422, 'INVALID_INPUT', '정정할 항목과 제안 내용을 확인해 주세요.')
      }
      if (!photos?.length) throw new ApiError(422, 'EVIDENCE_REQUIRED', '근거 사진을 첨부해 주세요.')
      const data = await db.rpc<Correction>('hanip_submit_correction', {
        p_restaurant_id: restaurant == null ? null : readId(String(restaurant)),
        p_menu_id: menu == null ? null : readId(String(menu)),
        p_field: field, p_value: value, p_photo_ids: photos,
      }, token)
      return (await withReviewPhotos(db, [data], token))[0]
    },
    async list(scope: 'mine' | 'owner' | 'admin', restaurantId: number | null, params: URLSearchParams, token?: string) {
      const { page, page_size, offset } = readPage(params)
      if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.')
      const data = await db.rpc<Correction[]>('hanip_list_corrections', {
        p_scope: scope, p_restaurant_id: restaurantId, p_limit: page_size, p_offset: offset,
      }, token)
      return { data: await withReviewPhotos(db, data, token), meta: { page, page_size } }
    },
    async resolve(id: number, body: Record<string, unknown>, token?: string) {
      const { decision, reason, expected_current_value: expected } = body
      if (!['apply', 'reject', 'escalate'].includes(String(decision)) || typeof reason !== 'string'
        || !reason.trim() || [...reason.trim()].length > 500
        || (decision === 'apply' && !(expected === null || typeof expected === 'number' || typeof expected === 'string' || isRecord(expected)))) {
        throw new ApiError(422, 'INVALID_INPUT', '처리 방식과 사유를 확인해 주세요.')
      }
      const data = await db.rpc<Correction>('hanip_resolve_correction', {
        p_id: id, p_decision: decision, p_reason: reason.trim(), p_expected: expected ?? null,
      }, token)
      return (await withReviewPhotos(db, [data], token))[0]
    },
  }
}
