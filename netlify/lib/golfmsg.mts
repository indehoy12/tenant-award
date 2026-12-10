// Isi undangan Golf Networking (email dan WhatsApp), bahasa Inggris, mengikuti pola undangan Tenant Award.
import { samarkanEmail } from './messages.mts'

export const GOLF = { name: 'IBEX 2026 Executive Golf Networking', date: 'Saturday, 12 December 2026', venue: 'Semarang Royal Golf', reg: '5:30 AM WIB', committee: 'IBEX 2026 Committee' }

const NAVY = '#03194a', GOLD = '#d9a94a'
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Email undangan lengkap: judul, rincian acara, QR (cid) dan tautan undangan personal. */
export function isiEmailGolf(g: { name: string; company?: string; position?: string }, link: string, cid = 'qr-undangan') {
  const subject = `Invitation: ${GOLF.name} - ${GOLF.date}`
  const paras = [
    `Dear ${g.name},`,
    `You are cordially invited to ${GOLF.name}.`,
    `Date: ${GOLF.date}\nVenue: ${GOLF.venue}\nRegistration opens: ${GOLF.reg}`,
    `Your personal invitation and QR code are below. You can also open them at:\n${link}`,
    'Please present the QR code at the registration desk on arrival. We look forward to seeing you.',
    `Kind regards,\n${GOLF.committee}`,
  ]
  const text = paras.join('\n\n')
  const serif = "'Times New Roman',Times,Georgia,serif"
  const body = paras.map(p => '<p style="margin:0 0 14px">' + esc(p).replace(/\n/g, '<br>').replace(/https:\/\/[^\s<]+/g, u => `<a href="${u}" style="color:#15316f;word-break:break-all">${u}</a>`) + '</p>').join('')
  const html = `<div style="background:#eef1f7;padding:20px 8px"><div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6;color:#18212f;max-width:580px;margin:0 auto;background:#fff;border-radius:14px;overflow:hidden;border:1px solid #d6dcea">`
    + `<div style="background:${NAVY};padding:28px 24px;text-align:center">`
    + `<div style="font-family:${serif};font-weight:bold;letter-spacing:4px;font-size:12px;color:#fff;text-transform:uppercase">IBEX 2026</div>`
    + `<div style="font-family:${serif};font-size:28px;line-height:1.15;color:${GOLD};margin:8px 0 10px">Executive Golf Networking</div>`
    + `<div style="height:2px;width:70px;background:${GOLD};margin:0 auto 10px"></div>`
    + `<div style="font-family:${serif};font-weight:bold;letter-spacing:5px;font-size:12px;color:#fff;text-transform:uppercase">Invitation</div></div>`
    + `<div style="padding:24px"><p style="text-align:center;margin:0 0 18px"><img src="cid:${cid}" width="240" height="240" alt="QR code" style="border:3px solid ${GOLD};border-radius:12px"></p>${body}</div></div></div>`
  return { subject, text, html }
}

/** WhatsApp penuh (untuk tamu tanpa email valid). */
export const waPenuh = (name: string, link: string) => [`Dear ${name},`, '', `You are cordially invited to *${GOLF.name}*`, `${GOLF.date} · ${GOLF.venue}`, `Registration opens at ${GOLF.reg}`, '', 'Your personal invitation and QR code:', link, '', 'Please present the QR code at the registration desk. We look forward to seeing you.'].join('\n')

/** WhatsApp singkat: mengarahkan tamu membuka undangan di emailnya (sama seperti Tenant Award). */
export const waArahEmail = (name: string, email: string, dari: string, link: string) => [
  `Dear *${name}*`, '',
  `Your invitation to the *${GOLF.name}* has been sent to ${samarkanEmail(email)} from ${dari}. Please check your inbox or Spam folder.`, '',
  'Your QR code can also be opened directly at the link below. Please present it at the registration desk on arrival:', link, '',
  'Please reply *Received* once you have received the invitation.', '', `Thank you. ${GOLF.committee}`,
].join('\n')
