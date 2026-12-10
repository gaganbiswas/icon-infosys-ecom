# Icon Infosys

E-commerce platform for a computer store: laptops, components, software and accessories.
It sells in India: prices in rupees including GST, delivery within India, Indian English.
`CLAUDE.md` is the specification (stack, security rules, milestones); read it before changing anything.

| App          | What                           | Local URL             |
| ------------ | ------------------------------ | --------------------- |
| `apps/web`   | Storefront (Next.js 16)        | http://localhost:3000 |
| `apps/admin` | Admin panel (Vite + React SPA) | http://localhost:5174 |
| `apps/api`   | REST API (Fastify 5, Prisma 7) | http://localhost:4000 |
| Mailpit      | Catches all development email  | http://127.0.0.1:8025 |

## Prerequisites

- Node.js 24 (see `.nvmrc`) and npm 11+
- Docker Desktop (or Docker Engine) with Compose

## First run

```bash
npm ci                 # exact versions from package-lock.json
cp .env.example .env   # development values; read the comments in the file
npm run infra:up       # Postgres 16 (port 5433), Redis, Mailpit, S3 mock; waits until healthy
npm run db:deploy      # apply the migrations
npm run db:seed        # demo catalogue, placeholder images, first admin (prints its password once)
npm run dev            # all apps and the background worker
```

The dev Postgres listens on **5433** so it does not clash with a locally installed PostgreSQL.
On first start it creates two roles (`infra/docker/postgres/init/01-roles.sh`): `icon_migrator`
(owns the schema, runs migrations) and `icon_app` (data only, what the API uses).
Integration tests use a separate `icon_infosys_test` database, migrate it automatically and
empty it between tests; they refuse any database whose name does not end in `_test`. They also
empty Redis database 1 (`TEST_REDIS_URL`) and refuse database 0, the one development uses.

Database rules that Prisma cannot express (CHECK constraints, partial unique indexes, append-only
and refund-limit triggers, order-number sequences) are hand-written at the end of a migration's
SQL. `test/schema.integration.test.ts` checks them, and also fails if a later migration drifts from
`schema.prisma`, leaves a foreign key unindexed or forgets the `updated_at` trigger.

## Accounts and API

Customer auth lives under `/v1/auth` (register, verify email, sign in and out, password reset).
Sessions are server-side in Redis behind an `HttpOnly` `__Host-sid` cookie. Every `POST` needs an
`X-CSRF-Token` header: get one from `GET /v1/auth/csrf`, and get a new one after signing in or out
(tokens are bound to the session). Outside production the OpenAPI document is at
`/v1/docs/openapi.json`.

Emails are queued in Redis (BullMQ) and sent by the worker (`src/worker.ts`, started by
`npm run dev`). In development they go to Mailpit: <http://127.0.0.1:8025>. New passwords are
checked against Have I Been Pwned with k-anonymity; set `PASSWORD_BREACH_CHECK=off` to work
offline (refused in production).

## Catalogue, search and media

The storefront reads the catalogue anonymously; no session or CSRF token is needed:

| Endpoint                           | What it returns                                                                                                      |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `GET /v1/catalog/categories`       | The visible category tree                                                                                            |
| `GET /v1/catalog/categories/:slug` | One category: breadcrumbs, children, spec filters                                                                    |
| `GET /v1/catalog/brands`           | Brands that have visible products                                                                                    |
| `GET /v1/catalog/products`         | Listing: `category`, `brand`, `minPrice`, `maxPrice` (paise), `inStock`, `spec=key:value`, `sort`, `cursor`, `limit` |
| `GET /v1/catalog/products/:slug`   | Product detail with live stock and related products                                                                  |
| `GET /v1/catalog/compare?id=…`     | Up to 4 products from one category, side by side                                                                     |
| `GET /v1/search?q=…`               | Full-text search with the same filters and facets; typo-tolerant fallback                                            |
| `GET /v1/search/autocomplete?q=…`  | Up to 8 suggestions                                                                                                  |

Brand and spec filters can be repeated, and facet counts ignore the facet's own selection.
Filters that don't apply are ignored; malformed input returns 400. Pages use opaque cursors,
never offsets. Responses carry `Cache-Control` and a weak `ETag`. Redis caches the catalogue for
5 minutes and listings for 60 seconds. If Redis is down, reads fall back to Postgres.
`npm run db:seed` clears that cache. Admin edits will clear it from Milestone 8.

Search uses a `tsvector` column kept up to date by triggers on products, variants and brands
(both the `english` and `simple` configurations, so stemmed words and exact codes like
`i7-14700K` match), and `pg_trgm` for typos and autocomplete.

Images go through `sharp`: the type is detected from magic bytes (JPEG, PNG or WebP, 5 MB max),
auto-rotated, stripped of metadata and re-encoded to AVIF and WebP at several widths under a
random key. `STORAGE_DRIVER` chooses where they go:

- **`local`**: files go in `MEDIA_DIR`. The API serves `public/` at `/media/` (in production,
  Nginx can serve it instead). `private/` is never served. In the Docker image `MEDIA_DIR` is the
  `/data/media` volume.
- **`s3`**: any S3-compatible bucket. Public files are fetched from `MEDIA_BASE_URL`. Locally,
  `infra:up` runs an S3 mock on port 9090 that the storage tests use.

Shopping endpoints for the storefront:

| Endpoint                                                         | What it does                                                    |
| ---------------------------------------------------------------- | --------------------------------------------------------------- |
| `GET /v1/content/posters?placement=…`                            | Active posters for the home carousel, promo strip or a category |
| `GET /v1/catalog/products/:slug/reviews`                         | Published reviews and the rating summary                        |
| `GET /v1/cart`                                                   | The cart, priced from the database with notices about changes   |
| `POST /v1/cart/items`, `PUT`/`DELETE /v1/cart/items/:variantId`  | Add, set or remove a line; returns the whole cart               |
| `GET /v1/wishlist`, `PUT`/`DELETE /v1/wishlist/items/:variantId` | Signed-in wishlist and back-in-stock alerts                     |

Guests get a cart behind an `HttpOnly` `__Host-cart` cookie; it merges into their account cart
when they sign in. Cart writes need the CSRF header like every other `POST`/`PUT`/`DELETE`.

## Storefront

`apps/web` renders every page per request, because the Content-Security-Policy carries a fresh
nonce (`src/proxy.ts`). API reads are still cached in Next's data cache with tags
(`src/lib/catalog.ts`), so pages stay fast. The storefront server reaches the API at
`API_INTERNAL_URL` and sends `INTERNAL_API_TOKEN`, which exempts it from the per-IP rate limit
that all its visitors would otherwise share. Browsers talk to `API_URL` directly, with cookies.

Pages: home, category listings with filters, deals, search, product detail, compare, cart,
wishlist, and sign-in, registration, email verification and password reset. Checkout arrives
in Milestone 7. Screens are built for 360 px first. Recently viewed products and recent
searches stay on the device, and only after the visitor accepts the consent banner (DPDP Act 2023).

End-to-end tests (`apps/web/e2e`) run against the running dev stack with the seeded catalogue,
on iPhone SE, Pixel 7 and desktop profiles:

```bash
npx playwright install chromium   # once; or set PLAYWRIGHT_CHANNEL=chrome to use installed Chrome
npm run test:e2e
```

## Commands

| Command                                   | What it does                                                    |
| ----------------------------------------- | --------------------------------------------------------------- |
| `npm run lint`                            | ESLint (zero warnings), light-theme check, Prettier check       |
| `npm run typecheck`                       | TypeScript in every workspace                                   |
| `npm test`                                | Unit + integration tests (integration needs `npm run infra:up`) |
| `npm run test:e2e`                        | Playwright storefront tests (needs `npm run dev` and the seed)  |
| `npm run build`                           | Production builds of the storefront and admin panel             |
| `npm run format`                          | Prettier, write mode                                            |
| `npm run infra:up` / `infra:down`         | Start / stop the local Docker stack                             |
| `npm run infra:reset`                     | Stop it **and delete its data volumes**                         |
| `npm run db:migrate`                      | After editing `schema.prisma`: create + apply a migration       |
| `npm run db:deploy` / `db:status`         | Apply pending migrations / show migration state                 |
| `npm run db:seed`                         | Dev demo data and the first admin; safe to re-run               |
| `npm run brand:extract -- brand/logo.png` | Regenerate colour tokens and `packages/ui/brand-preview.html`   |
| `npm run brand:assets -- brand/logo.png`  | Regenerate favicons, app icons, OG image, email/invoice logos   |

Before calling work done: `npm run lint && npm run typecheck && npm test`.

## Layout

```
apps/api        Fastify API: src/config.ts (env validation), src/app.ts, src/modules/*, prisma/
apps/web        Next.js storefront
apps/admin      Admin SPA
packages/config Shared TypeScript, ESLint and Prettier presets
packages/shared Code shared by API and front-ends: brand name, Zod request/response schemas
packages/ui     Design tokens generated from the logo, and brand scripts
infra/          Docker Compose (dev), Dockerfiles, Postgres init
brand/logo.png  The original logo (never edited)
```

## Branding

Colours come from the logo, never from hand-picked hex values. `packages/ui/src/tokens/brand.json`
is the source of truth and `theme.css` the Tailwind theme; both are generated. Tailwind's default
palette is removed, so only brand tokens exist (`bg-primary`, `text-neutral-600`, …). Light theme
only: the build fails on dark-mode code.

## Supply chain

- Exact versions only, from the committed lockfile; CI uses `npm ci`.
- `.npmrc` refuses any version published less than 7 days ago, and Dependabot waits 7 days too.
- `@icon/*` names can never be fetched from a registry (dependency-confusion guard).
- Docker images and GitHub Actions are pinned by digest / commit SHA.
