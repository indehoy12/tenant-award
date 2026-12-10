import { useCallback, useEffect, useRef, useState } from 'react'
import jsQR from 'jsqr'
import { callFn } from '../lib/api'
import { useAuth } from '../lib/auth'
import { downloadGolf } from '../lib/golfPdf'

interface Guest { id: string; name: string; checked_in_at: string | null }

export default function Golf() {
  const admin = useAuth().role !== 'petugas'
  const [list, setList] = useState<Guest[]>([]), [names, setNames] = useState(''), [q, setQ] = useState('')
  const [code, setCode] = useState(''), [msg, setMsg] = useState(''), [cam, setCam] = useState(false)
  const video = useRef<HTMLVideoElement>(null), busy = useRef(false), last = useRef({ raw: '', at: 0 })
  const run = async (f: () => Promise<unknown>) => { try { await f() } catch (e) { setMsg((e as Error).message) } }
  const load = useCallback(() => run(async () => setList((await callFn('golf', { action: 'list' })).guests)), [])
  useEffect(() => { void load(); const t = setInterval(() => void load(), 20000); return () => clearInterval(t) }, [load])
  const checkin = useCallback(async (raw: string) => {
    if (busy.current) return
    busy.current = true
    await run(async () => {
      const r = await callFn('golf', { action: 'checkin', id: raw.trim().split('/').pop() })
      setMsg(r.already ? `⚠️ ${r.name} SUDAH check-in (${new Date(r.already).toLocaleTimeString('id-ID')})` : `✅ ${r.name} berhasil check-in`)
      await load()
    })
    setTimeout(() => { busy.current = false }, 2500)
  }, [load])
  useEffect(() => {
    if (!cam) return
    let stream: MediaStream | undefined, timer = 0, off = false
    const cv = document.createElement('canvas')
    void run(async () => {
      stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
      const v = video.current
      if (off || !v) { stream.getTracks().forEach(t => t.stop()); return }
      v.srcObject = stream; await v.play()
      timer = window.setInterval(() => {
        if (!v.videoWidth) return
        cv.width = v.videoWidth; cv.height = v.videoHeight
        const x = cv.getContext('2d', { willReadFrequently: true })!; x.drawImage(v, 0, 0)
        const hit = jsQR(x.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height)
        if (!hit?.data) return
        const now = Date.now()
        if (hit.data === last.current.raw && now - last.current.at < 5000) { last.current.at = now; return }
        if (busy.current) return   // tamu berikutnya dibaca lagi pada frame setelah proses selesai
        last.current = { raw: hit.data, at: now }
        void checkin(hit.data)
      }, 250)
    })
    return () => { off = true; clearInterval(timer); stream?.getTracks().forEach(t => t.stop()) }
  }, [cam, checkin])
  const link = (g: Guest) => `${location.origin}/golf/${g.id}`
  return <div className="space-y-4">
    <h1 className="text-xl font-semibold">Golf Networking · 12 Des 2026</h1>
    <p>Hadir {list.filter(g => g.checked_in_at).length} / {list.length} tamu</p>
    <div className="card space-y-2 p-4">
      <button className="btn btn-primary" onClick={() => setCam(!cam)}>{cam ? 'Tutup kamera' : 'Scan QR (kamera)'}</button>
      {cam && <video ref={video} muted playsInline className="w-full max-w-sm rounded" />}
      <input autoFocus className="input w-full" placeholder="Scanner USB: arahkan kursor di sini, lalu scan" value={code} onChange={e => setCode(e.target.value)}
        onKeyDown={e => { if (e.key === 'Enter' && code) { void checkin(code); setCode('') } }} />
      {msg && <p className="font-semibold">{msg}</p>}
    </div>
    {admin && <div className="card space-y-2 p-4">
      <textarea className="input w-full" rows={4} placeholder="Tambah tamu: satu nama per baris (bisa tempel dari Excel)" value={names} onChange={e => setNames(e.target.value)} />
      <button className="btn btn-primary" disabled={!names.trim()} onClick={() => run(async () => { const r = await callFn('golf', { action: 'add', names: names.split('\n') }); setNames(''); setMsg(`${r.added} tamu ditambahkan${r.skipped ? `, ${r.skipped} nama ganda dilewati` : ''}`); await load() })}>Tambah</button>
    </div>}
    <input className="input w-full" placeholder="Cari nama" value={q} onChange={e => setQ(e.target.value)} />
    <ul className="card divide-y">{list.filter(g => g.name.toLowerCase().includes(q.toLowerCase())).map(g =>
      <li key={g.id} className="flex flex-wrap items-center gap-3 p-3 text-sm">
        <span className="flex-1 font-medium">{g.name}</span>
        {g.checked_in_at ? <span>✅ Hadir</span> : <button className="underline" onClick={() => confirm(`Check-in ${g.name}?`) && void checkin(g.id)}>Check-in</button>}
        {admin && <>
          {g.checked_in_at && <button className="underline" onClick={() => confirm(`Batalkan check-in ${g.name}?`) && void run(async () => { await callFn('golf', { action: 'uncheck', id: g.id }); await load() })}>Batal hadir</button>}
          <button className="underline" onClick={() => { const name = prompt('Nama baru', g.name); if (name?.trim()) void run(async () => { await callFn('golf', { action: 'rename', id: g.id, name }); await load() }) }}>Ubah nama</button>
          <button className="underline" onClick={() => run(() => downloadGolf(g.id, g.name))}>PDF</button>
          <button className="underline" onClick={() => run(async () => { await navigator.clipboard.writeText(link(g)); setMsg('Link disalin') })}>Salin link</button>
          <a className="underline" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`Dear ${g.name}, you are invited to IBEX 2026 Executive Golf Networking: ${link(g)}`)}`}>WA</a>
          <button className="text-red-600" onClick={() => confirm(`Hapus ${g.name}?`) && void run(async () => { await callFn('golf', { action: 'delete', id: g.id }); await load() })}>Hapus</button>
        </>}
      </li>)}</ul>
  </div>
}
