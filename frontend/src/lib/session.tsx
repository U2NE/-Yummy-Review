import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { api } from '../api'
import type { StaffUser } from '../types'

/** 직원(사장·서비스 관리자) 로그인 상태. 일반 사용자는 로그인하지 않는다. */
interface Session {
  staff: StaffUser | null
  ready: boolean // 처음 세션 확인이 끝났는지
  login: (loginId: string, password: string) => Promise<StaffUser>
  logout: () => Promise<void>
}

const SessionContext = createContext<Session>({
  staff: null,
  ready: false,
  login: () => Promise.reject(new Error('SessionProvider가 없습니다.')),
  logout: async () => {},
})
export const useSession = () => useContext(SessionContext)

export function SessionProvider({ children }: { children: ReactNode }) {
  const [staff, setStaff] = useState<StaffUser | null>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    api.getSession().then((u) => {
      setStaff(u)
      setReady(true)
    })
  }, [])

  const login = useCallback(async (loginId: string, password: string) => {
    const u = await api.login(loginId, password)
    setStaff(u)
    return u
  }, [])

  const logout = useCallback(async () => {
    await api.logout()
    setStaff(null)
  }, [])

  return <SessionContext.Provider value={{ staff, ready, login, logout }}>{children}</SessionContext.Provider>
}
