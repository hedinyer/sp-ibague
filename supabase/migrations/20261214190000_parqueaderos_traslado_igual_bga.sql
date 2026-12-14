-- Alinear puntos de traslado con la lista de BGA (por ciudad).
-- Conserva ids 1–5 ya usados por motos locales; normaliza nombres/slugs
-- y añade faltantes por slug (sin chocar con filas ya creadas a mano).

UPDATE public.garaje_parqueaderos
SET nombre = 'Bera Girardot', slug = 'bera-girardot', activo = true, orden = 40
WHERE id = 1;

UPDATE public.garaje_parqueaderos
SET nombre = 'Calle 80', slug = 'calle-80', activo = true, orden = 20
WHERE id = 2;

UPDATE public.garaje_parqueaderos
SET nombre = 'Venecia Bog', slug = 'venecia-bog', activo = true, orden = 21
WHERE id = 3;

UPDATE public.garaje_parqueaderos
SET nombre = 'Av Boyacá', slug = 'av-boyaca', activo = true, orden = 22
WHERE id = 4;

UPDATE public.garaje_parqueaderos
SET nombre = 'Bera Ibagué', slug = 'bera-ibague', activo = true, orden = 50
WHERE id = 5;

INSERT INTO public.garaje_parqueaderos (nombre, slug, activo, orden)
VALUES
  ('Bodega', 'bodega', true, 1),
  ('Soluciones Pinilla Bucaramanga', 'soluciones-pinilla', true, 2),
  ('Bera Bucaramanga', 'bera-bucaramanga', true, 3),
  ('Lavadero', 'lavadero', true, 4),
  ('Chía', 'chia', true, 30),
  ('Girardot SG', 'girardot-sg', true, 41),
  ('Parqueadero particular', 'parqueadero-particular', true, 99)
ON CONFLICT (slug) DO UPDATE
SET nombre = EXCLUDED.nombre,
    activo = EXCLUDED.activo,
    orden = EXCLUDED.orden;

SELECT setval(
  'public.garaje_parqueaderos_id_seq',
  GREATEST((SELECT COALESCE(MAX(id), 1) FROM public.garaje_parqueaderos), 1)
);
