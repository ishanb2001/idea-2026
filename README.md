# Collective — creative hub

Single-page app (`index.html`) + Node GraphQL API (`server.mjs`) + PostgreSQL (via Prisma).

## Run locally **without Docker** (if `docker: command not found`)

You still need a **PostgreSQL** database somewhere. The easiest free option is **[Neon](https://neon.tech)** (or Supabase Postgres):

1. Create a project and copy the **connection string** (it should look like `postgresql://user:pass@host/db?sslmode=require`).
2. In your project folder (`my-idea-2026`), create a file named `.env` (or copy the template — **run this exactly**):

   ```bash
   cp .env.example .env
   ```

   If that errors, create `.env` by hand and paste:

   ```env
   DATABASE_URL="postgresql://YOUR_NEON_CONNECTION_STRING"
   JWT_SECRET="use-at-least-32-random-characters-here-change-me"
   ```

3. Install, migrate, seed, start:

   ```bash
   npm install
   npm run db:setup
   ```

4. If **`Port 4000 is already in use`**, either free the port:

   ```bash
   lsof -i :4000
   kill -9 <PID>
   ```

   or start on another port:

   ```bash
   PORT=4001 npm start
   ```

5. Open **http://localhost:4000/** (or **http://localhost:4001/** if you used `PORT=4001`).

---

## Run locally **with** Docker (Postgres on your machine)

1. Install [Docker Desktop](https://www.docker.com/products/docker-desktop/) (or Docker Engine).
2. Start Postgres:

   ```bash
   docker compose up -d
   ```

3. Configure env:

   ```bash
   cp .env.example .env
   ```

   Default `DATABASE_URL` in `.env.example` matches `docker-compose.yml`.

4. Apply migrations and seed:

   ```bash
   npm install
   npm run db:setup
   ```

5. Start the server (use `PORT=4001` if 4000 is busy):

   ```bash
   npm start
   ```

6. Open **http://localhost:4000/** (or your `PORT`).

## Put it on the internet (“anyone can use it”)

You need:

1. **A host** that runs Node.js (Render, Railway, Fly.io, a VPS, etc.).
2. **A managed PostgreSQL database** (same provider or Neon, Supabase, RDS, etc.). Copy its connection string into **`DATABASE_URL`**.
3. **Secrets** on the host:
   - **`DATABASE_URL`** — Postgres URL (`postgresql://…`).
   - **`JWT_SECRET`** — long random string (e.g. `openssl rand -hex 32`).
   - **`NODE_ENV=production`**
   - **`TRUST_PROXY=1`** if the platform sits behind a reverse proxy (common).

Typical deploy steps:

- **Build**: `npm ci` → `npx prisma generate`
- **Release / migrate**: `npx prisma migrate deploy`
- **Seed** (optional, once): `node prisma/seed.js`
- **Start**: `node server.mjs`

Or build the included **`Dockerfile`** and run the container with those env vars set (your platform usually wires HTTPS and a public URL).

Your users open **your site’s HTTPS URL**; the browser loads `index.html` from that host and talks to **`/graphql`** on the same origin — no extra CORS setup when UI and API share the domain.

## Railway keeps crashing — check these first

1. **`DATABASE_URL`** — On the **web** service (not Postgres), Variables must include `DATABASE_URL`. Easiest: create Postgres in the same project, open Postgres → **Variables**, copy `DATABASE_URL`, paste into the **web** service Variables (or use Railway’s “Reference variable” to link them).

2. **`JWT_SECRET`** — On the **web** service, add a variable `JWT_SECRET` with **at least 32 characters** (e.g. run `openssl rand -hex 32` locally and paste). If it’s missing or too short, the app **exits on purpose** in production.

3. **`NODE_ENV`** — Should be `production` (Dockerfile sets this). Don’t remove `JWT_SECRET` thinking dev mode will skip the check.

4. **Logs** — Railway → your **web** service → **Deployments** → latest deploy → **View logs**. Read the **first red error**; that’s the real reason (often “Can’t reach database server” or the JWT message above).

5. **First-time categories** — After the app stays up, run seed once: **Railway shell** (or “Run command”) → `node prisma/seed.js` so forum categories exist.

## Security notes for a public site

- Use **HTTPS** (almost always provided by the host).
- Keep **`JWT_SECRET`** private and rotate if leaked.
- Consider email verification, moderation, backups, and abuse reporting before scaling community features — the app is a starting point, not a full moderation product.
