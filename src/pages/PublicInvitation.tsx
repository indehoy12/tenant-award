import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { seatLines } from '../lib/seatLabel'
import { brand } from '../lib/brand'

const Svg = ({ d, size = 16 }: { d: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
const CHECK = 'M22 11.1V12a10 10 0 1 1-5.9-9.1M22 4 12 14l-3-3'

interface Inv { active: boolean; code: string; qr_token?: string; company_name: string; contact_name: string | null; position?: string | null; seats?: { table: number; seat: number }[]; checked_in_at: string | null
  event: { event_name: string; google_maps_url: string | null } | null }

/** Rasio halaman undangan resmi (A5) */
const RATIO = '1737 / 2469'
const NAVY = '#03194a'
/** Logo resolusi penuh (file sumber, lossless) digambar TERPISAH di atas gambar halaman, sehingga tetap tajam saat di-zoom dan tidak ikut terkompresi.
 *  Posisi & ukuran = kotak logo pada PDF (persen halaman); dibuat oleh scripts/upgrade-logos.py. */
const LOGO_BOX = [
  { src: brand('logo-danantara.webp'), left: 13.086, top: 5.297, width: 17.033, w: 2043, h: 487, alt: 'Danantara Indonesia' },
  { src: brand('logo-sez.webp'), left: 34.949, top: 4.929, width: 20.203, w: 2113, h: 534, alt: 'Indonesia SEZ' },
  { src: brand('logo-industropolis.webp'), left: 61.569, top: 4.906, width: 23.383, w: 2133, h: 503, alt: 'Industropolis Batang' },
]
/** Halaman resmi: gambar HD dirender langsung dari PDF (teks vektor tetap tajam, logo & piala resolusi tinggi sudah menyatu). Tiap halaman berdiri sendiri seperti di PDF. */
const Page = ({ n, alt, eager, children }: { n: number | 'qr'; alt: string; eager?: boolean; children?: React.ReactNode }) =>
  <div className="relative w-full overflow-hidden shadow-[0_6px_24px_rgba(0,0,0,.45)]" style={{ backgroundColor: NAVY, aspectRatio: RATIO, containerType: 'inline-size', contentVisibility: eager ? 'visible' : 'auto', containIntrinsicSize: 'auto 740px' }}>
    <img src={brand(`pg${n}.webp`)} srcSet={`${brand(`pg${n}-m.webp`)} 1200w, ${brand(`pg${n}.webp`)} 1800w`} sizes="(min-width: 520px) 520px, 100vw" alt={alt} width={1800} height={2555}
      loading={eager ? 'eager' : 'lazy'} decoding="async" draggable={false} {...(n === 1 ? { fetchPriority: 'high' as const } : {})}
      className="absolute left-0 top-0 block h-full w-full max-w-none select-none" />
    {LOGO_BOX.map(l => <img key={l.src} src={l.src} alt={l.alt} width={l.w} height={l.h} decoding="async" draggable={false} className="pointer-events-none absolute block h-auto max-w-none select-none" style={{ left: `${l.left}%`, top: `${l.top}%`, width: `${l.width}%` }} />)}
    {children}
    <div className="pointer-events-none absolute inset-0" style={{ boxShadow: `inset 2px 0 0 0 ${NAVY}, inset -2px 0 0 0 ${NAVY}, inset 0 2px 0 0 ${NAVY}` }} aria-hidden="true" />
  </div>

const Shell = ({ children }: { children: React.ReactNode }) =>
  <div className="min-h-dvh bg-[#020f2e] pb-[calc(var(--badge-h)+env(safe-area-inset-bottom,0px))] text-white"><div className="mx-auto flex w-full max-w-[520px] flex-col gap-3 py-3 sm:my-3 sm:gap-4">{children}</div></div>

/** Ukuran huruf nama (satuan cqw = % lebar halaman) menyesuaikan panjang teks agar tidak terpotong / bertabrakan. */
const nameSize = (s: string, base = 4.6) => `${Math.max(2.5, Math.min(base, base * 17 / Math.max(s.length, 1)))}cqw`
const companySize = (s: string, tight: boolean) => `${(s.length > 46 ? 1.9 : s.length > 32 ? 2.2 : 2.6) - (tight ? 0.2 : 0)}cqw`

/** Halaman QR: meniru halaman 3 PDF (A5 = 419.53 x 595.28 pt). Posisi vertikal = pt / 595.28 (%), ukuran = pt / 4.1953 (cqw), sama dengan PDF. */
const T = (pt: number) => `${pt / 595.276 * 100}%`, C = (pt: number) => `${pt / 4.19528}cqw`
const GOLD = '#d9a94a', GOLD_TXT = '#f5e0a3', BTN_BG = '#142957', SANS = "Helvetica, Arial, 'Helvetica Neue', ui-sans-serif, system-ui, sans-serif"
const QrPage = ({ d, qr, maps }: { d: Inv | null; qr: string; maps?: string | null }) => {
  const rows = seatLines(d?.seats), off = d && !d.active
  return (
    <Page n="qr" alt="">
      <div className="absolute inset-0" style={{ fontFamily: SANS }}>
      <div className="absolute left-1/2 -translate-x-1/2" style={{ top: T(79.4), width: C(60), height: C(1.2), background: GOLD }} aria-hidden="true" />
      <p className="absolute inset-x-0 text-center font-bold leading-none text-white" style={{ top: T(89), fontSize: C(9.6) }}>REGISTRATION QR CODE</p>
      {off
        ? <p className="absolute left-1/2 -translate-x-1/2 rounded-lg bg-amber-50 text-center text-amber-900" style={{ top: T(130), width: '78%', padding: C(14), fontSize: C(11) }}>This invitation is no longer active. Please contact the committee.</p>
        : <>
          <div className="absolute left-1/2 -translate-x-1/2 bg-white" style={{ top: T(116), padding: C(8), border: `${C(2)} solid ${GOLD}`, borderRadius: C(3), boxShadow: '0 10px 28px rgba(0,0,0,.35)' }}>
            {qr ? <img src={qr} alt="Your registration QR code" width={720} height={720} className="block" style={{ width: C(184), height: C(184) }} /> : <div style={{ width: C(184), height: C(184) }} />}
          </div>
          <div className="absolute inset-x-0 flex flex-col items-center text-center" style={{ top: T(333) }}>
            <p className="font-bold leading-none" style={{ color: GOLD, fontSize: C(13.5), letterSpacing: '0.14em', minHeight: C(13.5) }}>{d?.code}</p>
            {!!rows.length && <div className="text-center" style={{ marginTop: C(9), padding: `${C(5)} ${C(14)}`, border: `${C(0.9)} solid ${GOLD}`, background: BTN_BG, borderRadius: C(2.5), color: GOLD_TXT, fontSize: C(10.5), lineHeight: 1.4 }}>
              {rows.map(r => <div key={r}>{r}</div>)}
            </div>}
            <p className="text-white" style={{ marginTop: C(rows.length ? 14 : 12), maxWidth: '88%', fontSize: C(9.8), lineHeight: 1.35, textShadow: '0 0 0.8cqw rgba(3,25,74,.95), 0 0 0.3cqw rgba(3,25,74,.9)' }}>Please present this QR code at the registration desk upon arrival.</p>
            {maps && <a href={maps} target="_blank" rel="noreferrer noopener" className="flex items-center justify-center font-bold hover:brightness-125 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#f3dc9a]" style={{ marginTop: C(12), width: C(140), height: C(30), border: `${C(1.2)} solid ${GOLD}`, background: BTN_BG, borderRadius: C(2.5), color: GOLD_TXT, fontSize: C(10.5) }}>Open Location</a>}
            {d?.checked_in_at && <p className="inline-flex items-center gap-1.5 rounded-full bg-emerald-100 font-medium text-emerald-700" style={{ marginTop: C(12), padding: `${C(3)} ${C(10)}`, fontSize: C(9) }}><Svg d={CHECK} size={14} /> Checked in</p>}
          </div>
        </>}
      </div>
    </Page>
  )
}

/**
 * Undangan digital resmi: halaman PDF asli (cover, undangan personal, halaman QR Code + meja/kursi + Open Location, rundown) dengan tampilan yang sama dengan PDF.
 * Hanya nama tamu dan nama perusahaan yang dipersonalisasi. Tanpa RSVP, tanpa tombol tambahan.
 */
export default function PublicInvitation({ token }: { token: string }) {
  const [d, setD] = useState<Inv | null>(null), [err, setErr] = useState(''), [qr, setQr] = useState('')
  useEffect(() => {
    // Tautan lama (token 43 karakter): QR dibuat langsung dari alamat tanpa menunggu server. Tautan baru (nama-jabatan-perusahaan-kunci): isi QR (token yang sama) datang bersama data tamu.
    if (/^[A-Za-z0-9_-]{43}$/.test(token)) void QRCode.toDataURL(token, { width: 720, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }).then(setQr).catch(() => {})
    const early = (window as unknown as { __inv?: Promise<Response> }).__inv
    ;(early || fetch(`/.netlify/functions/invitation-public?token=${encodeURIComponent(token)}`)).then(async r => {
      const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Invitation not found.')
      setD(j)
      if (j.qr_token) void QRCode.toDataURL(j.qr_token, { width: 720, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#000000', light: '#ffffff' } }).then(setQr).catch(() => {})
    }).catch(e => setErr((e as Error).message))
  }, [token])
  useEffect(() => { if (d?.event) document.title = `Invitation · ${d.event.event_name}` }, [d])

  if (err) return <Shell><div className="mx-4 mt-24 rounded-2xl bg-white/95 p-6 text-center text-slate-800"><h1 className="font-display text-xl font-bold">Invitation not found</h1><p className="mt-2 text-sm text-slate-600">Please check your link or contact the committee.</p></div></Shell>
  // Halaman langsung tampil; nama tamu & bagian QR muncul begitu data tiba (tanpa kerangka/animasi loading).
  const guest = d?.contact_name?.trim() || 'Valued Guest', pos = d?.position?.trim() || '', company = d?.company_name.trim() || '', maps = d?.event?.google_maps_url
  return (
    <Shell>
      <Page n={1} alt="Industropolis Batang Tenant Excellence Awards 2026 — Gala Dinner Invitation" eager />

      <Page n={2} alt={d ? `Invitation for ${guest}, ${company}` : 'Invitation'} eager>
        {d && <div className="absolute inset-x-0 flex flex-col items-center px-[7%] text-center" style={{ top: pos ? '14.6%' : '15.2%' }}>
          <h1 className="gold-text font-display font-normal leading-[1.15]" style={{ fontSize: nameSize(guest, pos ? 4.1 : 4.6), overflowWrap: 'anywhere' }}>{guest}</h1>
          {pos && <p className="max-w-full font-display italic leading-[1.25] text-white/85" style={{ fontSize: nameSize(pos, 2.2), overflowWrap: 'anywhere' }}>{pos}</p>}
          <p className="mt-[0.5cqw] max-w-full font-medium leading-[1.25] text-white" style={{ fontSize: companySize(company, !!pos), overflowWrap: 'anywhere', fontFamily: "Bahnschrift, Inter, ui-sans-serif, system-ui, sans-serif" }}>{company}</p>
        </div>}
      </Page>

      <QrPage d={d} qr={qr} maps={maps} />
      <Page n={3} alt="Event Programme — Friday, 11 December 2026" />

    </Shell>
  )
}
