"use client";

import { useEffect, useId, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeftIcon, PrinterIcon, TriangleAlertIcon } from "lucide-react";
import {
  addRecogidaNovedad,
  devolverRecogidaAlCliente,
  liberarRecogidaParaVenta,
  setGarajeMotoEstado,
  updateRecogidaActualidad,
  updateRecogidaFichaDocs,
  updateRecogidaUbicacion,
  uploadRecogidaDocumento,
  type RecogidaDocumentoTipo,
} from "@/lib/actions/recogida-actions";
import {
  loadRecogidaFicha,
  loadRecogidaMoto,
} from "@/lib/actions/recogida-ficha-actions";
import { getPlazoRecuperacion } from "@/lib/pipeline/mora-utils";
import { etiquetaEstadoInventario } from "@/lib/recogidas/estado-etiqueta";
import {
  GARAJE_ESTADO_LABELS,
  RECOGIDA_ACTUALIDAD_LABELS,
  RECOGIDA_FUENTE_LABELS,
  type GarajeMotoEstado,
  type GarajeMotoRow,
  type GarajeParqueaderoRow,
  type RecogidaActualidad,
  type RecogidaFuente,
} from "@/lib/pipeline/types";

function estadoInventarioResumen(moto: GarajeMotoRow) {
  return etiquetaEstadoInventario(moto);
}
import { AlistamientoDialog } from "@/components/recogidas/alistamiento-dialog";
import { imprimirAlistamiento } from "@/lib/printing/alistamiento-print";
import { formatCop } from "@/lib/utils/format";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  Field,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { TouchSelect } from "@/components/ui/touch-select";

type FichaData = Awaited<ReturnType<typeof loadRecogidaFicha>>;

function DocStatusDot({ ok }: { ok: boolean }) {
  return (
    <span
      className={cn(
        "size-2 shrink-0 rounded-full",
        ok ? "bg-emerald-500" : "bg-muted-foreground/35",
      )}
      aria-hidden
    />
  );
}

/** Ficha de recogida embebida en la página (no sheet). */
export function RecogidaFichaPanel({
  motoId,
  motoInicial,
  parqueaderos,
  onClose,
}: {
  motoId: string;
  motoInicial: GarajeMotoRow | null;
  parqueaderos: GarajeParqueaderoRow[];
  onClose: () => void;
}) {
  const router = useRouter();
  const formId = useId();
  const [pending, startTransition] = useTransition();
  const semilla = motoInicial?.id === motoId ? motoInicial : null;
  const [data, setData] = useState<FichaData | null>(null);
  const [estadoInventario, setEstadoInventario] = useState<GarajeMotoEstado>(
    semilla?.estado ?? "en_garaje",
  );
  const [actualidad, setActualidad] = useState<string>(
    semilla?.actualidad ?? "recogida",
  );
  const [traspaso, setTraspaso] = useState<"si" | "no">(
    semilla?.traspaso_hecho ? "si" : "no",
  );
  const [comprador, setComprador] = useState(semilla?.comprador_nombre ?? "");
  const [parqueaderoId, setParqueaderoId] = useState(
    semilla?.parqueadero_id != null ? String(semilla.parqueadero_id) : "",
  );
  const [direccion, setDireccion] = useState(
    semilla?.parqueadero_direccion ?? "",
  );
  const [aliado, setAliado] = useState(semilla?.aliado ?? "");
  const [appleId, setAppleId] = useState(semilla?.apple_id ?? "");
  const [gpsImei, setGpsImei] = useState(semilla?.gps_imei ?? "");
  const [novedad, setNovedad] = useState("");
  const [motoCargada, setMotoCargada] = useState(motoId);
  if (motoId !== motoCargada) {
    const siguiente = motoInicial?.id === motoId ? motoInicial : null;
    setMotoCargada(motoId);
    setData(null);
    setEstadoInventario(siguiente?.estado ?? "en_garaje");
    setActualidad(siguiente?.actualidad ?? "recogida");
    setTraspaso(siguiente?.traspaso_hecho ? "si" : "no");
    setComprador(siguiente?.comprador_nombre ?? "");
    setParqueaderoId(
      siguiente?.parqueadero_id != null ? String(siguiente.parqueadero_id) : "",
    );
    setDireccion(siguiente?.parqueadero_direccion ?? "");
    setAliado(siguiente?.aliado ?? "");
    setAppleId(siguiente?.apple_id ?? "");
    setGpsImei(siguiente?.gps_imei ?? "");
  }

  function aplicarMoto(moto: GarajeMotoRow, aliadoDocs?: string | null) {
    setEstadoInventario(moto.estado);
    setActualidad(moto.actualidad ?? "recogida");
    setTraspaso(moto.traspaso_hecho ? "si" : "no");
    setComprador(moto.comprador_nombre ?? "");
    setParqueaderoId(
      moto.parqueadero_id != null ? String(moto.parqueadero_id) : "",
    );
    setDireccion(moto.parqueadero_direccion ?? "");
    setAliado(aliadoDocs ?? moto.aliado ?? "");
    setAppleId(moto.apple_id ?? "");
    setGpsImei(moto.gps_imei ?? "");
  }

  useEffect(() => {
    let cancelled = false;
    let completa = false;
    if (!semilla) {
      void loadRecogidaMoto(motoId)
        .then((moto) => {
          if (cancelled || completa) return;
          aplicarMoto(moto);
        })
        .catch((e) => {
          if (!cancelled && !completa) {
            toast.error(e instanceof Error ? e.message : "No se pudo cargar.");
            onClose();
          }
        });
    }
    void loadRecogidaFicha(motoId)
      .then((ficha) => {
        if (cancelled) return;
        completa = true;
        setData(ficha);
        aplicarMoto(ficha.moto, ficha.docs.aliado);
      })
      .catch((e) => {
        if (!cancelled) {
          toast.error(e instanceof Error ? e.message : "No se pudo cargar.");
          onClose();
        }
      });
    return () => {
      cancelled = true;
    };
  }, [motoId, onClose, semilla?.id]);

  const moto = data?.moto ?? semilla;
  const plazo = getPlazoRecuperacion(moto?.fecha_recogida);
  const activos = parqueaderos.filter((p) => p.activo);
  const selectedParq = activos.find((p) => String(p.id) === parqueaderoId);
  const esParticular = selectedParq?.slug === "parqueadero-particular";

  const docsListos = data
    ? [
        data.docs.estado.aliado,
        data.docs.estado.tarjeta,
        data.docs.estado.soat,
        data.docs.estado.tecno,
        data.docs.estado.manifiesto,
        data.docs.estado.contratos > 0,
        data.docs.estado.imei,
        data.docs.estado.appleId,
      ].filter(Boolean).length
    : 0;

  function refreshFicha() {
    if (!motoId) return;
    loadRecogidaFicha(motoId)
      .then((ficha) => {
        setData(ficha);
        setAliado(ficha.docs.aliado ?? ficha.moto.aliado ?? "");
        setAppleId(ficha.moto.apple_id ?? "");
        setGpsImei(ficha.moto.gps_imei ?? "");
      })
      .catch(() => undefined);
    router.refresh();
  }

  return (
    <div className="flex w-full flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <Button
            type="button"
            variant="ghost"
            className="h-9 w-fit px-2"
            onClick={onClose}
          >
            <ArrowLeftIcon data-icon="inline-start" />
            Volver al listado
          </Button>
          <div>
            <h2 className="font-heading text-lg font-medium">
              {moto
                ? `${moto.placa ?? "Sin placa"} · ${moto.modelo}`
                : "Ficha"}
            </h2>
            <p className="text-sm text-muted-foreground">
              {moto
                ? estadoInventarioResumen(moto)
                : "Información de la moto, documentos, taller e historial."}
            </p>
            {moto?.notas ? (
              <p className="text-sm text-muted-foreground">{moto.notas}</p>
            ) : null}
          </div>
        </div>
      </div>

      {!moto ? (
        <div className="flex flex-col gap-4">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : (
        <Tabs defaultValue="info" className="flex flex-col gap-4">
          <TabsList className="grid h-auto w-full grid-cols-2 gap-1 p-1 sm:grid-cols-4">
            <TabsTrigger
              value="info"
              className="min-h-10 whitespace-normal px-2 text-center text-xs sm:text-sm"
            >
              Información
            </TabsTrigger>
            <TabsTrigger
              value="docs"
              className="min-h-10 whitespace-normal px-2 text-center text-xs sm:text-sm"
            >
              Documentos
              {data ? (
                <Badge variant="secondary" className="ml-1.5 font-normal">
                  {docsListos}/8
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger
              value="taller"
              className="min-h-10 whitespace-normal px-2 text-center text-xs sm:text-sm"
            >
              Taller
            </TabsTrigger>
            <TabsTrigger
              value="anotaciones"
              className="min-h-10 whitespace-normal px-2 text-center text-xs sm:text-sm"
            >
              Anotaciones
              {data && data.novedades.length > 0 ? (
                <Badge variant="secondary" className="ml-1.5 font-normal">
                  {data.novedades.length}
                </Badge>
              ) : null}
            </TabsTrigger>
          </TabsList>

          <div className="flex flex-col gap-4 pb-2">
              <TabsContent value="info" className="mt-0 flex flex-col gap-4">
                <Card size="sm">
                  <CardHeader className="border-b">
                    <CardTitle>Información de la moto</CardTitle>
                    <CardDescription>
                      Cliente, fuente, plazo y estado operativo.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <dl className="grid gap-3 text-sm sm:grid-cols-2">
                      <div className="flex flex-col gap-0.5">
                        <dt className="text-xs text-muted-foreground">Cliente</dt>
                        <dd>
                          {moto.origen_user_id &&
                          (moto.fuente ?? "bga") === "bga" ? (
                            <Link
                              href={`/clientes/${moto.origen_user_id}`}
                              className="font-medium underline underline-offset-2"
                            >
                              {moto.origen_user_name ?? `#${moto.origen_user_id}`}
                            </Link>
                          ) : (
                            <span className="font-medium">
                              {moto.origen_user_name ??
                                moto.cliente_nombre ??
                                "—"}
                            </span>
                          )}
                          {moto.cliente_cedula ? (
                            <p className="text-xs text-muted-foreground">
                              {moto.cliente_cedula}
                            </p>
                          ) : null}
                        </dd>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <dt className="text-xs text-muted-foreground">Fuente</dt>
                        <dd>
                          <Badge variant="outline">
                            {
                              RECOGIDA_FUENTE_LABELS[
                                (moto.fuente ?? "bga") as RecogidaFuente
                              ]
                            }
                          </Badge>
                        </dd>
                      </div>
                      {moto.origen_user_sello ? (
                        <div className="flex flex-col gap-0.5">
                          <dt className="text-xs text-muted-foreground">
                            Sello cliente
                          </dt>
                          <dd>
                            <Badge variant="outline">
                              {moto.origen_user_sello === "fiscalia"
                                ? "Fiscalía"
                                : "Tránsito"}
                            </Badge>
                          </dd>
                        </div>
                      ) : null}
                      <div className="flex flex-col gap-0.5">
                        <dt className="text-xs text-muted-foreground">Plazo</dt>
                        <dd>
                          {plazo.plazoVencido ? (
                            <Badge variant="destructive">Vencido</Badge>
                          ) : (
                            <span className="font-medium">
                              {plazo.diasRestantes} día(s)
                            </span>
                          )}
                        </dd>
                      </div>
                    </dl>
                  </CardContent>
                </Card>

                <Card size="sm">
                  <CardHeader className="border-b">
                    <CardTitle>Ubicación</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <FieldGroup>
                      <Field>
                        <FieldLabel htmlFor={`${formId}-ubicacion`}>
                          Parqueadero
                        </FieldLabel>
                        <TouchSelect
                          id={`${formId}-ubicacion`}
                          value={parqueaderoId}
                          onChange={setParqueaderoId}
                          placeholder="Elige ubicación"
                          options={activos.map((p) => ({
                            value: String(p.id),
                            label: p.nombre,
                          }))}
                        />
                      </Field>
                      {esParticular ? (
                        <Field>
                          <FieldLabel htmlFor={`${formId}-dir`}>
                            Dirección
                          </FieldLabel>
                          <Input
                            id={`${formId}-dir`}
                            value={direccion}
                            onChange={(e) => setDireccion(e.target.value)}
                            className="min-h-11"
                          />
                        </Field>
                      ) : null}
                    </FieldGroup>
                  </CardContent>
                  <CardFooter>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 w-full"
                      disabled={pending || !parqueaderoId}
                      onClick={() =>
                        startTransition(async () => {
                          try {
                            await updateRecogidaUbicacion({
                              garajeMotoId: moto.id,
                              parqueaderoId: Number(parqueaderoId),
                              direccionParticular: esParticular
                                ? direccion
                                : undefined,
                            });
                            toast.success("Ubicación actualizada.");
                            refreshFicha();
                          } catch (e) {
                            toast.error(
                              e instanceof Error
                                ? e.message
                                : "No se pudo guardar.",
                            );
                          }
                        })
                      }
                    >
                      Guardar ubicación
                    </Button>
                  </CardFooter>
                </Card>

                <Card size="sm">
                  <CardHeader className="border-b">
                    <CardTitle>Estado</CardTitle>
                    <CardDescription>
                      En patio, en calle, retenida, vendida, devuelta o baja. Bodega,
                      patio y parqueadero son la ubicación.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <Field>
                      <FieldLabel htmlFor={`${formId}-estado`}>
                        Estado
                      </FieldLabel>
                      <TouchSelect
                        id={`${formId}-estado`}
                        aria-label="Estado de inventario"
                        value={estadoInventario}
                        onChange={(v) =>
                          setEstadoInventario(v as GarajeMotoEstado)
                        }
                        options={(
                          Object.keys(GARAJE_ESTADO_LABELS) as GarajeMotoEstado[]
                        ).map((estado) => ({
                          value: estado,
                          label: GARAJE_ESTADO_LABELS[estado],
                        }))}
                      />
                    </Field>
                  </CardContent>
                  <CardFooter>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 w-full"
                      disabled={pending}
                      onClick={() => {
                        startTransition(async () => {
                          try {
                            await setGarajeMotoEstado({
                              garajeMotoId: moto.id,
                              estado: estadoInventario,
                            });
                            toast.success("Estado actualizado.");
                            refreshFicha();
                          } catch (e) {
                            toast.error(
                              e instanceof Error
                                ? e.message
                                : "No se pudo guardar.",
                            );
                          }
                        });
                      }}
                    >
                      Guardar estado
                    </Button>
                  </CardFooter>
                </Card>

                <Card size="sm">
                  <CardHeader className="border-b">
                    <CardTitle>Detalle de retenida</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <FieldGroup>
                      <Field>
                        <FieldLabel htmlFor={`${formId}-act`}>
                          Detalle
                        </FieldLabel>
                        <TouchSelect
                          id={`${formId}-act`}
                          value={actualidad}
                          onChange={setActualidad}
                          options={(
                            Object.keys(
                              RECOGIDA_ACTUALIDAD_LABELS,
                            ) as RecogidaActualidad[]
                          ).map((k) => ({
                            value: k,
                            label: RECOGIDA_ACTUALIDAD_LABELS[k],
                          }))}
                        />
                      </Field>
                      {actualidad === "venta_contado" ? (
                        <Field>
                          <FieldLabel>¿Ya se hizo traspaso?</FieldLabel>
                          <div className="flex gap-2">
                            <Button
                              type="button"
                              variant={traspaso === "si" ? "default" : "outline"}
                              className="min-h-11 flex-1"
                              onClick={() => setTraspaso("si")}
                            >
                              Sí
                            </Button>
                            <Button
                              type="button"
                              variant={traspaso === "no" ? "default" : "outline"}
                              className="min-h-11 flex-1"
                              onClick={() => setTraspaso("no")}
                            >
                              No
                            </Button>
                          </div>
                          <Button variant="outline" className="min-h-11" asChild>
                            <Link href={`/venta-contado?garajeMotoId=${moto.id}`}>
                              Abrir venta de contado
                            </Link>
                          </Button>
                        </Field>
                      ) : null}
                      {actualidad === "compraventa" ? (
                        <Field>
                          <FieldLabel htmlFor={`${formId}-comprador`}>
                            Comprador
                          </FieldLabel>
                          <Input
                            id={`${formId}-comprador`}
                            value={comprador}
                            onChange={(e) => setComprador(e.target.value)}
                            className="min-h-11"
                          />
                          <Button variant="outline" className="min-h-11" asChild>
                            <Link href={`/venta-contado?garajeMotoId=${moto.id}`}>
                              Abrir compraventa / contado
                            </Link>
                          </Button>
                        </Field>
                      ) : null}
                    </FieldGroup>
                  </CardContent>
                  <CardFooter>
                    <Button
                      type="button"
                      className="min-h-11 w-full"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          try {
                            await updateRecogidaActualidad({
                              garajeMotoId: moto.id,
                              actualidad: actualidad as RecogidaActualidad,
                              traspasoHecho:
                                actualidad === "venta_contado"
                                  ? traspaso === "si"
                                  : undefined,
                              compradorNombre:
                                actualidad === "compraventa"
                                  ? comprador
                                  : undefined,
                            });
                            toast.success("Actualidad guardada.");
                            refreshFicha();
                          } catch (e) {
                            toast.error(
                              e instanceof Error
                                ? e.message
                                : "No se pudo guardar.",
                            );
                          }
                        })
                      }
                    >
                      Guardar actualidad
                    </Button>
                  </CardFooter>
                </Card>

                <Card size="sm">
                  <CardHeader className="border-b">
                    <CardTitle>Cierre</CardTitle>
                    <CardDescription>
                      Devolver al cliente o liberar a garaje.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    {data && data.novedades.length > 0 ? (
                      <Alert>
                        <TriangleAlertIcon />
                        <AlertTitle>Hay anotaciones</AlertTitle>
                        <AlertDescription>
                          Revísalas antes de devolver o liberar.
                        </AlertDescription>
                      </Alert>
                    ) : null}
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <Button
                        type="button"
                        variant="outline"
                        className="min-h-11 flex-1"
                        disabled={pending || moto.estado !== "retenida"}
                        onClick={() =>
                          startTransition(async () => {
                            try {
                              await devolverRecogidaAlCliente(moto.id);
                              toast.success("Moto devuelta al cliente.");
                              onClose();
                              router.refresh();
                            } catch (e) {
                              toast.error(
                                e instanceof Error
                                  ? e.message
                                  : "No se pudo devolver.",
                              );
                            }
                          })
                        }
                      >
                        Devolver al cliente
                      </Button>
                      <Button
                        type="button"
                        className="min-h-11 flex-1"
                        disabled={
                          pending ||
                          moto.estado !== "retenida" ||
                          !plazo.plazoVencido
                        }
                        onClick={() =>
                          startTransition(async () => {
                            try {
                              await liberarRecogidaParaVenta(moto.id);
                              toast.success("Moto liberada a Patio.");
                              onClose();
                              router.refresh();
                            } catch (e) {
                              toast.error(
                                e instanceof Error
                                  ? e.message
                                  : "No se pudo liberar.",
                              );
                            }
                          })
                        }
                      >
                        Liberar para venta
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="docs" className="mt-0 flex flex-col gap-4">
                {!data ? <Skeleton className="h-40 w-full" /> : <>
                <Card size="sm">
                  <CardHeader className="border-b">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <CardTitle>Checklist</CardTitle>
                        <CardDescription>
                          Estado de documentos y datos clave.
                        </CardDescription>
                      </div>
                      <Badge variant="secondary">{docsListos}/8 listos</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="px-0">
                    <ul className="divide-y divide-border">
                      {(
                        [
                          {
                            label: "Aliado",
                            ok: data.docs.estado.aliado,
                            detail: data.docs.aliado,
                            url: null as string | null,
                          },
                          {
                            label: "Tarjeta de propiedad",
                            ok: data.docs.estado.tarjeta,
                            detail: null,
                            url: data.docs.urls.tarjeta,
                          },
                          {
                            label: "SOAT",
                            ok: data.docs.estado.soat,
                            detail: null,
                            url: data.docs.urls.soat,
                          },
                          {
                            label: "Tecnomecánica",
                            ok: data.docs.estado.tecno,
                            detail: null,
                            url: data.docs.urls.tecno,
                          },
                          {
                            label: "Manifiesto",
                            ok: data.docs.estado.manifiesto,
                            detail: null,
                            url: data.docs.urls.manifiesto,
                          },
                          {
                            label: "Contratos / conductores",
                            ok: data.docs.estado.contratos > 0,
                            detail: `${data.contratos.length} registro(s)`,
                            url: null,
                          },
                          {
                            label: "IMEI GPS",
                            ok: data.docs.estado.imei,
                            detail: moto.gps_imei,
                            url: null,
                          },
                          {
                            label: "Apple ID",
                            ok: data.docs.estado.appleId,
                            detail: moto.apple_id,
                            url: null,
                          },
                        ] as const
                      ).map((item) => (
                        <li
                          key={item.label}
                          className="flex items-center gap-3 px-(--card-spacing) py-2.5 text-sm"
                        >
                          <DocStatusDot ok={item.ok} />
                          <div className="min-w-0 flex-1">
                            <p className="font-medium leading-tight">
                              {item.label}
                            </p>
                            {item.detail ? (
                              <p className="truncate text-xs text-muted-foreground">
                                {item.detail}
                              </p>
                            ) : null}
                          </div>
                          {item.url ? (
                            <a
                              href={item.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="shrink-0 text-xs underline underline-offset-2"
                            >
                              Ver
                            </a>
                          ) : null}
                          <span
                            className={cn(
                              "shrink-0 text-xs",
                              item.ok
                                ? "text-emerald-700 dark:text-emerald-400"
                                : "text-muted-foreground",
                            )}
                          >
                            {item.ok ? "Listo" : "Falta"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </CardContent>
                </Card>

                <Card size="sm">
                  <CardHeader className="border-b">
                    <CardTitle>Contratos / conductores</CardTitle>
                    <CardDescription>
                      Historial por placa (actual → anteriores).
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    {data.contratos.length === 0 ? (
                      <Empty className="border border-dashed border-border py-6">
                        <EmptyHeader>
                          <EmptyTitle>Sin historial</EmptyTitle>
                          <EmptyDescription>
                            No hay contratos o conductores para esta placa.
                          </EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    ) : (
                      <ul className="flex flex-col gap-3 text-sm">
                        {data.contratos.map((c) => (
                          <li
                            key={c.compraId}
                            className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"
                          >
                            {c.userId != null ? (
                              <Link
                                href={`/clientes/${c.userId}`}
                                className="font-medium underline underline-offset-2"
                              >
                                {c.userName}
                              </Link>
                            ) : (
                              <span className="font-medium">{c.userName}</span>
                            )}
                            <span className="text-xs text-muted-foreground">
                              {c.estado}
                              {c.fuente ? ` · ${c.fuente}` : ""}
                              {c.detalle ? ` · ${c.detalle}` : ""}
                              {c.fecha
                                ? ` · ${new Date(c.fecha).toLocaleDateString("es-CO")}`
                                : ""}
                            </span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>

                <Card size="sm">
                  <CardHeader className="border-b">
                    <CardTitle>Datos</CardTitle>
                    <CardDescription>
                      Aliado, IMEI GPS y Apple ID.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <FieldGroup>
                      <Field>
                        <FieldLabel htmlFor={`${formId}-aliado`}>
                          Aliado
                        </FieldLabel>
                        <Input
                          id={`${formId}-aliado`}
                          value={aliado}
                          onChange={(e) => setAliado(e.target.value)}
                          placeholder="Nombre del aliado"
                          className="min-h-11"
                        />
                      </Field>
                      <div className="grid gap-4 sm:grid-cols-2">
                        <Field>
                          <FieldLabel htmlFor={`${formId}-imei`}>
                            IMEI GPS
                          </FieldLabel>
                          <Input
                            id={`${formId}-imei`}
                            value={gpsImei}
                            onChange={(e) => setGpsImei(e.target.value)}
                            className="min-h-11"
                          />
                        </Field>
                        <Field>
                          <FieldLabel htmlFor={`${formId}-apple`}>
                            Apple ID
                          </FieldLabel>
                          <Input
                            id={`${formId}-apple`}
                            value={appleId}
                            onChange={(e) => setAppleId(e.target.value)}
                            className="min-h-11"
                          />
                        </Field>
                      </div>
                    </FieldGroup>
                  </CardContent>
                  <CardFooter>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 w-full"
                      disabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          try {
                            await updateRecogidaFichaDocs({
                              garajeMotoId: moto.id,
                              aliado,
                              appleId,
                              gpsImei,
                            });
                            toast.success("Aliado, IMEI y Apple ID guardados.");
                            refreshFicha();
                          } catch (e) {
                            toast.error(
                              e instanceof Error
                                ? e.message
                                : "No se pudo guardar.",
                            );
                          }
                        })
                      }
                    >
                      Guardar datos
                    </Button>
                  </CardFooter>
                </Card>

                <Card size="sm">
                  <CardHeader className="border-b">
                    <CardTitle>Subir PDF</CardTitle>
                    <CardDescription>
                      Tarjeta, SOAT, tecnomecánica y manifiesto.
                    </CardDescription>
                  </CardHeader>
                  <CardContent>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {(
                        [
                          {
                            tipo: "tarjeta" as RecogidaDocumentoTipo,
                            label: "Tarjeta",
                            ok: data.docs.estado.tarjeta,
                            url: data.docs.urls.tarjeta,
                          },
                          {
                            tipo: "soat" as RecogidaDocumentoTipo,
                            label: "SOAT",
                            ok: data.docs.estado.soat,
                            url: data.docs.urls.soat,
                          },
                          {
                            tipo: "tecno" as RecogidaDocumentoTipo,
                            label: "Tecnomecánica",
                            ok: data.docs.estado.tecno,
                            url: data.docs.urls.tecno,
                          },
                          {
                            tipo: "manifiesto" as RecogidaDocumentoTipo,
                            label: "Manifiesto",
                            ok: data.docs.estado.manifiesto,
                            url: data.docs.urls.manifiesto,
                          },
                        ] as const
                      ).map((field) => (
                        <Field key={field.tipo}>
                          <div className="flex items-center justify-between gap-2">
                            <FieldLabel htmlFor={`${formId}-${field.tipo}`}>
                              {field.label}
                            </FieldLabel>
                            {field.url ? (
                              <a
                                href={field.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-xs underline underline-offset-2"
                              >
                                Ver
                              </a>
                            ) : (
                              <span className="text-xs text-muted-foreground">
                                PDF
                              </span>
                            )}
                          </div>
                          <Input
                            id={`${formId}-${field.tipo}`}
                            type="file"
                            accept="application/pdf"
                            className="min-h-11"
                            disabled={pending}
                            onChange={(e) => {
                              const input = e.currentTarget;
                              const file = input.files?.[0];
                              if (!file) return;
                              startTransition(async () => {
                                try {
                                  const fd = new FormData();
                                  fd.set("garajeMotoId", moto.id);
                                  fd.set("tipo", field.tipo);
                                  fd.set("file", file);
                                  await uploadRecogidaDocumento(fd);
                                  toast.success(`${field.label} subido.`);
                                  refreshFicha();
                                } catch (err) {
                                  toast.error(
                                    err instanceof Error
                                      ? err.message
                                      : "No se pudo subir.",
                                  );
                                } finally {
                                  input.value = "";
                                }
                              });
                            }}
                          />
                        </Field>
                      ))}
                    </div>
                  </CardContent>
                </Card>
                </>}
              </TabsContent>

              <TabsContent value="taller" className="mt-0 flex flex-col gap-4">
                {!data ? <Skeleton className="h-40 w-full" /> : <>
                <Card size="sm">
                  <CardHeader className="border-b">
                    <CardTitle>Taller</CardTitle>
                    <CardDescription>
                      Alistamientos y reparaciones de esta moto.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-3">
                    {data.taller.length === 0 &&
                    data.mantenimiento.length === 0 &&
                    data.alistamientos.length === 0 ? (
                      <Empty className="border border-dashed border-border py-8">
                        <EmptyHeader>
                          <EmptyTitle>Sin registros</EmptyTitle>
                          <EmptyDescription>
                            No hay alistamientos ni órdenes de taller para esta
                            placa.
                          </EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    ) : (
                      [
                        ...data.alistamientos.map((a) => {
                          const venta = a.items.reduce(
                            (sum, item) =>
                              item.tipo === "producto"
                                ? sum + item.cantidad * item.precio_unitario
                                : sum,
                            0,
                          );
                          const mano = a.items.reduce(
                            (sum, item) =>
                              item.tipo === "mano_obra"
                                ? sum + item.precio_unitario
                                : sum,
                            0,
                          );
                          return {
                          key: `a-${a.id}`,
                          at: a.created_at,
                          node: (
                            <div className="rounded-lg border border-border px-3 py-2.5 text-sm">
                              <p className="font-medium">
                                Alistamiento · Costo {formatCop(a.totalCosto)} ·
                                Venta {formatCop(venta)} · Mano de obra{" "}
                                {formatCop(mano)}
                              </p>
                              {a.mecanicoNombre ? (
                                <p className="mt-1">
                                  Mecánico {a.mecanicoNombre}
                                </p>
                              ) : null}
                              <p className="mt-1 text-muted-foreground">
                                {a.items
                                  .map((item) =>
                                    item.cantidad > 1
                                      ? `${item.nombre} ×${item.cantidad}`
                                      : item.nombre,
                                  )
                                  .join(", ")}
                              </p>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {a.created_by ?? "—"} ·{" "}
                                {new Date(a.created_at).toLocaleString("es-CO")}
                              </p>
                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                className="mt-2 min-h-11"
                                onClick={() => {
                                  void imprimirAlistamiento({
                                    placa: moto.placa,
                                    modelo: moto.modelo,
                                    color: moto.color,
                                    mecanico: a.mecanicoNombre,
                                    creadoPor: a.created_by,
                                    creadoAt: a.created_at,
                                    totalCosto: a.totalCosto,
                                    totalVenta: venta,
                                    totalManoObra: mano,
                                    items: a.items.map((item) => ({
                                      tipo: item.tipo,
                                      nombre: item.nombre,
                                      cantidad: item.cantidad,
                                    })),
                                  }).catch(() => {
                                    toast.error("No se pudo imprimir.");
                                  });
                                }}
                              >
                                <PrinterIcon data-icon="inline-start" />
                                Imprimir
                              </Button>
                            </div>
                          ),
                          };
                        }),
                        ...data.taller.map((o) => ({
                          key: `t-${o.id}`,
                          at: o.created_at,
                          node: (
                            <Link
                              href={`/taller/${o.id}`}
                              className="block rounded-lg border border-border px-3 py-2.5 text-sm transition-colors hover:bg-muted/50"
                            >
                              Orden #{o.numero} · {o.estado} ·{" "}
                              {new Date(o.created_at).toLocaleDateString(
                                "es-CO",
                              )}
                            </Link>
                          ),
                        })),
                        ...data.mantenimiento.map((item) => ({
                          key: `m-${item.id}`,
                          at: item.created_at,
                          node: (
                            <div className="rounded-lg border border-border px-3 py-2.5 text-sm">
                              Repuesto ·{" "}
                              {item.producto_nombre ??
                                `Producto #${item.producto_id}`}{" "}
                              · {item.cantidad} × {formatCop(item.costo_unitario)}
                            </div>
                          ),
                        })),
                      ]
                        .sort((a, b) => b.at.localeCompare(a.at))
                        .map((entry) => (
                          <div key={entry.key}>{entry.node}</div>
                        ))
                    )}
                  </CardContent>
                  <CardFooter>
                    <AlistamientoDialog
                      garajeMotoId={moto.id}
                      placa={moto.placa}
                      modelo={moto.modelo}
                      color={moto.color}
                      onSaved={refreshFicha}
                    />
                  </CardFooter>
                </Card>
                </>}
              </TabsContent>

              <TabsContent
                value="anotaciones"
                className="mt-0 flex flex-col gap-4"
              >
                {!data ? <Skeleton className="h-40 w-full" /> : <>
                <Card size="sm">
                  <CardHeader className="border-b">
                    <CardTitle>Anotaciones</CardTitle>
                    <CardDescription>
                      Bitácora de la recuperación para decidir devolución o
                      entrega.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="flex flex-col gap-4">
                    {data.novedades.length === 0 ? (
                      <Empty className="border border-dashed border-border py-6">
                        <EmptyHeader>
                          <EmptyTitle>Sin anotaciones</EmptyTitle>
                          <EmptyDescription>
                            Agrega la primera nota de la recuperación.
                          </EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    ) : (
                      <ul className="flex flex-col gap-3">
                        {data.novedades.map((n) => (
                          <li
                            key={n.id}
                            className="rounded-lg border border-border px-3 py-2.5 text-sm"
                          >
                            <p>{n.texto}</p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              {n.creado_por ?? "—"} ·{" "}
                              {new Date(n.created_at).toLocaleString("es-CO")}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                    <Separator />
                    <FieldGroup>
                      <Field>
                        <FieldLabel htmlFor={`${formId}-nov`}>
                          Nueva anotación
                        </FieldLabel>
                        <Textarea
                          id={`${formId}-nov`}
                          value={novedad}
                          onChange={(e) => setNovedad(e.target.value)}
                          rows={3}
                        />
                      </Field>
                    </FieldGroup>
                  </CardContent>
                  <CardFooter>
                    <Button
                      type="button"
                      variant="outline"
                      className="min-h-11 w-full"
                      disabled={pending || novedad.trim().length < 3}
                      onClick={() =>
                        startTransition(async () => {
                          try {
                            await addRecogidaNovedad({
                              garajeMotoId: moto.id,
                              texto: novedad,
                            });
                            setNovedad("");
                            toast.success("Anotación registrada.");
                            refreshFicha();
                          } catch (e) {
                            toast.error(
                              e instanceof Error
                                ? e.message
                                : "No se pudo guardar.",
                            );
                          }
                        })
                      }
                    >
                      Agregar anotación
                    </Button>
                  </CardFooter>
                </Card>
                </>}
              </TabsContent>
          </div>
        </Tabs>
      )}
    </div>
  );
}
