# Booking confirmation emails

When an administrator changes a booking to **Confirmed**, Gatherwell sends a confirmation email to the booking's contact email. The admin booking list provides a retry action if delivery fails. A booking is only emailed once after a successful send.

## Set up Gmail and Netlify

1. Use a Gmail account dedicated to Gatherwell. Enable Google's 2-Step Verification and create an App Password for the app. Do not use the account's normal password.
2. In Netlify, open the project's **Manage → Keys and secrets** settings and add these variables for the production deploy. Enable the **Functions** scope for each:
   - `GMAIL_USER`: the sender Gmail address.
   - `GMAIL_APP_PASSWORD`: the Gmail App Password.
   - `SUPABASE_URL`: the Supabase project URL.
   - `SUPABASE_ANON_KEY`: the Supabase publishable/anon key used by the app.
3. Apply `supabase/migrations/20261201193000_booking_confirmation_email.sql` to the Supabase project.
4. Deploy the site and function to Netlify. Never put Gmail credentials in `supabase-config.js`, browser code, or a committed file.

The function verifies the signed-in Supabase user and requires the `admin` role before sending. It uses Gmail SMTP over TLS and does not require the Supabase service-role key.
