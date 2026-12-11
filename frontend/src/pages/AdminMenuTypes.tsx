import { useState } from 'react'
import { Link } from 'react-router-dom'
import { managementApi, type CategoryKind } from '../api/management'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { useAsync } from '../lib/useAsync'
import type { MenuType } from '../types'

const titles = { menu_types: '메뉴 종류', locations: '위치 분류', foods: '음식 분류', tags: '가게 태그' }

export default function AdminMenuTypes({ kind = 'menu_types' }: { kind?: CategoryKind }) {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자만 분류를 바꿀 수 있어요.')} />
  return <CategoryEditor key={kind} kind={kind} />
}

function CategoryEditor({ kind }: { kind: CategoryKind }) {
  const types = useAsync(() => managementApi.categories(kind), [kind])
  const title = titles[kind]
  const [target, setTarget] = useState<MenuType | null>(null)
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()

  function choose(type: MenuType | null) {
    setTarget(type)
    setName(type?.name ?? '')
    setError('')
  }

  async function commit(action: () => Promise<void>) {
    setBusy(true)
    setError('')
    try {
      await action()
      choose(null)
      types.reload()
      toast(`${title} 목록을 갱신했어요.`)
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '서비스 관리', to: '/admin' }, { label: title }]} />
    <h1>{title}</h1>
    {types.error ? <ErrorBox error={types.error} /> : !types.data ? <Loading /> : <div className="hours-editor">
      <section className="panel">
        <form onSubmit={(event) => {
          event.preventDefault()
          void commit(() => managementApi.changeCategory(kind, target?.id ?? null, name.trim()))
        }}>
          <div className="field"><label htmlFor="category-name">{target ? '선택한 분류 이름' : `새 ${title}`}</label>
            <input id="category-name" required maxLength={80} value={name} disabled={busy}
              onChange={(event) => setName(event.target.value)} />
          </div>
          {error && <p className="notice" role="alert">{error}</p>}
          <div className="form-actions">
            {target && <button className="btn outline" type="button" disabled={busy} onClick={() => choose(null)}>취소</button>}
            <button className="btn" disabled={!name.trim() || busy}>{target ? '이름 저장' : '추가'}</button>
          </div>
        </form>
      </section>
      <section className="panel">
        {types.data.length === 0 && <p>아직 등록된 분류가 없어요.</p>}
        {types.data.map((type) => <div className="menu-row" key={type.id}>
          <div className="row-info"><h2>{type.name}</h2></div>
          {kind === 'menu_types' && <Link className="inline-link" to={`/compare/${type.id}`}>비교 보기 ↗</Link>}
          <button type="button" className="btn outline" disabled={busy} onClick={() => choose(type)}>이름 수정</button>
          <button type="button" className="text-btn" disabled={busy} onClick={() => {
            if (window.confirm(`‘${type.name}’을 삭제할까요?`)) void commit(() => managementApi.removeCategory(kind, type.id))
          }}>삭제</button>
        </div>)}
      </section>
    </div>}
  </div>
}
