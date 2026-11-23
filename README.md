# SP Ibagué

Panel de **Soluciones Pinilla · Ibagué (Tolima)**, clon adaptado de SPsolucionesBGA con infraestructura propia (Supabase + Vercel).

## Estructura

| Ruta | Contenido |
|------|-----------|
| [`spappweb/`](spappweb/) | App Next.js 16 (App Router). Root Directory en Vercel = `spappweb` |
| [`supabase/migrations/20261122000000_init_sp_ibague.sql`](supabase/migrations/20261122000000_init_sp_ibague.sql) | Esquema completo autosuficiente (54 tablas, RPCs, triggers, storage, realtime, grants, pg_cron) |
| [`supabase/seed.sql`](supabase/seed.sql) | Catálogos base + usuario `superadmin` |
| Proyecto Supabase | Solo Ibagué: `https://mlwvpgptiechdtlxxbro.supabase.co` |

## 1. Proyecto Supabase (Ibagué)

Proyecto dedicado: **`https://mlwvpgptiechdtlxxbro.supabase.co`** (no uses BGA/Bogotá/Girardot).

1. En el SQL Editor del proyecto, ejecuta en orden:
   - `supabase/migrations/20261122000000_init_sp_ibague.sql`
   - `supabase/seed.sql`
2. Variables locales / Vercel:
   - `NEXT_PUBLIC_SUPABASE_URL=https://mlwvpgptiechdtlxxbro.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=sb_publishable_…`
   - `SESSION_SECRET=…`
   - (recomendado) `SUPABASE_SERVICE_ROLE_KEY=…`

### Aviso de seguridad (RLS)

Las tablas públicas arrancan **sin RLS**, igual que BGA: la app autentica con `iron-session` y escribe con la clave `anon` (o `service_role` en servidor si la defines). No actives RLS sin políticas o romperás el panel. Endurecimiento opcional: usar solo `SUPABASE_SERVICE_ROLE_KEY` en servidor y políticas selectivas para Realtime / hoja de vida.

## 2. Nuevo proyecto Vercel

1. Importa el repo `sp-ibague` en Vercel.
2. **Root Directory:** `spappweb`
3. Variables de entorno (Production + Preview):

```
NEXT_PUBLIC_SUPABASE_URL=https://mlwvpgptiechdtlxxbro.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=
SUPABASE_SERVICE_ROLE_KEY=
SESSION_SECRET=
```

`NEXT_PUBLIC_SITE_URL` es opcional. Los links de contrato / hoja de vida / visitador usan automáticamente el dominio de Vercel (`VERCEL_PROJECT_PRODUCTION_URL` / `VERCEL_URL`) o `window.location.origin`.

## 3. Desarrollo local

```bash
cd spappweb
npm install
cp .env.local.example .env.local
# completa NEXT_PUBLIC_SUPABASE_* y SESSION_SECRET
npm run dev   # http://localhost:3002
```

Login inicial del seed: usuario `superadmin` / contraseña `Cambiar123!` (cámbiala al entrar).

## GPS

Se mantiene el módulo de hardware (IOP GPS, DS Track, System Track) + seguimiento móvil (`users_tracking`). Credenciales por defecto en código; se pueden sobreescribir con variables `DSTRACK_*`, `SYSTEMTRACK_*`, `IOPGPS_*`.

## Qué no incluye esta sede

- Railweb (ERP externo)
- Recogidas multi-sede (otras ciudades)
- Rutas puntuales de BGA (`/neomundo`, `/jhon`, `/test`)
