import { useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { useSession } from '../lib/session'
import { Breadcrumbs } from '../components/ui'
import { useToast } from '../components/feedback'
import table from '../assets/images/table.jpg'

const homeOf = (role: 'owner' | 'admin') => (role === 'owner' ? '/owner' : '/admin')

/** 사장·서비스 관리자 전용 로그인. 일반 사용자는 로그인 없이 이용한다. */
export default function Login() {
  const [params] = useSearchParams()
  const next = params.get('next')
  const navigate = useNavigate()
  const toast = useToast()
  const { staff, login } = useSession()
  const [loginId, setLoginId] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)

  if (staff && !busy) return <Navigate to={next ?? homeOf(staff.role)} replace />

  const submit = async () => {
    setBusy(true)
    try {
      const u = await login(loginId, password)
      toast(`${u.name}님, 반가워요.`)
      navigate(next ?? homeOf(u.role), { replace: true })
    } catch (e) {
      toast((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: '관리자 로그인' }]} />
      <div className="auth-layout">
        <div className="auth-art">
          <div className="eyebrow mint">For our partners</div>
          <h1>
            가게의 한 끼를,
            <br />
            <em>직접 챙겨 주세요.</em>
          </h1>
          <p>
            메뉴·가격·품절을 바로 고치고
            <br />
            손님 리뷰에 답글을 남길 수 있어요.
            <br />
            리뷰 작성과 조회는 로그인 없이 누구나 할 수 있어요.
          </p>
          <img src={table} alt="가게의 한 상 차림" />
          <div className="auth-sticker">
            사장님
            <br />
            전용
          </div>
        </div>
        <div className="auth-form">
          <div className="eyebrow coral">Partner sign in</div>
          <h2>관리자 로그인</h2>
          <p>
            가게 사장님과 한입 운영팀만 로그인해요.
            <br />
            계정은 운영팀이 가게 확인 후 발급합니다.
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              submit()
            }}
          >
            <div className="field">
              <label htmlFor="login-id">아이디</label>
              <input id="login-id" value={loginId} onChange={(e) => setLoginId(e.target.value)} autoComplete="username" />
            </div>
            <div className="field">
              <label htmlFor="login-pw">비밀번호</label>
              <input id="login-pw" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
            </div>
            <button className="btn wide" disabled={busy || !loginId.trim() || !password}>
              로그인
            </button>
          </form>
          <div className="notice">가게 계정이 없나요? 운영팀이 가게 대표 전화로 본인 가게인지 확인한 뒤 계정을 연결해 드려요.</div>
          <Link to="/" className="inline-link" style={{ marginTop: 23 }}>
            손님 화면으로 돌아가기 →
          </Link>
        </div>
      </div>
    </div>
  )
}
