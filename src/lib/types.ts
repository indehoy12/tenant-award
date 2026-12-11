export type Role = 'superadmin' | 'admin' | 'petugas'
/** Cakupan akses akun: Tenant Award, Golf, atau keduanya (Superadmin selalu keduanya; akun lama tanpa field = keduanya). */
export type Access = 'all' | 'tenant' | 'golf'
export type RepStatus = 'terdaftar' | 'hadir' | 'tidak_hadir' | 'digantikan'
export type SendStatus = 'belum' | 'diproses' | 'diterima' | 'gagal'

export interface Profile { id: string; full_name: string; email: string; role: Role; access?: Access; is_active: boolean; created_at: string; updated_at: string }

export interface EventSettings {
  id: string; event_name: string; description: string | null; event_date: string | null; start_time: string | null; end_time: string | null
  venue_name: string | null; venue_address: string | null; google_maps_url: string | null; logo_url: string | null; banner_url: string | null
  subtitle: string | null; programme: ProgrammeItem[]
}
export interface ProgrammeItem { time: string; title: string; desc?: string; highlight?: boolean }

export interface Representative { id: string; tenant_id: string; representative_name: string; attendance_status: RepStatus; created_at: string; updated_at: string }

export interface Invitation {
  id: string; tenant_id: string; invitation_code: string; token_version: number; link_key?: string; invitation_url: string | null
  email_status: SendStatus; whatsapp_status: SendStatus; is_active: boolean; created_at: string; updated_at: string
}

export interface Tenant {
  id: string; company_name: string; contact_name: string | null; position?: string | null; company_email: string | null; whatsapp_number: string | null
  company_address: string | null; notes: string | null; created_at: string; updated_at: string; deleted_at: string | null
}
export interface TenantRow extends Tenant {
  invitations: Invitation[]
  attendance: { id: string; checked_in_at: string; representative_count: number; adjusted_representative_count: number } | { id: string; checked_in_at: string; representative_count: number; adjusted_representative_count: number }[] | null
  tenant_representatives: Pick<Representative, 'id' | 'representative_name' | 'attendance_status'>[]
}

export interface AttendanceOverview {
  tenant_id: string; company_name: string; contact_name: string | null; invitation_code: string | null; checked_in: boolean; checked_in_at: string | null
  checked_in_by_name: string | null; names_count: number; present_count: number; absent_count: number; adjusted_count: number; final_count: number; souvenir_count?: number
}
export interface CheckinHistoryRow {
  id: string; created_at: string; tenant_id: string; company_name: string; invitation_code: string | null; activity_type: string
  old_count: number | null; new_count: number | null; reason: string | null; performed_by_name: string | null
}
export interface ActivityLog {
  id: string; user_id: string | null; user_name: string | null; user_role: string | null; action: string; module: string; description: string | null
  old_data: unknown; new_data: unknown; reason: string | null; ip_address: string | null; user_agent: string | null; created_at: string
}
export interface DistributionLog {
  id: string; tenant_id: string; channel: 'email' | 'whatsapp'; recipient: string | null; status: 'diproses' | 'diterima' | 'gagal' | 'manual'
  provider_response: string | null; error_message: string | null; sent_by: string | null; created_at: string
}
export interface DashboardStats {
  total_tenants: number; invitations_created: number | null; invitations_sent: number | null; invitations_failed: number | null
  tenants_present: number; tenants_absent: number; representatives_present: number; attendance_percent: number
  email_sent: number | null; whatsapp_sent: number | null; tenants_without_invitation: number | null
}

/** Hasil pencarian check-in (fungsi backend `checkin` aksi lookup) */
export interface LookupResult {
  status: 'ok' | 'empty' | 'incomplete' | 'not_found' | 'inactive' | 'already'   // 'already' = QR sudah dipakai check-in, tidak boleh discan lagi
  company_name?: string | null
  tenant?: { id: string; company_name: string; contact_name: string | null }
  invitation?: { id: string; code: string }
  attendance?: { checked_in_at: string; checked_in_by_name: string | null; representative_count: number; adjusted: number; souvenir?: number } | null
  reps?: { id: string; name: string; status: RepStatus }[]
}
