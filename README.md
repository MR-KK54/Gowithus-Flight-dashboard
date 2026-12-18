# Gowithus Flight Dashboard

A React/Vite dashboard with a FastAPI backend for passport, travel, and visa records. The GitHub repository contains application source only; customer records belong in the configured Supabase project.

## Team-only access

Before using this app with real records:

1. In Supabase Authentication settings, disable public sign-ups and anonymous sign-ins; invite or provision only approved team accounts.
2. Review the existing `public.passport_records`, `public.travel_events`, and `public.visa_records` schemas and their current policies. The migration at `supabase/migrations/20261218000000_team_only_access.sql` intentionally aborts before changing anything if a table is missing or any policy already exists. Review existing access controls manually rather than replacing them blindly.
3. If the migration's preconditions are satisfied, apply it using the Supabase SQL editor. It enables RLS and grants all authenticated team accounts access to the shared team records; it grants no anonymous access.
4. Configure the Supabase project URL and **publishable** key for the app. Never use a service-role key in the browser or in this deployment.

The app has no sign-up UI. Its private routes verify the Supabase access token and reject anonymous Supabase users; the dashboard is rendered only after sign-in. Browser-stored records are namespaced by Supabase user ID. Invited users share the same database records under the team-wide RLS policies.

## Deploy on Render

The root `render.yaml` and `Dockerfile` describe one web service that builds the frontend and serves it from FastAPI. The public webpage is not a public data service: Supabase sign-in, API token verification, and the RLS migration still restrict data access to authenticated team accounts.

1. Review and apply the database migration and disable public sign-ups before connecting the service.
2. In Render, create a Blueprint from this repository and provide `SUPABASE_PUBLISHABLE_KEY` when prompted. The Supabase project URL is already set in `render.yaml`. The URL and publishable key are public client configuration, not service credentials.
3. Optionally add `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, and `SMTP_FROM` for email notifications; `ALERT_EMAIL` for fallback alerts; and either `SERPAPI_API_KEY` or `AVIATIONSTACK_API_KEY` for live flight checks. Keep credentials in Render's environment settings, never in the repository.
4. Wait for the Render health check at `/api/health` to pass. Use the `onrender.com` service URL only after the service is deployed and verified.

The HTML bootstrap reads the Supabase URL and publishable key from the backend's runtime environment, so a frontend rebuild is not needed to configure them. If Supabase is not configured, the app shows a setup screen and does not render the dashboard.

## Local development

Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env`, then set the Supabase project URL and publishable key. Never commit either `.env` file.

Start the backend from `backend/` with `python -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000`; start the frontend from `frontend/` with `npm run dev`. The Vite development server proxies API calls to the backend.

Run backend tests from `backend/` with `python -m pytest`. Run frontend checks from `frontend/` with `npm run lint` and `npm run build`.
