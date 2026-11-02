# Supabase setup — MSPLAY

Project URL: https://swfbotcjatlnmugxduku.supabase.co

## API key handling
- Client apps may use the Supabase publishable key. It is public by design and must be paired with RLS.
- Keep the Supabase secret key exclusively in a trusted backend environment. Never commit it, place it in Android resources, or expose it to a browser/mobile client.
- Do not commit local .env files.

## Initial database migration
1. Open the Supabase Dashboard for this project.
2. Open SQL Editor → New query.
3. Paste and run `supabase/migrations/0001_initial_schema.sql`.
4. Confirm the five tables exist: profiles, subscriptions, device_sessions, app_config, audit_logs.
5. Confirm RLS is enabled on all five tables.

## Important security decisions
- New Auth users receive a profile with role=user. Public signup must not be able to assign admin.
- The client can read only its own profile, subscription rows and device-session rows.
- Clients can read only app_config rows explicitly marked is_public=true.
- Clients cannot directly create users, change roles, change subscriptions, register/revoke devices, write config, or write audit logs.
- These privileged operations must be implemented in the backend, with authorization checks. A secret key bypasses RLS and must never be shipped to the app.
- Never place Xtream/provider credentials or secret server configuration in app_config rows marked public.
