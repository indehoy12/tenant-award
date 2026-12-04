// Pengaturan acara (Admin) dan pengaturan sistem non-rahasia (Superadmin). Aksi: event_update | settings_update
import { json, configError, requireCaller, isResponse, auditRow, nowIso, guard, getSettings, type Role } from '../lib/common.mts'

const MAX_IMG = 450_000   // karakter data URL per gambar; dokumen Firestore maksimum 1 MB
const str = (v: unknown, max: number) => { const s = String(v ?? '').trim().slice(0, max); return s || null }
const img = (v: unknown) => { const s = typeof v === 'string' ? v : ''; return /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(s) && s.length <= MAX_IMG ? s : /^https:\/\//.test(s) ? s.slice(0, 1000) : null }
const hhmm = (v: unknown) => { const s = String(v ?? '').slice(0, 5); return /^\d{2}:\d{2}$/.test(s) ? s : null }
const hideImg = (o: Record<string, unknown> | null | undefined) => o && ({ ...o, logo_url: o.logo_url ? '[gambar]' : null, banner_url: o.banner_url ? '[gambar]' : null })

export default (req: Request) => guard(async () => {
  if (req.method !== 'POST') return json({ error: 'Metode tidak didukung.' }, 405)
  const cfg = configError(); if (cfg) return cfg
  const b = await req.json().catch(() => ({})) as Record<string, unknown>
  const need: Role[] = ['superadmin']
  const c = await requireCaller(req, need); if (isResponse(c)) return c

  if (b.action === 'event_update') {
    const e = (b.event || {}) as Record<string, unknown>
    const event_name = str(e.event_name, 200); if (!event_name) return json({ error: 'Nama acara wajib diisi.' }, 400)
    const maps = str(e.google_maps_url, 1000); if (maps && !/^https:\/\//.test(maps)) return json({ error: 'URL Google Maps harus diawali https://' }, 400)
    const start = hhmm(e.start_time), end = hhmm(e.end_time); if (start && end && end < start) return json({ error: 'Waktu selesai tidak boleh lebih awal dari waktu mulai.' }, 400)
    const date = str(e.event_date, 10); if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: 'Tanggal acara tidak valid.' }, 400)
    const programme = (Array.isArray(e.programme) ? e.programme : []).slice(0, 50).map(p => { const x = p as Record<string, unknown>; return { time: String(x.time ?? '').trim().slice(0, 60), title: String(x.title ?? '').trim().slice(0, 200), desc: String(x.desc ?? '').trim().slice(0, 400) || undefined, highlight: x.highlight ? true : undefined } })
    if (programme.some(p => !p.time || !p.title)) return json({ error: 'Setiap sesi susunan acara harus memiliki waktu dan judul.' }, 400)
    if (e.logo_url && !img(e.logo_url)) return json({ error: 'Logo tidak valid atau terlalu besar. Gunakan gambar PNG/JPG/WebP yang lebih kecil.' }, 400)
    if (e.banner_url && !img(e.banner_url)) return json({ error: 'Banner tidak valid atau terlalu besar. Gunakan gambar PNG/JPG/WebP yang lebih kecil.' }, 400)
    const doc = { event_name, description: str(e.description, 2000), event_date: date, start_time: start, end_time: end, venue_name: str(e.venue_name, 200), venue_address: str(e.venue_address, 500),
      google_maps_url: maps, logo_url: img(e.logo_url), banner_url: img(e.banner_url), subtitle: str(e.subtitle, 200), programme }
    const ref = c.db.collection('event').doc('main'), old = (await ref.get()).data()
    await ref.set({ id: 'main', ...doc, created_at: old?.created_at || nowIso(), updated_at: nowIso() })
    await auditRow(c, 'pengaturan_acara', 'event_settings', old ? 'update' : 'insert', hideImg(old) ?? null, hideImg(doc as Record<string, unknown>))
    return json({ ok: true })
  }

  if (b.action === 'settings_update') {
    const p = (b.patch || {}) as Record<string, unknown>, out: Record<string, unknown> = {}
    const delay = (v: unknown) => { const n = Math.floor(Number(v)); return Number.isFinite(n) && n >= 1 && n <= 300 ? n : null }
    if ('mail_from_name' in p) { const s = str(p.mail_from_name, 120); if (!s) return json({ error: 'Nama pengirim tidak boleh kosong.' }, 400); out.mail_from_name = s }
    if ('mail_delay_seconds' in p) { const n = delay(p.mail_delay_seconds); if (n == null) return json({ error: 'Jeda email harus 1–300 detik.' }, 400); out.mail_delay_seconds = n }
    if ('wa_delay_seconds' in p) { const n = delay(p.wa_delay_seconds); if (n == null) return json({ error: 'Jeda WhatsApp harus 1–300 detik.' }, 400); out.wa_delay_seconds = n }
    if ('wa_enabled' in p) out.wa_enabled = !!p.wa_enabled
    if ('wa_send_image' in p) out.wa_send_image = !!p.wa_send_image
    if ('usb_scan_suffix' in p) { if (p.usb_scan_suffix !== 'enter' && p.usb_scan_suffix !== 'idle') return json({ error: 'Pengaturan scanner tidak valid.' }, 400); out.usb_scan_suffix = p.usb_scan_suffix }
    for (const [k, max, needLink] of [['tpl_wa', 2000, true], ['tpl_email_subject', 200, false], ['tpl_email_body', 3000, true]] as const) if (k in p) {
      const v = typeof p[k] === 'string' ? (p[k] as string).replace(/\r\n/g, '\n').trim().slice(0, max) : ''
      if (v && needLink && !v.includes('{{invitation_link}}')) return json({ error: 'Template harus memuat {{invitation_link}} agar tamu menerima tautan undangan.' }, 400)
      out[k] = v || null   // kosong = kembali ke template bawaan
    }
    if (!Object.keys(out).length) return json({ error: 'Tidak ada perubahan.' }, 400)
    const old = await getSettings(c.db)
    await c.db.collection('settings').doc('main').set({ ...out, updated_by: c.uid, updated_at: nowIso() }, { merge: true })
    await auditRow(c, 'pengaturan_sistem', 'system_settings', 'update', Object.fromEntries(Object.keys(out).map(k => [k, old[k] ?? null])), out)
    return json({ ok: true })
  }
  return json({ error: 'Aksi tidak dikenal.' }, 400)
})
