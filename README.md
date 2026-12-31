# MarketMind AI

MarketMind is a public landing page and authenticated workspace for turning a focused strategy question into grounded market intelligence, audience context, opportunity direction, and campaign strategy. It keeps evidence, interpretation, hypotheses, and unknowns visibly separate. When live intelligence or synthesis is unavailable, the product stays honest and never invents output.

## Run locally

```text
node server.mjs
```

Then open [http://localhost:4173](http://localhost:4173).

## Architecture

- `index.html` — document shell
- `styles.css` — dark editorial design system, responsive layout, focus states, and reduced-motion support
- `js/models.js` — structured BrandProfile, BrandVoice, Strategy, AudienceProfile, OpportunityRadar, and CampaignStrategy contracts
- `js/storage.js` — local-only persistence for brand context, strategy drafts, and Workspace defaults
- `js/auth.js` — browser Firebase Auth adapter with session persistence, verification, password recovery, and friendly error states
- `js/auth-routes.js` — public/protected route decisions and legacy hash mapping
- `js/repository.js` — user-owned Firestore workspace/strategy repository, JSON-safe serialization, and conflict-safe local migration
- `js/research-history.js` — bounded per-strategy research snapshots and run audit metadata
- `js/audience-review.js` — stable audience claim identity, review state, regeneration merge rules, review coverage, and Radar eligibility
- `firebase/firestore.rules` — Firebase ownership rules for each user workspace and its strategy subcollection
- `js/client/` — browser-safe context and presentation helpers; no credential or provider configuration code
- `js/services/ai.js` — server-only synthesis adapter and structured response parsing
- `js/services/research.js` — server-only research planning, provider adapters, normalization, quality, freshness, deduplication, and evidence validation
- `js/services/audience.js` — evidence preparation, audience synthesis, coverage calculation, unsupported-claim rejection, and research-light fallback
- `js/services/opportunity.js` — readiness checks, evidence preparation, normalization, weighted scoring, confidence, contradictions, freshness, and diversification
- `js/services/campaign.js` — selected-opportunity preparation, campaign normalization, evidence linkage, confidence downgrades, territory deduplication, regeneration merging, and user overrides
- `server/config.mjs` — server-only environment configuration boundary for internal adapters plus the public Firebase runtime config
- `server/firebase-auth.mjs` — dependency-free Firebase ID-token signature and claim verification for server requests
- `server/feedback.mjs` — bounded, sanitized beta-feedback payloads
- `server/usage-limits.mjs` — invite-only/public access policy, durable per-user and global daily caps, kill switch
- `server/security-headers.mjs` — CSP and other security headers shared by Vercel and the local server
- `server/static-files.mjs` — the allowlist of public static files
- `privacy.html`, `terms.html`, `404.html` — static legal and not-found pages
- `server.mjs` — local HTTP/SSE boundary; intelligence streams require a verified Firebase bearer token
- `functions/` — optional Firebase Auth blocking function for the invited-beta email allowlist (not deployed)
- `scripts/check.mjs` — source presence and obvious-secret checks
- `tests/` — model, evidence, opportunity, campaign, and integration contract tests

## Product surface

Public entry: landing, sign in, sign up, verify email, forgot password, and reset password. After verification, the protected workspace uses a guided progression rail: Strategy → Market Intelligence → Audience Intelligence → Opportunity Radar → Campaign Strategy. Brand Voice and Workspace settings live in the account menu. Completed stages remain available for review, while future stages expose their prerequisites.

Available in the workspace: Dashboard, New Strategy, Market Intelligence, Audience Intelligence with claim-level approve/edit/reject/needs-validation review, review filters and coverage, Opportunity Radar gated to current reviewed audience claims, Campaign Strategy Studio, Brand Voice Studio, Workspace settings, local backup migration, research history, source inspection, evidence-aware audience sections, strategic radar lenses, ranked opportunities, comparison, selection state, validation plans, stale-research notices, selected-opportunity campaign handoff, campaign foundations, creative territories, concept development, channel roles, content pillars, measurement questions, risks, kill criteria, editable strategic overrides, source-quality reasons, provider-excerpt boundaries, and retained research-run snapshots.

Production execution remains intentionally out of scope. Caption writing, social posts, scripts, image prompts, shot lists, storyboards, content calendars, publishing, analytics, and learning loops are not seeded or generated.

## Firebase and internal environment configuration

The public app reads only the Firebase web configuration from `GET /api/public-runtime-config` (with `/api/public-config` retained as an alias). These values identify the browser app and are safe to expose; Firebase security rules protect the user-owned data. Enable Email/Password in Firebase Authentication, create a Cloud Firestore database, deploy `firebase/firestore.rules`, add the app origin to Firebase’s authorized domains, and set the Firebase email templates’ custom action URL to the app origin so its web action handler can receive `mode` and `oobCode`. Copy `.env.example` to `.env` or provide the same variables through the process environment. Firebase Admin service-account credentials are not used by this browser app and must never be sent to the client.

Provider credentials are server-side only. Set environment variables in the process that runs `node server.mjs`; never put them in Workspace fields, browser storage, request bodies, or client bundles. Intelligence requests carry only the Firebase ID token to the server; the server verifies its signature, issuer, audience, expiry, and email-verification claim before calling internal providers. Firebase signing certificates are cached server-side and no Firebase Admin credential is sent to the browser.

Research evidence uses provider-supplied excerpts only. Each source retains its search angle, retrieval time, publication date when available, freshness, and heuristic quality reasons. Quality labels help a reviewer decide what to inspect; they are never presented as independent verification. A strategy retains the latest research snapshot plus up to five prior run snapshots, including unavailable attempts, for auditability without unbounded JSON growth.

Audience claims are normalized with stable IDs and review keys. New and legacy claims start as pending; reviewed decisions carry across regeneration by review key, while unmatched reviewed claims are retained in a bounded review archive. Opportunity Radar accepts only approved or explicitly revalidated edits that remain observed or inferred, map to valid current source IDs, and match the current research version. No additional database migration is required for these JSONB fields.

Supported internal variables are:

- `AI_PROVIDER`, `AI_BASE_URL`, `AI_MODEL`, `AI_API_KEY`
- `SEARCH_PROVIDER`, `SEARCH_API_KEY`

The browser sends strategy context plus its Firebase ID token to the local server. The server authenticates the request, reads internal provider variables, calls internal adapters, and returns only normalized product results or the friendly fallback messages shown in the UI.

After the first verified sign-in, MarketMind checks for existing local data. It shows a migration summary, fills empty remote workspace/brand fields from local values, imports local strategies only when their IDs do not conflict, and retains the local browser copy as a backup. The per-user migration marker is stored locally; choosing Skip records the decision without deleting local data.

## Access modes: invite-only beta and public release

Every provider-spending stream route (`/api/research|audience|opportunities|campaign/stream`) passes the same server gate after the Firebase ID token is verified (`server/usage-limits.mjs`):

| Env | Effect |
| --- | --- |
| `BETA_ACCESS_MODE=invite-only` (default) | Only `BETA_ALLOWED_EMAILS` may generate. Empty or missing list denies everyone (fails closed). |
| `BETA_ACCESS_MODE=public` | Any verified account may generate, capped per UTC day by `PUBLIC_DAILY_USER_LIMIT` (default 12) and `PUBLIC_DAILY_GLOBAL_LIMIT` (default 150). Allowlisted emails are capped when public access is enabled. |
| `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` + `KV_REST_API_TOKEN`) | Durable counter for the public caps. **Required for public mode**: without it, a store outage, or a cap of 0, public generation returns 503 for everyone. |
| `GENERATION_DISABLED=true` | Kill switch: pauses all generation, including allowlisted accounts. |
| `PUBLIC_GENERATION_ENABLED=true` | Explicit release approval for public generation. Default off. Requires positive caps, durable quota and configured providers. |
| `MM_FREE_PROFILE=groq-tavily` | Required for public generation on Vercel production. Set sensitive server-only `MM_GROQ_KEY` and `MM_TAVILY_KEY`. Limits are at most four stages per account and eight sitewide per UTC day. Research uses three basic searches. Keep provider overages off. |

A run is counted only after its request body carries a strategy context, right before provider work starts. Each stage run (research, audience, radar, each campaign generation) counts as one. Refusals return `{ error, code }` with `403` (not allowlisted), `429` + `Retry-After` (daily limit), or `503` (paused or public mode not ready). The per-instance burst limiter (10 per minute, 50 per day per account) still applies to everyone. `GET /api/public-runtime-config` exposes only `{ mode, generationEnabled, dailyLimit, compact? }` so the sign-up page can describe the current access honestly.

### Optional Firebase blocking function

The repository also contains an optional Firebase Auth `beforeUserCreated` blocking function that rejects sign-ups outside the allowlist. It is not deployed (Auth blocking functions need the Blaze plan), and the server gate above is the enforcement point. If you ever deploy it, keep it out of a public release:

```text
firebase use <your-firebase-project>
firebase functions:secrets:set BETA_ALLOWED_EMAILS
firebase deploy --only functions
```

The workspace account menu and the `?` button open a feedback form. `POST /api/feedback` requires a verified Firebase session, accepts only bounded category/message/route fields, is rate limited to 10 per hour per account, and emits a feedback ID plus a sanitized structured log entry. It does not persist tokens, provider responses, or full strategy payloads.

## Security headers and static output

`server/security-headers.mjs` defines the CSP, HSTS, `X-Frame-Options`, `nosniff`, `Referrer-Policy`, `Permissions-Policy` and COOP. `vercel.json` carries the same values (a test keeps them in sync) and the local server applies them. The CSP forbids inline scripts, so `index.html` loads its boot code from `js/boot/`. If you add a third-party script or API, add its host to the CSP.

Vercel builds with `npm run build:web`, which writes only public files to `dist/`. `npm run build` additionally writes the `dist/server` worker bundle for other hosts; never point a static host at that output. The public files are listed in `server/static-files.mjs`, which the local server also uses as its allowlist.

## Release checks

Before promoting a Vercel deployment, run:

```text
npm test
npm run lint
npm run build
```

Check signup, verification, workspace initialization, migration, feedback, sign-out and password reset with a test account. On previews, test the fixed sample and draft recovery. Verify that live generation stays disabled.

### Public launch

1. Keep `BETA_ACCESS_MODE=public` and `GENERATION_DISABLED=true` while testing. Confirm the public runtime config reports generation disabled.
2. Verify durable Redis credentials and set per-account and global daily limits. Confirm the provider budgets and the exact endpoint accepted by `publicProvidersApproved`.
3. Before enabling paid calls, obtain approval for a restricted live test. Use an isolated, non-preview test environment with fictional data and a verified test account. Check all four generation routes, evidence links, saved results, quota enforcement and provider failures.
4. Only after acceptance and approval, enable public generation and clear the kill switch. To pause, set `GENERATION_DISABLED=true` and redeploy.

### Local browser checks

Install Python Playwright and Chrome or Chromium. Set `CHROME_BIN` to override browser detection. From the project root run `for file in tests/browser/*.py; do python "$file" || exit 1; done`. The checks use simulated accounts and local test data.
