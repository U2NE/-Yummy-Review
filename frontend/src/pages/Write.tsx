import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { api, isLive } from '../api'
import { hasLiveReviewMedia, hasLiveReviews, reviewsApi, type ReviewDraft } from '../api/reviews'
import { useAccount } from '../lib/account'
import { useAsync } from '../lib/useAsync'
import { money } from '../lib/format'
import { Breadcrumbs, CatalogPhoto, PageHeading } from '../components/ui'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import { ReviewPhotoInput } from '../components/ReviewPhotoInput'
import type { MenuDetail, MenuReview, ReviewPhoto } from '../types'
import { RestaurantReviewForm } from './RestaurantReviewForm'

const caption = (v: number) => (v >= 4 ? '맛있는 한 끼였어요' : v >= 3 ? '괜찮은 한 끼였어요' : '조금 아쉬웠어요')

/**
 * /write              메뉴 고르기
 * /write/:menuId      새 리뷰 (닉네임 + 비밀번호, 로그인 없음)
 * /reviews/:id/edit   리뷰 수정 (비밀번호 확인 후)
 */
export default function Write() {
  const { menuId, reviewId } = useParams()
  if (reviewId) return <EditReview key={reviewId} reviewId={Number(reviewId)} />
  if (!menuId) return <PickMenu />
  return <NewReview key={menuId} menuId={Number(menuId)} />
}

/** 헤더의 '리뷰 쓰기'로 들어오면 메뉴부터 고른다. */
function PickMenu() {
  const [{ query, page }, setSearch] = useState({ query: '', page: 1 })
  const pageSize = isLive ? 24 : Number.MAX_SAFE_INTEGER
  const menus = useAsync(() => api.listMenuPage({ q: query, sort: 'reviews' }, page, pageSize), [query, page])
  const totalPages = Math.ceil((menus.data?.meta.total ?? 0) / pageSize)
  const currentPage = menus.data?.meta.page ?? page
  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: '리뷰 작성' }]} />
      <PageHeading eyebrow="Leave a little honesty" title="어떤 메뉴를 먹었나요?" sub="리뷰를 남길 메뉴를 골라 주세요." />
      {hasLiveReviews && <Link className="inline-link" to="/me/drafts">임시 저장한 리뷰 →</Link>}
      {hasLiveReviewMedia && <Link className="inline-link" to="/write/add-menu">목록에 없는 메뉴 추가 →</Link>}
      <div className="panel">
        {isLive && <form className="search" role="search" onSubmit={(event) => {
          event.preventDefault()
          const input = new FormData(event.currentTarget).get('query')
          setSearch({ query: typeof input === 'string' ? input.trim() : '', page: 1 })
        }}>
          <input type="search" name="query" aria-label="리뷰를 남길 메뉴 또는 가게 검색" maxLength={100}
            placeholder="메뉴 또는 가게 이름" />
          <button className="btn" type="submit">검색</button>
        </form>}
        {menus.error ? <div className="notice coral" role="alert">{menus.error.message}{' '}
          <button className="text-btn" type="button" onClick={menus.reload}>다시 시도</button>
        </div> : !menus.data ? <p role="status">불러오는 중…</p> : (
          menus.data.data.length === 0 && <p>검색 결과가 없어요.</p>
        )}
        {menus.data?.data.map(({ menu: m, restaurant: r }) => (
          <div className="menu-row" key={m.id}>
            <CatalogPhoto src={m.image} alt={m.name} />
            <div className="row-info">
              <h3>{m.name}</h3>
              <p>{r.name}</p>
              <b>{money(m.priceKrw)}</b>
            </div>
            <Link className="btn outline" to={`/write/${m.id}`}>
              이 메뉴 리뷰 쓰기 ↗
            </Link>
          </div>
        ))}
        {totalPages > 1 && <nav className="form-actions" aria-label="리뷰 메뉴 검색 결과 페이지">
          <button className="btn outline" type="button" disabled={currentPage <= 1}
            onClick={() => setSearch({ query, page: currentPage - 1 })}>이전</button>
          <span>{currentPage} / {totalPages}페이지</span>
          <button className="btn outline" type="button" disabled={currentPage >= totalPages}
            onClick={() => setSearch({ query, page: currentPage + 1 })}>다음</button>
        </nav>}
      </div>
    </div>
  )
}

function NewReview({ menuId }: { menuId: number }) {
  const state = useAsync(async () => {
    const [detail, draft] = await Promise.all([api.getMenu(menuId), hasLiveReviews ? reviewsApi.findDraft(menuId) : null])
    return { detail, draft }
  }, [menuId])
  if (state.error) return <ErrorBox error={state.error} />
  if (!state.data) return <Loading />
  return <ReviewForm detail={state.data.detail} initialDraft={state.data.draft} />
}

/** 수정: 리뷰 목록의 비밀번호 확인을 거쳐 들어오면 state에 비밀번호가 있다. 없으면 여기서 다시 묻는다. */
function EditReview({ reviewId }: { reviewId: number }) {
  const state = useLocation().state as { password?: string } | null
  const [password, setPassword] = useState(state?.password ?? null)
  const data = useAsync(async () => {
    const review = await (hasLiveReviews ? reviewsApi.getMine(reviewId) : api.getMenuReview(reviewId))
    if (review.reviewType === 'restaurant') return { kind: 'restaurant' as const, review, detail: await api.getRestaurant(review.restaurantId) }
    return { kind: 'menu' as const, review, detail: await api.getMenu(review.menuId) }
  }, [reviewId])

  if (data.error) return <ErrorBox error={data.error} />
  if (!data.data) return <Loading />
  if (data.data.review.status === 'deleted') return <div className="wrap page"><Link to="/me/reviews">내 리뷰에서 상태 확인하기 →</Link></div>
  if (hasLiveReviews && data.data.review.status === 'hidden') return <ErrorBox error={new Error('검토 중이거나 숨김 처리된 리뷰는 수정할 수 없어요.')} />
  if (data.data.kind === 'restaurant') return <RestaurantReviewForm key={reviewId} restaurant={data.data.detail.restaurant} review={data.data.review} />
  if (!hasLiveReviews && password == null) return <PasswordGate reviewId={reviewId} onOk={setPassword} />
  return <ReviewForm key={reviewId} detail={data.data.detail} editing={{ review: data.data.review, password: password ?? undefined }} />
}

function PasswordGate({ reviewId, onOk }: { reviewId: number; onOk: (pw: string) => void }) {
  const toast = useToast()
  const [pw, setPw] = useState('')
  return (
    <div className="wrap page">
      <PageHeading eyebrow="Edit review" title="리뷰 비밀번호를 입력해 주세요." sub="리뷰를 쓸 때 정한 비밀번호가 맞아야 수정할 수 있어요." />
      <form
        className="panel"
        style={{ maxWidth: 420 }}
        onSubmit={async (e) => {
          e.preventDefault()
          try {
            await api.checkReviewPassword(reviewId, pw)
            onOk(pw)
          } catch (err) {
            toast((err as Error).message)
          }
        }}
      >
        <div className="field" style={{ marginTop: 0 }}>
          <label htmlFor="gate-pw">비밀번호</label>
          <input id="gate-pw" type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="off" />
        </div>
        <button className="btn wide" style={{ marginTop: 18 }} disabled={!pw}>
          확인
        </button>
      </form>
    </div>
  )
}

function ReviewForm({ detail, editing, initialDraft = null }: {
  detail: MenuDetail; editing?: { review: MenuReview; password?: string }; initialDraft?: ReviewDraft | null
}) {
  const { menu: m, restaurant: r } = detail
  const prev = editing?.review
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const toast = useToast()
  const { member } = useAccount()
  const publishedAllowed = !hasLiveReviews || Boolean(member?.school_verified && member.writing_enabled)
  const [draft, setDraft] = useState(initialDraft)
  const initial = initialDraft?.payload
  const [score, setScore] = useState<number | null>(prev?.overallScore ?? initial?.overall_score ?? (hasLiveReviews ? null : 4))
  const [aspects, setAspects] = useState<Record<'taste' | 'value' | 'portion', number | undefined>>({
    taste: prev?.tasteScore ?? initial?.taste_score ?? undefined,
    value: prev?.valueScore ?? initial?.value_score ?? undefined,
    portion: prev?.portionScore ?? initial?.portion_score ?? undefined,
  })
  const [comment, setComment] = useState(prev?.comment ?? initial?.comment ?? '')
  const [photos, setPhotos] = useState<ReviewPhoto[]>(prev?.photoAssets ?? initialDraft?.photo_assets ?? [])
  const [uploading, setUploading] = useState(false)
  const [sponsored, setSponsored] = useState(prev?.sponsored ?? initial?.sponsored ?? false)
  const [nickname, setNickname] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = true }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  const payload = {
    overallScore: score, tasteScore: aspects.taste, valueScore: aspects.value, portionScore: aspects.portion,
    comment: comment.trim() || undefined, sponsored,
  }
  const photoIds = hasLiveReviewMedia ? photos.map(({ id }) => id) : undefined
  const profilePath = `/account/profile?next=${encodeURIComponent(pathname + search)}`
  const saveDraft = async (next?: string) => {
    if (busy || uploading) return
    setBusy(true)
    try {
      setDraft(await reviewsApi.saveDraft(m.id, payload, draft, photoIds))
      setDirty(false)
      toast('리뷰를 임시 저장했어요.')
      if (next) navigate(next)
    } catch (error) {
      toast((error as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const submit = async () => {
    if (busy || uploading || score === null || !publishedAllowed) return
    const body = { ...payload, overallScore: score }
    setBusy(true)
    try {
      if (editing) {
        if (hasLiveReviews) await reviewsApi.update(editing.review, body, photoIds)
        else await api.updateMenuReview(editing.review.id, editing.password ?? '', body)
        toast('리뷰를 수정했어요.')
      } else {
        if (hasLiveReviews) await reviewsApi.create(m.id, body, draft, photoIds)
        else await api.createMenuReview({ ...body, menuId: m.id, nickname, password })
        toast('리뷰를 등록했어요. 고마워요!')
      }
      setDirty(false)
      navigate(`/menus/${m.id}`)
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="wrap page">
      <Breadcrumbs items={[{ label: r.name, to: `/restaurants/${r.id}` }, { label: m.name, to: `/menus/${m.id}` }, { label: editing ? '리뷰 수정' : '리뷰 작성' }]} />
      <PageHeading
        eyebrow="Leave a little honesty"
        title={editing ? '리뷰를 고쳐 볼까요?' : '오늘의 한입은 어땠나요?'}
        sub={editing ? '별점이나 내용을 바꾸면 모두에게 ‘수정됨’으로 표시돼요.' : '전체 별점만으로도 충분해요. 나머지는 편하게 남겨 주세요.'}
      />
      <div className="writing-layout">
        <form
          className="panel"
          onChange={() => setDirty(true)}
          onSubmit={(e) => {
            e.preventDefault()
            submit()
          }}
        >
          <fieldset className="review-inputs" disabled={busy}>
          <div className="form-head">
            <CatalogPhoto src={m.image} alt={m.name} />
            <div>
              <small>{r.name} · 메뉴 리뷰</small>
              <h2>{m.name}</h2>
              <small>현재 가격 {money(m.priceKrw)}</small>
            </div>
          </div>

          {!editing && !hasLiveReviews && (
            <div className="field" style={{ marginTop: 0 }}>
              <label>
                작성자 정보 <span className="required">필수</span>
                <small>비밀번호는 수정·삭제할 때 필요해요</small>
              </label>
              <div className="optional-scores" style={{ gridTemplateColumns: '1fr 1fr' }}>
                <input aria-label="닉네임" placeholder="닉네임" maxLength={20} value={nickname} onChange={(e) => setNickname(e.target.value)} autoComplete="off" />
                <input aria-label="비밀번호" placeholder="비밀번호 (4자 이상)" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
              </div>
            </div>
          )}

          <div className="field">
            <label>
              전체 별점 <span className="required">필수</span>
              <small>0.5점 단위로 선택해요</small>
            </label>
            <div className="star-input" aria-label="전체 별점">
              {[1, 2, 3, 4, 5].map((v) => (
                <button type="button" key={v} onClick={() => { setScore(v); setDirty(true) }} aria-label={`${v}점`}>
                  {score !== null && v <= score ? '★' : '☆'}
                </button>
              ))}
              <b>{score?.toFixed(1) ?? '–'}</b>
              <span className="muted">{score === null ? '별점을 선택해 주세요.' : caption(score)}</span>
            </div>
            <input type="range" min={0.5} max={5} step={0.5} value={score ?? 0.5}
              onChange={(e) => setScore(e.target.value === '0.5' ? null : Number(e.target.value))}
              aria-label="전체 별점 0.5점 단위 선택" aria-valuetext={score === null ? '선택 없음' : `${score}점`}
              style={{ width: '100%', margin: '14px 0 0' }} />
          </div>

          <div className="field">
            <label>
              이런 점도 알려주세요 <small>선택 · 움직인 항목만 저장돼요</small>
            </label>
            <div className="optional-scores">
              {(
                [
                  ['taste', '맛'],
                  ['value', '가성비'],
                  ['portion', '양'],
                ] as const
              ).map(([k, n]) => (
                <div key={k}>
                  <label>
                    {n}
                    <b>{aspects[k] != null ? aspects[k].toFixed(1) : '–'}</b>
                  </label>
                  <input
                    type="range"
                    min={1}
                    max={5}
                    step={0.5}
                    value={aspects[k] ?? 3}
                    aria-label={`${n} 점수`}
                    onChange={(e) => setAspects((a) => ({ ...a, [k]: Number(e.target.value) }))}
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="field">
            <label htmlFor="review-text">
              한 줄 이야기 <small>{comment.length} / 1,000 · 선택</small>
            </label>
            <textarea id="review-text" maxLength={1000} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="어떤 맛이었나요? 양이나 가격은 어땠는지도 궁금해요." />
          </div>

          {hasLiveReviewMedia && !member?.writing_suspended && <ReviewPhotoInput photos={photos} uploading={uploading} onUploading={setUploading}
            onChange={(value) => { setPhotos(value); setDirty(true) }} />}

          <label className="checkline">
            <input type="checkbox" checked={sponsored} onChange={(e) => setSponsored(e.target.checked)} />이 메뉴 또는 서비스를 무상 제공받았어요. <span className="tag gray">광고·협찬 표시</span>
          </label>
          </fieldset>

          {!publishedAllowed && <p className="notice">{member?.writing_suspended
            ? '운영팀의 결정으로 작성 권한이 정지됐어요.' : <>리뷰를 게시하려면 학교 이메일을 인증해 주세요.{' '}
              {!member?.writing_enabled ? <Link to="/account/password">비밀번호 변경하기 →</Link>
                : dirty && !editing ? <button type="button" className="text-btn" disabled={busy || uploading}
                  onClick={() => void saveDraft(profilePath)}>초안 저장 후 인증하기 →</button>
                : <Link to={profilePath}>학교 이메일 인증하기 →</Link>}</>}</p>}
          <div className="form-actions">
            <Link className="btn outline" to={`/menus/${m.id}`} onClick={(event) => {
              if (busy || uploading || (dirty && !window.confirm('저장하지 않은 작성 내용이 있어요. 나갈까요?'))) event.preventDefault()
            }}>
              취소
            </Link>
            {hasLiveReviews && !editing && !member?.writing_suspended && <button type="button" className="btn outline" disabled={busy || uploading} onClick={() => void saveDraft()}>임시 저장</button>}
            <button className="btn" disabled={busy || uploading || !publishedAllowed || score === null || (!hasLiveReviews && !editing && (!nickname.trim() || password.length < 4))}>
              {editing ? '수정 저장하기 ↗' : '리뷰 등록하기 ↗'}
            </button>
          </div>
        </form>

        <aside>
          <div className="panel tips">
            <h3>솔직한 한입을 위한 약속</h3>
            <ol>
              <li>직접 경험한 내용을 남겨주세요.</li>
              <li>다른 사람의 취향도 존중해요.</li>
              {!hasLiveReviews && <li>가격이 다르면 정정 제보로 알려주세요.</li>}
            </ol>
            {!hasLiveReviews && <div className="notice">
              로그인 없이 닉네임과 비밀번호로 남겨요.
              <br />
              비밀번호를 잊으면 수정·삭제할 수 없어요.
            </div>}
            <div className="tip-illustration">
              <span>★</span>
            </div>
            <p className="muted" style={{ marginTop: 20 }}>
              리뷰에는 작성 당시 가격이 기록돼요.
              <br />
              현재 메뉴 가격이 바뀌어도 유지됩니다.
            </p>
          </div>
        </aside>
      </div>
    </div>
  )
}
