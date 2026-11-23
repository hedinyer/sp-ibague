"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ExternalLink, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  addCompraProductoCredito,
  removeCompraProductoCredito,
  setCompraProductoCreditoPlazo,
} from "@/lib/actions/admin-actions";
import { removePagoAbono } from "@/lib/actions/payment-comprobante-actions";
import {
  abonosProducto,
  conceptoProductoCompleto,
  diasProductoCubiertos,
  faltanteProducto,
  montoEsperadoProducto,
  sumAbonosProducto,
  type ProductoCreditoPagoConcepto,
} from "@/lib/payments/producto-credito-progress";
import {
  defaultUbicacionConStock,
  labelUbicacion,
  type CompraProductoCreditoRow,
  type InventarioProductoRow,
  type MedioPagoAdmin,
  type PagoRow,
  type ProductoCreditoRow,
  type TarifaProductoCreditoRow,
  type UserMotoCompraRow,
} from "@/lib/pipeline/types";
import { formatCop, formatDate } from "@/lib/utils/format";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { TouchSelect } from "@/components/ui/touch-select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { listInventarioProductos } from "@/lib/actions/inventario-actions";
import { PaymentComprobanteDialog } from "@/components/pipeline/payment-comprobante-dialog";
import { ProductoCreditoTalonario } from "@/components/pipeline/producto-credito-talonario";
import { Badge } from "@/components/ui/badge";

const UBICACIONES = ["Soluciones", "Bera", "Bodega"] as const;

interface CreditProductsPanelProps {
  compra: UserMotoCompraRow | null;
  items: CompraProductoCreditoRow[];
  catalogo: ProductoCreditoRow[];
  inventario?: InventarioProductoRow[];
  tarifasProducto: TarifaProductoCreditoRow[];
  pagos: PagoRow[];
  userId: number;
  referenciasUsadas?: string[];
  clienteNombre?: string;
  clienteCedula?: string;
}

function totalInicial(items: CompraProductoCreditoRow[]): number {
  return items.reduce(
    (sum, item) => sum + item.cuota_inicial_monto * item.cantidad,
    0,
  );
}

function totalDiario(items: CompraProductoCreditoRow[]): number {
  return items.reduce(
    (sum, item) => sum + item.cuota_diaria_monto * item.cantidad,
    0,
  );
}

function formatPlazoDias(dias: number | null | undefined): string | null {
  if (dias == null || dias <= 0) return null;
  return dias === 1 ? "1 día" : `${dias} días`;
}

function itemCuotaLine(item: CompraProductoCreditoRow): string {
  const diaria = formatCop(item.cuota_diaria_monto * item.cantidad);
  const plazo = formatPlazoDias(item.plazo_dias);
  return plazo ? `${diaria}/día durante ${plazo}` : `${diaria}/día`;
}

export function CreditProductsPanel({
  compra,
  items,
  catalogo,
  inventario = [],
  tarifasProducto,
  pagos,
  userId,
  referenciasUsadas = [],
  clienteNombre = "Cliente",
  clienteCedula = "",
}: CreditProductsPanelProps) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [inventarioLive, setInventarioLive] = useState(inventario);
  const [inventarioLoading, setInventarioLoading] = useState(false);
  const [pending, startTransition] = useTransition();
  const [pagoDialog, setPagoDialog] = useState<{
    item: CompraProductoCreditoRow;
    concepto: ProductoCreditoPagoConcepto;
    medio: MedioPagoAdmin;
  } | null>(null);

  useEffect(() => {
    if (!open || inventarioLive.length > 0) return;
    let cancelled = false;
    setInventarioLoading(true);
    void listInventarioProductos()
      .then((rows) => {
        if (!cancelled) setInventarioLive(rows);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setInventarioLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, inventarioLive.length]);

  if (!compra) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-sm text-muted-foreground">
          Asigna una moto antes de agregar productos a crédito.
        </CardContent>
      </Card>
    );
  }

  const canEdit =
    compra.estado === "pendiente_pago" ||
    compra.estado === "entregada" ||
    compra.estado === "saldada";
  const canRegisterPagos = compra.estado !== "cancelada";
  const activos = catalogo.filter((p) => p.activo);

  function handleRemove(itemId: string) {
    startTransition(async () => {
      try {
        await removeCompraProductoCredito(itemId, userId);
        toast.success("Producto quitado.");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Error al quitar.");
      }
    });
  }

  function handleSetPlazo(itemId: string, plazoDias: number) {
    startTransition(async () => {
      try {
        await setCompraProductoCreditoPlazo({ itemId, userId, plazoDias });
        toast.success("Plazo guardado.");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Error al guardar plazo.");
      }
    });
  }

  function handleRemoveAbono(pagoId: string) {
    startTransition(async () => {
      try {
        await removePagoAbono(pagoId, userId);
        toast.success("Abono eliminado.");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "Error al eliminar.");
      }
    });
  }

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Productos a crédito</CardTitle>
          <p className="text-sm text-muted-foreground">
            Busca el producto. Al agregarlo, el inventario baja solo. Visita o
            mano de obra no descuentan stock.
          </p>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {items.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {items.map((item) => {
                const inicialEsperado = montoEsperadoProducto(
                  item,
                  "producto_inicial",
                );
                const cuotaEsperado = montoEsperadoProducto(
                  item,
                  "producto_cuota",
                );
                const inicialPagado = sumAbonosProducto(
                  pagos,
                  item.id,
                  "producto_inicial",
                );
                const cuotaPagado = sumAbonosProducto(
                  pagos,
                  item.id,
                  "producto_cuota",
                );
                const inicialOk = conceptoProductoCompleto(
                  item,
                  pagos,
                  "producto_inicial",
                );
                const cuotaOk = conceptoProductoCompleto(
                  item,
                  pagos,
                  "producto_cuota",
                );
                const diasCubiertos = diasProductoCubiertos(item, pagos);
                const abonosInicial = abonosProducto(
                  pagos,
                  item.id,
                  "producto_inicial",
                );
                const abonosCuota = abonosProducto(
                  pagos,
                  item.id,
                  "producto_cuota",
                );

                return (
                  <li
                    key={item.id}
                    className="rounded-lg border border-border p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium">
                          {item.nombre}
                          {item.cantidad > 1 ? ` × ${item.cantidad}` : ""}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          Inicial{" "}
                          {formatCop(item.cuota_inicial_monto * item.cantidad)} ·{" "}
                          {itemCuotaLine(item)}
                          {item.inventario_producto_id
                            ? ` · Inventario${item.ubicacion ? ` (${item.ubicacion})` : ""}`
                            : ""}
                        </p>
                        {item.plazo_dias != null && item.plazo_dias > 0 ? (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Total cuotas diarias{" "}
                            {formatCop(
                              item.cuota_diaria_monto *
                                item.cantidad *
                                item.plazo_dias,
                            )}
                          </p>
                        ) : (
                          <SetPlazoInline
                            disabled={pending}
                            onSave={(dias) => handleSetPlazo(item.id, dias)}
                          />
                        )}
                        {item.notas && (
                          <p className="mt-1 text-xs text-muted-foreground">
                            {item.notas}
                          </p>
                        )}
                      </div>
                      {canEdit && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          disabled={pending}
                          onClick={() => handleRemove(item.id)}
                          title="Quitar producto"
                        >
                          <Trash2 className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                    </div>

                    {canRegisterPagos && (
                      <div className="mt-4 flex flex-col gap-3">
                        <ProductoConceptoPagos
                          titulo="Inicial del producto"
                          esperado={inicialEsperado}
                          pagado={inicialPagado}
                          completo={inicialOk}
                          faltante={faltanteProducto(
                            item,
                            pagos,
                            "producto_inicial",
                          )}
                          abonos={abonosInicial}
                          pending={pending}
                          onAdd={() =>
                            setPagoDialog({
                              item,
                              concepto: "producto_inicial",
                              medio: "nequi_nicolas",
                            })
                          }
                          onAddEfectivo={() =>
                            setPagoDialog({
                              item,
                              concepto: "producto_inicial",
                              medio: "efectivo",
                            })
                          }
                          onRemoveAbono={handleRemoveAbono}
                        />
                        <ProductoConceptoPagos
                          titulo="Cuotas diarias del producto"
                          esperado={cuotaEsperado}
                          pagado={cuotaPagado}
                          completo={cuotaOk}
                          faltante={faltanteProducto(
                            item,
                            pagos,
                            "producto_cuota",
                          )}
                          abonos={abonosCuota}
                          pending={pending}
                          detalleExtra={
                            item.plazo_dias != null && item.plazo_dias > 0
                              ? `${diasCubiertos} de ${item.plazo_dias} días cubiertos`
                              : undefined
                          }
                          disabledAdd={
                            !(item.plazo_dias != null && item.plazo_dias > 0)
                          }
                          onAdd={() =>
                            setPagoDialog({
                              item,
                              concepto: "producto_cuota",
                              medio: "nequi_nicolas",
                            })
                          }
                          onAddEfectivo={() =>
                            setPagoDialog({
                              item,
                              concepto: "producto_cuota",
                              medio: "efectivo",
                            })
                          }
                          onRemoveAbono={handleRemoveAbono}
                        />
                      </div>
                    )}

                    <ProductoCreditoTalonario
                      userId={userId}
                      compraProductoCreditoId={item.id}
                      tarifas={tarifasProducto.filter(
                        (t) => t.compra_producto_credito_id === item.id,
                      )}
                    />
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="rounded-lg border border-dashed border-border py-6 text-center text-sm text-muted-foreground">
              Sin productos a crédito agregados.
            </p>
          )}

          {(items.length > 0 || !canEdit) && (
            <div className="rounded-lg border border-border bg-muted/50 p-3 text-sm">
              <p className="text-muted-foreground">Totales productos a crédito</p>
              <p>
                Inicial {formatCop(totalInicial(items))} · Cuota diaria{" "}
                {formatCop(totalDiario(items))}
              </p>
            </div>
          )}

          {canEdit && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setOpen(true)}
              disabled={pending}
            >
              <Plus className="mr-2 h-4 w-4" />
              Agregar producto
            </Button>
          )}
        </CardContent>
      </Card>

      <AddCreditProductDialog
        open={open}
        onOpenChange={setOpen}
        catalogo={activos}
        inventario={inventarioLive}
        inventarioLoading={inventarioLoading}
        compraId={compra.id}
        userId={userId}
        pending={pending}
        onAdd={(input) =>
          startTransition(async () => {
            try {
              const result = await addCompraProductoCredito(input);
              toast.success(
                result.descontoStock
                  ? "Agregado. El inventario ya bajó."
                  : "Agregado. No está en inventario, el stock no cambia.",
              );
              setOpen(false);
              router.refresh();
            } catch (e) {
              toast.error(e instanceof Error ? e.message : "Error al agregar.");
            }
          })
        }
      />

      {pagoDialog && (
        <PaymentComprobanteDialog
          open={!!pagoDialog}
          onOpenChange={(next) => {
            if (!next) setPagoDialog(null);
          }}
          contexto={pagoDialog.concepto}
          compraProductoCreditoId={pagoDialog.item.id}
          contextoTitulo={pagoDialog.item.nombre}
          userId={userId}
          compraId={compra.id}
          montoEsperado={montoEsperadoProducto(
            pagoDialog.item,
            pagoDialog.concepto,
          )}
          montoFaltante={faltanteProducto(
            pagoDialog.item,
            pagos,
            pagoDialog.concepto,
          )}
          referenciasUsadas={referenciasUsadas}
          clienteNombre={clienteNombre}
          clienteCedula={clienteCedula}
          motoModelo={compra.modelo}
          motoColor={compra.color}
          placa={compra.placa}
          initialMedioPago={pagoDialog.medio}
          onSuccess={() => {
            setPagoDialog(null);
            router.refresh();
          }}
        />
      )}
    </>
  );
}

function ProductoConceptoPagos({
  titulo,
  esperado,
  pagado,
  completo,
  faltante,
  abonos,
  pending,
  detalleExtra,
  disabledAdd,
  onAdd,
  onAddEfectivo,
  onRemoveAbono,
}: {
  titulo: string;
  esperado: number;
  pagado: number;
  completo: boolean;
  faltante: number;
  abonos: PagoRow[];
  pending: boolean;
  detalleExtra?: string;
  disabledAdd?: boolean;
  onAdd: () => void;
  onAddEfectivo: () => void;
  onRemoveAbono: (pagoId: string) => void;
}) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium">{titulo}</p>
          <p className="text-xs text-muted-foreground">
            {formatCop(pagado)} de {formatCop(esperado)}
            {faltante > 0 ? ` · faltan ${formatCop(faltante)}` : ""}
            {detalleExtra ? ` · ${detalleExtra}` : ""}
          </p>
        </div>
        <Badge variant={completo ? "outline" : "secondary"}>
          {completo ? "Cubierto" : "Pendiente"}
        </Badge>
      </div>

      {abonos.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1.5">
          {abonos.map((abono) => (
            <li
              key={abono.id}
              className="flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <span>
                {formatCop(abono.monto)}
                {abono.fecha_comprobante || abono.confirmado_at
                  ? ` · ${formatDate(abono.fecha_comprobante ?? abono.confirmado_at)}`
                  : ""}
                {abono.referencia ? ` · ${abono.referencia}` : ""}
              </span>
              <span className="flex items-center gap-1">
                {abono.comprobante_url ? (
                  <a
                    href={abono.comprobante_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-primary underline-offset-2 hover:underline"
                  >
                    <ExternalLink className="h-3 w-3" />
                    Ver
                  </a>
                ) : null}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  disabled={pending}
                  onClick={() => onRemoveAbono(abono.id)}
                  title="Eliminar abono"
                >
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </Button>
              </span>
            </li>
          ))}
        </ul>
      )}

      {!completo && (
        <div className="mt-2 flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending || disabledAdd || esperado <= 0}
            onClick={onAdd}
          >
            Agregar abono
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={pending || disabledAdd || esperado <= 0}
            onClick={onAddEfectivo}
          >
            Efectivo
          </Button>
        </div>
      )}
    </div>
  );
}

function SetPlazoInline({
  disabled,
  onSave,
}: {
  disabled: boolean;
  onSave: (dias: number) => void;
}) {
  const [dias, setDias] = useState("");
  const parsed = Number(dias);
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <Label htmlFor="plazo-inline" className="text-xs text-muted-foreground">
        ¿Cuántos días se paga?
      </Label>
      <Input
        id="plazo-inline"
        type="number"
        min={1}
        className="h-8 w-20"
        value={dias}
        disabled={disabled}
        onChange={(e) => setDias(e.target.value)}
        placeholder="días"
      />
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={disabled || !Number.isFinite(parsed) || parsed <= 0}
        onClick={() => onSave(parsed)}
      >
        Guardar plazo
      </Button>
    </div>
  );
}

function stockEnUbicacion(
  producto: InventarioProductoRow,
  ubicacion: string,
): number {
  const fromStocks = producto.stocks?.find((s) => s.ubicacion === ubicacion);
  if (fromStocks) return Number(fromStocks.cantidad) || 0;
  if (producto.ubicacion === ubicacion) return Number(producto.stock) || 0;
  return 0;
}

function AddCreditProductDialog({
  open,
  onOpenChange,
  catalogo,
  inventario,
  inventarioLoading = false,
  compraId,
  userId,
  pending,
  onAdd,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  catalogo: ProductoCreditoRow[];
  inventario: InventarioProductoRow[];
  inventarioLoading?: boolean;
  compraId: string;
  userId: number;
  pending: boolean;
  onAdd: (input: {
    compraId: string;
    userId: number;
    productoCreditoId?: number;
    inventarioProductoId?: number;
    ubicacion?: "Soluciones" | "Bera" | "Bodega";
    nombre?: string;
    cuotaInicial?: number;
    cuotaDiaria?: number;
    plazoDias?: number;
    cantidad: number;
    notas?: string;
  }) => void;
}) {
  const inventariosActivos = inventario.filter(
    (p) => p.activo !== false && !p.eliminado_at,
  );
  const [productoId, setProductoId] = useState("");
  const [inventarioId, setInventarioId] = useState("");
  const [ubicacion, setUbicacion] =
    useState<(typeof UBICACIONES)[number]>("Soluciones");
  const [nombre, setNombre] = useState("");
  const [cuotaInicial, setCuotaInicial] = useState("");
  const [cuotaDiaria, setCuotaDiaria] = useState("");
  const [plazoDias, setPlazoDias] = useState("");
  const [cantidad, setCantidad] = useState("1");
  const [notas, setNotas] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [fueraDeInventario, setFueraDeInventario] = useState(false);
  const [usarCatalogo, setUsarCatalogo] = useState(false);

  const selectedCat = catalogo.find((p) => String(p.id) === productoId);
  const selectedInv = inventariosActivos.find(
    (p) => String(p.id) === inventarioId,
  );
  const stockDisp = selectedInv
    ? stockEnUbicacion(selectedInv, ubicacion)
    : 0;
  const consulta = busqueda.trim().toLowerCase().replace(/\s+/g, " ");
  const coincidencias =
    consulta.length < 2
      ? []
      : inventariosActivos
          .filter((p) => {
            const nombreNorm = p.nombre.toLowerCase();
            const sku = (p.sku ?? "").toLowerCase();
            return nombreNorm.includes(consulta) || sku.includes(consulta);
          })
          .slice(0, 8);
  const sedesConStock = selectedInv
    ? UBICACIONES.filter((u) => stockEnUbicacion(selectedInv, u) > 0)
    : [];

  useEffect(() => {
    if (!open) return;
    setProductoId("");
    setInventarioId("");
    setUbicacion("Soluciones");
    setNombre("");
    setCuotaInicial("0");
    setCuotaDiaria("");
    setPlazoDias("30");
    setCantidad("1");
    setNotas("");
    setBusqueda("");
    setFueraDeInventario(false);
    setUsarCatalogo(false);
  }, [open]);

  useEffect(() => {
    if (!usarCatalogo || !selectedCat) return;
    setCuotaInicial(String(selectedCat.cuota_inicial));
    setCuotaDiaria(String(selectedCat.cuota_diaria));
    setPlazoDias(
      selectedCat.plazo_dias != null ? String(selectedCat.plazo_dias) : "30",
    );
    setNombre(selectedCat.nombre);
  }, [usarCatalogo, selectedCat]);

  function elegirInventario(id: string) {
    const producto = inventariosActivos.find((p) => String(p.id) === id);
    if (!producto) return;
    setInventarioId(id);
    setFueraDeInventario(false);
    setUsarCatalogo(false);
    setBusqueda("");
    setNombre(producto.nombre);
    setUbicacion(defaultUbicacionConStock(producto) ?? "Soluciones");
    const precio = Number(producto.precio) || 0;
    const plazo = Number(plazoDias) > 0 ? Number(plazoDias) : 30;
    setCuotaDiaria(
      String(Math.max(1000, Math.round(precio / Math.max(plazo, 1)))),
    );
  }

  function volverABuscar() {
    setInventarioId("");
    setFueraDeInventario(false);
    setUsarCatalogo(false);
    setProductoId("");
    setNombre("");
    setCuotaDiaria("");
  }

  const parsedCantidad = Number(cantidad);
  const parsedInicial = Number(cuotaInicial);
  const parsedDiaria = Number(cuotaDiaria);
  const parsedPlazo = Number(plazoDias);
  const cuotasOk =
    Number.isFinite(parsedCantidad) &&
    parsedCantidad > 0 &&
    Number.isFinite(parsedDiaria) &&
    parsedDiaria > 0 &&
    Number.isFinite(parsedPlazo) &&
    parsedPlazo > 0 &&
    Number.isFinite(parsedInicial) &&
    parsedInicial >= 0;
  const origenOk = inventarioId
    ? stockDisp >= parsedCantidad
    : usarCatalogo
      ? Boolean(productoId)
      : fueraDeInventario &&
        Boolean(nombre.trim()) &&
        coincidencias.length === 0;

  const canSubmit = cuotasOk && origenOk;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto bg-background sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Agregar producto a crédito</DialogTitle>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          {selectedInv ? (
            <div className="flex flex-col gap-2 rounded-lg border border-border bg-muted/40 p-3">
              <p className="text-sm font-medium">{selectedInv.nombre}</p>
              <p className="text-xs text-muted-foreground">
                Se descuenta {parsedCantidad > 0 ? parsedCantidad : 1} de{" "}
                {labelUbicacion(ubicacion)}. Hay {stockDisp}.
              </p>
              {sedesConStock.length > 1 ? (
                <TouchSelect
                  aria-label="Sede de donde sale el stock"
                  value={ubicacion}
                  onChange={(v) =>
                    setUbicacion(v as (typeof UBICACIONES)[number])
                  }
                  options={sedesConStock.map((u) => ({
                    value: u,
                    label: `${labelUbicacion(u)} · hay ${stockEnUbicacion(selectedInv, u)}`,
                  }))}
                />
              ) : null}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 w-fit px-0"
                onClick={volverABuscar}
              >
                Cambiar producto
              </Button>
            </div>
          ) : usarCatalogo ? (
            <div className="flex flex-col gap-2">
              <Label>Catálogo de cuotas</Label>
              <TouchSelect
                aria-label="Producto del catálogo"
                value={productoId}
                onChange={setProductoId}
                placeholder="Seleccionar"
                options={catalogo.map((p) => ({
                  value: String(p.id),
                  label: `${p.nombre} · ini. ${formatCop(p.cuota_inicial)} · ${formatCop(p.cuota_diaria)}/día${
                    p.plazo_dias != null ? ` × ${p.plazo_dias} días` : ""
                  }`,
                }))}
              />
              <p className="text-xs text-muted-foreground">
                El catálogo no descuenta inventario.
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 w-fit px-0"
                onClick={volverABuscar}
              >
                Buscar en inventario
              </Button>
            </div>
          ) : fueraDeInventario ? (
            <div className="flex flex-col gap-2">
              <Label htmlFor="cp-nombre">Nombre</Label>
              <Input
                id="cp-nombre"
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                placeholder="Visita, mano de obra…"
              />
              <p className="text-xs text-muted-foreground">
                Esto no baja el inventario.
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-8 w-fit px-0"
                onClick={volverABuscar}
              >
                Buscar en inventario
              </Button>
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              <Label htmlFor="cp-buscar">Producto</Label>
              <Input
                id="cp-buscar"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Nombre o código"
                autoComplete="off"
              />
              {inventarioLoading ? (
                <p className="text-sm text-muted-foreground">
                  Cargando inventario…
                </p>
              ) : coincidencias.length > 0 ? (
                <ul className="flex max-h-48 flex-col gap-1 overflow-y-auto">
                  {coincidencias.map((p) => (
                    <li key={p.id}>
                      <button
                        type="button"
                        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg border border-border px-3 py-2 text-left text-sm active:bg-muted"
                        onClick={() => elegirInventario(String(p.id))}
                      >
                        <span className="min-w-0 truncate font-medium">
                          {p.nombre}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          Hay {p.stock}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              ) : consulta.length >= 2 ? (
                <p className="text-sm text-muted-foreground">
                  Nada coincide en inventario.
                </p>
              ) : (
                <p className="text-sm text-muted-foreground">
                  Escribe al menos 2 letras. Al elegir, el stock baja solo.
                </p>
              )}
              {!inventarioLoading && consulta.length >= 2 && coincidencias.length === 0 ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setFueraDeInventario(true);
                      setNombre(busqueda.trim());
                    }}
                  >
                    Agregar sin descontar stock
                  </Button>
                  {catalogo.length > 0 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setUsarCatalogo(true);
                        setProductoId(
                          catalogo[0] ? String(catalogo[0].id) : "",
                        );
                      }}
                    >
                      Usar catálogo de cuotas
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="cp-inicial">Cuota inicial</Label>
              <Input
                id="cp-inicial"
                type="number"
                min={0}
                value={cuotaInicial}
                onChange={(e) => setCuotaInicial(e.target.value)}
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="cp-diaria">Cuota diaria</Label>
              <Input
                id="cp-diaria"
                type="number"
                min={1}
                value={cuotaDiaria}
                onChange={(e) => setCuotaDiaria(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="cp-plazo">Días de cuota (plazo)</Label>
              <Input
                id="cp-plazo"
                type="number"
                min={1}
                value={plazoDias}
                onChange={(e) => setPlazoDias(e.target.value)}
                placeholder="Ej. 30"
              />
            </div>
            <div className="flex flex-col gap-2">
              <Label htmlFor="cp-cantidad">Cantidad</Label>
              <Input
                id="cp-cantidad"
                type="number"
                min={1}
                value={cantidad}
                onChange={(e) => setCantidad(e.target.value)}
              />
            </div>
          </div>

          {Number.isFinite(parsedDiaria) &&
          parsedDiaria > 0 &&
          Number.isFinite(parsedPlazo) &&
          parsedPlazo > 0 ? (
            <p className="text-xs text-muted-foreground">
              Talonario: {parsedPlazo} día{parsedPlazo === 1 ? "" : "s"} ×{" "}
              {formatCop(parsedDiaria)}
              {Number.isFinite(parsedCantidad) && parsedCantidad > 1
                ? ` × ${parsedCantidad}`
                : ""}{" "}
              ={" "}
              {formatCop(
                parsedDiaria *
                  parsedPlazo *
                  (Number.isFinite(parsedCantidad) && parsedCantidad > 0
                    ? parsedCantidad
                    : 1),
              )}
              {Number.isFinite(parsedInicial) && parsedInicial >= 0
                ? ` · con inicial ${formatCop(
                    parsedInicial *
                      (Number.isFinite(parsedCantidad) && parsedCantidad > 0
                        ? parsedCantidad
                        : 1) +
                      parsedDiaria *
                        parsedPlazo *
                        (Number.isFinite(parsedCantidad) && parsedCantidad > 0
                          ? parsedCantidad
                          : 1),
                  )}`
                : ""}
              .
            </p>
          ) : null}

          <div className="flex flex-col gap-2">
            <Label htmlFor="cp-notas">Notas (opcional)</Label>
            <Input
              id="cp-notas"
              value={notas}
              onChange={(e) => setNotas(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            type="button"
            className="bg-primary text-primary-foreground hover:bg-primary/80"
            disabled={pending || !canSubmit}
            onClick={() =>
              onAdd({
                compraId,
                userId,
                ...(inventarioId
                  ? {
                      inventarioProductoId: Number(inventarioId),
                      ubicacion,
                      nombre: nombre.trim() || undefined,
                    }
                  : usarCatalogo && productoId
                    ? { productoCreditoId: Number(productoId) }
                    : { nombre: nombre.trim() }),
                cuotaInicial: parsedInicial,
                cuotaDiaria: parsedDiaria,
                plazoDias: parsedPlazo,
                cantidad: parsedCantidad,
                notas: notas.trim() || undefined,
              })
            }
          >
            Agregar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

