// Email lewat Gmail SMTP (nodemailer) - sama seperti pada sistem seminar. Environment variable:
// GMAIL_USER (alamat Gmail pengirim), GMAIL_APP_PASSWORD (Sandi Aplikasi 16 karakter), MAIL_FROM_NAME (opsional).
import nodemailer from 'nodemailer'
import { EMAIL_RE } from '../../shared/codes.ts'

export class MailError extends Error { constructor(m: string, public status = 502) { super(m) } }

export interface MailInput { to: string; subject: string; text: string; html: string; fromName: string; attachment?: { filename: string; content: Buffer; cid: string } }

export async function kirimEmail(m: MailInput): Promise<string> {
  // Bersihkan isian dari spasi, tanda kutip, dan karakter tak terlihat yang sering ikut tersalin.
  const user = (process.env.GMAIL_USER || '').trim().replace(/^["']|["']$/g, '').trim()
  const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/[^A-Za-z0-9]/g, '')
  if (!user || !pass) throw new MailError('Email belum dikonfigurasi (GMAIL_USER dan GMAIL_APP_PASSWORD di environment variables Netlify).', 500)
  if (!EMAIL_RE.test(user)) throw new MailError('GMAIL_USER bukan alamat email lengkap (contoh: panitia@gmail.com).', 500)
  if (pass.length !== 16) throw new MailError(`GMAIL_APP_PASSWORD berisi ${pass.length} karakter, seharusnya 16. Kemungkinan itu bukan Sandi Aplikasi (buat di myaccount.google.com/apppasswords).`, 500)
  if (!EMAIL_RE.test(m.to)) throw new MailError('Alamat email penerima kosong atau tidak valid.', 400)
  const smtp = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } })
  try {
    const info = await smtp.sendMail({
      from: { name: m.fromName, address: user }, to: m.to, replyTo: user, subject: m.subject, text: m.text, html: m.html,
      attachments: m.attachment ? [{ filename: m.attachment.filename, content: m.attachment.content, contentType: 'image/png', cid: m.attachment.cid }] : [],
    })
    return String(info.response || 'accepted').slice(0, 300)
  } catch (e) {
    const err = e as { message?: string; code?: string; responseCode?: number; response?: string }
    const login = /Invalid login|Username and Password|EAUTH/i.test(String(err.message) + (err.code || ''))
    console.error('send-email gagal:', err.code, err.responseCode, err.response)
    throw new MailError(login
      ? `Login Gmail ditolak untuk ${user} (${err.responseCode || err.code || 'tanpa kode'}: ${String(err.response || err.message).slice(0, 140)}). Periksa bahwa sandi dibuat oleh akun ${user} sendiri dan berupa Sandi Aplikasi, bukan sandi akun.`
      : `Email gagal terkirim: ${err.message}`)
  }
}
export const emailConfigured = () => !!(process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD)
