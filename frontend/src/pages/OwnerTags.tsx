import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { managementApi } from '../api/management'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { useAsync } from '../lib/useAsync'
import type { Id, Restaurant } from '../types'

export default function OwnerTags({ restaurant, onDone }: { restaurant: Restaurant; onDone: () => void }) {
  const original = restaurant.tagIds ?? []
  const [selected, setSelected] = useState(original)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<Error | null>(null)
  const tags = useAsync(api.listTags, [])
  const toast = useToast()
  const changed = original.length !== selected.length || selected.some((id) => !original.includes(id))

  function select(id: Id, checked: boolean) {
    setSelected((current) => checked ? [...current, id] : current.filter((value) => value !== id))
  }

  async function save() {
    if (busy || !changed) return
    setBusy(true)
    setError(null)
    try {
      await managementApi.replaceTags(restaurant.id, selected, original)
      toast('가게 태그를 저장했어요.')
      onDone()
    } catch (error) {
      setError(error as Error)
    } finally {
      setBusy(false)
    }
  }

  if (tags.error) return <ErrorBox error={tags.error} />
  if (!tags.data) return <Loading />
  return <section className="panel">
    <h2>가게 태그</h2>
    {!tags.data.length && <p>선택할 수 있는 태그가 아직 없어요.</p>}
    <form onSubmit={(event) => { event.preventDefault(); void save() }}>
      {tags.data.map((tag) => <label key={tag.id} className="checkline">
        <input type="checkbox" checked={selected.includes(tag.id)} disabled={busy}
          onChange={(event) => select(tag.id, event.target.checked)} />{tag.name}
      </label>)}
      {error && <p className="notice coral" role="alert">{error.message}{' '}
        <button type="button" className="text-btn" onClick={onDone}>현재 태그 다시 불러오기</button>
      </p>}
      {tags.data.length > 0 && <button className="btn" disabled={!changed || busy}>태그 저장하기</button>}
    </form>
    <Link className="inline-link" to="/me/category-suggestions">새 태그 건의하기 →</Link>
  </section>
}
