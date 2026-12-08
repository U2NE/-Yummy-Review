import { useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../api'
import { useAsync } from '../lib/useAsync'
import { RequireStaff } from '../components/RequireStaff'
import { reportReasonLabel } from '../lib/labels'
import { dotDate, dotDateTime, money, score1, starString, todayKst } from '../lib/format'
import { SideNav } from '../components/SideNav'
import { Dialog, ErrorBox, Loading, useToast } from '../components/feedback'
import type { CorrectionRequest, Id, Menu, ReportReason, Review, SaleStatus } from '../types'

const saleLabels: Array<[SaleStatus, string]> = [
  ['on_sale', '판매 중'],
  ['seasonal', '시즌 한정'],
  ['discontinued', '판매 종료'],
  ['unreleased', '출시 전 비공개'],
]

const fieldLabel: Record<CorrectionRequest['field'], string> = { price: '가격', hours: '영업시간', menu_info: '메뉴 정보' }

/** 사장 관리 (O-04·O-05·O-07·O-08·O-09). 로그인한 사장의 첫 번째 가게를 관리한다. */
export default function Owner() {
  return (
    <RequireStaff role="owner">
      {(staff) =>
        staff.managedRestaurantIds[0] == null ? (
          <ErrorBox error={new Error('연결된 가게가 없어요. 운영팀에 가게 연결을 요청해 주세요.')} />
        ) : (
          <OwnerWorkspace restaurantId={staff.managedRestaurantIds[0]} />
        )
      }
    </RequireStaff>
  )
}

function OwnerWorkspace({ restaurantId }: { restaurantId: Id }) {
  const toast = useToast()
  const info = useAsync(() => api.getRestaurant(restaurantId), [restaurantId])
  const menus = useAsync(() => api.listRestaurantMenus(restaurantId), [restaurantId])
  const corrections = useAsync(() => api.listCorrections(restaurantId), [restaurantId])
  const [selectedId, setSelectedId] = useState<Id | null>(null)
  const [onlySoldOut, setOnlySoldOut] = useState(false)
  const [reviewing, setReviewing] = useState<CorrectionRequest | null>(null)

  if (info.error) return <ErrorBox error={info.error} />
  if (!info.data || !menus.data) return <Loading />

  const today = todayKst()
  const all = menus.data.map((x) => x.menu)
  const soldOut = all.filter((m) => m.soldOutDates.includes(today))
  const rows = onlySoldOut ? soldOut : all
  const selected = all.find((m) => m.id === selectedId) ?? all[0]
  const pending = corrections.data ?? []
  const menuName = (id?: Id) => all.find((m) => m.id === id)?.name

  return (
    <div className="wrap page">
      <div className="sidebar-layout">
        <SideNav role="owner" name={info.data.restaurant.name} counts={{ '메뉴·가격 관리': all.length, '정정 제보': pending.length || '' }} />
        <section>
          <div className="management-head">
            <div>
              <div className="eyebrow coral">Owner workspace</div>
              <h1>{info.data.restaurant.name} 관리</h1>
              <p>오늘도 맛있는 한 끼를 준비해 볼까요?</p>
            </div>
            <Link className="btn outline" to={`/restaurants/${restaurantId}`}>
              손님 화면 보기 ↗
            </Link>
          </div>
          <div className="summary-grid">
            <div className="summary highlight">
              <small>판매 중 메뉴</small>
              <strong>{all.filter((m) => m.saleStatus === 'on_sale').length}</strong>
            </div>
            <div className="summary">
              <small>오늘 품절</small>
              <strong>{soldOut.length}</strong>
            </div>
            <div className="summary">
              <small>미처리 정정 제보</small>
              <strong style={{ color: '#e77752' }}>{pending.length}</strong>
            </div>
          </div>

          <div className="manage-layout">
            <section>
              <div className="panel table-panel">
                <div className="mini-head">
                  <h2>메뉴·가격 관리</h2>
                  <button className="btn small ink" onClick={() => toast('메뉴 추가 화면은 아직 준비 중이에요.')}>
                    ＋ 메뉴 추가
                  </button>
                </div>
                <div className="tabbar">
                  <button className={!onlySoldOut ? 'active' : ''} onClick={() => setOnlySoldOut(false)}>
                    전체 메뉴 {all.length}
                  </button>
                  <button className={onlySoldOut ? 'active' : ''} onClick={() => setOnlySoldOut(true)}>
                    오늘 품절 {soldOut.length}
                  </button>
                </div>
                <table>
                  <thead>
                    <tr>
                      <th>메뉴</th>
                      <th>현재 가격</th>
                      <th>판매 상태</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((m) => {
                      const so = m.soldOutDates.includes(today)
                      return (
                        <tr key={m.id} className={m.id === selected?.id ? 'selected' : ''}>
                          <td>
                            <div className="table-menu">
                              <img src={m.image} alt={m.name} />
                              <div>
                                {m.name}
                                <small>가격 확인 {dotDate(m.priceVerifiedAt)}</small>
                              </div>
                            </div>
                          </td>
                          <td>{money(m.priceKrw)}</td>
                          <td>
                            <span className={`tag ${so ? 'red' : m.saleStatus === 'on_sale' ? 'mint' : 'gray'}`}>
                              {so ? '오늘 품절' : saleLabels.find(([k]) => k === m.saleStatus)?.[1]}
                            </span>
                          </td>
                          <td>
                            <button className="icon-btn" onClick={() => setSelectedId(m.id)} aria-label={`${m.name} 수정`}>
                              ✎
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                <p className="muted" style={{ fontSize: 11, marginTop: 17 }}>
                  가격 변경은 이력에 남습니다. 리뷰의 작성 당시 가격은 유지돼요.
                </p>
              </div>

              <div className="panel" style={{ marginTop: 18, padding: 22 }}>
                <div className="mini-head">
                  <h2>확인이 필요한 제보</h2>
                  <span className="tag yellow">{pending.length}건</span>
                </div>
                {pending.length === 0 && <p className="muted">확인할 제보가 없어요.</p>}
                {pending.map((c) => (
                  <div className="report-item" key={c.id}>
                    <span className="report-icon">{c.field === 'price' ? '₩' : '◷'}</span>
                    <div>
                      <b>
                        {menuName(c.menuId) ?? info.data!.restaurant.name} {fieldLabel[c.field]}이(가) 달라요
                      </b>
                      <p>
                        {c.currentValue ? `${c.currentValue} → ` : ''}
                        {c.reportedValue} · {c.reporterNickname}
                        <br />
                        {dotDateTime(c.createdAt)} · {c.hasEvidencePhoto ? '사진 근거 첨부' : '사진 없음'} · 기한 {dotDateTime(c.ownerDueAt)}
                      </p>
                    </div>
                    <button className="btn outline" onClick={() => setReviewing(c)}>
                      확인
                    </button>
                  </div>
                ))}
              </div>

              <OwnerReviewsPanel restaurantId={restaurantId} />
            </section>

            {selected && (
              <MenuEditPanel
                // 저장 후 목록이 새로 오면 키가 바뀌어 폼이 새 값으로 다시 그려진다
                key={`${selected.id}:${selected.name}:${selected.priceKrw}:${selected.saleStatus}:${selected.soldOutDates.join()}`}
                menu={selected}
                onSaved={() => {
                  menus.reload()
                  toast('변경 내용을 저장했어요.')
                }}
              />
            )}
          </div>
        </section>
      </div>

      <CorrectionReviewDialog
        correction={reviewing}
        title={reviewing ? `${menuName(reviewing.menuId) ?? info.data.restaurant.name} · ${fieldLabel[reviewing.field]}` : ''}
        onClose={() => setReviewing(null)}
        onDone={() => {
          setReviewing(null)
          corrections.reload()
        }}
      />
    </div>
  )
}

function MenuEditPanel({ menu, onSaved }: { menu: Menu; onSaved: () => void }) {
  const toast = useToast()
  const today = todayKst()
  const [name, setName] = useState(menu.name)
  const [price, setPrice] = useState(String(menu.priceKrw))
  const [status, setStatus] = useState<SaleStatus>(menu.saleStatus)
  const [soldOut, setSoldOut] = useState(menu.soldOutDates.includes(today))
  const history = useAsync(() => api.listPriceHistory(menu.id), [menu.id])

  const save = async () => {
    const priceKrw = Number(price)
    if (!name.trim()) return toast('메뉴 이름을 입력해 주세요.')
    try {
      await api.updateMenu(menu.id, { name: name.trim(), priceKrw, saleStatus: status, soldOutToday: soldOut })
      onSaved()
    } catch (e) {
      toast((e as Error).message)
    }
  }

  return (
    <aside className="panel edit-panel">
      <div className="mini-head">
        <h2>메뉴 수정</h2>
        <span className="tag gray">편집 중</span>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <div className="field">
          <label htmlFor="edit-name">메뉴 이름</label>
          <input id="edit-name" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="edit-price">
            현재 가격 <small>원</small>
          </label>
          <input id="edit-price" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} inputMode="numeric" />
        </div>
        <div className="field">
          <label htmlFor="edit-status">판매 상태</label>
          <select id="edit-status" value={status} onChange={(e) => setStatus(e.target.value as SaleStatus)}>
            {saleLabels.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="switch-row">
          <span>오늘 품절로 표시</span>
          <button className={`toggle ${soldOut ? '' : 'off'}`} type="button" role="switch" aria-checked={soldOut} aria-label="오늘 품절로 표시" onClick={() => setSoldOut((s) => !s)} />
        </div>
        <div className="notice">오늘 품절은 한국 날짜 기준으로 당일에만 적용됩니다.</div>
        <button className="btn wide" style={{ marginTop: 19 }}>
          변경 내용 저장
        </button>
      </form>
      <div className="history">
        <b>최근 가격 변경 이력</b>
        {history.data?.length === 0 && <p>변경 이력이 없어요.</p>}
        {history.data?.slice(0, 3).map((h, i) => (
          <p key={i}>
            {dotDateTime(h.changedAt)} · {h.changedBy}
            <br />
            <span style={{ textDecoration: 'line-through' }}>{money(h.oldPrice)}</span>　→　<b>{money(h.newPrice)}</b>
            {h.reason && (
              <>
                <br />
                사유: {h.reason}
              </>
            )}
          </p>
        ))}
      </div>
    </aside>
  )
}

function CorrectionReviewDialog({ correction, title, onClose, onDone }: { correction: CorrectionRequest | null; title: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const [reason, setReason] = useState('')
  const resolve = async (result: 'applied' | 'rejected') => {
    if (!correction) return
    if (!reason.trim()) return toast('처리 사유를 입력해 주세요.')
    await api.resolveCorrection(correction.id, result, reason.trim())
    toast(result === 'applied' ? '제보를 반영했어요. 메뉴 정보는 직접 수정해 주세요.' : '제보를 반려했어요.')
    setReason('')
    onDone()
  }
  return (
    <Dialog open={!!correction} onClose={onClose}>
      {correction && (
        <>
          <div className="eyebrow coral">정정 제보 검토</div>
          <h2 style={{ marginTop: 15 }}>제보를 확인해 주세요.</h2>
          <p>
            {title} · {correction.reporterNickname}
            <br />
            {correction.currentValue ? `기존 ${correction.currentValue} → ` : ''}제보 {correction.reportedValue}
            <br />
            {dotDateTime(correction.createdAt)}
          </p>
          <div className="notice">반영·반려 결과와 사유가 기록되고, 제보자가 결과를 확인합니다.</div>
          <div className="field">
            <label htmlFor="corr-reason">처리 사유</label>
            <textarea id="corr-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="예: 매장 현재 가격과 일치하여 반영합니다." />
          </div>
          <div className="dialog-actions">
            <button className="btn outline" onClick={() => resolve('rejected')}>
              반려
            </button>
            <button className="btn" onClick={() => resolve('applied')}>
              제보 반영
            </button>
          </div>
        </>
      )}
    </Dialog>
  )
}

const reportReasons = Object.entries(reportReasonLabel) as Array<[ReportReason, string]>

/** 우리 가게 리뷰 보기, 답글(O-05), 신고(O-04). 사장은 리뷰를 직접 숨기거나 지울 수 없다(R-12·R-18). */
function OwnerReviewsPanel({ restaurantId }: { restaurantId: Id }) {
  const toast = useToast()
  const list = useAsync(() => api.listOwnerReviews(restaurantId), [restaurantId])
  const [filter, setFilter] = useState<'all' | 'unreplied'>('unreplied')
  const [replyFor, setReplyFor] = useState<Review | null>(null)
  const [reportFor, setReportFor] = useState<Review | null>(null)
  const [body, setBody] = useState('')
  const [reason, setReason] = useState<ReportReason>('false_info')

  const items = list.data ?? []
  const unreplied = items.filter((i) => !i.review.reply)
  const shown = filter === 'all' ? items : unreplied

  const saveReply = async () => {
    if (!replyFor) return
    try {
      await api.saveReply(replyFor.id, body)
      toast('답글을 남겼어요.')
      setReplyFor(null)
      list.reload()
    } catch (e) {
      toast((e as Error).message)
    }
  }

  const sendReport = async () => {
    if (!reportFor) return
    try {
      await api.reportReview(reportFor.id, reason)
      toast('신고를 접수했어요. 운영팀이 삭제 기준에 맞는지 검토해요.')
      setReportFor(null)
    } catch (e) {
      toast((e as Error).message)
    }
  }

  return (
    <div className="panel" style={{ marginTop: 18, padding: 22 }}>
      <div className="mini-head">
        <h2>리뷰·답글</h2>
        <span className="tag yellow">답글 대기 {unreplied.length}</span>
      </div>
      <div className="tabbar">
        <button className={filter === 'unreplied' ? 'active' : ''} onClick={() => setFilter('unreplied')}>
          답글 대기 {unreplied.length}
        </button>
        <button className={filter === 'all' ? 'active' : ''} onClick={() => setFilter('all')}>
          전체 {items.length}
        </button>
      </div>
      {list.error && <div className="notice coral">{list.error.message}</div>}
      {shown.length === 0 && list.data && <p className="muted">해당하는 리뷰가 없어요.</p>}
      {shown.map(({ review: r, targetName }) => (
        <div className="report-item" key={r.id}>
          <span className="report-icon">★</span>
          <div style={{ flex: 1 }}>
            <b>
              {targetName} · {r.author.nickname} <span className="stars">{starString(r.overallScore)} {score1(r.overallScore)}</span>
            </b>
            <p>
              {r.comment ?? '(별점만 남긴 리뷰)'}
              <br />
              {dotDate(r.createdAt)}
              {r.status !== 'public' && ' · 검토 중'}
            </p>
            {r.reply && (
              <p>
                ↳ 내 답글: {r.reply.body}
              </p>
            )}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <button
              className="btn outline"
              onClick={() => {
                setBody(r.reply?.body ?? '')
                setReplyFor(r)
              }}
            >
              {r.reply ? '답글 수정' : '답글'}
            </button>
            <button className="text-btn" onClick={() => setReportFor(r)}>
              신고
            </button>
          </div>
        </div>
      ))}
      <p className="muted" style={{ fontSize: 11, marginTop: 12 }}>
        사장님은 리뷰를 직접 지울 수 없어요. 삭제 기준(욕설, 개인정보, 홍보, 명백한 허위)에 맞으면 신고해 주세요.
      </p>

      <Dialog open={!!replyFor} onClose={() => setReplyFor(null)}>
        <div className="eyebrow coral">사장님 답글</div>
        <h2 style={{ marginTop: 15 }}>손님에게 한마디</h2>
        <p>{replyFor?.comment ?? '별점만 남긴 리뷰예요.'}</p>
        <div className="action-list">
          {['찾아 주셔서 감사합니다!', '말씀 주신 부분 개선하겠습니다.', '다음에도 맛있게 준비할게요.'].map((t) => (
            <button key={t} type="button" onClick={() => setBody((b) => (b ? `${b} ${t}` : t))}>
              {t}
            </button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="reply-body">답글 내용</label>
          <textarea id="reply-body" value={body} onChange={(e) => setBody(e.target.value)} maxLength={500} />
        </div>
        <div className="dialog-actions">
          <button className="btn wide" onClick={saveReply} disabled={!body.trim()}>
            답글 남기기
          </button>
        </div>
      </Dialog>

      <Dialog open={!!reportFor} onClose={() => setReportFor(null)}>
        <div className="eyebrow coral">리뷰 신고</div>
        <h2 style={{ marginTop: 15 }}>어떤 문제가 있나요?</h2>
        <p>
          운영팀이 공개된 삭제 기준으로 검토해요.
          <br />
          개인 경험에 근거한 부정 평가는 신고돼도 유지돼요.
        </p>
        <div className="field">
          <label htmlFor="report-reason">신고 사유</label>
          <select id="report-reason" value={reason} onChange={(e) => setReason(e.target.value as ReportReason)}>
            {reportReasons.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div className="dialog-actions">
          <button className="btn wide" onClick={sendReport}>
            신고하기
          </button>
        </div>
      </Dialog>
    </div>
  )
}
