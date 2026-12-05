import { brand } from '../lib/brand'
/** Aset identitas acara (diambil dari undangan): piala dan strip logo Danantara Indonesia · Indonesia SEZ · Industropolis Batang. */
export const Trophy = ({ className = 'h-16 w-16' }: { className?: string }) => <img src={brand('trophy.png')} alt="" className={`object-contain ${className}`} />
export const Logos = ({ className = 'w-full max-w-md' }: { className?: string }) => <img src={brand('logos.png')} alt="Danantara Indonesia, Indonesia SEZ, Industropolis Batang" className={className} />

/** "Industropolis Batang Tenant Excellence Awards 2026" -> ["Industropolis Batang", "Tenant Excellence Awards 2026"] */
export function splitTitle(name: string): [string, string] {
  const m = name.match(/^(Industropolis Batang)\s+(.+)$/i)
  return m ? [m[1], m[2]] : ['', name]
}

const D = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
/** "Friday, 11 December 2026" */
export function dateEn(iso?: string | null) {
  if (!iso) return ''
  const v = Object.fromEntries(D.formatToParts(new Date(iso + 'T00:00:00Z')).map(p => [p.type, p.value]))
  return `${v.weekday}, ${v.day} ${v.month} ${v.year}`
}
/** "17:30:00" -> "5:30 PM" */
export function time12(t?: string | null) {
  if (!t) return ''
  const [h, m] = t.split(':').map(Number)
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`
}
