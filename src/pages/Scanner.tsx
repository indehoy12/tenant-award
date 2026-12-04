import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, CameraOff, Keyboard, RefreshCw, ScanLine, Search, Usb } from 'lucide-react'
import type { Html5Qrcode, CameraDevice } from 'html5-qrcode'   // pustaka kamera (±350 kB) dimuat saat mode kamera dibuka, bukan saat halaman dibuka
import { callFn } from '../lib/api'
import { useOverview, useSettings } from '../lib/data'
import { useKeepAwake, useKeepWarm } from '../lib/hooks'
import { loadTenant, matchScan } from '../lib/scan'
import { cn, fmtTime, wait } from '../lib/utils'
import { parseScanInput } from '../../shared/codes'
import type { LookupResult } from '../lib/types'
import { CheckinDialog, lookupTenant, type SavePayload } from '../components/CheckinDialog'
import { Alert, Badge, PageHeader, Section, Spinner, useUI } from '../components/ui'

type Mode = 'camera' | 'usb'
interface Msg { tone: 'error' | 'warning' | 'success' | 'info'; text: string }
interface Hist { t: number; text: string; tone: Msg['tone'] }
/** Penyimpanan check-in yang berjalan di latar belakang: petugas bisa langsung scan tenant berikutnya. */
interface Job { id: number; tenantId: string; name: string; payload: SavePayload; wasNew: boolean; state: 'saving' | 'fail'; err?: string }

export default function Scanner() {
  const ui = useUI(), st = useSettings()
  const [mode, setMode] = useState<Mode>(() => (localStorage.getItem('scanMode') as Mode) || 'camera')
  const [msg, setMsg] = useState<Msg | null>(null), [busy, setBusy] = useState(false), [dlg, setDlg] = useState<LookupResult | null>(null), [hist, setHist] = useState<Hist[]>([])
  useKeepWarm('checkin')
  const list = useOverview(), ovRef = useRef(list.data); ovRef.current = list.data   // data tenant realtime: dipakai mencocokkan QR langsung di browser
  const locked = useRef(false), last = useRef({ v: '', t: 0 })
  const [jobs, setJobs] = useState<Job[]>([]), jobSeq = useRef(0), saving = useRef(new Map<string, string>())
  useKeepAwake(jobs.length > 0)   // ada data yang belum selesai disimpan: tahan layar dan minta konfirmasi bila tab ditutup
  const note = (tone: Msg['tone'], text: string) => { setMsg({ tone, text }); setHist(h => [{ t: Date.now(), text, tone }, ...h].slice(0, 8)) }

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
        if (res.status === 'ok') { setDlg(res); note(res.attendance ? 'warning' : 'info', `${res.tenant!.company_name}: ${res.attendance ? 'sudah check-in sebelumnya' : 'QR valid, siap check-in'}`); return }   // tetap terkunci sampai dialog ditutup
        const m: Record<string, Msg> = {
          empty: { tone: 'warning', text: 'Scanner mengirim data kosong. Arahkan scanner ke QR Code lalu coba lagi.' },
          incomplete: { tone: 'warning', text: `Data scan tidak lengkap atau bukan QR undangan (${raw.trim().length} karakter terbaca). Coba scan ulang, atau gunakan input manual.` },
          not_found: { tone: 'error', text: 'QR Code / kode undangan tidak ditemukan di sistem.' },
          inactive: { tone: 'error', text: `Undangan tidak aktif${res.company_name ? ` (${res.company_name})` : ''}. QR ini sudah tidak berlaku — mungkin sudah dibuat ulang atau tenant dihapus.` },
        }
        note(m[res.status].tone, m[res.status].text)
      }
    } catch (e) { note('error', `${(e as Error).message} Tidak ada data yang diubah.`) }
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
        void ui.success(created ? 'Check-in berhasil' : 'Perubahan disimpan', `${job.name} · ${res.final} orang tercatat`)
        return
      } catch (e) {
        err = (e as Error).message
        if (!err.startsWith('Koneksi ke server gagal')) break   // galat dari server (validasi dsb.) tidak diulang otomatis
        await wait(700 * (i + 1))
      }
    }
    saving.current.delete(job.tenantId)
    setJobs(js => js.map(j => j.id === job.id ? { ...j, state: 'fail', err } : j))
  }
  const startSave = (payload: SavePayload, info: { already: boolean; company: string }) => {
    const job: Job = { id: ++jobSeq.current, tenantId: payload.tenant_id, name: info.company, payload, wasNew: !info.already, state: 'saving' }
    setJobs(js => [...js, job]); setDlg(null); locked.current = false; setBusy(false)
    last.current = { v: last.current.v, t: Date.now() }   // QR yang sama masih di depan kamera: abaikan 2,5 detik agar panel tidak terbuka lagi
    focusUsb(); void runJob(job)
  }

  /* ------------------------------------------------------------ kamera */
  const [cams, setCams] = useState<CameraDevice[]>([]), [camId, setCamId] = useState(localStorage.getItem('camId') || ''), [scanning, setScanning] = useState(false), [camErr, setCamErr] = useState('')
  const qr = useRef<Html5Qrcode | null>(null)
  const stopCam = useCallback(async () => { const s = qr.current; qr.current = null; if (s) { try { if (s.isScanning) await s.stop(); s.clear() } catch { /* sudah berhenti */ } } setScanning(false) }, [])
  const startCam = async (id?: string) => {
    const dev = id ?? camId
    setCamErr(''); await stopCam()
    try {
      const { Html5Qrcode } = await import('html5-qrcode'), s = new Html5Qrcode('qr-region', { verbose: false }); qr.current = s
      await s.start(dev ? { deviceId: { exact: dev } } : { facingMode: 'environment' }, { fps: 10, qrbox: (w, h) => { const m = Math.floor(Math.min(w, h) * 0.75); return { width: m, height: m } } }, txt => { void process(txt, 'camera') }, () => {})
      setScanning(true)
    } catch (e) {
      qr.current = null; const n = (e as { name?: string }).name || '', t = String(e)
      setCamErr(/NotAllowed|Permission/i.test(n + t) ? 'Izin kamera ditolak. Klik ikon gembok di address bar, izinkan Kamera untuk situs ini, lalu coba lagi.'
        : /NotFound|Requested device not found/i.test(n + t) ? 'Kamera tidak terdeteksi. Pastikan kamera/webcam terpasang, atau gunakan mode Scanner USB.'
        : /NotReadable|TrackStart|in use/i.test(n + t) ? 'Kamera sedang dipakai aplikasi lain. Tutup aplikasi tersebut lalu coba lagi.'
        : `Kamera tidak dapat dibuka: ${t.slice(0, 120)}. Halaman harus dibuka lewat HTTPS.`)
    }
  }
  useEffect(() => {
    let cancelled = false
    if (mode !== 'camera') { void stopCam(); return }
    import('html5-qrcode').then(m => m.Html5Qrcode.getCameras()).then(list => {
      setCams(list)
      let pick = camId
      if (list.length && !list.some(c => c.id === camId)) { const back = list.find(c => /back|rear|environment|belakang/i.test(c.label)) || list[list.length - 1]; pick = back.id; setCamId(back.id) }   // kamera belakang diprioritaskan
      if (list.length && !cancelled) void startCam(pick)   // kamera langsung menyala saat halaman dibuka
    }).catch(() => setCamErr('Izin kamera diperlukan untuk memindai. Klik "Mulai scan" dan izinkan akses kamera, atau pakai mode Scanner USB.'))
    return () => { cancelled = true; void stopCam() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode])
  useEffect(() => () => { void stopCam() }, [stopCam])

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
                {cams.length > 1 && <select className="input" aria-label="Pilih kamera" value={camId} disabled={scanning} onChange={e => { setCamId(e.target.value); localStorage.setItem('camId', e.target.value) }}>{cams.map(c => <option key={c.id} value={c.id}>{c.label || `Kamera ${c.id.slice(0, 6)}`}</option>)}</select>}
                <div id="qr-region" className={cn('mx-auto w-full max-w-md overflow-hidden rounded-xl bg-slate-900', !scanning && 'flex aspect-square items-center justify-center')}>{!scanning && <CameraOff className="text-slate-500" size={48} />}</div>
                {camErr && <Alert tone="error">{camErr}</Alert>}
                <div className="flex justify-center gap-2">{!scanning ? <button className="btn btn-primary" onClick={() => void startCam()}><Camera size={16} /> Mulai scan</button> : <button className="btn btn-danger" onClick={() => void stopCam()}><CameraOff size={16} /> Berhenti scan</button>}</div>
                <p className="text-center text-xs text-slate-500">Di smartphone, kamera belakang dipilih otomatis. Kamera dimatikan saat berhenti atau pindah halaman.</p>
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
      {dlg && <CheckinDialog data={dlg} onClose={closeDlg} onSubmit={startSave} />}
    </>
  )
}
