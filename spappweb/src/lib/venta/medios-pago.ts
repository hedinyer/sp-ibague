export const VENTA_MEDIO_PAGO_VALUES = [
  "efectivo",
  "nequi",
  "davivienda",
  "datafono",
] as const;

export type VentaMedioPago = (typeof VENTA_MEDIO_PAGO_VALUES)[number];

export const VENTA_MEDIO_PAGO_LABELS: Record<VentaMedioPago, string> = {
  efectivo: "Efectivo",
  nequi: "Nequi",
  davivienda: "Davivienda / Daviplata",
  datafono: "Datáfono",
};
