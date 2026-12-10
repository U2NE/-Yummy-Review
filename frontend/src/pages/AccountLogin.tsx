import { useState } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { auth } from '../api/reviews'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'

export default function AccountLogin({ signingUp = false }: { signingUp?: boolean }) {
  const [params] = useSearchParams()
  const next = params.get('next')
  const destination = next?.startsWith('/') && !next.startsWith('//') && !next.includes('\\')
    && !/^\/(login|signup)([/?#]|$)/.test(next) ? next : '/'
  const { signedIn } = useAccount()
  const [email, setEmail] = useState('')
  const [nickname, setNickname] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [confirmation, setConfirmation] = useState(false)
  const title = signingUp ? '회원가입' : '로그인'

  if (signedIn) return <Navigate to={destination} replace />

  async function submit() {
    if (!auth || busy) return
    setBusy(true)
    setError('')
    try {
      if (signingUp) {
        const redirect = new URL('/login', window.location.origin)
        redirect.searchParams.set('next', destination)
        const { error } = await auth.auth.signUp({
          email: email.trim(), password,
          options: { emailRedirectTo: redirect.href, data: { display_name: nickname.trim() } },
        })
        if (error) throw error
        setConfirmation(true)
      } else {
        const { error } = await auth.auth.signInWithPassword({ email: email.trim(), password })
        if (error) throw error
      }
    } catch {
      setError(signingUp ? '가입 요청을 완료하지 못했어요. 이메일과 비밀번호를 확인해 주세요.' : '로그인하지 못했어요. 이메일 인증과 비밀번호를 확인해 주세요.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: title }]} />
      <div className="auth-form">
        <h1>{title}</h1>
        {confirmation ? <p role="status">받은편지함에서 가입 확인 링크를 열어 주세요.</p> : (
          <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
            {signingUp && <div className="field">
              <label htmlFor="signup-nickname">공개 닉네임</label>
              <input id="signup-nickname" value={nickname} onChange={(event) => setNickname(event.target.value)} maxLength={40} required />
            </div>}
            <div className="field">
              <label htmlFor="account-email">이메일</label>
              <input id="account-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="account-password">비밀번호</label>
              <input id="account-password" type="password" autoComplete={signingUp ? 'new-password' : 'current-password'}
                value={password} onChange={(event) => setPassword(event.target.value)} minLength={signingUp ? 8 : undefined} required />
            </div>
            {signingUp && <p>가입 후 학교 이메일을 인증하면 리뷰를 작성할 수 있어요.</p>}
            {error && <p role="alert">{error}</p>}
            <button className="btn wide" disabled={busy || (signingUp && !nickname.trim())}>{busy ? '처리 중…' : title}</button>
          </form>
        )}
        <Link className="inline-link" to={`${signingUp ? '/login' : '/signup'}?next=${encodeURIComponent(destination)}`}>
          {signingUp ? '이미 계정이 있어요' : '이메일로 가입하기'} →
        </Link>
        {!signingUp && <p><Link className="inline-link" to="/reset-password">비밀번호 재설정 →</Link></p>}
      </div>
    </div>
  )
}
