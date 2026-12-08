import { Link } from 'react-router-dom'
import { useToast } from './feedback'

type Role = 'owner' | 'admin'

const config: Record<Role, { name: string; sub: string; group: string; help: string; items: string[] }> = {
  owner: {
    name: '정문한상', sub: '가게 관리자', group: 'MY RESTAURANT',
    help: '연결된 가게의 정보만 관리할 수 있습니다.',
    items: ['메뉴·가격 관리', '리뷰·답글', '영업·품절 관리', '정정 제보', '변경 이력'],
  },
  admin: {
    name: '한입 운영팀', sub: '서비스 관리자', group: 'OPERATIONS',
    help: '모든 처리에는 담당자와 사유가 기록됩니다.',
    items: ['신고 검토', '이의제기', '가게·업주 승인', '정보 정정', '조치 이력'],
  },
}

/** 사이드 메뉴. 첫 항목만 구현돼 있고 나머지는 아직 준비 중이라고 알린다. */
export function SideNav({ role, counts = {}, name }: { role: Role; counts?: Record<string, number | string>; name?: string }) {
  const c = config[role]
  const toast = useToast()
  return (
    <aside className="side-nav">
      <div className="side-profile">
        <div className="user-icon">{(name ?? c.name).slice(0, 1)}</div>
        <b>{name ?? c.name}</b>
        <small>{c.sub}</small>
      </div>
      <div className="nav-group">{c.group}</div>
      {c.items.map((label, i) =>
        i === 0 ? (
          <a key={label} className="active" href="#top">
            {label}
            <small>{counts[label] ?? ''}</small>
          </a>
        ) : (
          <a
            key={label}
            href="#"
            onClick={(e) => {
              e.preventDefault()
              toast(`'${label}' 화면은 아직 준비 중이에요.`)
            }}
          >
            {label}
            <small>{counts[label] ?? ''}</small>
          </a>
        ),
      )}
      <div className="help">{c.help}</div>
      <Link to="/">← 메뉴 탐색으로</Link>
    </aside>
  )
}
