import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import {
  getActiveVisitadores,
  getAllBikes,
  getAllProductosCredito,
  getClientPipeline,
} from "@/lib/pipeline/queries";
import { ClienteFichaTabs } from "@/components/clientes/cliente-ficha-tabs";
import { ClientHeaderActions } from "@/components/clientes/client-header-actions";
import { ClientStatusStrip } from "@/components/clientes/client-status-strip";
import { PageHeader } from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { getOrdenesTallerDeCliente } from "@/lib/taller/queries";

export default async function ClientPage({
  params,
}: {
  params: Promise<{ userId: string }>;
}) {
  const { userId: userIdStr } = await params;
  const userId = Number(userIdStr);
  if (!Number.isFinite(userId)) notFound();

  const [pipeline, visitadores, bikes, productosCredito, ordenesTaller] =
    await Promise.all([
      getClientPipeline(userId),
      getActiveVisitadores(),
      getAllBikes(),
      getAllProductosCredito(),
      getOrdenesTallerDeCliente(userId),
    ]);

  if (!pipeline) notFound();

  const esRenovacion =
    pipeline.compra?.admin_data?.es_renovacion === true ||
    (pipeline.contract?.contrato_data as { es_renovacion?: unknown } | undefined)
      ?.es_renovacion === true;

  const hoja = pipeline.contract?.hoja_vida_data as
    | Record<string, unknown>
    | undefined;
  const contrato = pipeline.contract?.contrato_data as
    | Record<string, unknown>
    | undefined;
  const cedulaSub =
    (hoja?.numero_identificacion as string | undefined)?.trim() ||
    (contrato?.cedula_contratante as string | undefined)?.trim() ||
    null;
  const subtitle =
    [pipeline.compra?.placa?.trim(), cedulaSub].filter(Boolean).join(" · ") ||
    `@${pipeline.user.user}`;

  return (
    <div className="flex flex-col gap-6">
      <Button variant="ghost" asChild className="w-fit gap-2 px-0">
        <Link href="/clientes">
          <ChevronLeft data-icon="inline-start" />
          Volver a Clientes
        </Link>
      </Button>

      <PageHeader
        title={pipeline.displayName}
        description={subtitle}
        action={<ClientHeaderActions pipeline={pipeline} variant="toolbar" />}
      />

      <ClientStatusStrip pipeline={pipeline} esRenovacion={esRenovacion} />

      <Suspense fallback={null}>
        <ClienteFichaTabs
          pipeline={pipeline}
          visitadores={visitadores}
          bikes={bikes}
          productosCredito={productosCredito}
          ordenesTaller={ordenesTaller}
          opsSlot={
            <ClientHeaderActions pipeline={pipeline} variant="panel" />
          }
        />
      </Suspense>
    </div>
  );
}
