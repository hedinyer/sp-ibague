-- Motos locales de Ibagué: usar Bera Ibagué (id=5), no Bera Girardot (id=1).
UPDATE public.garaje_parqueaderos
SET nombre = 'Bera Ibagué',
    slug = 'bera-ibague',
    activo = true,
    orden = 5
WHERE id = 5;

UPDATE public.garaje_motos
SET parqueadero_id = 5
WHERE parqueadero_id = 1;

-- Girardot / Bogotá quedan como puntos de traslado (no sede local).
UPDATE public.garaje_parqueaderos
SET nombre = 'Bera Girardot',
    slug = 'bera-girardot',
    activo = true,
    orden = 10
WHERE id = 1;
