alter table public.bookings
  add column if not exists confirmation_email_status text not null default 'not_sent'
    check (confirmation_email_status in ('not_sent', 'sending', 'sent', 'failed')),
  add column if not exists confirmation_email_attempted_at timestamptz,
  add column if not exists confirmation_email_sent_at timestamptz;
