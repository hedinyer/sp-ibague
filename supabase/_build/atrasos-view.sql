CREATE OR REPLACE VIEW public.atrasos AS
 SELECT c.id AS user_moto_compra_id,
    c.user_id,
    c.frecuencia_pago,
    base.fecha_inicio,
    cfg.dias_intervalo,
    calc.periodos_debidos,
    calc.periodos_pagados,
    calc.monto_esperado,
    calc.monto_pagado,
    calc.monto_adeudado,
    calc.fecha_desde_atraso,
    calc.dias_atraso,
    calc.tarifa_vencida_id,
        CASE
            WHEN calc.monto_adeudado <= 0 THEN 'al_dia'::text
            WHEN calc.dias_atraso >= 3 THEN 'moroso'::text
            WHEN calc.monto_adeudado > 0 THEN 'vencido'::text
            ELSE 'al_dia'::text
        END AS estado
   FROM user_moto_compra c
     LEFT JOIN LATERAL ( SELECT dc_1.signed_at
           FROM digital_contracts dc_1
          WHERE dc_1.user_id = c.user_id AND dc_1.status = 'firmado'::text
          ORDER BY dc_1.signed_at DESC NULLS LAST
         LIMIT 1) dc ON true
     CROSS JOIN LATERAL ( SELECT (now() AT TIME ZONE 'America/Bogota'::text)::date AS v_today) tz
     CROSS JOIN LATERAL ( SELECT COALESCE(( SELECT min(t.fecha_vencimiento) AS min
                   FROM tarifas_pagadas t
                  WHERE t.user_moto_compra_id = c.id AND COALESCE(t.tipo, 'cuota'::text) = 'cuota'::text AND t.estado IS DISTINCT FROM 'refinanciada'::text AND (NOT (EXISTS ( SELECT 1
                           FROM tarifas_pagadas x
                          WHERE x.user_moto_compra_id = c.id AND x.estado = 'refinanciada'::text)) OR (t.estado = ANY (ARRAY['pendiente'::text, 'vencida'::text])) OR t.estado = 'pagada'::text AND t.notas ~~* 'Contrato refinanciado%'::text)), compra_fecha_inicio_tarifas(c.id)) AS fecha_inicio) base
     CROSS JOIN LATERAL ( SELECT tpc.dias_intervalo,
            tpc.total_periodos
           FROM tarifa_period_config(c.frecuencia_pago) tpc(total_periodos, dias_intervalo)) cfg
     CROSS JOIN LATERAL ( SELECT COALESCE(( SELECT sum(LEAST(cc.dias, GREATEST(0, tz.v_today - (cc.created_at AT TIME ZONE 'America/Bogota'::text)::date))) AS sum
                   FROM congelamientos_cuotas cc
                  WHERE cc.user_moto_compra_id = c.id), 0::bigint)::integer AS dias_congelados,
            ( SELECT max((cc.created_at AT TIME ZONE 'America/Bogota'::text)::date + cc.dias) AS max
                   FROM congelamientos_cuotas cc
                  WHERE cc.user_moto_compra_id = c.id) AS freeze_end) frz
     CROSS JOIN LATERAL ( SELECT (EXISTS ( SELECT 1
                   FROM tarifas_pagadas t
                  WHERE t.user_moto_compra_id = c.id AND t.estado = 'refinanciada'::text)) AS tiene_refinanciacion) refi
     CROSS JOIN LATERAL ( SELECT GREATEST(0, LEAST(cfg.total_periodos,
                CASE
                    WHEN tz.v_today < base.fecha_inicio THEN 0
                    ELSE (tz.v_today - base.fecha_inicio - frz.dias_congelados) / NULLIF(cfg.dias_intervalo, 0) + 1
                END)) AS periodos_debidos,
            COALESCE(( SELECT sum(
                        CASE
                            WHEN t.estado = 'pagada'::text THEN COALESCE(t.monto_pagado, t.monto_esperado, 0)
                            ELSE COALESCE(t.monto_pagado, 0)
                        END) AS sum
                   FROM tarifas_pagadas t
                  WHERE t.user_moto_compra_id = c.id AND COALESCE(t.tipo, 'cuota'::text) = 'cuota'::text AND t.estado IS DISTINCT FROM 'refinanciada'::text AND (NOT refi.tiene_refinanciacion OR (t.estado = ANY (ARRAY['pendiente'::text, 'vencida'::text])) OR t.estado = 'pagada'::text AND t.notas ~~* 'Contrato refinanciado%'::text)), 0::bigint) +
                CASE
                    WHEN NOT (EXISTS ( SELECT 1
                       FROM tarifas_pagadas t
                      WHERE t.user_moto_compra_id = c.id AND COALESCE(t.tipo, 'cuota'::text) = 'cuota'::text AND t.estado IS DISTINCT FROM 'refinanciada'::text)) AND c.pago_cuota_confirmado THEN c.monto_cuota_periodo
                    ELSE 0
                END + COALESCE(( SELECT sum(p.monto) AS sum
                   FROM pagos p
                  WHERE p.user_moto_compra_id = c.id AND p.estado = 'confirmado'::text AND (COALESCE(p.contexto_pago, 'tarifa'::text) <> ALL (ARRAY['inicial'::text, 'visita'::text, 'cuota_adelantada'::text, 'producto_inicial'::text, 'producto_cuota'::text, 'liquidacion'::text])) AND NOT (EXISTS ( SELECT 1
                           FROM pago_tarifa_aplicaciones pta
                          WHERE pta.pago_id = p.id)) AND (NOT refi.tiene_refinanciacion OR COALESCE(p.confirmado_at, p.created_at) >= COALESCE(((c.admin_data -> 'refinanciacion'::text) ->> 'at'::text)::timestamp with time zone, '-infinity'::timestamp with time zone))), 0::bigint) AS monto_pagado_cuotas,
            COALESCE(( SELECT sum(GREATEST(0, t.monto_esperado - COALESCE(t.monto_pagado, 0))) AS sum
                   FROM tarifas_pagadas t
                  WHERE t.user_moto_compra_id = c.id AND t.tipo = 'multa'::text AND t.estado <> 'pagada'::text), 0::bigint) AS monto_multas_pendiente) paid
     CROSS JOIN LATERAL ( SELECT paid.periodos_debidos,
            GREATEST(0, floor(paid.monto_pagado_cuotas::numeric / NULLIF(c.monto_cuota_periodo, 0)::numeric)::integer) AS periodos_pagados,
            paid.periodos_debidos * c.monto_cuota_periodo AS monto_esperado,
            paid.monto_pagado_cuotas AS monto_pagado,
            GREATEST(0::bigint, paid.periodos_debidos * c.monto_cuota_periodo - paid.monto_pagado_cuotas) AS monto_adeudado_cuotas,
            GREATEST(0::bigint, paid.periodos_debidos * c.monto_cuota_periodo - paid.monto_pagado_cuotas) + paid.monto_multas_pendiente AS monto_adeudado,
                CASE
                    WHEN GREATEST(0::bigint, paid.periodos_debidos * c.monto_cuota_periodo - paid.monto_pagado_cuotas) <= 0 THEN NULL::date
                    ELSE GREATEST(base.fecha_inicio + frz.dias_congelados + GREATEST(0, floor(paid.monto_pagado_cuotas::numeric / NULLIF(c.monto_cuota_periodo, 0)::numeric)::integer) * cfg.dias_intervalo, frz.freeze_end)
                END AS fecha_desde_atraso,
                CASE
                    WHEN GREATEST(0::bigint, paid.periodos_debidos * c.monto_cuota_periodo - paid.monto_pagado_cuotas) <= 0 THEN 0
                    WHEN frz.freeze_end IS NOT NULL AND tz.v_today < frz.freeze_end THEN 0
                    ELSE GREATEST(0, tz.v_today - GREATEST(base.fecha_inicio + frz.dias_congelados + GREATEST(0, floor(paid.monto_pagado_cuotas::numeric / NULLIF(c.monto_cuota_periodo, 0)::numeric)::integer) * cfg.dias_intervalo, frz.freeze_end) + 1)
                END AS dias_atraso,
            ( SELECT t.id
                   FROM tarifas_pagadas t
                  WHERE t.user_moto_compra_id = c.id AND COALESCE(t.tipo, 'cuota'::text) = 'cuota'::text AND (t.estado = ANY (ARRAY['pendiente'::text, 'vencida'::text])) AND t.fecha_vencimiento <= tz.v_today
                  ORDER BY t.fecha_vencimiento
                 LIMIT 1) AS tarifa_vencida_id) calc
  WHERE c.estado = 'entregada'::text;
