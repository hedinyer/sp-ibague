-- Pegar en Supabase → SQL Editor → Run
-- Habilita Bancolombia en pagos, ventas_moto y ventas_producto.

ALTER TABLE public.pagos
  DROP CONSTRAINT IF EXISTS pagos_medio_pago_admin_check;
ALTER TABLE public.pagos
  ADD CONSTRAINT pagos_medio_pago_admin_check CHECK (
    (medio_pago_admin IS NULL)
    OR (
      medio_pago_admin = ANY (
        ARRAY[
          'nequi_nicolas'::text,
          'nequi_pedro'::text,
          'nequi_marisol'::text,
          'davivienda'::text,
          'bancolombia'::text,
          'efectivo'::text,
          'datafono'::text
        ]
      )
    )
  );

ALTER TABLE public.pagos
  DROP CONSTRAINT IF EXISTS pagos_medio_pago_usuario_check;
ALTER TABLE public.pagos
  ADD CONSTRAINT pagos_medio_pago_usuario_check CHECK (
    medio_pago_usuario = ANY (
      ARRAY[
        'nequi'::text,
        'davivienda'::text,
        'bancolombia'::text,
        'efectivo'::text,
        'datafono'::text
      ]
    )
  );

ALTER TABLE public.ventas_moto
  DROP CONSTRAINT IF EXISTS ventas_moto_medio_pago_check;
ALTER TABLE public.ventas_moto
  ADD CONSTRAINT ventas_moto_medio_pago_check CHECK (
    medio_pago = ANY (
      ARRAY[
        'efectivo'::text,
        'nequi'::text,
        'davivienda'::text,
        'bancolombia'::text,
        'datafono'::text
      ]
    )
  );

ALTER TABLE public.ventas_producto
  DROP CONSTRAINT IF EXISTS ventas_producto_medio_pago_check;
ALTER TABLE public.ventas_producto
  ADD CONSTRAINT ventas_producto_medio_pago_check CHECK (
    medio_pago = ANY (
      ARRAY[
        'efectivo'::text,
        'nequi'::text,
        'davivienda'::text,
        'bancolombia'::text,
        'datafono'::text
      ]
    )
  );

CREATE OR REPLACE FUNCTION public.validate_pago()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
BEGIN
  IF NEW.origen = 'admin' AND NEW.medio_pago_admin IS NOT NULL THEN
    IF NEW.medio_pago_admin = 'davivienda' THEN
      NEW.medio_pago_usuario := 'davivienda';
    ELSIF NEW.medio_pago_admin = 'bancolombia' THEN
      NEW.medio_pago_usuario := 'bancolombia';
    ELSIF NEW.medio_pago_admin = 'efectivo' THEN
      NEW.medio_pago_usuario := 'efectivo';
    ELSIF NEW.medio_pago_admin = 'datafono' THEN
      NEW.medio_pago_usuario := 'datafono';
    ELSE
      NEW.medio_pago_usuario := 'nequi';
    END IF;
  END IF;

  IF NEW.origen = 'usuario' AND NEW.comprobante_url IS NULL THEN
    RAISE EXCEPTION 'Los pagos reportados por el usuario requieren comprobante_url';
  END IF;

  IF NEW.estado = 'confirmado' THEN
    IF NEW.medio_pago_admin IS NULL THEN
      RAISE EXCEPTION 'Un pago confirmado requiere medio_pago_admin';
    END IF;
    IF NEW.confirmado_at IS NULL THEN
      NEW.confirmado_at := now();
    END IF;
  END IF;

  IF NEW.estado = 'rechazado' AND NEW.rechazado_at IS NULL THEN
    NEW.rechazado_at := now();
  END IF;

  IF NEW.origen = 'admin'
     AND NEW.estado = 'confirmado'
     AND TG_OP = 'INSERT'
     AND NEW.confirmado_por IS NULL THEN
    NEW.confirmado_por := 'admin';
  END IF;

  RETURN NEW;
END;
$function$;
