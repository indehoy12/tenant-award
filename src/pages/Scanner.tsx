import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, Keyboard, RefreshCw, ScanLine, Search, Usb } from 'lucide-react'
import { callFn } from '../lib/api'
import { useOverview, useSettings } from '../lib/data'
import { useKeepAwake, useKeepWarm } from '../lib/hooks'
import { loadTenant, matchScan } from '../lib/scan'
import { cn, fmtDateTime, fmtTime, wait } from '../lib/utils'
import { parseScanInput } from '../../shared/codes'
import type { LookupResult } from '../lib/types'
import { playBeep, playError, playSuccess } from '../lib/sound'
import { ResultFlash, type Flash } from '../components/ResultFlash'
import { CheckinDialog, lookupTenant, type SavePayload } from '../components/CheckinDialog'
import { Alert, Badge, PageHeader, Section, Spinner } from '../components/ui'

type Mode = 'camera' | 'usb'
interface Msg { tone: 'error' | 'warning' | 'success' | 'info'; text: string }
interface Hist { t: number; text: string; tone: Msg['tone'] }
/** Penyimpanan check-in yang berjalan di latar belakang: petugas bisa langsung scan tenant berikutnya. */
interface Job { id: number; tenantId: string; name: string; payload: SavePayload; wasNew: boolean; state: 'saving' | 'fail'; err?: string }

export default function Scanner() {
  const st = useSettings()
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem('scanMode') as Mode) || 'camera')
  const [msg, setMsg] = useState<Msg | null>(null), [busy, setBusy] = useState(false), [dlg, setDlg] = useState<LookupResult | null>(null), [hist, setHist] = useState<Hist[]>([])
  useKeepWarm('checkin')
  const list = useOverview(), ovRef = useRef(list.data); ovRef.current = list.data   // data tenant realtime: dipakai mencocokkan QR langsung di browser
  const locked = useRef(false), last = useRef({ v: '', t: 0 })
  const [jobs, setJobs] = useState<Job[]>([]), jobSeq = useRef(0), saving = useRef(new Map<string, string>())
  useKeepAwake(jobs.length > 0)   // ada data yang belum selesai disimpan: tahan layar dan minta konfirmasi bila tab ditutup
  const [flash, setFlash] = useState<Flash | null>(null), flashSeq = useRef(0)
  const showFlash = (ok: boolean, title: string, text?: string) => setFlash({ id: ++flashSeq.current, ok, title, text })
  /** Pesan + suara: error/peringatan = nada gagal (error juga tampil silang merah), info = bip singkat, success = ditangani pemanggil (centang hijau + nada berhasil). */
  const note = (tone: Msg['tone'], text: string, title?: string) => {
    setMsg({ tone, text }); setHist(h => [{ t: Date.now(), text, tone }, ...h].slice(0, 8))
    if (tone === 'error') { playError(); showFlash(false, title || 'Gagal', text.length > 90 ? undefined : text) }
    else if (tone === 'warning') playError()
    else if (tone === 'info') playBeep()
  }

  /** Titik masuk tunggal untuk semua sumber (kamera, scanner USB, input manual). Mencegah satu hasil scan diproses dua kali. */
  const process = useCallback(async (raw: string, via: 'camera' | 'usb' | 'manual' | 'pick', tenantId?: string) => {
    if (locked.current) return
    const now = Date.now(), key = tenantId || raw
    if (via !== 'pick' && key === last.current.v && now - last.current.t < 2500) return
    last.current = { v: key, t: now }; locked.current = true; setBusy(true); setMsg(null)
    try {
      // 1) Cocokkan di browser (instan). 2) Bila tidak cocok / data belum termuat / gagal baca, minta server (perilaku lama).
      let r: LookupResult | null = null, hold: string | null = null
      const rows = ovRef.current
      if (tenantId) {
        if (saving.current.has(tenantId)) hold = saving.current.get(tenantId)!
        else r = await lookupTenant(tenantId, rows?.find(o => o.tenant_id === tenantId))
      } else {
        const m = await matchScan(raw, rows)
        if (m.kind === 'hit') {
          if (saving.current.has(m.row.tenant_id)) hold = saving.current.get(m.row.tenant_id)!
          else {
            r = await loadTenant(m.row).catch(() => null)
            if (r?.status === 'ok' && r.attendance) void callFn('checkin', { action: 'scan_log', kind: 'rescan', tenant_id: m.row.tenant_id }).catch(() => {})   // dicatat di latar belakang
          }
        } else if (m.kind === 'incomplete') { r = { status: 'incomplete' }; void callFn('checkin', { action: 'scan_log', kind: 'incomplete', length: raw.trim().length }).catch(() => {}) }
        else if (m.kind === 'empty') r = { status: 'empty' }
        if (!r && !hold) r = await callFn<LookupResult>('checkin', { action: 'lookup', input: raw })
      }
      if (hold) { note('warning', `${hold} sedang disimpan. Tunggu sebentar; scan lagi bila perlu.`) }
      else {
        const res = r as LookupResult
        if (res.status === 'ok' && !res.attendance) { setDlg(res); note('info', `${res.tenant!.company_name}: QR valid, siap check-in`); return }   // tetap terkunci sampai dialog ditutup
        // QR yang sudah dipakai check-in TIDAK bisa discan lagi (kamera, scanner USB, input manual, maupun pilih nama). Koreksi data dilakukan admin lewat menu Data Kehadiran.
        if (res.status === 'ok' || res.status === 'already') {
          const co = res.tenant?.company_name || res.company_name || 'Tenant', at = res.attendance?.checked_in_at, by = res.attendance?.checked_in_by_name
          if (tenantId && res.attendance) void callFn('checkin', { action: 'scan_log', kind: 'rescan', tenant_id: tenantId }).catch(() => {})
          last.current = { v: key, t: Date.now() + 3500 }   // QR yang sama masih di depan kamera: abaikan ±6 detik agar pesan & riwayat tidak berulang
          note('error', `DITOLAK — ${co} sudah check-in${at ? ` pada ${fmtDateTime(at)}` : ''}${by ? ` oleh ${by}` : ''}. QR ini sudah tidak bisa discan lagi.`, 'QR sudah dipakai')
          showFlash(false, 'QR sudah dipakai', `${co} sudah check-in`)
          locked.current = false; setBusy(false); return
        }
        const m: Record<string, Msg> = {
          empty: { tone: 'warning', text: 'Scanner mengirim data kosong. Arahkan scanner ke QR Code lalu coba lagi.' },
          incomplete: { tone: 'warning', text: `Data scan tidak lengkap atau bukan QR undangan (${raw.trim().length} karakter terbaca). Coba scan ulang, atau gunakan input manual.` },
          not_found: { tone: 'error', text: 'QR Code / kode undangan tidak ditemukan di sistem.' },
          inactive: { tone: 'error', text: `Undangan tidak aktif${res.company_name ? ` (${res.company_name})` : ''}. QR ini sudah tidak berlaku — mungkin sudah dibuat ulang atau tenant dihapus.` },
        }
        note(m[res.status].tone, m[res.status].text, ({ not_found: 'QR tidak dikenali', inactive: 'QR tidak aktif' } as Record<string, string>)[res.status])
      }
    } catch (e) { note('error', `${(e as Error).message} Tidak ada data yang diubah.`, 'Gagal memeriksa QR') }
    locked.current = false; setBusy(false)
  }, [])
  const closeDlg = () => { setDlg(null); locked.current = false; setBusy(false); last.current = { v: '', t: 0 }; focusUsb() }

  /** Simpan di latar belakang. Galat jaringan dicoba ulang otomatis (aman: id nama baru dibuat di browser dan simpan bersifat idempoten di server).
   *  Bila tetap gagal, tampil peringatan tetap dengan tombol "Coba lagi" — data tidak hilang diam-diam. */
  const runJob = async (job: Job) => {
    saving.current.set(job.tenantId, job.name)
    setJobs(js => js.map(j => j.id === job.id ? { ...j, state: 'saving', err: undefined } : j))
    let err = ''
    for (let i = 0; i < 3; i++) {
      try {
        const res = await callFn<{ created: boolean; final: number }>('checkin', job.payload)
        const created = job.wasNew || res.created   // percobaan ulang yang menemukan data sudah tersimpan tetap dihitung check-in baru
        saving.current.delete(job.tenantId); setJobs(js => js.filter(j => j.id !== job.id))
        note('success', `${job.name}: ${created ? 'check-in berhasil' : 'perubahan disimpan'} (${res.final} orang)`)
        playSuccess(); showFlash(true, created ? 'Check-in berhasil' : 'Perubahan disimpan', `${job.name} · ${res.final} orang tercatat`)
        return
      } catch (e) {
        err = (e as Error).message
        if (!err.startsWith('Koneksi ke server gagal')) break   // galat dari server (validasi dsb.) tidak diulang otomatis
        await wait(700 * (i + 1))
      }
    }
    saving.current.delete(job.tenantId)
    setJobs(js => js.map(j => j.id === job.id ? { ...j, state: 'fail', err } : j))
    playError(); showFlash(false, 'Check-in GAGAL disimpan', job.name)
  }
  const startSave = (payload: SavePayload, info: { already: boolean; company: string }) => {
    const job: Job = { id: ++jobSeq.current, tenantId: payload.tenant_id, name: info.company, payload, wasNew: !info.already, state: 'saving' }
    setJobs(js => [...js, job]); setDlg(null); locked.current = false; setBusy(false)
    last.current = { v: last.current.v, t: Date.now() }   // QR yang sama masih di depan kamera: abaikan 2,5 detik agar panel tidak terbuka lagi
    focusUsb(); void runJob(job)
  }

  /* ------------------------------------------------------------ kamera
   * Pemindai sendiri: <video> dikelola React, getUserMedia langsung, decode QR lewat BarcodeDetector (bila ada) atau jsQR.
   * Tidak lagi memakai html5-qrcode (yang memanipulasi DOM sendiri sehingga layar bisa putih / kamera hitam). */
  interface Cam { id: string; label: string }
  const [cams, setCams] = useState<Cam[]>([]), [camId, setCamId] = useState(localStorage.getItem('camId') || ''), [scanning, setScanning] = useState(false), [camErr, setCamErr] = useState(''), [camBusy, setCamBusy] = useState(false)
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null), raf = useRef(0), camGen = useRef(0)
  const stopCam = useCallback(() => {
    camGen.current++; cancelAnimationFrame(raf.current)
    stream.current?.getTracks().forEach(t => t.stop()); stream.current = null
    if (video.current) { video.current.pause(); video.current.srcObject = null }
    setScanning(false); setCamBusy(false)
  }, [])
  const startCam = async (id?: string) => {
    stopCam(); setCamErr(''); setCamBusy(true)
    const gen = ++camGen.current, dev = id ?? camId
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) { setCamErr('Kamera hanya bisa dipakai lewat HTTPS dan browser yang mendukung kamera.'); setCamBusy(false); return }
    try {
      const tries: MediaStreamConstraints[] = [
        ...(dev ? [{ video: { deviceId: { exact: dev } } }] : []),
        { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } },
        { video: true },
      ]
      let ms: MediaStream | null = null, lastErr: unknown
      for (const c of tries) { try { ms = await navigator.mediaDevices.getUserMedia(c); break } catch (e) { lastErr = e; if (/NotAllowed|Permission|Security/i.test(String((e as { name?: string }).name))) break } }
      if (!ms) throw lastErr
      if (gen !== camGen.current) { ms.getTracks().forEach(t => t.stop()); return }
      stream.current = ms
      const v = video.current; if (!v) { ms.getTracks().forEach(t => t.stop()); return }
      v.srcObject = ms; v.setAttribute('playsinline', 'true'); v.muted = true
      await v.play()
      if (gen !== camGen.current) return
      setScanning(true); setCamBusy(false)
      // daftar kamera (label baru tersedia setelah izin diberikan)
      navigator.mediaDevices.enumerateDevices().then(ds => { const vs = ds.filter(d => d.kind === 'videoinput').map(d => ({ id: d.deviceId, label: d.label })); if (gen === camGen.current) setCams(vs) }).catch(() => {})
      const BD = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => { detect: (s: CanvasImageSource) => Promise<{ rawValue: string }[]> } }).BarcodeDetector
      const det = BD ? (() => { try { return new BD({ formats: ['qr_code'] }) } catch { return null } })() : null
      const jsQR = det ? null : (await import('jsqr')).default
      const cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true })!
      let lastTick = 0, busyDet = false
      const tick = (t: number) => {
        if (gen !== camGen.current) return
        raf.current = requestAnimationFrame(tick)
        if (t - lastTick < 120 || busyDet || v.readyState < 2 || !v.videoWidth) return
        lastTick = t
        if (det) { busyDet = true; det.detect(v).then(r => { if (r[0]?.rawValue) void process(r[0].rawValue, 'camera') }).catch(() => {}).finally(() => { busyDet = false }) }
        else if (jsQR) {
          const sc = Math.min(1, 640 / v.videoWidth); cv.width = Math.round(v.videoWidth * sc); cv.height = Math.round(v.videoHeight * sc)
          cx.drawImage(v, 0, 0, cv.width, cv.height)
          const img = cx.getImageData(0, 0, cv.width, cv.height), r = jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })
          if (r?.data) void process(r.data, 'camera')
        }
      }
      raf.current = requestAnimationFrame(tick)
    } catch (e) {
      if (gen !== camGen.current) return
      stopCam(); const n = (e as { name?: string }).name || '', t = String(e)
      setCamErr(/NotAllowed|Permission/i.test(n + t) ? 'Izin kamera ditolak. Ketuk ikon gembok/kamera di address bar, izinkan Kamera untuk situs ini, lalu tekan "Mulai scan".'
        : /NotFound|Requested device not found|Overconstrained/i.test(n + t) ? 'Kamera tidak terdeteksi. Pastikan kamera/webcam terpasang, atau pakai alat scan barcode / input manual.'
        : /NotReadable|TrackStart|in use/i.test(n + t) ? 'Kamera sedang dipakai aplikasi/tab lain. Tutup tab/aplikasi tersebut lalu coba lagi.'
        : `Kamera tidak dapat dibuka: ${t.slice(0, 120)}`)
    }
  }
  useEffect(() => {
    if (mode !== 'camera') { stopCam(); return }
    void startCam()   // kamera langsung menyala saat halaman dibuka
    return () => stopCam()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])

  /* ------------------------------------------------------------ scanner USB (HID keyboard) */
  const usb = useRef<HTMLInputElement>(null), [usbVal, setUsbVal] = useState(''), [focused, setFocused] = useState(false), idle = useRef<number>(0)
  const [suffix, setSuffix] = useState<'enter' | 'idle'>(() => (localStorage.getItem('usbSuffix') as 'enter' | 'idle') || 'enter')
  useEffect(() => { if (!localStorage.getItem('usbSuffix') && st.data) setSuffix(st.data.usb_scan_suffix) }, [st.data])
  const focusUsb = () => setTimeout(() => usb.current?.focus(), 50)
  useEffect(() => { if (mode === 'usb') focusUsb() }, [mode])
  const fireUsb = (v: string) => { window.clearTimeout(idle.current); setUsbVal(''); if (usb.current) usb.current.value = ''; void process(v, 'usb').finally(() => focusUsb()) }
  const onUsbChange = (v: string) => {
    setUsbVal(v); window.clearTimeout(idle.current)
    // Scanner tanpa akhiran Enter: anggap input selesai bila berhenti masuk ±150 ms dan sudah sepanjang token (ketikan manual tidak mencapai ini)
    if (suffix === 'idle' && v.length >= 20) idle.current = window.setTimeout(() => fireUsb(v), 150)
  }
  const switchMode = (m: Mode) => { setMode(m); localStorage.setItem('scanMode', m); setMsg(null) }

  /* Scanner barcode fisik tetap bisa dipakai saat Mode Kamera aktif: scanner mengetik sangat cepat lalu Enter.
   * Ketikan manusia (jeda antar tombol > 60 ms) dan ketikan di kolom input diabaikan. */
  useEffect(() => {
    if (mode !== 'camera') return
    let buf = '', lastT = 0
    const h = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const now = Date.now()
      if (now - lastT > 60) buf = ''
      lastT = now
      if (e.key === 'Enter') { const v = buf; buf = ''; if (v.length >= 8) { e.preventDefault(); void process(v, 'usb') } }
      else if (e.key.length === 1) buf += e.key
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [mode, process])

  /* ------------------------------------------------------------ input manual */
  const [manual, setManual] = useState('')
  const matches = manual.trim().length >= 2 && parseScanInput(manual).kind === 'incomplete' ? (list.data || []).filter(t => t.company_name.toLowerCase().includes(manual.trim().toLowerCase()) || (t.invitation_code || '').toLowerCase().includes(manual.trim().toLowerCase())).slice(0, 6) : []
  const submitManual = () => { const v = manual.trim(); if (!v) return; if (parseScanInput(v).kind !== 'incomplete') { setManual(''); void process(v, 'manual') } else if (matches.length === 1) { setManual(''); void process('', 'pick', matches[0].tenant_id) } }

  return (
    <>
      <PageHeader title="Scan QR Code" subtitle="Pindai QR tenant dengan kamera atau scanner USB, lalu catat kehadiran." />
      <div className="grid gap-4 lg:grid-cols-5">
        <div className="space-y-4 lg:col-span-3">
          <div className="card p-1"><div className="grid grid-cols-2 gap-1" role="tablist" aria-label="Mode pemindaian">
            {([['camera', 'Mode Kamera', <Camera size={16} key="c" />], ['usb', 'Mode Scanner USB', <Usb size={16} key="u" />]] as const).map(([m, l, ic]) =>
              <button key={m} role="tab" aria-selected={mode === m} className={cn('btn', mode === m ? 'btn-primary' : 'btn-ghost')} onClick={() => switchMode(m)}>{ic}{l}</button>)}</div></div>

          {mode === 'camera' ? (
            <Section title="Kamera" actions={scanning ? <Badge tone="green">Memindai…</Badge> : <Badge>Berhenti</Badge>}>
              <div className="space-y-3">
                {cams.length > 1 && <select className="input" aria-label="Pilih kamera" value={camId} onChange={e => { setCamId(e.target.value); localStorage.setItem('camId', e.target.value); void startCam(e.target.value) }}>{cams.map(c => <option key={c.id} value={c.id}>{c.label || `Kamera ${c.id.slice(0, 6)}`}</option>)}</select>}
                <div className="relative mx-auto aspect-square w-full max-w-md overflow-hidden rounded-xl bg-slate-900">
                  <video ref={video} className="h-full w-full object-cover" playsInline muted autoPlay />
                  {!scanning && <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-400">{camBusy ? <><Spinner className="h-8 w-8" /><span className="text-sm">Membuka kamera…</span></> : <CameraOff size={48} />}</div>}
                  {scanning && <div className="pointer-events-none absolute inset-[12%] rounded-2xl border-4 border-white/70" />}
                </div>
                {camErr && <Alert tone="error">{camErr}</Alert>}
                <div className="flex justify-center gap-2">{!scanning ? <button className="btn btn-primary" onClick={() => void startCam()}><Camera size={16} /> Mulai scan</button> : <button className="btn btn-danger" onClick={() => stopCam()}><CameraOff size={16} /> Berhenti scan</button>}</div>
                <p className="text-center text-xs text-slate-500">Di smartphone, kamera belakang dipilih otomatis. Alat scan barcode fisik juga tetap terbaca di mode ini.</p>
              </div>
            </Section>
          ) : (
            <Section title="Scanner USB (HID Keyboard)" actions={<Badge tone={focused ? 'green' : 'amber'}>{focused ? 'Scanner siap' : 'Fokus hilang'}</Badge>}>
              <div className="space-y-3">
                <div className={cn('rounded-xl border-2 p-4 transition', focused ? 'border-emerald-400 bg-emerald-50' : 'border-amber-300 bg-amber-50')}>
                  <label className="label flex items-center gap-2" htmlFor="usb"><ScanLine size={16} /> Arahkan scanner ke QR Code</label>
                  <input id="usb" ref={usb} className="input font-mono" autoComplete="off" autoCapitalize="off" spellCheck={false} placeholder={focused ? 'Menunggu hasil scan…' : 'Klik di sini atau tekan "Fokus ulang"'} value={usbVal} onChange={e => onUsbChange(e.target.value)}
                    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
                    onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); fireUsb(e.currentTarget.value) } }} />
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2"><button className="btn btn-secondary btn-sm" onClick={focusUsb}><RefreshCw size={14} /> Fokus ulang</button>
                    <label className="flex items-center gap-2 text-xs text-slate-600">Akhiran scanner
                      <select className="input !w-auto !py-1 text-xs" value={suffix} onChange={e => { const v = e.target.value as 'enter' | 'idle'; setSuffix(v); localStorage.setItem('usbSuffix', v) }}><option value="enter">Enter (umum)</option><option value="idle">Tanpa akhiran (deteksi jeda)</option></select></label></div>
                </div>
                <p className="text-xs text-slate-500">Hasil scan otomatis diproses begitu scanner mengirim Enter. Kolom ini siap menerima scan berikutnya setelah selesai. Bila scanner tidak mengirim Enter, ubah "Akhiran scanner". Tidak terbaca? Periksa kabel/USB dan mode scanner "HID Keyboard", atau pakai input manual.</p>
              </div>
            </Section>
          )}

          {busy && !dlg && <Alert tone="info">Memeriksa QR Code…</Alert>}
          {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
          {jobs.map(j => j.state === 'saving'
            ? <Alert key={j.id} tone="info"><span className="flex items-center gap-2"><Spinner className="h-4 w-4" /> Menyimpan check-in {j.name}…</span></Alert>
            : <Alert key={j.id} tone="error"><div className="flex flex-wrap items-center justify-between gap-2"><span><b>{j.name}</b> belum tersimpan: {j.err} Data belum tercatat di sistem.</span>
                <span className="flex gap-2"><button className="btn btn-secondary btn-sm" onClick={() => void runJob(j)}>Coba lagi</button><button className="btn btn-ghost btn-sm" onClick={() => setJobs(js => js.filter(x => x.id !== j.id))}>Tutup</button></span></div></Alert>)}
        </div>

        <div className="space-y-4 lg:col-span-2">
          <Section title="Input manual (alternatif)">
            <form onSubmit={e => { e.preventDefault(); submitManual() }} className="space-y-2">
              <label className="label" htmlFor="man"><Keyboard size={14} className="mr-1 inline" />Kode undangan atau nama perusahaan</label>
              <div className="flex gap-2"><input id="man" className="input" placeholder="TA-XXXX-XXXX atau nama tenant" value={manual} onChange={e => setManual(e.target.value)} /><button className="btn btn-primary shrink-0" disabled={busy}><Search size={16} /></button></div>
              {matches.length > 0 && <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">{matches.map(m => <li key={m.tenant_id}><button type="button" className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm hover:bg-slate-50" onClick={() => { setManual(''); void process('', 'pick', m.tenant_id) }}>
                <span><span className="font-medium">{m.company_name}</span><span className="block font-mono text-xs text-slate-500">{m.invitation_code || 'tanpa undangan'}</span></span>{m.checked_in ? <Badge tone="green">Hadir</Badge> : <Badge tone="amber">Belum</Badge>}</button></li>)}</ul>}
              {manual.trim().length >= 2 && !matches.length && parseScanInput(manual).kind === 'incomplete' && <p className="text-xs text-slate-500">Tidak ada tenant yang cocok.</p>}
            </form>
          </Section>
          <Section title="Pemindaian terakhir (sesi ini)">
            {!hist.length ? <p className="text-sm text-slate-500">Belum ada pemindaian.</p> : <ul className="space-y-1.5">{hist.map((h, i) => <li key={i} className="flex gap-2 text-sm"><span className="shrink-0 text-xs text-slate-400">{fmtTime(new Date(h.t).toISOString())}</span><span className={h.tone === 'error' ? 'text-rose-700' : h.tone === 'warning' ? 'text-amber-700' : 'text-slate-700'}>{h.text}</span></li>)}</ul>}
          </Section>
        </div>
      </div>
      <ResultFlash flash={flash} onDone={() => setFlash(null)} />
      {dlg && <CheckinDialog data={dlg} onClose={closeDlg} onSubmit={startSave} />}
    </>
  )
}
