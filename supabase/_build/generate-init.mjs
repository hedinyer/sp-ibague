import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outMig = path.join(root, "migrations", "20261122000000_init_sp_ibague.sql");
const outSeed = path.join(root, "seed.sql");

function extractArray(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  let text = raw;
  try {
    const outer = JSON.parse(raw);
    if (outer && typeof outer.result === "string") text = outer.result;
  } catch {
    // plain text payload
  }
  // Prefer the payload that starts with a JSON array (ignore prose that mentions the tag).
  const m = text.match(/<untrusted-data-[0-9a-f-]+>\s*(\[[\s\S]*?\])\s*<\/untrusted-data-[0-9a-f-]+>/i);
  if (!m) {
    const trimmed = text.trim();
    if (trimmed.startsWith("[")) return JSON.parse(trimmed);
    const idx = text.indexOf("\n[");
    if (idx >= 0) {
      const end = text.lastIndexOf("]");
      if (end > idx) return JSON.parse(text.slice(idx + 1, end + 1));
    }
    throw new Error(`No untrusted payload in ${filePath}`);
  }
  return JSON.parse(m[1].trim());
}

const functions = extractArray(path.join(__dirname, "functions.json"));
const constraints = extractArray(path.join(__dirname, "constraints.json"));

// Columns DDL captured from live DB (54 tables, exclude skylight_oauth)
const columns = {
  accion_usuario:
    "id bigint GENERATED ALWAYS AS IDENTITY NOT NULL, creado_at timestamp with time zone DEFAULT now() NOT NULL, user_id integer, usuario text, ruta text DEFAULT ''::text NOT NULL, tipo text NOT NULL, etiqueta text DEFAULT ''::text NOT NULL, detalle jsonb DEFAULT '{}'::jsonb NOT NULL",
  bike_table:
    "id bigint DEFAULT nextval('bike_table_id_seq'::regclass) NOT NULL, modelo text NOT NULL, color text NOT NULL, imagen_url text, stock integer DEFAULT 0 NOT NULL, cuota_inicial integer NOT NULL, cuota_diaria integer DEFAULT 38000 NOT NULL, descripcion text, activo boolean DEFAULT true NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, precio_venta integer, monto_visita integer DEFAULT 35000 NOT NULL",
  caja_cobro_actor:
    "id bigint GENERATED ALWAYS AS IDENTITY NOT NULL, origen text NOT NULL, ref text NOT NULL, user_id bigint, usuario text, created_at timestamp with time zone DEFAULT now() NOT NULL",
  caja_egresos:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, sesion_id uuid NOT NULL, concepto text NOT NULL, beneficiario text, monto integer NOT NULL, medio_pago text NOT NULL, notas text, created_at timestamp with time zone DEFAULT now() NOT NULL, created_by bigint",
  caja_movimientos:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, sesion_id uuid NOT NULL, tipo text NOT NULL, monto integer NOT NULL, concepto text NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, created_by bigint",
  caja_sesiones:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, fecha date NOT NULL, monto_apertura integer NOT NULL, monto_cierre integer, notas_apertura text, notas_cierre text, opened_at timestamp with time zone DEFAULT now() NOT NULL, closed_at timestamp with time zone, opened_by bigint, closed_by bigint, informe_cierre jsonb",
  compra_productos_credito:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, user_moto_compra_id uuid NOT NULL, user_id bigint NOT NULL, producto_credito_id bigint, nombre text NOT NULL, cuota_inicial_monto integer NOT NULL, cuota_diaria_monto integer NOT NULL, cantidad integer DEFAULT 1 NOT NULL, notas text, created_at timestamp with time zone DEFAULT now() NOT NULL, plazo_dias integer, inventario_producto_id bigint, ubicacion text",
  congelamientos_cuotas:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, user_moto_compra_id uuid NOT NULL, user_id bigint NOT NULL, dias integer NOT NULL, observaciones text, creado_por text, created_at timestamp with time zone DEFAULT now() NOT NULL",
  cotizacion_items:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, cotizacion_id uuid NOT NULL, producto_id bigint, tipo text DEFAULT 'producto'::text NOT NULL, sku text, nombre text NOT NULL, cantidad integer NOT NULL, precio_unitario integer NOT NULL, subtotal integer NOT NULL, orden integer DEFAULT 0 NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL",
  cotizaciones:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, consecutivo bigint GENERATED ALWAYS AS IDENTITY NOT NULL, cliente_nombre text DEFAULT 'Cliente'::text NOT NULL, cliente_celular text, cliente_cedula text, cliente_placa text, cliente_modelo text, mensaje_cierre text, vigencia_dias integer DEFAULT 5 NOT NULL, vigencia_hasta date NOT NULL, total integer DEFAULT 0 NOT NULL, estado text DEFAULT 'vigente'::text NOT NULL, venta_producto_id uuid, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL",
  digital_contracts:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, user_id bigint NOT NULL, users_documents_id bigint, status text DEFAULT 'borrador'::text NOT NULL, hoja_vida_data jsonb DEFAULT '{}'::jsonb NOT NULL, contrato_data jsonb DEFAULT '{}'::jsonb NOT NULL, admin_data jsonb DEFAULT '{}'::jsonb NOT NULL, signature_path text, hoja_vida_pdf_path text, contrato_pdf_path text, signed_at timestamp with time zone, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL",
  garaje_alistamiento_items:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, alistamiento_id uuid NOT NULL, tipo text NOT NULL, producto_id bigint, nombre text NOT NULL, cantidad integer NOT NULL, precio_unitario integer NOT NULL, costo_unitario integer DEFAULT 0 NOT NULL",
  garaje_alistamientos:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, garaje_moto_id uuid NOT NULL, total integer NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, created_by text, total_costo integer DEFAULT 0 NOT NULL, mecanico_id integer, orden_taller_id uuid",
  garaje_mantenimiento_items:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, garaje_moto_id uuid NOT NULL, producto_id bigint NOT NULL, cantidad integer NOT NULL, costo_unitario integer DEFAULT 0 NOT NULL, notas text, created_at timestamp with time zone DEFAULT now() NOT NULL, created_by text",
  garaje_motos:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, parqueadero_id bigint, placa text, placa_foto_url text, referencia text NOT NULL, modelo text NOT NULL, color text NOT NULL, origen text DEFAULT 'manual'::text NOT NULL, condicion text DEFAULT 'recuperada'::text NOT NULL, estado text DEFAULT 'en_garaje'::text NOT NULL, moto_para_recoger_id uuid, user_moto_compra_id uuid, notas text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, cuota_inicial integer, cuota_diaria integer, monto_visita integer, actualidad text, traspaso_hecho boolean, comprador_nombre text, doc_manifiesto_path text, apple_id text, gps_imei text, fuente text DEFAULT 'bga'::text NOT NULL, fuente_ref text, cliente_nombre text, cliente_cedula text, railweb_marco_retenido boolean DEFAULT false NOT NULL, doc_tarjeta_propiedad_path text, doc_soat_path text, doc_tecno_path text, aliado text",
  garaje_parqueaderos:
    "id bigint DEFAULT nextval('garaje_parqueaderos_id_seq'::regclass) NOT NULL, nombre text NOT NULL, slug text NOT NULL, activo boolean DEFAULT true NOT NULL, orden integer DEFAULT 0 NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, direccion text",
  inventario_categorias:
    "id bigint DEFAULT nextval('inventario_categorias_id_seq'::regclass) NOT NULL, nombre text NOT NULL, slug text NOT NULL, descripcion text, activo boolean DEFAULT true NOT NULL, orden integer DEFAULT 0 NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL",
  inventario_producto_novedades:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, producto_id bigint NOT NULL, tipo text NOT NULL, autor text NOT NULL, contenido text NOT NULL, detalle jsonb, created_at timestamp with time zone DEFAULT now() NOT NULL",
  inventario_productos:
    "id bigint DEFAULT nextval('inventario_productos_id_seq'::regclass) NOT NULL, categoria_id bigint NOT NULL, sku text NOT NULL, nombre text NOT NULL, descripcion text, precio integer NOT NULL, stock integer DEFAULT 0 NOT NULL, stock_minimo integer DEFAULT 0 NOT NULL, imagen_url text, compatible_modelos text[] DEFAULT '{}'::text[] NOT NULL, activo boolean DEFAULT true NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, costo integer DEFAULT 0 NOT NULL, ubicacion text DEFAULT 'Soluciones'::text NOT NULL, gaveta text, editado_por text, motivo_edicion text, editado_at timestamp with time zone, eliminado_por text, motivo_eliminacion text, eliminado_at timestamp with time zone, verificado boolean DEFAULT false NOT NULL",
  inventario_stock_ubicaciones:
    "producto_id bigint NOT NULL, ubicacion text NOT NULL, cantidad integer DEFAULT 0 NOT NULL, gaveta text, updated_at timestamp with time zone DEFAULT now() NOT NULL",
  inventario_traslados:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, producto_id bigint NOT NULL, desde text NOT NULL, hacia text NOT NULL, cantidad integer NOT NULL, autor text NOT NULL, nota text, gaveta_destino text, created_at timestamp with time zone DEFAULT now() NOT NULL",
  mecanicos:
    "id integer DEFAULT nextval('mecanicos_id_seq'::regclass) NOT NULL, nombre text NOT NULL, telefono text, activo boolean DEFAULT true NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, foto_url text, color text",
  morosos:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, user_moto_compra_id uuid NOT NULL, user_id bigint NOT NULL, tarifa_vencida_id uuid, dias_atraso integer NOT NULL, monto_adeudado integer DEFAULT 0 NOT NULL, estado text DEFAULT 'activo'::text NOT NULL, fecha_ingreso timestamp with time zone DEFAULT now() NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL",
  motos_para_recoger:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, user_moto_compra_id uuid NOT NULL, moroso_id uuid, user_id bigint NOT NULL, dias_atraso integer NOT NULL, monto_adeudado integer DEFAULT 0 NOT NULL, estado text DEFAULT 'pendiente'::text NOT NULL, fecha_ingreso timestamp with time zone DEFAULT now() NOT NULL, fecha_recogida timestamp with time zone, notas text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL",
  orden_taller_repuestos:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, orden_id uuid NOT NULL, producto_id integer, cantidad integer NOT NULL, estado text DEFAULT 'solicitado'::text NOT NULL, motivo_rechazo text, costo_unitario integer, notas text, created_by text, aprobado_por text, aprobado_at timestamp with time zone, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, zona text, descripcion text, rechazado_por text, rechazado_at timestamp with time zone",
  orden_taller_tiempos:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, orden_id uuid NOT NULL, mecanico_id integer, inicio timestamp with time zone DEFAULT now() NOT NULL, fin timestamp with time zone, motivo_pausa text",
  orden_taller_zonas:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, orden_id uuid NOT NULL, zona text NOT NULL, nota text DEFAULT ''::text NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, hecho boolean DEFAULT false NOT NULL, hecho_at timestamp with time zone, created_by text, gravedad text",
  ordenes_taller:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, user_id integer, user_moto_compra_id uuid, placa text, modelo text NOT NULL, color text, contacto_nombre text, contacto_telefono text, descripcion_falla text, mecanico_id integer, estado text DEFAULT 'recibida'::text NOT NULL, timer_running boolean DEFAULT false NOT NULL, timer_started_at timestamp with time zone, segundos_acumulados integer DEFAULT 0 NOT NULL, notas text, created_by text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, numero integer GENERATED BY DEFAULT AS IDENTITY NOT NULL, kilometraje integer, fotos text[] DEFAULT '{}'::text[] NOT NULL, lista_at timestamp with time zone, entregada_at timestamp with time zone, es_alistamiento boolean DEFAULT false NOT NULL",
  pago_tarifa_aplicaciones:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, pago_id uuid NOT NULL, tarifa_id uuid NOT NULL, monto_aplicado integer NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL",
  pagos:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, user_moto_compra_id uuid NOT NULL, user_id bigint NOT NULL, monto integer NOT NULL, dias_cubiertos integer, medio_pago_usuario text NOT NULL, medio_pago_admin text, referencia text, comprobante_url text, origen text DEFAULT 'usuario'::text NOT NULL, estado text DEFAULT 'pendiente_confirmacion'::text NOT NULL, reportado_at timestamp with time zone DEFAULT now() NOT NULL, confirmado_at timestamp with time zone, confirmado_por text, rechazado_at timestamp with time zone, motivo_rechazo text, notas_admin text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, fecha_comprobante timestamp with time zone, tarifa_objetivo_id uuid, contexto_pago text, compra_producto_credito_id uuid, cobro_grupo_id uuid",
  pipeline_events:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, user_id integer NOT NULL, kind text NOT NULL, step_id text, payload jsonb DEFAULT '{}'::jsonb NOT NULL, whatsapp_hint text DEFAULT ''::text NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, acked_at timestamp with time zone, acked_by text",
  pos_consecutivos:
    "serie text NOT NULL, ultimo bigint DEFAULT 0 NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL",
  productos_credito:
    "id bigint DEFAULT nextval('productos_credito_id_seq'::regclass) NOT NULL, nombre text NOT NULL, descripcion text, cuota_inicial integer DEFAULT 0 NOT NULL, cuota_diaria integer DEFAULT 5000 NOT NULL, imagen_url text, activo boolean DEFAULT true NOT NULL, orden integer DEFAULT 0 NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, plazo_dias integer",
  recogida_novedades:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, garaje_moto_id uuid NOT NULL, texto text NOT NULL, creado_por text, created_at timestamp with time zone DEFAULT now() NOT NULL",
  recogida_traslado_items:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, traslado_id uuid NOT NULL, garaje_moto_id uuid NOT NULL, estado text DEFAULT 'enviada'::text NOT NULL, recibido_por text, recibido_at timestamp with time zone, notas text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL",
  recogida_traslados:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, origen_parqueadero_id bigint NOT NULL, destino_parqueadero_id bigint NOT NULL, destino_direccion text, notas text, creado_por text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL",
  sesiones_app:
    "id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL, abierto_at timestamp with time zone DEFAULT now() NOT NULL, lat double precision NOT NULL, lng double precision NOT NULL, accuracy_m double precision, altitude_m double precision, altitude_accuracy_m double precision, heading double precision, speed_mps double precision, gps_coords text NOT NULL, foto_frontal_url text, foto_trasera_url text, flash_frontal boolean DEFAULT false NOT NULL, flash_trasera boolean DEFAULT false NOT NULL, user_agent text, viewport text, ip text, created_at timestamp with time zone DEFAULT now() NOT NULL",
  solicitud_repuesto_items:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, solicitud_id uuid NOT NULL, producto_id bigint NOT NULL, cantidad integer NOT NULL, precio_unitario integer NOT NULL, subtotal integer NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL",
  solicitudes_taller:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, user_id bigint NOT NULL, user_moto_compra_id uuid, tipo text NOT NULL, estado text DEFAULT 'pendiente'::text NOT NULL, notas_cliente text, notas_admin text, fecha_preferida date, descripcion_falla text, total_estimado integer DEFAULT 0 NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL",
  tarifas_pagadas:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, user_moto_compra_id uuid NOT NULL, user_id bigint NOT NULL, numero_periodo integer NOT NULL, fecha_vencimiento date NOT NULL, monto_esperado integer NOT NULL, monto_pagado integer, estado text DEFAULT 'pendiente'::text NOT NULL, pagada_at timestamp with time zone, confirmada_por text, notas text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, tipo text DEFAULT 'cuota'::text NOT NULL, motivo text",
  tarifas_producto_credito:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, compra_producto_credito_id uuid NOT NULL, user_id bigint NOT NULL, numero_periodo integer NOT NULL, fecha_vencimiento date NOT NULL, monto_esperado integer NOT NULL, monto_pagado integer, estado text DEFAULT 'pendiente'::text NOT NULL, pagada_at timestamp with time zone, confirmada_por text, notas text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL",
  tarjetas_propiedad:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, numero_licencia text, placa text, marca text, linea text, modelo text, cilindrada text, color text, servicio text, clase_vehiculo text, tipo_carroceria text, combustible text, capacidad text, numero_motor text, motor_reg text, vin text, numero_serie text, serie_reg text, numero_chasis text, chasis_reg text, propietario text, identificacion_tipo text, identificacion_numero text, imagen_url text NOT NULL, raw_ocr_text text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, imagen_reverso_url text",
  user_moto_compra:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, user_id bigint NOT NULL, digital_contract_id uuid, bike_id bigint, modelo text NOT NULL, color text NOT NULL, frecuencia_pago text NOT NULL, cuota_inicial_monto integer NOT NULL, monto_cuota_periodo integer NOT NULL, monto_total_primer_pago integer NOT NULL, estado text DEFAULT 'pendiente_pago'::text NOT NULL, pago_inicial_confirmado boolean DEFAULT false NOT NULL, pago_cuota_confirmado boolean DEFAULT false NOT NULL, pago_inicial_confirmado_at timestamp with time zone, pago_cuota_confirmado_at timestamp with time zone, placa text, chasis text, referencia text, fecha_entrega date, admin_data jsonb DEFAULT '{}'::jsonb NOT NULL, seleccionado_at timestamp with time zone DEFAULT now() NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, estado_fisico text DEFAULT 'activa'::text NOT NULL, monto_visita_monto integer DEFAULT 0 NOT NULL, pago_visita_confirmado boolean DEFAULT false NOT NULL, pago_visita_confirmado_at timestamp with time zone, garaje_moto_id uuid, doc_tarjeta_propiedad_path text, doc_soat_path text, doc_tecno_path text, monto_cuota_adelantada integer DEFAULT 0 NOT NULL, serial_motor text",
  users:
    'id bigint GENERATED BY DEFAULT AS IDENTITY NOT NULL, "user" text NOT NULL, password text, status text DEFAULT \'normal\'::text NOT NULL, vigilado boolean DEFAULT false NOT NULL, nota_vigilancia text, es_super boolean DEFAULT false NOT NULL, activo boolean DEFAULT true NOT NULL, sello text',
  users_documents:
    "id bigint GENERATED ALWAYS AS IDENTITY NOT NULL, user_id bigint NOT NULL, document_front_url text NOT NULL, document_back_url text NOT NULL, selfie_url text NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, estado_solicitud text DEFAULT 'pendiente'::text NOT NULL, hora_actualizacion timestamp with time zone, motivo_rechazo text, betado boolean DEFAULT false NOT NULL, ubicacion_solicitud jsonb, referral_source text",
  users_tracking:
    "id bigint DEFAULT nextval('users_tracking_id_seq'::regclass) NOT NULL, user_id bigint NOT NULL, ubicacion_1 jsonb, ubicacion_2 jsonb, ubicacion_3 jsonb, ubicacion_4 jsonb, ubicacion_5 jsonb, ubicacion_6 jsonb, ubicacion_7 jsonb, ubicacion_8 jsonb, ubicacion_9 jsonb, ubicacion_10 jsonb, ubicacion_11 jsonb, seguimiento boolean DEFAULT false NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL",
  usuario_acceso: "user_id bigint NOT NULL, permisos text[], alcance_referral text",
  usuario_auditoria:
    "id bigint GENERATED ALWAYS AS IDENTITY NOT NULL, actor_user text NOT NULL, objetivo_id bigint, accion text NOT NULL, detalle jsonb DEFAULT '{}'::jsonb NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL",
  venta_producto_borradores:
    "code character(6) NOT NULL, items jsonb NOT NULL, created_by bigint, created_at timestamp with time zone DEFAULT now() NOT NULL, expires_at timestamp with time zone DEFAULT (now() + '04:00:00'::interval) NOT NULL",
  venta_producto_items:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, venta_id uuid NOT NULL, producto_id bigint, cantidad integer NOT NULL, precio_unitario integer NOT NULL, subtotal integer NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, ubicacion text DEFAULT 'Soluciones'::text NOT NULL, tipo text DEFAULT 'producto'::text NOT NULL, descripcion text",
  ventas_moto:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, bike_id bigint, modelo text NOT NULL, color text NOT NULL, placa text, chasis text, cliente_nombre text NOT NULL, cliente_cedula text NOT NULL, cliente_celular text NOT NULL, cuota_inicial integer, notas text, created_at timestamp with time zone DEFAULT now() NOT NULL, valor_venta integer, monto_pagado integer DEFAULT 0 NOT NULL, cliente_tipo_documento text, cliente_direccion text, cliente_correo text, cliente_foto_url text, entregada_at timestamp with time zone, medio_pago text DEFAULT 'efectivo'::text NOT NULL",
  ventas_producto:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, cliente_nombre text NOT NULL, cliente_cedula text, cliente_celular text NOT NULL, total integer NOT NULL, monto_pagado integer DEFAULT 0 NOT NULL, notas text, created_at timestamp with time zone DEFAULT now() NOT NULL, medio_pago text DEFAULT 'efectivo'::text NOT NULL, consecutivo bigint NOT NULL, anulada_at timestamp with time zone, anulada_por bigint, anulacion_motivo text",
  visitadores:
    "id bigint DEFAULT nextval('visitadores_id_seq'::regclass) NOT NULL, nombre text NOT NULL, foto_url text, telefono text, activo boolean DEFAULT true NOT NULL, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, user_id bigint",
  visitas:
    "id uuid DEFAULT gen_random_uuid() NOT NULL, user_id bigint NOT NULL, digital_contract_id uuid, visitador_id bigint, estado text DEFAULT 'pendiente_asignacion'::text NOT NULL, fecha_programada timestamp with time zone, cliente_nombre text DEFAULT ''::text NOT NULL, cliente_celular text DEFAULT ''::text NOT NULL, direccion_visita text DEFAULT ''::text NOT NULL, barrio text DEFAULT ''::text NOT NULL, notas text, created_at timestamp with time zone DEFAULT now() NOT NULL, updated_at timestamp with time zone DEFAULT now() NOT NULL, evidencia_fotos jsonb DEFAULT '[]'::jsonb NOT NULL, evidencia_videos jsonb DEFAULT '[]'::jsonb NOT NULL, ubicacion_verificada jsonb, fecha_completada timestamp with time zone, notas_visita text",
};

const createOrder = [
  "users",
  "users_documents",
  "users_tracking",
  "usuario_acceso",
  "usuario_auditoria",
  "accion_usuario",
  "visitadores",
  "bike_table",
  "digital_contracts",
  "visitas",
  "user_moto_compra",
  "congelamientos_cuotas",
  "tarifas_pagadas",
  "pagos",
  "pago_tarifa_aplicaciones",
  "morosos",
  "motos_para_recoger",
  "garaje_parqueaderos",
  "garaje_motos",
  "garaje_mantenimiento_items",
  "garaje_alistamientos",
  "garaje_alistamiento_items",
  "recogida_traslados",
  "recogida_traslado_items",
  "recogida_novedades",
  "productos_credito",
  "compra_productos_credito",
  "tarifas_producto_credito",
  "inventario_categorias",
  "inventario_productos",
  "inventario_stock_ubicaciones",
  "inventario_producto_novedades",
  "inventario_traslados",
  "solicitudes_taller",
  "solicitud_repuesto_items",
  "mecanicos",
  "ordenes_taller",
  "orden_taller_zonas",
  "orden_taller_repuestos",
  "orden_taller_tiempos",
  "caja_sesiones",
  "caja_egresos",
  "caja_movimientos",
  "caja_cobro_actor",
  "pos_consecutivos",
  "ventas_producto",
  "venta_producto_items",
  "venta_producto_borradores",
  "ventas_moto",
  "cotizaciones",
  "cotizacion_items",
  "pipeline_events",
  "tarjetas_propiedad",
  "sesiones_app",
];

const sequences = [
  "accion_usuario_id_seq",
  "bike_table_id_seq",
  "caja_cobro_actor_id_seq",
  "cotizaciones_consecutivo_seq",
  "garaje_parqueaderos_id_seq",
  "inventario_categorias_id_seq",
  "inventario_productos_id_seq",
  "mecanicos_id_seq",
  "ordenes_taller_numero_seq",
  "productos_credito_id_seq",
  "sesiones_app_id_seq",
  "users_documents_id_seq",
  "users_id_seq",
  "users_tracking_id_seq",
  "usuario_auditoria_id_seq",
  "visitadores_id_seq",
];

const indexes = [
  "CREATE INDEX IF NOT EXISTS accion_usuario_creado_idx ON public.accion_usuario USING btree (creado_at DESC)",
  "CREATE INDEX IF NOT EXISTS accion_usuario_usuario_creado_idx ON public.accion_usuario USING btree (usuario, creado_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_bike_table_activo_stock ON public.bike_table USING btree (activo, stock)",
  "CREATE INDEX IF NOT EXISTS caja_cobro_actor_created_at_idx ON public.caja_cobro_actor USING btree (created_at)",
  "CREATE INDEX IF NOT EXISTS caja_cobro_actor_user_id_idx ON public.caja_cobro_actor USING btree (user_id)",
  "CREATE INDEX IF NOT EXISTS idx_caja_egresos_sesion ON public.caja_egresos USING btree (sesion_id, created_at)",
  "CREATE INDEX IF NOT EXISTS idx_caja_movimientos_sesion ON public.caja_movimientos USING btree (sesion_id, created_at)",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_caja_sesiones_fecha ON public.caja_sesiones USING btree (fecha)",
  "CREATE INDEX IF NOT EXISTS idx_caja_sesiones_opened ON public.caja_sesiones USING btree (opened_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_compra_productos_credito_compra ON public.compra_productos_credito USING btree (user_moto_compra_id)",
  "CREATE INDEX IF NOT EXISTS idx_compra_productos_credito_inventario ON public.compra_productos_credito USING btree (inventario_producto_id)",
  "CREATE INDEX IF NOT EXISTS idx_compra_productos_credito_user ON public.compra_productos_credito USING btree (user_id)",
  "CREATE INDEX IF NOT EXISTS idx_congelamientos_cuotas_compra ON public.congelamientos_cuotas USING btree (user_moto_compra_id, created_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_cotizacion_items_cotizacion ON public.cotizacion_items USING btree (cotizacion_id, orden)",
  "CREATE INDEX IF NOT EXISTS idx_cotizaciones_created ON public.cotizaciones USING btree (created_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_cotizaciones_nombre ON public.cotizaciones USING btree (lower(cliente_nombre))",
  "CREATE INDEX IF NOT EXISTS idx_cotizaciones_placa ON public.cotizaciones USING btree (upper(cliente_placa)) WHERE (cliente_placa IS NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_digital_contracts_user_id ON public.digital_contracts USING btree (user_id)",
  "CREATE INDEX IF NOT EXISTS garaje_alistamientos_moto_idx ON public.garaje_alistamientos USING btree (garaje_moto_id, created_at DESC)",
  "CREATE INDEX IF NOT EXISTS garaje_mantenimiento_items_moto_idx ON public.garaje_mantenimiento_items USING btree (garaje_moto_id)",
  "CREATE UNIQUE INDEX IF NOT EXISTS garaje_motos_fuente_ref_retenida_uidx ON public.garaje_motos USING btree (fuente, fuente_ref) WHERE ((estado = 'retenida'::text) AND (fuente_ref IS NOT NULL))",
  "CREATE INDEX IF NOT EXISTS idx_garaje_motos_origen ON public.garaje_motos USING btree (origen)",
  "CREATE INDEX IF NOT EXISTS idx_garaje_motos_parqueadero_estado ON public.garaje_motos USING btree (parqueadero_id, estado)",
  "CREATE INDEX IF NOT EXISTS idx_garaje_motos_placa ON public.garaje_motos USING btree (placa)",
  "CREATE INDEX IF NOT EXISTS idx_inventario_producto_novedades_producto ON public.inventario_producto_novedades USING btree (producto_id, created_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_inventario_productos_activo_stock ON public.inventario_productos USING btree (activo, stock)",
  "CREATE INDEX IF NOT EXISTS idx_inventario_productos_categoria_activo ON public.inventario_productos USING btree (categoria_id, activo)",
  "CREATE INDEX IF NOT EXISTS idx_inventario_productos_no_eliminados ON public.inventario_productos USING btree (stock, nombre) WHERE (eliminado_at IS NULL)",
  "CREATE INDEX IF NOT EXISTS idx_inventario_stock_ubicaciones_ubicacion ON public.inventario_stock_ubicaciones USING btree (ubicacion) WHERE (cantidad > 0)",
  "CREATE INDEX IF NOT EXISTS idx_inventario_traslados_producto ON public.inventario_traslados USING btree (producto_id, created_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_mecanicos_activo ON public.mecanicos USING btree (activo) WHERE (activo = true)",
  "CREATE INDEX IF NOT EXISTS idx_morosos_estado ON public.morosos USING btree (estado)",
  "CREATE INDEX IF NOT EXISTS idx_morosos_user_id ON public.morosos USING btree (user_id)",
  "CREATE INDEX IF NOT EXISTS idx_motos_para_recoger_estado ON public.motos_para_recoger USING btree (estado)",
  "CREATE INDEX IF NOT EXISTS idx_motos_para_recoger_user_id ON public.motos_para_recoger USING btree (user_id)",
  "CREATE INDEX IF NOT EXISTS idx_orden_taller_repuestos_estado ON public.orden_taller_repuestos USING btree (estado)",
  "CREATE INDEX IF NOT EXISTS idx_orden_taller_repuestos_orden ON public.orden_taller_repuestos USING btree (orden_id)",
  "CREATE INDEX IF NOT EXISTS idx_orden_taller_tiempos_mecanico ON public.orden_taller_tiempos USING btree (mecanico_id, inicio DESC)",
  "CREATE INDEX IF NOT EXISTS idx_orden_taller_tiempos_orden ON public.orden_taller_tiempos USING btree (orden_id)",
  "CREATE UNIQUE INDEX IF NOT EXISTS orden_taller_tiempos_un_tramo_abierto ON public.orden_taller_tiempos USING btree (orden_id) WHERE (fin IS NULL)",
  "CREATE INDEX IF NOT EXISTS idx_orden_taller_zonas_orden ON public.orden_taller_zonas USING btree (orden_id)",
  "CREATE INDEX IF NOT EXISTS idx_ordenes_taller_created ON public.ordenes_taller USING btree (created_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_ordenes_taller_estado ON public.ordenes_taller USING btree (estado)",
  "CREATE INDEX IF NOT EXISTS idx_ordenes_taller_mecanico ON public.ordenes_taller USING btree (mecanico_id)",
  "CREATE INDEX IF NOT EXISTS idx_ordenes_taller_placa ON public.ordenes_taller USING btree (upper(placa))",
  "CREATE UNIQUE INDEX IF NOT EXISTS ordenes_taller_numero_key ON public.ordenes_taller USING btree (numero)",
  "CREATE INDEX IF NOT EXISTS idx_pago_tarifa_aplicaciones_pago ON public.pago_tarifa_aplicaciones USING btree (pago_id)",
  "CREATE INDEX IF NOT EXISTS idx_pago_tarifa_aplicaciones_tarifa ON public.pago_tarifa_aplicaciones USING btree (tarifa_id)",
  "CREATE INDEX IF NOT EXISTS idx_pagos_cobro_grupo_id ON public.pagos USING btree (cobro_grupo_id) WHERE (cobro_grupo_id IS NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_pagos_compra_estado ON public.pagos USING btree (user_moto_compra_id, estado)",
  "CREATE INDEX IF NOT EXISTS idx_pagos_compra_producto_credito ON public.pagos USING btree (compra_producto_credito_id) WHERE (compra_producto_credito_id IS NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_pagos_estado_reportado ON public.pagos USING btree (estado, reportado_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_pagos_tarifa_objetivo ON public.pagos USING btree (tarifa_objetivo_id) WHERE (tarifa_objetivo_id IS NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_pagos_user_id ON public.pagos USING btree (user_id)",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_pagos_user_referencia_unique ON public.pagos USING btree (user_id, upper(TRIM(BOTH FROM referencia))) WHERE ((referencia IS NOT NULL) AND (TRIM(BOTH FROM referencia) <> ''::text))",
  "CREATE INDEX IF NOT EXISTS idx_pipeline_events_pending ON public.pipeline_events USING btree (created_at) WHERE (acked_at IS NULL)",
  "CREATE INDEX IF NOT EXISTS idx_pipeline_events_user ON public.pipeline_events USING btree (user_id, created_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_productos_credito_activo ON public.productos_credito USING btree (activo, orden)",
  "CREATE INDEX IF NOT EXISTS recogida_novedades_moto_idx ON public.recogida_novedades USING btree (garaje_moto_id, created_at DESC)",
  "CREATE INDEX IF NOT EXISTS recogida_traslado_items_estado_idx ON public.recogida_traslado_items USING btree (estado)",
  "CREATE INDEX IF NOT EXISTS recogida_traslado_items_moto_idx ON public.recogida_traslado_items USING btree (garaje_moto_id)",
  "CREATE INDEX IF NOT EXISTS sesiones_app_abierto_at_idx ON public.sesiones_app USING btree (abierto_at DESC)",
  "CREATE INDEX IF NOT EXISTS idx_solicitud_repuesto_items_solicitud ON public.solicitud_repuesto_items USING btree (solicitud_id)",
  "CREATE INDEX IF NOT EXISTS idx_solicitudes_taller_estado ON public.solicitudes_taller USING btree (estado)",
  "CREATE INDEX IF NOT EXISTS idx_solicitudes_taller_tipo_estado ON public.solicitudes_taller USING btree (tipo, estado)",
  "CREATE INDEX IF NOT EXISTS idx_solicitudes_taller_user_id ON public.solicitudes_taller USING btree (user_id)",
  "CREATE INDEX IF NOT EXISTS idx_tarifas_pagadas_compra ON public.tarifas_pagadas USING btree (user_moto_compra_id)",
  "CREATE INDEX IF NOT EXISTS idx_tarifas_pagadas_user_estado ON public.tarifas_pagadas USING btree (user_id, estado)",
  "CREATE INDEX IF NOT EXISTS idx_tarifas_pagadas_vencimiento_estado ON public.tarifas_pagadas USING btree (fecha_vencimiento, estado)",
  "CREATE INDEX IF NOT EXISTS idx_tarifas_producto_credito_item ON public.tarifas_producto_credito USING btree (compra_producto_credito_id)",
  "CREATE INDEX IF NOT EXISTS idx_tarifas_producto_credito_user_estado ON public.tarifas_producto_credito USING btree (user_id, estado)",
  "CREATE INDEX IF NOT EXISTS idx_tarjetas_propiedad_created ON public.tarjetas_propiedad USING btree (created_at DESC)",
  "CREATE UNIQUE INDEX IF NOT EXISTS idx_tarjetas_propiedad_placa_unique ON public.tarjetas_propiedad USING btree (placa) WHERE ((placa IS NOT NULL) AND (placa <> ''::text))",
  "CREATE INDEX IF NOT EXISTS idx_user_moto_compra_bike_id ON public.user_moto_compra USING btree (bike_id)",
  "CREATE INDEX IF NOT EXISTS idx_user_moto_compra_estado ON public.user_moto_compra USING btree (estado)",
  "CREATE INDEX IF NOT EXISTS idx_user_moto_compra_estado_fisico ON public.user_moto_compra USING btree (estado_fisico) WHERE (estado = 'entregada'::text)",
  "CREATE INDEX IF NOT EXISTS idx_user_moto_compra_user_id ON public.user_moto_compra USING btree (user_id)",
  "CREATE INDEX IF NOT EXISTS user_moto_compra_garaje_moto_idx ON public.user_moto_compra USING btree (garaje_moto_id) WHERE (garaje_moto_id IS NOT NULL)",
  "CREATE INDEX IF NOT EXISTS idx_users_status_admin ON public.users USING btree (status) WHERE (status = 'admin'::text)",
  "CREATE INDEX IF NOT EXISTS idx_users_status_visitador ON public.users USING btree (status) WHERE (status = 'visitador'::text)",
  "CREATE INDEX IF NOT EXISTS users_documents_referral_source_idx ON public.users_documents USING btree (referral_source) WHERE (referral_source IS NOT NULL)",
  "CREATE INDEX IF NOT EXISTS users_documents_user_id_idx ON public.users_documents USING btree (user_id)",
  "CREATE INDEX IF NOT EXISTS idx_users_tracking_user_id ON public.users_tracking USING btree (user_id)",
  "CREATE INDEX IF NOT EXISTS idx_venta_producto_borradores_expires ON public.venta_producto_borradores USING btree (expires_at)",
  "CREATE INDEX IF NOT EXISTS idx_venta_producto_items_venta ON public.venta_producto_items USING btree (venta_id)",
  "CREATE INDEX IF NOT EXISTS idx_ventas_moto_created ON public.ventas_moto USING btree (created_at DESC)",
  "CREATE INDEX IF NOT EXISTS ventas_moto_pendientes_idx ON public.ventas_moto USING btree (created_at DESC) WHERE (entregada_at IS NULL)",
  "CREATE INDEX IF NOT EXISTS idx_ventas_producto_created ON public.ventas_producto USING btree (created_at DESC)",
  "CREATE UNIQUE INDEX IF NOT EXISTS ventas_producto_consecutivo_uidx ON public.ventas_producto USING btree (consecutivo)",
  "CREATE INDEX IF NOT EXISTS idx_visitadores_activo ON public.visitadores USING btree (activo)",
  "CREATE INDEX IF NOT EXISTS idx_visitadores_user_id ON public.visitadores USING btree (user_id)",
  "CREATE INDEX IF NOT EXISTS idx_visitas_estado ON public.visitas USING btree (estado)",
  "CREATE INDEX IF NOT EXISTS idx_visitas_user_id ON public.visitas USING btree (user_id)",
  "CREATE INDEX IF NOT EXISTS idx_visitas_visitador_id ON public.visitas USING btree (visitador_id)",
];

const triggers = [
  "CREATE TRIGGER trg_bike_table_updated_at BEFORE UPDATE ON public.bike_table FOR EACH ROW EXECUTE FUNCTION set_bike_table_updated_at()",
  "CREATE TRIGGER cotizaciones_proteger_trg BEFORE DELETE OR UPDATE ON public.cotizaciones FOR EACH ROW EXECUTE FUNCTION cotizaciones_proteger()",
  "CREATE TRIGGER trg_digital_contracts_updated_at BEFORE UPDATE ON public.digital_contracts FOR EACH ROW EXECUTE FUNCTION set_digital_contracts_updated_at()",
  "CREATE TRIGGER trg_ensure_users_tracking_on_signed AFTER UPDATE ON public.digital_contracts FOR EACH ROW EXECUTE FUNCTION ensure_users_tracking_on_signed()",
  "CREATE TRIGGER trg_ensure_visita_on_signed AFTER UPDATE ON public.digital_contracts FOR EACH ROW EXECUTE FUNCTION ensure_visita_on_signed()",
  "CREATE TRIGGER trg_garaje_motos_updated_at BEFORE UPDATE ON public.garaje_motos FOR EACH ROW EXECUTE FUNCTION set_garaje_motos_updated_at()",
  "CREATE TRIGGER trg_garaje_parqueaderos_updated_at BEFORE UPDATE ON public.garaje_parqueaderos FOR EACH ROW EXECUTE FUNCTION set_garaje_parqueaderos_updated_at()",
  "CREATE TRIGGER trg_inventario_categorias_updated_at BEFORE UPDATE ON public.inventario_categorias FOR EACH ROW EXECUTE FUNCTION set_inventario_categorias_updated_at()",
  "CREATE TRIGGER trg_inventario_productos_updated_at BEFORE UPDATE ON public.inventario_productos FOR EACH ROW EXECUTE FUNCTION set_inventario_productos_updated_at()",
  "CREATE TRIGGER trg_mecanicos_updated_at BEFORE UPDATE ON public.mecanicos FOR EACH ROW EXECUTE FUNCTION set_updated_at()",
  "CREATE TRIGGER trg_morosos_updated_at BEFORE UPDATE ON public.morosos FOR EACH ROW EXECUTE FUNCTION set_morosos_updated_at()",
  "CREATE TRIGGER trg_motos_para_recoger_updated_at BEFORE UPDATE ON public.motos_para_recoger FOR EACH ROW EXECUTE FUNCTION set_motos_para_recoger_updated_at()",
  "CREATE TRIGGER trg_sync_garaje_on_moto_recogida BEFORE UPDATE ON public.motos_para_recoger FOR EACH ROW EXECUTE FUNCTION sync_garaje_on_moto_recogida()",
  "CREATE TRIGGER trg_orden_taller_repuestos_updated_at BEFORE UPDATE ON public.orden_taller_repuestos FOR EACH ROW EXECUTE FUNCTION set_updated_at()",
  "CREATE TRIGGER trg_orden_taller_zonas_updated_at BEFORE UPDATE ON public.orden_taller_zonas FOR EACH ROW EXECUTE FUNCTION set_updated_at()",
  "CREATE TRIGGER trg_ordenes_taller_updated_at BEFORE UPDATE ON public.ordenes_taller FOR EACH ROW EXECUTE FUNCTION set_updated_at()",
  "CREATE TRIGGER trg_aplicar_pago_on_confirm AFTER INSERT OR UPDATE ON public.pagos FOR EACH ROW EXECUTE FUNCTION trigger_aplicar_pago_on_confirm()",
  "CREATE TRIGGER trg_pagos_updated_at BEFORE UPDATE ON public.pagos FOR EACH ROW EXECUTE FUNCTION set_pagos_updated_at()",
  "CREATE TRIGGER trg_sync_compra_pago_flags AFTER INSERT OR DELETE OR UPDATE ON public.pagos FOR EACH ROW EXECUTE FUNCTION trigger_sync_compra_pago_flags()",
  "CREATE TRIGGER trg_sync_mora_on_pago AFTER INSERT OR DELETE OR UPDATE ON public.pagos FOR EACH ROW EXECUTE FUNCTION trigger_sync_mora_on_pago()",
  "CREATE TRIGGER trg_validate_pago BEFORE INSERT OR UPDATE ON public.pagos FOR EACH ROW EXECUTE FUNCTION validate_pago()",
  "CREATE TRIGGER pos_consecutivos_proteger BEFORE DELETE OR UPDATE ON public.pos_consecutivos FOR EACH ROW EXECUTE FUNCTION pos_consecutivos_proteger()",
  "CREATE TRIGGER trg_productos_credito_updated_at BEFORE UPDATE ON public.productos_credito FOR EACH ROW EXECUTE FUNCTION set_productos_credito_updated_at()",
  "CREATE TRIGGER trg_decrement_stock_on_solicitud_completada AFTER UPDATE ON public.solicitudes_taller FOR EACH ROW EXECUTE FUNCTION decrement_stock_on_solicitud_completada()",
  "CREATE TRIGGER trg_solicitudes_taller_updated_at BEFORE UPDATE ON public.solicitudes_taller FOR EACH ROW EXECUTE FUNCTION set_solicitudes_taller_updated_at()",
  "CREATE TRIGGER trg_sync_mora_on_tarifa_pagada AFTER INSERT OR UPDATE ON public.tarifas_pagadas FOR EACH ROW EXECUTE FUNCTION sync_mora_on_tarifa_pagada()",
  "CREATE TRIGGER trg_tarifas_pagadas_updated_at BEFORE UPDATE ON public.tarifas_pagadas FOR EACH ROW EXECUTE FUNCTION set_tarifas_pagadas_updated_at()",
  "CREATE TRIGGER trg_tarifas_producto_credito_updated_at BEFORE UPDATE ON public.tarifas_producto_credito FOR EACH ROW EXECUTE FUNCTION set_tarifas_producto_credito_updated_at()",
  "CREATE TRIGGER trg_decrement_bike_stock_on_entrega AFTER UPDATE ON public.user_moto_compra FOR EACH ROW EXECUTE FUNCTION decrement_bike_stock_on_entrega()",
  "CREATE TRIGGER trg_ensure_visita_on_lista_retiro AFTER UPDATE ON public.user_moto_compra FOR EACH ROW EXECUTE FUNCTION ensure_visita_on_lista_retiro()",
  "CREATE TRIGGER trg_generate_tarifas_on_entrega AFTER UPDATE ON public.user_moto_compra FOR EACH ROW EXECUTE FUNCTION generate_tarifas_on_entrega()",
  "CREATE TRIGGER trg_sync_compra_estado_on_pago BEFORE UPDATE ON public.user_moto_compra FOR EACH ROW EXECUTE FUNCTION sync_compra_estado_on_pago()",
  "CREATE TRIGGER trg_sync_compra_to_contract_admin_data AFTER INSERT OR UPDATE ON public.user_moto_compra FOR EACH ROW EXECUTE FUNCTION sync_compra_to_contract_admin_data()",
  "CREATE TRIGGER trg_sync_mora_on_compra AFTER INSERT OR UPDATE ON public.user_moto_compra FOR EACH ROW EXECUTE FUNCTION trigger_sync_mora_on_compra()",
  "CREATE TRIGGER trg_user_moto_compra_updated_at BEFORE UPDATE ON public.user_moto_compra FOR EACH ROW EXECUTE FUNCTION set_user_moto_compra_updated_at()",
  "CREATE TRIGGER trg_users_documents_hora_actualizacion BEFORE UPDATE ON public.users_documents FOR EACH ROW EXECUTE FUNCTION set_users_documents_hora_actualizacion()",
  "CREATE TRIGGER trg_users_tracking_updated_at BEFORE UPDATE ON public.users_tracking FOR EACH ROW EXECUTE FUNCTION set_users_tracking_updated_at()",
  "CREATE TRIGGER ventas_producto_consecutivo BEFORE INSERT ON public.ventas_producto FOR EACH ROW EXECUTE FUNCTION pos_asignar_consecutivo()",
  "CREATE TRIGGER ventas_producto_no_borrar BEFORE DELETE ON public.ventas_producto FOR EACH ROW EXECUTE FUNCTION ventas_producto_no_borrar()",
  "CREATE TRIGGER ventas_producto_proteger BEFORE UPDATE ON public.ventas_producto FOR EACH ROW EXECUTE FUNCTION ventas_producto_proteger()",
  "CREATE TRIGGER trg_visitadores_updated_at BEFORE UPDATE ON public.visitadores FOR EACH ROW EXECUTE FUNCTION set_visitadores_updated_at()",
  "CREATE TRIGGER trg_visitas_updated_at BEFORE UPDATE ON public.visitas FOR EACH ROW EXECUTE FUNCTION set_visitas_updated_at()",
];

const realtimeTables = [
  "mecanicos",
  "morosos",
  "motos_para_recoger",
  "orden_taller_repuestos",
  "orden_taller_tiempos",
  "orden_taller_zonas",
  "ordenes_taller",
  "pagos",
  "pipeline_events",
  "solicitudes_taller",
  "tarifas_pagadas",
  "user_moto_compra",
  "users_documents",
  "users_tracking",
  "visitas",
];

const buckets = [
  { id: "bike-images", public: true, limit: 5242880, mime: ["image/png", "image/jpeg", "image/webp"] },
  { id: "contract-documents", public: true, limit: 10485760, mime: ["application/pdf", "image/png", "image/jpeg"] },
  { id: "garaje-imagenes", public: true, limit: 5242880, mime: ["image/png", "image/jpeg", "image/webp"] },
  { id: "inventario-imagenes", public: true, limit: 5242880, mime: ["image/png", "image/jpeg", "image/webp"] },
  { id: "moto-documentos", public: false, limit: 10485760, mime: ["application/pdf"] },
  { id: "pagos-comprobantes", public: true, limit: 5242880, mime: ["image/png", "image/jpeg", "image/webp"] },
  { id: "taller-fotos", public: true, limit: 5242880, mime: ["image/png", "image/jpeg", "image/webp"] },
  { id: "user-documents", public: true, limit: 10485760, mime: ["image/jpeg", "image/png", "image/webp", "image/heic"] },
  { id: "visita-evidencias", public: true, limit: 52428800, mime: ["image/png", "image/jpeg", "image/webp", "video/mp4", "video/webm", "video/quicktime"] },
  { id: "visitador-fotos", public: true, limit: 5242880, mime: ["image/png", "image/jpeg", "image/webp"] },
];

const storagePolicies = [
  ["Allow admin delete moto documentos", "DELETE", "moto-documentos", null],
  ["Allow admin delete taller fotos", "DELETE", "taller-fotos", null],
  ["Allow admin delete contract documents", "DELETE", "contract-documents", null],
  ["Allow admin delete user documents", "DELETE", "user-documents", null],
  ["Allow admin delete visita evidencias", "DELETE", "visita-evidencias", null],
  ["Allow admin delete pagos comprobantes", "DELETE", "pagos-comprobantes", null],
  ["Allow admin delete garaje images", "DELETE", "garaje-imagenes", null],
  ["Allow admin delete bike images", "DELETE", "bike-images", null],
  ["Allow admin delete inventario images", "DELETE", "inventario-imagenes", null],
  ["Allow admin delete visitador fotos", "DELETE", "visitador-fotos", null],
  ["Allow admin read moto documentos", "SELECT", "moto-documentos", null],
  ["Allow admin update bike images", "UPDATE", "bike-images", null],
  ["Allow admin update garaje images", "UPDATE", "garaje-imagenes", null],
  ["Allow admin update inventario images", "UPDATE", "inventario-imagenes", null],
  ["Allow admin update moto documentos", "UPDATE", "moto-documentos", "moto-documentos"],
  ["Allow admin update taller fotos", "UPDATE", "taller-fotos", null],
  ["Allow admin update visitador fotos", "UPDATE", "visitador-fotos", null],
  ["Allow admin upload bike images", "INSERT", null, "bike-images"],
  ["Allow admin upload garaje images", "INSERT", null, "garaje-imagenes"],
  ["Allow admin upload inventario images", "INSERT", null, "inventario-imagenes"],
  ["Allow admin upload moto documentos", "INSERT", null, "moto-documentos"],
  ["Allow admin upload taller fotos", "INSERT", null, "taller-fotos"],
  ["Allow admin upload visitador fotos", "INSERT", null, "visitador-fotos"],
  ["Allow public read bike images", "SELECT", "bike-images", null],
  ["Allow public read contract documents", "SELECT", "contract-documents", null],
  ["Allow public read garaje images", "SELECT", "garaje-imagenes", null],
  ["Allow public read inventario images", "SELECT", "inventario-imagenes", null],
  ["Allow public read pagos comprobantes", "SELECT", "pagos-comprobantes", null],
  ["Allow public read taller fotos", "SELECT", "taller-fotos", null],
  ["Allow public read visita evidencias", "SELECT", "visita-evidencias", null],
  ["Allow public read visitador fotos", "SELECT", "visitador-fotos", null],
  ["Allow public update contract documents", "UPDATE", "contract-documents", "contract-documents"],
  ["Allow public update visitador photos", "UPDATE", "visitador-fotos", null],
  ["Allow public upload contract documents", "INSERT", null, "contract-documents"],
  ["Allow public upload visitador photos", "INSERT", null, "visitador-fotos"],
  ["Allow update pagos comprobantes", "UPDATE", "pagos-comprobantes", null],
  ["Allow update visita evidencias", "UPDATE", "visita-evidencias", null],
  ["Allow upload pagos comprobantes", "INSERT", null, "pagos-comprobantes"],
  ["Allow upload visita evidencias", "INSERT", null, "visita-evidencias"],
  ["user_documents_anon_insert", "INSERT", null, "user-documents"],
  ["user_documents_anon_select", "SELECT", "user-documents", null],
  ["user_documents_anon_update", "UPDATE", "user-documents", "user-documents"],
];

const lines = [];
const push = (...xs) => lines.push(...xs);

push("-- SP Ibagué: esquema inicial autosuficiente (extraído de sp_SolucionesBGA)");
push("-- Sin datos de clientes. Incluye tablas, RPCs, triggers, storage, realtime, grants y pg_cron.");
push("");
push("CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;");
push("");

for (const seq of sequences) {
  push(`CREATE SEQUENCE IF NOT EXISTS public.${seq};`);
}
push("");

for (const table of createOrder) {
  const cols = columns[table];
  if (!cols) throw new Error(`Missing columns for ${table}`);
  push(`CREATE TABLE IF NOT EXISTS public.${table} (`);
  push(`  ${cols}`);
  push(`);`);
  push("");
}

// Primary / unique / check first, then FKs
const puc = constraints.filter((c) => c.contype === "p" || c.contype === "u" || c.contype === "c");
const fks = constraints.filter((c) => c.contype === "f");

function normalizeTable(name) {
  return String(name).replace(/^public\./, "").replace(/"/g, "");
}

for (const c of puc) {
  const table = normalizeTable(c.table_name);
  if (table === "skylight_oauth") continue;
  push(
    `DO $$ BEGIN ALTER TABLE public.${table} ADD CONSTRAINT ${c.conname} ${c.def}; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  );
}
push("");
for (const c of fks) {
  const table = normalizeTable(c.table_name);
  if (table === "skylight_oauth") continue;
  push(
    `DO $$ BEGIN ALTER TABLE public.${table} ADD CONSTRAINT ${c.conname} ${c.def}; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  );
}
push("");

for (const idx of indexes) {
  push(`${idx};`);
}
push("");

// Stub for get_user_credit_count dependency if table creditos does not exist in live schema
// Live function references public.creditos which may be legacy; keep function as-is from dump.

for (const fn of functions) {
  // Skip get_user_credit_count if it references missing table — replace with safe stub
  if (fn.proname === "get_user_credit_count") {
    push(`CREATE OR REPLACE FUNCTION public.get_user_credit_count(p_user_id bigint)
 RETURNS bigint
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT count(*)::bigint
  FROM public.user_moto_compra
  WHERE user_id = p_user_id
    AND estado IN ('entregada', 'lista_retiro');
$function$;`);
    push("");
    continue;
  }
  push(fn.def.trim().replace(/;?\s*$/, "") + ";");
  push("");
}

for (const trg of triggers) {
  const name = trg.match(/CREATE TRIGGER (\S+)/)?.[1];
  const onMatch = trg.match(/ ON (public\.\S+|\S+) FOR /);
  if (name && onMatch) {
    push(`DROP TRIGGER IF EXISTS ${name} ON ${onMatch[1]};`);
  }
  push(`${trg};`);
}
push("");

// View atrasos — loaded from separate constant; write placeholder that matches live
const viewPath = path.join(__dirname, "atrasos-view.sql");
if (fs.existsSync(viewPath)) {
  push(fs.readFileSync(viewPath, "utf8").trim());
  push("");
} else {
  push("-- atrasos view written separately if missing");
}

push("-- Realtime");
push("DO $$ BEGIN");
push("  IF NOT EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN");
push("    CREATE PUBLICATION supabase_realtime;");
push("  END IF;");
push("END $$;");
for (const t of realtimeTables) {
  push(
    `DO $$ BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.${t}; EXCEPTION WHEN duplicate_object THEN NULL; END $$;`,
  );
}
push("");

push("-- Storage buckets");
for (const b of buckets) {
  const mime = b.mime.map((m) => `'${m}'`).join(", ");
  push(`INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('${b.id}', '${b.id}', ${b.public}, ${b.limit}, ARRAY[${mime}]::text[])
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;`);
}
push("");

push("-- Storage policies (idempotent)");
for (const [name, cmd, usingBucket, checkBucket] of storagePolicies) {
  const usingExpr = usingBucket ? `USING (bucket_id = '${usingBucket}')` : "";
  const checkExpr = checkBucket ? `WITH CHECK (bucket_id = '${checkBucket}')` : "";
  push(`DROP POLICY IF EXISTS "${name}" ON storage.objects;`);
  push(
    `CREATE POLICY "${name}" ON storage.objects FOR ${cmd} TO public ${usingExpr} ${checkExpr};`.replace(
      /\s+/g,
      " ",
    ),
  );
}
push("");

push("-- Grants (compat with anon key clients; RLS remains disabled like BGA)");
push("GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;");
push("GRANT ALL ON ALL TABLES IN SCHEMA public TO anon, authenticated, service_role;");
push("GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO anon, authenticated, service_role;");
push("GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO anon, authenticated, service_role;");
push("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;");
push("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;");
push("ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO anon, authenticated, service_role;");
push("");

push("-- pg_cron: evaluar mora diaria (6:00 America/Bogota = 11:00 UTC)");
push(`DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'evaluar_mora_diaria';
    PERFORM cron.schedule('evaluar_mora_diaria', '0 11 * * *', 'SELECT public.evaluar_mora_diaria()');
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron no disponible o sin permisos: %', SQLERRM;
END $$;`);
push("");

fs.mkdirSync(path.dirname(outMig), { recursive: true });
fs.writeFileSync(outMig, lines.join("\n"), "utf8");
console.log("Wrote", outMig, "bytes", fs.statSync(outMig).size);
console.log("functions", functions.length, "constraints", constraints.length, "tables", createOrder.length);

const seed = `-- Seed SP Ibagué (catálogos base + superadmin inicial)
-- Password inicial: cambia inmediatamente tras el primer login.

INSERT INTO public.users (id, "user", password, status, es_super, activo)
OVERRIDING SYSTEM VALUE
VALUES (1, 'superadmin', 'Cambiar123!', 'admin', true, true)
ON CONFLICT (id) DO NOTHING;

SELECT setval('public.users_id_seq', GREATEST((SELECT COALESCE(MAX(id), 1) FROM public.users), 1));

INSERT INTO public.usuario_acceso (user_id, permisos, alcance_referral)
VALUES (1, NULL, NULL)
ON CONFLICT (user_id) DO NOTHING;

INSERT INTO public.pos_consecutivos (serie, ultimo)
VALUES ('tienda', 0)
ON CONFLICT (serie) DO NOTHING;

INSERT INTO public.garaje_parqueaderos (id, nombre, slug, activo, orden)
OVERRIDING SYSTEM VALUE
VALUES
  (7, 'Bodega', 'bodega', true, 1),
  (8, 'Soluciones Pinilla', 'soluciones-pinilla', true, 2),
  (9, 'Bera Bucaramanga', 'bera-bucaramanga', true, 3),
  (10, 'Lavadero', 'lavadero', true, 4),
  (2, 'Calle 80', 'calle-80', true, 20),
  (3, 'Venecia Bog', 'venecia-bog', true, 21),
  (4, 'Av Boyacá', 'av-boyaca', true, 22),
  (11, 'Chía', 'chia', true, 30),
  (1, 'Bera Girardot', 'bera-girardot', true, 40),
  (12, 'Girardot SG', 'girardot-sg', true, 41),
  (5, 'Bera Ibagué', 'bera-ibague', true, 50),
  (6, 'Parqueadero particular', 'parqueadero-particular', true, 99)
ON CONFLICT (id) DO NOTHING;
SELECT setval('public.garaje_parqueaderos_id_seq', GREATEST((SELECT COALESCE(MAX(id), 1) FROM public.garaje_parqueaderos), 1));

INSERT INTO public.inventario_categorias (id, nombre, slug, activo, orden)
OVERRIDING SYSTEM VALUE
VALUES
  (1, 'Repuestos', 'repuestos', true, 1),
  (2, 'Lubricantes', 'lubricantes', true, 2),
  (3, 'Accesorios', 'accesorios', true, 3)
ON CONFLICT (id) DO NOTHING;
SELECT setval('public.inventario_categorias_id_seq', GREATEST((SELECT COALESCE(MAX(id), 1) FROM public.inventario_categorias), 1));

INSERT INTO public.bike_table (id, modelo, color, stock, cuota_inicial, cuota_diaria, activo, precio_venta, monto_visita)
OVERRIDING SYSTEM VALUE
VALUES
  (1, 'SBR 150', 'NEGRO', 0, 400000, 38000, true, 5900000, 25000),
  (2, 'SBR 150', 'AZUL', 0, 400000, 38000, true, 5900000, 25000),
  (3, 'GBR 200', 'NEGRO', 0, 700000, 50000, true, 10500000, 25000),
  (4, 'NKD 125', 'NEGRO', 0, 700000, 38000, true, 6200000, 25000),
  (5, 'BERA MILAN', 'BLANCA', 0, 900000, 44000, true, 7200000, 35000)
ON CONFLICT (id) DO NOTHING;
SELECT setval('public.bike_table_id_seq', GREATEST((SELECT COALESCE(MAX(id), 1) FROM public.bike_table), 1));
`;

fs.writeFileSync(outSeed, seed, "utf8");
console.log("Wrote", outSeed);
