# Kharcha — chat-based expense tracker

Type your expenses the way you would in ChatGPT ("paid rent 17k, netflix 199 unpaid, keep 23k optional").
Groq (an AI) turns them into proper entries (paid / unpaid / optional), and the app shows:

- **Earned, spent, still to pay** for any month
- **Needed this month** = everything still unpaid + your buffer (default ₹5,000)
- **Next month forecast** from your monthly items (rent, SIP, salary…)
- Chat history saved per user, with **Undo** on every change the chat makes

The AI never adds numbers up itself. It only calls tools, and all totals are calculated in
`src/lib/finance.ts` (covered by tests).

## Tech

Next.js 16 (App Router) · Tailwind 4 · Auth.js v5 (Google + username/password) · Prisma 7 + Postgres (Neon) ·
Vercel AI SDK + Groq (`@ai-sdk/groq`, model `openai/gpt-oss-120b`) · Recharts · Vitest

## Run locally

```powershell
npm install
npm run db:local          # starts the local Postgres in the background
```

Copy the `TCP` URL it prints (postgres://postgres:postgres@localhost:…/template1?sslmode=disable) into
`.env.local` as `DATABASE_URL`, add your Groq key as `GROQ_API_KEY` (it starts with `gsk_`), then in a second terminal:

```powershell
npx prisma migrate dev
npm run dev
```

Open http://localhost:3000, create an account and start chatting.

Other commands: `npm test` (unit + chat integration tests, needs the DB running), `npm run db:studio`
(view and edit your data in the browser).

### After restarting your computer

The local database stops when the computer restarts. If the app shows a Prisma
`ECONNREFUSED` error, start it again (your data is kept), then run the app:

```powershell
npm run db:local
npm run dev
```

## Deploy to Vercel

1. Push this folder to a GitHub repo and import it in Vercel.
2. **Database:** Vercel project → Storage → Create → **Neon** → connect to the project. This adds
   `DATABASE_URL` and `DATABASE_URL_UNPOOLED`.
3. **Environment variables** (Settings → Environment Variables):
   - `AUTH_SECRET`: run `npx auth secret` and paste the value
   - `GROQ_API_KEY`: your Groq key from https://console.groq.com/keys
   - `GROQ_MODEL`: optional, defaults to `openai/gpt-oss-120b`
   - `AUTH_GOOGLE_ID` / `AUTH_GOOGLE_SECRET`: optional, see below
4. Deploy. The build runs `prisma migrate deploy`, so the tables are created automatically.

### Google login (optional)

1. https://console.cloud.google.com → APIs & Services → Credentials → Create credentials → OAuth client ID
   → Web application.
2. Authorised redirect URIs:
   - `https://YOUR-APP.vercel.app/api/auth/callback/google`
   - `http://localhost:3000/api/auth/callback/google` (for local testing)
3. Put the client ID and secret in `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`, then redeploy.
   The "Continue with Google" button only appears when both are set.

## Groq free plan limits

The free plan allows about 8,000 tokens per minute, roughly **2 chat messages a minute** (each message is
about 4,000 tokens). A normal reply takes 1–5 seconds. If you send messages faster, the app waits and retries
(the chat shows "Still working…"), or asks you to wait a minute. Upgrading to Groq's paid Developer plan
removes this limit.

## How statuses work

| | Counted in totals | Not counted |
|---|---|---|
| Expense | **Paid**, **Unpaid** | **Optional** (wishlist / maybe) |
| Income | **Received**, **Expected** | **Optional** (may or may not come) |

Monthly items are only projected into **future** months. For the current month, use
"+ Add monthly items to this month" (or ask the chat) so you control what's in it.
