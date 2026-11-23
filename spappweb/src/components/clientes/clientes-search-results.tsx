"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ViewTransition, useEffect, useState, useTransition } from "react";
import { ArrowRight, Bike, FileText, MoreHorizontal, User } from "lucide-react";
import { toast } from "sonner";
import {
  activarCliente,
  cancelCompra,
  deleteClienteSinVisita,
  markMotoRecogidaByUserId,
  setClienteSello,
} from "@/lib/actions/admin-actions";
import { assertClaveAccionesCliente } from "@/lib/actions/clientes-clave-actions";
import { compareClientSearchResults } from "@/lib/clientes/clientes-list-filters";
import {
  COMPRA_ESTADO_LABELS,
  type ClientSearchResult,
} from "@/lib/pipeline/types";
import { formatDateOnly } from "@/lib/utils/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { GenerarFacturasDialog } from "@/components/clientes/generar-facturas-dialog";
import { MultaPendienteBanner } from "@/components/clientes/multa-pendiente-banner";
import { formatCop } from "@/lib/utils/format";
import { cn } from "@/lib/utils";

function PhotoThumb({
  src,
  alt,
  fallback,
  eager = false,
}: {
  src: string | null;
  alt: string;
  fallback: "user" | "bike";
  eager?: boolean;
}) {
  if (src) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={src}
        alt={alt}
        className="h-full w-full object-cover"
        loading={eager ? "eager" : "lazy"}
        decoding="async"
      />
    );
  }
  return (
    <div className="flex h-full w-full items-center justify-center bg-muted text-muted-foreground">
      {fallback === "user" ? (
        <User className="h-7 w-7" />
      ) : (
        <Bike className="h-7 w-7" />
      )}
    </div>
  );
}

type AccionProtegida =
  | "recoger"
  | "cancelar"
  | "activar"
  | "eliminar"
  | "fiscalia"
  | "transito";

type StampTone = "cancelado" | "recogida" | "fiscalia" | "transito";

const ACCION_COPY: Record<
  AccionProtegida,
  { title: string; description: string; confirm: string }
> = {
  recoger: {
    title: "Recoger moto",
    description:
      "La moto pasará al garaje. Luego completa la foto de placa y la ubicación.",
    confirm: "Recoger moto",
  },
  cancelar: {
    title: "Cancelar contrato",
    description:
      "La compra quedará como cancelada y se verá el sello en la tarjeta. No se borra la información del cliente ni el historial.",
    confirm: "Sí, cancelar",
  },
  activar: {
    title: "Activar cliente",
    description:
      "Se quitarán los sellos (cancelado, recogida, fiscalía o tránsito) y el cliente volverá a quedar activo.",
    confirm: "Activar",
  },
  eliminar: {
    title: "Eliminar cliente",
    description:
      "Se borrarán por completo su cuenta, solicitud, contrato, visitas, pagos, moto y archivos. Esta acción no se puede deshacer.",
    confirm: "Eliminar",
  },
  fiscalia: {
    title: "Fiscalía",
    description: "La tarjeta quedará marcada con el sello Fiscalía.",
    confirm: "Marcar Fiscalía",
  },
  transito: {
    title: "Tránsito",
    description: "La tarjeta quedará marcada con el sello Tránsito.",
    confirm: "Marcar Tránsito",
  },
};

function stampToneClass(tone: StampTone) {
  if (tone === "cancelado") return "border-red-600 text-red-600";
  if (tone === "recogida") return "border-amber-700 text-amber-800";
  if (tone === "fiscalia") return "border-purple-700 text-purple-700";
  return "border-[#6F4E37] text-[#6F4E37]";
}

function StatusStamp({
  label,
  tone,
}: {
  label: string;
  tone: StampTone;
}) {
  return (
    <div
      className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
      aria-hidden
    >
      <span
        className={cn(
          "absolute right-[-0.5rem] top-8 select-none border-[3px]",
          "rotate-[-28deg] px-3 py-1 text-2xl font-black uppercase tracking-[0.2em]",
          "opacity-90 shadow-sm sm:right-0 sm:top-10 sm:px-4 sm:text-3xl",
          stampToneClass(tone),
        )}
      >
        {label}
      </span>
    </div>
  );
}

export function ClientesSearchResults({
  results,
  query,
  listTitle,
  carteraEnMoraLabel,
  emptyHint,
}: {
  results: ClientSearchResult[];
  query: string;
  listTitle?: string;
  /** Ej. "Cartera en mora: $1.200.000" */
  carteraEnMoraLabel?: string;
  emptyHint?: string;
}) {
  const router = useRouter();
  const [list, setList] = useState(results);
  const [pending, startTransition] = useTransition();
  const [gate, setGate] = useState<{
    accion: AccionProtegida;
    client: ClientSearchResult;
  } | null>(null);
  const [clave, setClave] = useState("");
  const [claveError, setClaveError] = useState<string | null>(null);
  const [facturasUser, setFacturasUser] = useState<{
    userId: number;
    displayName: string;
  } | null>(null);

  useEffect(() => {
    setList(results);
  }, [results]);

  function pedirClave(accion: AccionProtegida, client: ClientSearchResult) {
    setClave("");
    setClaveError(null);
    setGate({ accion, client });
  }

  function cerrarClave() {
    if (pending) return;
    setGate(null);
    setClave("");
    setClaveError(null);
  }

  function confirmarConClave(event: React.FormEvent) {
    event.preventDefault();
    if (!gate) return;
    const { accion, client } = gate;
    const typed = clave;

    startTransition(async () => {
      const claveOk = await assertClaveAccionesCliente(typed);
      if (!claveOk.ok) {
        setClaveError(claveOk.error);
        return;
      }

      try {
        if (accion === "eliminar") {
          await deleteClienteSinVisita(client.userId);
          setList((prev) =>
            prev.filter((item) => item.userId !== client.userId),
          );
          toast.success(`${client.displayName} eliminado.`);
        } else if (accion === "cancelar") {
          if (!client.compraId) return;
          await cancelCompra(client.compraId, client.userId);
          setList((prev) =>
            prev
              .map((item) =>
                item.userId === client.userId
                  ? {
                      ...item,
                      compraEstado: "cancelada" as const,
                      puedeMarcarRecogida: false,
                    }
                  : item,
              )
              .sort(compareClientSearchResults),
          );
          toast.success(
            `Contrato de ${client.displayName} marcado como cancelado.`,
          );
        } else if (accion === "activar") {
          await activarCliente({ userId: client.userId });
          setList((prev) =>
            prev
              .map((item) => {
                if (item.userId !== client.userId) return item;
                const compraEstado =
                  item.compraEstado === "cancelada"
                    ? ("entregada" as const)
                    : item.compraEstado;
                return {
                  ...item,
                  compraEstado,
                  motoRecogida: false,
                  puedeMarcarRecogida: compraEstado === "entregada",
                  sello: null,
                };
              })
              .sort(compareClientSearchResults),
          );
          toast.success(`${client.displayName} activado.`);
        } else if (accion === "fiscalia" || accion === "transito") {
          await setClienteSello({ userId: client.userId, sello: accion });
          setList((prev) =>
            prev
              .map((item) =>
                item.userId === client.userId
                  ? { ...item, sello: accion }
                  : item,
              )
              .sort(compareClientSearchResults),
          );
          toast.success(
            accion === "fiscalia"
              ? `${client.displayName} marcado como Fiscalía.`
              : `${client.displayName} marcado como Tránsito.`,
          );
        } else {
          await markMotoRecogidaByUserId({ userId: client.userId });
          setList((prev) =>
            prev
              .map((item) =>
                item.userId === client.userId
                  ? { ...item, motoRecogida: true, puedeMarcarRecogida: false }
                  : item,
              )
              .sort(compareClientSearchResults),
          );
          toast.success(
            "Moto registrada en Patio. Completa la foto de placa y ubicación.",
            {
              action: {
                label: "Ir a Motos",
                onClick: () => {
                  window.location.href =
                    "/recogidas";
                },
              },
            },
          );
        }
        setGate(null);
        setClave("");
        setClaveError(null);
        router.refresh();
      } catch (e) {
        toast.error(
          e instanceof Error ? e.message : "No se pudo completar la acción.",
        );
      }
    });
  }

  if (results.length === 0) {
    return (
      <Empty className="border border-dashed border-border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <User />
          </EmptyMedia>
          <EmptyTitle>
            {emptyHint
              ? "Sin coincidencias"
              : query
                ? "Sin resultados"
                : "Sin clientes a crédito"}
          </EmptyTitle>
          <EmptyDescription>
            {emptyHint
              ? emptyHint
              : query
                ? `No se encontraron clientes para “${query}”. Prueba con placa, cédula o nombre completo.`
                : "Aún no hay clientes con moto a crédito."}
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
          <p className="text-sm text-muted-foreground">
            {listTitle ?? `${list.length} resultado${list.length === 1 ? "" : "s"}`}
          </p>
          {carteraEnMoraLabel ? (
            <p className="text-sm font-semibold tabular-nums text-foreground">
              {carteraEnMoraLabel}
            </p>
          ) : null}
        </div>
        <ul className="grid gap-4 lg:grid-cols-2">
          {list.map((client, index) => {
            const cancelado = client.compraEstado === "cancelada";
            const recogida = client.motoRecogida && !cancelado;
            const stamp =
              client.sello === "fiscalia"
                ? { label: "Fiscalía", tone: "fiscalia" as const }
                : client.sello === "transito"
                  ? { label: "Tránsito", tone: "transito" as const }
                  : cancelado
                    ? { label: "Cancelado", tone: "cancelado" as const }
                    : recogida
                      ? { label: "Recogida", tone: "recogida" as const }
                      : null;
            const puedeActivar = Boolean(stamp);
            return (
              <li
                key={client.userId}
                className={cn(
                  "relative overflow-hidden rounded-xl border border-border bg-background",
                  stamp?.tone === "cancelado" && "border-red-200 bg-red-50/30",
                  stamp?.tone === "recogida" && "border-amber-200 bg-amber-50/30",
                  stamp?.tone === "fiscalia" && "border-purple-200 bg-purple-50/30",
                  stamp?.tone === "transito" &&
                    "border-[#d4b896] bg-[#f7f0e6]/70",
                )}
              >
                {stamp ? (
                  <StatusStamp label={stamp.label} tone={stamp.tone} />
                ) : null}
                <div className="flex">
                  <div className="flex w-[6.5rem] shrink-0 flex-col border-r border-border sm:w-32">
                    <div className="relative aspect-square overflow-hidden bg-muted/50">
                      <ViewTransition name={`cliente-foto-${client.userId}`}>
                        <PhotoThumb
                          src={client.selfieUrl}
                          alt={`Foto de ${client.displayName}`}
                          fallback="user"
                          eager={index < 6}
                        />
                      </ViewTransition>
                      <span className="absolute bottom-1 left-1 rounded bg-foreground/70 px-1.5 py-0.5 text-[10px] font-medium text-background">
                        Cliente
                      </span>
                    </div>
                    <div className="relative aspect-square overflow-hidden border-t border-border bg-muted/50">
                      <PhotoThumb
                        src={client.motoImagenUrl}
                        alt={
                          client.motoLabel ? `Moto ${client.motoLabel}` : "Moto"
                        }
                        fallback="bike"
                        eager={index < 6}
                      />
                      <span className="absolute bottom-1 left-1 rounded bg-foreground/70 px-1.5 py-0.5 text-[10px] font-medium text-background">
                        {client.placa ?? "Moto"}
                      </span>
                    </div>
                  </div>

                  <div className="flex min-w-0 flex-1 flex-col">
                    <Link
                      href={`/clientes/${client.userId}`}
                      className="min-w-0 flex-1 p-4 hover:bg-muted/50"
                    >
                      <div className="flex flex-col gap-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="font-semibold">{client.displayName}</p>
                          {client.vigilado ? (
                            <span className="vigilado-pulse text-sm font-bold">
                              <span aria-hidden>!</span>
                              Cliente vigilado
                            </span>
                          ) : null}
                          {client.matchLabel ? (
                            <Badge variant="secondary" className="text-xs">
                              {client.matchLabel}
                            </Badge>
                          ) : null}
                          {client.compraEstado && (
                            <Badge variant="outline" className="text-xs">
                              {COMPRA_ESTADO_LABELS[client.compraEstado]}
                            </Badge>
                          )}
                          {client.compraEstado &&
                            !recogida &&
                            !cancelado &&
                            (client.diasAtraso > 0 ? (
                              <Badge
                                variant="outline"
                                className="border-red-200 bg-red-50 text-xs text-red-800"
                              >
                                {client.diasAtraso} día
                                {client.diasAtraso === 1 ? "" : "s"} atraso
                              </Badge>
                            ) : client.multasPendientes.length > 0 ? (
                              <Badge
                                variant="outline"
                                className="border-orange-200 bg-orange-50 text-xs text-orange-900"
                              >
                                Multa
                              </Badge>
                            ) : (
                              <Badge
                                variant="outline"
                                className="border-emerald-200 bg-emerald-50 text-xs text-emerald-800"
                              >
                                Al día
                              </Badge>
                            ))}
                          {client.multasPendientes.length > 0 &&
                          client.diasAtraso > 0 ? (
                            <Badge
                              variant="outline"
                              className="border-orange-200 bg-orange-50 text-xs text-orange-900"
                            >
                              Multa
                            </Badge>
                          ) : null}
                        </div>
                        {client.vigilado && client.notaVigilancia ? (
                          <p className="text-sm font-medium text-foreground">
                            {client.notaVigilancia}
                          </p>
                        ) : null}
                        {client.multasPendientes.length > 0 ? (
                          <MultaPendienteBanner
                            compact
                            multas={client.multasPendientes}
                          />
                        ) : null}
                        {client.montoAdeudado > 0 &&
                        !recogida &&
                        !cancelado ? (
                          <p className="text-sm text-muted-foreground">
                            Adeudado{" "}
                            <span className="font-semibold text-red-700">
                              {formatCop(client.montoAdeudado)}
                            </span>
                          </p>
                        ) : null}
                        <p className="text-sm text-muted-foreground">
                          @{client.username}
                          {client.cedula ? ` · C.C. ${client.cedula}` : ""}
                        </p>
                        <p className="text-sm text-muted-foreground">
                          Referido por {client.referralLabel}
                        </p>
                        {(client.placa || client.motoLabel) && (
                          <p className="text-sm text-muted-foreground">
                            {client.placa ? `Placa ${client.placa}` : null}
                            {client.placa && client.motoLabel ? " · " : null}
                            {client.motoLabel}
                          </p>
                        )}
                        {client.fechaVenta && (
                          <p className="text-base text-muted-foreground">
                            Fecha de venta{" "}
                            <span className="font-bold text-foreground">
                              {formatDateOnly(client.fechaVenta)}
                            </span>
                          </p>
                        )}
                        {client.cuotasPagadas > 0 && (
                          <p className="text-sm text-muted-foreground">
                            {client.cuotasPagadas} cuota
                            {client.cuotasPagadas === 1 ? "" : "s"} pagada
                            {client.cuotasPagadas === 1 ? "" : "s"}
                          </p>
                        )}
                      </div>
                    </Link>

                    <div className="flex flex-wrap items-center gap-2 border-t border-border px-4 py-3">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            disabled={pending}
                            aria-label={`Acciones de ${client.displayName}`}
                          >
                            <MoreHorizontal className="size-4" />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="min-w-48">
                          {puedeActivar ? (
                            <>
                              <DropdownMenuItem
                                className="text-emerald-800 focus:text-emerald-900"
                                disabled={pending}
                                onSelect={() => pedirClave("activar", client)}
                              >
                                Activar
                              </DropdownMenuItem>
                              <DropdownMenuSeparator />
                            </>
                          ) : null}
                          {client.puedeMarcarRecogida && !cancelado ? (
                            <DropdownMenuItem
                              variant="destructive"
                              disabled={pending}
                              onSelect={() => pedirClave("recoger", client)}
                            >
                              Recoger moto
                            </DropdownMenuItem>
                          ) : null}
                          {client.compraId && !cancelado ? (
                            <DropdownMenuItem
                              className="text-red-700 focus:text-red-800"
                              disabled={pending}
                              onSelect={() => pedirClave("cancelar", client)}
                            >
                              Cancelar contrato
                            </DropdownMenuItem>
                          ) : null}
                          {(client.puedeMarcarRecogida && !cancelado) ||
                          (client.compraId && !cancelado) ? (
                            <DropdownMenuSeparator />
                          ) : null}
                          <DropdownMenuItem
                            disabled={pending}
                            onSelect={() =>
                              setFacturasUser({
                                userId: client.userId,
                                displayName: client.displayName,
                              })
                            }
                          >
                            <FileText className="mr-2 size-4" />
                            Generar facturas
                          </DropdownMenuItem>
                          {client.sello !== "fiscalia" ? (
                            <DropdownMenuItem
                              className="text-purple-800 focus:text-purple-900"
                              disabled={pending}
                              onSelect={() => pedirClave("fiscalia", client)}
                            >
                              Fiscalía
                            </DropdownMenuItem>
                          ) : null}
                          {client.sello !== "transito" ? (
                            <DropdownMenuItem
                              className="text-[#6F4E37] focus:text-[#5a3d28]"
                              disabled={pending}
                              onSelect={() => pedirClave("transito", client)}
                            >
                              Tránsito
                            </DropdownMenuItem>
                          ) : null}
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            variant="destructive"
                            disabled={pending}
                            onSelect={() => pedirClave("eliminar", client)}
                          >
                            Eliminar
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                      <Link
                        href={`/clientes/${client.userId}`}
                        className="inline-flex items-center gap-1 text-sm font-medium text-foreground hover:text-foreground"
                      >
                        Ver ficha
                        <ArrowRight className="h-4 w-4" />
                      </Link>
                    </div>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      </div>

      {facturasUser && (
        <GenerarFacturasDialog
          userId={facturasUser.userId}
          displayName={facturasUser.displayName}
          open={!!facturasUser}
          onOpenChange={(open) => {
            if (!open) setFacturasUser(null);
          }}
        />
      )}

      <Dialog
        open={gate !== null}
        onOpenChange={(open) => {
          if (!open) cerrarClave();
        }}
      >
        <DialogContent className="bg-background">
          <form onSubmit={confirmarConClave}>
            <DialogHeader>
              <DialogTitle>
                {gate ? ACCION_COPY[gate.accion].title : ""}
              </DialogTitle>
              <DialogDescription>
                {gate?.client.displayName}
                {gate?.client.cedula
                  ? ` (C.C. ${gate.client.cedula})`
                  : gate
                    ? ` (@${gate.client.username})`
                    : ""}
                . {gate ? ACCION_COPY[gate.accion].description : ""}
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 flex flex-col gap-2">
              <Label htmlFor="clave-accion-cliente">Clave</Label>
              <Input
                id="clave-accion-cliente"
                type="password"
                inputMode="numeric"
                autoComplete="off"
                autoFocus
                value={clave}
                disabled={pending}
                aria-invalid={claveError ? true : undefined}
                onChange={(event) => {
                  setClave(event.target.value);
                  if (claveError) setClaveError(null);
                }}
              />
              {claveError ? (
                <p className="text-sm text-destructive">{claveError}</p>
              ) : null}
            </div>
            <DialogFooter className="mt-4">
              <Button
                type="button"
                variant="outline"
                disabled={pending}
                onClick={cerrarClave}
              >
                Volver
              </Button>
              <Button
                type="submit"
                variant={gate?.accion === "eliminar" ? "destructive" : "default"}
                disabled={pending || clave.trim().length === 0}
              >
                {gate ? ACCION_COPY[gate.accion].confirm : "Confirmar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
