import { useEffect } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Logo } from './Logo'
import { useSession } from '../lib/session'
import { isLive } from '../api'

// 경로 → 목업의 body[data-screen] 값. home만 밝은 테마, 나머지는 어두운 테마.
const screenOf = (path: string) => {
  const seg = path.split('/')[1]
  return (
    { '': 'home', restaurants: 'restaurant', menus: 'menu', compare: 'compare', login: 'auth', write: 'write', owner: 'owner', admin: 'admin' } as Record<string, string>
  )[seg] ?? 'home'
}

export function Layout() {
  const { pathname } = useLocation()
  const { staff, logout } = useSession()
  const navigate = useNavigate()
  const screen = screenOf(pathname)

  useEffect(() => {
    document.body.dataset.screen = screen
    window.scrollTo({ top: 0, behavior: 'instant' })
  }, [screen, pathname])

  const exploreActive = ['home', 'restaurant', 'menu'].includes(screen)

  return (
    <>
      <header className="header">
        <div className="nav wrap">
          <Link className="brand" to="/" aria-label="한입 홈">
            <Logo />
          </Link>
          <nav>
            <NavLink to="/" className={exploreActive ? 'active' : ''}>
              메뉴 탐색
            </NavLink>
            {!isLive && <NavLink to="/compare/1">메뉴 비교</NavLink>}
            {staff && <NavLink to={staff.role === 'owner' ? '/owner' : '/admin'}>{staff.role === 'owner' ? '가게 관리' : '운영 관리'}</NavLink>}
          </nav>
          <div className="nav-right">
            <span className="campus">
              단국대 죽전캠퍼스 <span>⌄</span>
            </span>
            {!isLive && <Link className="btn small ink" to="/write">
              리뷰 쓰기 ↗
            </Link>}
            {staff ? (
              <button
                className="avatar"
                title="로그아웃"
                aria-label={`${staff.name} 로그아웃`}
                onClick={async () => {
                  await logout()
                  navigate('/')
                }}
              >
                {staff.name.slice(0, 1)}
              </button>
            ) : !isLive && (
              <Link to="/login" style={{ fontSize: 11, fontWeight: 700, color: '#676f66', whiteSpace: 'nowrap' }}>
                사장님 로그인
              </Link>
            )}
          </div>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
      <footer>
        <div className="wrap foot">
          <Link className="brand" to="/" aria-label="한입 홈">
            <Logo />
          </Link>
          <p>캠퍼스의 모든 메뉴에, 솔직한 한입.</p>
          <span>© 2026 HANIP · 단국대학교 죽전캠퍼스</span>
        </div>
      </footer>
    </>
  )
}
