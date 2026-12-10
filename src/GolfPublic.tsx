import { useEffect, useState } from 'react'
import { downloadGolf, golfPdf } from './lib/golfPdf'

function Confirm() {
  const [name, setName] = useState(''), [company, setCompany] = useState(''), [msg, setMsg] = useState(''), [done, setDone] = useState(false), [busy, setBusy] = useState(false)
  const send = async (rsvp: 'ikut' | 'tidak') => {
    if (!name.trim()) return setMsg('Please fill in your name.')
    setBusy(true)
    try {
      const r = await fetch('/.netlify/functions/golf', { method: 'POST', body: JSON.stringify({ action: 'rsvp', name, company, rsvp }) })
      const j = await r.json(); if (!r.ok) throw new Error(j.error)
      setDone(true); setMsg(rsvp === 'ikut' ? 'Thank you. Your official invitation will be sent by the committee.' : 'Thank you for letting us know.')
    } catch (e) { setMsg((e as Error).message) }
    setBusy(false)
  }
  return <div className="mx-auto max-w-md space-y-3 p-4 text-center">
    <h1 className="text-lg font-semibold">IBEX 2026 Executive Golf Networking<br />Attendance Confirmation</h1>
    <p>Saturday, 12 December 2026 · Semarang Royal Golf<br />Registration 5:30 AM WIB</p>
    {!done && <>
      <input className="input w-full" placeholder="Full name" maxLength={40} value={name} onChange={e => setName(e.target.value)} />
      <input className="input w-full" placeholder="Company / division (optional)" maxLength={60} value={company} onChange={e => setCompany(e.target.value)} />
      <button className="btn btn-primary w-full" disabled={busy} onClick={() => void send('ikut')}>I will join</button>
      <button className="w-full underline" disabled={busy} onClick={() => void send('tidak')}>I cannot join</button>
    </>}
    {msg && <p className="font-semibold">{msg}</p>}
  </div>
}

export default function GolfPublic() {
  return location.pathname.split('/')[2] === 'konfirmasi' ? <Confirm /> : <Invitation />
}

function Invitation() {
  const id = location.pathname.split('/')[2]
  const [name, setName] = useState(''), [url, setUrl] = useState(''), [err, setErr] = useState('')
  useEffect(() => { void (async () => {
    try {
      const j = await (await fetch(`/.netlify/functions/golf?id=${id}`)).json()
      if (!j.name) throw new Error(j.error)
      setName(j.name); setUrl(URL.createObjectURL(await golfPdf(id, j.name)))
    } catch (e) { setErr((e as Error).message || 'Gagal memuat undangan.') }
  })() }, [id])
  if (!name) return <p className="p-8 text-center">{err || 'Loading…'}</p>
  return <div className="mx-auto max-w-md space-y-3 p-4 text-center">
    <h1 className="text-lg font-semibold">Executive Golf Networking<br />Dear {name}</h1>
    <p>Saturday, 12 December 2026 · Semarang Royal Golf<br />Registration opens at 5:30 AM WIB</p>
    <button className="btn btn-primary w-full" disabled={!url} onClick={() => void downloadGolf(id, name)}>Download invitation (PDF + QR)</button>
    <img src="/golf/p2.jpg" alt="Event programme" className="w-full rounded" />
  </div>
}
