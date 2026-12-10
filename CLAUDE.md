# CLAUDE.md — Icon Infosys E-commerce Platform

This file tells Claude how to build and maintain this project. Read it fully before writing code. When a request conflicts with this file, ask before deviating.

> **First action in a new session:** if `packages/ui/src/tokens/brand.json` does not exist yet, ask the owner for the location of the Icon Infosys logo file before building any UI (see §18).

---

## 1. Project overview

**Store name: Icon Infosys.** A production-grade, fully dynamic e-commerce platform for a computer store that sells:

- **Laptops** (with rich specs: CPU, RAM, storage, GPU, screen, OS)
- **Hardware / components** (CPUs, GPUs, motherboards, RAM, storage, PSUs, cases, cooling)
- **Software** (digital products, delivered as license keys and/or download links)
- **Accessories** (keyboards, mice, monitors, headsets, cables, bags, networking)

**Market: India.** Delivery within India only; prices in rupees (INR) including GST; the business is GST-registered in **West Bengal**; Indian English (`en-IN`) only; times shown in India Standard Time (`Asia/Kolkata`); personal data handled under India's Digital Personal Data Protection Act 2023 (DPDP). Customer copy says "cart", not "basket".

The system has three deployable parts, all self-hosted on a single **VPS**:

| App          | Purpose                                        | Example host        |
| ------------ | ---------------------------------------------- | ------------------- |
| `apps/web`   | Public storefront (customers)                  | `www.example.com`   |
| `apps/admin` | **Separately hosted** admin panel (staff only) | `admin.example.com` |
| `apps/api`   | Node.js REST API used by both front-ends       | `api.example.com`   |

Data store: **PostgreSQL**. Cache / sessions / rate limits / job queue: **Redis**.

---

## 2. Tech stack (do not change without asking)

| Concern                    | Choice                                                                                                                                            |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Language                   | TypeScript 6.0 everywhere, `strict: true` (stay below 6.1 until `typescript-eslint` supports newer versions)                                      |
| Runtime                    | Node.js 24 LTS                                                                                                                                    |
| Package manager / monorepo | npm workspaces + Turborepo                                                                                                                        |
| API server                 | Fastify 5 (`@fastify/helmet`, `@fastify/cors`, `@fastify/rate-limit`, `@fastify/cookie`, `@fastify/csrf-protection`, `@fastify/multipart`)        |
| ORM / migrations           | Prisma 7 stable, never `rc`/`dev` tags (PostgreSQL 16, `@prisma/adapter-pg`); raw SQL only via `Prisma.sql` tagged templates                      |
| Validation                 | Zod schemas shared between API and front-ends (`packages/shared`)                                                                                 |
| Storefront                 | Next.js 16 (App Router, server-rendered per request for SEO and nonce CSP; data cached in Next's data cache with tags), React 19, Tailwind CSS v4 |
| Admin panel                | React 19 SPA built with Vite + React Router + Tailwind CSS v4 + TanStack Table; static files served by Nginx on its own domain, no indexing       |
| Auth hashing               | Argon2id (`argon2` package)                                                                                                                       |
| Sessions                   | Server-side sessions in Redis, referenced by an opaque, signed, `HttpOnly` cookie (no JWTs in localStorage)                                       |
| Jobs / queues              | BullMQ on Redis (emails, image processing, payment reconciliation, stock release)                                                                 |
| Email                      | Nodemailer over SMTP (provider configurable via env); templates with React Email                                                                  |
| Images                     | `sharp` for resizing to WebP/AVIF; stored on local disk volume or S3-compatible storage (env-switchable)                                          |
| Logging                    | `pino` (JSON), request IDs, PII redaction                                                                                                         |
| Testing                    | Vitest (unit), Supertest/`fastify.inject` (API integration against a real Postgres in Docker), Playwright (E2E)                                   |
| Lint / format              | ESLint (typescript-eslint strict), Prettier, `eslint-plugin-security`                                                                             |
| Deployment                 | Docker + Docker Compose, Nginx reverse proxy, Let's Encrypt (certbot)                                                                             |
| CI                         | GitHub Actions: lint → typecheck → test → build → `npm audit` → image build                                                                       |

---

## 3. Repository layout

```
.
├── apps/
│   ├── api/                 # Fastify API
│   │   ├── src/
│   │   │   ├── modules/     # one folder per domain (see §5)
│   │   │   │   └── <module>/{routes.ts,service.ts,repo.ts,schemas.ts,*.test.ts}
│   │   │   ├── plugins/     # auth, csrf, rate-limit, error handler, prisma, redis
│   │   │   ├── jobs/        # BullMQ workers
│   │   │   ├── lib/         # pure helpers (money, slug, phone, crypto)
│   │   │   ├── config.ts    # env parsing with Zod; app fails fast on bad config
│   │   │   └── server.ts
│   │   └── prisma/{schema.prisma,migrations/,seed.ts}
│   ├── web/                 # Storefront (Next.js)
│   └── admin/               # Admin panel (Vite + React SPA)
├── packages/
│   ├── shared/              # Zod schemas, DTO types, enums, money utils
│   ├── ui/                  # Shared React components (design tokens, buttons, forms)
│   └── config/              # eslint, tsconfig, prettier presets
├── infra/
│   ├── docker/              # Dockerfiles (multi-stage, non-root)
│   ├── nginx/               # site configs, security headers, rate limits
│   ├── compose.prod.yml
│   ├── compose.dev.yml
│   └── scripts/             # backup.sh, restore.sh, deploy.sh
├── .github/workflows/
├── .env.example             # every variable documented, no real secrets
└── CLAUDE.md
```

Layering rule inside the API: **routes → service → repo**. Routes only validate input and shape output. Services hold business logic. Repos are the only layer that touches Prisma. No cross-module repo imports; call the other module's service.

---

## 4. Commands

```bash
npm install
npm run dev                  # all apps + docker compose dev (postgres, redis, mailpit)
npm run dev -w @icon/api
npm run db:migrate           # prisma migrate dev
npm run db:seed              # demo categories, products, admin user (dev only)
npm run lint && npm run typecheck
npm test                     # unit + integration
npm run test:e2e             # Playwright
npm run build
```

Before saying a task is done, run `npm run lint && npm run typecheck && npm test` and fix all failures.

---

## 5. Functional requirements (domain modules)

### 5.1 Auth & accounts (`auth`, `users`)

- **Registration** requires: full name, email, phone number, password.
  - Email: normalised (trim, lowercase), unique.
  - Phone: validated and stored in **E.164** using `libphonenumber-js`; unique. Numbers without `+` are read as Indian (+91); international numbers are accepted.
  - Password: min 10 chars, checked against a breached/common password list (k-anonymity HIBP check, fail open if service is unreachable), no arbitrary composition rules.
- **Email verification** required before checkout (signed, single-use, 24h token, stored hashed).
- **Login with email + password.** Generic error messages ("Invalid email or password"); no account enumeration on login, registration, or password reset.
- **Password reset** via emailed single-use token (hashed in DB, 30 min expiry); invalidate all sessions on reset.
- **Brute-force protection**: per-IP and per-account rate limits, progressive delay, temporary lockout, notify user by email on lockout.
- **Sessions**: rotate session ID on login and privilege change; idle timeout 30 min (storefront, extendable with "remember me" to 30 days), absolute timeout; "log out of all devices".
- Profile: edit name/phone (phone change requires re-verification), change password (requires current password), delete account (DPDP right to erasure; anonymise orders rather than hard-delete).

### 5.2 Customer addresses & billing (`addresses`)

- Customers can add, edit, delete and set default **billing** and **shipping** addresses.
- Indian addresses only (country `IN`): name, phone, address lines, city, **state/union territory** (required: it decides CGST+SGST vs IGST), and a 6-digit **PIN code** (first digit 1–9).
- Billing details never store card or bank credentials — those stay with the payment provider.

### 5.3 Catalogue (`catalog`)

- Categories as a tree (e.g., Laptops › Gaming Laptops; Components › GPUs).
- Brands.
- Products with **variants** (e.g., RAM/storage configurations, colours), each variant with SKU, price, compare-at price, stock, weight.
- **Specs as typed attributes**: attribute definitions per category (e.g., `cpu_model`, `ram_gb`, `gpu`, `screen_inches`) stored in `jsonb` with a GIN index, used for faceted filtering and comparison.
- Product types: `PHYSICAL`, `DIGITAL` (software). Digital products have a pool of license keys (encrypted at rest with AES-256-GCM, key from env) and/or signed, expiring download URLs.
- Multiple images per product, alt text required.
- Draft / published / archived status; SEO fields (slug, meta title, meta description).
- Product reviews and ratings (verified-purchase badge, moderation in admin).
- Related products, "frequently bought together", recently viewed (client-side), product comparison (up to 4 items, same category).

### 5.4 Search (`search`)

- PostgreSQL full-text search: `tsvector` generated column over name, brand, SKU, description, key specs, weighted (name/SKU > brand > specs > description); GIN index.
- `pg_trgm` for typo tolerance and autocomplete on product name/SKU.
- Faceted filters: category, brand, price range, availability, and category-specific spec attributes.
- Sorting: relevance, price asc/desc, newest, rating.
- Debounced autocomplete endpoint (top 8 suggestions), cached in Redis for 60s.
- Cursor-based pagination for listings; never `OFFSET` on large tables.
- Design `search` behind an interface so it can be swapped for Meilisearch later without touching callers.

### 5.5 Cart & wishlist (`cart`, `wishlist`)

- Guest carts (cookie-linked) merge into the user cart on login.
- Cart lines store variant ID and quantity only; **prices are always recalculated server-side** from the DB.
- Stock checked on add-to-cart and again at checkout.
- Wishlist for logged-in users; "notify me when back in stock".

### 5.6 Pricing, tax, shipping, promotions (`pricing`, `shipping`, `promotions`)

- All money stored as **integer minor units** (paise) with a currency code; never floats. Default currency INR, displayed with Indian digit grouping (`₹1,24,990`).
- GST handled per product tax class (18% for computers, parts and software; other slabs configurable); prices displayed inc. GST. Place of supply is the shipping state (billing state for digital-only orders): **CGST + SGST** (half each) when it is West Bengal, **IGST** otherwise. Tax invoices show the store's GSTIN, HSN/SAC codes, taxable value and the CGST/SGST or IGST split per line.
- Shipping methods with rules (flat, weight-based, free over threshold, click & collect). Digital-only orders skip shipping.
- Coupons: percentage/fixed, min spend, per-user and global usage limits, date window, category/product scope. Validate server-side at checkout.

### 5.7 Checkout & payments (`checkout`, `payments`)

- Checkout flow: cart review → address (billing + shipping) → shipping method → review → pay.
- **Payment via an Indian bank-based payment gateway** (UPI, netbanking; cards only if the chosen gateway handles them entirely on its side). The concrete provider (e.g. Razorpay, Cashfree, PayU) is configurable and still to be chosen (§13). Implement a `PaymentProvider` interface:
  ```ts
  interface PaymentProvider {
    createPayment(
      input: CreatePaymentInput,
    ): Promise<{ providerPaymentId: string; redirectUrl: string }>;
    getPaymentStatus(providerPaymentId: string): Promise<PaymentStatus>;
    verifyWebhook(rawBody: Buffer, headers: Record<string, string>): WebhookEvent; // throws on bad signature
    refund(input: RefundInput): Promise<RefundResult>;
  }
  ```
  Provide one real adapter (the chosen gateway) and a `MockBankProvider` for dev/tests.
- Rules:
  - Order is created as `PENDING_PAYMENT` with an **idempotency key** before redirecting to the bank.
  - Stock is **reserved** for 15 minutes; a BullMQ job releases expired reservations.
  - The browser return URL is **never** trusted to mark an order paid. Only a **verified webhook** (signature + timestamp tolerance + replay protection by event ID) or a server-to-server status check can move an order to `PAID`.
  - Webhook handler is idempotent; store every received event in `payment_events`.
  - Amount and currency in the webhook must match the order exactly; mismatches go to `PAYMENT_REVIEW` and alert admins.
  - Reconciliation job polls payments stuck in pending states.
  - Refunds (full/partial) initiated from the admin panel through the provider.
- On `PAID`: decrement stock, assign license keys for digital items, send confirmation email with invoice PDF.

### 5.8 Orders & post-purchase (`orders`, `returns`)

- Order statuses: `PENDING_PAYMENT → PAID → PROCESSING → SHIPPED → DELIVERED`, plus `CANCELLED`, `REFUNDED`, `PARTIALLY_REFUNDED`, `PAYMENT_REVIEW`. Enforce allowed transitions in one state-machine function; log every transition.
- Order snapshot: copy product names, SKUs, prices, tax and addresses into the order at purchase time.
- Customer order history, order detail, tracking number/link, downloadable PDF invoice, license keys for digital items (re-viewable, behind re-authentication).
- Returns/RMA requests for physical items within the return window, managed in admin.
- Human-readable order numbers (e.g., `ICON-2026-000123`), separate from internal UUIDs.

### 5.9 Content: posters/banners & CMS (`content`)

- Admins can **create, edit, reorder, schedule (start/end date) and enable/disable posters** (homepage hero carousel, category banners, promo strips).
- Each poster: desktop image, mobile image, alt text, headline, sub-text, CTA label + link (internal paths or allow-listed domains only), placement, priority.
- Uploads: accept only JPEG/PNG/WebP, verify by magic bytes (not extension), max 5 MB, strip EXIF, re-encode with `sharp` to responsive WebP/AVIF sizes, random file names.
- Storefront fetches active posters through Next's data cache (tagged), with on-demand revalidation (`revalidateTag`) triggered by admin changes. Pages render per request because of the nonce CSP (§7).
- Simple CMS pages (About, Delivery, Returns, Privacy, Terms) with sanitised rich text (`sanitize-html` allow-list).

### 5.10 Notifications (`notifications`)

- Transactional emails via queue: verification, welcome, password reset, order confirmation, payment failed, shipped, refund, back-in-stock, lockout alert.
- Admin alerts: new order, payment review, low stock.
- SMS is out of scope but keep the notification channel abstraction ready for it.

### 5.11 Admin panel (`apps/admin` + `admin/*` API routes)

Hosted on its own subdomain, its own session cookie, `X-Robots-Tag: noindex`, optional Nginx IP allow-list.

- **Admin auth**: separate admin user table/role, email + password + **mandatory TOTP MFA**, shorter session timeout (15 min idle, 8 h absolute).
- **RBAC** roles: `SUPER_ADMIN`, `MANAGER`, `SUPPORT`, `CONTENT_EDITOR`. Permission checks on **every** admin API route (deny by default).
- Dashboard: sales today/7d/30d, orders by status, low-stock list, recent orders.
- **Orders**: list with filters (status, date, customer, payment state), search by order number/email, view detail, update status, add tracking, add internal notes, issue refunds, resend emails, print invoice/packing slip, export CSV.
- **Customers**: list/search, view profile, addresses, orders; disable account; trigger password reset. No admin can see passwords; phone/email partially masked for `SUPPORT` role.
- **Catalogue**: CRUD for products, variants, categories, brands, attributes, images; bulk price/stock update via CSV import (validated, preview before commit).
- **Inventory**: stock levels, adjustments with reason, low-stock thresholds, license-key pool upload.
- **Posters/content**: full management as in §5.9.
- **Promotions, shipping methods, tax classes, store settings.**
- **Reviews moderation.**
- **Audit log**: every admin write action recorded (who, what, before/after diff, IP, timestamp), read-only, viewable by `SUPER_ADMIN`.

### 5.12 Storefront UX

- **Mobile-first** (full rules in §17), modern, fast, accessible (WCAG 2.2 AA): keyboard navigation, focus states, labelled forms, contrast.
- Pages: home (posters, featured, deals, categories), category listing with facets, search results, product detail (gallery, specs table, variants, stock, reviews, related), compare, cart, checkout, account area (profile, addresses, orders, wishlist, licenses), CMS pages, 404/500.
- SEO: server rendering, canonical URLs, `sitemap.xml`, `robots.txt`, Open Graph, JSON-LD (`Product`, `Offer`, `BreadcrumbList`, `Organization`).
- Performance budget: LCP < 2.5 s, CLS < 0.1, INP < 200 ms on 4G mid-range mobile; use `next/image`, lazy loading, code splitting.
- Consent banner (DPDP Act 2023): clear notice, consent as easy to refuse as to give, withdrawable from the footer; no non-essential cookies or device storage before consent.

---

## 6. Database guidelines

- UUID v7 primary keys; `created_at`, `updated_at` on every table; soft delete (`deleted_at`) only where needed (products, users).
- Foreign keys and `NOT NULL` everywhere sensible; `CHECK` constraints for money ≥ 0, quantity > 0, stock ≥ 0.
- Indexes for every foreign key and every filter/sort column used in listings; GIN for `tsvector` and `jsonb` specs; trigram index for autocomplete.
- Stock decrement and reservation inside a transaction using `SELECT … FOR UPDATE` or atomic `UPDATE … WHERE stock >= qty`.
- Migrations are forward-only, reviewed, and never edited after merge. No `prisma db push` outside local dev.
- Core tables (non-exhaustive): `users`, `admin_users`, `sessions` (Redis), `email_verifications`, `password_resets`, `addresses`, `categories`, `brands`, `attribute_definitions`, `products`, `product_variants`, `product_images`, `license_keys`, `inventory_movements`, `stock_reservations`, `carts`, `cart_items`, `wishlist_items`, `coupons`, `coupon_redemptions`, `shipping_methods`, `tax_classes`, `orders`, `order_items`, `order_status_history`, `payments`, `payment_events`, `refunds`, `returns`, `reviews`, `posters`, `cms_pages`, `audit_logs`, `settings`.
- Separate DB roles: app role (DML only, no DDL) and migration role. App never connects as superuser.

---

## 7. Security requirements (production grade — non-negotiable)

Target **OWASP ASVS Level 2** and the **OWASP Top 10**.

**Input & output**

- Validate every request body, query, param and header with Zod at the route boundary; reject unknown fields (`.strict()`).
- Prisma / parameterised queries only. Never build SQL with string concatenation.
- React auto-escaping only; `dangerouslySetInnerHTML` allowed solely for sanitised CMS HTML and for JSON-LD through the storefront's single `JsonLd` component (escaped by `serializeJsonLd`).
- Centralised error handler: generic messages to clients, details only in logs; no stack traces in production responses.

**Authentication & sessions**

- Argon2id (memory ≥ 19 MiB, iterations ≥ 2). Cookies: `HttpOnly`, `Secure`, `SameSite=Lax` (storefront) / `Strict` (admin), `__Host-` prefix.
- CSRF tokens on all state-changing requests from browsers (double-submit or synchroniser token) in addition to SameSite.
- All tokens (verification, reset, sessions) generated with `crypto.randomBytes(32)` and stored hashed (SHA-256).

**Authorization**

- Deny by default. Check ownership on every customer resource (orders, addresses, licenses) to prevent IDOR — query with `WHERE id = $1 AND user_id = $session.userId`.
- Admin permission middleware on every admin route; tests must cover forbidden cases.

**Transport & headers**

- HTTPS only, HSTS (`max-age=63072000; includeSubDomains; preload`), TLS 1.2+.
- Strict Content-Security-Policy with nonces (no `unsafe-inline` scripts), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `frame-ancestors 'none'`.
- CORS: explicit allow-list of the storefront and admin origins only, with credentials.

**Abuse protection**

- Rate limits (Redis-backed): global per IP, stricter on auth, search autocomplete, checkout, and webhooks. Also at Nginx level.
- Request body size limits; upload limits; pagination max page size 100.

**Secrets & data**

- All secrets via environment variables / Docker secrets; validated at boot; never committed, never logged.
- Encrypt license keys and payment provider tokens at rest (AES-256-GCM with key rotation support).
- Redact PII (email, phone, address, tokens, cookies, auth headers) in logs.
- Never store card numbers or bank credentials.
- DPDP Act 2023: privacy notice, consent records, data access for users, account deletion/anonymisation, grievance contact, breach notification process, data retention policy for logs (90 days).

**Supply chain**

- Lockfile (`package-lock.json`) committed; `npm ci` in CI and Docker; `npm audit --omit=dev` and Dependabot/Renovate in CI; pin Docker base images by digest; no `postinstall` scripts from untrusted packages.

---

## 8. Code standards

- TypeScript `strict`, no `any` (use `unknown` + narrowing), no non-null assertions without a comment explaining why.
- Functions small and single-purpose; services are pure where possible and receive dependencies (prisma, redis, provider) via injection for testability.
- Naming: `camelCase` vars/functions, `PascalCase` types/components, `SCREAMING_SNAKE_CASE` constants, `kebab-case` file names, DB tables `snake_case` plural (Prisma `@@map`).
- API: RESTful, versioned under `/v1`, JSON, consistent error shape:
  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "…", "details": [...] , "requestId": "…" } }
  ```
- Generate OpenAPI docs from Zod schemas (`fastify-type-provider-zod` + `@fastify/swagger`); docs route disabled in production or behind admin auth.
- Conventional Commits (`feat:`, `fix:`, `chore:` …); small focused PRs.
- No commented-out code, no `console.log` (use the logger), no TODOs without an issue reference.
- Comments explain _why_, not _what_.

### Testing rules

- Every service function: unit tests for happy path and edge cases.
- Every route: integration test including validation failure, unauthenticated, and unauthorised (IDOR / wrong role) cases.
- Must-have E2E flows: register → verify email → login → search → add to cart → checkout with `MockBankProvider` → webhook → order PAID → admin sees order and marks shipped → admin swaps homepage poster and storefront updates.
- Payment webhook tests: valid signature, invalid signature, replayed event, amount mismatch, duplicate delivery.
- Coverage target ≥ 80% on `apps/api/src/modules`.
- **Concurrency tests** for every race listed in §15.2 (fire N parallel requests with `Promise.all` and assert invariants, e.g. stock never < 0, coupon never over-redeemed, only one order paid per payment).
- **Load tests** with k6 (`infra/load/`): catalogue browse, search, add-to-cart and checkout scenarios. Targets on the production VPS size: p95 < 300 ms for catalogue/search at 200 concurrent users, 0% 5xx, no data-integrity violations.
- **Mobile E2E**: run the must-have flows in Playwright on `iPhone SE`, `Pixel 7` and desktop device profiles.

---

## 9. Performance & optimisation

- Redis caching for hot read paths (category tree, posters, product detail, autocomplete) with explicit invalidation on admin writes.
- Avoid N+1 queries: use Prisma `include`/`select` deliberately; select only needed columns.
- HTTP caching: `Cache-Control` + ETags for public catalogue endpoints; immutable hashed static assets with long max-age.
- Gzip/Brotli at Nginx; images served as WebP/AVIF in responsive sizes.
- Connection pooling: Prisma pool sized for the VPS; consider PgBouncer if needed.
- Long work (emails, image processing, PDFs) always in BullMQ workers, never in the request.

---

## 10. Deployment (VPS)

- **Docker Compose** services: `nginx`, `api`, `worker` (BullMQ), `web`, `admin`, `postgres`, `redis`, `certbot`. Only Nginx exposes ports 80/443; Postgres and Redis are on an internal network with passwords set.
- Dockerfiles: multi-stage, `node:24-alpine` (pinned digest), run as non-root, read-only filesystem where possible, `HEALTHCHECK`.
- Nginx: TLS via Let's Encrypt with auto-renewal, HTTP→HTTPS redirect, security headers, rate limiting, `client_max_body_size`, optional IP allow-list for `admin.` host.
- Health endpoints: `/healthz` (liveness), `/readyz` (DB + Redis).
- VPS hardening checklist (document in `infra/README.md`): SSH keys only, root login disabled, non-standard SSH port optional, `ufw` (allow 22/80/443 only), `fail2ban`, unattended security upgrades, Docker log rotation, time sync.
- **Backups**: nightly `pg_dump` (compressed, encrypted with `age`/GPG) to off-site S3-compatible storage, 30-day retention, plus uploaded media; documented and **tested** restore script.
- Zero-downtime-ish deploys: build images in CI, push to registry, `deploy.sh` pulls, runs `prisma migrate deploy`, then restarts services one by one.
- Monitoring: structured logs, uptime check, optional Sentry (DSN via env), disk/CPU alerts.

---

## 11. Environment variables (keep `.env.example` in sync)

```
NODE_ENV, PORT
DATABASE_URL, DATABASE_MIGRATION_URL
TEST_DATABASE_URL, TEST_DATABASE_MIGRATION_URL   # integration tests only; database name must end in _test
TEST_REDIS_URL                 # integration tests only; Redis database index other than 0
SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD           # dev seed only
REDIS_URL
SESSION_SECRET, CSRF_SECRET
INTERNAL_API_TOKEN             # shared by API and storefront server; exempts SSR from per-IP limit
ENCRYPTION_KEY                 # 32-byte base64 for AES-256-GCM
STOREFRONT_URL, ADMIN_URL, API_URL
API_INTERNAL_URL               # optional: how the storefront server reaches the API (e.g. Docker)
CORS_ORIGINS
SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM
PAYMENT_PROVIDER               # e.g. mock | <Indian payment gateway>
PAYMENT_API_BASE_URL, PAYMENT_CLIENT_ID, PAYMENT_CLIENT_SECRET, PAYMENT_WEBHOOK_SECRET
STORAGE_DRIVER                 # local | s3
MEDIA_DIR                      # local driver: media directory (public/ served, private/ never)
MEDIA_BASE_URL                 # public URL of media; defaults to API_URL/media for local, required for s3
S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY, S3_SECRET_KEY, S3_FORCE_PATH_STYLE
DEFAULT_CURRENCY=INR
SENTRY_DSN                     # optional
PASSWORD_BREACH_CHECK          # hibp (default) | off (never in production)
```

---

## 12. Build order (milestones)

Work through these in order; each milestone ends with passing lint, typecheck and tests.

1. **Foundation** — get the logo and generate brand tokens (§18), monorepo, tooling, Docker dev stack, config validation, logger, error handler, health checks, CI pipeline.
2. **Database** — Prisma schema for all core tables, migrations, seed data.
3. **Auth** — customer registration (name/email/phone), email verification, login, sessions, password reset, rate limiting, CSRF.
4. **Catalogue & search** — categories, brands, attributes, products, variants, images, full-text + trigram search, facets.
5. **Storefront core** — home, listing, product detail, search UI, compare, cart, wishlist.
6. **Account area** — profile, addresses/billing, order history.
7. **Checkout & payments** — pricing/tax/shipping/coupons, `PaymentProvider` interface, `MockBankProvider`, real payment gateway adapter, webhooks, reservations, reconciliation, invoices, digital delivery.
8. **Admin panel** — admin auth + TOTP, RBAC, dashboard, orders, customers, catalogue, inventory, posters/CMS, promotions, reviews, audit log.
9. **Notifications** — all transactional emails and admin alerts.
10. **Hardening** — CSP tuning, security tests, concurrency/edge-case test sweep against §15, k6 load tests, mobile Lighthouse (score ≥ 90 on Performance, Accessibility, Best Practices, SEO), dependency review against §16.
11. **Production deployment** — prod compose, Nginx, TLS, backups, VPS hardening docs, runbook.

---

## 13. Open decisions (ask the owner before implementing)

- Which **Indian payment gateway** to integrate (UPI/netbanking; sandbox credentials needed). Until confirmed, build against `MockBankProvider`.
- The store's **GSTIN** and registered address (West Bengal) for tax invoices.
- Transactional email provider (SMTP credentials).
- Local disk vs S3-compatible object storage for images and backups.
- Domain names (store name and branding are settled in §18).
- Couriers and return window (delivery is within India only).

---

## 14. Rules for Claude

- Do not weaken a security control to make something work; raise it instead.
- Do not add a new dependency without stating why and checking it is maintained and widely used.
- Never trust client-supplied prices, totals, stock, roles or user IDs.
- Keep `packages/shared` schemas as the single source of truth for request/response shapes.
- When adding a feature, add/adjust tests, update `.env.example` and docs in the same change.
- Prefer boring, well-understood solutions over clever ones.
- For every feature, list its edge cases (§15) before coding and cover them in tests.
- Use a vetted open-source library (§16) instead of hand-rolling anything security-, money-, or parsing-related.
- Build every screen at 360 px wide first, then enhance for larger screens (§17).

---

## 15. Edge cases, concurrency & resilience

The system must behave correctly when many requests hit it at once, when requests are repeated, and when dependencies fail. Correctness beats availability for money and stock.

### 15.1 Handling many concurrent requests

- The API is **stateless** (sessions, rate limits, caches and locks live in Redis), so it can run as multiple container replicas behind Nginx (`upstream` with `least_conn`). Start with replicas = CPU cores − 1.
- BullMQ workers run in a separate container with tuned concurrency per queue; repeatable jobs (reservation release, payment reconciliation) are scheduled by BullMQ so only one instance runs each tick.
- Use `@fastify/under-pressure` to return `503` with `Retry-After` when event-loop delay or heap exceeds thresholds, instead of falling over.
- Timeouts everywhere: server request timeout, Prisma query timeout (`statement_timeout` on the DB role), outbound HTTP timeouts (`undici` with explicit `headersTimeout`/`bodyTimeout`), Redis command timeout.
- Database: Prisma pool size tuned per replica so total connections stay under Postgres `max_connections`; add PgBouncer (transaction mode) when replicas grow.
- Graceful shutdown with `close-with-grace`: stop accepting connections, finish in-flight requests, drain BullMQ workers, close DB/Redis, then exit. Docker `stop_grace_period` ≥ 30 s.

### 15.2 Race conditions that must be impossible

| Scenario                                                                     | Required handling                                                                                                                                                                                                                    |
| ---------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Two customers buy the last unit                                              | Atomic `UPDATE product_variants SET stock = stock - $qty WHERE id = $id AND stock >= $qty` (or `SELECT … FOR UPDATE`) inside a transaction; the loser gets a clear "out of stock" error. `CHECK (stock >= 0)` as the final guard.    |
| Same email/phone registered twice at once                                    | Unique index is the source of truth; catch the unique-violation error (`P2002`) and return the same generic response as a normal duplicate.                                                                                          |
| Coupon with usage limit redeemed in parallel                                 | Conditional atomic increment of `times_used WHERE times_used < max_uses`, plus unique `(coupon_id, user_id)` when per-user limit is 1.                                                                                               |
| Double-click / retried "Place order" or "Pay"                                | Client sends an `Idempotency-Key` header (UUID generated per checkout attempt). Server stores key + request hash + response (Redis 24 h, DB for payments) and replays the original response; same key with a different body → `422`. |
| Duplicate or out-of-order payment webhooks                                   | Unique `provider_event_id`; process inside a transaction that locks the order row; ignore transitions not allowed by the order state machine; always return `2xx` for already-processed events.                                      |
| Webhook arrives before the customer returns from the bank (or never returns) | Order state is driven only by webhook/reconciliation, so the return page just polls order status.                                                                                                                                    |
| Payment succeeds after the stock reservation expired                         | Try to re-reserve stock; if unavailable, move to `PAYMENT_REVIEW`, alert admins, and offer refund or backorder — never silently lose a paid order.                                                                                   |
| Two admins edit the same product/order                                       | Optimistic locking with a `version` column; stale update → `409 Conflict` and the admin UI shows the latest data to merge.                                                                                                           |
| Two license keys assigned to one line, or one key to two orders              | Assign with `UPDATE … WHERE id = (SELECT id FROM license_keys WHERE status='AVAILABLE' AND variant_id=$1 LIMIT 1 FOR UPDATE SKIP LOCKED)`.                                                                                           |
| Cart modified in two tabs                                                    | Cart updates are per-line upserts with server-side quantity caps; responses return the full updated cart.                                                                                                                            |

### 15.3 Business edge cases (handle and test each)

- **Cart/checkout**: product archived, variant deleted or price changed since it was added to the cart → recompute at checkout, show a clear "prices/availability changed" notice and require confirmation; quantity above stock or above per-order max → cap with a message; empty cart checkout blocked; mixed digital + physical cart (shipping applies only to physical lines); digital-only cart (no shipping address required, billing still required).
- **Guest cart merge**: sum quantities, cap by stock and per-order max, drop unavailable items with a notice.
- **Money**: integer minor units only; GST calculated per line and rounded half-up to the paisa, then summed (CGST and SGST each computed per line, so they always add up to the line's GST); discounts allocated proportionally across lines with the remainder applied to the largest line so totals always reconcile; never produce negative totals; 100% discount → order still created, payment step skipped.
- **Payments**: provider timeout or 5xx → treat as **unknown**, not failed; poll status before allowing a retry; customer cancels at the bank → order `CANCELLED`, reservation released; partial refunds can never exceed captured amount (DB check on sum).
- **Digital goods**: license pool empty → block purchase of that variant (stock = available keys); low-key alert to admins.
- **Accounts**: verification/reset link reused or expired → friendly error with a resend option; email change requires verification of the new address before it takes effect; deleted/disabled user with an active session → session revoked immediately; deleting an address used by past orders is allowed (orders hold snapshots).
- **Catalogue/admin**: deleting a category or brand with products is blocked (reassign first); deleting a product with orders → archive instead; poster with end date in the past or invalid link is not shown; CSV import with bad rows → whole import rejected with a per-row error report (no partial commits).
- **Input**: Unicode/emoji in names, apostrophes and hyphens (`O'Brien`, `Anne-Marie`), Indian names (single names, initials such as `K. R. Narayanan`, Devanagari and Bengali script), very long strings (enforce max lengths in Zod and DB), leading/trailing whitespace, mixed-case emails, international phone numbers, zero-width characters stripped from search queries.
- **Listings/search**: empty results (suggest alternatives), cursor past the end, invalid filter values (ignore with 400 only on malformed input), special characters in search (`C++`, `i7-14700K`, `RTX 4070 Ti`).
- **Time**: store all timestamps in UTC (`timestamptz`); display in India Standard Time (`Asia/Kolkata`, UTC+5:30, no daylight saving); schedules entered by admins are IST.

### 15.4 Dependency failures

| Dependency down  | Behaviour                                                                                                                                            |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Postgres         | `/readyz` fails, Nginx stops routing to the instance; API returns `503`; no partial writes (transactions).                                           |
| Redis            | Fail **closed** for auth (no sessions → users must retry) and rate limiting on auth routes; storefront read endpoints fall back to DB without cache. |
| Payment provider | Circuit breaker (`opossum`); checkout shows "payments temporarily unavailable", cart preserved.                                                      |
| SMTP / email     | Jobs retry with exponential backoff (max 8 attempts), then dead-letter queue visible in admin; never block the request that triggered the email.     |
| Image processing | Upload marked `FAILED` with retry option; original never served unprocessed.                                                                         |

All outbound calls use retries with exponential backoff + jitter **only for idempotent operations**.

---

## 16. Open-source dependency policy

Use well-established, open-source libraries instead of writing your own for anything involving security, cryptography, validation, parsing, money, dates or phone numbers.

**A dependency may be added only if it:**

1. Has an OSI-approved permissive licence (MIT, Apache-2.0, BSD, ISC). No GPL/AGPL in shipped code without owner approval.
2. Is actively maintained (release or meaningful commit in the last 12 months), has broad adoption (high weekly downloads / known users), and has a responsive issue tracker.
3. Has no unresolved high/critical advisories (`npm audit`, GitHub Advisory DB) and a reasonable OpenSSF Scorecard.
4. Ships TypeScript types (bundled or `@types/*`).
5. Is the exact intended package (check name, publisher and repo link to avoid typosquats).

Record every new dependency and why it was chosen in the PR description. Prefer Node.js built-ins (`crypto`, `fetch`/`undici`, `fs/promises`) when they do the job.

**Approved libraries** (use these before looking elsewhere):

| Concern                  | Library                                                                                                                                                                                                                                                                          |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| HTTP server & plugins    | `fastify`, `@fastify/helmet`, `@fastify/cors`, `@fastify/rate-limit`, `@fastify/cookie`, `@fastify/csrf-protection`, `@fastify/multipart`, `@fastify/under-pressure`, `@fastify/swagger`, `fastify-type-provider-zod`                                                            |
| ORM / DB                 | `prisma`, `@prisma/client`                                                                                                                                                                                                                                                       |
| Validation               | `zod`                                                                                                                                                                                                                                                                            |
| Password hashing         | `argon2`                                                                                                                                                                                                                                                                         |
| TOTP MFA                 | `otplib` (+ `qrcode` for enrolment)                                                                                                                                                                                                                                              |
| Phone numbers            | `libphonenumber-js`                                                                                                                                                                                                                                                              |
| HTML sanitising          | `sanitize-html`                                                                                                                                                                                                                                                                  |
| File type detection      | `file-type` (magic bytes)                                                                                                                                                                                                                                                        |
| Image processing         | `sharp`                                                                                                                                                                                                                                                                          |
| Logo colour extraction   | `@vibrant/core`, `@vibrant/quantizer-mmcq`, `@vibrant/generator-default` (node-vibrant's core, fed pixels by `sharp`; not the `node-vibrant` meta-package, whose `jimp` loader pulls in a vulnerable `file-type`); `culori` (colour maths, contrast); `png-to-ico` (favicon.ico) |
| Redis / queues           | `ioredis`, `bullmq`                                                                                                                                                                                                                                                              |
| Logging                  | `pino`, `pino-http`                                                                                                                                                                                                                                                              |
| Resilience               | `opossum` (circuit breaker), `close-with-grace`                                                                                                                                                                                                                                  |
| Email                    | `nodemailer`, `@react-email/components`                                                                                                                                                                                                                                          |
| PDF invoices             | `@react-pdf/renderer`                                                                                                                                                                                                                                                            |
| CSV import/export        | `csv-parse`, `csv-stringify`                                                                                                                                                                                                                                                     |
| Dates                    | `date-fns`, `date-fns-tz`                                                                                                                                                                                                                                                        |
| Object storage           | `@aws-sdk/client-s3`                                                                                                                                                                                                                                                             |
| Front-end data/forms     | `@tanstack/react-query`, `react-hook-form`, `@hookform/resolvers`                                                                                                                                                                                                                |
| Accessible UI primitives | `@radix-ui/react-*` (via shadcn/ui pattern), `lucide-react` icons                                                                                                                                                                                                                |
| Carousel (posters)       | `embla-carousel-react`                                                                                                                                                                                                                                                           |
| Admin tables             | `@tanstack/react-table`                                                                                                                                                                                                                                                          |
| Testing                  | `vitest`, `@playwright/test`, `k6`                                                                                                                                                                                                                                               |

Never hand-roll: password hashing, token generation, encryption, session handling, CSRF, HTML sanitisation, CSV parsing, phone validation, or file-type detection.

---

## 17. Mobile-first design

Most customers will browse on phones. Design and build for the **smallest screen first (360 × 640)**, then progressively enhance for tablet (`md`, 768 px) and desktop (`lg`, 1024 px; `xl`, 1280 px).

**Implementation rules**

- Tailwind is mobile-first: unprefixed classes are the mobile styles; add `sm:`/`md:`/`lg:` only to enhance. Never write `max-width` media queries to "fix" mobile afterwards.
- Fluid layouts with CSS Grid/Flexbox, `clamp()` for type scale; no fixed pixel widths; no horizontal scrolling at 320 px.
- Touch targets ≥ 44 × 44 px with ≥ 8 px spacing; no hover-only interactions (everything reachable by tap and keyboard).
- Respect `env(safe-area-inset-*)` for notched phones; use `100dvh` rather than `100vh`.
- Base font size ≥ 16 px on inputs (prevents iOS zoom); body text ≥ 16 px.
- Honour `prefers-reduced-motion`. **Light theme only** — see §18.

**Mobile UX patterns**

- Header: logo, search icon expanding to full-width search, cart badge; navigation in a slide-in drawer.
- Search: full-screen overlay with recent searches and live autocomplete.
- Listings: 2-column product grid on mobile; filters and sort in a **bottom sheet** with an "Apply (N results)" button; infinite scroll with a "load more" fallback.
- Product page: swipeable image gallery with pinch-zoom, collapsible spec sections, **sticky bottom "Add to cart" bar** showing price and stock.
- Posters: separate mobile-optimised images (already required in §5.9), served via `<picture>`/`sizes`.
- Cart: slide-over mini-cart; quantity steppers sized for thumbs.
- Checkout: single column, one step per screen, progress indicator, guest-friendly, correct `type`, `inputmode` and `autocomplete` attributes (`email`, `tel`, `given-name`, `postal-code`, `address-line1`, etc.), postcode address lookup optional, errors shown inline next to the field.
- Admin panel is responsive too: tables collapse into cards on mobile so staff can check and update orders from a phone.

**Mobile performance**

- Initial JS ≤ 170 KB gzipped per route on the storefront; prefer React Server Components and keep client components small.
- Responsive images with correct `sizes`, AVIF/WebP, lazy loading below the fold, priority loading for the LCP image only.
- Fonts: self-hosted, subset, `font-display: swap`, max two families.
- Web app manifest and icons so the store can be added to the home screen (no offline checkout).
- Test on real device profiles (iPhone SE, Pixel 7, iPad) in Playwright and Lighthouse mobile; meet the Core Web Vitals budget in §5.12.

---

## 18. Branding — Icon Infosys

**Name**: "Icon Infosys" everywhere customers see the store: site title and `<title>` suffix (`Product name | Icon Infosys`), header, footer, emails (`MAIL_FROM` display name), invoices, JSON-LD `Organization`, web app manifest (`name: "Icon Infosys"`, `short_name: "Icon Infosys"`), admin panel title ("Icon Infosys Admin"). Keep the name in one place (`packages/shared/src/brand.ts`) and import it.

### 18.1 Getting the logo (ask first)

Before building any UI, **ask the owner where the logo file is** (a path in the repo, a local path, or an attachment). Do not invent a logo, use a placeholder brand colour, or guess colours.

- Format: **PNG only** (transparent background, ≥ 512 px wide). The source is `brand/logo.png` (1522 × 559, RGBA). There is no SVG version.
- Copy it to `apps/web/public/brand/logo.png` and `apps/admin/public/brand/` without editing the original.
- If there is a light-background and a dark-background version, ask for both. Only the light-background version is required, because the site is light-themed.

### 18.2 Extracting the colour theme from the logo

Write a script `packages/ui/scripts/extract-brand.ts` (run with `npm run brand:extract -- <path-to-logo>`), which:

1. Uses `node-vibrant` to get the Vibrant, Muted and Dark/Light swatches with their population counts from the PNG, then snaps each swatch to the exact most-frequent opaque logo pixel colour within a small ΔE (via `sharp` raw pixels) so tokens use the true logo colours.
2. Ignores near-white, near-black and transparent colours as brand colours (they become neutrals).
3. Picks **primary** (most dominant saturated colour), **secondary** (next most dominant colour that is clearly different, ΔE > 20) and **accent** (most vibrant remaining colour, used sparingly for highlights like sale badges). If the logo has only one colour, generate the secondary and accent as harmonious hues with `culori`, and flag that to the owner.
4. Generates a 50–950 tint/shade scale for each brand colour (in OKLCH via `culori`), plus a **neutral grey scale tinted slightly toward the primary hue**.
5. Defines fixed **semantic colours** that stay recognisable whatever the brand colours are (success green, warning amber, error red, info blue). If one clashes with or matches a brand colour, shift its hue slightly.
6. **Checks WCAG 2.2 contrast** against white: body text ≥ 4.5:1 and large text/UI elements ≥ 3:1. If the raw brand colour fails as a button background with white text, use the nearest darker shade from its scale for buttons and links. Keep the exact logo colour for decorative use only.
7. Writes `packages/ui/src/tokens/brand.json` (source of truth) and generates the Tailwind v4 theme (`packages/ui/src/tokens/theme.css`, an `@theme` block) which defines the CSS variables (`--color-primary-600`, etc.).
8. Prints a palette summary with the contrast ratios and writes `packages/ui/brand-preview.html` (swatches, buttons, a product card, header). **Show it to the owner and wait for their approval** before building on it.

Components use only token names (`bg-primary-600`, `text-neutral-900`). For actions use the role aliases, which already meet 4.5:1 with white text: `bg-primary` / `hover:bg-primary-hover` / `text-on-primary` (same for `secondary`, `accent`), `text-success`, `text-warning`, `text-error`, `text-info`; `*-logo` holds the exact logo colour for decorative use only. `theme.css` removes Tailwind's default palette, so non-brand colours do not exist. Never hard-code hex values in components. To change the brand later, re-run `npm run brand:extract` and `npm run brand:assets`.

### 18.3 Light theme only

- The storefront and the admin panel use a **single light theme. There is no dark mode.**
- Set `color-scheme: light` on `:root` and `<meta name="color-scheme" content="light">` so browsers and OS dark modes don't invert form controls.
- Do not use Tailwind `dark:` variants, `prefers-color-scheme` media queries or a theme toggle. ESLint/Stylelint should fail the build if any are added.
- Backgrounds: white and very light neutral surfaces (`neutral-50`/`neutral-100`), with brand colour used mainly for primary actions, links, active states and posters.

### 18.4 Logo-derived assets

Generate these from the logo with `sharp` (in the same script or a `brand:assets` step):

- **Square icon source**: the logo is a wide lockup, so all square icons are cropped from the orange "i" emblem on its left side (approved by the owner), never from the wordmark.
- favicons (`favicon.ico`, 32 px PNG), `apple-touch-icon` (180 px), PWA icons (192/512 px, plus a maskable icon with safe padding).
- A default Open Graph image (1200 × 630) with the logo on a white/brand background.
- A logo version for emails (PNG, hosted, with alt text "Icon Infosys") and for the PDF invoice header.
- `theme_color` in the manifest and `<meta name="theme-color">` set to the primary colour.
