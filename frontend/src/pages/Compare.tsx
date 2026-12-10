import { useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { api, isLive } from '../api'
import { useAsync } from '../lib/useAsync'
import { dotDate, money, score1 } from '../lib/format'
import { Breadcrumbs, CatalogPhoto, PageHeading } from '../components/ui'
import { Dialog, ErrorBox, Loading } from '../components/feedback'
import type { Id, MenuDetail } from '../types'

const MAX = 3

/** S-06: 같은 메뉴 종류(menu_type)끼리 가격·평점·양을 비교한다. */
export default function Compare() {
  const reference = Number(useParams().menuId)
  const [params, setParams] = useSearchParams()
  const preference = Number(params.get('menu'))
  const preferred = Number.isSafeInteger(preference) && preference > 0 ? preference : undefined
  const requestedSort = params.get('sort')
  const sort = requestedSort === 'rating_desc' || requestedSort === 'distance_asc' ? requestedSort : 'price_asc'
  const [picked, setPicked] = useState<{ base: Id; ids: Id[] } | null>(null)
  const [dialog, setDialog] = useState(false)

  const data = useAsync(async () => {
    if (isLive) {
      const [type, candidates] = await Promise.all([api.getMenuType(reference), api.listSameTypeMenus(reference, sort, preferred)])
      return { type, candidates, menuId: candidates.some((row) => row.menu.id === preferred) ? preferred! : candidates[0]?.menu.id ?? null }
    }
    const base = await api.getMenu(reference)
    const candidates = base.menuType ? await api.listSameTypeMenus(base.menuType.id) : []
    return { type: base.menuType, candidates, menuId: base.menu.id }
  }, [reference, sort, preferred])

  if (data.error) return <ErrorBox error={data.error} />
  if (!data.data) return <Loading />
  const { type, candidates: all, menuId } = data.data
  if (!type) return <ErrorBox error={new Error('이 메뉴는 아직 메뉴 종류가 정해지지 않아 비교할 수 없어요.')} />
  if (menuId === null) return <div className="wrap page"><h1>{type.name} 비교</h1><p className="notice">비교할 판매 메뉴가 없어요.</p></div>

  const ids = (picked?.base === menuId ? picked.ids : null) ?? [menuId, ...all.filter((c) => c.menu.id !== menuId).map((c) => c.menu.id)].slice(0, MAX)
  const products = all.filter((candidate) => ids.includes(candidate.menu.id))

  const best = (get: (p: MenuDetail) => number | null, dir: 'min' | 'max') => {
    const vals = products.map(get).filter((v): v is number => v != null)
    if (vals.length < 2) return null
    return dir === 'min' ? Math.min(...vals) : Math.max(...vals)
  }
  const cheapest = best((p) => p.menu.priceKrw, 'min')
  const bestTaste = best((p) => p.aspectAverages.taste, 'max')
  const bestValue = best((p) => p.aspectAverages.value, 'max')
  const bestPortion = best((p) => p.aspectAverages.portion, 'max')

  const row = (label: string, render: (p: MenuDetail) => ReactNode) => (
    <>
      <div className="table-label">{label}</div>
      {products.map((p) => (
        <div key={p.menu.id} className={p.menu.id === menuId ? 'selected' : ''}>
          {render(p)}
        </div>
      ))}
    </>
  )
  const aspect = (v: number | null, top: number | null, label = '높은 평가') => (
    <>
      <b>{v != null ? score1(v) : '–'}</b>
      {v != null && v === top && <span className="best">{label}</span>}
    </>
  )

  const typeName = type.name
  const style = products.length === MAX ? undefined : { gridTemplateColumns: `170px repeat(${products.length}, minmax(0,1fr))` }

  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: '같은 종류 비교' }]} />
      <PageHeading
        eyebrow="Bite by bite"
        title={`같은 ${typeName}, 다른 매력.`}
        sub="같은 메뉴 종류끼리 가격과 평가를 나란히 비교해 보세요."
        actions={
          <button className="btn outline" onClick={() => setDialog(true)}>
            비교 메뉴 변경 ＋
          </button>
        }
      />
      {isLive && <div className="filters">
        <label>비교 순서 <select value={sort} onChange={(event) => {
          const next = new URLSearchParams(params)
          next.set('sort', event.target.value)
          setParams(next)
        }}>
          <option value="price_asc">가격 낮은 순</option>
          <option value="rating_desc">평점 높은 순</option>
          <option value="distance_asc">도보 가까운 순</option>
        </select></label>
      </div>}
      {products.length < 2 && <div className="notice" style={{ marginBottom: 20 }}>‘{typeName}’ 종류에 비교할 다른 메뉴가 아직 없어요.</div>}
      <div className="compare-table" style={style}>
        <div className="table-label">
          메뉴 종류
          <b style={{ display: 'block', marginTop: 8, fontSize: 17 }}>{typeName}</b>
        </div>
        {products.map((p) => {
          const mine = p.menu.id === menuId
          return (
            <div key={p.menu.id} className={`product ${mine ? 'selected' : ''}`}>
              <CatalogPhoto src={p.menu.image} alt={p.menu.name} hasInstagramPhoto={Boolean(p.menu.instagramPostCode)} />
              <span className={`tag ${mine ? 'coral' : 'gray'}`}>{mine ? '내가 고른 메뉴' : '같은 종류'}</span>
              <h2>{p.menu.name}</h2>
              <small>
                {p.restaurant.name}{p.restaurant.walkMinutes === null ? '' : ` · 도보 ${p.restaurant.walkMinutes}분`}
              </small>
            </div>
          )
        })}
        {row('현재 가격', (p) => (
          <>
            <strong>{money(p.menu.priceKrw)}</strong>
            {cheapest !== null && p.menu.priceKrw === cheapest && <span className="best">가장 저렴</span>}
          </>
        ))}
        {row('전체 평점', (p) => (
          <strong className="score">{p.rating.average != null ? `★ ${score1(p.rating.average)}` : `평가 ${p.rating.raters}명`}</strong>
        ))}
        {row('맛', (p) => aspect(p.aspectAverages.taste, bestTaste))}
        {row('가성비', (p) => aspect(p.aspectAverages.value, bestValue))}
        {row('양', (p) => aspect(p.aspectAverages.portion, bestPortion))}
        {isLive && row('제공량', (p) => p.menu.portion ?? '정보 없음')}
        {isLive && row('오늘 이용', (p) => p.menu.soldOutDates.length ? '오늘 품절'
          : p.restaurant.todayHours?.status === 'open' ? '영업 중'
            : p.restaurant.todayHours?.status === 'closed' ? '영업시간 외' : '영업시간 정보 없음')}
        {row('평가 인원', (p) => `${p.rating.raters}명`)}
        {row('가격 확인일', (p) => dotDate(p.menu.priceVerifiedAt))}
        {row('자세히 보기', (p) => (
          <Link className="btn outline" to={`/menus/${p.menu.id}`}>
            메뉴 상세 ↗
          </Link>
        ))}
      </div>
      <div className="compare-bottom">
        <p>항목별 평점은 해당 항목에 답한 회원의 공개 리뷰로 계산합니다. 평가 3명 미만이면 숫자를 보여 주지 않아요.</p>
      </div>

      <Dialog open={dialog} onClose={() => setDialog(false)}>
        <div className="eyebrow coral">비교할 메뉴</div>
        <h2 style={{ marginTop: 15 }}>같은 종류에서 골라요.</h2>
        <p>‘{typeName}’으로 분류된 메뉴끼리 비교합니다. 최대 {MAX}개까지 고를 수 있어요.</p>
        {all.map((c) => {
          const on = ids.includes(c.menu.id)
          const locked = c.menu.id === menuId
          return (
            <button
              key={c.menu.id}
              className="menu-row"
              style={{ width: '100%', textAlign: 'left' }}
              disabled={locked}
              onClick={() => {
                const next = on ? ids.filter((x) => x !== c.menu.id) : ids.length < MAX ? [...ids, c.menu.id] : ids
                setPicked({ base: menuId, ids: next })
              }}
            >
              <CatalogPhoto src={c.menu.image} alt={c.menu.name} hasInstagramPhoto={Boolean(c.menu.instagramPostCode)} />
              <div className="row-info">
                <h3>{c.menu.name}</h3>
                <p>{c.restaurant.name}</p>
                <b>{money(c.menu.priceKrw)}</b>
              </div>
              <span className={`tag ${on ? 'mint' : 'gray'}`}>{locked ? '기준 메뉴' : on ? '선택됨' : '선택'}</span>
            </button>
          )
        })}
        <div className="dialog-actions">
          <button className="btn wide" onClick={() => setDialog(false)}>
            이 메뉴로 비교하기
          </button>
        </div>
      </Dialog>
    </div>
  )
}
