import type { HanipApi, MenuQuery } from '../types'
import type { Id, Menu, MenuDetail, MenuListItem, Restaurant, Review, StaffUser } from '../../types'
import { toRating, todayKst } from '../../lib/format'
import * as db from './data'

const delay = <T>(value: T, ms = 120) => new Promise<T>((r) => setTimeout(() => r(structuredClone(value)), ms))

function paginate<T>(items: T[], requestedPage: number, pageSize: number) {
  const page = Math.min(requestedPage, Math.max(1, Math.ceil(items.length / pageSize)))
  const offset = (page - 1) * pageSize
  return { data: items.slice(offset, offset + pageSize), meta: { page, page_size: pageSize, total: items.length } }
}

const notFound = (what: string, id: Id) => new Error(`${what} ${id}을(를) 찾을 수 없습니다.`)

const restaurantOf = (m: Menu): Restaurant => {
  const r = db.restaurants.find((x) => x.id === m.restaurantId)
  if (!r) throw notFound('가게', m.restaurantId)
  return r
}

const listItem = (m: Menu): MenuListItem => {
  const restaurant = restaurantOf(m)
  const s = db.menuStats[m.id] ?? { avg: 0, raters: 0, reviews: 0 }
  return {
    menu: m,
    restaurant,
    locationName: db.locations.find((l) => l.id === restaurant.locationCategoryId)?.name ?? '',
    categoryName: db.foodCategories.find((c) => c.id === restaurant.categoryIds[0])?.name ?? '',
    rating: toRating(s.avg, s.raters, s.reviews),
  }
}

const detail = (m: Menu): MenuDetail => {
  const base = listItem(m)
  const s = db.menuStats[m.id]
  const enough = base.rating.average != null
  return {
    ...base,
    aspectAverages: {
      taste: enough && s ? s.taste : null,
      value: enough && s ? s.value : null,
      portion: enough && s ? s.portion : null,
    },
    menuType: db.menuTypes.find((t) => t.id === m.menuTypeId) ?? null,
  }
}

const findMenu = (id: Id) => {
  const m = db.menus.find((x) => x.id === id)
  if (!m) throw notFound('메뉴', id)
  return m
}

// R-03: 판매 종료 메뉴는 첫 화면·비교에서 제외
const visible = (m: Menu) => m.saleStatus === 'on_sale' || m.saleStatus === 'seasonal'

// 직원 로그인 상태. 새로고침해도 유지되도록 sessionStorage에 로그인 아이디만 둔다.
const SESSION_KEY = 'hanip.mock.staff'
const sessionUser = (): StaffUser | null => {
  const id = sessionStorage.getItem(SESSION_KEY)
  return db.staffAccounts.find((a) => a.user.loginId === id)?.user ?? null
}
const requireRole = (role: StaffUser['role']) => {
  const u = sessionUser()
  if (!u) throw new Error('로그인이 필요해요.')
  if (u.role !== role) throw new Error('이 작업을 할 권한이 없어요.')
  return u
}

const allReviews = (): Review[] => [...db.menuReviews, ...db.restaurantReviews]
const findReview = (id: Id) => {
  const r = allReviews().find((x) => x.id === id && x.status !== 'deleted')
  if (!r) throw notFound('리뷰', id)
  return r
}
const checkPassword = (id: Id, password: string) => {
  findReview(id)
  if (db.reviewPasswords[id] !== password) throw new Error('비밀번호가 맞지 않아요.')
}

export const mockApi: HanipApi = {
  async listMenuPage(query, page, pageSize) {
    return paginate(await mockApi.listMenus(query), page, pageSize)
  },
  async listRestaurantPage(query, page, pageSize) {
    return paginate(await mockApi.listRestaurants(query), page, pageSize)
  },
  getSession: () => delay(sessionUser(), 0),
  async login(loginId, password) {
    const acc = db.staffAccounts.find((a) => a.user.loginId === loginId.trim() && a.password === password)
    if (!acc) throw new Error('아이디 또는 비밀번호가 맞지 않아요.')
    sessionStorage.setItem(SESSION_KEY, acc.user.loginId)
    return delay(acc.user, 300)
  },
  async logout() {
    sessionStorage.removeItem(SESSION_KEY)
    return delay(undefined, 0)
  },
  listLocations: () => delay(db.locations, 0),
  listFoodCategories: () => delay(db.foodCategories, 0),
  getHomeStats: () =>
    delay({
      restaurants: db.restaurants.length,
      menus: db.menus.filter(visible).length,
      reviews: Object.values(db.menuStats).reduce((a, s) => a + s.reviews, 0),
    }),

  async listMenus({ q, categoryId, locationId, sort = 'rating' }: MenuQuery) {
    const needle = q?.trim().toLocaleLowerCase('ko')
    let items = db.menus
      .filter(visible)
      .map(listItem)
      .filter((it) => !categoryId || it.restaurant.categoryIds.includes(categoryId))
      .filter((it) => !locationId || it.restaurant.locationCategoryId === locationId)
      .filter(({ menu }) => !needle || menu.name.toLocaleLowerCase('ko').includes(needle)
        || db.menuTypes.some((type) => type.id === menu.menuTypeId && type.name.toLocaleLowerCase('ko').includes(needle)))
    items = items.sort((a, b) =>
      sort === 'price'
        ? (a.menu.priceKrw ?? Infinity) - (b.menu.priceKrw ?? Infinity)
        : sort === 'reviews'
          ? b.rating.reviewCount - a.rating.reviewCount
          : (b.rating.average ?? 0) - (a.rating.average ?? 0),
    )
    return delay(items)
  },

  getMenu: async (id) => delay(detail(findMenu(id))),

  async listRestaurants({ q, locationId, categoryId, sort = 'latest' }) {
    const needle = q?.trim().toLocaleLowerCase('ko')
    const rows = db.restaurants.filter((restaurant) =>
      (!needle || restaurant.name.toLocaleLowerCase('ko').includes(needle))
      && (locationId === undefined || restaurant.locationCategoryId === locationId)
      && (categoryId === undefined || restaurant.categoryIds.includes(categoryId)),
    )
    rows.sort((a, b) => sort === 'name' ? a.name.localeCompare(b.name, 'ko') || a.id - b.id : b.id - a.id)
    return Promise.all(rows.map((restaurant) => mockApi.getRestaurant(restaurant.id)))
  },

  listMenuReviews: async (menuId) =>
    delay(
      db.menuReviews
        .filter((r) => r.menuId === menuId && r.status === 'public')
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)), // R-09 최신순
    ),

  async getRestaurant(id) {
    const restaurant = db.restaurants.find((r) => r.id === id)
    if (!restaurant) throw notFound('가게', id)
    const s = db.restaurantStats[id] ?? { avg: 0, raters: 0, reviews: 0 }
    return delay({
      restaurant,
      rating: toRating(s.avg, s.raters, s.reviews), // R-02: 가게 리뷰로만 집계
      locationName: db.locations.find((l) => l.id === restaurant.locationCategoryId)?.name ?? '',
      categoryNames: restaurant.categoryIds.map((c) => db.foodCategories.find((f) => f.id === c)?.name ?? ''),
    })
  },

  listRestaurantMenus: async (restaurantId, archived = false) => {
    const closed = db.restaurants.some((r) => r.id === restaurantId && r.status === 'closed_permanently')
    return delay(db.menus.filter((m) => m.restaurantId === restaurantId && m.saleStatus !== 'unreleased'
      && archived === (closed || m.saleStatus === 'discontinued')).map(listItem))
  },

  listRestaurantReviews: async (restaurantId) =>
    delay(db.restaurantReviews.filter((r) => r.restaurantId === restaurantId && r.status === 'public')),

  listSameTypeMenus: async (menuTypeId) =>
    delay(db.menus.filter((m) => m.menuTypeId === menuTypeId && visible(m)).map(detail)),

  listMenuTypes: async () => delay(db.menuTypes),
  listTags: async () => delay([]),

  async getMenuType(id) {
    const t = db.menuTypes.find((x) => x.id === id)
    if (!t) throw notFound('메뉴 종류', id)
    return delay(t)
  },

  async createMenuReview({ nickname, password, ...input }) {
    if (!nickname.trim()) throw new Error('닉네임을 입력해 주세요.')
    if (password.length < 4) throw new Error('비밀번호는 4자 이상으로 정해 주세요.')
    const menu = findMenu(input.menuId)
    const review = {
      id: Math.max(...allReviews().map((r) => r.id)) + 1,
      reviewType: 'menu' as const,
      author: { nickname: nickname.trim() },
      photos: [],
      createdAt: new Date().toISOString(),
      edited: false,
      status: 'public' as const,
      priceAtWrite: menu.priceKrw, // R-09 작성 당시 가격 복사
      ...input,
    }
    db.menuReviews.push(review)
    db.reviewPasswords[review.id] = password
    return delay(review, 300)
  },

  async getMenuReview(reviewId) {
    const r = findReview(reviewId)
    if (r.reviewType !== 'menu') throw notFound('메뉴 리뷰', reviewId)
    return delay(r)
  },

  async checkReviewPassword(reviewId, password) {
    checkPassword(reviewId, password)
    return delay(undefined, 200)
  },

  async updateMenuReview(reviewId, password, input) {
    checkPassword(reviewId, password)
    const r = db.menuReviews.find((x) => x.id === reviewId)
    if (!r) throw notFound('메뉴 리뷰', reviewId)
    Object.assign(r, input, { edited: true }) // R-21 '수정됨' 표시 (실제 서버는 review_revisions에 이전 내용 기록)
    return delay(undefined, 300)
  },

  async deleteReview(reviewId, password) {
    checkPassword(reviewId, password)
    findReview(reviewId).status = 'deleted' // W-11 복구 기간 동안 보관
    return delay(undefined, 200)
  },

  async submitCorrection(input) {
    const now = new Date()
    db.corrections.push({
      id: Math.max(0, ...db.corrections.map((c) => c.id)) + 1,
      ...input,
      currentValue: '',
      hasEvidencePhoto: false,
      reporterNickname: '방문자 제보',
      createdAt: now.toISOString(),
      ownerDueAt: new Date(now.getTime() + 3 * 86400_000).toISOString(), // R-11
      status: 'pending',
    })
    return delay(undefined, 300)
  },

  async listOwnerReviews(restaurantId) {
    requireRole('owner')
    const menuName = new Map(db.menus.filter((m) => m.restaurantId === restaurantId).map((m) => [m.id, m.name]))
    const items = allReviews()
      .filter((r) => r.status !== 'deleted' && (r.reviewType === 'menu' ? menuName.has(r.menuId) : r.restaurantId === restaurantId))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
      .map((review) => ({ review, targetName: review.reviewType === 'menu' ? menuName.get(review.menuId)! : '가게 리뷰' }))
    return delay(items)
  },

  async saveReply(reviewId, body) {
    const u = requireRole('owner')
    if (!body.trim()) throw new Error('답글 내용을 입력해 주세요.')
    const r = findReview(reviewId)
    r.reply = { authorName: u.name, body: body.trim(), createdAt: new Date().toISOString() } // 리뷰당 답글 1개
    return delay(undefined, 200)
  },

  async reportReview(reviewId, reason) {
    const u = requireRole('owner')
    findReview(reviewId)
    const dup = db.reports.some((r) => r.status !== 'resolved' && r.target.kind === 'review' && r.target.reviewId === reviewId && r.reporterName === u.name)
    if (dup) throw new Error('이미 신고한 리뷰예요. 운영팀 검토를 기다려 주세요.')
    const nextId = Math.max(...db.reports.map((r) => r.id)) + 1
    // 신고는 사장만 한다. R-18: 가게 측 신고는 관리자 검토 목록에만 올라가고, 그것만으로 숨기지 않는다
    db.reports.push({
      id: nextId, code: `RPT-${String(nextId).padStart(4, '0')}`, target: { kind: 'review', reviewId },
      reason, reporterName: u.name, createdAt: new Date().toISOString(), status: 'received',
    })
    return delay(undefined, 200)
  },

  listCorrections: async (restaurantId) => {
    requireRole('owner')
    const menuIds = db.menus.filter((m) => m.restaurantId === restaurantId).map((m) => m.id)
    return delay(
      db.corrections.filter(
        (c) => c.status === 'pending' && (c.restaurantId === restaurantId || (c.menuId != null && menuIds.includes(c.menuId))),
      ),
    )
  },

  async resolveCorrection(id, result, reason) {
    requireRole('owner')
    const c = db.corrections.find((x) => x.id === id)
    if (!c) throw notFound('정정 제보', id)
    c.status = result
    c.resolvedReason = reason
    return delay(undefined, 200)
  },

  async updateMenu(menuId, { name, priceKrw, saleStatus, soldOutToday }) {
    requireRole('owner')
    const m = findMenu(menuId)
    if (!Number.isInteger(priceKrw) || priceKrw < 0) throw new Error('가격은 0 이상의 정수여야 해요.')
    const today = todayKst()
    if (m.priceKrw !== null && priceKrw !== m.priceKrw) {
      db.priceHistory.push({ menuId, oldPrice: m.priceKrw, newPrice: priceKrw, changedAt: new Date().toISOString(), changedBy: '가게 관리자' })
    }
    m.name = name
    m.priceKrw = priceKrw
    m.priceVerifiedAt = today // R-15: 고친 시각을 마지막 확인일로
    m.saleStatus = saleStatus
    m.soldOutDates = soldOutToday ? [...new Set([...m.soldOutDates, today])] : m.soldOutDates.filter((d) => d !== today)
    return delay(undefined, 200)
  },

  listPriceHistory: async (menuId) =>
    delay(db.priceHistory.filter((p) => p.menuId === menuId).sort((a, b) => b.changedAt.localeCompare(a.changedAt))),

  listReports: async () => {
    requireRole('admin')
    return delay(db.reports.filter((r) => r.status !== 'resolved'))
  },

  async getReportDetail(id) {
    requireRole('admin')
    const report = db.reports.find((r) => r.id === id)
    if (!report) throw notFound('신고', id)
    const reviewId = report.target.kind === 'user' ? null : report.target.reviewId
    const review = reviewId != null ? allReviews().find((r) => r.id === reviewId) ?? null : null
    const menu = review?.reviewType === 'menu' ? db.menus.find((m) => m.id === review.menuId) : undefined
    return delay({
      report,
      review,
      menuName: menu?.name,
      restaurantName: menu ? restaurantOf(menu).name : undefined,
      actions: db.moderationActions.filter((a) => a.reportId === id),
    })
  },

  async recordModeration(reportId, action, reason) {
    requireRole('admin')
    if (!reason.trim()) throw new Error('처리 사유를 입력해 주세요.') // A-03
    const report = db.reports.find((r) => r.id === reportId)
    if (!report) throw notFound('신고', reportId)
    const nextId = Math.max(...db.moderationActions.map((a) => a.id)) + 1
    db.moderationActions.push({
      id: nextId, code: `ACT-${String(nextId).padStart(4, '0')}`, reportId, actorName: '한입 운영팀',
      action, reason, createdAt: new Date().toISOString(),
    })
    report.status = 'resolved'
    if (report.target.kind !== 'user') {
      const target = report.target
      const review = allReviews().find((r) => r.id === target.reviewId)
      if (review && action === 'hide') review.status = 'hidden'
      if (review && action === 'delete') review.status = 'deleted'
    }
    return delay(undefined, 200)
  },
}
