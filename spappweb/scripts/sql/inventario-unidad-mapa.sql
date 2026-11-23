-- Mapa de datos históricos — inventario único (NO aplicar sin aprobación).
-- Proyecto: sp_SolucionesBGA (ngjpndqmkhhdqjjljfmp)
-- Objetivo: alinear estado_fisico / actualidad / contado con las vistas del panel.
-- Reversible solo con backup previo. Revisar conteos SELECT antes de cada UPDATE.

-- =============================================================================
-- 0) Diagnóstico (solo lectura)
-- =============================================================================

-- Compras entregadas cuya unidad ya está retenida en patio pero siguen "activas" en calle
SELECT umc.id, umc.user_id, umc.placa, umc.estado, umc.estado_fisico, gm.estado AS garaje_estado, gm.actualidad
FROM user_moto_compra umc
JOIN garaje_motos gm ON gm.user_moto_compra_id = umc.id
WHERE umc.estado = 'entregada'
  AND gm.estado = 'retenida'
  AND (umc.estado_fisico IS NULL OR umc.estado_fisico = 'activa');

-- Liberadas a patio (mantenimiento/disponible) que aún dicen recogida en la compra
SELECT umc.id, umc.placa, umc.estado_fisico, gm.estado AS garaje_estado
FROM user_moto_compra umc
JOIN garaje_motos gm ON gm.user_moto_compra_id = umc.id
WHERE gm.estado IN ('en_mantenimiento', 'disponible', 'en_garaje')
  AND umc.estado_fisico = 'recogida';

-- Contado entregado sin fila vendida en garaje (histórico sin garaje_moto_id)
SELECT id, placa, modelo, color, cliente_nombre, entregada_at
FROM ventas_moto
WHERE entregada_at IS NOT NULL
ORDER BY entregada_at DESC;

-- Actualidad fiscalia/policia/robada/transito sin sync a estado_fisico
SELECT gm.id, gm.placa, gm.actualidad, umc.estado_fisico
FROM garaje_motos gm
LEFT JOIN user_moto_compra umc ON umc.id = gm.user_moto_compra_id
WHERE gm.estado = 'retenida'
  AND gm.actualidad IN ('fiscalia', 'policia_cai', 'robada', 'transito')
  AND (
    umc.id IS NULL
    OR umc.estado_fisico IS DISTINCT FROM CASE gm.actualidad
      WHEN 'robada' THEN 'robada'
      WHEN 'transito' THEN 'en_transito'
      ELSE umc.estado_fisico
    END
  );

-- =============================================================================
-- 1) Sync estado_fisico cuando la unidad ya está retenida (→ fuera de En calle)
-- =============================================================================
-- BEGIN;
-- UPDATE user_moto_compra umc
-- SET estado_fisico = 'recogida', updated_at = now()
-- FROM garaje_motos gm
-- WHERE gm.user_moto_compra_id = umc.id
--   AND gm.estado = 'retenida'
--   AND gm.actualidad = 'recogida'
--   AND umc.estado = 'entregada'
--   AND (umc.estado_fisico IS NULL OR umc.estado_fisico = 'activa');
-- -- revisar row count; COMMIT o ROLLBACK;

-- =============================================================================
-- 2) Patio liberado: recogida → en_patio (coincide con liberarGarajeMotoParaVenta)
-- =============================================================================
-- BEGIN;
-- UPDATE user_moto_compra umc
-- SET estado_fisico = 'en_patio', updated_at = now()
-- FROM garaje_motos gm
-- WHERE gm.user_moto_compra_id = umc.id
--   AND gm.estado IN ('en_mantenimiento', 'disponible', 'en_garaje')
--   AND umc.estado_fisico = 'recogida';
-- -- COMMIT o ROLLBACK;

-- =============================================================================
-- 3) Actualidad → estado_fisico (solo robada / tránsito; fiscalía no tiene valor en enum)
-- =============================================================================
-- BEGIN;
-- UPDATE user_moto_compra umc
-- SET estado_fisico = 'robada', updated_at = now()
-- FROM garaje_motos gm
-- WHERE gm.user_moto_compra_id = umc.id
--   AND gm.actualidad = 'robada'
--   AND umc.estado_fisico IS DISTINCT FROM 'robada';
--
-- UPDATE user_moto_compra umc
-- SET estado_fisico = 'en_transito', updated_at = now()
-- FROM garaje_motos gm
-- WHERE gm.user_moto_compra_id = umc.id
--   AND gm.actualidad = 'transito'
--   AND umc.estado_fisico IS DISTINCT FROM 'en_transito';
-- -- COMMIT o ROLLBACK;

-- =============================================================================
-- 4) Contado entregado
-- =============================================================================
-- La UI de /motos-vendidas ya mezcla ventas_moto.entregada_at con garaje vendido.
-- Opcional futuro (schema): ALTER ventas_moto ADD COLUMN garaje_moto_id uuid REFERENCES garaje_motos(id);
-- No crear filas garaje_motos "vendida" a ciegas: faltan chasis/parqueadero y puede duplicar placas.

-- =============================================================================
-- 5) Visitas asignadas con moto ya entregada (cola Hoy — ya filtradas en app)
-- =============================================================================
-- NO marcar completada sin decisión de negocio (sin evidencia).
-- SELECT v.id, v.user_id, v.fecha_programada, umc.estado
-- FROM visitas v
-- JOIN user_moto_compra umc ON umc.user_id = v.user_id
-- WHERE v.estado = 'asignada' AND umc.estado IN ('entregada', 'saldada', 'lista_retiro');
