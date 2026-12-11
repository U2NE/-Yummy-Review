import type { IncomingMessage } from 'node:http'
import { readId, readPage } from './catalog.ts'
import { ApiError, type Supabase } from './supabase.ts'
import { reviewPhotoIds, withReviewPhotos } from './review-media.ts'

type ReviewData = Record<string, unknown> & { photo_ids?: string[] }

export function accessToken(request: IncomingMessage, required = true): string | undefined {
  const authorization = request.headers.authorization
  if (!authorization && !required) return
  const token = authorization?.match(/^Bearer ([^\s]+)$/i)?.[1]
  if (!token) throw new ApiError(401, 'AUTH_REQUIRED', '로그인해 주세요.')
  return token
}

export async function readJson(request: IncomingMessage): Promise<Record<string, unknown>> {
  if (request.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw new ApiError(415, 'INVALID_INPUT', 'JSON 요청이 필요해요.')
  }
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    size += chunk.length
    if (size > 16_384) {
      request.resume()
      throw new ApiError(413, 'PAYLOAD_TOO_LARGE', '요청이 너무 커요.')
    }
    chunks.push(chunk)
  }
  let body: unknown
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new ApiError(400, 'INVALID_INPUT', 'JSON 요청을 확인해 주세요.')
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new ApiError(422, 'INVALID_INPUT', '리뷰 입력값을 확인해 주세요.')
  }
  return body as Record<string, unknown>
}

interface RatingRow {
  menu_id: string
  review_count: number
  rater_count: number
  rating: number | null
  taste_rating: number | null
  value_rating: number | null
  portion_rating: number | null
}

export interface RestaurantRatingRow {
  restaurant_id: string
  review_count: number
  rater_count: number
  rating: number | null
  items: Record<string, { rating: number | null; rater_count: number }>
}

const restaurantScoreKeys = new Set(['cleanliness_score', 'service_score', 'waiting_score', 'solo_score',
  'atmosphere_score', 'turnover_score'])
const writeFields = ['overall_score', 'taste_score', 'value_score', 'portion_score', 'comment', 'sponsored'] as const

function score(value: unknown, optional = false) {
  if (value == null && optional) return null
  if (typeof value === 'number' && value >= 1 && value <= 5 && Number.isInteger(value * 2)) return value
  throw new ApiError(422, 'INVALID_INPUT', '별점은 1점부터 5점까지 0.5점 단위로 입력해 주세요.')
}

function readRestaurantScores(value: unknown) {
  if (value != null && (typeof value !== 'object' || Array.isArray(value))) {
    throw new ApiError(422, 'INVALID_INPUT', '가게 리뷰의 항목별 점수를 확인해 주세요.')
  }
  const entries = Object.entries(value ?? {})
  if (entries.some(([key]) => !restaurantScoreKeys.has(key))) {
    throw new ApiError(422, 'INVALID_INPUT', '가게 리뷰의 항목별 점수를 확인해 주세요.')
  }
  return Object.fromEntries(entries.filter(([, rating]) => rating != null).map(([key, rating]) => [key, score(rating)]))
}

export function createReviews(db: Supabase) {
  async function signed(rpc: string, args: object, token: string | undefined) {
    const row = await db.rpc<ReviewData>(rpc, args, token)
    return (await withReviewPhotos(db, [row], token))[0]
  }
  const get = (reviewId: number, token: string | undefined) => signed('hanip_my_review', { p_review_id: reviewId }, token)
  return {
    me: (token: string | undefined) => db.rpc<object>('hanip_me', {}, token),
    changeNickname(input: Record<string, unknown>, token: string | undefined) {
      const { nickname } = input
      if (Object.keys(input).length !== 1 || typeof nickname !== 'string' || !nickname.trim() || [...nickname.trim()].length > 40) {
        throw new ApiError(422, 'INVALID_INPUT', '닉네임을 1~40자로 입력해 주세요.')
      }
      return db.rpc<object>('hanip_change_nickname', { p_nickname: nickname.trim() }, token)
    },
    async list(menuId: number | null, params: URLSearchParams, token?: string) {
      const { page, page_size, offset } = readPage(params)
      if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위가 올바르지 않아요.')
      const result = await db.rpc<{ items: ReviewData[]; total: number }>('hanip_menu_reviews', {
        p_menu_id: menuId, p_limit: page_size, p_offset: offset, p_mine: menuId === null,
      }, token)
      return { data: await withReviewPhotos(db, result.items, token), meta: { page, page_size, total: result.total } }
    },
    get,
    async revisions(id: number, params: URLSearchParams, token: string | undefined, reported = false) {
      const { page, page_size, offset } = readPage(params)
      if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.')
      const { items, total } = await db.rpc<{ items: object[]; total: number }>(reported ? 'hanip_reported_review_revisions' : 'hanip_my_review_revisions', {
        p_review_id: id, p_limit: page_size, p_offset: offset,
      }, token)
      return { data: items, meta: { page, page_size, total } }
    },
    async listRestaurant(id: number, params: URLSearchParams, token?: string, managed = false) {
      const { page, page_size, offset } = readPage(params)
      if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.')
      const result = await db.rpc<{ items: ReviewData[]; total: number }>('hanip_restaurant_reviews', {
        p_restaurant_id: id, p_limit: page_size, p_offset: offset, p_managed: managed,
      }, token)
      return { data: await withReviewPhotos(db, result.items, token), meta: { page, page_size, total: result.total } }
    },
    async saveRestaurant(body: Record<string, unknown>, id: number | null, token?: string) {
      const permitted = new Set(['review_type', 'overall_score', 'scores', 'comment', 'sponsored', 'photo_ids',
        id === null ? 'restaurant_id' : 'expected_updated_at'])
      if (id === null) {
        permitted.add('draft_id')
        permitted.add('expected_draft_updated_at')
      }
      const { scores, comment, expected_updated_at: expected, sponsored = false } = body
      if (Object.keys(body).some((key) => !permitted.has(key))
        || (comment != null && (typeof comment !== 'string' || [...comment].length > 1000))
        || typeof sponsored !== 'boolean'
        || (id !== null && (typeof expected !== 'string' || !Number.isFinite(Date.parse(expected))))) {
        throw new ApiError(422, 'INVALID_INPUT', '가게 리뷰 입력값을 확인해 주세요.')
      }
      const args = { p_restaurant_id: id === null ? readId(String(body.restaurant_id ?? '')) : null,
        p_rating: score(body.overall_score), p_scores: readRestaurantScores(scores),
        p_comment: comment ?? null, p_sponsored: sponsored, p_photo_ids: reviewPhotoIds(body.photo_ids) }
      if (body.draft_id !== undefined) {
        const version = body.expected_draft_updated_at
        if (typeof version !== 'string' || !Number.isFinite(Date.parse(version))) {
          throw new ApiError(422, 'INVALID_INPUT', '초안의 저장 시각을 확인해 주세요.')
        }
        return signed('hanip_post_restaurant_draft', {
          ...args, p_draft_id: readId(String(body.draft_id)), p_expected_updated_at: version,
        }, token)
      }
      return signed('hanip_save_restaurant_review_with_photos', { ...args, p_review_id: id, p_expected_updated_at: expected ?? null }, token)
    },
    async restaurantRatings(ids: number[]) {
      const ratings = new Map<number, RestaurantRatingRow>()
      for (let start = 0; start < ids.length; start += 100) {
        const rows = await db.rpc<RestaurantRatingRow[]>('hanip_restaurant_ratings', { p_ids: ids.slice(start, start + 100) })
        for (const row of rows) ratings.set(Number(row.restaurant_id), row)
      }
      return ratings
    },
    async drafts(params: URLSearchParams, token: string | undefined) {
      const { page, page_size, offset } = readPage(params)
      if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위를 확인해 주세요.')
      const menu = params.get('menu_id')
      const restaurant = params.get('restaurant_id')
      if (menu !== null && restaurant !== null) throw new ApiError(422, 'INVALID_INPUT', '초안 조회 대상은 하나만 선택해 주세요.')
      const filter = restaurant === null ? { p_menu_id: menu === null ? null : readId(menu) } : { p_restaurant_id: readId(restaurant) }
      const result = await db.rpc<{ items: ReviewData[]; total: number }>(restaurant === null ? 'hanip_list_drafts' : 'hanip_list_restaurant_drafts',
        { ...filter, p_limit: page_size, p_offset: offset }, token)
      return { data: await withReviewPhotos(db, result.items, token), meta: { page, page_size, total: result.total } }
    },
    async saveDraft(body: Record<string, unknown>, id: number | null, token: string | undefined) {
      const payload = body.payload
      const restaurant = body.review_type === 'restaurant'
      if (!payload || typeof payload !== 'object' || Array.isArray(payload)
        || (id === null && body.review_type !== 'menu' && !restaurant)
        || (restaurant && body.menu_id != null) || (!restaurant && body.restaurant_id != null)
        || (id !== null && (typeof body.expected_updated_at !== 'string' || !Number.isFinite(Date.parse(body.expected_updated_at))))) {
        throw new ApiError(422, 'INVALID_INPUT', '리뷰 초안 입력을 확인해 주세요.')
      }
      const input = payload as Record<string, unknown>
      const { comment, sponsored = false } = input
      const allowed = restaurant ? ['overall_score', 'scores', 'comment', 'sponsored'] : writeFields
      if ((comment != null && (typeof comment !== 'string' || [...comment].length > 1000))
        || typeof sponsored !== 'boolean'
        || Object.keys(input).some((field) => !(allowed as readonly string[]).includes(field))) {
        throw new ApiError(422, 'INVALID_INPUT', '리뷰 초안 입력을 확인해 주세요.')
      }
      if (restaurant) {
        return signed('hanip_save_restaurant_draft', {
          p_draft_id: id, p_restaurant_id: id === null ? readId(String(body.restaurant_id ?? '')) : null,
          p_expected_updated_at: body.expected_updated_at ?? null, p_rating: score(input.overall_score, true),
          p_scores: readRestaurantScores(input.scores), p_comment: comment ?? null,
          p_sponsored: sponsored, p_photo_ids: reviewPhotoIds(body.photo_ids),
        }, token)
      }
      return signed('hanip_save_draft_with_photos', {
        p_draft_id: id, p_menu_id: id === null ? readId(String(body.menu_id ?? '')) : null,
        p_expected_updated_at: body.expected_updated_at ?? null,
        p_overall_score: score(input.overall_score, true), p_taste_score: score(input.taste_score, true),
        p_value_score: score(input.value_score, true), p_portion_score: score(input.portion_score, true),
        p_comment: comment ?? null, p_sponsored: sponsored, p_photo_ids: reviewPhotoIds(body.photo_ids),
      }, token)
    },
    deleteDraft: (id: number, token: string | undefined) => db.rpc('hanip_delete_draft', { p_draft_id: id }, token),
    async save(body: Record<string, unknown>, reviewId: number | null, token: string | undefined) {
      const accepted = new Set<string>([...writeFields, 'review_type', 'photo_ids', reviewId === null ? 'menu_id' : 'expected_updated_at'])
      if (reviewId === null) {
        accepted.add('draft_id')
        accepted.add('expected_draft_updated_at')
      }
      if ((body.review_type !== undefined && body.review_type !== 'menu') || Object.keys(body).some((name) => !accepted.has(name))) {
        throw new ApiError(422, 'INVALID_INPUT', '리뷰에서 변경할 수 없는 항목이 있어요.')
      }
      const { comment, sponsored = false, expected_updated_at: updatedAt } = body
      if ((comment != null && (typeof comment !== 'string' || [...comment].length > 1000))
        || typeof sponsored !== 'boolean'
        || (reviewId !== null && (typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt))))) {
        throw new ApiError(422, 'INVALID_INPUT', '리뷰 입력값을 확인해 주세요.')
      }
      const current: Record<string, unknown> = reviewId !== null && writeFields.some((name) => !Object.hasOwn(body, name))
        ? await get(reviewId, token) : {}
      const input = { ...current, ...body }
      const contents = {
        p_menu_id: reviewId === null ? readId(String(body.menu_id ?? '')) : null,
        p_overall_score: score(input.overall_score), p_taste_score: score(input.taste_score, true),
        p_value_score: score(input.value_score, true), p_portion_score: score(input.portion_score, true),
        p_comment: input.comment ?? null, p_sponsored: input.sponsored ?? false,
      }
      if (body.draft_id !== undefined && (typeof body.expected_draft_updated_at !== 'string'
        || !Number.isFinite(Date.parse(body.expected_draft_updated_at)))) {
        throw new ApiError(422, 'INVALID_INPUT', '초안의 저장 시각을 확인해 주세요.')
      }
      return signed('hanip_save_review_with_photos', { ...contents,
        p_review_id: reviewId, p_expected_updated_at: reviewId === null ? null : updatedAt,
        p_draft_id: body.draft_id === undefined ? null : readId(String(body.draft_id)),
        p_expected_draft_updated_at: body.expected_draft_updated_at ?? null, p_photo_ids: reviewPhotoIds(body.photo_ids),
      }, token)
    },
    setDeleted: (reviewId: number, deleted: boolean, token: string | undefined) =>
      db.rpc<object>('hanip_set_review_deleted', { p_review_id: reviewId, p_deleted: deleted }, token),
    async ratings(menuIds: number[]) {
      const summaries = new Map<number, RatingRow>()
      for (let start = 0; start < menuIds.length; start += 100) {
        const rows = await db.rpc<RatingRow[]>('hanip_menu_ratings', { p_menu_ids: menuIds.slice(start, start + 100) })
        for (const row of rows) summaries.set(Number(row.menu_id), row)
      }
      return summaries
    },
  }
}

export type Reviews = ReturnType<typeof createReviews>
