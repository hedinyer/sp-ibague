-- Añadir Bera Ibague como punto de traslado
INSERT INTO public.garaje_parqueaderos (id, nombre, slug, activo, orden)
VALUES (5, 'Bera Ibague', 'bera-ibague', true, 5)
ON CONFLICT (id) DO UPDATE
SET nombre = EXCLUDED.nombre,
    slug = EXCLUDED.slug,
    activo = EXCLUDED.activo,
    orden = EXCLUDED.orden;

SELECT setval(
  'public.garaje_parqueaderos_id_seq',
  GREATEST((SELECT COALESCE(MAX(id), 1) FROM public.garaje_parqueaderos), 1)
);
