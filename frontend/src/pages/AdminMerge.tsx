import { useState } from 'react'
import { Link } from 'react-router-dom'
import { accountRequest } from '../api/reviews'
import { Breadcrumbs } from '../components/ui'
import { ErrorBox } from '../components/feedback'
import { useAccount } from '../lib/account'
import { money } from '../lib/format'

const labels: Record<string, string> = {
  reviews: '리뷰', drafts: '리뷰 초안', corrections: '정정 제보', price_history: '가격 이력', photos: '사진',
  menus: '메뉴', categories: '음식 분류', tags: '가게 태그', hours: '영업시간·날짜 예외', name: '이름', price: '가격',
  sale_status: '판매 상태', components: '구성', address: '주소', phone: '전화번호', business_status: '영업 상태',
  manager_access: '원본 가게의 관리 권한은 대표 가게에 자동으로 부여되지 않아요.',
  same_record: '이동할 원본과 남길 대상이 같아요.', different_restaurant: '같은 가게에 등록된 메뉴만 병합할 수 있어요.',
  unverified_menu: '미확인 또는 반려된 메뉴가 포함돼 있어요.',
  overlapping_drafts: '한 회원이 두 메뉴 모두에 초안을 저장했어요.', legacy_reviews: '이전 서비스의 리뷰가 원본 메뉴에 연결돼 있어요.',
  already_merged: '이미 다른 항목에 병합된 원본이나 대상이 포함돼 있어요.', target_unpublished: '남길 메뉴는 공개 상태여야 해요.',
}

interface Entry { id: string; name: string; address?: string | null; price_krw?: number | null }
interface Preview {
  source?: Entry
  target?: Entry
  counts: Record<string, number>
  conflicts: string[]
  blocked: string[]
  can_merge: boolean
}

export default function AdminMerge() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <MergeForm />
}

function MergeForm() {
  const [type, setType] = useState<'menu' | 'restaurant'>('menu')
  const [source, setSource] = useState('')
  const [target, setTarget] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [reason, setReason] = useState('')
  const [merged, setMerged] = useState<{ target_id: string; merge_id: string; type: 'menu' | 'restaurant' } | null>(null)
  const [error, setError] = useState<Error | null>(null)
  const [busy, setBusy] = useState(false)
  const kind = type === 'menu' ? '메뉴' : '가게'

  async function loadPreview() {
    if (busy) return
    setPreview(null)
    setMerged(null)
    setError(null)
    setBusy(true)
    try {
      const { data } = await accountRequest<{ data: Preview }>('/admin/merges/preview', 'POST', {
        type, source_id: source.trim(), target_id: target.trim(),
      })
      setPreview(data)
    } catch (error) {
      setError(error as Error)
    } finally {
      setBusy(false)
    }
  }

  async function merge() {
    if (busy || !preview?.can_merge || !preview.source || !preview.target || !reason.trim()) return
    if (!window.confirm(`‘${preview.source.name}’의 기록을 ‘${preview.target.name}’으로 병합할까요? 이 작업은 되돌릴 수 없어요.`)) return
    const collection = type === 'menu' ? 'menus' : 'restaurants'
    setBusy(true)
    setError(null)
    try {
      const { data } = await accountRequest<{ data: { target_id: string; merge_id: string } }>(
        `/admin/${collection}/${preview.source.id}/merge`, 'POST', { target_id: preview.target.id, reason, preview },
      )
      setMerged({ ...data, type })
      setReason('')
      setPreview(null)
    } catch (error) {
      setError(error as Error)
      setPreview(null)
    } finally {
      setBusy(false)
    }
  }

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '운영 관리', to: '/admin' }, { label: '중복 병합' }]} />
    <h1>중복 가게·메뉴 병합</h1>
    <form className="panel" onSubmit={(event) => { event.preventDefault(); void loadPreview() }} onChange={() => setPreview(null)}>
      <label className="field">대상 유형
        <select value={type} disabled={busy} onChange={(event) => { setType(event.target.value as typeof type); setSource(''); setTarget('') }}>
          <option value="menu">메뉴</option><option value="restaurant">가게</option>
        </select>
      </label>
      <label className="field">이동할 {kind} ID
        <input value={source} onChange={(event) => setSource(event.target.value)} inputMode="numeric" pattern="[0-9]+" disabled={busy} required />
      </label>
      <label className="field">남길 {kind} ID
        <input value={target} onChange={(event) => setTarget(event.target.value)} inputMode="numeric" pattern="[0-9]+" disabled={busy} required />
      </label>
      <button className="btn" disabled={busy}>미리보기</button>
    </form>
    {error && <ErrorBox error={error} />}
    {merged && <p className="notice" role="status">
      병합을 기록했어요. 기록 ID {merged.merge_id}{' '}
      <Link className="inline-link" to={`/${merged.type === 'menu' ? 'menus' : 'restaurants'}/${merged.target_id}`}>남긴 항목 보기 →</Link>
    </p>}
    {preview && <section className="panel" aria-live="polite">
      {preview.source && <Record label="이동할 원본" entry={preview.source} />}
      {preview.target && <Record label="남길 대상" entry={preview.target} />}
      {Object.keys(preview.counts).length > 0 && <>
        <h2>원본에 연결된 데이터</h2>
        <p>{Object.entries(preview.counts).map(([key, count]) => `${labels[key] ?? key} ${count}건`).join(' · ')}</p>
      </>}
      {preview.conflicts.length > 0 && <>
        <h2>확인할 차이</h2>
        <ul>{preview.conflicts.map((key) => <li key={key}>{labels[key] ?? key}</li>)}</ul>
      </>}
      {!preview.can_merge && <div className="notice coral">
        <ul>{preview.blocked.map((key) => <li key={key}>{labels[key] ?? key}</li>)}</ul>
      </div>}
      {preview.can_merge && <form onSubmit={(event) => { event.preventDefault(); void merge() }}>
        <label className="field">같은 {kind}임을 확인한 근거와 병합 사유
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} disabled={busy} required />
        </label>
        <p>충돌하는 가격과 영업 정보는 남길 항목의 값을 사용합니다.</p>
        <button className="btn" disabled={busy || !reason.trim()}>병합 확인</button>
      </form>}
    </section>}
  </div>
}

function Record({ label, entry }: { label: string; entry: Entry }) {
  return <>
    <h2>{label}</h2>
    <p>{entry.name} · ID {entry.id}</p>
    {entry.address && <p>{entry.address}</p>}
    {entry.price_krw !== undefined && <p>{money(entry.price_krw)}</p>}
  </>
}
