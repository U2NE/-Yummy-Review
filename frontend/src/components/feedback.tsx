import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'

// ── Toast ───────────────────────────────────────────────
const ToastContext = createContext<(msg: string) => void>(() => {})
export const useToast = () => useContext(ToastContext)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState('')
  const [show, setShow] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  const toast = useCallback((m: string) => {
    setMsg(m)
    setShow(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setShow(false), 3300)
  }, [])
  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className={`toast ${show ? 'show' : ''}`} role="status">
        {msg}
      </div>
    </ToastContext.Provider>
  )
}

// ── Dialog (목업의 <dialog> 스타일 그대로) ───────────────
export function Dialog({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (open && !d.open) d.showModal()
    if (!open && d.open) d.close()
  }, [open])
  return (
    <dialog ref={ref} onClose={onClose}>
      <button className="dialog-close" aria-label="닫기" onClick={onClose}>
        ×
      </button>
      {open && children}
    </dialog>
  )
}

// ── 로딩/에러 ───────────────────────────────────────────
export function Loading() {
  return <div className="wrap page muted">불러오는 중…</div>
}

export function ErrorBox({ error }: { error: Error }) {
  return (
    <div className="wrap page">
      <div className="notice coral">{error.message}</div>
    </div>
  )
}
