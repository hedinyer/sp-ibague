-- Recargo 5% Datáfono: ingreso extra; no forma parte del abono/saldo.
ALTER TABLE public.ventas_producto
  ADD COLUMN IF NOT EXISTS recargo_datafono integer NOT NULL DEFAULT 0;

ALTER TABLE public.ventas_moto
  ADD COLUMN IF NOT EXISTS recargo_datafono integer NOT NULL DEFAULT 0;

ALTER TABLE public.pagos
  ADD COLUMN IF NOT EXISTS recargo_datafono integer NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ventas_producto_recargo_datafono_check'
  ) THEN
    ALTER TABLE public.ventas_producto
      ADD CONSTRAINT ventas_producto_recargo_datafono_check CHECK (recargo_datafono >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'ventas_moto_recargo_datafono_check'
  ) THEN
    ALTER TABLE public.ventas_moto
      ADD CONSTRAINT ventas_moto_recargo_datafono_check CHECK (recargo_datafono >= 0);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'pagos_recargo_datafono_check'
  ) THEN
    ALTER TABLE public.pagos
      ADD CONSTRAINT pagos_recargo_datafono_check CHECK (recargo_datafono >= 0);
  END IF;
END $$;
