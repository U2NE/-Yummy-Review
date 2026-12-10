import { useId, useState } from 'react'
import { moderationApi, reportReasons, type Reason } from '../api/moderation'
import { Dialog, useToast } from './feedback'

export function ReportReview({ id, replyUpdatedAt, onReported }: { id: number; replyUpdatedAt?: string; onReported: () => void }) {
  const formId = useId()
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState<Reason>('abuse')
  const [detail, setDetail] = useState('')
  const [status, setStatus] = useState<'idle' | 'pending' | 'sent'>('idle')
  const [error, setError] = useState('')
  const toast = useToast()

  async function submit() {
    if (status !== 'idle') return
    setStatus('pending')
    setError('')
    try {
      await moderationApi.report(id, reason, detail.trim(), replyUpdatedAt)
      setStatus('sent')
      toast('신고를 접수했어요.')
      setOpen(false)
      onReported()
    } catch (error) {
      setStatus('idle')
      setError((error as Error).message)
    }
  }

  return (
    <>
      <button type="button" className="text-btn" disabled={status === 'sent'} onClick={() => setOpen(true)}>
        {status === 'sent' ? '신고 접수됨' : replyUpdatedAt ? '답글 신고' : '리뷰 신고'}
      </button>
      <Dialog open={open} onClose={() => { if (status !== 'pending') setOpen(false) }}>
        <h2>{replyUpdatedAt ? '답글 신고' : '리뷰 신고'}</h2>
        <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
          <div className="field"><label htmlFor={`reason-${formId}`}>신고 사유</label>
            <select id={`reason-${formId}`} value={reason} onChange={(event) => setReason(event.target.value as Reason)}>
              {reportReasons.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor={`detail-${formId}`}>상세 내용 (선택)</label>
            <textarea id={`detail-${formId}`} maxLength={500} value={detail} onChange={(event) => setDetail(event.target.value)} />
          </div>
          {error && <p role="alert">{error}</p>}
          <button className="btn wide" disabled={status !== 'idle'}>{status === 'pending' ? '접수 중…' : '신고 접수'}</button>
        </form>
      </Dialog>
    </>
  )
}
