import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { auth, reviewsApi, type Member } from '../api/reviews'
import { ErrorBox, Loading } from '../components/feedback'

interface Account {
  signedIn: boolean
  ready: boolean
  member: Member | null
  error: Error | null
  refresh: () => void
}

const AccountContext = createContext<Account>({ signedIn: false, ready: true, member: null, error: null, refresh: () => {} })
export const useAccount = () => useContext(AccountContext)

export function AccountProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null | undefined>(auth ? undefined : null)
  const [revision, setRevision] = useState(0)
  const [result, setResult] = useState<{ token: string; member: Member | null; error: Error | null } | null>(null)
  const token = session?.access_token

  useEffect(() => {
    if (!auth) return
    const { data } = auth.auth.onAuthStateChange((_event, current) => setSession(current))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!token) return
    let canceled = false
    reviewsApi.me(token).then(
      (member) => { if (!canceled) setResult({ token, member, error: null }) },
      (error: Error) => { if (!canceled) setResult({ token, member: null, error }) },
    )
    return () => { canceled = true }
  }, [token, revision])

  const profile = result?.token === token ? result : null
  const ready = session !== undefined && (!token || Boolean(profile))
  return (
    <AccountContext.Provider value={{ signedIn: Boolean(session), ready, member: profile?.member ?? null, error: profile?.error ?? null,
      refresh: () => setRevision((current) => current + 1) }}>
      {children}
    </AccountContext.Provider>
  )
}

export function RequireMember({ children, school = false }: { children: ReactNode; school?: boolean }) {
  const { ready, member, signedIn, error } = useAccount()
  const { pathname, search } = useLocation()
  if (!ready) return <Loading />
  if (error) return <div className="wrap page"><ErrorBox error={error} /></div>
  if (!signedIn || !member) return <Navigate to={`/login?next=${encodeURIComponent(pathname + search)}`} replace />
  if (school && member.writing_suspended) {
    return <div className="wrap page"><div className="panel">
      <h1>작성 권한이 정지됐어요.</h1>
      <Link className="inline-link" to="/me/account-actions">계정 조치와 사유 보기 →</Link>
    </div></div>
  }
  if (school && (!member.writing_enabled || !member.school_verified)) {
    return (
      <div className="wrap page">
        <div className="panel">
          <h1>{member.writing_enabled ? '학교 이메일 인증이 필요해요.' : '기존 계정의 비밀번호를 변경해 주세요.'}</h1>
          {member.writing_enabled && (
            <p><Link to={`/account/profile?next=${encodeURIComponent(pathname + search)}`}>학교 이메일 인증하기 →</Link></p>
          )}
          {!member.writing_enabled && <p><Link to="/account/password">비밀번호 변경하기 →</Link></p>}
          <Link className="inline-link" to="/me/reviews">내 리뷰로 가기 →</Link>
        </div>
      </div>
    )
  }
  return <>{children}</>
}
