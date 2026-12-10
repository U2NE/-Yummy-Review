import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { api, type NewCorrection } from '../api'
import type { Id, ReviewPhoto } from '../types'
import { Dialog, useToast } from './feedback'
import { useAccount } from '../lib/account'
import { correctionsApi, menuCorrectionFields, restaurantCorrectionFields, type CorrectionField, type CorrectionValue } from '../api/corrections'
import { ReviewPhotoInput } from './ReviewPhotoInput'

const fields: Array<[NewCorrection['field'], string]> = [
  ['price', '가격이 달라요'],
  ['hours', '영업시간이 달라요'],
  ['menu_info', '메뉴 정보가 달라요'],
]

export function LiveCorrectionDialog({ open, onClose, target, values }: {
  open: boolean; onClose: () => void; target: { restaurantId?: Id; menuId?: Id };
  values: Partial<Record<CorrectionField, CorrectionValue>>
}) {
  const { member, signedIn } = useAccount()
  const location = useLocation()
  const choices = target.menuId ? menuCorrectionFields : restaurantCorrectionFields
  const [field, setField] = useState<CorrectionField>(choices[0][0])
  const [value, setValue] = useState('')
  const [photos, setPhotos] = useState<ReviewPhoto[]>([])
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useToast()
  const numeric = field === 'price_krw' || field === 'walk_minutes'
  const current = values[field]
  const canSubmit = member?.school_verified && member?.writing_enabled

  async function submit() {
    if (!canSubmit || uploading || busy || !value.trim() || !photos.length) return
    setBusy(true)
    setError('')
    try {
      await correctionsApi.submit(target, field, numeric ? Number(value) : value.trim(), photos.map(({ id }) => id))
      setValue('')
      setPhotos([])
      toast('정정 제보를 접수했어요. 내 제보에서 처리 결과를 확인할 수 있어요.')
      onClose()
    } catch (problem) {
      setError((problem as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return <Dialog open={open} onClose={onClose}>
    <h2>정보 정정 제보</h2>
    {!signedIn && <Link to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`}>로그인 후 제보하기 →</Link>}
    {signedIn && !canSubmit && <p>학교 이메일을 인증한 회원이 정정 제보를 보낼 수 있어요.</p>}
    {canSubmit && <form onSubmit={(event) => { event.preventDefault(); void submit() }}>
      <fieldset disabled={busy}>
        <div className="field"><label htmlFor="correction-field">정정할 항목</label>
          <select id="correction-field" value={field} disabled={uploading} onChange={(event) => {
            setField(event.target.value as CorrectionField); setValue(''); setError('')
          }}>
            {choices.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </div>
        <p>등록 내용 · {current == null ? '등록된 값 없음' : field === 'sale_status'
          ? current === 'on_sale' ? '판매 중' : '판매 종료' : current}</p>
        <div className="field"><label htmlFor="correction-proposal">제안 내용</label>
          {field === 'sale_status' ? <select id="correction-proposal" value={value} required onChange={(event) => setValue(event.target.value)}>
            <option value="">판매 상태 선택</option><option value="on_sale">판매 중</option><option value="discontinued">판매 종료</option>
          </select> : <input id="correction-proposal" type={numeric ? 'number' : 'text'} min={0} step={1}
            max={field === 'walk_minutes' ? 180 : 2147483647}
            maxLength={field === 'address' ? 300 : field === 'phone' ? 32 : field === 'portion' ? 80 : 160}
            value={value} required onChange={(event) => setValue(event.target.value)} />}
        </div>
        <p>가격표나 영수증처럼 변경을 확인할 수 있는 사진을 첨부해 주세요. 사진은 담당 관리자에게만 전달돼요.</p>
        <ReviewPhotoInput photos={photos} uploading={uploading} purpose="evidence" onChange={setPhotos} onUploading={setUploading} />
      </fieldset>
      {error && <p role="alert">{error}</p>}
      <button className="btn wide" disabled={busy || uploading || !value.trim() || !photos.length}>제보 보내기</button>
    </form>}
  </Dialog>
}

/** W-04 정정 제보. 대상은 가게 또는 메뉴 중 하나. */
export function CorrectionDialog({ open, onClose, target }: { open: boolean; onClose: () => void; target: { restaurantId?: Id; menuId?: Id } }) {
  const toast = useToast()
  const [field, setField] = useState<NewCorrection['field']>('price')
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async () => {
    if (!value.trim()) return toast('확인한 내용을 적어 주세요.')
    setBusy(true)
    try {
      await api.submitCorrection({ ...target, field, reportedValue: value.trim() })
      toast('제보를 접수했어요. 가게 관리자가 확인한 뒤 결과를 알려 드려요.')
      setValue('')
      onClose()
    } catch (e) {
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose}>
      <div className="eyebrow coral">정보 정정 제보</div>
      <h2 style={{ marginTop: 15 }}>어떤 정보가 달랐나요?</h2>
      <p>
        확인한 내용과 근거를 남겨주세요.
        <br />
        가게 관리자가 확인하고 처리 결과를 안내합니다.
      </p>
      <div className="field">
        <label htmlFor="corr-field">제보 종류</label>
        <select id="corr-field" value={field} onChange={(e) => setField(e.target.value as NewCorrection['field'])}>
          {fields.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="corr-value">확인한 내용</label>
        <textarea id="corr-value" value={value} onChange={(e) => setValue(e.target.value)} placeholder="확인한 가격이나 영업시간을 알려주세요." />
      </div>
      <div className="notice">3일 안에 가게 관리자가 답하지 않거나 정보가 충돌하면 관리자 검토로 넘어갑니다.</div>
      <div className="dialog-actions">
        <button className="btn wide" onClick={submit} disabled={busy}>
          제보 남기기
        </button>
      </div>
    </Dialog>
  )
}
