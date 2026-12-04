import { useEffect, useState } from 'react'
import QRCode from 'qrcode'

const Svg = ({ d, size = 16 }: { d: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const PIN = 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0Zm-8 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z', CHECK = 'M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3'

interface Inv { active: boolean; code: string; company_name: string; contact_name: string | null; position?: string | null; seats?: { table: number; seat: number }[]; checked_in_at: string | null
  event: { event_name: string; google_maps_url: string | null } | null }

/** Rasio halaman undangan resmi (A5) */
const RATIO = '1737 / 2469'
const NAVY = '#03194a'
/** "Table 5 · Seat 1, 2" (beberapa meja dipisah titik koma) */
const seatLine = (l: { table: number; seat: number }[]) => [...new Set(l.map(x => x.table))].map(t => `Table ${t} · Seat ${l.filter(x => x.table === t).map(x => x.seat).join(', ')}`).join('; ')
/** Posisi overlay (persen dari lebar/tinggi halaman A5 = 419.53 x 595.28 pt, diambil dari PDF sumber). */
const OV = {
  ind: { left: 59.71, top: 4.066, width: 27.11 }, sez: { left: 34.92, top: 4.947, width: 20.26 },
  tro2: { left: 42.17, top: 25.58, width: 15.54 }, tro3: { left: 42.17, top: 10.86, width: 15.54 },
}
const Ov = ({ src, p, alt = '' }: { src: string; p: { left: number; top: number; width: number }; alt?: string }) =>
  <img src={src} alt={alt} draggable={false} decoding="async" className="pointer-events-none absolute block h-auto select-none" style={{ left: `${p.left}%`, top: `${p.top}%`, width: `${p.width}%` }} />
/** Halaman resmi: gambar HD dirender dari PDF (teks tetap tajam) + logo & piala resolusi tinggi sebagai lapisan terpisah.
 *  fadeBottom/fadeTop melebur tepi ke warna navy agar sambungan antar halaman mulus. */
const Page = ({ n, alt, eager, fadeBottom, fadeTop, trophy, children }: { n: number; alt: string; eager?: boolean; fadeBottom?: number; fadeTop?: number; trophy?: 2 | 3; children?: React.ReactNode }) =>
  <div className="relative w-full overflow-hidden" style={{ backgroundColor: NAVY, aspectRatio: RATIO, containerType: 'inline-size', contentVisibility: eager ? 'visible' : 'auto', containIntrinsicSize: 'auto 740px' }}>
    <img src={`/brand/pg${n}.webp`} srcSet={`/brand/pg${n}-m.webp 1040w, /brand/pg${n}.webp 1500w`} sizes="(min-width: 520px) 520px, 100vw" alt={alt} width={1500} height={2129}
      loading={eager ? 'eager' : 'lazy'} decoding="async" draggable={false} {...(n === 1 ? { fetchPriority: 'high' as const } : {})}
      className="absolute left-0 top-0 block h-full w-full max-w-none select-none" />
    <Ov src="/brand/logo-sez.webp" p={OV.sez} /><Ov src="/brand/logo-industropolis.webp" p={OV.ind} />
    {trophy && <Ov src="/brand/trophy.webp" p={trophy === 2 ? OV.tro2 : OV.tro3} />}
    {children}
    {/* Penutup tepi: garis 2px berwarna navy di kiri/kanan/atas agar tidak pernah ada garis terang di pinggir halaman */}
    <div className="pointer-events-none absolute inset-0" style={{ boxShadow: `inset 2px 0 0 0 ${NAVY}, inset -2px 0 0 0 ${NAVY}, inset 0 2px 0 0 ${NAVY}` }} aria-hidden="true" />
    {fadeTop ? <div className="pointer-events-none absolute inset-x-0 top-0" style={{ height: `${fadeTop}%`, background: `linear-gradient(to top, rgba(3,25,74,0), ${NAVY})` }} aria-hidden="true" /> : null}
    {fadeBottom ? <div className="pointer-events-none absolute inset-x-0 bottom-0" style={{ height: `${fadeBottom}%`, background: `linear-gradient(to bottom, rgba(3,25,74,0), ${NAVY})` }} aria-hidden="true" /> : null}
  </div>

const Shell = ({ children }: { children: React.ReactNode }) =>
  <div className="min-h-dvh bg-[#020f2e] pb-[calc(var(--badge-h)+env(safe-area-inset-bottom,0px))] text-white"><div className="mx-auto flex w-full max-w-[520px] flex-col bg-[#03194a] sm:my-6">{children}</div></div>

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
    // QR dibuat langsung dari token di alamat (tanpa menunggu server); data tamu dimuat paralel (permintaan sudah dimulai di index.html)
    void QRCode.toDataURL(token, { width: 720, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }).then(setQr).catch(() => {})
    const early = (window as unknown as { __inv?: Promise<Response> }).__inv
    ;(early || fetch(`/.netlify/functions/invitation-public?token=${encodeURIComponent(token)}`)).then(async r => {
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Invitation not found.')
      setD(j)
    }).catch(e => setErr((e as Error).message))
  }, [token])
  useEffect(() => { if (d?.event) document.title = `Invitation · ${d.event.event_name}` }, [d])

  if (err) return <Shell><div className="mx-4 mt-24 rounded-2xl bg-white/95 p-6 text-center text-slate-800"><h1 className="font-display text-xl font-bold">Invitation not found</h1><p className="mt-2 text-sm text-slate-600">Please check your link or contact the committee.</p></div></Shell>
  // Halaman langsung tampil; nama tamu & bagian QR muncul begitu data tiba (tanpa kerangka/animasi loading).
  const guest = d?.contact_name?.trim() || 'Valued Guest', pos = d?.position?.trim() || '', company = d?.company_name.trim() || '', maps = d?.event?.google_maps_url
  return (
    <Shell>
      <Page n={1} alt="Industropolis Batang Tenant Excellence Awards 2026 — Gala Dinner Invitation" eager fadeBottom={6} />

      <Page n={2} alt={d ? `Invitation for ${guest}, ${company}` : 'Invitation'} eager fadeBottom={8} trophy={2}>
        {d && <div className="absolute inset-x-0 flex flex-col items-center px-[7%] text-center" style={{ top: pos ? '14.6%' : '15.2%' }}>
          <h1 className="gold-text font-display font-normal leading-[1.15]" style={{ fontSize: nameSize(guest, pos ? 4.1 : 4.6), overflowWrap: 'anywhere' }}>{guest}</h1>
          {pos && <p className="max-w-full font-display italic leading-[1.25] text-white/85" style={{ fontSize: nameSize(pos, 2.2), overflowWrap: 'anywhere' }}>{pos}</p>}
          <p className="mt-[0.5cqw] max-w-full font-medium leading-[1.25] text-white" style={{ fontSize: companySize(company, !!pos), overflowWrap: 'anywhere', fontFamily: "Bahnschrift, Inter, ui-sans-serif, system-ui, sans-serif" }}>{company}</p>
        </div>}
      </Page>

      <section aria-label="Registration QR code and location" className="px-5 pb-8 pt-1 text-center" style={{ backgroundColor: NAVY }}>
        <div className="gold-rule mb-5" />
        {d && !d.active
          ? <p className="mx-auto max-w-xs rounded-lg bg-amber-50 p-3 text-sm text-amber-900">This invitation is no longer active. Please contact the committee.</p>
          : <>
            <div className="mx-auto w-fit rounded-2xl border-2 border-gold-400 bg-white p-3 shadow-xl">
              {qr ? <img src={qr} alt="Your registration QR code" width={720} height={720} className="block h-[min(76vw,18rem)] w-[min(76vw,18rem)]" /> : <div className="h-[min(76vw,18rem)] w-[min(76vw,18rem)] bg-white" />}
            </div>
            <p className="mt-3 font-mono text-base font-bold tracking-[0.18em] text-gold-300">{d?.code}</p>
            {!!d?.seats?.length && <p className="mx-auto mt-3 w-fit rounded-lg border border-gold-400/60 bg-white/5 px-4 py-2 text-sm text-gold-200">{seatLine(d!.seats!)}</p>}
            <p className="mx-auto mt-2 max-w-xs text-sm leading-relaxed text-white/90">Please present this QR code at the registration desk upon arrival.</p>
            {d?.checked_in_at && <p className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-emerald-100 px-3 py-1 text-xs font-medium text-emerald-700"><Svg d={CHECK} size={14} /> Checked in</p>}
            {maps && <div className="mt-5"><a href={maps} target="_blank" rel="noreferrer noopener" className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gold-400 bg-gold-400/10 px-6 py-2.5 text-sm font-semibold text-gold-200 hover:bg-gold-400/20 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold-300"><Svg d={PIN} /> Open Location</a></div>}
          </>}
        <div className="gold-rule mt-8" />
      </section>
      <Page n={3} alt="Event Programme — Friday, 11 December 2026" fadeTop={5} fadeBottom={3} trophy={3} />

    </Shell>
  )
}
