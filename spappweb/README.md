# SP Ibagué — spappweb

Panel Next.js 16 para Soluciones Pinilla · Ibagué.

## Setup

```bash
npm install
cp .env.local.example .env.local
npm run dev
```

Abre http://localhost:3002

### Variables requeridas

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `SESSION_SECRET` (≥ 32 caracteres)

### Opcionales

- `SUPABASE_SERVICE_ROLE_KEY` — preferida en `createAdminClient()`
- `NEXT_PUBLIC_SITE_URL` — override de dominio público (si no, Vercel / `window.location.origin`)
- `DSTRACK_*`, `SYSTEMTRACK_*`, `IOPGPS_*` — overrides GPS

## Vercel

- **Root Directory:** `spappweb`
- Los links generados (`/contrato`, `/moto`, `/hojadevida`, `/visitador/login`) usan el dominio de Vercel automáticamente.

## Checks

```bash
npm run check:all
npm run lint
npm run build
```
