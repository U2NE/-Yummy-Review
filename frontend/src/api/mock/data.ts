// 목업(Hanip_UI_Mockup.html)의 예시 데이터를 스키마 v0.3 구조로 옮긴 것.
import bowl from '../../assets/images/bowl.jpg'
import cutlet from '../../assets/images/cutlet.jpg'
import noodles from '../../assets/images/noodles.jpg'
import pasta from '../../assets/images/pasta.jpg'
import coffee from '../../assets/images/coffee.jpg'
import table from '../../assets/images/table.jpg'
import vegetable from '../../assets/images/vegetable.jpg'
import type {
  CorrectionRequest,
  FoodCategory,
  LocationCategory,
  Menu,
  MenuReview,
  MenuType,
  ModerationAction,
  PriceHistory,
  Report,
  Restaurant,
  RestaurantHours,
  RestaurantReview,
  StaffUser,
} from '../../types'
import { todayKst } from '../../lib/format'

export const locations: LocationCategory[] = [
  { id: 1, name: '학교 앞' },
  { id: 2, name: '교내 학식' },
]

export const foodCategories: FoodCategory[] = [
  { id: 1, name: '한식' },
  { id: 2, name: '일식' },
  { id: 3, name: '양식' },
  { id: 4, name: '면' },
  { id: 5, name: '카페' },
]

export const menuTypes: MenuType[] = [
  { id: 1, name: '비빔밥' },
  { id: 2, name: '라멘' },
  { id: 3, name: '돈가스' },
  { id: 4, name: '파스타' },
  { id: 5, name: '커피' },
  { id: 6, name: '찌개' },
]

const weekdayHours = (slots: Array<[string, string]>, days: number[]): RestaurantHours[] =>
  days.flatMap((weekday) =>
    slots.map(([opensAt, closesAt], i) => ({
      season: 'semester' as const,
      weekday,
      slotNo: i + 1,
      opensAt,
      closesAt,
      closesNextDay: false,
    })),
  )

export const restaurants: Restaurant[] = [
  {
    id: 1,
    name: '정문한상',
    address: '죽전캠퍼스 정문 앞',
    locationCategoryId: 1,
    walkMinutes: 4,
    categoryIds: [1],
    tags: [],
    status: 'open',
    phone: '031-000-0000',
    tagline: '정문에서 4분, 든든한 한 끼가 기다리는 곳.',
    infoVerifiedAt: '2026-11-05',
    hours: [
      ...weekdayHours([['11:00', '15:00'], ['17:00', '20:00']], [1, 2, 3, 4, 5]),
      ...weekdayHours([['11:00', '15:00'], ['17:00', '19:00']], [6]),
    ],
    overrides: [],
    images: [bowl, cutlet, table],
  },
  {
    id: 2,
    name: '공대 라운지',
    address: '공학관 1층',
    locationCategoryId: 2,
    walkMinutes: 2,
    categoryIds: [4],
    tags: ['학식당'],
    status: 'open',
    tagline: '공강 사이 빠르게 한 그릇.',
    infoVerifiedAt: '2026-11-05',
    hours: weekdayHours([['10:30', '19:00']], [1, 2, 3, 4, 5]),
    overrides: [],
    images: [noodles, table, bowl],
  },
  {
    id: 3,
    name: '초록식탁',
    address: '죽전캠퍼스 정문 앞 골목',
    locationCategoryId: 1,
    walkMinutes: 7,
    categoryIds: [3, 5],
    tags: [],
    status: 'open',
    tagline: '채소와 파스타, 그리고 커피.',
    infoVerifiedAt: '2026-11-05',
    hours: weekdayHours([['11:00', '21:00']], [1, 2, 3, 4, 5, 6]),
    overrides: [],
    images: [pasta, vegetable, coffee],
  },
  {
    id: 4,
    name: '학생회관 한울',
    address: '학생회관 2층',
    locationCategoryId: 2,
    walkMinutes: 2,
    categoryIds: [1],
    tags: ['학식당'],
    status: 'open',
    tagline: '매일 먹어도 좋은 캠퍼스 한 끼.',
    infoVerifiedAt: '2026-11-05',
    hours: weekdayHours([['11:00', '14:00'], ['17:00', '18:30']], [1, 2, 3, 4, 5]),
    overrides: [],
    images: [table, bowl, vegetable],
  },
]

export const menus: Menu[] = [
  { id: 1, restaurantId: 1, foodCategoryId: 1, menuTypeId: 1, name: '제육 비빔밥', priceKrw: 7500, priceVerifiedAt: '2026-11-05', saleStatus: 'on_sale', soldOutDates: [], image: bowl, unverified: false, recommended: true, description: '매콤한 제육과 신선한 채소, 반숙 달걀까지 든든한 한 그릇.' },
  { id: 2, restaurantId: 2, foodCategoryId: 4, menuTypeId: 2, name: '얼큰 돈코츠 라멘', priceKrw: 6500, priceVerifiedAt: '2026-11-05', saleStatus: 'on_sale', soldOutDates: [], image: noodles, unverified: false, recommended: true, description: '진한 육수와 쫄깃한 면, 촉촉한 달걀로 채운 따뜻한 한 끼.' },
  { id: 3, restaurantId: 1, foodCategoryId: 2, menuTypeId: 3, name: '등심 돈가스', priceKrw: 8000, priceVerifiedAt: '2026-11-05', saleStatus: 'on_sale', soldOutDates: [], image: cutlet, unverified: false, description: '바삭한 튀김옷 속 두툼한 등심. 밥과 샐러드를 함께 즐겨요.' },
  { id: 4, restaurantId: 3, foodCategoryId: 3, menuTypeId: 4, name: '바질 크림 파스타', priceKrw: 9500, priceVerifiedAt: '2026-11-05', saleStatus: 'on_sale', soldOutDates: [], image: pasta, unverified: false, description: '향긋한 바질과 고소한 소스가 어우러지는 오후의 한 접시.' },
  { id: 5, restaurantId: 4, foodCategoryId: 1, menuTypeId: 1, name: '오늘의 비빔밥', priceKrw: 4800, priceVerifiedAt: '2026-11-05', saleStatus: 'on_sale', soldOutDates: [], image: table, unverified: false, recommended: true, description: '부담 없는 가격에 골고루. 매일 먹어도 좋은 캠퍼스 한 끼.' },
  { id: 6, restaurantId: 3, foodCategoryId: 5, menuTypeId: 5, name: '아이스 아메리카노', priceKrw: 3000, priceVerifiedAt: '2026-11-05', saleStatus: 'on_sale', soldOutDates: [], image: coffee, unverified: false, description: '수업 사이 잠깐의 여유, 깔끔하고 고소한 커피 한 잔.' },
  { id: 7, restaurantId: 1, foodCategoryId: 1, menuTypeId: 6, name: '된장찌개', priceKrw: 7000, priceVerifiedAt: '2026-11-05', saleStatus: 'on_sale', soldOutDates: [todayKst()], image: table, unverified: false, description: '구수한 된장찌개와 집밥 같은 반찬으로 든든하게.' },
  { id: 8, restaurantId: 3, foodCategoryId: 1, menuTypeId: 1, name: '채소 비빔밥', priceKrw: 6500, priceVerifiedAt: '2026-11-05', saleStatus: 'on_sale', soldOutDates: [], image: vegetable, unverified: false, description: '제철 채소를 듬뿍 올린 가벼운 한 그릇.' },
]

/**
 * 목 데이터에서는 리뷰 전체를 만들지 않고 집계 결과(뷰)만 둔다.
 * 실제 API에서는 서버가 공개·집계 보류 아님 리뷰로 계산한다 (R-01·03·04·06).
 */
export const menuStats: Record<number, { avg: number; raters: number; reviews: number; taste: number; value: number; portion: number }> = {
  1: { avg: 4.5, raters: 14, reviews: 19, taste: 4.6, value: 4.4, portion: 4.7 },
  2: { avg: 4.5, raters: 12, reviews: 16, taste: 4.5, value: 4.6, portion: 4.3 },
  3: { avg: 4.2, raters: 9, reviews: 12, taste: 4.3, value: 4.0, portion: 4.4 },
  4: { avg: 4.4, raters: 8, reviews: 10, taste: 4.6, value: 3.9, portion: 4.0 },
  5: { avg: 4.3, raters: 11, reviews: 15, taste: 4.2, value: 4.8, portion: 4.3 },
  6: { avg: 4.0, raters: 2, reviews: 2, taste: 4.0, value: 4.0, portion: 4.0 },
  7: { avg: 4.0, raters: 2, reviews: 2, taste: 4.0, value: 4.0, portion: 4.0 },
  8: { avg: 4.4, raters: 7, reviews: 9, taste: 4.5, value: 4.3, portion: 4.2 },
}

export const restaurantStats: Record<number, { avg: number; raters: number; reviews: number }> = {
  1: { avg: 4.3, raters: 12, reviews: 17 },
  2: { avg: 4.1, raters: 6, reviews: 7 },
  3: { avg: 4.4, raters: 5, reviews: 6 },
  4: { avg: 4.0, raters: 2, reviews: 2 },
}

const author = (nickname: string) => ({ nickname })

export const menuReviews: MenuReview[] = [
  { id: 101, reviewType: 'menu', menuId: 1, author: author('한입러'), overallScore: 4.5, comment: '제육 양이 넉넉하고 반숙 달걀이랑 비벼 먹으면 정말 든든해요. 공강 시간에 혼자 먹기에도 편했어요.', photos: [bowl, cutlet], createdAt: '2026-11-04T12:10:00+09:00', edited: false, status: 'public', sponsored: false, priceAtWrite: 7500, tasteScore: 4.5, valueScore: 4.5, portionScore: 5 },
  { id: 102, reviewType: 'menu', menuId: 1, author: author('점심탐험가'), overallScore: 5, comment: '정문 앞에서 이 가격이면 만족! 조금 매콤해서 저는 계란을 추가해서 먹었어요.', photos: [], createdAt: '2026-11-02T13:00:00+09:00', edited: false, status: 'public', sponsored: false, priceAtWrite: 7000 },
  { id: 103, reviewType: 'menu', menuId: 1, author: author('밥먹고연구'), overallScore: 4, comment: '채소가 신선하고 양이 충분해요. 점심 피크에는 조금 기다려야 했어요.', photos: [], createdAt: '2026-10-30T12:30:00+09:00', edited: true, status: 'public', sponsored: false, priceAtWrite: 7000, reply: { authorName: '정문한상', body: '맛있게 드셔 주셔서 감사합니다! 피크 시간 대기는 줄여 볼게요.', createdAt: '2026-10-31T09:00:00+09:00' } },
  { id: 108, reviewType: 'menu', menuId: 1, author: author('밥먹고연구'), overallScore: 4, comment: '점심시간에 조금 기다렸지만 양은 넉넉했어요. 가격 안내가 예전과 달라서 확인이 필요해요.', photos: [], createdAt: '2026-11-03T12:40:00+09:00', edited: false, status: 'public', sponsored: false, priceAtWrite: 7000 },
  { id: 109, reviewType: 'menu', menuId: 3, author: author('밥먹고연구'), overallScore: 4.5, comment: '바삭하고 고기 두께도 좋아요. 수업 끝나고 든든하게 잘 먹었어요.', photos: [], createdAt: '2026-11-02T18:20:00+09:00', edited: false, status: 'public', sponsored: false, priceAtWrite: 8000, tasteScore: 4.5, valueScore: 4, portionScore: 4.5 },
  { id: 110, reviewType: 'menu', menuId: 2, author: author('밥먹고연구'), overallScore: 4.5, comment: '다음에도 또 먹고 싶은 한 끼였어요. 가격도 괜찮고 맛있었습니다.', photos: [], createdAt: '2026-11-01T12:05:00+09:00', edited: false, status: 'public', sponsored: false, priceAtWrite: 6500 },
  { id: 111, reviewType: 'menu', menuId: 4, author: author('밥먹고연구'), overallScore: 4.5, comment: '다음에도 또 먹고 싶은 한 끼였어요. 가격도 괜찮고 맛있었습니다.', photos: [], createdAt: '2026-10-31T13:15:00+09:00', edited: false, status: 'public', sponsored: false, priceAtWrite: 9500 },
]

export const restaurantReviews: RestaurantReview[] = [
  { id: 201, reviewType: 'restaurant', restaurantId: 1, author: author('한입러'), overallScore: 4.5, comment: '가게가 깔끔하고 혼자 먹기에도 편해요. 직원분도 친절하게 안내해 주셨어요.', photos: [], createdAt: '2026-11-04T12:30:00+09:00', edited: false, status: 'public', sponsored: false, cleanlinessScore: 4.5, serviceScore: 4.5 },
  { id: 202, reviewType: 'restaurant', restaurantId: 1, author: author('점심탐험가'), overallScore: 4, comment: '점심 피크에는 자리가 금방 차요. 회전은 빠른 편이에요.', photos: [], createdAt: '2026-11-01T12:50:00+09:00', edited: false, status: 'public', sponsored: false, waitScore: 3.5, soloScore: 4.5 },
]

export const priceHistory: PriceHistory[] = [
  { menuId: 1, oldPrice: 7000, newPrice: 7500, changedAt: '2026-11-05T10:21:00+09:00', changedBy: '가게 관리자', reason: '메뉴 가격 조정' },
]

export const corrections: CorrectionRequest[] = [
  { id: 1, menuId: 1, field: 'price', currentValue: '7,000원', reportedValue: '7,500원', hasEvidencePhoto: true, reporterNickname: '학생 제보', createdAt: '2026-11-04T13:02:00+09:00', ownerDueAt: '2026-11-07T13:02:00+09:00', status: 'pending' },
  { id: 2, restaurantId: 1, field: 'hours', currentValue: '토요일 20:00 마감', reportedValue: '토요일 19:00 마감', hasEvidencePhoto: true, reporterNickname: '학생 제보', createdAt: '2026-11-03T18:31:00+09:00', ownerDueAt: '2026-11-06T18:31:00+09:00', status: 'pending' },
]

export const reports: Report[] = [
  { id: 312, code: 'RPT-0312', target: { kind: 'review', reviewId: 108 }, reason: 'false_info', reporterName: '정문한상', createdAt: '2026-11-04T14:20:00+09:00', status: 'reviewing' },
  { id: 311, code: 'RPT-0311', target: { kind: 'review', reviewId: 109 }, reason: 'promotion', reporterName: '정문한상', createdAt: '2026-11-04T11:02:00+09:00', status: 'received' },
  { id: 310, code: 'RPT-0310', target: { kind: 'reply', reviewId: 110 }, reason: 'abuse', reporterName: '공대 라운지', createdAt: '2026-11-03T19:40:00+09:00', status: 'received' },
  { id: 309, code: 'RPT-0309', target: { kind: 'review', reviewId: 111 }, reason: 'other', reporterName: '초록식탁', createdAt: '2026-11-03T10:15:00+09:00', status: 'received' },
]

export const moderationActions: ModerationAction[] = [
]

/**
 * 리뷰 비밀번호. 목에서만 평문으로 둔다. 실제 서버는 해시만 저장하고 응답에 절대 넣지 않는다.
 * 예시 리뷰는 모두 '1234'.
 */
export const reviewPasswords: Record<number, string> = Object.fromEntries(
  [...menuReviews, ...restaurantReviews].map((r) => [r.id, '1234']),
)

/** 목 전용 직원 계정 (개발용 테스트 값) */
export const staffAccounts: Array<{ password: string; user: StaffUser }> = [
  { password: 'owner1234', user: { userId: 's-1', loginId: 'owner', name: '정문한상', role: 'owner', managedRestaurantIds: [1] } },
  { password: 'admin1234', user: { userId: 's-2', loginId: 'admin', name: '한입 운영팀', role: 'admin', managedRestaurantIds: [] } },
]
