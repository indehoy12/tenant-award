import { useEffect, useState } from 'react'
import { CalendarDays, CheckCircle2, Clock, MapPin, XCircle } from 'lucide-react'
import { isEmail, isPhone, normalizePhone } from '../shared/codes'
import { downloadGolf, golfPages } from './lib/golfPdf'

/** Formulir konfirmasi publik (pendaftaran mandiri tamu). Kolom sama dengan Data Tamu di admin: nama, perusahaan, jabatan, WhatsApp, email.
 *  Tampilan mengikuti lembar undangan: latar teal, judul IBEX, aksen emas. */
type Choice = 'ikut' | 'tidak'
const TEAL = '#007880', DEEP = '#00525c', GOLD = '#d9a94a'
const FIELDS = [
  { k: 'name', label: 'Full name', required: true, auto: 'name' },
  { k: 'company', label: 'Company / organization', auto: 'organization' },
  { k: 'position', label: 'Position', auto: 'organization-title' },
  { k: 'wa', label: 'WhatsApp number', hint: 'e.g. 0812xxxxxxxx', type: 'tel', auto: 'tel' },
  { k: 'email', label: 'Email', hint: 'Your invitation will be sent here', type: 'email', auto: 'email' },
] as const
type FKey = (typeof FIELDS)[number]['k']

function Confirm() {
  const [f, setF] = useState<Record<FKey, string>>({ name: '', company: '', position: '', wa: '', email: '' }), [choice, setChoice] = useState<Choice | null>(null)
  const [err, setErr] = useState(''), [done, setDone] = useState<Choice | null>(null), [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!f.name.trim()) return setErr('Please fill in your full name.')
    if (!choice) return setErr('Please choose whether you will join.')
    if (f.wa.trim() && !isPhone(normalizePhone(f.wa))) return setErr('Please enter a valid WhatsApp number (e.g. 0812xxxxxxxx).')
    if (f.email.trim() && !isEmail(f.email)) return setErr('Please enter a valid email address.')
    setBusy(true); setErr('')
    try {
      const r = await fetch('/.netlify/functions/golf', { method: 'POST', body: JSON.stringify({ action: 'rsvp', rsvp: choice, ...f }) })
      const j = await r.json(); if (!r.ok) throw new Error(j.error)
      setDone(choice)
    } catch (e) { setErr((e as Error).message || 'Something went wrong. Please try again.') }
    setBusy(false)
  }
  const first = f.name.trim().split(/\s+/)[0]
  return <div className="min-h-screen" style={{ background: `linear-gradient(180deg, ${TEAL} 0%, ${DEEP} 100%)` }}>
    <div className="mx-auto max-w-md px-4 pb-0 pt-5">
      {/* Kepala undangan: potongan atas lembar undangan (logo + judul) */}
      <div className="overflow-hidden rounded-2xl shadow-xl ring-1 ring-white/20">
        <div role="img" aria-label="IBEX 2026 Executive Golf Networking" style={{ aspectRatio: '780 / 395', backgroundImage: 'url(/golf/p1.jpg)', backgroundSize: '100% auto', backgroundPosition: 'top center', backgroundRepeat: 'no-repeat', backgroundColor: TEAL }} />
      </div>
      <div className="mt-3 grid grid-cols-1 gap-2 text-sm text-white sm:grid-cols-1">
        {[[CalendarDays, 'Saturday, 12 December 2026'], [MapPin, 'Semarang Royal Golf · Kec. Banyumanik, Semarang'], [Clock, 'Registration opens at 5:30 AM WIB']].map(([Icon, t], i) => { const I = Icon as typeof Clock; return <div key={i} className="flex items-center gap-2.5 rounded-xl bg-white/10 px-3.5 py-2 backdrop-blur-sm"><I size={16} style={{ color: GOLD }} className="shrink-0" /><span>{t as string}</span></div> })}
      </div>

      <div className="mt-4 rounded-2xl bg-white p-5 shadow-xl">
        {done ? <div className="py-6 text-center">
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full" style={{ background: done === 'ikut' ? '#dcfce7' : '#f1f5f9' }}>{done === 'ikut' ? <CheckCircle2 size={30} className="text-emerald-600" /> : <XCircle size={30} className="text-slate-500" />}</div>
          <h2 className="text-lg font-semibold text-slate-900">{done === 'ikut' ? `Thank you, ${first}!` : 'Thank you for letting us know'}</h2>
          <p className="mt-2 text-sm text-slate-600">{done === 'ikut' ? 'Your attendance is confirmed. Your official invitation with a personal QR code will be sent by the committee' + (f.email.trim() || f.wa.trim() ? ' via your email / WhatsApp.' : '.') : 'We are sorry you cannot join this time. We hope to see you at the next event.'}</p>
          {done === 'ikut' && <p className="mt-3 rounded-lg px-3 py-2 text-xs" style={{ background: '#fbf0d0', color: '#85601c' }}>Please present your QR code at the registration desk on 12 December, from 5:30 AM WIB.</p>}
        </div> : <>
          <h1 className="text-center text-base font-semibold text-slate-900">Attendance Confirmation</h1>
          <p className="mb-4 mt-1 text-center text-xs text-slate-500">Executive Golf Networking · please confirm your attendance</p>
          <div className="mb-4 grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="Will you join?">
            {([['ikut', 'I will join', 'Count me in', CheckCircle2], ['tidak', 'I cannot join', 'Unable to attend', XCircle]] as const).map(([v, t, sub, Icon]) => {
              const on = choice === v
              return <button key={v} type="button" role="radio" aria-checked={on} onClick={() => { setChoice(v); setErr('') }}
                className="rounded-xl border-2 px-3 py-3 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                style={on ? { borderColor: v === 'ikut' ? TEAL : '#64748b', background: v === 'ikut' ? '#e6f4f4' : '#f1f5f9' } : { borderColor: '#e2e8f0' }}>
                <Icon size={20} style={{ color: on ? (v === 'ikut' ? TEAL : '#475569') : '#94a3b8' }} /><div className="mt-1 text-sm font-semibold text-slate-900">{t}</div><div className="text-xs text-slate-500">{sub}</div></button>
            })}
          </div>
          <div className="space-y-3">
            {FIELDS.map(x => <div key={x.k}><label className="label" htmlFor={`g-${x.k}`}>{x.label}{'required' in x && <span className="text-rose-500"> *</span>}</label>
              <input id={`g-${x.k}`} className="input" type={'type' in x ? x.type : 'text'} inputMode={x.k === 'wa' ? 'tel' : undefined} autoComplete={x.auto} maxLength={x.k === 'email' ? 80 : x.k === 'wa' ? 20 : 60} placeholder={'hint' in x ? x.hint : undefined}
                value={f[x.k]} onChange={e => setF({ ...f, [x.k]: e.target.value })} /></div>)}
          </div>
          {err && <p role="alert" className="mt-3 rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">{err}</p>}
          <button className="mt-4 w-full rounded-xl px-4 py-3 text-sm font-semibold shadow-sm transition disabled:opacity-60" style={{ background: GOLD, color: '#03194a' }} disabled={busy} onClick={() => void submit()}>
            {busy ? 'Submitting…' : choice === 'tidak' ? 'Send my response' : 'Confirm my attendance'}</button>
          <p className="mt-3 text-center text-[11px] text-slate-400">Your details are used only for the IBEX 2026 Executive Golf Networking.</p>
        </>}
      </div>
    </div>
    {/* Hiasan kaki halaman: potongan bawah lembar undangan (lapangan golf) */}
    <div aria-hidden="true" className="mt-6 h-40" style={{ backgroundImage: `linear-gradient(180deg, ${DEEP} 0%, rgba(0,82,92,0) 45%), url(/golf/p1.jpg)`, backgroundSize: '100% 100%, cover', backgroundPosition: 'center, bottom center' }} />
  </div>
}

export default function GolfPublic() {
  return location.pathname.split('/')[2] === 'konfirmasi' ? <Confirm /> : <Invitation />
}

/** Tautan tamu: langsung menampilkan lembar undangan (tanpa judul/teks tambahan). Unduh PDF tersedia kecil di bawah. */
function Invitation() {
  const key = decodeURIComponent(location.pathname.split('/')[2] || '')
  const [name, setName] = useState(''), [pages, setPages] = useState<string[]>([]), [err, setErr] = useState('')
  useEffect(() => { void (async () => {
    try {
      const j = await (await fetch(`/.netlify/functions/golf?id=${encodeURIComponent(key)}`)).json()
      if (!j.name) throw new Error(j.error)
      setName(j.name); setPages(await golfPages(key, j.name))
    } catch (e) { setErr((e as Error).message || 'Gagal memuat undangan.') }
  })() }, [key])
  if (!pages.length) return <p className="p-8 text-center text-slate-600">{err || 'Loading…'}</p>
  return <div className="mx-auto max-w-md space-y-2 p-2 sm:p-4">
    {pages.map((src, i) => <img key={i} src={src} alt={i === 0 ? `Invitation for ${name}` : i === 1 ? 'Registration QR code' : 'Event programme'} className="block w-full rounded-lg shadow-sm" />)}
    <button className="btn btn-secondary w-full" onClick={() => void downloadGolf(key, name)}>Download invitation (PDF)</button>
  </div>
}
