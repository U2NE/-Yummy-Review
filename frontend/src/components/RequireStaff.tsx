import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useSession } from '../lib/session'
import type { StaffUser } from '../types'
import { ErrorBox, Loading } from './feedback'

/** 사장·관리자 화면 보호. 로그인 안 했으면 로그인 화면으로, 역할이 다르면 안내. */
export function RequireStaff({ role, children }: { role: StaffUser['role']; children: (staff: StaffUser) => ReactNode }) {
  const { staff, ready } = useSession()
  const { pathname } = useLocation()
  if (!ready) return <Loading />
  if (!staff) return <Navigate to={`/login?next=${encodeURIComponent(pathname)}`} replace />
  if (staff.role !== role) {
    return <ErrorBox error={new Error(role === 'owner' ? '가게 관리자 계정으로 로그인해 주세요.' : '서비스 관리자 계정으로 로그인해 주세요.')} />
  }
  return <>{children(staff)}</>
}
