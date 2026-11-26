-- Puntos de traslado de motos: Bera Girardot + sedes Bogotá
UPDATE public.garaje_parqueaderos
SET nombre = 'Bera Girardot', slug = 'bera-girardot', activo = true, orden = 10
WHERE id = 1;

UPDATE public.garaje_parqueaderos
SET nombre = 'Bogota calle 80', slug = 'bogota-calle-80', activo = true, orden = 20
WHERE id = 2;

UPDATE public.garaje_parqueaderos
SET nombre = 'Bogota Venecia', slug = 'bogota-venecia', activo = true, orden = 30
WHERE id = 3;

UPDATE public.garaje_parqueaderos
SET nombre = 'Bogota Engativa', slug = 'bogota-engativa', activo = true, orden = 40
WHERE id = 4;
