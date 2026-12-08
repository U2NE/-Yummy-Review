import { useState } from 'react'
import { api, type NewCorrection } from '../api'
import type { Id } from '../types'
import { Dialog, useToast } from './feedback'

const fields: Array<[NewCorrection['field'], string]> = [
  ['price', '가격이 달라요'],
  ['hours', '영업시간이 달라요'],
  ['menu_info', '메뉴 정보가 달라요'],
]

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
