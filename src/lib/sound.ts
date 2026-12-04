// Suara notifikasi (dibuat dengan Web Audio, tanpa file audio). Browser baru mengizinkan suara setelah pengguna
// menyentuh / menekan sesuatu di halaman, jadi AudioContext "dibuka" pada interaksi pertama (ketuk layar, klik, atau tombol keyboard / scanner).
let ctx: AudioContext | null = null
const AC = () => (window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext)

function get(): AudioContext | null {
  try { if (!ctx) { const C = AC(); if (!C) return null; ctx = new C() } if (ctx.state === 'suspended') void ctx.resume(); return ctx } catch { return null }
}
if (typeof window !== 'undefined') for (const ev of ['pointerdown', 'touchstart', 'keydown', 'click']) window.addEventListener(ev, () => { get() }, { passive: true })

/** Satu nada: frekuensi (Hz), mulai (detik dari sekarang), lama, jenis gelombang, volume. */
function tone(c: AudioContext, f: number, at: number, dur: number, type: OscillatorType = 'sine', vol = 0.35) {
  const o = c.createOscillator(), g = c.createGain(), t0 = c.currentTime + at
  o.type = type; o.frequency.setValueAtTime(f, t0)
  g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.015); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
  o.connect(g).connect(c.destination); o.start(t0); o.stop(t0 + dur + 0.02)
}
const play = (fn: (c: AudioContext) => void) => { const c = get(); if (c) try { fn(c) } catch { /* suara tidak boleh mengganggu alur kerja */ } }

/** Check-in berhasil: dua nada naik yang ceria. */
export const playSuccess = () => play(c => { tone(c, 880, 0, 0.16); tone(c, 1318, 0.14, 0.3) })
/** Gagal / ditolak: dua nada rendah bergetar. */
export const playError = () => play(c => { tone(c, 220, 0, 0.22, 'sawtooth', 0.28); tone(c, 165, 0.24, 0.38, 'sawtooth', 0.28) })
/** QR terbaca dan valid: bip singkat. */
export const playBeep = () => play(c => tone(c, 1000, 0, 0.09, 'square', 0.18))
