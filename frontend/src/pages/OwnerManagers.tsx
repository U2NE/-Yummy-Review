import { useState } from 'react'
import { managementApi, type ManagerRole, type RestaurantManager } from '../api/management'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'
import type { Restaurant } from '../types'

const labels: Record<ManagerRole, string> = { owner: '사장', staff: '직원', contractor: '위탁업체 담당자' }

export default function OwnerManagers({ restaurant, isAdmin }: { restaurant: Restaurant; isAdmin: boolean }) {
  const managers = useAsync(() => managementApi.managers(restaurant.id), [restaurant.id])
  const toast = useToast()
  const [user, setUser] = useState('')
  const [role, setRole] = useState<ManagerRole>(isAdmin ? 'owner' : 'staff')
  const [reason, setReason] = useState('')
  const [verified, setVerified] = useState(false)
  const [revoking, setRevoking] = useState<RestaurantManager | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const verifyPhone = !revoking && role === 'owner'

  async function submit() {
    if (busy || !reason.trim() || (verifyPhone && !verified)) return
    setBusy(true)
    setError('')
    try {
      await managementApi.changeManager(restaurant.id, !revoking, revoking?.user_id ?? user.trim(),
        revoking?.manager_role ?? role, reason.trim(), verifyPhone && verified)
      toast(revoking ? '관리 권한을 회수했어요.' : '관리 권한을 연결했어요.')
      setRevoking(null)
      setUser('')
      setReason('')
      setVerified(false)
      managers.reload()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="hours-editor">
    <section className="panel">
      <h2>{revoking ? `${revoking.nickname}님의 권한 회수` : '관리 권한 연결'}</h2>
      <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
        {!revoking && <>
          <div className="field"><label htmlFor="manager-user">계정 ID</label>
            <input id="manager-user" maxLength={36} required value={user} disabled={busy}
              onChange={(event) => setUser(event.target.value)} />
            <small>상대방은 내 리뷰 화면에서 자신의 계정 ID를 확인할 수 있어요.</small>
          </div>
          <div className="field"><label htmlFor="manager-role">권한</label>
            <select id="manager-role" value={role} disabled={busy} onChange={(event) => {
              setRole(event.target.value as ManagerRole)
              setVerified(false)
            }}>
              {isAdmin && <option value="owner">{labels.owner}</option>}
              <option value="staff">{labels.staff}</option>
              <option value="contractor">{labels.contractor}</option>
            </select>
          </div>
          {verifyPhone && <>
            {restaurant.phone && <p>등록된 대표 전화 <a href={`tel:${restaurant.phone}`}>{restaurant.phone}</a></p>}
            <label className="checkline"><input type="checkbox" checked={verified} disabled={busy}
              onChange={(event) => setVerified(event.target.checked)} />가게 대표 전화로 직접 연락해 사장임을 확인했어요.</label>
          </>}
        </>}
        <div className="field"><label htmlFor="manager-reason">처리 사유</label>
          <textarea id="manager-reason" required maxLength={500} value={reason} disabled={busy}
            onChange={(event) => setReason(event.target.value)} />
        </div>
        {error && <p className="notice" role="alert">{error}</p>}
        <div className="form-actions">
          {revoking && <button className="btn outline" type="button" disabled={busy} onClick={() => {
            setRevoking(null); setReason(''); setError('')
          }}>취소</button>}
          <button className="btn" disabled={busy || !reason.trim() || (!revoking && !user.trim()) || (verifyPhone && !verified)}>
            {busy ? '처리 중…' : revoking ? '권한 회수' : '권한 연결'}
          </button>
        </div>
      </form>
    </section>
    <section className="panel">
      <h2>{restaurant.name} 관리 계정</h2>
      {managers.error ? <ErrorBox error={managers.error} /> : !managers.data ? <Loading /> : <>
        {managers.data.length === 0 && <p>연결된 관리 계정이 없어요.</p>}
        {managers.data.map((manager) => <div className="menu-row" key={manager.user_id}>
          <div className="row-info">
            <h3>{manager.nickname} · {labels[manager.manager_role]}</h3>
            <small>연결 {dotDateTime(manager.granted_at)}</small>
            {manager.phone_verified_at && <p>대표 전화 확인 {dotDateTime(manager.phone_verified_at)}</p>}
          </div>
          {(isAdmin || manager.manager_role !== 'owner') && <button className="btn outline" type="button" disabled={busy}
            onClick={() => { setRevoking(manager); setReason(''); setError('') }}>회수</button>}
        </div>)}
      </>}
    </section>
  </div>
}
