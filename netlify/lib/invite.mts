// Pembuatan undangan otomatis: setiap tenant baru (input manual maupun import) langsung punya kode, token, dan tautan personal.
import { randomUUID } from 'node:crypto'
import type { Firestore } from 'firebase-admin/firestore'
import { deriveToken, hashToken, newCode, nowIso, type BatchWriter } from './common.mts'

/** Menulis undangan aktif (versi token 1) untuk satu tenant ke `w`. Mengembalikan kode + hash token untuk dokumen `overview`. */
export async function newInvitation(db: Firestore, w: BatchWriter, tenantId: string, base: string) {
  let code = newCode()
  for (let n = 0; n < 20; n++) { if ((await db.collection('invitations').where('invitation_code', '==', code).limit(1).get()).empty) break; code = newCode() }
  const id = randomUUID(), token = deriveToken(id, 1), ts = nowIso(), tokenHash = hashToken(token)
  await w.set(db.collection('invitations').doc(id), { id, tenant_id: tenantId, invitation_code: code, token_version: 1, invitation_url: base, email_status: 'belum', whatsapp_status: 'belum', is_active: true, created_at: ts, updated_at: ts })
  await w.set(db.collection('tokens').doc(tokenHash), { invitation_id: id, token_version: 1 })
  return { code, tokenHash }
}
