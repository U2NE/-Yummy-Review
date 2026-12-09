# 한입

단국대 죽전캠퍼스 주변 가게와 메뉴를 탐색하는 서비스입니다. React/Vite 프론트와 Node.js TypeScript API가 같은 저장소에 있습니다.

## 로컬 실행

Node.js 24 이상이 필요합니다. 각 예시 설정을 같은 폴더의 `.env.local`로 복사합니다.

- `backend/.env.example`에 대응하는 설정에는 기존 Supabase 프로젝트 URL과 **publishable key**를 넣습니다.
- `frontend/.env.example`은 개발 서버에서 프론트 요청을 `127.0.0.1:8787`의 API로 전달합니다.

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

현재 API는 `GET /api/v1/categories`, `/home-stats`, `/menus`, `/menus/:id`, `/restaurants/:id`, `/restaurants/:id/menus`를 제공하며 목록은 페이지 메타데이터를 반환합니다. 메뉴 검색, 지역·음식 분류 필터, 최근 등록순·가격순을 지원합니다. 기존 화면 재사용을 위해 조회 DTO는 현재 프론트의 camelCase 모델을 사용합니다. 기존 bigint 식별자는 안전한 정수 범위에서 처리합니다.

기존 리뷰는 새 앱에 이전하지 않습니다. 프론트가 별도 API 설정 없이 시작되면 UI 개발용 샘플 모드로 열립니다.
