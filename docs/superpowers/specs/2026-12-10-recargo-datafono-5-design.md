# Recargo Datáfono 5% — Design

Fecha: 2026-12-10  
Proyecto: sp-ibague / spappweb  
Estado: aprobado en brainstorming

## Problema

Cuando un cliente paga con tarjeta (Datáfono), el negocio cobra un 5% adicional sobre el monto del abono/cobro. Hoy ese recargo no existe en el sistema: el operador debe sumarlo a mano y, como en el caso del 9 de diciembre (Sara), a veces queda solo en el cuadre nocturno y no en el recibo.

## Objetivo

Al seleccionar medio **Datáfono**:

1. Calcular automáticamente el 5% sobre la **base** del cobro.
2. Mostrar el desglose en la UI de cobro.
3. Imprimirlo como **línea aparte** en el recibo.
4. Exportarlo como **fila aparte** en el cuadre Excel (columna BERAYCRE).
5. Que la base sea lo único que abona a producto/crédito; el 5% es ingreso extra.

## Decisión de producto

| Pregunta | Respuesta |
|---|---|
| ¿El 5% suma al saldo/abono? | No. Es recargo aparte (opción A). |
| ¿En qué flujos? | Todos los cobros con Datáfono: tienda, moto contado, abonos, cuotas de crédito, visitas, primer pago. |
| ¿Cómo se ve? | Línea aparte en recibo y en cuadre (como Sara). |
| ¿Medio en código? | `datafono` (label UI: “Datáfono”). No existe medio “tarjeta”. |
| ¿Backfill históricos? | No. |

## Enfoque elegido

**Recargo persistido en cada cobro** (no solo UI/impresión).

- Helper único: `recargoDatafono(basePesos) => Math.round(basePesos * 0.05)`.
- Campo `recargo_datafono` (integer, default 0) en las tablas de cobro relevantes.
- Servidor **recalcula** el recargo a partir de base + medio (no confía en el cliente).
- Si medio ≠ `datafono` → `recargo_datafono = 0`.

### Enfoques descartados

- Solo UI/impresión sin persistir: desalinea recibo, historial y Excel.
- Segunda fila inventada en `caja_movimientos`: esa tabla es solo efectivo; ensucia el modelo.

## Modelo de datos

Migración Supabase añadiendo `recargo_datafono integer not null default 0` a:

- `ventas_producto`
- `ventas_moto`
- `pagos`

Constraints / reglas de aplicación:

- `recargo_datafono >= 0`.
- Si `medio_pago` / `medio_pago_admin` ≠ `datafono` → debe quedar 0 (enforce en server actions; opcional check en DB si es práctico).
- Abonos a tique de tienda (`addAbonoVentaProducto`):
  - `monto_pagado` del tique aumenta solo por la **base** del abono.
  - Si el abono es Datáfono, se **suma** `calcularRecargoDatafono(baseAbono)` a `ventas_producto.recargo_datafono`.
  - El cuadre emite la fila de interés a partir del `recargo_datafono` acumulado de esa venta (una línea de interés por venta con recargo > 0), sin mezclar el recargo dentro del monto del producto.

No se cambia el CHECK de medios (`datafono` ya existe).

## Regla de cálculo

```
base            = monto del cobro/abono/cuota (sin 5%)
recargo         = Math.round(base * 0.05)   // COP enteros
total_a_cobrar  = base + recargo            // lo que pasa por el datáfono
abono_a_saldo   = base                      // producto / crédito / moto
```

Ejemplo (caso Sara):

- Base abono: $5.300.000 → en sistema pueden ser 2 facturas de $2.650.000.
- Recargo: $265.000.
- Total datáfono: $5.565.000.
- Lo que reduce el valor de las motos: $5.300.000.

Al cambiar de Datáfono a otro medio en la UI, el recargo vuelve a 0 y se oculta el desglose.

## Flujos a tocar

### Ventas / tienda / moto

- UI: `venta-manager.tsx`, `caja-productos-manager.tsx`, `vender-moto-sheet.tsx`, `abono-venta-producto-dialog.tsx`.
- Actions: `saveVentaProducto`, `saveVentaMoto`, abono tienda.
- Validación `pagado ≤ total` sigue usando **base** (no total con recargo). Hoy el server rechaza `pagado > total`; eso se mantiene sobre la base. El recargo no se mete en `total` del carrito; vive en `recargo_datafono`.

### Crédito / visitas / primer pago

- UI: `payment-comprobante-dialog.tsx`, `cobro-dialog.tsx`, `caja-visitas-panel.tsx`, cobros desde ficha cliente.
- Actions: `confirmPagoConComprobante` y equivalentes de visita/primer pago.
- `pagos.monto` = base; `pagos.recargo_datafono` = recargo.
- El saldo del crédito / tarifa baja solo por `monto`.

### Helper canónico

Nuevo módulo (o extensión de `medios-pago.ts` / util caja), p. ej. `src/lib/payments/recargo-datafono.ts`:

- `RECARGO_DATAFONO_PCT = 0.05`
- `esMedioDatafono(medio)`
- `calcularRecargoDatafono(base)`
- `totalConRecargoDatafono(base)`
- Texto de línea: `interesDatafonoLabel(base)` →  
  `INTERES POR PAGO CON TARJETA DE CREDITO 5% (${base formateado o sin separadores, consistente con cuadre Sara})`

## UI

Al seleccionar Datáfono:

1. Mostrar desglose: Base / Recargo datáfono 5% / Total a cobrar.
2. Recalcular recargo si cambia la base.
3. Confirmar cobro por el total (base + recargo) de cara al operador (lo que debe pasar por la máquina).
4. Persistir base + recargo por separado.

## Recibos

Archivos: `venta-producto-receipt.ts`, `venta-moto-receipt.ts`, `credito-pago-receipt.ts` (y otros de cobro presencial que apliquen).

Cuando `recargo_datafono > 0`:

- Línea(s) del cobro con la base.
- Línea aparte con el label de interés y el monto del recargo.
- Total cobrado = base + recargo.
- Medio: Datáfono.

`venta-producto-receipt` hoy no muestra medio; con datáfono+recargo debe mostrar el desglose (y conviene mostrar medio).

## Cuadre Excel

`export-cuadre-excel.ts` / informe de caja:

- Fila del movimiento: descripción normal, monto = **base**, columna BERAYCRE (datáfono ya cae ahí vía bucket `otro`).
- Si `recargo_datafono > 0`, emitir **segunda fila** inmediatamente asociada:  
  `INTERES POR PAGO CON TARJETA DE CREDITO 5% (base)` → monto = recargo → BERAYCRE.
- Totales BERAYCRE = suma de bases datáfono/davivienda/otro + recargos.

No se crea columna nueva. No se mezcla el recargo dentro de la fila del producto.

## Informe / arqueo de caja

Datáfono hoy cae en `otro` / ingresos día sin línea propia en arqueo.  
Mínimo para este feature: el Excel de cuadre debe reflejar base + interés.  
Mejora opcional (mismo PR si es barato): incluir datáfono/recargo en el detalle del informe para que no “desaparezca” fuera del Excel. No bloquear el feature por rediseñar el arqueo térmico.

## Validación servidor

- Medio ≠ datafono → forzar `recargo_datafono = 0`.
- Medio = datafono → `recargo_datafono = calcularRecargoDatafono(base)`.
- Rechazar intentos de mandar un recargo distinto al calculado (o ignorar y sobrescribir; preferencia: **recalcular y sobrescribir**).
- Crédito: aplicar solo `monto` (base) al saldo.

## Pruebas

- Helper: `5_300_000 → 265_000`; `0 → 0`; redondeo de montos impares.
- Persistencia: cobro datafono guarda base + recargo; otro medio guarda recargo 0.
- Recibo: contiene la línea de interés cuando hay recargo.
- Excel: dos filas BERAYCRE (base + interés) y totales correctos.
- Crédito: saldo baja por base, no por base+recargo.

## Fuera de alcance

- Recargo en Nequi / Efectivo / Davivienda.
- Datáfono en egresos.
- Configuración dinámica del % (queda constante 5%).
- Backfill del cuadre del 9 de diciembre.
- Columna Excel separada solo para tarjeta.
- Inbox `vender-productos-sheet` (hoy no elige medio; sigue efectivo) — salvo que se le agregue selector de medio en otro ticket.

## Unidades / dependencias

| Unidad | Responsabilidad | Depende de |
|---|---|---|
| `recargo-datafono.ts` | Cálculo, detección de medio, label | nada |
| Migración DB | Columnas `recargo_datafono` | — |
| Server actions de cobro | Recalcular y persistir | helper + DB |
| UIs de cobro | Mostrar desglose | helper |
| Recibos | Imprimir línea de interés | helper + datos |
| `export-cuadre-excel` | Segunda fila BERAYCRE | datos con recargo |

## Criterios de éxito

1. Operador elige Datáfono → ve total con 5% antes de confirmar.
2. Recibo muestra base + línea de interés + total.
3. Cuadre Excel muestra dos filas en BERAYCRE y el total incluye el 5%.
4. Una cuota/abono de $50.000 por datáfono reduce el saldo en $50.000; el sistema registra $2.500 de recargo aparte.
5. Efectivo/Nequi/Davivienda sin cambios de comportamiento.
