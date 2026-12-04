// WhatsApp lewat Fonnte - sama seperti sistem seminar. Environment variable: FONNTE_TOKEN (token perangkat dari fonnte.com).
// Catatan: Fonnte bukan WhatsApp Business API resmi; kirim bertahap dengan jeda wajar dan jangan memakai nomor yang baru dipakai.
export class FonnteError extends Error { constructor(m: string, public status = 502) { super(m) } }

const token = () => (process.env.FONNTE_TOKEN || '').trim()
export const fonnteConfigured = () => !!token()

async function call(path: string, body?: Record<string, unknown>) {
  if (!token()) throw new FonnteError('Fonnte belum dikonfigurasi (FONNTE_TOKEN di environment variables Netlify).', 500)
  let r: Response
  try { r = await fetch('https://api.fonnte.com' + path, { method: 'POST', headers: { Authorization: token(), 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}), signal: AbortSignal.timeout(25000) }) }
  catch (e) { throw new FonnteError(`Fonnte tidak dapat dijangkau: ${(e as Error).message}`) }
  const raw = await r.text()
  let d: { status?: boolean; reason?: string; device_status?: string } = {}; try { d = JSON.parse(raw) } catch { /* bukan JSON */ }
  return { ok: r.ok && d.status !== false, reason: d.reason, d, raw: raw.slice(0, 400) }
}

/** Kirim pesan teks; bila `gambar` (URL publik) diisi, pesan dikirim sebagai caption gambar. `target` berformat 628xxxxxxxxxx. */
export async function kirimPesan(target: string, message: string, gambar?: string): Promise<string> {
  const res = await call('/send', { target, message, countryCode: '62', ...(gambar ? { url: gambar } : {}) })
  if (!res.ok) throw new FonnteError(`Fonnte: ${res.reason || 'gagal mengirim'}`)
  return res.raw
}

/** Status perangkat WhatsApp yang tersambung ke token Fonnte. ok = perangkat terhubung. */
export async function statusPerangkat(): Promise<{ ok: boolean; status: string }> {
  const res = await call('/device')
  if (res.d.status === false) throw new FonnteError(`Fonnte: ${res.reason || 'token ditolak'}`)
  const status = String(res.d.device_status || 'unknown')
  return { ok: status.toLowerCase() === 'connect', status }
}
