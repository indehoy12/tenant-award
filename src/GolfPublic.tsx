import { useEffect, useState } from 'react'
import { CheckCircle2, XCircle } from 'lucide-react'
import { isEmail, isPhone, normalizePhone, JERSEY_SIZES } from '../shared/codes'
import { downloadGolf, golfPages } from './lib/golfPdf'

/** Formulir konfirmasi publik (pendaftaran mandiri tamu), tampil seperti lembar undangan: bagian atas = undangan asli (logo, judul, tanggal, lokasi, jam registrasi),
 *  isian ditulis di atas latar teal yang sama seperti garis "Guest Name" pada undangan, lalu lapangan golf di bawah. Kolom sama dengan Data Tamu di admin. */
type Choice = 'ikut' | 'tidak'
const TEAL = '#007b82', YELLOW = '#ffdd6b', INK = '#03194a'
const FIELDS = [
  { k: 'name', label: 'Guest Name', required: true, auto: 'name' },
  { k: 'company', label: 'Company / Organization', auto: 'organization' },
  { k: 'position', label: 'Position', auto: 'organization-title' },
  { k: 'wa', label: 'WhatsApp Number', hint: '0812xxxxxxxx', type: 'tel', auto: 'tel' },
  { k: 'email', label: 'Email', hint: 'Your invitation will be sent here', type: 'email', auto: 'email' },
] as const
type FKey = (typeof FIELDS)[number]['k']

function Confirm() {
  const [f, setF] = useState<Record<FKey, string>>({ name: '', company: '', position: '', wa: '', email: '' }), [choice, setChoice] = useState<Choice | null>(null), [jersey, setJersey] = useState('')
  const [err, setErr] = useState(''), [done, setDone] = useState<Choice | null>(null), [busy, setBusy] = useState(false)
  const submit = async () => {
    if (!f.name.trim()) return setErr('Please fill in your full name.')
    if (!choice) return setErr('Please choose whether you will join.')
    if (choice === 'ikut' && !jersey) return setErr('Please select your jersey size.')
    if (f.wa.trim() && !isPhone(normalizePhone(f.wa))) return setErr('Please enter a valid WhatsApp number (e.g. 0812xxxxxxxx).')
    if (f.email.trim() && !isEmail(f.email)) return setErr('Please enter a valid email address.')
    setBusy(true); setErr('')
    try {
      const r = await fetch('/.netlify/functions/golf', { method: 'POST', body: JSON.stringify({ action: 'rsvp', rsvp: choice, ...f, jersey: choice === 'ikut' ? jersey : '' }) })
      const j = await r.json(); if (!r.ok) throw new Error(j.error)
      setDone(choice)
    } catch (e) { setErr((e as Error).message || 'Something went wrong. Please try again.') }
    setBusy(false)
  }
  const first = f.name.trim().split(/\s+/)[0]
  const label = 'block text-[13px] font-semibold text-white'
  return <div className="min-h-screen" style={{ background: TEAL }}>
    <div className="mx-auto max-w-md" style={{ background: TEAL }}>
      {/* Undangan asli, dipotong tepat di bawah kotak "Registration opens at 5:30 AM WIB" */}
      <div role="img" aria-label="IBEX 2026 Executive Golf Networking · Saturday, 12 December 2026 · Semarang Royal Golf" style={{ aspectRatio: '780 / 585', backgroundImage: 'url(/golf/p1.jpg)', backgroundSize: '100% auto', backgroundPosition: 'top center', backgroundRepeat: 'no-repeat', backgroundColor: TEAL }} />

      <div className="px-6 pb-2 pt-1">
        {done ? <div className="py-8 text-center text-white">
          <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full" style={{ background: YELLOW }}>{done === 'ikut' ? <CheckCircle2 size={34} color={INK} /> : <XCircle size={34} color={INK} />}</div>
          <h2 className="text-2xl font-bold">{done === 'ikut' ? `Thank you, ${first}!` : 'Thank you for letting us know'}</h2>
          <p className="mt-3 text-sm leading-relaxed text-white/90">{done === 'ikut' ? 'Your attendance is confirmed. Your official invitation with a personal QR code will be sent by the committee' + (f.email.trim() || f.wa.trim() ? ' via your email / WhatsApp.' : '.') : 'We are sorry you cannot join this time. We hope to see you at the next event.'}</p>
          {done === 'ikut' && <dl className="mx-auto mt-5 max-w-xs rounded border border-white/40 bg-white/10 px-4 py-3 text-left text-sm" aria-label="Your confirmed details">
            <dt className="text-[11px] font-semibold uppercase tracking-wide text-white/70">Your confirmed details</dt>
            {([['Name', f.name.trim()], ['Company', f.company.trim()], ['Position', f.position.trim()], ['Jersey Size', jersey]] as const).filter(([, v]) => v).map(([k, v]) => <dd key={k} className="mt-1.5 flex justify-between gap-3"><span className="text-white/75">{k}</span><b className={k === 'Jersey Size' ? 'rounded px-2' : 'text-right'} style={k === 'Jersey Size' ? { background: YELLOW, color: INK } : undefined}>{v}</b></dd>)}
          </dl>}
          {done === 'ikut' && <div className="mx-auto mt-5 inline-block rounded px-4 py-2 text-sm font-bold" style={{ background: YELLOW, color: INK }}>Registration opens at 5:30 AM WIB</div>}
        </div> : <>
          <h1 className="mb-4 mt-2 text-center text-lg font-bold tracking-wide text-white">Attendance Confirmation</h1>
          <div className="space-y-4">
            {FIELDS.map(x => <div key={x.k}><label className={label} htmlFor={`g-${x.k}`}>{x.label}{'required' in x && <span style={{ color: YELLOW }}> *</span>}</label>
              <input id={`g-${x.k}`} type={'type' in x ? x.type : 'text'} inputMode={x.k === 'wa' ? 'tel' : undefined} autoComplete={x.auto} maxLength={x.k === 'email' ? 80 : x.k === 'wa' ? 20 : 60} placeholder={'hint' in x ? x.hint : undefined}
                className="mt-0.5 w-full border-0 border-b-2 border-white/80 bg-transparent px-0 py-2 text-base text-white placeholder:text-white/45 focus:border-[#ffdd6b] focus:outline-none focus:ring-0"
                value={f[x.k]} onChange={e => setF({ ...f, [x.k]: e.target.value })} /></div>)}
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3" role="radiogroup" aria-label="Will you join?">
            {([['ikut', 'I will join', CheckCircle2], ['tidak', 'I cannot join', XCircle]] as const).map(([v, t, Icon]) => {
              const on = choice === v
              return <button key={v} type="button" role="radio" aria-checked={on} onClick={() => { setChoice(v); setErr('') }}
                className="flex items-center justify-center gap-2 rounded px-3 py-3 text-sm font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                style={on ? { background: YELLOW, color: INK, boxShadow: '0 2px 10px rgba(0,0,0,.25)' } : { background: 'rgba(255,255,255,.12)', color: '#fff', border: '1.5px solid rgba(255,255,255,.7)' }}><Icon size={18} />{t}</button>
            })}
          </div>
          {choice === 'ikut' && <div className="mt-5">
            <div className={label} id="g-jersey-l">Jersey Size<span style={{ color: YELLOW }}> *</span></div>
            <div className="mt-2 grid grid-cols-5 gap-2" role="radiogroup" aria-labelledby="g-jersey-l">
              {JERSEY_SIZES.map(s => { const on = jersey === s
                return <button key={s} type="button" role="radio" aria-checked={on} onClick={() => { setJersey(s); setErr('') }}
                  className="rounded px-2 py-2.5 text-sm font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white"
                  style={on ? { background: YELLOW, color: INK, boxShadow: '0 2px 10px rgba(0,0,0,.25)' } : { background: 'rgba(255,255,255,.12)', color: '#fff', border: '1.5px solid rgba(255,255,255,.7)' }}>{s}</button> })}
            </div>
            <p className="mt-1.5 text-[11px] text-white/70">Your participant jersey will be prepared in this size.</p>
          </div>}
          {err && <p role="alert" className="mt-4 rounded bg-white px-3 py-2 text-sm font-medium text-rose-700">{err}</p>}
          <button className="mt-5 w-full rounded px-4 py-3.5 text-base font-bold shadow-md transition disabled:opacity-60" style={{ background: YELLOW, color: INK }} disabled={busy} onClick={() => void submit()}>
            {busy ? 'Submitting…' : choice === 'tidak' ? 'Send my response' : 'Confirm my attendance'}</button>
          <p className="mt-3 text-center text-[11px] text-white/70">Your details are used only for the IBEX 2026 Executive Golf Networking.</p>
        </>}
      </div>

      {/* Lapangan golf dari undangan, menyatu dengan latar */}
      <div aria-hidden="true" style={{ aspectRatio: '780 / 776', backgroundImage: 'url(/golf/p1.jpg)', backgroundSize: '100% auto', backgroundPosition: 'bottom center', backgroundRepeat: 'no-repeat', WebkitMaskImage: 'linear-gradient(180deg, transparent 0, #000 14%)', maskImage: 'linear-gradient(180deg, transparent 0, #000 14%)' }} />
    </div>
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
