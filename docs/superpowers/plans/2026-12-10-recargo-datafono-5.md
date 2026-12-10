# Recargo Datáfono 5% Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Al elegir Datáfono, sumar 5% como recargo aparte (no abona al saldo), mostrarlo en UI, recibo y fila BERAYCRE del cuadre.

**Architecture:** Helper puro `recargo-datafono.ts` + columna `recargo_datafono` en `ventas_producto`, `ventas_moto`, `pagos`. Server recalcula. Excel/recibos emiten línea de interés si recargo > 0.

**Tech Stack:** Next.js (spappweb), Supabase Postgres, checks `*.check.ts` con `node --experimental-strip-types`.

## Global Constraints

- Medio canónico: `datafono` (label “Datáfono”).
- Recargo = `Math.round(base * 0.05)`; base abona; recargo es ingreso extra.
- Constante 5%; sin config dinámica.
- Migración remota requiere aprobación explícita antes de `apply_migration`.
- No backfill históricos.
- GREEN: `node --experimental-strip-types` sobre los `.check.ts` tocados; `npm run lint` si hay TSX.

## File map

| File | Role |
|---|---|
| `spappweb/src/lib/payments/recargo-datafono.ts` | Cálculo + label |
| `spappweb/src/lib/payments/recargo-datafono.check.ts` | Tests helper |
| `supabase/migrations/20261210120000_recargo_datafono.sql` | Columnas DB |
| `spappweb/src/lib/caja/caja-informe.ts` | Propagar `recargoDatafono` en detalle/pagos |
| `spappweb/src/lib/caja/export-cuadre-excel.ts` | Segunda fila BERAYCRE |
| `spappweb/src/lib/caja/export-cuadre-excel.check.ts` | Test fila interés |
| Actions venta/pago | Persistencia |
| Recibos | Línea interés |
| UIs cobro | Desglose |

---

### Task 1: Helper recargo

**Files:**
- Create: `spappweb/src/lib/payments/recargo-datafono.ts`
- Create: `spappweb/src/lib/payments/recargo-datafono.check.ts`

**Produces:**
- `RECARGO_DATAFONO_PCT = 0.05`
- `esMedioDatafono(medio: string | null | undefined): boolean`
- `calcularRecargoDatafono(basePesos: number): number`
- `totalConRecargoDatafono(basePesos: number): number`
- `recargoDatafonoParaMedio(medio, base): number` — 0 si no datafono
- `interesDatafonoLabel(basePesos: number): string` → `INTERES POR PAGO CON TARJETA DE CREDITO 5% (5,300,000)`

- [ ] **Step 1:** Write check con casos 5_300_000→265_000, 0→0, 1→0, 10→1, no-datafono→0
- [ ] **Step 2:** Implement helper
- [ ] **Step 3:** Run `node --experimental-strip-types src/lib/payments/recargo-datafono.check.ts` → ok
- [ ] **Step 4:** Commit

---

### Task 2: Migración DB

**Files:**
- Create: `supabase/migrations/20261210120000_recargo_datafono.sql`

```sql
ALTER TABLE public.ventas_producto
  ADD COLUMN IF NOT EXISTS recargo_datafono integer NOT NULL DEFAULT 0
  CHECK (recargo_datafono >= 0);

ALTER TABLE public.ventas_moto
  ADD COLUMN IF NOT EXISTS recargo_datafono integer NOT NULL DEFAULT 0
  CHECK (recargo_datafono >= 0);

ALTER TABLE public.pagos
  ADD COLUMN IF NOT EXISTS recargo_datafono integer NOT NULL DEFAULT 0
  CHECK (recargo_datafono >= 0);
```

- [ ] **Step 1:** Escribir archivo migración
- [ ] **Step 2:** Pedir aprobación y aplicar en proyecto Ibague (`user-supabase` / `mlwvpgptiechdtlxxbro`)
- [ ] **Step 3:** Commit archivo

---

### Task 3: Cuadre Excel — segunda fila

**Files:**
- Modify: `spappweb/src/lib/caja/caja-informe.ts` — `CajaDetalleLinea.recargoDatafono?: number`, `CajaPagoConfirmadoRow.recargoDatafono?: number`; mapear desde raw
- Modify: quien carga ventas/pagos en caja (actions/grafo) para seleccionar `recargo_datafono`
- Modify: `export-cuadre-excel.ts` — tras cada línea/pago con `recargoDatafono > 0`, push fila `interesDatafonoLabel(base)` en BERAYCRE
- Modify: `export-cuadre-excel.check.ts`

**Consumes:** helper Task 1  
**Produces:** Excel con dos filas BERAYCRE (base + interés)

- [ ] Write failing check (datáfono 5_300_000 + recargo 265_000 → 2 filas, total beraycre 5_565_000)
- [ ] Implement
- [ ] Run check → ok
- [ ] Commit

---

### Task 4: Persistencia server actions

**Files:**
- `venta-producto-actions.ts` — save + abono: `recargo_datafono = recargoDatafonoParaMedio(medio, base)`; abono suma al campo
- `venta-moto-actions.ts` — igual
- `payment-comprobante-actions.ts` (+ otros insert de `pagos` con datafono: visita, primer pago, credito-operaciones)

**Regla:** siempre recalcular en server; `pagos.monto` / `monto_pagado` = base.

- [ ] Implement + smoke typecheck/lint paths tocados
- [ ] Commit

---

### Task 5: Recibos

**Files:**
- `venta-producto-receipt.ts`, `venta-moto-receipt.ts`, `credito-pago-receipt.ts`
- Call sites que pasan data al recibo

Cuando `recargoDatafono > 0`: línea interés + total = base + recargo; mostrar medio Datáfono.

- [ ] Implement
- [ ] Commit

---

### Task 6: UI desglose Datáfono

**Files:**
- `venta-manager.tsx`, `caja-productos-manager.tsx`, `vender-moto-sheet.tsx`, `abono-venta-producto-dialog.tsx`
- `payment-comprobante-dialog.tsx`, `cobro-dialog.tsx`, `caja-visitas-panel.tsx` (+ ficha cliente si cobra)

Al elegir Datáfono mostrar Base / Recargo 5% / Total a cobrar. Al cambiar de medio, ocultar y recargo 0.

- [ ] Implement
- [ ] `npm run lint` sobre cambios
- [ ] Commit

---

### Task 7: Verificación final

- [ ] Correr checks de payments + export-cuadre-excel
- [ ] Confirmar migración aplicada
- [ ] Resumen para el usuario
