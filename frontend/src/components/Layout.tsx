import { useEffect } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { Logo } from './Logo'
import { useSession } from '../lib/session'
import { isLive } from '../api'
import { auth, hasLiveAuth, hasLiveReviews } from '../api/reviews'
import { useAccount } from '../lib/account'
import { useToast } from './feedback'
import { hasLiveManagement } from '../api/management'
import { hasLiveModeration } from '../api/moderation'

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
  const { signedIn, member } = useAccount()
  const toast = useToast()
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
            {hasLiveReviews && signedIn && <NavLink to="/me/reviews">내 리뷰</NavLink>}
            {hasLiveModeration && signedIn && <NavLink to="/me/reports">내 신고</NavLink>}
            {hasLiveModeration && member?.is_server_admin && <NavLink to="/admin">신고 검토</NavLink>}
            {hasLiveManagement && (member?.is_server_admin || Boolean(member?.managed_restaurant_ids?.length))
              && <NavLink to="/owner">가게 관리</NavLink>}
            {staff && <NavLink to={staff.role === 'owner' ? '/owner' : '/admin'}>{staff.role === 'owner' ? '가게 관리' : '운영 관리'}</NavLink>}
          </nav>
          <div className="nav-right">
            <span className="campus">
              단국대 죽전캠퍼스 <span>⌄</span>
            </span>
            {(!isLive || hasLiveReviews) && <Link className="btn small ink" to="/write">
              리뷰 쓰기 ↗
            </Link>}
            {hasLiveAuth && (signedIn ? (
              <button type="button" className="text-btn" onClick={async () => {
                const result = await auth?.auth.signOut({ scope: 'local' })
                if (result?.error) toast('로그아웃하지 못했어요. 다시 시도해 주세요.')
                else navigate('/')
              }}>로그아웃</button>
            ) : <Link to="/login">로그인</Link>)}
            {!isLive && (staff ? (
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
            ) : (
              <Link to="/login" style={{ fontSize: 11, fontWeight: 700, color: '#676f66', whiteSpace: 'nowrap' }}>
                사장님 로그인
              </Link>
            ))}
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
