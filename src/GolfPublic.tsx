import { useEffect, useState } from 'react'
import { downloadGolf, golfPages } from './lib/golfPdf'

/** Formulir konfirmasi publik. Kolom sama dengan Data Tamu di admin: nama, perusahaan, jabatan, WhatsApp, email. */
function Confirm() {
  const [f, setF] = useState({ name: '', company: '', position: '', wa: '', email: '' }), [msg, setMsg] = useState(''), [done, setDone] = useState(false), [busy, setBusy] = useState(false)
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value })
  const send = async (rsvp: 'ikut' | 'tidak') => {
    if (!f.name.trim()) return setMsg('Please fill in your full name.')
    setBusy(true); setMsg('')
    try {
      const r = await fetch('/.netlify/functions/golf', { method: 'POST', body: JSON.stringify({ action: 'rsvp', rsvp, ...f }) })
      const j = await r.json(); if (!r.ok) throw new Error(j.error)
      setDone(true); setMsg(rsvp === 'ikut' ? 'Thank you. Your official invitation will be sent by the committee.' : 'Thank you for letting us know.')
    } catch (e) { setMsg((e as Error).message) }
    setBusy(false)
  }
  return <div className="mx-auto max-w-md space-y-3 p-4">
    <div className="text-center"><h1 className="text-lg font-semibold">IBEX 2026 Executive Golf Networking<br />Attendance Confirmation</h1>
      <p className="mt-1 text-sm text-slate-600">Saturday, 12 December 2026 · Semarang Royal Golf<br />Registration 5:30 AM WIB</p></div>
    {!done && <div className="card space-y-3 p-4">
      <div><label className="label" htmlFor="n">Full name <span className="text-rose-500">*</span></label><input id="n" className="input" maxLength={60} value={f.name} onChange={set('name')} /></div>
      <div><label className="label" htmlFor="c">Company / organization</label><input id="c" className="input" maxLength={60} value={f.company} onChange={set('company')} /></div>
      <div><label className="label" htmlFor="p">Position</label><input id="p" className="input" maxLength={60} value={f.position} onChange={set('position')} /></div>
      <div><label className="label" htmlFor="w">WhatsApp number</label><input id="w" className="input" inputMode="tel" maxLength={20} placeholder="0812xxxxxxxx" value={f.wa} onChange={set('wa')} /></div>
      <div><label className="label" htmlFor="e">Email</label><input id="e" className="input" type="email" maxLength={80} value={f.email} onChange={set('email')} /></div>
      <button className="btn btn-primary w-full" disabled={busy} onClick={() => void send('ikut')}>I will join</button>
      <button className="btn btn-secondary w-full" disabled={busy} onClick={() => void send('tidak')}>I cannot join</button>
    </div>}
    {msg && <p className={`text-center font-semibold ${done ? 'text-emerald-700' : 'text-rose-600'}`}>{msg}</p>}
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
