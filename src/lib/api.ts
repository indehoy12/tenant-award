import { auth } from './firebase'

/** Memanggil Netlify Function dengan token login pengguna. Melempar Error berisi pesan yang mudah dipahami. */
export async function callFn<T = any>(name: string, body?: unknown, method: 'POST' | 'GET' = 'POST'): Promise<T> {
  const token = await auth.currentUser?.getIdToken().catch(() => undefined)
  let r: Response
  try {
    r = await fetch(`/.netlify/functions/${name}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined })
  } catch { throw new Error('Koneksi ke server gagal. Periksa jaringan internet lalu coba lagi.') }
  const text = await r.text()
  let j: any = null; try { j = JSON.parse(text) } catch { /* bukan JSON */ }
  if (!r.ok) {
    if (!j) throw new Error(r.status === 404 ? 'Fungsi backend tidak ditemukan. Jalankan aplikasi dengan "netlify dev" atau deploy ke Netlify.' : `Server mengembalikan kesalahan (${r.status}).`)
    throw new Error(j.error || `Permintaan gagal (${r.status}).`)
  }
  return j as T
}

/** Mencatat aktivitas dari frontend ke audit log (mis. export laporan). Gagal mencatat tidak boleh mengganggu pengguna. */
export async function logActivity(action: string, module: string, description: string, data?: unknown) {
  try { await callFn('activity', { action: 'log', log: action, module, description, data }) } catch { /* abaikan */ }
}

/** Membangunkan fungsi server (dan koneksi database) sebelum dibutuhkan, supaya scan pertama tidak menunggu cold start. */
export const warmUp = (name: string) => { void callFn(name, { action: 'ping' }).catch(() => {}) }
