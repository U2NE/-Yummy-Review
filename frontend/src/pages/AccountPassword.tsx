import { useState } from 'react'
import { Link } from 'react-router-dom'
import { auth } from '../api/reviews'
import { Breadcrumbs } from '../components/ui'
import { Loading } from '../components/feedback'
import { useAccount } from '../lib/account'

export default function AccountPassword({ update = false }: { update?: boolean }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<'success' | 'error' | null>(null)
  const { signedIn, ready } = useAccount()
  const title = update ? '비밀번호 변경' : '비밀번호 재설정'

  async function submit() {
    if (!auth || busy) return
    setBusy(true)
    setResult(null)
    try {
      const response = update
        ? await auth.auth.updateUser({ password: value })
        : await auth.auth.resetPasswordForEmail(value.trim(), {
          redirectTo: new URL('/account/password', window.location.origin).href,
        })
      if (response.error) throw response.error
      if (update) await auth.auth.refreshSession()
      setResult('success')
    } catch {
      setResult('error')
    } finally {
      setBusy(false)
    }
  }

  if (update && !ready) return <Loading />
  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: title }]} />
      <div className="auth-form">
        <h1>{title}</h1>
        {result === 'success' ? (
          <p role="status">{update ? '비밀번호를 변경했어요.' : '가입한 이메일의 받은편지함을 확인해 주세요.'}</p>
        ) : update && !signedIn ? (
          <p>재설정 링크가 만료됐으면 <Link to="/reset-password">다시 요청해 주세요.</Link></p>
        ) : (
          <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
            <div className="field">
              <label htmlFor="password-action">{update ? '새 비밀번호' : '가입 이메일'}</label>
              <input id="password-action" value={value} onChange={(event) => setValue(event.target.value)}
                type={update ? 'password' : 'email'} autoComplete={update ? 'new-password' : 'email'}
                minLength={update ? 8 : undefined} required />
            </div>
            {result === 'error' && <p role="alert">요청을 완료하지 못했어요. 입력을 확인하고 다시 시도해 주세요.</p>}
            <button className="btn wide" disabled={busy}>{busy ? '처리 중…' : update ? '비밀번호 변경' : '재설정 메일 보내기'}</button>
          </form>
        )}
        <Link className="inline-link" to="/">메뉴 탐색으로 돌아가기 →</Link>
      </div>
    </div>
  )
}
