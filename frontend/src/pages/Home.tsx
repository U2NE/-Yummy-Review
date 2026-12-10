import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, isLive, type MenuSort } from '../api'
import { hasLiveReviews } from '../api/reviews'
import { useAsync } from '../lib/useAsync'
import { MenuCard } from '../components/ui'
import bowl from '../assets/images/bowl.jpg'
import noodles from '../assets/images/noodles.jpg'
import cutlet from '../assets/images/cutlet.jpg'

export default function Home() {
  const [locationId, setLocationId] = useState<number | undefined>()
  const [categoryId, setCategoryId] = useState<number | undefined>()
  const [sort, setSort] = useState<MenuSort>(isLive ? 'latest' : 'rating')
  const [q, setQ] = useState('')
  const [draft, setDraft] = useState('')
  const catalog = useRef<HTMLElement>(null)

  const stats = useAsync(() => api.getHomeStats(), [])
  const locations = useAsync(() => api.listLocations(), [])
  const categories = useAsync(() => api.listFoodCategories(), [])
  const menus = useAsync(() => api.listMenus({ q, categoryId, locationId, sort }), [q, categoryId, locationId, sort])
  const featured = useAsync(async () => isLive
    ? (await api.listMenus({ sort: 'latest' })).filter(({ menu }) => menu.image !== '/favicon.svg').slice(0, 3)
    : [], [])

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
              setQ(draft.trim())
              catalog.current?.scrollIntoView({ behavior: 'smooth' })
            }}
          >
            <span>⌕</span>
            <input value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="메뉴 또는 가게 검색" placeholder="먹고 싶은 메뉴나 가게를 검색해 보세요" />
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
            </div>
            <div className="segmented">
              <button className={locationId == null ? 'active' : ''} onClick={() => setLocationId(undefined)}>
                전체 장소
              </button>
              {locations.data?.map((l) => (
                <button key={l.id} className={locationId === l.id ? 'active' : ''} onClick={() => setLocationId(l.id)}>
                  {l.name}
                </button>
              ))}
            </div>
          </div>
          <div className="filters">
            <button className={`chip ${categoryId == null ? 'active' : ''}`} onClick={() => setCategoryId(undefined)}>
              전체
            </button>
            {categories.data?.map((c) => (
              <button key={c.id} className={`chip ${categoryId === c.id ? 'active' : ''}`} onClick={() => setCategoryId(c.id)}>
                {c.name}
              </button>
            ))}
            <select className="sort" aria-label="메뉴 정렬" value={sort} onChange={(e) => setSort(e.target.value as MenuSort)}>
              {isLive && <option value="latest">최근 등록 순</option>}
              {(!isLive || hasLiveReviews) && <option value="rating">평점 높은 순</option>}
              <option value="price">가격 낮은 순</option>
              {(!isLive || hasLiveReviews) && <option value="reviews">리뷰 많은 순</option>}
            </select>
          </div>
          <div className="menu-grid">
            {menus.error && <div className="empty">{menus.error.message}</div>}
            {menus.data?.length === 0 && <div className="empty">찾으시는 메뉴가 없어요. 다른 검색어나 조건을 골라 주세요.</div>}
            {menus.data?.map((it) => <MenuCard key={it.menu.id} item={it} />)}
          </div>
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
