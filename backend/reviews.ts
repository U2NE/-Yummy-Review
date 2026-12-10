import type { IncomingMessage } from 'node:http'
import { readId, readPage } from './catalog.ts'
import { ApiError, type Supabase } from './supabase.ts'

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

const writeFields = ['overall_score', 'taste_score', 'value_score', 'portion_score', 'comment', 'sponsored'] as const

function score(value: unknown, optional = false) {
  if (value == null && optional) return null
  if (typeof value === 'number' && value >= 1 && value <= 5 && Number.isInteger(value * 2)) return value
  throw new ApiError(422, 'INVALID_INPUT', '별점은 1점부터 5점까지 0.5점 단위로 입력해 주세요.')
}

export function createReviews(db: Supabase) {
  const get = (reviewId: number, token: string | undefined) =>
    db.rpc<Record<string, unknown>>('hanip_my_review', { p_review_id: reviewId }, token)
  return {
    me: (token: string | undefined) => db.rpc<object>('hanip_me', {}, token),
    async list(menuId: number | null, params: URLSearchParams, token?: string) {
      const { page, page_size, offset } = readPage(params)
      if (offset > 2_147_483_647) throw new ApiError(400, 'INVALID_INPUT', '페이지 범위가 올바르지 않아요.')
      const result = await db.rpc<{ items: object[]; total: number }>('hanip_menu_reviews', {
        p_menu_id: menuId, p_limit: page_size, p_offset: offset, p_mine: menuId === null,
      }, token)
      return { data: result.items, meta: { page, page_size, total: result.total } }
    },
    get,
    async save(body: Record<string, unknown>, reviewId: number | null, token: string | undefined) {
      const accepted = new Set<string>([...writeFields, reviewId === null ? 'menu_id' : 'expected_updated_at'])
      if (Object.keys(body).some((name) => !accepted.has(name))) {
        throw new ApiError(422, 'INVALID_INPUT', '리뷰에서 변경할 수 없는 항목이 있어요.')
      }
      const { comment, sponsored = false, expected_updated_at: updatedAt } = body
      if ((comment != null && (typeof comment !== 'string' || [...comment].length > 1000))
        || typeof sponsored !== 'boolean'
        || (reviewId !== null && (typeof updatedAt !== 'string' || !Number.isFinite(Date.parse(updatedAt))))) {
        throw new ApiError(422, 'INVALID_INPUT', '리뷰 입력값을 확인해 주세요.')
      }
      const current = reviewId !== null && writeFields.some((name) => !Object.hasOwn(body, name))
        ? await get(reviewId, token) : {}
      const input = { ...current, ...body }
      return db.rpc<object>('hanip_save_review', {
        p_menu_id: reviewId === null ? readId(String(body.menu_id ?? '')) : null,
        p_review_id: reviewId, p_expected_updated_at: reviewId === null ? null : updatedAt,
        p_overall_score: score(input.overall_score), p_taste_score: score(input.taste_score, true),
        p_value_score: score(input.value_score, true), p_portion_score: score(input.portion_score, true),
        p_comment: input.comment ?? null, p_sponsored: input.sponsored ?? false,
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
