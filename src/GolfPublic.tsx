import { useEffect, useState } from 'react'
import { downloadGolf, golfPdf } from './lib/golfPdf'

export default function GolfPublic() {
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
