import { createClient } from '@supabase/supabase-js'
import type { Id, MenuReview, RestaurantReview, Review, ReviewPhoto } from '../types'
import type { MenuReviewInput } from './types'
import { request, RequestError } from './request'

const {
  VITE_HANIP_API_BASE: base,
  VITE_HANIP_REVIEWS_ENABLED: enabled,
  VITE_SUPABASE_URL: url,
  VITE_SUPABASE_PUBLISHABLE_KEY: key,
} = import.meta.env

export const auth = base && url && key
  ? createClient(url, key, { auth: { storageKey: 'hanip-auth-v1' } })
  : null
export const hasLiveAuth = Boolean(auth)
export const hasLiveReviews = hasLiveAuth && enabled === 'true'
export const hasLiveReviewMedia = hasLiveReviews && import.meta.env.VITE_HANIP_REVIEW_MEDIA_ENABLED === 'true'

export interface Member {
  user_id: string
  nickname: string
  school_verified: boolean
  writing_enabled: boolean
  writing_suspended?: boolean
  is_server_admin?: boolean
  owner_restaurant_ids?: Id[]
  managed_restaurant_ids?: Id[]
}

export interface ReviewRow {
  id: string
  menu_id: string | null
  restaurant_id?: string | null
  review_type?: 'menu' | 'restaurant'
  restaurant_scores?: Record<string, number>
  reply?: { body: string; created_at: string; updated_at?: string; owned_by_me?: boolean } | null
  nickname: string
  overall_score: number
  taste_score: number | null
  value_score: number | null
  portion_score: number | null
  comment: string | null
  sponsored: boolean
  price_at_write: number | null
  is_edited: boolean
  owned_by_me: boolean
  created_at: string
  updated_at: string
  deleted_at: string | null
  restorable_until: string | null
  moderation_status?: MenuReview['moderationStatus']
  decision_reason?: string | null
  rating_hold?: boolean
  photo_assets?: ReviewPhoto[]
}

interface ReviewPage {
  data: ReviewRow[]
  meta: { page: number; page_size: number; total: number }
}

export interface ReviewRevision {
  revision_no: number
  edited_at: string
  snapshot: Partial<Pick<ReviewRow, 'overall_score' | 'taste_score' | 'value_score' | 'portion_score' |
    'restaurant_scores' | 'comment' | 'sponsored' | 'updated_at'>> & { photo_ids?: string[] }
}

export type DraftInput = Omit<MenuReviewInput, 'overallScore'> & { overallScore: number | null }
export type PhotoPurpose = 'review' | 'evidence' | { restaurantId: Id; memberSubmission: boolean }
export interface ReviewDraft {
  id: string
  review_type: 'menu' | 'restaurant'
  menu_id: string | null
  menu_name: string | null
  restaurant_id: string
  restaurant_name: string
  updated_at: string
  photo_assets?: ReviewPhoto[]
  payload: {
    overall_score: number | null
    taste_score: number | null
    value_score: number | null
    portion_score: number | null
    scores?: Record<string, number>
    comment: string | null
    sponsored: boolean
  }
}

interface RestaurantDraftInput {
  overall_score: number | null
  scores: Record<string, number>
  comment?: string
  sponsored: boolean
}

export function fromRow(row: ReviewRow): Review {
  const id = Number(row.id)
  const target = Number(row.review_type === 'restaurant' ? row.restaurant_id : row.menu_id)
  if (![id, target].every((value) => Number.isSafeInteger(value) && value > 0)) {
    throw new Error('지원하지 않는 리뷰 식별자예요.')
  }
  const shared: Omit<MenuReview, 'menuId' | 'reviewType' | 'priceAtWrite'> = {
    id, author: { nickname: row.nickname }, overallScore: row.overall_score,
    comment: row.comment ?? undefined, photos: row.photo_assets?.map(({ url }) => url).filter(Boolean) ?? [],
    photoAssets: row.photo_assets, sponsored: row.sponsored,
    edited: row.is_edited, ownedByMe: row.owned_by_me, createdAt: row.created_at, updatedAt: row.updated_at,
    restorableUntil: row.restorable_until ?? undefined, moderationStatus: row.moderation_status,
    decisionReason: row.decision_reason ?? undefined,
    ratingHold: row.rating_hold,
    status: row.deleted_at || row.moderation_status === 'removed' ? 'deleted'
      : row.moderation_status && row.moderation_status !== 'published' ? 'hidden' : 'public',
    reply: row.reply ? { authorName: '가게 관리자', body: row.reply.body, createdAt: row.reply.created_at,
      updatedAt: row.reply.updated_at, ownedByMe: row.reply.owned_by_me } : undefined,
  }
  if (row.review_type === 'restaurant') {
    const scores = row.restaurant_scores
    return { ...shared, reviewType: 'restaurant', restaurantId: target,
      cleanlinessScore: scores?.cleanliness_score, serviceScore: scores?.service_score, waitScore: scores?.waiting_score,
      soloScore: scores?.solo_score, atmosphereScore: scores?.atmosphere_score, turnoverScore: scores?.turnover_score }
  }
  return { ...shared, reviewType: 'menu', menuId: target, priceAtWrite: row.price_at_write,
    tasteScore: row.taste_score ?? undefined, valueScore: row.value_score ?? undefined, portionScore: row.portion_score ?? undefined }
}

function call<T>(path: string, token?: string, method = 'GET', body?: object) {
  const headers = new Headers()
  if (token) headers.set('authorization', `Bearer ${token}`)
  if (body !== undefined) headers.set('content-type', 'application/json')
  return request<T>(base, path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
}

async function token(required: boolean) {
  const session = await auth?.auth.getSession()
  const value = session?.data.session?.access_token
  if (!value && required) throw new Error('로그인해 주세요.')
  return value
}

export async function accountRequest<T>(path: string, method = 'GET', body?: object) {
  return call<T>(path, await token(true), method, body)
}

async function list(path: string, signedIn: boolean) {
  let access = await token(signedIn)
  const items: Review[] = []
  for (let page = 1; ; page++) {
    const url = `${path}?page=${page}&page_size=100`
    const result = await call<ReviewPage>(url, access).catch((error: unknown) => {
      if (signedIn || !access || !(error instanceof RequestError) || error.status !== 401) throw error
      access = undefined
      return call<ReviewPage>(url)
    })
    items.push(...result.data.map(fromRow))
    if (!result.data.length || result.meta.page * result.meta.page_size >= result.meta.total) return items
  }
}

function input(body: DraftInput) {
  return {
    overall_score: body.overallScore, taste_score: body.tasteScore ?? null, value_score: body.valueScore ?? null,
    portion_score: body.portionScore ?? null, comment: body.comment ?? null, sponsored: body.sponsored,
  }
}

export const reviewsApi = {
  me: async (access: string) => (await call<{ data: Member }>('/me', access)).data,
  listForMenu: async (id: Id) => (await list(`/menus/${id}/reviews`, false)).filter((r): r is MenuReview => r.reviewType === 'menu'),
  listForRestaurant: async (id: Id) => (await list(`/restaurants/${id}/reviews`, false)).filter((r): r is RestaurantReview => r.reviewType === 'restaurant'),
  listMine: () => list('/me/reviews', true),
  revisions: (id: string, page: number) => accountRequest<{ data: ReviewRevision[]; meta: ReviewPage['meta'] }>(
    `/me/reviews/${encodeURIComponent(id)}/revisions?page=${page}&page_size=20`,
  ),
  async getMine(id: Id) {
    return fromRow((await call<{ data: ReviewRow }>(`/me/reviews/${id}`, await token(true))).data)
  },
  async uploadPhoto(file: File, purpose: PhotoPurpose) {
    const access = await token(true)
    const path = typeof purpose === 'object'
      ? `/catalog-media/${purpose.restaurantId}${purpose.memberSubmission ? '?type=contribution' : ''}`
      : purpose === 'evidence' ? '/correction-evidence' : '/review-media'
    return (await request<{ data: ReviewPhoto }>(base, path, {
      method: 'POST', body: file,
      headers: { authorization: `Bearer ${access}`, 'content-type': file.type, 'x-hanip-photo-rights': 'confirmed' },
    })).data
  },
  async create(id: Id, body: MenuReviewInput, draft?: ReviewDraft | null, photoIds?: string[]) {
    return fromRow((await call<{ data: ReviewRow }>('/reviews', await token(true), 'POST', {
      ...input(body), menu_id: String(id), draft_id: draft?.id, expected_draft_updated_at: draft?.updated_at, photo_ids: photoIds,
    })).data)
  },
  async update(review: MenuReview, body: MenuReviewInput, photoIds?: string[]) {
    return fromRow((await call<{ data: ReviewRow }>(`/reviews/${review.id}`, await token(true), 'PATCH', {
      ...input(body), expected_updated_at: review.updatedAt, photo_ids: photoIds,
    })).data)
  },
  async remove(id: Id) {
    await call<void>(`/reviews/${id}`, await token(true), 'DELETE')
  },
  async restore(id: Id) {
    await call<{ data: ReviewRow }>(`/reviews/${id}/restore`, await token(true), 'POST')
  },
  async saveRestaurant(restaurantId: Id, input: RestaurantDraftInput & { overall_score: number; photo_ids?: string[] },
    review?: RestaurantReview, draft?: ReviewDraft | null) {
    const path = review ? `/reviews/${review.id}` : '/reviews'
    await accountRequest(path, review ? 'PATCH' : 'POST', { ...input, review_type: 'restaurant',
      ...(review ? { expected_updated_at: review.updatedAt } : { restaurant_id: String(restaurantId),
        ...(draft ? { draft_id: draft.id, expected_draft_updated_at: draft.updated_at } : {}) }) })
  },
  async managedReviews(restaurantId: Id, page: number) {
    const result = await accountRequest<ReviewPage>(`/manage/restaurants/${restaurantId}/reviews?page=${page}`)
    return { data: result.data.map(fromRow), meta: result.meta }
  },
  async findDraft(id: Id) {
    return (await accountRequest<{ data: ReviewDraft[] }>(`/me/drafts?menu_id=${id}&page_size=1`)).data[0] ?? null
  },
  async findRestaurantDraft(id: Id) {
    return (await accountRequest<{ data: ReviewDraft[] }>(`/me/drafts?restaurant_id=${id}&page_size=1`)).data[0] ?? null
  },
  async saveRestaurantDraft(restaurantId: Id, payload: RestaurantDraftInput, draft: ReviewDraft | null, photoIds?: string[]) {
    return (await accountRequest<{ data: ReviewDraft }>(draft ? `/me/drafts/${encodeURIComponent(draft.id)}` : '/me/drafts',
      draft ? 'PATCH' : 'POST', { payload, review_type: 'restaurant', photo_ids: photoIds,
        ...(draft ? { expected_updated_at: draft.updated_at } : { restaurant_id: String(restaurantId) }) })).data
  },
  drafts: (page: number) => accountRequest<{ data: ReviewDraft[]; meta: ReviewPage['meta'] }>(`/me/drafts?page=${page}`),
  async saveDraft(menuId: Id, body: DraftInput, draft: ReviewDraft | null, photoIds?: string[]) {
    const payload = input(body)
    return (await accountRequest<{ data: ReviewDraft }>(draft ? `/me/drafts/${encodeURIComponent(draft.id)}` : '/me/drafts',
      draft ? 'PATCH' : 'POST', draft ? { payload, expected_updated_at: draft.updated_at, photo_ids: photoIds }
        : { payload, menu_id: String(menuId), review_type: 'menu', photo_ids: photoIds })).data
  },
  removeDraft: (id: string) => accountRequest<void>(`/me/drafts/${encodeURIComponent(id)}`, 'DELETE'),
}
