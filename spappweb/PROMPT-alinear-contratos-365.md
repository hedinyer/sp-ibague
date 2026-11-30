# Prompt — Alinear contratos a 365 días (todos los PV)

Copia y pega el bloque de abajo en el agente del punto de venta (BGA, Bogotá, Girardot, etc.).

Referencia ya hecha en **Ibagué** (`sp-ibague`, commits `5111c6f` + `8ccb246`).
Aplica a **cualquier modelo** (GBR, SBR, NKD, MILAN, …): la lógica mira frecuencia de pago, no el modelo.

---

## Prompt para el agente

```text
Objetivo: alinear TODOS los contratos de renting (presentes y futuros) de ESTE punto de venta para que el año contractual sea 365 días reales, sin importar el modelo de moto ni la frecuencia de pago. Debe quedar igual al criterio de Ibagué (sp-ibague).

### Regla de negocio (obligatoria)

Periodos base + cuota de cierre para completar 365:

| Frecuencia | Periodos base | Intervalo | Días base | Cierre | Nº cuota cierre |
|---|---|---|---|---|---|
| diario     | 365 | 1 día  | 365 | ninguno | — |
| semanal    | 52  | 7 días | 364 | +1 día  | #53 |
| quincenal  | 24  | 15 días| 360 | +5 días | #25 |
| mensual    | 12  | 30 días| 360 | +5 días | #13 |

Monto del cierre:
- semanal: round(cuota_periodo × 1 / 7)
- quincenal: round(cuota_periodo × 5 / 15)
- mensual: round(cuota_periodo × 5 / 30)
- mínimo 1 COP

Total del contrato PDF (NO incluye visita):
  cuota_inicial
  + (cuota_periodo × periodos_base)
  + monto_cierre

La visita domiciliaria va en el primer pago / hoja de vida, pero NO suma al TOTAL_CONTRATO del renting.

Texto forma de pago saldo (cláusula):
- semanal: "52 cuotas semanales de $X M/cte. más un (1) día"
- quincenal: "24 cuotas quincenales de $X M/cte. más cinco (5) días"
- mensual: "12 cuotas mensuales de $X M/cte. más cinco (5) días"
- diario: "365 cuotas diarias de $X M/cte." (sin días extra)
- Si cobra cuota adelantada: añadir ", de las cuales la primera se cancela junto con el primer pago al momento de la entrega"

Primer pago en el PDF (cláusula + hoja de vida):
- Debe mostrar el total REAL cobrado al retiro: inicial + cuota adelantada (si aplica) + visita domiciliaria (si aplica), con desglose.
- No dejar visita en blanco si hay monto_visita_monto.
- Incluir serial_motor en el contrato si existe (no "N/A" cuando hay dato).

### Qué implementar en código

1) Módulo de cierre 365 (idempotente), aplicable a CUALQUIER modelo:
   - Preferir generalizar el archivo tipo `ensure-quincenal-cierre-5dias.ts` a `ensureCierreAnio365` + `montoCuotaCierreAnio` + `cierreAnioConfig`.
   - Mantener alias `ensureQuincenalCierre5Dias` / `montoCuotaCierre5Dias` si ya se usan.
   - Llamarlo al pasar a `lista_retiro` y al marcar `entregada`.

2) Contrato PDF / cláusulas (`contrato-renting-clausulas.ts` o equivalente):
   - `PERIODOS_ANUALES`: diario 365, semanal 52, quincenal 24, mensual 12.
   - `buildFormaPagoSaldoText` con texto de días de cierre.
   - `totalContratoMonto` suma cierre + visita.
   - `buildFormaPagoInicialText` con desglose real del primer pago.
   - Placeholder `[FORMA_PAGO_INICIAL]` en cláusula cuarta (no solo cuota inicial).
   - Horario de cuotas: "a las 5:00 p.m. de la fecha de vencimiento de cada cuota" (no "cada día" si no es diario).

3) Firma / regeneración:
   - Al firmar y al regenerar PDFs, pasar `monto_visita_monto`, `monto_cuota_adelantada`, `serial_motor`.
   - Hoja de vida PDF: pintar visita domiciliaria con el monto real.
   - Actualizar `contrato_data` guardado: `total_contrato`, `forma_pago_inicial`, `forma_pago_saldo`, montos de visita/adelantada.

4) SQL `generate_tarifas_for_compra` (migración):
   - Tras insertar los periodos base, si frecuencia es semanal/quincenal/mensual, insertar la cuota de cierre (periodos+1) con el monto y nota "Cuota final N día(s) (completa 365)".
   - Aplicar la migración en el Supabase de ESTE PV.

5) Scripts operativos:
   - Backfill idempotente: recorrer `user_moto_compra` en `lista_retiro`/`entregada` con freq semanal/quincenal/mensual y llamar `ensureCierreAnio365`.
   - Regenerar TODOS los `digital_contracts` con `status=firmado` (PDFs + `contrato_data`).
   - Checks unitarios del dominio contrato + cierre 365 en verde.
   - Commit + push a main de ESTE repo.

### Criterio de aceptación

- [ ] Diario: 365 cuotas; total = inicial + 365×cuota (sin visita); sin cuota extra.
- [ ] Semanal: 52 + #53 de 1 día; PDF dice "más un (1) día"; total incluye ese día (sin visita).
- [ ] Quincenal: 24 + #25 de 5 días; PDF dice "más cinco (5) días"; total incluye esos 5 días (sin visita).
- [ ] Mensual: 12 + #13 de 5 días; PDF dice "más cinco (5) días"; total incluye esos 5 días (sin visita).
- [ ] Primer pago del PDF = inicial + adelantada + visita (desglosado); visita NO va en TOTAL_CONTRATO.
- [ ] Contratos firmados existentes regenerados.
- [ ] Contratos nuevos (cualquier modelo) salen alineados al firmar / lista retiro.
- [ ] Migración SQL aplicada en el proyecto Supabase de este PV.
- [ ] Cambios subidos a git.

### Referencia Ibagué (copiar lógica, no hardcodear sede)

Repo: sp-ibague
Archivos clave:
- `spappweb/src/lib/payments/ensure-quincenal-cierre-5dias.ts` (ensureCierreAnio365)
- `spappweb/src/lib/contracts/contrato-renting-clausulas.ts`
- `spappweb/src/lib/contracts/contract-pdf.tsx`
- `spappweb/src/lib/contracts/regenerate-signed-pdfs.ts`
- `spappweb/src/lib/actions/contract-actions.ts`
- `spappweb/scripts/backfill-cierre-anio-365.ts`
- `spappweb/scripts/regenerate-signed-contratos.ts`
- `supabase/migrations/20261130190000_cierre_anio_365_todas_frecuencias.sql`

Ejecuta: implementa → backfill talonario → regenera PDFs firmados → aplica migración SQL → check → commit → push.
Responde al final con: cuántos contratos regeneraste, cuántas cuotas de cierre añadiste por frecuencia, y el commit hash.
```

---

## Uso rápido por PV

1. Abre el repo del PV (SPapp / Bogotá / Girardot / …).
2. Pega el prompt completo.
3. Cuando termine, verifica 1 contrato de cada frecuencia que exista en ese PV.
4. Confirma en Supabase que la función `generate_tarifas_for_compra` ya inserta la cuota de cierre.
