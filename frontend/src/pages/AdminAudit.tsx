import { useSearchParams } from 'react-router-dom'
import { accountRequest } from '../api/reviews'
import { ErrorBox, Loading } from '../components/feedback'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { dotDateTime } from '../lib/format'
import { useAsync } from '../lib/useAsync'

const resources: Record<string, string> = {
  member_details: '비공개 회원 정보', review: '리뷰', reply: '답글', account: '계정',
  review_appeal: '리뷰 이의제기', account_appeal: '계정 이의제기', menu: '메뉴', category: '분류',
  restaurant: '가게', service_calendar: '학기·방학 달력', correction: '정정 제보',
}

const actions: Record<string, string> = {
  read: '열람', temp_hide: '임시 숨김', keep: '공개 유지', hide: '숨김', remove: '삭제', restore: '복원',
  hold_rating: '평점 보류', release_rating: '평점 보류 해제', suspend: '작성 권한 정지 요청', approve_suspend: '정지 승인',
  grant_admin: '관리자 지정', revoke_admin: '관리자 해제', accepted: '이의 인정', rejected: '반려', applied: '반영',
  change_price: '가격 변경', create: '등록', rename: '이름 변경', delete: '삭제', close: '폐업 처리', reopen: '영업 재개',
  grant: '관리 권한 부여', revoke: '관리 권한 회수', replace_hours: '정기 영업시간 변경', change_override: '날짜별 영업 변경',
  replace_seasons: '학기·방학 설정', replace_tags: '태그 변경', merge: '병합',
  create_restaurant: '가게 등록', update_restaurant: '가게 정보 변경',
}

const fields: Record<string, string> = {
  verification: '학교 인증 일시', school_email: '학교 이메일', real_name: '실명', student_no: '학번', department: '학과', contact: '연락처',
  owner: '사장', staff: '직원', contractor: '위탁 담당자', name: '이름', address: '주소', phone: '대표 전화',
  walk_minutes: '도보 시간', hours: '정기 영업시간', day_override: '날짜별 영업 변경', price_krw: '가격', portion: '제공량', sale_status: '판매 상태',
}

interface AuditEvent {
  id: string
  resource_type: string
  resource_id: string | null
  actor_id: string | null
  action: string
  field: string | null
  reason: string | null
  created_at: string
}

export default function AdminAudit() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자 권한이 필요해요.')} />
  return <AuditList />
}

function AuditList() {
  const [params, setParams] = useSearchParams()
  const pageParam = Number(params.get('page'))
  const page = Number.isSafeInteger(pageParam) && pageParam > 0 ? pageParam : 1
  const query = new URLSearchParams(params)
  const from = params.get('from')
  const to = params.get('to')
  if (from) query.set('from', `${from}T00:00:00+09:00`)
  if (to) query.set('to', `${to}T23:59:59.999999+09:00`)
  query.set('page', String(page))
  const log = useAsync(() => accountRequest<{ data: AuditEvent[]; meta: { total: number; page_size: number } }>(
    `/admin/audit?${query}`,
  ), [query.toString()])

  function goToPage(next: number) {
    const nextParams = new URLSearchParams(params)
    if (next <= 1) nextParams.delete('page')
    else nextParams.set('page', String(next))
    setParams(nextParams)
  }

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '운영 관리', to: '/admin' }, { label: '감사 기록' }]} />
    <h1>운영 감사 기록</h1>
    <form className="panel" key={Array.from(params).filter(([key]) => key !== 'page').flat().join('|')} onSubmit={(event) => {
      event.preventDefault()
      const filters = new URLSearchParams()
      for (const [name, raw] of new FormData(event.currentTarget)) {
        if (typeof raw === 'string' && raw.trim()) filters.set(name, raw.trim())
      }
      setParams(filters)
    }}>
      <label className="field">대상 유형
        <select name="resource_type" defaultValue={params.get('resource_type') ?? ''}>
          <option value="">전체 유형</option>
          {Object.entries(resources).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
      </label>
      <label className="field">대상 ID
        <input name="resource_id" maxLength={100} defaultValue={params.get('resource_id') ?? ''} />
      </label>
      <label className="field">처리한 계정 ID
        <input name="actor_id" maxLength={36} defaultValue={params.get('actor_id') ?? ''} />
      </label>
      <div className="form-actions">
        <label className="field">기간 시작 <input type="date" name="from" defaultValue={from ?? ''} /></label>
        <label className="field">기간 종료 <input type="date" name="to" defaultValue={to ?? ''} /></label>
      </div>
      <div className="form-actions">
        <button className="btn">검색</button>
        <button className="btn outline" type="button" onClick={(event) => { event.currentTarget.form?.reset(); setParams({}) }}>조건 지우기</button>
      </div>
    </form>
    {log.error ? <ErrorBox error={log.error} /> : !log.data ? <Loading /> : <>
      {!log.data.data.length && <p>검색 조건에 맞는 기록이 없어요.</p>}
      {log.data.data.map((entry) => <article className="panel" key={entry.id}>
        <h2>{resources[entry.resource_type]} · {actions[entry.action] ?? entry.action}</h2>
        <p>{dotDateTime(entry.created_at)}</p>
        {entry.resource_id && <p>대상 <code>{entry.resource_id}</code></p>}
        {entry.actor_id && <p>처리 계정 <code>{entry.actor_id}</code></p>}
        {entry.field && <p>{entry.field.startsWith('target ') ? `남긴 항목 ${entry.field.slice(7)}` : fields[entry.field] ?? entry.field}</p>}
        {entry.reason && <p>{entry.reason}</p>}
      </article>)}
      {(page > 1 || log.data.meta.total > log.data.meta.page_size) && <nav className="form-actions" aria-label="감사 기록 페이지">
        <button className="btn outline" disabled={page <= 1} onClick={() => goToPage(page - 1)}>이전</button>
        <span>{page}페이지</span>
        <button className="btn outline" disabled={page * log.data.meta.page_size >= log.data.meta.total} onClick={() => goToPage(page + 1)}>다음</button>
      </nav>}
    </>}
  </div>
}
