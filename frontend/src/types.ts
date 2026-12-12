// 스키마 설계서 v0.3의 테이블을 화면에서 쓰는 형태로 옮긴 타입.
// 이름은 camelCase로 바꿨고, 주석에 원래 테이블을 적었다.

export type Id = number
export type UserId = string // uuid
export type IsoDate = string // 'YYYY-MM-DD'
export type IsoDateTime = string

/** 평점 요약. R-01: 평가 인원이 3명 미만이면 average는 null. */
export interface RatingSummary {
  average: number | null
  raters: number // 서로 다른 회원 수
  reviewCount: number
}

/** location_categories */
export interface LocationCategory {
  id: Id
  name: string // 학교 앞, 교내 학식, 후문 …
}

/** food categories (restaurant_categories의 대상) */
export interface FoodCategory {
  id: Id
  name: string
}

/** restaurant_hours */
export interface RestaurantHours {
  season: 'semester' | 'vacation'
  weekday: number // 0(일)~6(토)
  slotNo: number
  opensAt: string // 'HH:mm'
  closesAt: string
  closesNextDay: boolean
}

/** restaurant_day_overrides */
export interface DayOverride {
  serviceDate: IsoDate
  isClosed: boolean
  opensAt?: string
  closesAt?: string
  closesNextDay?: boolean
}

export interface TodayHours {
  date: IsoDate
  season: RestaurantHours['season']
  status: 'open' | 'closed' | 'unknown'
  override: 'closed' | 'hours' | null
  intervals: Array<Pick<RestaurantHours, 'opensAt' | 'closesAt' | 'closesNextDay'>>
}

export type RestaurantStatus = 'open' | 'closed_permanently'

/** restaurants */
export interface Restaurant {
  id: Id
  name: string
  address: string
  locationCategoryId: Id | null
  walkMinutes: number | null
  estimatedWalkMinutes?: number
  categoryIds: Id[] // restaurant_categories (M:N)
  tags: string[] // restaurant_tags
  tagIds?: Id[]
  status: RestaurantStatus
  updatedAt?: IsoDateTime
  phone?: string
  isCafeteria?: boolean
  building?: string
  contractor?: string
  soloFriendly?: boolean
  tagline?: string
  infoVerifiedAt: IsoDate | null // R-15 영업 정보 마지막 확인일
  hours: RestaurantHours[]
  overrides: DayOverride[]
  todayHours?: TodayHours
  hoursVerifiedAt?: IsoDateTime | null
  images: string[]
  additionalInstagramPosts?: string[]
  catalogSourceUrl?: string
  photoSourceUrl?: string
  photoCaption?: string
  instagramPostCode?: string
}

/** menu_types (비교용 대표 이름) */
export interface MenuType {
  id: Id
  name: string
}

export type SaleStatus = 'on_sale' | 'discontinued' | 'seasonal' | 'unreleased'

/** menus */
export interface Menu {
  additionalPhotos?: string[]
  additionalInstagramPosts?: string[]
  id: Id
  restaurantId: Id
  foodCategoryId: Id | null
  menuTypeId: Id | null
  portion?: string
  spiciness?: number
  saltiness?: number
  oiliness?: number
  soloOrder?: boolean
  smallPortion?: boolean
  components?: string[]
  seasonStart?: IsoDate
  seasonEnd?: IsoDate
  inSeason?: boolean
  name: string
  description: string
  priceKrw: number | null
  priceVerifiedAt: IsoDate | null
  updatedAt?: IsoDateTime
  saleStatus: SaleStatus
  soldOutDates: IsoDate[] // menu_soldouts
  image: string
  catalogPhoto?: ReviewPhoto
  instagramPostCode?: string
  unverified: boolean // W-03 사용자가 추가한 '확인 전' 메뉴
  recommended?: boolean
}

/** menu_price_history */
export interface PriceHistory {
  menuId: Id
  oldPrice: number
  newPrice: number
  changedAt: IsoDateTime
  changedBy: string
  reason?: string
}

export type ReviewStatus = 'public' | 'hidden' | 'deleted'

/** reviews + 하위 타입 공통 */
export interface ReviewPhoto {
  id: string
  url: string
}

interface ReviewBase {
  id: Id
  /** 로그인 없는 작성. 수정·삭제는 작성 때 정한 비밀번호로 확인한다(서버에만 해시로 저장). */
  author: { nickname: string }
  overallScore: number // 1~5, 0.5 단위
  comment?: string
  photos: string[] // review_photos
  createdAt: IsoDateTime
  edited: boolean // R-21
  status: ReviewStatus
  sponsored: boolean // R-28 이벤트·협찬
  reply?: OwnerReply
  ownedByMe?: boolean
  updatedAt?: IsoDateTime
  restorableUntil?: IsoDateTime
  moderationStatus?: 'published' | 'temp_hidden' | 'hidden' | 'removed'
  decisionReason?: string
  ratingHold?: boolean
  photoAssets?: ReviewPhoto[]
}

/** menu_reviews */
export interface MenuReview extends ReviewBase {
  reviewType: 'menu'
  menuId: Id
  priceAtWrite: number | null
  tasteScore?: number
  valueScore?: number
  portionScore?: number
}

/** restaurant_reviews */
export interface RestaurantReview extends ReviewBase {
  reviewType: 'restaurant'
  restaurantId: Id
  cleanlinessScore?: number
  serviceScore?: number
  waitScore?: number
  soloScore?: number
  atmosphereScore?: number
  turnoverScore?: number
}

export type Review = MenuReview | RestaurantReview

/** owner_replies */
export interface OwnerReply {
  authorName: string
  body: string
  createdAt: IsoDateTime
  updatedAt?: IsoDateTime
  ownedByMe?: boolean
}

export type CorrectionStatus = 'pending' | 'applied' | 'rejected'

/** correction_requests */
export interface CorrectionRequest {
  id: Id
  restaurantId?: Id
  menuId?: Id
  field: 'price' | 'hours' | 'menu_info'
  currentValue: string
  reportedValue: string
  hasEvidencePhoto: boolean
  reporterNickname: string
  createdAt: IsoDateTime
  ownerDueAt: IsoDateTime // R-11 3일
  status: CorrectionStatus
  resolvedReason?: string
}

/** report_reasons.code */
export type ReportReason = 'abuse' | 'privacy' | 'promotion' | 'false_info' | 'other'

/** reports */
export interface Report {
  id: Id
  code: string // RPT-0312
  target:
    | { kind: 'review'; reviewId: Id }
    | { kind: 'reply'; reviewId: Id }
    | { kind: 'user'; userId: UserId }
  reason: ReportReason
  reporterName: string // 신고한 가게 이름. 신고는 사장만 한다(손님 신고·자동 숨김 없음)
  createdAt: IsoDateTime
  status: 'received' | 'reviewing' | 'resolved'
}

export type ModerationActionCode = 'keep_public' | 'hide' | 'delete'

/** moderation_actions */
export interface ModerationAction {
  id: Id
  code: string // ACT-0268
  reportId?: Id
  actorName: string | null // null = 시스템
  action: ModerationActionCode
  reason: string
  createdAt: IsoDateTime
}

/** 메뉴 카드·목록용 조합 */
export interface MenuListItem {
  menu: Menu
  restaurant: Restaurant
  locationName: string
  categoryName: string
  rating: RatingSummary
}

export interface MenuDetail extends MenuListItem {
  aspectAverages: { taste: number | null; value: number | null; portion: number | null }
  menuType: MenuType | null
}

/** 로그인하는 사람은 사장(가게 관리자)과 서비스 관리자뿐이다. */
export interface StaffUser {
  userId: UserId
  loginId: string
  name: string
  role: 'owner' | 'admin'
  managedRestaurantIds: Id[] // owner만 사용
}
