# 한입

단국대 죽전캠퍼스 주변 가게와 메뉴를 탐색하는 서비스입니다. React/Vite 프론트와 Node.js TypeScript API가 같은 저장소에 있습니다.

## 로컬 실행

Node.js 24 이상이 필요합니다. 각 예시 설정을 같은 폴더의 `.env.local`로 복사합니다.

- `backend/.env.example`에 대응하는 설정에는 기존 Supabase 프로젝트 URL과 **publishable key**를 넣습니다.
- `frontend/.env.example`은 개발 서버에서 프론트 요청을 `127.0.0.1:8787`의 API로 전달합니다.
- 기존 Supabase 계정 로그인은 프론트에 `VITE_SUPABASE_URL`과 `VITE_SUPABASE_PUBLISHABLE_KEY`를 넣으면 사용할 수 있습니다.

별도 터미널에서 실행합니다.

```sh
npm --prefix backend run dev
```

```sh
npm --prefix frontend ci
npm --prefix frontend run dev
```

프론트는 [localhost:5173](http://localhost:5173/)에서 열립니다. 배포 시에는 프론트와 같은 origin에서 `/api/v1/*`를 Node 서버로 전달합니다.

## 기존 데이터 연결

API는 `restaurants`, 판매 중인 `menus`, 연결된 활성 사진의 읽기 권한을 사용합니다. 사진은 기존 Storage 정책으로 서명합니다. 지역과 음식 분류는 `region`, `cuisine_category`에서 가져옵니다. 영업시간, 도보 시간, 가격 확인일처럼 기존 DB에 없는 정보는 화면에 정보 없음으로 표시합니다.

현재 API는 `GET /api/v1/categories`, `/home-stats`, `/menus`, `/menus/:id`, `/restaurants`, `/restaurants/:id`, `/restaurants/:id/menus`를 제공하며 목록은 페이지 메타데이터를 반환합니다. 홈에서 메뉴와 가게를 각각 검색하며 URL에 검색어·분류·지역·정렬 조건이 남습니다. 메뉴는 최근 등록순·가격순, 가게는 최근 등록순·이름순으로 볼 수 있습니다. 기존 화면 재사용을 위해 조회 DTO는 현재 프론트의 camelCase 모델을 사용합니다. 기존 bigint 식별자는 안전한 정수 범위에서 처리합니다.

기존 리뷰는 새 앱에 이전하지 않습니다. 프론트가 별도 API 설정 없이 시작되면 UI 개발용 샘플 모드로 열립니다.

## 새 메뉴 리뷰

먼저 운영 데이터가 없는 테스트 Supabase에서 기존 카탈로그 스키마와 Auth를 준비한 뒤 [리뷰 마이그레이션](supabase/migrations/20261210000000_hanip_menu_reviews.sql)을 적용합니다. 이 마이그레이션은 새 리뷰와 수정 이력을 별도 테이블에 저장하고 기존 리뷰를 참조하지 않습니다. 기존 `public.menus`, `public.profiles`, `private.legacy_password_change_required()`를 사용합니다.

리뷰 쓰기 전 Supabase Auth에서 이메일 확인을 켜고 앱의 `/login`과 `/account/password` 리다이렉트를 허용합니다. DB 관리자가 실제 확인한 학교 메일 도메인만 `private.hanip_school_domains`에 추가합니다. 이메일 주소가 허용 도메인에 속하고 Auth에서 확인된 사용자만 리뷰를 작성·수정할 수 있습니다. 기존 학교 계정도 같은 조건을 적용합니다. 이 버전의 학교 인증은 Supabase 가입 확인 링크를 사용합니다.

테스트를 마치면 백엔드의 `HANIP_REVIEWS_ENABLED`와 프론트의 `VITE_HANIP_REVIEWS_ENABLED`를 함께 `true`로 설정하고 프론트에 같은 Supabase URL·공개 키를 추가합니다. 리뷰 작성, 본인 수정·삭제, 14일 이내 복구 및 내 리뷰가 활성화됩니다. 기존 메뉴의 현재 가격을 작성 시점에 저장하며, 평점은 회원별 최신 리뷰를 사용해 3명부터 표시합니다.

[초안 마이그레이션](supabase/migrations/20261210008000_hanip_review_drafts.sql)을 적용하면 로그인한 회원은 학교 인증이나 별점 입력 전에 메뉴 리뷰를 저장하고 `/me/drafts`에서 이어 쓸 수 있습니다. 게시에는 학교 인증과 별점이 필요하며, 게시가 성공할 때만 해당 초안을 삭제합니다.

[가게 리뷰 마이그레이션](supabase/migrations/20261210010000_hanip_restaurant_reviews.sql)은 가게 대상 리뷰와 사장 답글을 추가합니다. 가게 평점은 가게 리뷰만 사용하며 메뉴 리뷰와 따로 집계합니다. 연결된 가게 관리자는 관리 화면의 리뷰·답글 탭에서 공개 리뷰에 답글을 달 수 있습니다.

[가게 등록 요청 마이그레이션](supabase/migrations/20261211000000_hanip_restaurant_requests.sql)을 적용하면 학교 인증 회원이 새 가게 등록을 요청할 수 있습니다. 관리자가 승인하면 공개 목록에 추가되며 요청자는 내 가게 등록 요청에서 결과와 사유를 확인할 수 있습니다. 도보 시간 필터는 시간이 등록된 항목만 포함합니다.

[가게 관리 권한 마이그레이션](supabase/migrations/20261211001000_hanip_restaurant_managers.sql)을 적용하면 가게 관리의 관리 권한 탭에서 서비스 관리자가 대표 전화 확인 후 사장 계정을 연결하고, 사장이 직원과 위탁업체 담당자를 추가하거나 회수할 수 있습니다. 회원은 내 리뷰 화면에서 계정 ID를 복사할 수 있습니다. 권한을 변경한 담당자와 사유는 감사 이력에 남습니다.

[사장 연결 신청 마이그레이션](supabase/migrations/20261211010000_hanip_owner_requests.sql)을 적용하면 회원이 가게 상세에서 사장 연결을 신청할 수 있습니다. 운영팀은 대표 전화로 직접 확인하고 승인 또는 반려 사유를 작성합니다. 승인과 사장 권한 부여는 함께 저장되며 신청자는 내 사장 연결 신청에서 결과를 볼 수 있습니다.

[가게와 메뉴 기록 마이그레이션](supabase/migrations/20261211002000_hanip_catalog_archive.sql)을 적용하면 가게 페이지의 메뉴 기록 탭에서 판매 종료 메뉴와 기존 리뷰를 볼 수 있습니다. 서비스 관리자는 가게 관리의 영업시간 탭에서 사유를 남기고 가게를 폐업 또는 영업 재개로 변경할 수 있습니다. 폐업 가게는 상세 주소로 열 수 있으며 기존 메뉴와 리뷰가 보존됩니다.

운영 DB 스케줄러에서 DB 관리자 권한으로 `select private.hanip_purge_review_content(500);`를 실행하면 복구 기간이 지난 리뷰의 점수·본문·수정 이력을 정리합니다. 대상, 작성 시각, 삭제 표식은 유지해 이전 리뷰가 평점에 다시 포함되는 것을 방지합니다.

## 가게 메뉴 관리

리뷰 마이그레이션 다음에 [메뉴 관리 마이그레이션](supabase/migrations/20261210001000_hanip_menu_management.sql)을 적용합니다. 백엔드의 `HANIP_MANAGEMENT_ENABLED`, 프론트의 `VITE_HANIP_MANAGEMENT_ENABLED`를 켜면 기존 Supabase에서 가게에 연결된 사장과 서비스 관리자가 메뉴를 추가하고 이름·가격·판매 상태·당일 품절을 변경할 수 있습니다. 메뉴·가격은 기존 카탈로그에 저장하고, 가격 확인일과 이력은 한입 테이블에 함께 기록합니다.

가격 변경 전에는 메뉴의 최신 수정 시각을 확인합니다. 두 편집이 겹치면 먼저 저장된 값이 유지되고 나중 요청은 갱신을 요청받습니다. 당일 품절 표시는 한국 시간 자정에 해제되며, 판매 종료·출시 전 메뉴는 손님 목록에서 제외됩니다.

[영업시간 마이그레이션](supabase/migrations/20261210007000_hanip_restaurant_hours.sql)을 적용하면 가게 관리의 영업시간 탭에서 학기·방학 시간표와 날짜별 예외를 저장할 수 있습니다. 서비스 관리자는 `/admin/service-seasons`에서 방학 날짜를 설정합니다. 운영 기간이 비어 있으면 학기 중 시간표가 적용됩니다. 시간표가 없는 가게는 정보 없음으로 표시되며, 손님은 지금 영업 중인 가게와 메뉴를 따로 검색할 수 있습니다.

[메뉴 비교 마이그레이션](supabase/migrations/20261210009000_hanip_menu_comparison.sql)을 적용하면 `/compare/:menuTypeId`에서 같은 종류의 판매 메뉴를 서로 다른 가게끼리 비교할 수 있습니다. 메뉴 상세의 비교 링크는 선택한 메뉴를 기준으로 열립니다. 가게 관리에서 비교할 종류와 제공량을 편집하고 서비스 관리자는 메뉴 종류를 추가·수정·삭제할 수 있습니다. 분류된 메뉴가 남아 있는 종류는 삭제할 수 없습니다.

## 메뉴 리뷰 신고

[리뷰 신고 마이그레이션](supabase/migrations/20261210002000_hanip_review_moderation.sql)을 적용한 뒤 `HANIP_MODERATION_ENABLED`와 `VITE_HANIP_MODERATION_ENABLED`를 켭니다. 로그인한 회원은 메뉴 리뷰를 신고하고 내 신고에서 결과를 볼 수 있습니다. 서로 다른 회원 3명이 같은 리뷰를 신고하면 리뷰를 임시 숨김 처리하고 평점에서도 제외합니다.

서비스 관리자는 신고 검토에서 임시 숨김 건을 우선 검토합니다. 처리 사유와 함께 공개 유지, 숨김, 운영 삭제를 선택하면 해당 리뷰의 미처리 신고에 결과가 함께 기록됩니다.

[신고 상세 마이그레이션](supabase/migrations/20261211003000_hanip_review_report_details.sql)을 적용하면 운영팀이 같은 대상의 전후 공개 리뷰, 작성자의 이전 공개 리뷰와 조치 이력을 볼 수 있습니다. 작성자와 신고자는 각각 내 리뷰와 내 신고에서 처리 사유를 확인할 수 있습니다.

[답글 신고 마이그레이션](supabase/migrations/20261211004000_hanip_reply_reports.sql)을 적용하면 로그인한 회원이 사장 답글을 신고할 수 있습니다. 관리자는 신고 당시 답글과 신고 사유를 확인하고 해당 답글을 처리합니다. 답글 신고는 리뷰 공개 상태나 평점에 영향을 주지 않습니다.

[리뷰 사진 마이그레이션](supabase/migrations/20261211005000_hanip_review_media.sql)을 적용하고 `backend`에서 `npm ci`를 실행합니다. 백엔드에 `SUPABASE_SECRET_KEY`와 `HANIP_REVIEW_MEDIA_ENABLED=true`를, 프런트에 `VITE_HANIP_REVIEW_MEDIA_ENABLED=true`를 설정하면 사진을 첨부할 수 있습니다. 서버는 JPEG·PNG·WebP를 장당 10MB까지 받아 메타데이터를 제거한 WebP로 비공개 저장소에 저장합니다. 메뉴 초안과 리뷰에 최대 5장까지 첨부할 수 있고, 게시물의 공개 상태와 요청자 권한에 따라 단기 사진 URL을 발급합니다. 첨부하지 않은 사진은 24시간이 지나면 백엔드에서 정리합니다.

[정정 제보 마이그레이션](supabase/migrations/20261211006000_hanip_corrections.sql)을 적용하면 학교 인증 회원이 메뉴 가격·이름·제공량·판매 상태와 가게 이름·주소·대표 전화·도보 시간을 제보할 수 있습니다. 근거 사진은 제출자와 담당 관리자만 열 수 있습니다. 가게 담당자가 72시간 안에 반영하거나 반려할 수 있고, 기한을 넘겼거나 등록값이 달라지면 서비스 관리자가 처리합니다. 가격 반영은 가격 이력과 함께 기록됩니다.

[사용자 메뉴 등록 마이그레이션](supabase/migrations/20261211007000_hanip_menu_contributions.sql)을 적용하면 학교 인증 회원이 비슷한 메뉴를 확인한 뒤 새 메뉴와 사진을 추가하고 바로 리뷰를 쓸 수 있습니다. 추가된 메뉴는 확인 전으로 표시되며 운영팀이 승인하거나 반려합니다. 가게 관리자는 메뉴 편집에서 새 메뉴 사진을 등록하거나 교체할 수 있습니다.

[메뉴 상세 마이그레이션](supabase/migrations/20261211008000_hanip_menu_details.sql)을 적용하면 가게 관리자가 맵기·간·기름짐, 1인·소량 주문, 세트 구성과 시즌 판매 기간을 입력할 수 있습니다. 시즌 한정 메뉴는 한국 시간 기준 시작일과 종료일을 포함해 검색과 비교에 노출됩니다. 학식·맵기·양·혼밥 조건을 함께 검색할 수 있으며, 등록하지 않은 항목은 해당 조건에 포함되지 않습니다.

[위치·음식 분류 마이그레이션](supabase/migrations/20261211009000_hanip_catalog_categories.sql)을 적용하면 서비스 관리자가 분류를 추가·수정·삭제할 수 있습니다. 추가한 분류는 검색과 가게 등록 요청에 표시되며, 가게를 승인하면 선택한 음식 분류를 모두 연결합니다. 기존 분류 ID는 유지되며 사용 중인 분류는 삭제할 수 없습니다.
