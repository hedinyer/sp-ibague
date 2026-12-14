-- Seed SP Ibagué (admin inicial)
INSERT INTO public.users (id, "user", password, status, es_super, activo)
OVERRIDING SYSTEM VALUE
VALUES (1, 'adminIbague', 'IBAGUE1h6ER562', 'admin', true, true)
ON CONFLICT (id) DO UPDATE SET
  "user" = EXCLUDED."user",
  password = EXCLUDED.password,
  status = 'admin',
  es_super = true,
  activo = true;

SELECT setval('public.users_id_seq', GREATEST((SELECT COALESCE(MAX(id), 1) FROM public.users), 1));

INSERT INTO public.usuario_acceso (user_id, permisos, alcance_referral)
VALUES (1, NULL, NULL)
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.pos_consecutivos (serie, ultimo)
VALUES ('tienda', 0)
ON CONFLICT (serie) DO NOTHING;

INSERT INTO public.garaje_parqueaderos (id, nombre, slug, activo, orden)
VALUES
  (7, 'Soluciones Pinilla Bucaramanga', 'soluciones-pinilla', true, 2),
  (6, 'Bera Bucaramanga', 'bera-bucaramanga', true, 3),
  (5, 'Bera Ibagué', 'bera-ibague', true, 5),
  (1, 'Bera Girardot', 'bera-girardot', true, 10),
  (2, 'Bogota calle 80', 'bogota-calle-80', true, 20),
  (3, 'Bogota Venecia', 'bogota-venecia', true, 30),
  (4, 'Bera av boyaca', 'bera-av-boyaca', true, 40)
ON CONFLICT (id) DO UPDATE SET
  nombre = EXCLUDED.nombre,
  slug = EXCLUDED.slug,
  activo = EXCLUDED.activo,
  orden = EXCLUDED.orden;
SELECT setval('public.garaje_parqueaderos_id_seq', GREATEST((SELECT COALESCE(MAX(id), 1) FROM public.garaje_parqueaderos), 1));

INSERT INTO public.inventario_categorias (id, nombre, slug, activo, orden)
VALUES
  (1, 'Repuestos', 'repuestos', true, 1),
  (2, 'Lubricantes', 'lubricantes', true, 2),
  (3, 'Accesorios', 'accesorios', true, 3)
ON CONFLICT (id) DO NOTHING;
SELECT setval('public.inventario_categorias_id_seq', GREATEST((SELECT COALESCE(MAX(id), 1) FROM public.inventario_categorias), 1));

INSERT INTO public.bike_table (id, modelo, color, stock, cuota_inicial, cuota_diaria, activo, precio_venta, monto_visita)
VALUES
  (1, 'SBR 150', 'NEGRO', 0, 400000, 38000, true, 5900000, 25000),
  (2, 'SBR 150', 'AZUL', 0, 400000, 38000, true, 5900000, 25000),
  (3, 'GBR 200', 'NEGRO', 0, 700000, 50000, true, 10500000, 25000),
  (4, 'NKD 125', 'NEGRO', 0, 700000, 38000, true, 6200000, 25000),
  (5, 'BERA MILAN', 'BLANCA', 0, 900000, 44000, true, 7200000, 35000)
ON CONFLICT (id) DO NOTHING;
SELECT setval('public.bike_table_id_seq', GREATEST((SELECT COALESCE(MAX(id), 1) FROM public.bike_table), 1));
