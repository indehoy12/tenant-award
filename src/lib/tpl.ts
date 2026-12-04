import { DEFAULT_EMAIL_BODY, DEFAULT_EMAIL_SUBJECT, DEFAULT_WA, renderTemplate } from '../../shared/template'
import { dateEn, time12 } from '../components/Brand'
import type { EventSettings } from './types'
import type { Settings } from './settings'

export { DEFAULT_EMAIL_BODY, DEFAULT_EMAIL_SUBJECT, DEFAULT_WA, renderTemplate }
const official = (e: EventSettings | null) => !e ? 'Industropolis Batang Tenant Excellence Awards 2026' : /^Industropolis Batang/i.test(e.event_name) ? e.event_name : `Industropolis Batang ${e.event_name}`

export function templateVars(t: { contact_name?: string | null; position?: string | null; company_name: string }, e: EventSettings | null, link: string): Record<string, string> {
  const venue = [e?.venue_name, ...(e?.venue_address || '').split(/\r?\n/)].map(x => x?.trim()).filter(Boolean) as string[]
  return { guest_name: t.contact_name?.trim() || 'Valued Guest', position: t.position?.trim() || '', company_name: t.company_name, invitation_link: link, event_name: official(e),
    event_date: e?.event_date ? dateEn(e.event_date) : '', registration_time: e?.start_time ? time12(e.start_time) : '', venue: venue.join('\n'), venue_line: venue.join(', ') }
}
/** Pesan WhatsApp lengkap (template Pengaturan atau bawaan) tanpa penanda tebal agar rapi saat ditempel di mana pun. */
export const waMessage = (s: Partial<Settings> | undefined, vars: Record<string, string>) => renderTemplate(s?.tpl_wa?.trim() || DEFAULT_WA, vars)
