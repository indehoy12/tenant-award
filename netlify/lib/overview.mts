// Koleksi `overview`: ringkasan per tenant yang BOLEH dibaca semua staf (termasuk Petugas) tanpa membuka email/WhatsApp tenant.
// Pengganti fungsi SQL attendance_overview. Diperbarui oleh server setiap kali tenant, undangan, perwakilan, atau kehadiran berubah.
import type { Firestore } from 'firebase-admin/firestore'
import { nowIso, deriveToken, hashToken } from './common.mts'

export interface RepDoc { id: string; tenant_id: string; representative_name: string; attendance_status: string; created_at: string; updated_at: string; created_by?: string | null; updated_by?: string | null }
export interface AttDoc { id: string; tenant_id: string; invitation_id: string | null; representative_count: number; adjusted_representative_count: number; checked_in_at: string; checked_in_by: string | null; checked_in_by_name: string | null; souvenir_count?: number; created_at: string; updated_at: string }
interface TenantLite { company_name: string; contact_name?: string | null }

/** Hash token QR aktif sebuah undangan. Disimpan di `overview` agar browser staf bisa mencocokkan hasil scan TANPA memanggil server.
 *  Aman dibaca staf: SHA-256 dari token 256-bit tidak bisa dibalik menjadi token (QR tidak bisa dipalsukan dari hash ini). */
export const scanHash = (invitationId: string, tokenVersion: number) => hashToken(deriveToken(invitationId, tokenVersion))

export function overviewDoc(tenantId: string, t: TenantLite, invCode: string | null, att: Pick<AttDoc, 'representative_count' | 'adjusted_representative_count' | 'checked_in_at' | 'checked_in_by_name' | 'souvenir_count'> | null, reps: { attendance_status: string }[], tokenHash: string | null = null) {
  return {
    tenant_id: tenantId, company_name: t.company_name, contact_name: t.contact_name ?? null, invitation_code: invCode, token_hash: tokenHash,
    checked_in: !!att, checked_in_at: att?.checked_in_at ?? null, checked_in_by_name: att?.checked_in_by_name ?? null,
    names_count: reps.filter(r => r.attendance_status !== 'digantikan').length, present_count: reps.filter(r => r.attendance_status === 'hadir').length,
    absent_count: reps.filter(r => r.attendance_status === 'tidak_hadir').length, adjusted_count: att?.adjusted_representative_count ?? 0,
    final_count: att ? att.representative_count + att.adjusted_representative_count : 0,
    souvenir_count: att?.souvenir_count ?? 0,
  }
}

/** Menyelaraskan jumlah hadir pada `attendance` dengan daftar nama (pengganti pemicu sync_attendance_count) lalu memperbarui `overview`. */
export async function syncTenant(db: Firestore, tenantId: string) {
  const [t, invS, attS, repS] = await Promise.all([
    db.collection('tenants').doc(tenantId).get(),
    db.collection('invitations').where('tenant_id', '==', tenantId).where('is_active', '==', true).limit(1).get(),
    db.collection('attendance').doc(tenantId).get(),
    db.collection('representatives').where('tenant_id', '==', tenantId).get(),
  ])
  const ovRef = db.collection('overview').doc(tenantId), td = t.data()
  if (!t.exists || !td || td.deleted_at) { await ovRef.delete(); return }
  const reps = repS.docs.map(d => d.data() as RepDoc)
  let att = attS.exists ? (attS.data() as AttDoc) : null
  if (att) {
    const hadir = reps.filter(r => r.attendance_status === 'hadir').length
    if (att.representative_count !== hadir) { att = { ...att, representative_count: hadir, updated_at: nowIso() }; await db.collection('attendance').doc(tenantId).update({ representative_count: hadir, updated_at: att.updated_at }) }
  }
  const inv = invS.empty ? null : invS.docs[0], iv = inv?.data()
  await ovRef.set(overviewDoc(tenantId, td as TenantLite, iv ? (iv.invitation_code as string) : null, att, reps, inv && iv ? scanHash(inv.id, iv.token_version as number) : null))
}
