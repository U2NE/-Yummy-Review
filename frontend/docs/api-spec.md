# 한입 (Yummy Review) API 명세 v0.1 — 폐기된 초안

> ⚠️ **이 문서는 현재 API가 아닙니다.** 2026-12-08에 샘플(mock) 화면을 기준으로 쓴 초안이고, 실제 구현은 다른 정책을 따릅니다.
>
> | 항목 | 이 초안 | 실제 구현 |
> |------|---------|-----------|
> | 리뷰 작성 | 로그인 없이 닉네임 + 비밀번호 | Supabase 회원 로그인 + 학교 이메일 인증 |
> | 인증 방식 | HttpOnly 쿠키 세션 | `Authorization: Bearer` 토큰 |
> | 신고 | 사장만, 자동 숨김 없음 | 로그인 회원, 서로 다른 3명이면 임시 숨김 |
> | 주소 | `/api/...` | `/api/v1/...` |
> | 응답 필드 | camelCase | 리뷰·신고·관리 API는 snake_case |
>
> 현재 API는 [저장소 README](../../README.md), `backend/server.ts`, `supabase/migrations/`를 기준으로 봐 주세요. 아래 내용은 샘플 모드(`src/api/mock`)가 흉내 내는 동작을 설명하는 기록으로만 남겨 둡니다.

> 2026-12-08 · 프론트엔드(`hanip-web`) 기준 초안 · 신고는 사장만(W-05 손님 신고 없음, R-31 자동 숨김 없음)
> 근거: 요구사항 명세서 v0.2, 스키마 설계서 v0.3, 로그인 정책 변경(2026-12-08)

이 문서는 프론트엔드가 이미 쓰고 있는 함수(`src/api/types.ts`의 `HanipApi`)를 HTTP API로 옮긴 것이다. 여기 적힌 대로 응답하면 프론트는 연결 파일 하나만 추가해서 붙일 수 있다. 바꾸고 싶은 부분이 있으면 구현 전에 알려 주면 된다. 프론트 쪽에서 맞추는 게 어렵지 않다.

---

## 0. 바뀐 로그인 정책 (스키마 v0.3과 다른 점)

| 항목 | 스키마 v0.3 | 변경 후 |
|------|-------------|---------|
| 일반 사용자 | 학교 메일 인증 회원 (`profiles`, `member_details`) | **로그인 없음** |
| 리뷰 작성자 | `reviews.user_id` | 리뷰마다 **닉네임 + 비밀번호(해시)** |
| 로그인하는 사람 | 모든 회원 | **사장(가게 관리자)과 서비스 관리자만** |
| 리뷰 수정·삭제 | 본인 계정 | 작성 때 정한 비밀번호 확인 |

DB에 필요한 변경은 7장에 정리했다.

---

## 1. 공통 규칙

### 1.1 기본
- 기본 주소: `/api` (예: `GET /api/menus`)
- 요청·응답 본문: JSON, UTF-8
- **필드 이름은 camelCase**로 쓴다 (`priceKrw`, `createdAt`). DB 컬럼(snake_case)은 서버에서 바꿔서 내보낸다.
- 숫자 ID는 `number`, 직원 ID는 `string`(uuid)

### 1.2 날짜·시간
| 종류 | 형식 | 예 |
|------|------|----|
| 날짜 | `YYYY-MM-DD` (한국 날짜 기준) | `"2026-11-05"` |
| 시각 | ISO 8601, 시간대 포함 | `"2026-11-04T14:20:00+09:00"` |
| 영업 시각 | `HH:mm` | `"11:00"` |

"오늘"(당일 품절, 오늘 영업 여부)은 항상 **Asia/Seoul** 기준으로 판단한다.

### 1.3 사진
- 사진 필드는 브라우저에서 바로 열 수 있는 URL 문자열이다 (절대 경로 또는 `/uploads/...` 같은 같은 도메인 경로).
- 사진 업로드 API는 이번 범위에 없다 (8장). 처음에는 시드 데이터에 넣은 사진만 쓴다.

### 1.4 인증 (직원만)
- `POST /api/auth/login`이 성공하면 서버가 **HttpOnly 세션 쿠키**를 내려 준다. 이후 요청에는 쿠키가 자동으로 붙는다.
- 프론트는 `fetch(..., { credentials: 'include' })`로 보낸다. 프론트 개발 서버(`localhost:5173`)와 API 주소가 다르면 CORS에 `credentials: true`와 프론트 주소를 허용해야 한다. 개발 중에는 Vite 프록시로 같은 주소처럼 쓰는 방법도 있다.
- JWT로 하고 싶으면 알려 주면 된다. 프론트는 `Authorization: Bearer` 헤더만 붙이면 된다.

| 표시 | 뜻 |
|------|----|
| 공개 | 로그인 없이 누구나 |
| 리뷰 비밀번호 | 로그인 없음. 리뷰 작성 때 정한 비밀번호가 맞아야 함 |
| 사장 | `role = owner`로 로그인. **자기가 관리하는 가게의 데이터만** 다룸 |
| 관리자 | `role = admin`으로 로그인 |

### 1.5 에러
에러 응답은 모두 같은 모양이다. 프론트는 `message`를 그대로 사용자에게 보여 준다. 그러니 **사용자가 읽을 수 있는 한국어 문장**으로 써 주면 된다.

```json
{ "message": "비밀번호가 맞지 않아요.", "code": "REVIEW_PASSWORD_MISMATCH" }
```

| 상태 코드 | 쓰는 경우 |
|-----------|-----------|
| 400 | 입력값 오류 (별점 범위, 빈 닉네임, 음수 가격 등) |
| 401 | 로그인이 필요한데 안 함 |
| 403 | 권한 없음 (다른 가게, 다른 역할, **리뷰 비밀번호 틀림**) |
| 404 | 대상 없음 (삭제된 리뷰 포함) |
| 409 | 상태 충돌 (이미 처리된 제보·신고) |
| 429 | 너무 잦은 요청 (리뷰 비밀번호 대입 방지, 7.3) |

`code`는 선택이다. 프론트는 지금 `message`만 쓴다.

---

## 2. 데이터 타입

프론트 `src/types.ts`와 같다. `?`는 없을 수 있는 필드다 (응답에서 빼거나 `null`).

### 2.1 평점 요약 `RatingSummary`
```ts
{
  average: number | null   // 평가 인원 3명 미만이면 반드시 null (R-01)
  raters: number           // 서로 다른 작성자 수 (7.4 참고)
  reviewCount: number      // 공개 리뷰 수
}
```
- 공개 상태(`public`)이고 집계 보류가 아닌 리뷰만 센다.
- 3명 이상이면 단순 평균이고, 소수 첫째 자리까지 쓴다 (R-06).
- **메뉴 평점**은 메뉴 리뷰로, **가게 평점**은 가게 리뷰로만 계산한다. 가게 평점을 메뉴 평균으로 내지 않는다 (R-02).

### 2.2 분류
```ts
LocationCategory { id: number; name: string }   // 학교 앞, 교내 학식, 후문 …
FoodCategory     { id: number; name: string }   // 한식, 일식 …
MenuType         { id: number; name: string }   // 비교용 대표 이름: 비빔밥, 돈가스 …
```

### 2.3 가게 `Restaurant`
```ts
{
  id: number
  name: string
  address: string
  locationCategoryId: number
  walkMinutes: number
  categoryIds: number[]          // 음식 분류, 여러 개 가능
  tags: string[]                 // 예: ["학식당"]
  status: "open" | "closed_permanently"
  phone?: string
  tagline?: string               // 한 줄 소개
  infoVerifiedAt: string         // 날짜. 영업 정보 마지막 확인일 (R-15)
  hours: RestaurantHours[]
  overrides: DayOverride[]       // 오늘 이후의 날짜별 예외만 보내도 됨
  images: string[]               // 배너 사진 URL, 최대 3장 사용
}

RestaurantHours {
  season: "semester" | "vacation"
  weekday: number                // 0=일 … 6=토
  slotNo: number                 // 같은 요일의 영업 구간 번호 (1, 2 …)
  opensAt: string                // "11:00"
  closesAt: string               // "15:00"
  closesNextDay: boolean
}

DayOverride {
  serviceDate: string            // 날짜
  isClosed: boolean
  opensAt?: string               // isClosed=false일 때 필수
  closesAt?: string
}
```

### 2.4 메뉴 `Menu`
```ts
{
  id: number
  restaurantId: number
  menuTypeId: number | null
  name: string
  description: string
  priceKrw: number               // 0 이상 정수
  priceVerifiedAt: string        // 날짜. 가격 마지막 확인일
  saleStatus: "on_sale" | "discontinued" | "seasonal" | "unreleased"
  soldOutDates: string[]         // 품절 날짜. 최소한 오늘 날짜가 있으면 포함
  image: string                  // 대표 사진 URL
  unverified: boolean            // 사용자가 추가한 '확인 전' 메뉴 (지금은 항상 false여도 됨)
  recommended?: boolean          // '추천 메뉴' 표시
}
```

### 2.5 목록·상세용 조합
```ts
MenuListItem {
  menu: Menu
  restaurant: Restaurant
  locationName: string           // restaurant.locationCategoryId의 이름
  categoryName: string           // 카드에 보여 줄 대표 음식 분류 1개
  rating: RatingSummary          // 메뉴 평점
}

MenuDetail extends MenuListItem {
  aspectAverages: {              // 항목별 평균. 평가 인원 3명 미만이면 모두 null
    taste: number | null
    value: number | null
    portion: number | null
  }
  menuType: MenuType | null
}
```
목록 응답 크기가 신경 쓰이면 `MenuListItem.restaurant`에서 `hours`, `overrides`를 빼도 된다. 목록에서는 `name`, `walkMinutes`, `categoryIds`, `locationCategoryId`만 쓴다.

### 2.6 리뷰
```ts
// 공통
{
  id: number
  author: { nickname: string }   // 비밀번호(해시)는 절대 응답에 넣지 않는다
  overallScore: number           // 1.0~5.0, 0.5 단위
  comment?: string               // 최대 1000자
  photos: string[]
  createdAt: string              // 시각
  edited: boolean                // 별점이나 내용이 바뀌었으면 true (R-21)
  status: "public" | "hidden" | "deleted"
  sponsored: boolean             // 광고·협찬·무상 제공 (R-28)
  reply?: OwnerReply
}

MenuReview = 공통 + {
  reviewType: "menu"
  menuId: number
  priceAtWrite: number           // 작성 당시 메뉴 가격. 등록 때 서버가 복사 (R-09)
  tasteScore?: number            // 항목 점수는 모두 선택, 1.0~5.0, 0.5 단위
  valueScore?: number
  portionScore?: number
}

RestaurantReview = 공통 + {
  reviewType: "restaurant"
  restaurantId: number
  cleanlinessScore?: number
  serviceScore?: number
  waitScore?: number
  soloScore?: number
}

OwnerReply {
  authorName: string             // 가게 이름 또는 사장 표시 이름
  body: string
  createdAt: string
}
```

### 2.7 정정 제보 `CorrectionRequest`
```ts
{
  id: number
  restaurantId?: number          // restaurantId, menuId 중 정확히 하나
  menuId?: number
  field: "price" | "hours" | "menu_info"
  currentValue: string           // 제보 당시 값 (표시용 문자열, 예: "7,000원"). 모르면 ""
  reportedValue: string
  hasEvidencePhoto: boolean
  reporterNickname: string       // 로그인이 없으므로 "방문자 제보" 같은 고정 문구여도 됨
  createdAt: string
  ownerDueAt: string             // createdAt + 3일 (R-11)
  status: "pending" | "applied" | "rejected"
  resolvedReason?: string
}
```

### 2.8 신고와 조치
```ts
ReportReason = "abuse" | "privacy" | "promotion" | "false_info" | "wrong_photo"
// 욕설·인신공격 / 개인정보 노출 / 홍보·바이럴 / 부정확한 정보 / 다른 메뉴의 사진

Report {
  id: number
  code: string                   // 표시용 번호, 예: "RPT-0312"
  target: { kind: "review"; reviewId: number }
        | { kind: "reply";  reviewId: number }     // 답글은 리뷰당 1개라 reviewId로 가리킴
        | { kind: "user";   userId: string }       // 지금은 쓰지 않음
  reason: ReportReason
  reporterName: string           // 신고한 가게 이름 (신고는 사장만 할 수 있음)
  createdAt: string
  status: "received" | "reviewing" | "resolved"
}

ModerationAction {
  id: number
  code: string                   // 예: "ACT-0268"
  reportId?: number
  actorName: string | null       // 처리한 관리자 이름 (null = 시스템)
  action: "keep_public" | "hide" | "delete"
  reason: string
  createdAt: string
}
```

### 2.9 직원 `StaffUser`
```ts
{
  userId: string                 // uuid
  loginId: string
  name: string                   // 화면 표시 이름 (가게 이름 또는 "한입 운영팀")
  role: "owner" | "admin"
  managedRestaurantIds: number[] // owner가 관리하는 가게. admin은 []
}
```

---

## 3. 직원 인증

### `POST /api/auth/login` · 공개
```json
// 요청
{ "loginId": "owner", "password": "..." }
```
- 200: `StaffUser` + 세션 쿠키 설정
- 401: `{ "message": "아이디 또는 비밀번호가 맞지 않아요." }`. 아이디와 비밀번호 중 어느 쪽이 틀렸는지 구분하지 않는다.

### `POST /api/auth/logout` · 로그인
- 204. 세션을 끝내고 쿠키를 지운다.

### `GET /api/auth/me` · 공개
- 200: `StaffUser`
- 401: 로그인 안 함. **프론트는 401을 "로그인 안 된 상태"로 처리하므로 정상 응답으로 본다.**

---

## 4. 조회 (공개)

### `GET /api/locations`
200: `LocationCategory[]`

### `GET /api/food-categories`
200: `FoodCategory[]`

### `GET /api/stats`
메인 화면 숫자
```json
{ "restaurants": 4, "menus": 8, "reviews": 85 }
```
`menus`는 공개 메뉴 수(`on_sale`, `seasonal`), `reviews`는 공개 메뉴 리뷰 수다.

### `GET /api/menus`
메인 화면 메뉴 목록 (S-07)

| 쿼리 | 형식 | 설명 |
|------|------|------|
| `q` | string | 메뉴 이름 또는 가게 이름에 포함 (부분 일치) |
| `categoryId` | number | 가게의 음식 분류 중 하나라도 일치 |
| `locationId` | number | 가게의 위치 분류 |
| `sort` | `rating` \| `price` \| `reviews` | 기본 `rating`. 평점 높은 순(평점 없는 메뉴는 뒤로) / 가격 낮은 순 / 리뷰 많은 순 |

- 200: `MenuListItem[]`
- `saleStatus`가 `on_sale`, `seasonal`인 메뉴만 보낸다 (R-03). 폐업 가게의 메뉴도 뺀다 (R-23).
- 지금은 페이지 나누기가 없다. 메뉴가 많아지면 `limit`/`offset`을 추가하자.

### `GET /api/menus/:menuId`
200: `MenuDetail` · 404: 없는 메뉴

### `GET /api/menus/:menuId/reviews`
200: `MenuReview[]`. **공개(`public`) 리뷰만, 최신순** (R-09).

### `GET /api/restaurants/:restaurantId`
```json
{
  "restaurant": Restaurant,
  "rating": RatingSummary,        // 가게 리뷰 기준
  "locationName": "학교 앞",
  "categoryNames": ["한식"]
}
```

### `GET /api/restaurants/:restaurantId/menus`
200: `MenuListItem[]`. `unreleased`(출시 전 비공개)를 뺀 그 가게의 메뉴 전부다. 판매 종료 메뉴도 포함하며, 화면에 '판매 종료'로 표시한다.

### `GET /api/restaurants/:restaurantId/reviews`
200: `RestaurantReview[]`. 공개 리뷰만, 최신순.

### `GET /api/menu-types/:menuTypeId`
200: `MenuType`

### `GET /api/menu-types/:menuTypeId/menus`
같은 종류 비교 (S-06)
- 200: `MenuDetail[]`. 그 종류의 `on_sale`·`seasonal` 메뉴만 보낸다.

---

## 5. 손님 작업 (로그인 없음)

### `POST /api/menu-reviews` · 공개
메뉴 리뷰 작성 (W-02)
```json
{
  "menuId": 1,
  "nickname": "한입러",
  "password": "1234",
  "overallScore": 4.5,
  "tasteScore": 4.5,
  "valueScore": 4.0,
  "portionScore": 5.0,
  "comment": "양이 넉넉해요.",
  "sponsored": false
}
```
- 필수: `menuId`, `nickname`(1~20자, 앞뒤 공백 제거), `password`(4자 이상), `overallScore`, `sponsored`
- 선택: 항목 점수 3개, `comment`
- 서버가 하는 일:
  - 비밀번호를 **해시로 저장한다** (bcrypt/argon2 등). 평문은 저장하지 않는다.
  - `priceAtWrite`에 그 시점의 `menus.price_krw`를 복사한다.
  - `reviews`와 `menu_reviews`를 한 트랜잭션으로 넣는다.
- 201: 만든 `MenuReview`
- 400: 입력 오류 · 404: 없는 메뉴 · 409: 판매 종료나 폐업이라 리뷰를 받지 않음 (R-23)

### `GET /api/menu-reviews/:reviewId` · 공개
수정 화면 채우기용. 200: `MenuReview`. 삭제된 리뷰는 404.

### `POST /api/reviews/:reviewId/verify-password` · 공개
비밀번호만 확인한다. 맞으면 프론트가 수정 화면으로 넘어간다.
```json
{ "password": "1234" }
```
- 204: 맞음 · 403: 틀림 · 404: 없는 리뷰 · 429: 시도 너무 많음

### `PUT /api/menu-reviews/:reviewId` · 리뷰 비밀번호
리뷰 수정 (W-10)
```json
{
  "password": "1234",
  "overallScore": 4.0,
  "tasteScore": 4.0,
  "valueScore": null,
  "portionScore": 4.5,
  "comment": "다시 먹어 보니 조금 짰어요.",
  "sponsored": false
}
```
- 닉네임은 바꾸지 않는다. 본문은 **전체 교체**이므로, 빠진 선택 필드는 지운다.
- 서버가 하는 일: `edited = true`로 바꾸고, 수정 전 내용을 `review_revisions`에 남긴다. 본체 변경과 이력 기록은 한 트랜잭션으로 한다.
- 204 · 400 · 403(비밀번호 틀림) · 404

### `DELETE /api/reviews/:reviewId` · 리뷰 비밀번호
메뉴 리뷰와 가게 리뷰 모두 쓴다.
- 비밀번호는 헤더로 보낸다: `X-Review-Password: 1234`. DELETE 요청 본문은 일부 환경에서 버려지기 때문이다.
- 서버가 하는 일: `status = 'deleted'`로 바꾼다 (소프트 삭제). 공개 목록과 집계에서 바로 빠진다 (R-22). 약 2주 뒤에 완전히 지운다 (W-11).
- 204 · 403 · 404

### `POST /api/corrections` · 공개
정정 제보 (W-04)
```json
{ "menuId": 1, "field": "price", "reportedValue": "8,000원으로 올랐어요" }
```
- `restaurantId`와 `menuId` 중 **정확히 하나**만 보낸다. 아니면 400.
- 서버가 하는 일: `ownerDueAt = 지금 + 3일`, `status = 'pending'`으로 둔다. 가격 같은 사실 정보는 바로 바꾸지 않는다 (R-11·R-12).
- 201 (본문 없어도 됨)

---

## 6. 사장·관리자 작업

### 6.1 사장 (`role = owner`, 자기 가게만)

모든 엔드포인트에서 대상(가게, 메뉴, 리뷰, 제보)이 **로그인한 사장이 관리하는 가게에 속하는지** 확인한다. 아니면 403.

#### `GET /api/owner/restaurants/:restaurantId/corrections`
200: `CorrectionRequest[]`. 그 가게와 가게 메뉴에 대한 `pending` 제보만 보낸다.

#### `POST /api/owner/corrections/:correctionId/resolve`
```json
{ "result": "applied", "reason": "매장 현재 가격과 일치하여 반영합니다." }
```
- `result`: `applied` | `rejected`. `reason`은 필수.
- `applied`라고 해서 메뉴 정보를 자동으로 바꾸지는 않는다. 사장이 메뉴 수정 API로 직접 고친다.
- 204 · 409: 이미 처리됨

#### `PATCH /api/owner/menus/:menuId`
메뉴 수정 (O-07, O-08)
```json
{ "name": "제육 비빔밥", "priceKrw": 8000, "saleStatus": "on_sale", "soldOutToday": false }
```
- 서버가 하는 일 (한 트랜잭션):
  - 가격이 바뀌었으면 `menu_price_history`에 이전 가격과 새 가격을 남긴다.
  - `priceVerifiedAt`을 오늘로 바꾼다 (R-15, 쟁점 1). 가격이 그대로여도 "확인했다"는 뜻으로 갱신한다.
  - `soldOutToday`가 true면 오늘(KST) 품절 행을 넣고, false면 지운다.
- 메뉴 병합·삭제는 사장이 할 수 없다 (R-12).
- 204 · 400(음수·소수 가격)

#### `GET /api/owner/menus/:menuId/price-history`
200: `PriceHistory[]`, 최신순
```ts
PriceHistory { menuId: number; oldPrice: number; newPrice: number; changedAt: string; changedBy: string; reason?: string }
```

#### `GET /api/owner/restaurants/:restaurantId/reviews`
우리 가게 리뷰 관리 목록
```ts
OwnerReviewItem[] = { review: Review; targetName: string }[]
// targetName: 메뉴 리뷰면 메뉴 이름, 가게 리뷰면 "가게 리뷰"
```
- 그 가게의 메뉴 리뷰와 가게 리뷰를 함께, 최신순으로 보낸다.
- `deleted`를 뺀 모든 상태를 보낸다 (숨김·검토 중 포함).

#### `PUT /api/owner/reviews/:reviewId/reply`
답글 작성·수정 (O-05). 리뷰당 답글은 하나다.
```json
{ "body": "찾아 주셔서 감사합니다!" }
```
- `body`는 1~500자. 없으면 만들고, 있으면 고친다 (upsert).
- 204

#### `POST /api/owner/reviews/:reviewId/reports`
리뷰 신고 (O-04)
```json
{ "reason": "false_info" }
```
- **신고는 사장만 할 수 있다** (2026-12-08 결정. 손님 신고 W-05는 받지 않음).
- 신고만 남기고 **리뷰를 숨기지 않는다** (R-18: 가게 측 항의만으로 지우지 않음). 운영팀 검토 목록에 올라가고, 숨김·삭제는 관리자만 정한다.
- 같은 사장이 같은 리뷰를 다시 신고하면 새로 만들지 않고 기존 신고를 그대로 둔다 (409 또는 200).
- 201

### 6.2 서비스 관리자 (`role = admin`)

#### `GET /api/admin/reports`
200: `Report[]`, `resolved`가 아닌 것만. 정렬은 프론트가 한다 (최신순).

#### `GET /api/admin/reports/:reportId`
```ts
ReportDetail {
  report: Report
  review: Review | null          // 신고 대상 리뷰 (답글 신고면 그 답글이 달린 리뷰)
  menuName?: string
  restaurantName?: string
  actions: ModerationAction[]    // 이 신고에 대한 조치 기록, 오래된 순
}
```

#### `POST /api/admin/reports/:reportId/actions`
검토 결과 기록 (A-05)
```json
{ "action": "keep_public", "reason": "경험에 근거한 내용으로 삭제 기준에 해당하지 않아 공개를 유지합니다." }
```
- 지금 프론트가 보내는 `action`: `keep_public`(유지: 기준에 안 맞아 그대로 공개), `hide`(숨김: 삭제 기준 R-16에 맞음)
- `reason` 필수 (A-03)
- 서버가 하는 일 (한 트랜잭션):
  - `moderation_actions`에 처리자, 사유, 시각을 남긴다.
  - 리뷰 상태를 바꾼다: `keep_public` → 그대로 `public`, `hide` → `hidden`. 바뀐 내용은 `review_state_history`에 기록한다.
  - 같은 리뷰에 대한 다른 미처리 신고도 함께 `resolved`로 처리해도 된다.
  - 신고 상태를 `resolved`로 바꾼다.
- 201 · 409: 이미 처리됨

---

## 7. 서버·DB가 지켜야 할 규칙

프론트에서도 막지만, **서버가 최종으로 확인해야 한다.** 프론트는 우회할 수 있다.

### 7.1 집계
- R-01·R-06: 평가 인원이 3명 미만이면 `average`, `aspectAverages`는 `null`이다. 3명 이상이면 단순 평균이다.
- R-02: 가게 평점은 가게 리뷰로만 낸다.
- R-03: 판매 종료 메뉴는 메인 목록과 비교에서 뺀다. 리뷰는 지우지 않는다.
- 집계에는 `status = 'public'`이고 집계 보류(`rating_hold`)가 아닌 리뷰만 넣는다.

### 7.2 신고·숨김
- **자동 숨김(R-31)은 없다.** 신고는 사장만 하고(손님 신고 없음), 가게 측 신고만으로는 숨기지 않는다(R-18). 리뷰를 숨기는 건 관리자 조치뿐이다.
- R-16·R-17: 삭제는 공개된 기준에 맞을 때만 한다. 부정 평가는 그것만으로 지우지 않는다.

### 7.3 보안
- 리뷰 비밀번호와 직원 비밀번호는 **해시로만 저장한다** (bcrypt, argon2 등).
- `password_hash`는 어떤 응답에도 넣지 않는다.
- 리뷰 비밀번호 확인(`verify-password`, `PUT`, `DELETE`)에는 **시도 횟수 제한**을 둔다 (예: 같은 IP와 리뷰 조합으로 10분에 5회). 4자리 비밀번호는 금방 맞춰 볼 수 있기 때문이다.
- 직원 로그인에도 같은 제한을 둔다.
- 사장 API는 매번 가게 소유를 확인한다. 프론트가 보낸 `restaurantId`를 믿지 않는다.

### 7.4 스키마 v0.3에서 바꿀 곳 (제안)
| 테이블 | 변경 |
|--------|------|
| `reviews` | `user_id`를 빼고 `author_nickname varchar(20) NOT NULL`, `password_hash text NOT NULL`, `edited boolean`, `sponsored boolean`을 추가. `author_ip_hash`(신고·도배 대응용, 선택) |
| `profiles`, `member_details` | 손님 계정이 없어지므로 직원 계정 테이블로 대체 |
| `staff_accounts` (신규) | `id uuid PK`, `login_id UNIQUE`, `password_hash`, `display_name`, `role ('owner' \| 'admin')`, `created_at` |
| `restaurant_managers` | 기존 "회원-가게 관리 권한"을 `(staff_id, restaurant_id)` PK로 |
| `owner_replies.author_id` | `staff_accounts.id` 참조 |
| `correction_requests.reporter_id` | NULL 허용 (손님 제보). 대신 `reporter_label` 같은 표시용 문자열 |
| `reports.reporter_id` | `staff_accounts.id` 참조, NOT NULL (사장만 신고). `UNIQUE(reporter_id, review_id)`로 같은 사장의 중복 신고 방지 |
| `reviews.status` | `temp_hidden`(자동 임시 숨김)이 필요 없어짐: `public` / `hidden` / `deleted` |
| `review_drafts` | 계정이 없으므로 삭제 (임시 저장은 브라우저에서 처리) |

---

## 8. 이번 범위에 없는 것 / 정해야 할 것

| 항목 | 상태 |
|------|------|
| 사진 업로드 (리뷰·메뉴) | 범위 밖. 처음엔 시드 사진만 쓴다. 나중에 `POST /api/uploads` (multipart → URL 반환)를 추가하자. |
| 가게 리뷰 작성 (W-08) | 화면이 아직 없다. 추가하면 `POST /api/restaurant-reviews` (메뉴 리뷰와 같은 방식) |
| 손님의 리뷰 신고 (W-05) | **받지 않음** (2026-12-08 결정). 신고는 사장만 하고, 자동 임시 숨김(R-31)도 없앴다. |
| 메뉴 추가 (사장 O-02, 손님 W-03) | 화면 준비 중. 추가하면 `POST /api/owner/restaurants/:id/menus` |
| 관리자 계정 정지 2인 승인 (R-20) | 손님 계정이 없어서 지금은 대상이 없다 |
| 메뉴 목록 페이지 나누기 | 데이터가 많아지면 `limit`/`offset` 추가 |

---

## 부록. 엔드포인트 한눈에 보기

| 메서드 | 경로 | 권한 | 프론트 함수 |
|--------|------|------|-------------|
| POST | `/api/auth/login` | 공개 | `login` |
| POST | `/api/auth/logout` | 로그인 | `logout` |
| GET | `/api/auth/me` | 공개 | `getSession` |
| GET | `/api/locations` | 공개 | `listLocations` |
| GET | `/api/food-categories` | 공개 | `listFoodCategories` |
| GET | `/api/stats` | 공개 | `getHomeStats` |
| GET | `/api/menus` | 공개 | `listMenus` |
| GET | `/api/menus/:id` | 공개 | `getMenu` |
| GET | `/api/menus/:id/reviews` | 공개 | `listMenuReviews` |
| GET | `/api/restaurants/:id` | 공개 | `getRestaurant` |
| GET | `/api/restaurants/:id/menus` | 공개 | `listRestaurantMenus` |
| GET | `/api/restaurants/:id/reviews` | 공개 | `listRestaurantReviews` |
| GET | `/api/menu-types/:id` | 공개 | `getMenuType` |
| GET | `/api/menu-types/:id/menus` | 공개 | `listSameTypeMenus` |
| POST | `/api/menu-reviews` | 공개 | `createMenuReview` |
| GET | `/api/menu-reviews/:id` | 공개 | `getMenuReview` |
| POST | `/api/reviews/:id/verify-password` | 공개 | `checkReviewPassword` |
| PUT | `/api/menu-reviews/:id` | 리뷰 비밀번호 | `updateMenuReview` |
| DELETE | `/api/reviews/:id` | 리뷰 비밀번호 (헤더) | `deleteReview` |
| POST | `/api/corrections` | 공개 | `submitCorrection` |
| GET | `/api/owner/restaurants/:id/corrections` | 사장 | `listCorrections` |
| POST | `/api/owner/corrections/:id/resolve` | 사장 | `resolveCorrection` |
| PATCH | `/api/owner/menus/:id` | 사장 | `updateMenu` |
| GET | `/api/owner/menus/:id/price-history` | 사장 | `listPriceHistory` |
| GET | `/api/owner/restaurants/:id/reviews` | 사장 | `listOwnerReviews` |
| PUT | `/api/owner/reviews/:id/reply` | 사장 | `saveReply` |
| POST | `/api/owner/reviews/:id/reports` | 사장 | `reportReview` |
| GET | `/api/admin/reports` | 관리자 | `listReports` |
| GET | `/api/admin/reports/:id` | 관리자 | `getReportDetail` |
| POST | `/api/admin/reports/:id/actions` | 관리자 | `recordModeration` |
