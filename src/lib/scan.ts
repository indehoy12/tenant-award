// Pencocokan hasil scan dan pemuatan data check-in LANGSUNG di browser (tanpa Netlify Function).
//
// Mengapa: sebelumnya setiap scan memanggil fungsi server yang membaca database beberapa kali berurutan (ditambah cold start),
// sehingga ada jeda 1–5 detik sebelum panel check-in muncul. Sekarang:
//   1. Pencocokan QR memakai koleksi `overview` yang SUDAH ter-sinkron realtime di browser (nol permintaan jaringan).
//      `overview.token_hash` = SHA-256 dari token QR aktif; token dari QR di-hash di browser lalu dicocokkan. Hash tidak bisa dibalik
//      menjadi token, jadi staf tetap tidak bisa memalsukan QR.
//   2. Detail tenant (daftar nama + status check-in) dibaca langsung dari Firestore lewat koneksi yang sudah terbuka (1 putaran).
//   3. Bila tidak cocok / data belum termuat / pembacaan gagal, pemanggil jatuh kembali ke fungsi server (perilaku lama, tetap benar).
import { collection, doc, getDoc, getDocs, query, where } from 'firebase/firestore'
import { db } from './firebase'
import type { LookupResult, RepStatus } from './types'
import type { OvRow } from './scanMatch'

export { matchScan, sha256Hex, type LocalScan, type OvRow } from './scanMatch'

interface RepData { representative_name: string; attendance_status: RepStatus; created_at?: string }

/** Detail untuk panel check-in: dua pembacaan paralel (kehadiran + daftar nama). Hasilnya sama dengan aksi `lookup` di server. */
export async function loadTenant(row: Pick<OvRow, 'tenant_id' | 'company_name' | 'contact_name' | 'invitation_code'>): Promise<LookupResult> {
  if (!row.invitation_code) return { status: 'inactive', company_name: row.company_name }
  const id = row.tenant_id
  const [attS, repS] = await Promise.all([getDoc(doc(db, 'attendance', id)), getDocs(query(collection(db, 'representatives'), where('tenant_id', '==', id)))])
  const a = attS.data()
  const reps = repS.docs.map(d => ({ id: d.id, ...(d.data() as RepData) })).sort((x, y) => (x.created_at || '').localeCompare(y.created_at || ''))
  return {
    status: 'ok',
    tenant: { id, company_name: row.company_name, contact_name: row.contact_name ?? null },
    invitation: { id: '', code: row.invitation_code },
    attendance: a ? { checked_in_at: a.checked_in_at, checked_in_by_name: a.checked_in_by_name ?? null, representative_count: a.representative_count ?? 0, adjusted: a.adjusted_representative_count ?? 0 } : null,
    reps: reps.map(r => ({ id: r.id, name: r.representative_name, status: r.attendance_status })),
  }
}

/** Baris ringkasan satu tenant dari Firestore (dipakai bila daftar `overview` belum termuat di browser). */
export async function overviewRow(tenantId: string): Promise<OvRow | null> {
  const s = await getDoc(doc(db, 'overview', tenantId))
  return s.exists() ? ({ ...s.data(), tenant_id: tenantId }) as OvRow : null
}
