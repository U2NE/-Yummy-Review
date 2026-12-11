import type {
  CorrectionRequest,
  FoodCategory,
  Id,
  LocationCategory,
  MenuDetail,
  MenuListItem,
  MenuReview,
  MenuType,
  ModerationAction,
  ModerationActionCode,
  PriceHistory,
  RatingSummary,
  ReportReason,
  Report,
  Restaurant,
  RestaurantReview,
  Review,
  SaleStatus,
  StaffUser,
} from '../types.ts'

export type MenuSort = 'rating' | 'price' | 'reviews' | 'latest' | 'distance'
export type RestaurantSort = 'latest' | 'name' | 'distance' | 'rating'
export type CompareSort = 'price_asc' | 'rating_desc' | 'distance_asc'

export interface Page<T> {
  data: T[]
  meta: { page: number; page_size: number; total: number }
}

export interface MenuQuery {
  q?: string
  categoryId?: Id
  tagId?: Id
  locationId?: Id
  openNow?: boolean
  maxPrice?: number
  maxWalk?: number
  menuTypeId?: Id
  excludeSoldout?: boolean
  maxSpiciness?: number
  portion?: 'small' | 'regular'
  soloOrder?: boolean
  cafeteria?: boolean
  sort?: MenuSort
}

export interface RestaurantQuery {
  q?: string
  categoryId?: Id
  tagId?: Id
  locationId?: Id
  openNow?: boolean
  maxWalk?: number
  cafeteria?: boolean
  soloFriendly?: boolean
  sort?: RestaurantSort
}

export interface RestaurantResult {
  restaurant: Restaurant
  rating: RatingSummary
  reviewItems?: Record<string, { rating: number | null; rater_count: number }>
  locationName: string
  categoryNames: string[]
  menuPhoto?: string
}

/** 리뷰 본문 (작성·수정 공통) */
export interface MenuReviewInput {
  overallScore: number
  tasteScore?: number
  valueScore?: number
  portionScore?: number
  comment?: string
  sponsored: boolean
}

/** 로그인 없이 닉네임 + 비밀번호로 작성한다. */
export interface NewMenuReview extends MenuReviewInput {
  menuId: Id
  nickname: string
  password: string
}

export interface OwnerReviewItem {
  review: Review
  targetName: string // 메뉴 이름 또는 '가게 리뷰'
}

export interface NewCorrection {
  restaurantId?: Id
  menuId?: Id
  field: CorrectionRequest['field']
  reportedValue: string
}

export interface MenuUpdate {
  name: string
  priceKrw: number
  saleStatus: SaleStatus
  soldOutToday: boolean
}

export interface ReportDetail {
  report: Report
  review: Review | null
  menuName?: string
  restaurantName?: string
  actions: ModerationAction[]
}

/**
 * 화면이 쓰는 데이터 접근 함수 모음.
 * 지금은 mock 구현을 쓰고, 백엔드(Supabase 등)가 준비되면 같은 인터페이스로 구현을 바꾼다.
 */
export interface HanipApi {
  // 직원 로그인 (사장·서비스 관리자만)
  getSession(): Promise<StaffUser | null>
  login(loginId: string, password: string): Promise<StaffUser>
  logout(): Promise<void>

  // 공통
  listLocations(): Promise<LocationCategory[]>
  listFoodCategories(): Promise<FoodCategory[]>
  listMenuTypes(): Promise<MenuType[]>
  listTags(): Promise<MenuType[]>
  getHomeStats(): Promise<{ restaurants: number; menus: number; reviews: number }>

  // 일반 사용자 조회 (S-03~S-08)
  listMenus(query: MenuQuery): Promise<MenuListItem[]>
  listRestaurants(query: RestaurantQuery): Promise<RestaurantResult[]>
  listMenuPage(query: MenuQuery, page: number, pageSize: number): Promise<Page<MenuListItem>>
  listRestaurantPage(query: RestaurantQuery, page: number, pageSize: number): Promise<Page<RestaurantResult>>
  getMenu(id: Id): Promise<MenuDetail>
  listMenuReviews(menuId: Id): Promise<MenuReview[]>
  getRestaurant(id: Id): Promise<RestaurantResult>
  listRestaurantMenus(restaurantId: Id, archived?: boolean): Promise<MenuListItem[]>
  listRestaurantReviews(restaurantId: Id): Promise<RestaurantReview[]>
  listSameTypeMenus(menuTypeId: Id, sort?: CompareSort, preferredMenu?: Id): Promise<MenuDetail[]>
  getMenuType(id: Id): Promise<MenuType>

  // 리뷰 작성 (로그인 없음, W-02·W-04·W-10)
  createMenuReview(input: NewMenuReview): Promise<MenuReview>
  getMenuReview(reviewId: Id): Promise<MenuReview>
  /** 비밀번호가 맞는지만 확인한다. 틀리면 에러. */
  checkReviewPassword(reviewId: Id, password: string): Promise<void>
  updateMenuReview(reviewId: Id, password: string, input: MenuReviewInput): Promise<void>
  deleteReview(reviewId: Id, password: string): Promise<void>
  submitCorrection(input: NewCorrection): Promise<void>

  // 사장 (O-01~O-09)
  listCorrections(restaurantId: Id): Promise<CorrectionRequest[]>
  resolveCorrection(id: Id, result: 'applied' | 'rejected', reason: string): Promise<void>
  updateMenu(menuId: Id, update: MenuUpdate): Promise<void>
  listPriceHistory(menuId: Id): Promise<PriceHistory[]>
  listOwnerReviews(restaurantId: Id): Promise<OwnerReviewItem[]>
  saveReply(reviewId: Id, body: string): Promise<void> // O-05
  reportReview(reviewId: Id, reason: ReportReason): Promise<void> // O-04

  // 관리자 (A-05, A-11)
  listReports(): Promise<Report[]>
  getReportDetail(id: Id): Promise<ReportDetail>
  recordModeration(reportId: Id, action: ModerationActionCode, reason: string): Promise<void>
}
