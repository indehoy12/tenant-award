// Isi undangan (email dan WhatsApp) - bahasa Inggris, mengikuti kalimat pada undangan resmi "Gala Dinner Invitation".
import type { EventRow } from './common.mts'
import { DEFAULT_EMAIL_BODY, DEFAULT_EMAIL_SUBJECT, DEFAULT_WA, renderTemplate } from '../../shared/template.ts'

const B1 = '\u0001', B2 = '\u0002'   // WhatsApp = *teks*, email = <b>teks</b>
const time12 = (t: string) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` }
const dateEn = (s: string) => { const v = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).formatToParts(new Date(s + 'T00:00:00Z')).map(p => [p.type, p.value])); return `${v.weekday}, ${v.day} ${v.month} ${v.year}` }
const BRAND = 'Industropolis Batang', COMMITTEE = 'IBEX 2026 Committee'
/** "Industropolis Batang Tenant Excellence Awards 2026" (awalan ditambahkan bila pengaturan acara tidak memuatnya) */
const officialName = (e: EventRow) => /^Industropolis Batang/i.test(e.event_name) ? e.event_name : `${BRAND} ${e.event_name}`
const fullTitle = (e: EventRow) => `${officialName(e)} Gala Dinner`

export interface PesanInput { tenant: { company_name: string; contact_name: string | null; position?: string | null }; event: EventRow; code: string; link: string; adaGambar: boolean; kind?: 'email' | 'wa'; tpl?: { tpl_wa?: unknown; tpl_email_subject?: unknown; tpl_email_body?: unknown } }

/** Isi undangan dari template (Pengaturan › Template Pesan) atau template bawaan sesuai PRD. */
export function isiPesan({ tenant, event, link, kind = 'email', tpl }: PesanInput) {
  const venue = [event.venue_name, ...(event.venue_address || '').split(/\r?\n/)].map(s => s?.trim()).filter(Boolean) as string[]
  const vars: Record<string, string> = {
    guest_name: tenant.contact_name?.trim() || 'Valued Guest', position: tenant.position?.trim() || '', company_name: tenant.company_name, invitation_link: link,
    event_name: officialName(event), event_date: event.event_date ? dateEn(event.event_date) : '', registration_time: event.start_time ? time12(event.start_time) : '',
    venue: venue.join('\n'), venue_line: venue.join(', '),
  }
  const pick = (v: unknown, d: string) => typeof v === 'string' && v.trim() ? v : d
  const body = renderTemplate(kind === 'wa' ? pick(tpl?.tpl_wa, DEFAULT_WA) : pick(tpl?.tpl_email_body, DEFAULT_EMAIL_BODY), vars)
  const teks = body.replace(/\*([^*\n]+)\*/g, `${B1}$1${B2}`)
  return { teks, subject: renderTemplate(pick(tpl?.tpl_email_subject, DEFAULT_EMAIL_SUBJECT), vars).replace(/\s+/g, ' ') }
}

// Email disamarkan di WhatsApp (ma***@gmail.com) supaya tidak terbuka penuh bila nomor HP ternyata milik orang lain.
export const samarkanEmail = (e = '') => { const [u, d] = String(e).trim().split('@'); return `${u.slice(0, u.length > 3 ? 2 : 1)}***@${d}` }

/** Pesan WhatsApp singkat (sama seperti sistem seminar): mengarahkan tenant membuka undangan di emailnya. Rincian lengkap dan QR ada di email. */
export function isiPesanArahEmail({ tenant, event, email, dari, link }: { tenant: PesanInput['tenant']; event: EventRow; email: string; dari: string; link: string }) {
  const teks = [
    `Dear ${B1}${tenant.contact_name?.trim() || 'Valued Guest'}${B2}`,
    tenant.company_name,
    '',
    `Your invitation to the ${B1}${fullTitle(event)}${B2} has been sent to ${samarkanEmail(email)} from ${dari}. Please check your inbox or Spam folder.`,
    '',
    'Your QR code can also be opened directly at the link below. Please present it at the registration desk on arrival:',
    link,
    '',
    `Please reply ${B1}Received${B2} once you have received the invitation.`,
    '',
    `Thank you. ${COMMITTEE}`,
  ].join('\n')
  return { teks }
}

export const untukWA = (t: string) => t.replaceAll(B1, '*').replaceAll(B2, '*')
export const untukTeksBiasa = (t: string) => t.replaceAll(B1, '').replaceAll(B2, '')
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const NAVY = '#03194a', GOLD = '#d9a94a'

/** Email HTML bertema undangan: kepala navy dengan judul emas, isi pesan, lalu QR. Hanya CSS inline (kompatibel klien email). */
export function untukHtml(t: string, event: EventRow, cid?: string) {
  const body = t.split('\n\n').map(par => '<p style="margin:0 0 14px">' + esc(par).replace(/\n/g, '<br>')
    .replace(/https:\/\/[^\s<]+/g, u => `<a href="${u}" style="color:#15316f;word-break:break-all">${u}</a>`)
    .replaceAll(B1, '<b>').replaceAll(B2, '</b>') + '</p>').join('')
  const serif = "'Times New Roman',Times,Georgia,serif"
  return `<div style="background:#eef1f7;padding:20px 8px"><div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#18212f;max-width:580px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #d6dcea">`
    + `<div style="background:${NAVY};padding:28px 24px;text-align:center">`
    + `<div style="font-family:${serif};font-weight:bold;letter-spacing:4px;font-size:12px;color:#fff;text-transform:uppercase">${esc(BRAND)}</div>`
    + `<div style="font-family:${serif};font-size:30px;line-height:1.15;color:${GOLD};margin:8px 0 10px">${esc(officialName(event).replace(/^Industropolis Batang\s+/i, ''))}</div>`
    + `<div style="height:2px;width:70px;background:${GOLD};margin:0 auto 10px"></div>`
    + `<div style="font-family:${serif};font-weight:bold;letter-spacing:5px;font-size:12px;color:#fff;text-transform:uppercase">Gala Dinner Invitation</div></div>`
    + `<div style="padding:24px">` + (cid ? `<p style="text-align:center;margin:0 0 18px"><img src="cid:${cid}" width="240" height="240" alt="QR code" style="border:3px solid ${GOLD};border-radius:12px"></p>` : '') + body + `</div></div></div>`
}
