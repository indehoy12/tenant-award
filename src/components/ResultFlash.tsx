import { useEffect, type ReactNode } from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'

export interface Flash { id: number; ok: boolean; title: string; text?: ReactNode }

/** Notifikasi besar di tengah layar: centang hijau (berhasil) / silang merah (gagal, validasi). Hilang sendiri; ketuk kartu untuk menutup lebih cepat.
 *  Bagian luar kartu tidak menghalangi sentuhan. Tanpa suara (suara hanya di halaman Scan, lewat lib/sound). */
export function ResultFlash({ flash, onDone }: { flash: Flash | null; onDone: () => void }) {
  useEffect(() => {
    if (!flash) return
    const extra = typeof flash.text === 'string' ? Math.min(3500, flash.text.length * 25) : 0
    const t = window.setTimeout(onDone, (flash.ok ? 2000 : 3200) + extra)
    return () => window.clearTimeout(t)
  }, [flash, onDone])
  if (!flash) return null
  return (
    <div className="pointer-events-none fixed inset-0 z-[96] flex items-center justify-center p-6" role={flash.ok ? 'status' : 'alert'} aria-live="assertive">
      <div key={flash.id} onClick={onDone} className={`pop pointer-events-auto flex w-full max-w-xs cursor-pointer flex-col items-center gap-2 rounded-3xl border-4 bg-white px-6 py-7 text-center shadow-2xl ${flash.ok ? 'border-emerald-500' : 'border-rose-500'}`}>
        {flash.ok ? <CheckCircle2 className="h-24 w-24 text-emerald-500" strokeWidth={2} /> : <XCircle className="h-24 w-24 text-rose-500" strokeWidth={2} />}
        <div className={`text-xl font-bold ${flash.ok ? 'text-emerald-700' : 'text-rose-700'}`}>{flash.title}</div>
        {flash.text && <div className="max-h-40 w-full overflow-y-auto break-words text-sm text-slate-600">{flash.text}</div>}
      </div>
    </div>
  )
}
