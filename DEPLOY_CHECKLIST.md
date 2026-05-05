# PolicyPilot — Pre-Publish Checklist

These four items can only be done from outside the code. Do them at deploy time
(in the Replit deployment UI and the Clerk / Twilio dashboards) before you
publish, otherwise core features will break in production.

## 1. Clerk — switch to a production instance
- In the Clerk dashboard, create a Production instance (or promote your dev one).
- Copy the **Publishable Key** and **Secret Key**.
- On the Replit deployment, set:
  - `VITE_CLERK_PUBLISHABLE_KEY` = the production publishable key
  - `CLERK_SECRET_KEY` = the production secret key
- Why it matters: development keys carry a "Clerk has been loaded with
  development keys" warning, have strict rate limits, and use a Clerk-branded
  sign-in domain instead of yours.

## 2. Twilio — point webhooks at the production URL
- On the Replit deployment, set:
  - `PUBLIC_API_BASE_URL` = your production URL
    (e.g. `https://policypilot.replit.app` or your custom domain)
- In the Twilio console, on each phone number you use:
  - Voice "A call comes in" webhook → `${PUBLIC_API_BASE_URL}/api/twilio/voice`
  - Messaging "A message comes in" webhook → `${PUBLIC_API_BASE_URL}/api/twilio/sms`
  - Status callback URL → `${PUBLIC_API_BASE_URL}/api/twilio/status`
- Why it matters: without this, inbound calls and the Live Call Coach will
  hit your dev environment (or fail entirely) once you're live.

## 3. Production secrets — confirm they're all set
On the deployment, make sure these exist (separate from your dev secrets):
- `DATABASE_URL`
- `OPENAI_API_KEY`
- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_PHONE_NUMBER`
- `CLERK_SECRET_KEY`
- `VITE_CLERK_PUBLISHABLE_KEY`
- `PUBLIC_API_BASE_URL`

## 4. Production database — push the schema
- The deployment uses a separate production Postgres database.
- After first deploy, run a schema push against it (Drizzle `db:push`)
  so all tables exist; otherwise the app will error on missing tables.

---

Once all four are handled, hit Publish in the Replit deployment UI.
