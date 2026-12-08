import { useState } from 'react'
import { api } from '../api'
import { useAsync } from '../lib/useAsync'
import { RequireStaff } from '../components/RequireStaff'
import { dotDateTime } from '../lib/format'
import { actionLabel, reportReasonLabel, reviewStatusLabel } from '../lib/labels'
import { SideNav } from '../components/SideNav'
import { ErrorBox, Loading, useToast } from '../components/feedback'
import type { Id, ModerationActionCode, Report } from '../types'

const choices: ModerationActionCode[] = ['keep_public', 'hide']
const reasonTemplate: Record<string, string> = {
  keep_public: '경험에 근거한 내용으로 삭제 기준(R-16)에 해당하지 않아 공개를 유지합니다.',
  hide: '',
}
const targetLabel = (r: Report) => (r.target.kind === 'review' ? '리뷰' : r.target.kind === 'reply' ? '답글' : '회원')

/** 서비스 관리자: 신고 검토 (A-05, A-11). */
export default function Admin() {
  return <RequireStaff role="admin">{() => <AdminWorkspace />}</RequireStaff>
}

function AdminWorkspace() {
  const [tab, setTab] = useState<'all' | 'review' | 'reply'>('all')
  const [selectedId, setSelectedId] = useState<Id | null>(null)
  const reports = useAsync(() => api.listReports(), [])

  if (reports.error) return <ErrorBox error={reports.error} />
  if (!reports.data) return <Loading />

  const all = [...reports.data].sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const list = all.filter((r) => tab === 'all' || r.target.kind === tab)
  const selected = all.find((r) => r.id === selectedId) ?? all[0]
  const count = (k: 'review' | 'reply') => all.filter((r) => r.target.kind === k).length

  return (
    <div className="wrap page">
      <div className="sidebar-layout">
        <SideNav role="admin" counts={{ '신고 검토': all.length }} />
        <section>
          <div className="management-head">
            <div>
              <div className="eyebrow coral">Hanip operations</div>
              <h1>신고와 처리 내역</h1>
              <p>근거를 확인하고, 처리 이유를 분명하게 남겨 주세요.</p>
            </div>
            <span className="tag mint">관리자 권한 확인</span>
          </div>
          <div className="summary-grid">
            <div className="summary highlight">
              <small>미처리 신고</small>
              <strong>{all.length}</strong>
            </div>
            <div className="summary">
              <small>리뷰 신고</small>
              <strong>{count('review')}</strong>
            </div>
            <div className="summary">
              <small>답글 신고</small>
              <strong>{count('reply')}</strong>
            </div>
          </div>
          <div className="admin-layout">
            <section className="panel table-panel">
              <div className="mini-head">
                <h2>검토 대기 목록</h2>
                <small>최신 접수순</small>
              </div>
              <div className="tabbar">
                <button className={tab === 'all' ? 'active' : ''} onClick={() => setTab('all')}>
                  전체 {all.length}
                </button>
                <button className={tab === 'review' ? 'active' : ''} onClick={() => setTab('review')}>
                  리뷰 {count('review')}
                </button>
                <button className={tab === 'reply' ? 'active' : ''} onClick={() => setTab('reply')}>
                  답글 {count('reply')}
                </button>
              </div>
              {list.length === 0 && <p className="muted">검토할 신고가 없어요.</p>}
              {list.map((r) =>
                r.id === selected?.id ? (
                  <div className="report-select" key={r.id}>
                    <div className="mini-head" style={{ marginBottom: 12 }}>
                      <span className="tag yellow">검토 중</span>
                      <small>{r.code}</small>
                    </div>
                    <h3>
                      {targetLabel(r)} · {reportReasonLabel[r.reason]}
                    </h3>
                    <p>
                      신고: {r.reporterName}
                      <br />
                      {dotDateTime(r.createdAt)} 접수
                    </p>
                  </div>
                ) : (
                  <div className="report-item" key={r.id}>
                    <span className="report-icon">!</span>
                    <div>
                      <b>
                        {targetLabel(r)} · {reportReasonLabel[r.reason]}
                      </b>
                      <p>
                        신고: {r.reporterName}
                        <br />
                        {r.code} · 접수 대기
                      </p>
                    </div>
                    <button className="text-btn" onClick={() => setSelectedId(r.id)}>
                      보기
                    </button>
                  </div>
                ),
              )}
              <div className="notice coral">신고는 사장님만 할 수 있고, 신고만으로는 리뷰가 숨겨지지 않아요. 숨김은 여기서 검토한 뒤에만 됩니다.</div>
            </section>
            {selected ? (
              <ReportDetailPanel
                key={selected.id}
                reportId={selected.id}
                onDone={() => {
                  setSelectedId(null)
                  reports.reload()
                }}
              />
            ) : (
              <section className="panel admin-detail">
                <p className="muted">선택된 신고가 없어요.</p>
              </section>
            )}
          </div>
        </section>
      </div>
    </div>
  )
}

function ReportDetailPanel({ reportId, onDone }: { reportId: Id; onDone: () => void }) {
  const toast = useToast()
  const detail = useAsync(() => api.getReportDetail(reportId), [reportId])
  const [action, setAction] = useState<ModerationActionCode>('keep_public')
  const [reason, setReason] = useState(reasonTemplate.keep_public)

  if (detail.error) return <ErrorBox error={detail.error} />
  if (!detail.data) return <section className="panel admin-detail muted">불러오는 중…</section>
  const { report, review, menuName, restaurantName, actions } = detail.data
  const last = actions.at(-1)

  const submit = async () => {
    try {
      await api.recordModeration(report.id, action, reason)
      toast(`${report.code}: ${actionLabel[action]}(으)로 기록했어요.`)
      onDone()
    } catch (e) {
      toast((e as Error).message)
    }
  }

  return (
    <section className="panel admin-detail">
      <div className="mini-head">
        <h2>신고 상세 검토</h2>
        <span className="tag yellow">검토 중</span>
      </div>
      <h3>
        {menuName ?? ''} {targetLabel(report)}
      </h3>
      <dl>
        <dt>대상</dt>
        <dd>
          {review ? `${review.reviewType === 'menu' ? '메뉴' : '가게'} 리뷰 RV-${String(review.id).padStart(4, '0')} · ${review.author.nickname}` : '–'}
          {restaurantName && ` · ${restaurantName}`}
        </dd>
        <dt>신고 사유</dt>
        <dd>
          {reportReasonLabel[report.reason]} · 신고: {report.reporterName}
        </dd>
        <dt>현재 상태</dt>
        <dd>
          {review ? reviewStatusLabel[review.status] : '–'}
          {last && ` · ${last.actorName ?? '시스템'}`}
        </dd>
        {last && (
          <>
            <dt>조치 시각</dt>
            <dd>{dotDateTime(last.createdAt)}</dd>
          </>
        )}
      </dl>
      {review?.comment && <div className="quote">“{review.comment}”</div>}
      <div className="line" />
      <h3 style={{ marginTop: 0 }}>검토 결과 선택</h3>
      <div className="action-list">
        {choices.map((c) => (
          <button
            key={c}
            className={action === c ? 'active' : ''}
            onClick={() => {
              setAction(c)
              setReason(reasonTemplate[c])
            }}
          >
            {actionLabel[c]}
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <div className="field">
          <label htmlFor="admin-reason">
            처리 사유 <span className="required">필수</span>
          </label>
          <textarea id="admin-reason" style={{ height: 93 }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="검토한 근거와 처리 사유를 입력해 주세요." />
        </div>
        <div className="notice">
          담당자·처리 사유·시각이 조치 이력에 남습니다.
          <br />
          작성자 계정이 없으므로 결과는 리뷰 공개 상태로만 반영돼요.
        </div>
        <button className="btn wide" style={{ marginTop: 18 }}>
          검토 결과 기록
        </button>
      </form>
      <p className="muted" style={{ fontSize: 11, marginTop: 15 }}>
        계정 정지는 서로 다른 관리자 2명의 승인이 필요합니다.
      </p>
    </section>
  )
}
