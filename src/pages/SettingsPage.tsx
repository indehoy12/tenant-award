import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ImageUp, Plus, RotateCcw, Trash2 } from 'lucide-react'
import { callFn } from '../lib/api'
import { useEvent } from '../lib/event'
import { useQuery } from '../lib/hooks'
import { useSettings } from '../lib/data'
import type { Settings } from '../lib/settings'
import { validEmail, validWa, waNumber } from '../lib/utils'
import type { EventSettings, ProgrammeItem } from '../lib/types'
import { DEFAULT_EMAIL_BODY, DEFAULT_EMAIL_SUBJECT, DEFAULT_WA, renderTemplate, templateVars } from '../lib/tpl'
import { Alert, Badge, Field, Modal, PageHeader, Section, Spinner, useUI } from '../components/ui'

type Tab = 'acara' | 'template' | 'email' | 'whatsapp' | 'sistem'
interface Integ { email: { configured: boolean; provider: string }; whatsapp: { configured: boolean; provider: string }; site_url: boolean; qr_secret: boolean }
const TITLE: Record<Tab, string> = { acara: 'Pengaturan Acara', template: 'Template Pesan', email: 'Pengaturan Email', whatsapp: 'Pengaturan WhatsApp', sistem: 'Pengaturan Sistem' }

/** Gambar dikecilkan di browser lalu disimpan langsung pada dokumen acara (tanpa Firebase Storage, jadi tetap di paket gratis). */
async function compress(f: File, kind: 'logo' | 'banner'): Promise<string> {
  const bmp = await createImageBitmap(f), max = kind === 'logo' ? 480 : 1600, cap = 400_000
  let scale = Math.min(1, max / Math.max(bmp.width, bmp.height)), q = 0.85
  for (let i = 0; i < 8; i++) {
    const cv = document.createElement('canvas'); cv.width = Math.max(1, Math.round(bmp.width * scale)); cv.height = Math.max(1, Math.round(bmp.height * scale))
    const ctx = cv.getContext('2d')!; if (kind === 'banner') { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, cv.width, cv.height) }
    ctx.drawImage(bmp, 0, 0, cv.width, cv.height)
    const url = kind === 'logo' ? cv.toDataURL('image/png') : cv.toDataURL('image/jpeg', q)
    if (url.length <= cap) return url
    scale *= 0.8; q = Math.max(0.5, q - 0.08)
  }
  throw new Error('Gambar terlalu besar atau terlalu rumit. Gunakan gambar yang lebih sederhana.')
}
function ImageField({ label, url, kind, maxMb, onChange }: { label: string; url: string | null; kind: 'logo' | 'banner'; maxMb: number; onChange: (u: string | null) => void }) {
  const ui = useUI(), ref = useRef<HTMLInputElement>(null)
  const pick = async (f: File) => {
    if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) return void ui.error('Gunakan gambar PNG, JPG, atau WEBP.', 'Format tidak didukung')
    if (f.size > maxMb * 1024 * 1024) return void ui.error(`Ukuran gambar maksimal ${maxMb} MB.`, 'File terlalu besar')
    const u = await ui.run(() => compress(f, kind), { loading: 'Memproses gambar…' })
    if (u) onChange(u)
  }
  return <div><span className="label">{label}</span>
    <div className="flex items-center gap-3">{url ? <img src={url} alt={label} className="h-16 max-w-[160px] rounded-lg border border-slate-200 bg-slate-50 object-contain" /> : <div className="flex h-16 w-24 items-center justify-center rounded-lg border border-dashed border-slate-300 text-xs text-slate-400">Belum ada</div>}
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) void pick(f); e.target.value = '' }} />
      <button type="button" className="btn btn-secondary btn-sm" onClick={() => ref.current?.click()}><ImageUp size={14} /> {url ? 'Ganti' : 'Unggah'}</button>
      {url && <button type="button" className="btn btn-ghost btn-sm text-rose-600" onClick={() => onChange(null)}>Hapus</button>}</div></div>
}

function ProgrammeEditor({ items, onChange }: { items: ProgrammeItem[]; onChange: (p: ProgrammeItem[]) => void }) {
  const set = (i: number, p: Partial<ProgrammeItem>) => onChange(items.map((x, j) => j === i ? { ...x, ...p } : x))
  const move = (i: number, d: -1 | 1) => { const n = [...items], j = i + d; if (j < 0 || j >= n.length) return; [n[i], n[j]] = [n[j], n[i]]; onChange(n) }
  return <div><div className="mb-2 flex items-center justify-between"><span className="label !mb-0">Susunan acara (tampil di undangan digital)</span><button type="button" className="btn btn-secondary btn-sm" onClick={() => onChange([...items, { time: '', title: '' }])}><Plus size={14} /> Tambah sesi</button></div>
    {!items.length && <p className="rounded-lg border border-dashed border-slate-300 p-4 text-center text-sm text-slate-500">Belum ada susunan acara.</p>}
    <ul className="space-y-2">{items.map((p, i) => <li key={i} className="grid gap-2 rounded-lg border border-slate-200 p-2.5 sm:grid-cols-[150px_1fr_auto]">
      <input className="input" placeholder="5:30–6:30 PM" aria-label="Waktu sesi" value={p.time} onChange={e => set(i, { time: e.target.value })} />
      <div className="space-y-1.5"><input className="input" placeholder="Judul sesi" aria-label="Judul sesi" value={p.title} onChange={e => set(i, { title: e.target.value })} /><input className="input" placeholder="Keterangan (opsional)" aria-label="Keterangan sesi" value={p.desc || ''} onChange={e => set(i, { desc: e.target.value })} />
        <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={!!p.highlight} onChange={e => set(i, { highlight: e.target.checked })} /> Sorot sebagai sesi utama</label></div>
      <div className="flex gap-1 sm:flex-col"><button type="button" className="btn btn-ghost btn-sm" aria-label="Naik" onClick={() => move(i, -1)}><ArrowUp size={14} /></button><button type="button" className="btn btn-ghost btn-sm" aria-label="Turun" onClick={() => move(i, 1)}><ArrowDown size={14} /></button>
        <button type="button" className="btn btn-ghost btn-sm text-rose-600" aria-label="Hapus sesi" onClick={() => onChange(items.filter((_, j) => j !== i))}><Trash2 size={14} /></button></div></li>)}</ul></div>
}

function EventForm() {
  const ui = useUI(), { event, loaded } = useEvent(), [f, setF] = useState<EventSettings | null>(null)
  useEffect(() => { if (event && !f) setF(event); else if (loaded && !event && !f) setF({ id: 'main', event_name: 'Tenant Award', description: null, event_date: null, start_time: null, end_time: null, venue_name: null, venue_address: null, google_maps_url: null, logo_url: null, banner_url: null, subtitle: null, programme: [] }) }, [event, loaded, f])
  if (!f) return <p className="text-sm text-slate-500">Memuat…</p>
  const set = <K extends keyof EventSettings>(k: K, v: EventSettings[K]) => setF(s => s && { ...s, [k]: v })
  const t = (k: keyof EventSettings) => ({ value: (f[k] as string | null) ?? '', onChange: (e: { target: { value: string } }) => set(k, (e.target.value || null) as never) })
  const save = async () => {
    if (!f.event_name?.trim()) return void ui.error('Nama acara wajib diisi.')
    if (f.google_maps_url && !/^https:\/\//.test(f.google_maps_url)) return void ui.error('URL Google Maps harus diawali https://', 'URL tidak valid')
    if (f.start_time && f.end_time && f.end_time < f.start_time) return void ui.error('Waktu selesai tidak boleh lebih awal dari waktu mulai.')
    if ((f.programme || []).some(p => !p.time.trim() || !p.title.trim())) return void ui.error('Setiap sesi susunan acara harus memiliki waktu dan judul.')
    const { id: _id, ...rest } = f
    const ok = await ui.run(async () => { await callFn('settings', { action: 'event_update', event: { ...rest, event_name: f.event_name.trim(), start_time: f.start_time || null, end_time: f.end_time || null } }); return true }, { loading: 'Menyimpan…', success: 'Pengaturan acara disimpan' })
    void ok
  }
  return <div className="grid gap-4 sm:grid-cols-2">
    <div className="sm:col-span-2"><Field label="Nama acara" htmlFor="en" required><input id="en" className="input" value={f.event_name} onChange={e => set('event_name', e.target.value)} /></Field></div>
    <div className="sm:col-span-2"><Field label="Subjudul" htmlFor="esub" hint="Mis. Gala Dinner. Tampil di undangan, email, dan WhatsApp."><input id="esub" className="input" {...t('subtitle')} /></Field></div>
    <div className="sm:col-span-2"><Field label="Deskripsi" htmlFor="ed"><textarea id="ed" rows={3} className="input" {...t('description')} /></Field></div>
    <Field label="Tanggal acara" htmlFor="edt"><input id="edt" type="date" className="input" {...t('event_date')} /></Field>
    <div className="grid grid-cols-2 gap-3"><Field label="Waktu acara mulai" htmlFor="est" hint="Ditulis di undangan sebagai &quot;Time: …&quot;."><input id="est" type="time" className="input" value={(f.start_time || '').slice(0, 5)} onChange={e => set('start_time', e.target.value || null)} /></Field>
      <Field label="Waktu selesai" htmlFor="eet"><input id="eet" type="time" className="input" value={(f.end_time || '').slice(0, 5)} onChange={e => set('end_time', e.target.value || null)} /></Field></div>
    <Field label="Nama lokasi" htmlFor="ev"><input id="ev" className="input" {...t('venue_name')} /></Field>
    <Field label="URL Google Maps" htmlFor="em" hint="Diawali https://"><input id="em" type="url" className="input" {...t('google_maps_url')} /></Field>
    <div className="sm:col-span-2"><Field label="Alamat lokasi" htmlFor="ea" hint="Setiap baris baru tampil sebagai baris terpisah di undangan."><textarea id="ea" rows={2} className="input" {...t('venue_address')} /></Field></div>
    <div className="sm:col-span-2"><ProgrammeEditor items={f.programme || []} onChange={p => set('programme', p)} /></div>
    <ImageField label="Logo acara (maks 2 MB)" url={f.logo_url} kind="logo" maxMb={2} onChange={u => set('logo_url', u)} />
    <ImageField label="Banner acara (maks 4 MB)" url={f.banner_url} kind="banner" maxMb={4} onChange={u => set('banner_url', u)} />
    <div className="sm:col-span-2 flex justify-end"><button className="btn btn-primary" onClick={() => void save()}>Simpan pengaturan acara</button></div>
  </div>
}

function useSettingsSave() {
  const ui = useUI(), q = useSettings()
  const save = async (patch: Partial<Settings>) => { await ui.run(async () => { await callFn('settings', { action: 'settings_update', patch }); return true }, { loading: 'Menyimpan…', success: 'Pengaturan disimpan' }) }
  return { s: q.data, save, loading: q.loading, error: q.error }
}
const Status = ({ ok, label }: { ok: boolean | undefined; label: string }) => ok === undefined ? <Badge>Memeriksa…</Badge> : <Badge tone={ok ? 'green' : 'red'}>{label}</Badge>
const Env = ({ children }: { children: ReactNode }) => <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">{children}</code>

const TOKENS = ['guest_name', 'position', 'company_name', 'invitation_link', 'event_name', 'event_date', 'registration_time', 'venue', 'venue_line']
function TplEditor({ id, label, value, def, rows, onChange, vars }: { id: string; label: string; value: string; def: string; rows: number; onChange: (v: string) => void; vars: Record<string, string> }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const insert = (t: string) => { const el = ref.current, tok = `{{${t}}}`; if (!el) return onChange(value + tok); const a = el.selectionStart, b = el.selectionEnd; onChange(value.slice(0, a) + tok + value.slice(b)); requestAnimationFrame(() => { el.focus(); el.setSelectionRange(a + tok.length, a + tok.length) }) }
  const shown = value.trim() ? value : def
  return <div className="grid gap-3 lg:grid-cols-2">
    <div>
      <Field label={label} htmlFor={id} hint="Kosongkan untuk memakai template bawaan. *teks* = huruf tebal.">
        <textarea id={id} ref={ref} rows={rows} className="input font-mono text-xs leading-relaxed" value={value} placeholder={def} onChange={e => onChange(e.target.value)} />
      </Field>
      <div className="mt-2 flex flex-wrap gap-1.5">{TOKENS.map(t => <button key={t} type="button" className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600 hover:bg-brand-50 hover:text-brand-700" onClick={() => insert(t)}>{`{{${t}}}`}</button>)}</div>
      <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={() => onChange('')}><RotateCcw size={14} /> Pulihkan bawaan</button>
    </div>
    <div><div className="mb-1 text-sm font-medium text-slate-700">Pratinjau</div><pre className="max-h-96 overflow-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-700">{renderTemplate(shown, vars).replace(/\*([^*\n]+)\*/g, '$1')}</pre></div>
  </div>
}
function TemplateTab() {
  const { event } = useEvent(), { s, save, error } = useSettingsSave(), [wa, setWa] = useState(''), [sub, setSub] = useState(''), [body, setBody] = useState('')
  useEffect(() => { if (s) { setWa(s.tpl_wa || ''); setSub(s.tpl_email_subject || ''); setBody(s.tpl_email_body || '') } }, [s])
  const vars = templateVars({ contact_name: 'Budi Santoso', position: 'Direktur Operasional', company_name: 'PT Contoh Sejahtera' }, event, 'https://domain-acara/undangan/xxxxxxxx')
  return <div className="space-y-4">
    {error && <Alert tone="error">{error}</Alert>}
    <Alert tone="info">Template ini dipakai untuk email, WhatsApp, dan tombol “Salin pesan”. Wajib memuat <code>{'{{invitation_link}}'}</code>. Jangan ubah tanggal, jam, dan lokasi secara manual; ambil dari variabel agar selalu sama dengan undangan resmi. Bila tenant punya email <b>dan</b> WhatsApp, WhatsApp hanya mengarahkan ke email (perilaku bawaan).</Alert>
    <Section title="Pesan WhatsApp"><TplEditor id="tp-wa" label="Isi pesan WhatsApp" value={wa} def={DEFAULT_WA} rows={16} onChange={setWa} vars={vars} /></Section>
    <Section title="Email"><div className="space-y-5">
      <TplEditor id="tp-sub" label="Subjek email" value={sub} def={DEFAULT_EMAIL_SUBJECT} rows={2} onChange={setSub} vars={vars} />
      <TplEditor id="tp-body" label="Isi email" value={body} def={DEFAULT_EMAIL_BODY} rows={16} onChange={setBody} vars={vars} /></div></Section>
    <div><button className="btn btn-primary" onClick={() => void save({ tpl_wa: wa, tpl_email_subject: sub, tpl_email_body: body })}>Simpan template</button></div>
  </div>
}

function EmailTab() {
  const ui = useUI(), { s, save, error } = useSettingsSave(), inf = useQuery(() => callFn<Integ>('integration', undefined, 'GET'), [])
  const [name, setName] = useState(''), [delay, setDelay] = useState(20), [to, setTo] = useState('')
  useEffect(() => { if (s) { setName(s.mail_from_name); setDelay(s.mail_delay_seconds) } }, [s])
  const test = async () => { if (!validEmail(to)) return void ui.error('Masukkan alamat email tujuan uji yang valid.'); await ui.run(() => callFn('integration', { action: 'test_email', to }), { loading: 'Mengirim email uji…', success: 'Email uji terkirim', successText: 'Periksa kotak masuk (dan folder spam) penerima.' }) }
  return <div className="space-y-4">
    {(error || inf.error) && <Alert tone="error">{error || inf.error}</Alert>}
    <Section title="Status integrasi" actions={<Status ok={inf.data?.email.configured} label={inf.data?.email.configured ? 'Terkonfigurasi' : 'Belum dikonfigurasi'} />}>
      <p className="text-sm text-slate-600">Email dikirim lewat <b>Gmail SMTP</b> (sama seperti sistem seminar). Kredensial disimpan sebagai environment variable server: <Env>GMAIL_USER</Env> dan <Env>GMAIL_APP_PASSWORD</Env> (Sandi Aplikasi 16 karakter). Nilainya tidak pernah ditampilkan di aplikasi.</p>
      <p className="mt-2 text-xs text-slate-500">Gmail membatasi ±500 email/hari untuk akun biasa. Periksa kuota sebelum acara.</p></Section>
    <Section title="Pengiriman"><div className="grid gap-3 sm:grid-cols-2"><Field label="Nama pengirim" htmlFor="mn"><input id="mn" className="input" value={name} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Jeda antar email (detik)" htmlFor="md" hint="Untuk pengiriman massal."><input id="md" type="number" min={1} max={120} className="input" value={delay} onChange={e => setDelay(+e.target.value)} /></Field></div>
      <div className="mt-3 flex justify-end"><button className="btn btn-primary" onClick={() => void save({ mail_from_name: name.trim() || 'Industropolis Batang Tenant Excellence Awards', mail_delay_seconds: Math.min(120, Math.max(1, delay || 20)) })}>Simpan</button></div></Section>
    <Section title="Uji kirim email"><div className="flex flex-wrap gap-2"><input className="input max-w-xs" type="email" placeholder="email tujuan uji" aria-label="Email tujuan uji" value={to} onChange={e => setTo(e.target.value)} /><button className="btn btn-secondary" onClick={() => void test()}>Kirim email uji</button></div></Section>
  </div>
}

function WaTab() {
  const ui = useUI(), { s, save, error } = useSettingsSave(), inf = useQuery(() => callFn<Integ>('integration', undefined, 'GET'), [])
  const [en, setEn] = useState(true), [img, setImg] = useState(true), [delay, setDelay] = useState(5), [num, setNum] = useState('')
  useEffect(() => { if (s) { setEn(s.wa_enabled); setImg(s.wa_send_image); setDelay(s.wa_delay_seconds) } }, [s])
  const test = async () => {
    const n = waNumber(num); if (num && !validWa(n)) return void ui.error('Nomor uji tidak valid.')
    const r = await ui.run(() => callFn<{ ok: boolean; status: string; sent: boolean }>('integration', { action: 'test_wa', number: num ? n : undefined }), { loading: 'Memeriksa Fonnte…' })
    if (r) void ui.notify({ type: r.ok ? 'success' : 'warning', sticky: !r.ok, title: r.ok ? 'Fonnte terhubung' : 'Perangkat Fonnte belum terhubung', text: <>Status perangkat: <b>{r.status}</b>{r.sent ? '. Pesan uji dikirim.' : '.'}{!r.ok && ' Pastikan nomor WhatsApp sudah tersambung di dashboard Fonnte (status connect).'}</> })
  }
  return <div className="space-y-4">
    {(error || inf.error) && <Alert tone="error">{error || inf.error}</Alert>}
    <Section title="Status integrasi" actions={<Status ok={inf.data?.whatsapp.configured} label={inf.data?.whatsapp.configured ? 'Terkonfigurasi' : 'Belum dikonfigurasi'} />}>
      <p className="text-sm text-slate-600">WhatsApp dikirim lewat <b>Fonnte</b> (sama seperti sistem seminar). Environment variable server: <Env>FONNTE_TOKEN</Env> (token perangkat dari fonnte.com). Nilainya tidak pernah ditampilkan di aplikasi.</p>
      <div className="mt-3"><Alert tone="warning">Fonnte bukan API resmi WhatsApp Business Platform: ada risiko pembatasan akun. Kirim bertahap dengan jeda wajar, jangan sekaligus dari nomor yang baru dipakai, dan uji dulu ke 2–3 nomor panitia. Tenant dengan email valid hanya menerima pesan singkat yang mengarahkan ke emailnya; undangan lengkap dan QR ada di email.</Alert></div></Section>
    <Section title="Pengiriman">
      <div className="space-y-3"><label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={en} onChange={e => setEn(e.target.checked)} /> Aktifkan pengiriman WhatsApp via Fonnte</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={img} onChange={e => setImg(e.target.checked)} /> Kirim gambar QR Code untuk tenant tanpa email valid (jika gagal, otomatis dikirim teks + tautan). Fonnte hanya menerima gambar pada paket tertentu.</label>
        <div className="max-w-xs"><Field label="Jeda antar pesan (detik)" htmlFor="wd" hint="Jeda wajar mengurangi risiko pembatasan akun."><input id="wd" type="number" min={1} max={120} className="input" value={delay} onChange={e => setDelay(+e.target.value)} /></Field></div></div>
      <div className="mt-3 flex justify-end"><button className="btn btn-primary" onClick={() => void save({ wa_enabled: en, wa_send_image: img, wa_delay_seconds: Math.min(120, Math.max(1, delay || 5)) })}>Simpan</button></div></Section>
    <Section title="Uji koneksi"><div className="flex flex-wrap gap-2"><input className="input max-w-xs" inputMode="tel" placeholder="Nomor uji (opsional, 08…)" aria-label="Nomor uji" value={num} onChange={e => setNum(e.target.value)} /><button className="btn btn-secondary" onClick={() => void test()}>Cek koneksi{num ? ' + kirim pesan uji' : ''}</button></div></Section>
  </div>
}

/** Reset / hapus data uji coba secara massal (Superadmin). Server memeriksa lagi kata konfirmasinya. */
type ResetKind = 'reset_checkin' | 'reset_all' | 'reset_golf_checkin' | 'reset_golf_all'
const RESET: Record<ResetKind, { title: string; word: string; btn: string; body: (n: Counts) => ReactNode }> = {
  reset_checkin: { title: 'Reset semua check-in', word: 'RESET', btn: 'Reset check-in', body: n => <>Menghapus <b>{n.attendance}</b> data kehadiran dan <b>{n.checkin_logs}</b> riwayat check-in, lalu mengembalikan status semua perwakilan menjadi “terdaftar”. Tenant, perwakilan, dan QR tetap ada, jadi QR yang sudah discan bisa discan lagi.</> },
  reset_golf_checkin: { title: 'Reset check-in Golf', word: 'RESET GOLF', btn: 'Reset check-in Golf', body: n => <>Mengosongkan status hadir <b>{n.golf_checked_in}</b> tamu Golf dan menghapus <b>{n.golf_checkin_logs}</b> riwayat check-in Golf (check-in, scan ulang, QR tidak valid, batal hadir). Data tamu, konfirmasi, <b>ukuran jersey</b>, link/QR undangan, dan riwayat distribusi tetap ada, jadi QR yang sudah discan bisa discan lagi.</> },
  reset_golf_all: { title: 'Hapus semua data Golf', word: 'HAPUS GOLF', btn: 'Hapus data Golf', body: n => <>Menghapus <b>{n.golf_guests}</b> tamu Golf (beserta konfirmasi, ukuran jersey, dan status check-in) dan <b>{n.golf_logs}</b> riwayat Golf. <b>Link dan QR undangan Golf yang sudah dibagikan tidak berlaku lagi.</b> Data Tenant Award, akun pengguna, dan log aktivitas tidak terpengaruh.</> },
  reset_all: { title: 'Hapus data tenant (kecuali yang sudah dikirim)', word: 'HAPUS SEMUA', btn: 'Hapus data', body: n => <>Tenant yang undangannya <b>sudah terkirim lewat email atau WhatsApp dipertahankan</b> beserta QR-nya. Tenant lain (dari total <b>{n.tenants}</b>) beserta undangan/QR dan data check-in-nya dihapus, dan penempatan meja dikosongkan (kecuali yang sudah check-in). <b>Meja</b>, akun pengguna, dan pengaturan acara tetap.</> },
}
interface Counts { tenants: number; representatives: number; invitations: number; attendance: number; checkin_logs: number; rep_logs: number; distribution_logs: number; import_logs: number; seating_assignments: number; golf_guests: number; golf_logs: number; golf_checked_in: number; golf_checkin_logs: number }
const RESET_DONE: Record<ResetKind, [string, string]> = {
  reset_checkin: ['Check-in direset', 'Semua tenant kembali berstatus belum check-in.'],
  reset_all: ['Data dihapus', 'Hanya tenant yang undangannya sudah terkirim yang tersisa. Import data tamu dengan centang “Samakan dengan file”.'],
  reset_golf_checkin: ['Check-in Golf direset', 'Semua tamu Golf kembali berstatus belum hadir. Data tamu dan ukuran jersey tetap ada.'],
  reset_golf_all: ['Data Golf dihapus', 'Semua tamu dan riwayat Golf sudah dihapus. Tambahkan tamu lagi lewat import Excel atau link konfirmasi.'],
}
function ResetSection() {
  const ui = useUI(), q = useQuery(() => callFn<Counts>('reset', { action: 'counts' }), [])
  const [kind, setKind] = useState<ResetKind | null>(null), [word, setWord] = useState(''), [busy, setBusy] = useState(false), [err, setErr] = useState('')
  const n: Counts = { tenants: 0, representatives: 0, invitations: 0, attendance: 0, checkin_logs: 0, rep_logs: 0, distribution_logs: 0, import_logs: 0, seating_assignments: 0, golf_guests: 0, golf_logs: 0, golf_checked_in: 0, golf_checkin_logs: 0, ...q.data }
  const close = () => { if (!busy) { setKind(null); setWord(''); setErr('') } }
  const run = async () => {
    if (!kind) return
    setBusy(true); setErr('')
    try { await callFn('reset', { action: kind, confirm: word }); setBusy(false); setKind(null); setWord(''); void ui.success(...RESET_DONE[kind]); void q.reload() }
    catch (e) { setErr((e as Error).message); void ui.error((e as Error).message, 'Gagal'); setBusy(false) }
  }
  const cfg = kind ? RESET[kind] : null
  return <Section title="Reset data uji coba (Superadmin)">
    <div className="space-y-3">
      <p className="text-sm text-slate-600">Bersihkan data percobaan sekaligus, tanpa menghapus satu per satu. Tindakan ini <b>tidak bisa dibatalkan</b> dan dicatat di log aktivitas.</p>
      {q.loading && !q.data ? <p className="flex items-center gap-2 text-sm text-slate-500"><Spinner className="h-4 w-4" /> Menghitung data…</p> : <p className="text-xs text-slate-500">Saat ini: {n.tenants} tenant · {n.attendance} sudah check-in · {n.checkin_logs} riwayat check-in · {n.invitations} undangan · Golf: {n.golf_guests} tamu · {n.golf_checked_in} sudah check-in · {n.golf_checkin_logs} riwayat check-in</p>}
      <div className="pt-1 text-sm font-semibold text-slate-700">Tenant Award</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4"><div className="font-semibold text-amber-900">Reset check-in saja</div><p className="mt-1 text-xs text-amber-800">Semua tenant kembali “belum check-in”. Data tenant dan QR tetap. Cocok setelah uji coba scan.</p>
          <button className="btn btn-secondary mt-3" onClick={() => setKind('reset_checkin')}><RotateCcw size={16} /> Reset check-in</button></div>
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-4"><div className="font-semibold text-rose-900">Hapus data tenant (kecuali yang sudah dikirim)</div><p className="mt-1 text-xs text-rose-800">Menghapus tenant yang undangannya belum terkirim dan mengosongkan meja. Yang sudah dikirim email/WA tetap.</p>
          <button className="btn btn-danger mt-3" onClick={() => setKind('reset_all')}><Trash2 size={16} /> Hapus data</button></div>
      </div>
      <div className="pt-1 text-sm font-semibold text-slate-700">Golf Networking</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-amber-300 bg-amber-50 p-4"><div className="font-semibold text-amber-900">Reset check-in Golf</div><p className="mt-1 text-xs text-amber-800">Semua tamu Golf kembali “belum hadir” dan riwayat check-in Golf dihapus. Data tamu, ukuran jersey, dan QR tetap.</p>
          <button className="btn btn-secondary mt-3" onClick={() => setKind('reset_golf_checkin')}><RotateCcw size={16} /> Reset check-in Golf</button></div>
        <div className="rounded-xl border border-rose-300 bg-rose-50 p-4"><div className="font-semibold text-rose-900">Hapus semua data Golf</div><p className="mt-1 text-xs text-rose-800">Menghapus seluruh tamu Golf dan riwayatnya. Link/QR undangan Golf yang sudah dibagikan tidak berlaku lagi.</p>
          <button className="btn btn-danger mt-3" onClick={() => setKind('reset_golf_all')}><Trash2 size={16} /> Hapus data Golf</button></div>
      </div>
    </div>
    {cfg && <Modal title={cfg.title} onClose={close} persistent={busy} footer={<><button className="btn btn-secondary" disabled={busy} onClick={close}>Batal</button><button className="btn btn-danger" disabled={busy || word.trim().toUpperCase() !== cfg.word} onClick={() => void run()}>{busy && <Spinner className="h-4 w-4" />} {cfg.btn}</button></>}>
      <div className="space-y-3 text-sm text-slate-700">
        <p>{cfg.body(n)}</p>
        {err && <Alert tone="error">{err}</Alert>}
        <Field label={`Ketik ${cfg.word} untuk melanjutkan`} htmlFor="rw"><input id="rw" className="input font-mono" autoComplete="off" autoFocus value={word} onChange={e => setWord(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && word.trim().toUpperCase() === cfg.word && !busy) void run() }} /></Field>
      </div>
    </Modal>}
  </Section>
}

function SystemTab() {
  const { s, save, error } = useSettingsSave(), inf = useQuery(() => callFn<Integ>('integration', undefined, 'GET'), [])
  const [usb, setUsb] = useState<'enter' | 'idle'>('enter')
  useEffect(() => { if (s) setUsb(s.usb_scan_suffix) }, [s])
  return <div className="space-y-4">
    {(error || inf.error) && <Alert tone="error">{error || inf.error}</Alert>}
    <Section title="Scanner USB"><Field label="Akhiran bawaan scanner" htmlFor="us" hint="Bawaan untuk perangkat baru. Petugas dapat mengubahnya per perangkat di halaman Scan QR.">
      <select id="us" className="input max-w-sm" value={usb} onChange={e => setUsb(e.target.value as 'enter' | 'idle')}><option value="enter">Enter (paling umum)</option><option value="idle">Tanpa akhiran (deteksi jeda input)</option></select></Field>
      <div className="mt-3 flex justify-end"><button className="btn btn-primary" onClick={() => void save({ usb_scan_suffix: usb })}>Simpan</button></div></Section>
    <Section title="Konfigurasi server (hanya status)"><ul className="space-y-2 text-sm">
      <li className="flex items-center justify-between"><span><Env>QR_SECRET</Env> — rahasia penurun token QR (jangan diganti setelah undangan dikirim)</span><Status ok={inf.data?.qr_secret} label={inf.data?.qr_secret ? 'Terisi' : 'Kosong'} /></li>
      <li className="flex items-center justify-between"><span><Env>SITE_URL</Env> — alamat dasar untuk tautan undangan</span><Status ok={inf.data?.site_url} label={inf.data?.site_url ? 'Terisi' : 'Memakai alamat otomatis'} /></li>
      <li className="flex items-center justify-between"><span>Email (Gmail SMTP)</span><Status ok={inf.data?.email.configured} label={inf.data?.email.configured ? 'Terkonfigurasi' : 'Belum'} /></li>
      <li className="flex items-center justify-between"><span>WhatsApp (Fonnte)</span><Status ok={inf.data?.whatsapp.configured} label={inf.data?.whatsapp.configured ? 'Terkonfigurasi' : 'Belum'} /></li></ul>
      <p className="mt-3 text-xs text-slate-500">Nilai rahasia hanya diubah di Netlify → Site configuration → Environment variables, lalu deploy ulang. Tidak ditampilkan di aplikasi.</p></Section>
    <ResetSection />
  </div>
}

export default function SettingsPage({ tab }: { tab: Tab }) {
  return <>
    <PageHeader title={TITLE[tab]} subtitle={tab === 'acara' ? 'Informasi ini dipakai pada undangan digital, email, WhatsApp, dan laporan.' : undefined} />
    {tab === 'acara' ? <Section title="Informasi acara"><EventForm /></Section> : tab === 'template' ? <TemplateTab /> : tab === 'email' ? <EmailTab /> : tab === 'whatsapp' ? <WaTab /> : <SystemTab />}
  </>
}
