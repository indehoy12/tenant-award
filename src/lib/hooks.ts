import { useCallback, useEffect, useRef, useState } from 'react'
import { warmUp } from './api'

/** Memuat data async dengan state loading/error dan reload. */
export function useQuery<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null), [loading, setLoading] = useState(true), [error, setError] = useState<string | null>(null)
  const fnRef = useRef(fn); fnRef.current = fn
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const seq = useRef(0)
  const reload = useCallback(async (silent = false) => {
    const id = ++seq.current
    if (!silent) setLoading(true)
    try { const d = await fnRef.current(); if (alive.current && id === seq.current) { setData(d); setError(null) } }
    catch (e) { if (alive.current && id === seq.current) setError((e as Error).message || 'Gagal memuat data.') }
    finally { if (alive.current && id === seq.current) setLoading(false) }
  }, [])
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { void reload() }, deps)
  return { data, loading, error, reload: () => reload(false), setData }
}

/** Saat proses panjang berjalan (mis. kirim massal): minta konfirmasi bila tab ditutup dan tahan layar agar tidak mati. */
export function useKeepAwake(active: boolean) {
  useEffect(() => {
    if (!active) return
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = '' }
    window.addEventListener('beforeunload', h)
    let lock: WakeLockSentinel | null = null, cancelled = false
    const take = () => navigator.wakeLock?.request('screen').then(l => { if (cancelled) void l.release(); else lock = l }).catch(() => {})
    void take(); const vis = () => { if (document.visibilityState === 'visible') void take() }
    document.addEventListener('visibilitychange', vis)
    return () => { cancelled = true; window.removeEventListener('beforeunload', h); document.removeEventListener('visibilitychange', vis); void lock?.release().catch(() => {}) }
  }, [active])
}

/** Menjaga fungsi server tetap "hangat" selama halaman terbuka: ping saat dibuka, saat tab kembali aktif, dan tiap 4 menit.
 *  Fungsi serverless yang menganggur akan dimatikan; tanpa ini penyimpanan pertama setelah jeda lama menunggu cold start beberapa detik. */
export function useKeepWarm(name: string) {
  useEffect(() => {
    const ping = () => { if (document.visibilityState === 'visible') warmUp(name) }
    ping(); const id = window.setInterval(ping, 4 * 60 * 1000)
    document.addEventListener('visibilitychange', ping)
    return () => { window.clearInterval(id); document.removeEventListener('visibilitychange', ping) }
  }, [name])
}
