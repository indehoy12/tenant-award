import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

const Svg = ({ d, size = 16 }: { d: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const PIN = 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Zm-8 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', CHECK = 'M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3'

interface Inv { active: boolean; code: string; company_name: string; contact_name: string | null; position?: string | null; checked_in_at: string | null
  event: { event_name: string; google_maps_url: string | null } | null }

/** Rasio halaman undangan resmi (A5) */
const RATIO = '1159 / 1647'
const Page = ({ n, alt, eager, children }: { n: number; alt: string; eager?: boolean; children?: React.ReactNode }) =>
  <div className="relative w-full overflow-hidden bg-brand-900" style={{ aspectRatio: RATIO, containerType: 'inline-size', contentVisibility: eager ? 'visible' : 'auto', containIntrinsicSize: 'auto 740px' }}>
    <img src={`/brand/inv-${n}-w.jpg`} alt={alt} width={900} height={1279} loading={eager ? 'eager' : 'lazy'} decoding="async" draggable={false} {...(n === 1 ? { fetchPriority: 'high' as const } : {})}
      className="absolute left-0 top-0 block h-full w-full max-w-none select-none" style={{ transform: 'scale(1.012)', transformOrigin: 'center' }} />
    {children}
  </div>

const Shell = ({ children }: { children: React.ReactNode }) =>
  <div className="min-h-dvh bg-[#020f2e] pb-[calc(var(--badge-h)+env(safe-area-inset-bottom,0px))] text-white"><div className="mx-auto flex w-full max-w-[520px] flex-col sm:py-6">{children}</div></div>

/** Ukuran huruf nama (satuan cqw = % lebar halaman) menyesuaikan panjang teks agar tidak terpotong / bertabrakan. */
const nameSize = (s: string, base = 4.6) => `${Math.max(2.5, Math.min(base, base * 17 / Math.max(s.length, 1)))}cqw`
const companySize = (s: string, tight: boolean) => `${(s.length > 46 ? 1.9 : s.length > 32 ? 2.2 : 2.6) - (tight ? 0.2 : 0)}cqw`

/**
 * Undangan digital resmi: tiga halaman PDF asli (cover, undangan personal, rundown) + area QR Code & Open Location.
 * Hanya nama tamu dan nama perusahaan yang dipersonalisasi. Tanpa RSVP, tanpa tombol tambahan.
 */
export default function PublicInvitation({ token }: { token: string }) {
  const [d, setD] = useState<Inv | null>(null), [err, setErr] = useState(''), [qr, setQr] = useState('')
  useEffect(() => {
    fetch(`/.netlify/functions/invitation-public?token=${encodeURIComponent(token)}`).then(async r => {
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Invitation not found.')
      setD(j); setQr(await QRCode.toDataURL(token, { width: 720, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }))
    }).catch(e => setErr((e as Error).message))
  }, [token])
  useEffect(() => { if (d?.event) document.title = `Invitation · ${d.event.event_name}` }, [d])

  if (err) return <Shell><div className="mx-4 mt-24 rounded-2xl bg-white/95 p-6 text-center text-slate-800"><h1 className="font-display text-xl font-bold">Invitation not found</h1><p className="mt-2 text-sm text-slate-600">Please check your link or contact the committee.</p></div></Shell>
  if (!d) return <Shell><div style={{ aspectRatio: RATIO }} className="bg-white/5" aria-busy="true" aria-label="Loading invitation" /></Shell>

  const guest = d.contact_name?.trim() || 'Valued Guest', pos = d.position?.trim() || '', company = d.company_name.trim(), maps = d.event?.google_maps_url
  return (
    <Shell>
      <Page n={1} alt="Industropolis Batang Tenant Excellence Awards 2026 — Gala Dinner Invitation" eager />
      <div className="h-2 shrink-0" aria-hidden="true" />

      <Page n={2} alt={`Invitation for ${guest}, ${company}`} eager>
        <div className="absolute inset-x-0 flex flex-col items-center px-[7%] text-center" style={{ top: pos ? '14.6%' : '15.2%' }}>
          <h1 className="gold-text font-display font-normal leading-[1.15]" style={{ fontSize: nameSize(guest, pos ? 4.1 : 4.6), overflowWrap: 'anywhere' }}>{guest}</h1>
          {pos && <p className="max-w-full font-display italic leading-[1.25] text-white/85" style={{ fontSize: nameSize(pos, 2.2), overflowWrap: 'anywhere' }}>{pos}</p>}
          <p className="mt-[0.5cqw] max-w-full font-medium leading-[1.25] text-white" style={{ fontSize: companySize(company, !!pos), overflowWrap: 'anywhere', fontFamily: "Bahnschrift, Inter, ui-sans-serif, system-ui, sans-serif" }}>{company}</p>
        </div>
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[7%]" style={{ background: 'linear-gradient(to bottom, rgba(3,25,74,0), #03194a)' }} aria-hidden="true" />
      </Page>

      <section aria-label="Registration QR code and location" className="bg-brand-900 px-5 pb-9 pt-2 text-center">
        <div className="gold-rule mb-5" />
        {!d.active
          ? <p className="mx-auto max-w-xs rounded-lg bg-amber-50 p-3 text-sm text-amber-900">This invitation is no longer active. Please contact the committee.</p>
          : <>
            <div className="mx-auto w-fit rounded-2xl border-2 border-gold-400 bg-white p-3 shadow-xl">
              {qr ? <img src={qr} alt="Your registration QR code" width={720} height={720} className="block h-[min(64vw,15rem)] w-[min(64vw,15rem)]" /> : <div className="h-60 w-60 bg-slate-200" />}
            </div>
            <p className="mt-3 font-mono text-base font-bold tracking-[0.18em] text-gold-300">{d.code}</p>
            <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-white/90">Please present this QR code at the registration desk upon arrival.</p>
            {d.checked_in_at && <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-700"><Svg d={CHECK} size={14} /> Checked in</p>}
            {maps && <div className="mt-5"><a href={maps} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gold-400 bg-gold-400/10 px-6 py-2.5 text-sm font-semibold text-gold-200 transition hover:bg-gold-400/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-300"><Svg d={PIN} /> Open Location</a></div>}
          </>}
      </section>
      <Page n={3} alt="Event Programme — Friday, 11 December 2026" />

    </Shell>
  )
}
