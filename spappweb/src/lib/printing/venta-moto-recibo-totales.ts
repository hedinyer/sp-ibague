import {
  baseDesdeRecargoDatafono,
  esMedioDatafono,
  totalCobradoConRecargoGuardado,
} from "@/lib/payments/recargo-datafono";
import { parsePagoMixtoMoto } from "@/lib/caja/pago-mixto-moto";
import {
  VENTA_MEDIO_PAGO_LABELS,
  type VentaMedioPago,
} from "@/lib/venta/medios-pago";

export type TotalesReciboVentaMoto = {
  /** Base sobre la que aplica el 5% (solo tramo datáfono). */
  baseDatafono: number;
  recargo: number;
  /** montoPagado + recargo guardado. */
  totalCobrado: number;
  /** Una o más líneas de medio para el ticket. */
  medios: Array<{ label: string; monto: number }>;
};

/**
 * Desglose correcto del recibo de moto.
 * Antes el ticket aplicaba 5% sobre TODO el montoPagado y ponía un solo medio;
 * con pago mixto eso inflaba el total y ocultaba el efectivo.
 */
export function totalesReciboVentaMoto(input: {
  montoPagado: number;
  medioPago: VentaMedioPago;
  recargoDatafono: number;
  notas?: string | null;
}): TotalesReciboVentaMoto {
  const montoPagado = Math.max(0, Math.round(Number(input.montoPagado) || 0));
  const recargo = Math.max(0, Math.round(Number(input.recargoDatafono) || 0));
  const mixto = parsePagoMixtoMoto(input.notas);

  let baseDatafono = 0;
  if (mixto && mixto.datafono > 0) {
    baseDatafono = mixto.datafono;
  } else if (esMedioDatafono(input.medioPago)) {
    baseDatafono = montoPagado;
  } else if (recargo > 0) {
    baseDatafono = baseDesdeRecargoDatafono(recargo);
  }

  const medios: TotalesReciboVentaMoto["medios"] = [];
  if (mixto) {
    if (mixto.efectivo > 0) {
      medios.push({
        label: VENTA_MEDIO_PAGO_LABELS.efectivo,
        monto: mixto.efectivo,
      });
    }
    if (mixto.datafono > 0) {
      medios.push({
        label: VENTA_MEDIO_PAGO_LABELS.datafono,
        monto: mixto.datafono,
      });
    }
  } else {
    medios.push({
      label: VENTA_MEDIO_PAGO_LABELS[input.medioPago],
      monto: montoPagado,
    });
  }

  return {
    baseDatafono,
    recargo,
    totalCobrado: totalCobradoConRecargoGuardado(montoPagado, recargo),
    medios,
  };
}
