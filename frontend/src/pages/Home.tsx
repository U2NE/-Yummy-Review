import { useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api, isLive, type MenuSort, type RestaurantSort } from '../api'
import { hasLiveReviews } from '../api/reviews'
import { useAsync } from '../lib/useAsync'
import type { MenuListItem } from '../types'
import { MenuCard, RestaurantCard } from '../components/ui'
import bowl from '../assets/images/bowl.jpg'
import noodles from '../assets/images/noodles.jpg'
import cutlet from '../assets/images/cutlet.jpg'

function searchId(value: string | null) {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : undefined
}

export default function Home({ showSearchTabs = false }: { showSearchTabs?: boolean }) {
  const [params, setParams] = useSearchParams()
  const canSwitchSearchMode = isLive && showSearchTabs
  const restaurantMode = canSwitchSearchMode && params.get('mode') === 'restaurants'
  const locationId = searchId(params.get('location'))
  const categoryId = searchId(params.get('food'))
  const tagId = isLive ? searchId(params.get('tag')) : undefined
  const menuTypeId = searchId(params.get('type'))
  const openNow = isLive && params.get('open') === '1'
  const excludeSoldout = isLive && params.get('in_stock') === '1'
  const cafeteria = isLive && params.get('cafeteria') === '1'
  const solo = isLive && params.get('solo') === '1'
  const rawSpiciness = params.get('spice')
  const maxSpiciness = isLive && rawSpiciness != null && /^[0-3]$/.test(rawSpiciness) ? Number(rawSpiciness) : undefined
  const rawPortion = params.get('portion')
  const portion = rawPortion === 'small' || rawPortion === 'regular' ? rawPortion : undefined
  const pageSize = 24
  const requestedPage = isLive ? Math.min(searchId(params.get('page')) ?? 1, Math.floor(Number.MAX_SAFE_INTEGER / pageSize)) : 1
  const rawPrice = params.get('max_price')
  const maxPrice = isLive && rawPrice && /^\d+$/.test(rawPrice) && Number(rawPrice) <= 2147483647 ? Number(rawPrice) : undefined
  const rawWalk = params.get('max_walk')
  const maxWalk = isLive && rawWalk && /^\d+$/.test(rawWalk) && Number(rawWalk) <= 2147483647 ? Number(rawWalk) : undefined
  const q = params.get('q')?.trim().slice(0, 100) ?? ''
  const requestedSort = params.get('sort')
  const menuSorts: MenuSort[] = isLive ? ['latest', 'price', 'distance'] : ['rating', 'price', 'reviews']
  if (hasLiveReviews) menuSorts.push('rating', 'reviews')
  const menuSort = menuSorts.includes(requestedSort as MenuSort) ? requestedSort as MenuSort : menuSorts[0]
  const restaurantSorts: RestaurantSort[] = ['latest', 'name', 'distance']
  if (hasLiveReviews) restaurantSorts.push('rating')
  const restaurantSort = restaurantSorts.includes(requestedSort as RestaurantSort) ? requestedSort as RestaurantSort : restaurantSorts[0]
  const catalog = useRef<HTMLElement>(null)

  function updateQuery(values: Record<string, string | number | undefined>) {
    const next = new URLSearchParams(params)
    if (!canSwitchSearchMode) next.delete('mode')
    if (!Object.hasOwn(values, 'page')) next.delete('page')
    for (const [key, value] of Object.entries(values)) {
      if (value === undefined || value === '') next.delete(key)
      else next.set(key, String(value))
    }
    setParams(next)
  }

  const stats = useAsync(() => api.getHomeStats(), [])
  const locations = useAsync(() => api.listLocations(), [])
  const categories = useAsync(() => api.listFoodCategories(), [])
  const types = useAsync(api.listMenuTypes, [])
  const tags = useAsync(api.listTags, [])
  const menus = useAsync(() => restaurantMode ? Promise.resolve(null) : api.listMenuPage({
    q, categoryId, tagId, locationId, openNow, maxPrice, maxWalk, menuTypeId: isLive ? menuTypeId : undefined,
    excludeSoldout, cafeteria, soloOrder: solo, maxSpiciness, portion, sort: menuSort,
  }, requestedPage, isLive ? pageSize : Number.MAX_SAFE_INTEGER),
  [restaurantMode, q, categoryId, tagId, locationId, openNow, maxPrice, maxWalk, menuTypeId, excludeSoldout, cafeteria, solo, maxSpiciness, portion, menuSort, requestedPage])
  const restaurants = useAsync(() => restaurantMode ? api.listRestaurantPage({ q, categoryId, tagId, locationId, openNow, maxWalk,
    cafeteria, soloFriendly: solo, sort: restaurantSort }, requestedPage, pageSize) : Promise.resolve(null),
  [restaurantMode, q, categoryId, tagId, locationId, openNow, maxWalk, cafeteria, solo, restaurantSort, requestedPage])
  const visible = restaurantMode ? restaurants : menus
  const pageCount = Math.max(1, Math.ceil((visible.data?.meta.total ?? 0) / pageSize))
  const page = visible.data?.meta.page ?? requestedPage
  const resettable = Boolean(q || locationId || categoryId || tagId || openNow || maxPrice !== undefined || maxWalk !== undefined
    || excludeSoldout || menuTypeId !== undefined || cafeteria || solo || maxSpiciness !== undefined || portion)
  function showPage(next: number) {
    updateQuery({ page: next > 1 ? next : undefined })
    catalog.current?.scrollIntoView({ behavior: 'smooth' })
  }
  const featured = useAsync(async () => {
    const photos: MenuListItem[] = []
    if (!isLive) return photos
    for (let current = 1; ; current++) {
      const result = await api.listMenuPage({ sort: 'latest' }, current, 100)
      for (const item of result.data) {
        if (item.menu.image !== '/favicon.svg') photos.push(item)
        if (photos.length === 3) return photos
      }
      if (current * result.meta.page_size >= result.meta.total) return photos
    }
  }, [])

  return (
    <>
      <section className="hero wrap">
        <div className="hero-copy">
          <div className="hero-kicker">
            <span>✦</span> 오늘 점심, 고민은 여기까지
          </div>
          <h1>
            캠퍼스의
            <br />
            <em>맛있는 한입</em>
          </h1>
          <p>
            학교 앞 맛집부터 오늘의 학식까지. 학생들의 솔직한 별점과 리뷰로
            <br />
            취향에 맞는 한 끼를 찾아보세요.
          </p>
          <form
            className="search"
            onSubmit={(e) => {
              e.preventDefault()
              updateQuery({ q: String(new FormData(e.currentTarget).get('q') ?? '').trim() })
              catalog.current?.scrollIntoView({ behavior: 'smooth' })
            }}
          >
            <span>⌕</span>
            <input key={q} defaultValue={q} name="q" maxLength={100} aria-label="메뉴 또는 가게 검색" placeholder="먹고 싶은 메뉴나 가게를 검색해 보세요" />
            <button className="btn">찾아보기</button>
          </form>
          <div className="hero-metrics">
            <div>
              <b>{stats.data?.restaurants ?? '–'}</b>
              <small>등록된 가게</small>
            </div>
            <div>
              <b>{stats.data?.menus ?? '–'}</b>
              <small>맛있는 메뉴</small>
            </div>
            <div>
              <b>{stats.data?.reviews ?? '–'}</b>
              <small>솔직한 리뷰</small>
            </div>
          </div>
        </div>
        {isLive ? (
          <div className="hero-art">
            {featured.data?.map(({ menu, restaurant }, index) => (
              <Link key={menu.id} className={`photo-card ${['back', 'front', 'mini'][index]}`} to={`/menus/${menu.id}`}>
                <div className="image"><img src={menu.image} alt={menu.name} /></div>
                <div className="caption"><div><small>{restaurant.name}</small><b>{menu.name}</b></div></div>
              </Link>
            ))}
          </div>
        ) : <div className="hero-art">
          <Link className="photo-card back" to="/menus/1">
            <div className="image">
              <img src={bowl} alt="제육 비빔밥" />
              <span className="photo-label">지금 인기</span>
            </div>
            <div className="caption">
              <div>
                <small>정문한상</small>
                <b>제육 비빔밥</b>
              </div>
            </div>
          </Link>
          <Link className="photo-card front" to="/menus/2">
            <div className="image">
              <img src={noodles} alt="얼큰 돈코츠 라멘" />
            </div>
            <div className="caption">
              <div>
                <small>공대 라운지</small>
                <b>얼큰 돈코츠 라멘</b>
              </div>
              <span className="tag">★ 4.5</span>
            </div>
          </Link>
          <Link className="photo-card mini" to="/menus/3">
            <div className="image">
              <img src={cutlet} alt="등심 돈가스" />
            </div>
            <div className="caption">
              <b>오늘의 든든한 한입</b>
            </div>
          </Link>
          <div className="sticker">
            학생
            <br />
            추천
          </div>
          <div className="art-scribble">한 입 먹고, 한 줄 남기고 ↗</div>
        </div>}
      </section>

      <section className="catalog" id="catalog" ref={catalog}>
        <div className="wrap">
          <div className="section-head">
            <div>
              <div className="eyebrow mint">Campus picks</div>
              <h2>오늘 뭐 먹지?</h2>
              <div className="catalog-links">
                {isLive && !showSearchTabs && <Link className="inline-link" to="/search?mode=restaurants">가게 둘러보기 ↗</Link>}
                {hasLiveReviews && <Link className="inline-link" to="/restaurant-requests/new">새 가게 등록 요청 ↗</Link>}
              </div>
            </div>
            <div className="segmented">
              <button className={locationId == null ? 'active' : ''} onClick={() => updateQuery({ location: undefined })}>
                전체 장소
              </button>
              {locations.data?.map((l) => (
                <button key={l.id} className={locationId === l.id ? 'active' : ''} onClick={() => updateQuery({ location: l.id })}>
                  {l.name}
                </button>
              ))}
            </div>
          </div>
          {canSwitchSearchMode && <div className="tabbar" role="group" aria-label="검색 대상">
            <button className={!restaurantMode ? 'active' : ''} aria-pressed={!restaurantMode}
              onClick={() => { if (restaurantMode) updateQuery({ mode: undefined, sort: undefined }) }}>메뉴</button>
            <button className={restaurantMode ? 'active' : ''} aria-pressed={restaurantMode}
              onClick={() => { if (!restaurantMode) updateQuery({ mode: 'restaurants', sort: undefined }) }}>가게</button>
          </div>}
          <div className="filters">
            <div className="catalog-category-options" role="group" aria-label="음식 분류">
              <button className={`chip ${categoryId == null ? 'active' : ''}`} aria-pressed={categoryId == null}
                onClick={() => updateQuery({ food: undefined })}>
                전체
              </button>
              {categories.data?.map((c) => (
                <button key={c.id} className={`chip ${categoryId === c.id ? 'active' : ''}`} aria-pressed={categoryId === c.id}
                  onClick={() => updateQuery({ food: c.id })}>
                  {c.name}
                </button>
              ))}
              {categories.error ? <>
                <span className="catalog-category-status" role="status">음식 분류를 불러오지 못했어요.</span>
                <button className="chip" type="button" onClick={() => {
                  locations.reload()
                  categories.reload()
                  types.reload()
                  tags.reload()
                }}>분류 다시 불러오기</button>
              </> : !categories.data && <span className="catalog-category-status" role="status">음식 분류 불러오는 중…</span>}
            </div>
            {q && <button className="chip catalog-search-term" type="button" title={q}
              aria-label={`검색어 “${q}” 지우기`} onClick={() => updateQuery({ q: undefined })}>
              <span>검색어 “{q}”</span><span aria-hidden="true">×</span>
            </button>}
            <select className="sort" aria-label={restaurantMode ? '가게 정렬' : '메뉴 정렬'}
              value={restaurantMode ? restaurantSort : menuSort} onChange={(e) => updateQuery({ sort: e.target.value })}>
              {restaurantMode ? <>
                <option value="latest">최근 등록 순</option><option value="name">가게 이름 순</option>
                <option value="distance">도보 가까운 순</option>
                {hasLiveReviews && <option value="rating">평점 높은 순</option>}
              </> : <>
                {isLive && <option value="latest">최근 등록 순</option>}
                {(!isLive || hasLiveReviews) && <option value="rating">평점 높은 순</option>}
                <option value="price">가격 낮은 순</option>
                {isLive && <option value="distance">도보 가까운 순</option>}
                {(!isLive || hasLiveReviews) && <option value="reviews">리뷰 많은 순</option>}
              </>}
            </select>
          </div>
          {isLive && <div className="filters catalog-constraints">
            {Boolean(tags.data?.length) && <select className="chip" aria-label="가게 태그"
              value={tagId ?? ''} onChange={(event) => updateQuery({ tag: event.target.value || undefined })}>
              <option value="">모든 가게 태그</option>
              {tags.data?.map((tag) => <option key={tag.id} value={tag.id}>{tag.name}</option>)}
            </select>}
            <label className="chip"><input type="checkbox" checked={openNow}
              onChange={(event) => updateQuery({ open: event.target.checked ? 1 : undefined })} /> 지금 영업 중</label>
            <label className="chip"><input type="checkbox" checked={cafeteria}
              onChange={(event) => updateQuery({ cafeteria: event.target.checked ? 1 : undefined })} /> 학식만 보기</label>
            <label className="chip"><input type="checkbox" checked={solo}
              onChange={(event) => updateQuery({ solo: event.target.checked ? 1 : undefined })} /> {restaurantMode ? '혼밥 가능한 가게' : '1인 주문 가능'}</label>
            <form className="catalog-price" onSubmit={(event) => {
              event.preventDefault()
              const walk = new FormData(event.currentTarget).get('walk')
              updateQuery({ max_walk: typeof walk === 'string' ? walk : undefined })
            }}>
              <label>도보 상한 <input key={maxWalk} name="walk" type="number" min={0} max={2147483647} step={1}
                defaultValue={maxWalk} placeholder="분" /></label>
              <button className="chip" type="submit">적용</button>
            </form>
            {!restaurantMode && <>
              <label className="chip">메뉴 종류 <select value={menuTypeId ?? ''} onChange={(event) =>
                updateQuery({ type: event.target.value || undefined })}>
                <option value="">전체</option>
                {types.data?.map((type) => <option key={type.id} value={type.id}>{type.name}</option>)}
              </select></label>
              <label className="chip"><input type="checkbox" checked={excludeSoldout}
                onChange={(event) => updateQuery({ in_stock: event.target.checked ? 1 : undefined })} /> 오늘 품절 제외</label>
              <label className="chip">맵기 <select value={maxSpiciness ?? ''} onChange={(event) =>
                updateQuery({ spice: event.target.value || undefined })}>
                <option value="">전체</option><option value="0">안 매움</option>
                <option value="1">약함 이하</option><option value="2">보통 이하</option>
                <option value="3">등록된 맵기 전체</option>
              </select></label>
              <label className="chip">양 <select value={portion ?? ''} onChange={(event) =>
                updateQuery({ portion: event.target.value || undefined })}>
                <option value="">전체</option><option value="small">소량 주문 가능</option><option value="regular">기본 양만 제공</option>
              </select></label>
              <form className="catalog-price" onSubmit={(event) => {
                event.preventDefault()
                const price = new FormData(event.currentTarget).get('price')
                updateQuery({ max_price: typeof price === 'string' ? price : undefined })
              }}>
                <label>가격 상한 <input key={maxPrice} name="price" type="number" min={0} max={2147483647} step={1}
                  defaultValue={maxPrice} placeholder="원" /></label>
                <button className="chip" type="submit">적용</button>
              </form>
            </>}
            {resettable && <button className="chip" onClick={() => updateQuery({
              q: undefined, food: undefined, tag: undefined, location: undefined, open: undefined, in_stock: undefined,
              max_price: undefined, max_walk: undefined, type: undefined, cafeteria: undefined,
              solo: undefined, spice: undefined, portion: undefined,
            })}>조건 초기화</button>}
          </div>}
          <div className="menu-grid">
            {!visible.error && !visible.data && <div className="empty" role="status">불러오는 중…</div>}
            {visible.error && <div className="empty" role="alert">{visible.error.message}{' '}
              <button className="text-btn" onClick={visible.reload}>다시 시도</button>
            </div>}
            {visible.data?.data.length === 0 && <div className="empty">
              {restaurantMode ? '찾으시는 가게가 없어요.' : '찾으시는 메뉴가 없어요.'}{' '}
              {q ? '검색어를 지우거나 조건을 바꿔 보세요.' : '다른 검색어나 조건을 골라 주세요.'}
            </div>}
            {restaurantMode
              ? restaurants.data?.data.map((item) => <RestaurantCard key={item.restaurant.id} item={item} />)
              : menus.data?.data.map((item) => <MenuCard key={item.menu.id} item={item} />)}
          </div>
          {isLive && pageCount > 1 && <nav className="form-actions catalog-pagination" aria-label="검색 결과 페이지">
            <button className="btn outline" disabled={page <= 1} onClick={() => showPage(page - 1)}>이전</button>
            <span>{page} / {pageCount}페이지</span>
            <button className="btn outline" disabled={page >= pageCount} onClick={() => showPage(page + 1)}>다음</button>
          </nav>}
          {!isLive && <div className="catalog-note">가게 평점과 메뉴 평점은 따로 보여요. 3명 미만의 평가는 인원만 표시합니다.</div>}
        </div>
      </section>

      {(!isLive || hasLiveReviews) && <section className="join-banner">
        <div className="wrap">
          <div>
            <div className="eyebrow">Made for students</div>
            <h2>
              우리 학교의 맛있는 지도를
              <br />
              함께 완성해요.
            </h2>
          </div>
          <Link className="btn ink" to="/write">
            첫 리뷰 남기기 →
          </Link>
        </div>
      </section>}
    </>
  )
}
