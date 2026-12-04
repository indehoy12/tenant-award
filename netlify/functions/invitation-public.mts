// Halaman undangan publik: hanya menampilkan undangan tenant yang bersangkutan (diverifikasi lewat hash token pada koleksi `tokens`).
import { json, configError, fdb, hashToken, getEvent, guard } from '../lib/common.mts'
import { TOKEN_RE } from '../../shared/codes.ts'

export default (req: Request) => guard(async () => {
  const cfg = configError(); if (cfg) return cfg
  const token = new URL(req.url).searchParams.get('token') || ''
  const notFound = () => json({ error: 'Undangan tidak ditemukan. Periksa tautan atau hubungi panitia.' }, 404)
  if (!TOKEN_RE.test(token)) return notFound()
  const db = fdb()
  const tk = (await db.collection('tokens').doc(hashToken(token)).get()).data()
  if (!tk) return notFound()
  const invS = await db.collection('invitations').doc(tk.invitation_id).get(), inv = invS.data()
  if (!inv || inv.token_version !== tk.token_version) return notFound()   // token versi lama (QR sudah dibuat ulang) tidak berlaku
  // Semua pembacaan berjalan paralel (satu putaran). Meja & kursi milik tenant ini saja, dibaca langsung agar selalu mengikuti seating terbaru.
  const [t, att, ev, seatSnap] = await Promise.all([db.collection('tenants').doc(inv.tenant_id).get(), db.collection('attendance').doc(inv.tenant_id).get(), getEvent(db),
    db.collection('seating_assignments').where('tenant_id', '==', inv.tenant_id).get()])
  const td = t.data(); if (!td) return json({ error: 'Undangan tidak ditemukan.' }, 404)
  const seatDocs = seatSnap.docs.map(d => d.data())
  const seats = seatDocs.filter(x => x.kind === 'assigned').map(x => ({ table: x.table_no as number, seat: x.seat_no as number })).sort((a, b) => a.table - b.table || a.seat - b.seat)
  return json({
    seats,
    active: !!inv.is_active && !td.deleted_at, code: inv.invitation_code, company_name: td.company_name, contact_name: td.contact_name ?? null, position: td.position ?? null,
    checked_in_at: att.data()?.checked_in_at || null,
    event: ev && { event_name: ev.event_name, description: ev.description, event_date: ev.event_date, start_time: ev.start_time, end_time: ev.end_time,
      venue_name: ev.venue_name, venue_address: ev.venue_address, google_maps_url: ev.google_maps_url, logo_url: ev.logo_url, banner_url: ev.banner_url, subtitle: ev.subtitle, programme: ev.programme },
  })
})
