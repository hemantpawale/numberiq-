# NumberIQ — Mobile Number Intelligence & Verification

Enterprise-grade Indian mobile number intelligence, operator lookup, MNP-aware verification, bulk spreadsheet processing, analytics, and administration powered by the official **Datayuge Operator Lookup API** (V4 & V1).

## Quick Start (Local Development)

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy `.env.example` to `.env.local` and optionally set secrets:
   ```bash
   cp .env.example .env.local
   ```
3. Start the development server:
   ```bash
   npm run dev
   ```
4. Open [http://localhost:3000](http://localhost:3000).
   - Default local Super Admin: `admin@numberiq.local` / `Admin@12345` (override via `INITIAL_ADMIN_EMAIL` / `INITIAL_ADMIN_PASSWORD` in `.env.local`).
   - Production never uses a default password — always set `INITIAL_ADMIN_PASSWORD`, `AUTH_SECRET`, and `ENCRYPTION_KEY`.

## Database & Persistence

- **Production (Railway / Docker):** Full PostgreSQL Prisma schema provided at `prisma/schema.prisma` (23 entities including RBAC, Agencies, Contacts, Verification Jobs/Items/Results, Provider Configurations, API Usage Logs, Automation Rules/Runs, Notifications, Audit Logs, Sessions, and Settings).
- **Zero-config local dev:** Built-in persistent SQLite database (`data/numberiq.db`) via Node.js `node:sqlite` with WAL mode, foreign keys, and automatic schema bootstrap. No data is stored in browser `localStorage` as a primary database.

## Datayuge API Configuration

1. Sign in as **Super Admin**.
2. Open **Administration → API Configuration** (`/admin/api-config`).
3. Choose **API Version** (`V4` recommended, `V1` supported).
4. Enter your **account-specific endpoint path** provided by Datayuge after subscription (do **not** invent a path).
5. Enter your **Datayuge API Key** (stored encrypted with AES-256-GCM; never exposed in browser calls or logs).
6. Uncheck **Demo Mode**, enable **Live Provider**, click **Save Configuration**, and run **Test API Connection** with an authorized 10-digit Indian mobile number.

## Scripts

- `npm run dev` — Start Next.js dev server
- `npm run build` — Production build
- `npm run start` — Start production server
- `npm run lint` — ESLint checks
- `npm test` — Run Vitest unit & adapter tests

## Deployment (Docker / Railway)

```bash
docker compose up --build -d
```

For Railway deployment:
1. Provision **PostgreSQL** and **Redis** services.
2. Deploy this repo as the web service using the included `Dockerfile`.
3. Set `DATABASE_URL`, `REDIS_URL`, `AUTH_SECRET`, `ENCRYPTION_KEY`, `INITIAL_ADMIN_EMAIL`, and `INITIAL_ADMIN_PASSWORD`.
4. Mount a durable volume at `/app/storage` (and `/app/data` if using SQLite) so uploaded files and generated reports persist across deployments.
5. Verify readiness at `GET /api/health`.
