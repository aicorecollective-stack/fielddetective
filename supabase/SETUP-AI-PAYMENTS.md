# AI quota and paid extra identifications — setup

Without steps 1–2 `/api/ai` answers `quota_not_configured` (AI identification stops working). Do them BEFORE merging to main.

1. Supabase → SQL Editor → run `supabase/ai_quota.sql` (safe to re-run).
2. Vercel → Settings → Environment Variables (Production AND Preview):
   - `SUPABASE_SERVICE_ROLE_KEY` — Supabase → Project Settings → API → service_role key. Secret: never use the `NEXT_PUBLIC_` prefix.
   - `AI_FREE_PER_DAY` — optional, default 3.
3. Payments (Viva Wallet Smart Checkout). Without these, the buy buttons stay hidden and the daily limit still works:
   - `VIVA_ENV` — `demo` while testing, `live` for real payments.
   - `VIVA_CLIENT_ID`, `VIVA_CLIENT_SECRET` — Viva → Settings → API Access → Smart Checkout Integration.
   - `VIVA_SOURCE_CODE` — your payment source code (4 digits). Set its Success URL to `https://<your-domain>/?paid=1` and the Failure URL to `https://<your-domain>/`.
   - `VIVA_MERCHANT_ID`, `VIVA_API_KEY` — Viva → Settings → API Access → Basic Authentication (used only to verify the webhook).
   - Webhook: Viva → Settings → API Access → Webhooks → add event "Transaction Payment Created" with URL `https://<your-domain>/api/pay/webhook`.
4. Prices live in `lib/packs.js` (placeholders: 30 for 2.99 EUR, 100 for 7.99 EUR). Change them before going live.
5. Test in demo mode with Viva's demo cards before switching `VIVA_ENV` to `live`.
