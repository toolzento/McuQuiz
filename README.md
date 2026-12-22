# CineQuiz — Movie Trivia Gaming Platform

CineQuiz is a full-stack movie trivia gaming platform built with React, TypeScript, Tailwind CSS, Express, Framer Motion, PWA support, and Supabase (PostgreSQL + Auth + Realtime Presence & Broadcast).

## Key Modules

1. **Arena & Landing Dashboard**: Cinematic dark navy/black UI with `#F97316` accents, live announcements, KPI strip, and configurable branding.
2. **Five Quiz Modes**: Standard MCQ, Emoji Puzzle, Poster Mystery, Dialogue Booth, and Timeline Reels.
3. **Server-Authoritative Quiz Engine**: Correct answers are never sent in public quiz payloads. All answers, speed bonuses, timers, and lifelines (50/50, Freeze, Skip) are validated on the server.
4. **Rewards & Progression**: XP, coins, levels, streaks, badges, Daily Challenge, and server-decided Daily Spin Wheel.
5. **1v1 Live Multiplayer**: Real **Supabase Realtime Presence + Broadcast** rooms with shareable invite links (`/?room=CODE`) and synchronized rounds.
6. **Leaderboards**: Daily, Weekly, Monthly, and All-Time rankings derived from real play activity.
7. **Tournaments & Seasons**: Active season spotlight and coin-verified tournament registration.
8. **Community Quizzes & Moderation**: User-submitted questions enter a moderation queue requiring admin approval before publishing.
9. **Admin Console**: Real Recharts analytics, Category/Movie/Question CRUD, moderation queue, **Bulk CSV / JSON / Excel (`.xlsx`) MCQ Importer** with Zod validation & deduplication, **Adsterra Slot Manager**, announcements, branding settings, and privileged audit logs.
10. **Story Card Generator**: Client-side Canvas generator exporting `1080×1920` shareable PNG result cards.
11. **PWA & Multi-Language**: Web App Manifest, service worker (`vite-plugin-pwa`), PNG icons, in-app install prompt, and `i18next` translations (English, Spanish, Hindi, French).

## Supabase Setup

1. Open your Supabase Dashboard → **SQL Editor**.
2. Copy and run the migrations sequentially (also copyable inside **Admin → Database & Logs**):
   - `supabase/migrations/0001_initial_schema.sql`
   - `supabase/migrations/0002_rls_and_security.sql`
   - `supabase/migrations/0003_functions_and_seed.sql`
3. Configure environment variables (see `.env.example`):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_PUBLISHABLE_KEY` (NO `SUPABASE_SERVICE_ROLE_KEY` required — uses user JWT + PostgreSQL RLS!)
   - `ADMIN_BOOTSTRAP_EMAIL` / `ADMIN_BOOTSTRAP_PASSCODE` (optional server-side initial admin guard)

## Local Development & Verification

```bash
npm install
npm run dev       # Starts Express + Vite full-stack server on http://localhost:3000
npm test          # Runs Vitest unit tests
npm run lint      # Runs TypeScript type-checking
npm run build     # Builds client bundle (dist/) and server bundle (server.js)
npm start         # Runs production server
```

## Security Model

- **Row Level Security (RLS)** enabled on every Supabase table.
- **`question_answers` isolated** from public quiz reads.
- **No self-assigned roles**: privileged admin actions require server-verified Supabase JWT and role checks.
- **Rate limiting** (`express-rate-limit`), **Zod validation** on every API route, **tight origin checks** on mutations, **safe Adsterra zone metadata rendering** (no raw HTML/JS injection), and **immutable audit logging**.
- **One-time admin claim** locks automatically once the first admin claims access (or overridden by `ADMIN_BOOTSTRAP_EMAIL` / `ADMIN_BOOTSTRAP_PASSCODE`).

## Deployment (GitHub + Vercel)

1. Push the repository to GitHub.
2. Connect the repository in Vercel or your Node host.
3. Configure the environment variables listed in `.env.example` in Project Settings → Environment Variables.
4. Note: Because this workspace uses Vite + React + Express (`server.ts`), deploy the static frontend via Vercel and run `server.ts` on a Node host (or adapt `/api/*` Express handlers to Vercel Serverless Functions under `api/`).
