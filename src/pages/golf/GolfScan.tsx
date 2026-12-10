import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, Keyboard, ScanLine, Usb } from 'lucide-react'
import jsQR from 'jsqr'
import { callFn } from '../../lib/api'
import { cn, fmtTime } from '../../lib/utils'
import { useKeepAwake } from '../../lib/hooks'
import { Alert, PageHeader, Section, useUI } from '../../components/ui'

type Mode = 'camera' | 'usb'
interface Res { id: string; name: string; company: string; position: string; jersey?: string; rsvp: string | null; already: string | null; already_by: string | null }
interface Hist { t: number; tone: 'success' | 'warning' | 'error'; text: string }

/** Scan QR khusus Golf: hasil langsung tercatat di riwayat Golf (bukan di check-in tenant). */
export default function GolfScan() {
  const ui = useUI()
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem('golfScanMode') as Mode) || 'camera')
  const [code, setCode] = useState(''), [last, setLast] = useState<{ tone: Hist['tone']; res?: Res; text: string } | null>(null), [hist, setHist] = useState<Hist[]>([]), [camErr, setCamErr] = useState(''), [on, setOn] = useState(false)
  const video = useRef<HTMLVideoElement>(null), usb = useRef<HTMLInputElement>(null), busy = useRef(false), seen = useRef({ raw: '', at: 0 })
  useKeepAwake(on)
  const pick = (m: Mode) => { setMode(m); localStorage.setItem('golfScanMode', m) }

  const checkin = useCallback(async (raw: string, via: 'kamera' | 'usb' | 'manual') => {
    if (busy.current) return
    busy.current = true
    try {
      const r = await callFn<Res>('golf', { action: 'checkin', id: raw, via })
      const text = r.already ? `${r.name} SUDAH check-in (${fmtTime(r.already)}${r.already_by ? `, oleh ${r.already_by}` : ''})` : `${r.name} berhasil check-in`
      const tone = r.already ? 'warning' as const : 'success' as const
      setLast({ tone, res: r, text }); setHist(h => [{ t: Date.now(), tone, text }, ...h].slice(0, 10))
      void ui.notify({ type: r.already ? 'warning' : 'success', title: r.already ? 'Sudah check-in' : 'Check-in berhasil', text: <>{r.name}{r.company ? <><br />{r.company}</> : null}{r.jersey ? <><br />Jersey {r.jersey}</> : null}</> })
    } catch (e) {
      const text = (e as Error).message; setLast({ tone: 'error', text }); setHist(h => [{ t: Date.now(), tone: 'error' as const, text }, ...h].slice(0, 10))
      void ui.error(text, 'Scan gagal')
    }
    setTimeout(() => { busy.current = false; usb.current?.focus() }, 1800)
  }, [ui])

  useEffect(() => {
    if (mode !== 'camera') { setOn(false); return }
    let stream: MediaStream | undefined, timer = 0, off = false
    const cv = document.createElement('canvas'); setCamErr('')
    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        const v = video.current
        if (off || !v) { stream.getTracks().forEach(t => t.stop()); return }
        v.srcObject = stream; await v.play(); setOn(true)
        timer = window.setInterval(() => {
          if (!v.videoWidth || busy.current) return
          cv.width = v.videoWidth; cv.height = v.videoHeight
          const x = cv.getContext('2d', { willReadFrequently: true })!; x.drawImage(v, 0, 0)
          const hit = jsQR(x.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height)
          if (!hit?.data) return
          const now = Date.now()
          if (hit.data === seen.current.raw && now - seen.current.at < 5000) { seen.current.at = now; return }
          seen.current = { raw: hit.data, at: now }; void checkin(hit.data, 'kamera')
        }, 250)
      } catch (e) { setCamErr((e as Error).name === 'NotAllowedError' ? 'Izin kamera ditolak. Izinkan kamera di pengaturan browser, atau pakai Scanner USB / input manual.' : 'Kamera tidak dapat dibuka. Pakai Scanner USB / input manual.') }
    })()
    return () => { off = true; setOn(false); clearInterval(timer); stream?.getTracks().forEach(t => t.stop()) }
  }, [mode, checkin])
  useEffect(() => { if (mode === 'usb') usb.current?.focus() }, [mode])

  const submit = () => { if (code.trim()) { void checkin(code, mode === 'usb' ? 'usb' : 'manual'); setCode('') } }
  return <>
    <PageHeader title="Scan QR Golf" subtitle="Check-in tamu Golf Networking. Setiap scan tercatat di Riwayat Check-in Golf." />
    <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
      <div className="space-y-3">
        <div className="card flex gap-1 p-1.5">{([['camera', 'Kamera', Camera], ['usb', 'Scanner USB / manual', Usb]] as const).map(([m, label, Icon]) =>
          <button key={m} className={cn('btn flex-1', mode === m ? 'btn-primary' : 'btn-ghost')} onClick={() => pick(m)}><Icon size={16} /> {label}</button>)}</div>
        {mode === 'camera' ? <div className="card overflow-hidden">
          <div className="relative aspect-[4/3] bg-slate-900"><video ref={video} muted playsInline className="h-full w-full object-cover" />
            {!on && !camErr && <div className="absolute inset-0 flex items-center justify-center text-sm text-white/70">Membuka kamera…</div>}
            {camErr && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm text-white"><CameraOff size={32} />{camErr}</div>}
            {on && <div className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-gold-300/80" />}</div>
          <p className="border-t border-slate-200 p-3 text-xs text-slate-500">Arahkan kamera ke QR pada undangan tamu. Tamu berikutnya terbaca otomatis.</p></div>
        : <div className="card space-y-2 p-4"><label className="label" htmlFor="gscan"><Keyboard size={14} className="mr-1 inline" />Kursor di sini, lalu scan (atau ketik/tempel tautan lalu Enter)</label>
          <input id="gscan" ref={usb} autoFocus className="input" placeholder="Menunggu scan…" value={code} onChange={e => setCode(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') submit() }} />
          <button className="btn btn-secondary btn-sm" disabled={!code.trim()} onClick={submit}><ScanLine size={14} /> Proses</button></div>}
      </div>
      <div className="space-y-3">
        {last ? <Alert tone={last.tone === 'success' ? 'success' : last.tone === 'warning' ? 'warning' : 'error'}>
          <div className="text-base font-semibold">{last.res ? last.res.name : 'Scan gagal'}</div>
          {last.res && <div className="text-xs">{[last.res.position, last.res.company].filter(Boolean).join(' · ') || '—'}</div>}
          {last.res && <div className="mt-1 text-sm font-semibold">Jersey: {last.res.jersey || <span className="font-normal">belum diisi</span>}</div>}
          <div className="mt-1">{last.text}</div></Alert> : <Alert tone="info">Belum ada scan. Hasil terakhir tampil di sini.</Alert>}
        <Section title="Scan terakhir">{!hist.length ? <p className="text-sm text-slate-500">Belum ada.</p> : <ul className="divide-y divide-slate-100 text-sm">{hist.map(h =>
          <li key={h.t} className="flex items-start justify-between gap-2 py-1.5"><span className={h.tone === 'success' ? 'text-emerald-700' : h.tone === 'warning' ? 'text-amber-700' : 'text-rose-700'}>{h.text}</span><span className="shrink-0 text-xs text-slate-400">{fmtTime(new Date(h.t).toISOString())}</span></li>)}</ul>}</Section>
      </div>
    </div>
  </>
}
