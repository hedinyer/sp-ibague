-- Completa 365 días en el talonario para todas las frecuencias (cualquier modelo):
-- semanal 52×7=364 + 1 día; quincenal 24×15=360 + 5; mensual 12×30=360 + 5.
CREATE OR REPLACE FUNCTION public.generate_tarifas_for_compra(p_compra_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_compra record;
  v_total integer;
  v_intervalo integer;
  v_fecha_inicio date;
  v_pago record;
  v_tiene_adelantada boolean;
  v_cobra_adelantada boolean;
  v_cuota_contrato integer;
  v_monto_adelantada integer;
  v_dias_cierre integer;
  v_monto_cierre integer;
BEGIN
  SELECT * INTO v_compra FROM public.user_moto_compra WHERE id = p_compra_id;

  IF v_compra IS NULL OR v_compra.estado NOT IN ('lista_retiro', 'entregada') THEN
    RETURN;
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.tarifas_pagadas
    WHERE user_moto_compra_id = p_compra_id
      AND COALESCE(tipo, 'cuota') = 'cuota'
  ) THEN
    RETURN;
  END IF;

  IF COALESCE(v_compra.monto_cuota_periodo, 0) <= 0 THEN
    SELECT (dc.contrato_data->>'valor_cuota')::integer
    INTO v_cuota_contrato
    FROM public.digital_contracts dc
    WHERE dc.user_id = v_compra.user_id
      AND dc.status = 'firmado'
    ORDER BY dc.signed_at DESC NULLS LAST
    LIMIT 1;

    IF v_cuota_contrato IS NULL OR v_cuota_contrato <= 0 THEN
      RETURN;
    END IF;

    UPDATE public.user_moto_compra
    SET monto_cuota_periodo = v_cuota_contrato
    WHERE id = p_compra_id;

    v_compra.monto_cuota_periodo := v_cuota_contrato;
  END IF;

  SELECT total_periodos, dias_intervalo
  INTO v_total, v_intervalo
  FROM public.tarifa_period_config(v_compra.frecuencia_pago);

  v_fecha_inicio := public.compra_fecha_inicio_tarifas(p_compra_id);

  INSERT INTO public.tarifas_pagadas (
    user_moto_compra_id, user_id, numero_periodo, fecha_vencimiento,
    monto_esperado, monto_pagado, estado, pagada_at, confirmada_por, notas, tipo
  )
  SELECT
    v_compra.id, v_compra.user_id, g,
    v_fecha_inicio + ((g - 1) * v_intervalo),
    v_compra.monto_cuota_periodo, NULL, 'pendiente', NULL, NULL, NULL, 'cuota'
  FROM generate_series(1, v_total) AS g;

  -- Días restantes para completar 365 (mismo criterio en todos los modelos).
  v_dias_cierre := CASE v_compra.frecuencia_pago
    WHEN 'semanal' THEN 1
    WHEN 'quincenal' THEN 5
    WHEN 'mensual' THEN 5
    ELSE 0
  END;

  IF v_dias_cierre > 0 AND v_intervalo > 0 THEN
    v_monto_cierre := GREATEST(
      1,
      round(v_compra.monto_cuota_periodo * v_dias_cierre::numeric / v_intervalo)::integer
    );
    INSERT INTO public.tarifas_pagadas (
      user_moto_compra_id, user_id, numero_periodo, fecha_vencimiento,
      monto_esperado, monto_pagado, estado, pagada_at, confirmada_por, notas, tipo
    )
    VALUES (
      v_compra.id,
      v_compra.user_id,
      v_total + 1,
      v_fecha_inicio + (v_total * v_intervalo),
      v_monto_cierre,
      NULL,
      'pendiente',
      NULL,
      NULL,
      format('Cuota final %s día%s (completa 365)', v_dias_cierre, CASE WHEN v_dias_cierre = 1 THEN '' ELSE 's' END),
      'cuota'
    );
  END IF;

  v_tiene_adelantada := FALSE;
  FOR v_pago IN
    SELECT id FROM public.pagos
    WHERE user_moto_compra_id = p_compra_id
      AND estado = 'confirmado'
      AND contexto_pago = 'cuota_adelantada'
    ORDER BY confirmado_at NULLS LAST, created_at
  LOOP
    v_tiene_adelantada := TRUE;
    PERFORM public.aplicar_cuota_adelantada_a_tarifas(v_pago.id);
  END LOOP;

  v_monto_adelantada := COALESCE(v_compra.monto_cuota_adelantada, 0);
  v_cobra_adelantada := COALESCE(
    (v_compra.admin_data->>'cobra_cuota_adelantada')::boolean,
    v_monto_adelantada > 0
  );

  IF NOT v_tiene_adelantada
     AND v_compra.pago_cuota_confirmado
     AND v_monto_adelantada > 0
     AND v_cobra_adelantada
  THEN
    UPDATE public.tarifas_pagadas
    SET
      monto_pagado = monto_esperado,
      estado = 'pagada',
      pagada_at = COALESCE(v_compra.pago_cuota_confirmado_at, now()),
      confirmada_por = 'sistema',
      notas = 'Cuota adelantada al retiro',
      updated_at = now()
    WHERE user_moto_compra_id = p_compra_id
      AND COALESCE(tipo, 'cuota') = 'cuota'
      AND numero_periodo = 1;
  END IF;
END;
$function$;
