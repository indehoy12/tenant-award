import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { Download, Navigation, CheckCircle2 } from 'lucide-react'
import QRCode from 'qrcode'
import { downloadBlob, slug } from '../lib/utils'
import { Skeleton } from '../components/ui'
import { Logos, Trophy, dateEn, splitTitle, time12 } from '../components/Brand'
import type { ProgrammeItem } from '../lib/types'

interface Inv { active: boolean; code: string; company_name: string; contact_name: string | null; checked_in_at: string | null
  event: { event_name: string; subtitle: string | null; description: string | null; event_date: string | null; start_time: string | null; end_time: string | null; venue_name: string | null; venue_address: string | null
    google_maps_url: string | null; logo_url: string | null; banner_url: string | null; programme: ProgrammeItem[] | null } | null }

const Shell = ({ children }: { children: React.ReactNode }) => <div className="min-h-dvh bg-brand-900 pb-[calc(var(--badge-h)+env(safe-area-inset-bottom,0px))] text-white"><div className="mx-auto max-w-md px-4 pt-6">{children}<img src="/brand/scene.jpg" alt="" className="scene-fade -mx-4 mt-8 block w-[calc(100%+2rem)] max-w-none" /></div></div>

/** Undangan digital milik satu tenant. Tata letak mengikuti undangan resmi (Gala Dinner Invitation), berbahasa Inggris. */
export default function PublicInvitation() {
  const { token = '' } = useParams(), [d, setD] = useState<Inv | null>(null), [err, setErr] = useState(''), [qr, setQr] = useState('')
  useEffect(() => {
    fetch(`/.netlify/functions/invitation-public?token=${encodeURIComponent(token)}`).then(async r => { const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Invitation not found.'); setD(j); setQr(await QRCode.toDataURL(token, { width: 640, margin: 2, errorCorrectionLevel: 'M' })) }).catch(e => setErr((e as Error).message))
  }, [token])
  useEffect(() => { if (d?.event) document.title = `Invitation · ${d.event.event_name}` }, [d])
  if (err) return <Shell><div className="mt-24 rounded-2xl bg-white/95 p-6 text-center text-slate-800"><h1 className="font-display text-xl font-bold">Invitation not found</h1><p className="mt-2 text-sm text-slate-600">Please check your link or contact the committee.</p></div></Shell>
  if (!d) return <Shell><div className="space-y-4 pt-10"><Skeleton className="h-10 !bg-white/10" /><Skeleton className="h-64 !bg-white/10" /><Skeleton className="h-32 !bg-white/10" /></div></Shell>
  const e = d.event, [brand, title] = splitTitle(e?.event_name || 'Tenant Excellence Awards'), prog = e?.programme || []
  const addr = (e?.venue_address || '').split(/\r?\n/).filter(Boolean)
  return (
    <Shell>
      <Logos className="mx-auto w-full" />

      <section className="mt-8 text-center">
        <p className="text-sm">Dear</p>
        <h1 className="gold-text font-display text-3xl leading-tight">{d.contact_name || 'Valued Guest'}</h1>
        <p className="mt-1 text-base">{d.company_name}</p>
        <p className="mt-5 text-sm">We are delighted to invite you to join us for the</p>
        <Trophy className="mx-auto mt-3 h-28 w-28" />
        {brand && <div className="font-display text-xs font-bold uppercase tracking-[0.35em]">{brand}</div>}
        <h2 className="gold-text mx-auto max-w-[19rem] text-balance font-display text-4xl leading-[1.05]">{title}</h2>
        {e?.subtitle && <div className="mt-2 font-display text-xs font-bold uppercase tracking-[0.5em]">{e.subtitle}</div>}
        <div className="gold-rule my-3" />
        {e?.event_date && <p className="font-display text-2xl font-bold">{dateEn(e.event_date)}</p>}
        {e?.start_time && <p className="mt-1 text-sm">Time: {time12(e.start_time)}{e.end_time ? ` – ${time12(e.end_time)}` : ''} WIB</p>}
        <div className="mt-4 space-y-0.5 text-lg leading-snug">{e?.venue_name && <p>{e.venue_name}</p>}{addr.map((l, i) => <p key={i}>{l}</p>)}</div>
        {e?.google_maps_url && <a href={e.google_maps_url} target="_blank" rel="noreferrer noopener" className="mt-4 inline-flex items-center gap-2 rounded-lg border border-gold-400 px-4 py-2 text-sm font-medium text-gold-200 hover:bg-white/10"><Navigation size={16} /> Open in Google Maps</a>}
      </section>

      <section className="mt-8 rounded-2xl border-2 border-gold-400 bg-white p-5 text-center text-slate-800 shadow-2xl" aria-label="Your entry pass">
        <p className="font-display text-xs font-bold uppercase tracking-[0.35em] text-brand-900">Your Entry Pass</p>
        {!d.active ? <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">This invitation is no longer active. Please contact the committee.</p> : <>
          {qr ? <img src={qr} alt="Your QR code" className="mx-auto mt-3 h-56 w-56" /> : <Skeleton className="mx-auto mt-3 h-56 w-56" />}
          <p className="mt-1 font-mono text-lg font-bold tracking-wider text-brand-900">{d.code}</p>
          <p className="text-xs text-slate-500">Please present this QR code at the registration desk.</p>
          <button className="btn btn-secondary btn-sm mt-3" onClick={async () => downloadBlob(await (await fetch(qr)).blob(), `QR-${d.code}-${slug(d.company_name)}.png`)}><Download size={14} /> Download QR (PNG)</button>
          {d.checked_in_at && <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-700"><CheckCircle2 size={14} /> Checked in</p>}</>}
      </section>

      {prog.length > 0 && <section className="mt-10" aria-label="Event programme">
        <div className="text-center"><p className="font-display text-xs font-bold uppercase tracking-[0.35em]">{brand || e?.event_name}</p><h3 className="gold-text font-display text-3xl">Event Programme</h3>
          {e?.event_date && <p className="mt-1 font-display text-xl font-bold">{dateEn(e.event_date)}</p>}<p className="text-sm italic">All times in WIB</p><div className="gold-rule my-3" /></div>
        <ul className="divide-y divide-gold-500/60 border-y border-gold-500/60">{prog.map((p, i) => (
          <li key={i} className={`flex gap-4 py-3 ${p.highlight ? 'my-2 rounded-2xl border border-gold-400 bg-white/5 px-3 shadow-[0_0_18px_rgba(223,176,74,.25)]' : ''}`}>
            <div className="w-28 shrink-0 font-display text-base font-bold text-gold-300">{p.time}</div>
            <div className="border-l border-white/60 pl-4"><div className={`font-semibold ${p.highlight ? 'text-gold-300' : ''}`}>{p.title}</div>{p.desc && <div className="text-sm text-white/80">{p.desc}</div>}</div></li>))}</ul>
      </section>}
      <p className="mt-10 pb-2 text-center text-xs text-white/50">Created by Sumber Rejeki Tech</p>
    </Shell>
  )
}
