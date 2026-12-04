// Template pesan undangan (WhatsApp & email). Dipakai server (pengiriman) dan browser (pratinjau, "Salin pesan").
// Tulis *teks* untuk huruf tebal. Variabel: {{guest_name}} {{position}} {{company_name}} {{invitation_link}} {{event_name}} {{event_date}} {{registration_time}} {{venue}} {{venue_line}}

export const TEMPLATE_VARS = ['guest_name', 'position', 'company_name', 'invitation_link', 'event_name', 'event_date', 'registration_time', 'venue', 'venue_line'] as const

export const DEFAULT_EMAIL_SUBJECT = 'Official Invitation \u2014 {{event_name}}'

export const DEFAULT_EMAIL_BODY = `Dear *{{guest_name}}*,

{{position}}
{{company_name}}

We are delighted to invite you to join us for the *{{event_name}} Gala Dinner*.

*{{event_date}}*

Registration opens at {{registration_time}} WIB.

{{venue}}

Please access your official invitation and registration QR Code through the following link:

{{invitation_link}}

We look forward to welcoming you.

Best regards,
IBEX 2026 Committee`

export const DEFAULT_WA = `Dear *{{guest_name}}*,

{{position}}
{{company_name}}

We are delighted to invite you to the *{{event_name}} Gala Dinner*.

Date: {{event_date}}

Registration: {{registration_time}} WIB

Venue: {{venue_line}}

Your official invitation and registration QR Code are available through the following link:

{{invitation_link}}

Please present your QR Code at the registration desk upon arrival.

Thank you.

IBEX 2026 Committee`

/** Mengganti variabel. Baris yang hanya berisi variabel kosong (mis. jabatan belum diisi) dibuang, dan baris kosong beruntun dirapikan. */
export function renderTemplate(tpl: string, vars: Record<string, string>) {
  const out = tpl.replace(/\r\n/g, '\n').split('\n').flatMap(line => {
    if (!/\{\{\w+\}\}/.test(line)) return [line]
    const r = line.replace(/\{\{(\w+)\}\}/g, (_, k: string) => vars[k] ?? '')
    return r.trim() ? [r] : []
  }).join('\n')
  return out.replace(/\n{3,}/g, '\n\n').trim()
}
