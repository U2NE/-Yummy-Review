import { useState } from 'react'
import { Link } from 'react-router-dom'
import { managementApi } from '../api/management'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { Breadcrumbs } from '../components/ui'
import { useAccount } from '../lib/account'
import { useAsync } from '../lib/useAsync'
import type { MenuType } from '../types'

export default function AdminMenuTypes() {
  const { member } = useAccount()
  if (!member?.is_server_admin) return <ErrorBox error={new Error('서비스 관리자만 분류를 바꿀 수 있어요.')} />
  return <MenuTypesEditor />
}

function MenuTypesEditor() {
  const types = useAsync(managementApi.menuTypes, [])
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
      toast('메뉴 종류 목록을 갱신했어요.')
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <div className="wrap page">
    <Breadcrumbs items={[{ label: '서비스 관리', to: '/admin' }, { label: '메뉴 종류' }]} />
    <h1>메뉴 종류</h1>
    {types.error ? <ErrorBox error={types.error} /> : !types.data ? <Loading /> : <div className="hours-editor">
      <section className="panel">
        <form onSubmit={(event) => {
          event.preventDefault()
          void commit(() => managementApi.changeMenuType(target?.id ?? null, name.trim()))
        }}>
          <div className="field"><label htmlFor="category-name">{target ? '선택한 종류 이름' : '새 메뉴 종류'}</label>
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
        {types.data.length === 0 && <p>아직 등록된 종류가 없어요.</p>}
        {types.data.map((type) => <div className="menu-row" key={type.id}>
          <div className="row-info"><h2>{type.name}</h2></div>
          <Link className="inline-link" to={`/compare/${type.id}`}>비교 보기 ↗</Link>
          <button type="button" className="btn outline" disabled={busy} onClick={() => choose(type)}>이름 수정</button>
          <button type="button" className="text-btn" disabled={busy} onClick={() => {
            if (window.confirm(`‘${type.name}’을 삭제할까요?`)) void commit(() => managementApi.removeMenuType(type.id))
          }}>삭제</button>
        </div>)}
      </section>
    </div>}
  </div>
}
