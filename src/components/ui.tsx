import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Check, XCircle, AlertTriangle, Info, X, Loader2, Inbox, RefreshCw } from 'lucide-react'
import { cn } from '../lib/utils'
import type { SendStatus } from '../lib/types'

/* ------------------------------------------------------------------ Modal dasar (dipakai form/CRUD dan konfirmasi; tanpa alert/confirm/prompt browser) */
let lockCount = 0
const stack: symbol[] = []
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

export function Modal({ title, onClose, children, footer, size = 'md', persistent = false, z = 50 }:
  { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' | 'xl'; persistent?: boolean; z?: number }) {
  const ref = useRef<HTMLDivElement>(null), closeRef = useRef(onClose); closeRef.current = onClose
  useEffect(() => {
    const el = ref.current, me = Symbol('modal'), prev = document.activeElement as HTMLElement | null
    stack.push(me)
    // Fokus ke kolom pertama (kecuali sudah ada elemen autoFocus di dalam), dan dikembalikan saat ditutup.
    if (el && !el.contains(document.activeElement)) (el.querySelector<HTMLElement>('input:not([disabled]):not([type=hidden]),textarea:not([disabled]),select:not([disabled])') || el).focus({ preventScroll: true })
    if (lockCount++ === 0) document.body.style.overflow = 'hidden'
    const k = (e: KeyboardEvent) => {
      if (stack[stack.length - 1] !== me) return   // hanya modal paling atas yang menanggapi keyboard
      if (e.key === 'Escape' && !persistent) { e.stopPropagation(); closeRef.current(); return }
      if (e.key === 'Tab' && el) {
        const f = [...el.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(x => x.offsetParent !== null); if (!f.length) return
        const first = f[0], last = f[f.length - 1]
        if (e.shiftKey && (document.activeElement === first || document.activeElement === el)) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
      }
    }
    window.addEventListener('keydown', k)
    return () => {
      window.removeEventListener('keydown', k); const i = stack.indexOf(me); if (i >= 0) stack.splice(i, 1)
      if (--lockCount <= 0) { lockCount = 0; document.body.style.overflow = '' }
      if (prev && prev.isConnected) prev.focus({ preventScroll: true })
    }
  }, [persistent])
  const w = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl' }[size]
  return (
    <div className="fade-in fixed inset-0 flex items-end justify-center bg-slate-900/40 p-2 sm:items-center sm:p-4" style={{ zIndex: z, paddingBottom: 'calc(var(--badge-h) + env(safe-area-inset-bottom, 0px) + 0.5rem)' }}   /* sisakan ruang di bawah agar tidak tertutup badge \"Powered by Netlify\" */
      onMouseDown={e => { if (e.target === e.currentTarget && !persistent) closeRef.current() }}>
      <div ref={ref} tabIndex={-1} role="dialog" aria-modal="true" style={{ maxHeight: 'calc(100dvh - var(--badge-h) - env(safe-area-inset-bottom, 0px) - 1.5rem)' }} className={cn('pop flex w-full flex-col rounded-2xl bg-white shadow-xl outline-none', w)}>
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-base font-semibold text-slate-900">{title}</h2>
          <button className="btn btn-ghost -mr-2 -mt-1 !p-1.5" aria-label="Tutup" onClick={() => closeRef.current()}><X size={18} /></button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3 rounded-b-2xl">{footer}</div>}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ UI provider
   - Konfirmasi: modal (butuh keputusan).
   - Berhasil / gagal / peringatan / info: TOAST tidak memblokir layar, hilang sendiri (kecuali `sticky`, mis. password sementara -> modal).
   - Loading: tidak ada layar gelap. Pil kecil muncul hanya bila proses > 0,35 detik; klik tetap ditahan agar tidak terkirim dua kali. */
type NotifyType = 'success' | 'error' | 'warning' | 'info'
interface ConfirmOpts { title: string; text?: ReactNode; okLabel?: string; cancelLabel?: string; danger?: boolean }
interface NotifyOpts { type: NotifyType; title: string; text?: ReactNode; /** true = modal yang harus ditutup manual (untuk informasi penting seperti password sementara). */ sticky?: boolean }
interface UI {
  confirm(o: ConfirmOpts): Promise<boolean>
  notify(o: NotifyOpts): Promise<void>
  success(title: string, text?: ReactNode): Promise<void>
  error(text: ReactNode, title?: string): Promise<void>
  /** Menjalankan fn dengan indikator loading yang halus; kesalahan otomatis tampil sebagai toast. Mengembalikan undefined bila gagal. */
  run<T>(fn: () => Promise<T>, o?: { loading?: string; success?: string; successText?: ReactNode; silent?: boolean }): Promise<T | undefined>
}
const Ctx = createContext<UI>(null as unknown as UI)
export const useUI = () => useContext(Ctx)

const ICON: Record<NotifyType, { i: ReactNode; c: string }> = {
  success: { i: <Check size={28} strokeWidth={2.5} />, c: 'bg-brand-100 text-brand-700' },
  error: { i: <XCircle size={30} />, c: 'bg-rose-100 text-rose-600' },
  warning: { i: <AlertTriangle size={30} />, c: 'bg-amber-100 text-amber-600' },
  info: { i: <Info size={30} />, c: 'bg-sky-100 text-sky-600' },
}
const TOAST_ICON: Record<NotifyType, { i: ReactNode; c: string }> = {
  success: { i: <Check size={15} strokeWidth={3} />, c: 'bg-brand-100 text-brand-700' },
  error: { i: <XCircle size={16} />, c: 'bg-rose-100 text-rose-600' },
  warning: { i: <AlertTriangle size={16} />, c: 'bg-amber-100 text-amber-600' },
  info: { i: <Info size={16} />, c: 'bg-sky-100 text-sky-600' },
}
const TOAST_MS: Record<NotifyType, number> = { success: 2800, info: 4500, warning: 8000, error: 9000 }
interface ToastItem { id: number; type: NotifyType; title: string; text?: ReactNode }
let toastSeq = 0

function Toast({ t, onClose }: { t: ToastItem; onClose: () => void }) {
  const [hover, setHover] = useState(false), cb = useRef(onClose); cb.current = onClose
  useEffect(() => { if (hover) return; const id = setTimeout(() => cb.current(), TOAST_MS[t.type] + (t.text ? 1500 : 0)); return () => clearTimeout(id) }, [hover, t.id, t.type, t.text])
  const ic = TOAST_ICON[t.type]
  return (
    <div role={t.type === 'error' ? 'alert' : 'status'} className="toast-in pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border border-slate-200 bg-white p-3 shadow-lg"
      onMouseEnter={() => setHover(true)} onMouseLeave={() => setHover(false)}>
      <div className={cn('mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full', ic.c)}>{ic.i}</div>
      <div className="min-w-0 flex-1"><div className="text-sm font-semibold text-slate-900">{t.title}</div>{t.text && <div className="mt-0.5 break-words text-sm text-slate-600">{t.text}</div>}</div>
      <button className="-mr-1 -mt-1 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600" aria-label="Tutup" onClick={onClose}><X size={15} /></button>
    </div>
  )
}

export function UIProvider({ children }: { children: ReactNode }) {
  const [cf, setCf] = useState<(ConfirmOpts & { res: (v: boolean) => void }) | null>(null)
  const [nt, setNt] = useState<(NotifyOpts & { res: () => void }) | null>(null)
  const [toasts, setToasts] = useState<ToastItem[]>([])
  const [ld, setLd] = useState<{ n: number; text: string }>({ n: 0, text: '' }), [slow, setSlow] = useState(false)
  const busy = ld.n > 0
  useEffect(() => { if (!busy) { setSlow(false); return } const id = setTimeout(() => setSlow(true), 350); return () => clearTimeout(id) }, [busy])

  const confirm = useCallback((o: ConfirmOpts) => new Promise<boolean>(res => setCf({ ...o, res })), [])
  const notify = useCallback((o: NotifyOpts) => {
    if (o.sticky) return new Promise<void>(res => setNt({ ...o, res }))
    setToasts(l => [...l.filter(x => !(x.type === o.type && x.title === o.title)).slice(-3), { id: ++toastSeq, type: o.type, title: o.title, text: o.text }])
    return Promise.resolve()
  }, [])
  const dismiss = useCallback((id: number) => setToasts(l => l.filter(x => x.id !== id)), [])
  const ui = useMemo<UI>(() => ({
    confirm, notify,
    success: (title, text) => notify({ type: 'success', title, text }),
    error: (text, title = 'Terjadi kesalahan') => notify({ type: 'error', title, text }),
    async run(fn, o = {}) {
      setLd(s => ({ n: s.n + 1, text: o.loading || 'Memproses…' }))
      try {
        const r = await fn()
        setLd(s => ({ ...s, n: s.n - 1 }))
        if (o.success) void notify({ type: 'success', title: o.success, text: o.successText })
        return r
      } catch (e) {
        setLd(s => ({ ...s, n: s.n - 1 }))
        if (!o.silent) void notify({ type: 'error', title: 'Gagal', text: (e as Error).message || 'Terjadi kesalahan.' })
        return undefined
      }
    },
  }), [confirm, notify])

  const closeNt = () => { nt?.res(); setNt(null) }

  return (
    <Ctx.Provider value={ui}>
      {children}
      {cf && (
        <Modal size="sm" z={70} persistent title={cf.title} onClose={() => { cf.res(false); setCf(null) }}
          footer={<>
            <button className="btn btn-secondary" onClick={() => { cf.res(false); setCf(null) }}>{cf.cancelLabel || 'Batal'}</button>
            <button autoFocus className={cn('btn', cf.danger ? 'btn-danger' : 'btn-primary')} onClick={() => { cf.res(true); setCf(null) }}>{cf.okLabel || 'Ya, lanjutkan'}</button>
          </>}>
          <div className="flex gap-3"><div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-full', cf.danger ? ICON.error.c : ICON.warning.c)}>{cf.danger ? <XCircle size={22} /> : <AlertTriangle size={22} />}</div>
            <div className="text-sm text-slate-600">{cf.text}</div></div>
        </Modal>
      )}
      {nt && (
        <Modal size="sm" z={80} persistent title={nt.title} onClose={closeNt} footer={<button autoFocus className="btn btn-primary" onClick={closeNt}>OK</button>}>
          <div className="flex flex-col items-center gap-3 py-2 text-center">
            <div className={cn('flex h-14 w-14 items-center justify-center rounded-full', ICON[nt.type].c)}>{ICON[nt.type].i}</div>
            {nt.text && <div className="w-full text-sm text-slate-600">{nt.text}</div>}
          </div>
        </Modal>
      )}
      {toasts.length > 0 && (
        <div className="pointer-events-none fixed inset-x-0 bottom-[calc(var(--badge-h)+env(safe-area-inset-bottom,0px))] z-[95] flex flex-col items-center gap-2 p-3 sm:inset-x-auto sm:right-0 sm:items-end sm:p-4" aria-live="polite">
          {toasts.map(t => <Toast key={t.id} t={t} onClose={() => dismiss(t.id)} />)}
        </div>
      )}
      {busy && (
        <div className="fixed inset-0 z-[90] cursor-progress" role="alertdialog" aria-busy="true" aria-label="Memproses">
          {slow && <div className="fade-in absolute left-1/2 top-4 flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-slate-200 bg-white px-4 py-2 shadow-lg"><Loader2 size={16} className="animate-spin text-brand-600" /><span className="text-sm font-medium text-slate-700">{ld.text}</span></div>}
        </div>
      )}
    </Ctx.Provider>
  )
}

/* ------------------------------------------------------------------ Elemen kecil */
const TONES = {
  gray: 'bg-slate-100 text-slate-700', green: 'bg-emerald-100 text-emerald-700', red: 'bg-rose-100 text-rose-700',
  amber: 'bg-amber-100 text-amber-800', blue: 'bg-sky-100 text-sky-700', indigo: 'bg-brand-100 text-brand-700',
}
export type Tone = keyof typeof TONES
export const Badge = ({ tone = 'gray', children }: { tone?: Tone; children: ReactNode }) =>
  <span className={cn('inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium', TONES[tone])}>{children}</span>

/** Status pengiriman. "Diterima" hanya berarti diterima penyedia/API, BUKAN bukti sudah dibaca. */
export function SendBadge({ status, channel }: { status: SendStatus; channel: 'email' | 'whatsapp' }) {
  const m: Record<SendStatus, [Tone, string]> = {
    belum: ['gray', 'Belum dikirim'], diproses: ['blue', 'Sedang diproses'], gagal: ['red', 'Gagal'],
    diterima: ['green', channel === 'email' ? 'Diterima penyedia' : 'Permintaan diterima API'],
  }
  return <Badge tone={m[status][0]}>{m[status][1]}</Badge>
}

export const Skeleton = ({ className = '' }: { className?: string }) => <span className={cn('skel block h-4', className)} aria-hidden="true" />
export const Spinner = ({ className = '' }: { className?: string }) => <Loader2 className={cn('animate-spin', className)} />

export const EmptyState = ({ text = 'Belum ada data.', icon }: { text?: string; icon?: ReactNode }) =>
  <div className="flex flex-col items-center gap-2 py-10 text-slate-500">{icon || <Inbox size={34} className="text-slate-300" />}<p className="text-sm">{text}</p></div>

export const ErrorState = ({ text, onRetry }: { text: string; onRetry?: () => void }) =>
  <div className="flex flex-col items-center gap-3 py-10 text-center"><XCircle size={34} className="text-rose-400" /><p className="max-w-md text-sm text-slate-600">{text}</p>
    {onRetry && <button className="btn btn-secondary btn-sm" onClick={onRetry}><RefreshCw size={14} /> Coba lagi</button>}</div>

export const PageHeader = ({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) =>
  <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
    <div><h1 className="text-xl font-semibold text-slate-900 sm:text-2xl">{title}</h1>{subtitle && <p className="mt-0.5 text-sm text-slate-500">{subtitle}</p>}</div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>

export const StatCard = ({ label, value, icon, tone = 'indigo', hint }: { label: string; value: ReactNode; icon?: ReactNode; tone?: Tone; hint?: ReactNode }) =>
  <div className="card flex items-start gap-3 p-4">
    {icon && <div className={cn('flex h-10 w-10 shrink-0 items-center justify-center rounded-lg', TONES[tone])}>{icon}</div>}
    <div className="min-w-0"><div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-0.5 text-2xl font-semibold text-slate-900">{value}</div>{hint && <div className="mt-0.5 text-xs text-slate-500">{hint}</div>}</div>
  </div>

export const Field = ({ label, htmlFor, hint, error, children, required }: { label: string; htmlFor?: string; hint?: ReactNode; error?: string | null; children: ReactNode; required?: boolean }) =>
  <div><label className="label" htmlFor={htmlFor}>{label}{required && <span className="text-rose-500"> *</span>}</label>{children}
    {hint && !error && <p className="mt-1 text-xs text-slate-500">{hint}</p>}{error && <p className="mt-1 text-xs text-rose-600">{error}</p>}</div>

export const Alert = ({ tone = 'info', children }: { tone?: 'info' | 'warning' | 'error' | 'success'; children: ReactNode }) => {
  const c = { info: 'border-sky-200 bg-sky-50 text-sky-800', warning: 'border-amber-200 bg-amber-50 text-amber-900', error: 'border-rose-200 bg-rose-50 text-rose-800', success: 'border-emerald-200 bg-emerald-50 text-emerald-800' }[tone]
  return <div className={cn('rounded-lg border px-3.5 py-2.5 text-sm', c)} role={tone === 'error' ? 'alert' : 'status'}>{children}</div>
}

export const Section = ({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) =>
  <section className="card"><div className="flex items-center justify-between gap-2 border-b border-slate-200 px-4 py-3"><h2 className="text-sm font-semibold text-slate-900">{title}</h2>{actions}</div><div className="p-4">{children}</div></section>
