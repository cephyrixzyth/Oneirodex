export interface BackupRow {
  name: string
  size_bytes: number
  created_at: string
  has_files: boolean
}

export interface BackupSettings {
  auto: boolean
  every: 'day' | 'week'
  weekday: number
  hour: number
  keep: number
  include_files: boolean
  folder: string
}

export interface BackupSummary {
  settings: BackupSettings
  folder: string
  default_folder: string
  time_zone: string
  next_run_at: string | null
  last_error: string | null
  last_error_at: string | null
  backups: BackupRow[]
  restore: {
    pending: string | null
    last: { name: string; ok: boolean; message: string; at: string } | null
  }
}
