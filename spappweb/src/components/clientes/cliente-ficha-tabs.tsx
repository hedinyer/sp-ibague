"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useSearchParams } from "next/navigation";
import { ClientInfoSummary } from "@/components/clientes/client-info-summary";
import { ClienteCreditoTab } from "@/components/clientes/cliente-credito-tab";
import { ClienteTallerOrdenes } from "@/components/clientes/cliente-taller-ordenes";
import { ConductorPanel } from "@/components/clientes/conductor-panel";
import { ClientPipelineView } from "@/components/pipeline/client-pipeline-view";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { parseClienteFichaTab } from "@/lib/clientes/cliente-ficha-tab";
import type {
  BikeRow,
  ClientPipeline,
  ProductoCreditoRow,
  VisitadorRow,
} from "@/lib/pipeline/types";
import type { OrdenTallerClienteItem } from "@/lib/taller/types";

export function ClienteFichaTabs({
  pipeline,
  visitadores,
  bikes,
  productosCredito,
  ordenesTaller,
  opsSlot,
}: {
  pipeline: ClientPipeline;
  visitadores: VisitadorRow[];
  bikes: BikeRow[];
  productosCredito: ProductoCreditoRow[];
  ordenesTaller: OrdenTallerClienteItem[];
  opsSlot: ReactNode;
}) {
  const searchParams = useSearchParams();
  const [tab, setTab] = useState(() =>
    parseClienteFichaTab(searchParams.get("tab")),
  );

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setTab(parseClienteFichaTab(searchParams.get("tab")));
    }, 0);
    return () => window.clearTimeout(timeout);
  }, [searchParams]);

  function handleTabChange(next: string) {
    const params = new URLSearchParams(searchParams.toString());
    const parsed = parseClienteFichaTab(next);
    setTab(parsed);
    if (parsed === "resumen") params.delete("tab");
    else params.set("tab", parsed);
    const query = params.toString();
    window.history.replaceState(
      window.history.state,
      "",
      `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`,
    );
  }

  return (
    <Tabs value={tab} onValueChange={handleTabChange} className="gap-4">
      <TabsList
        variant="line"
        className="group-data-horizontal/tabs:h-auto w-full max-w-full flex-wrap justify-start gap-1"
      >
        {(
          [
            ["resumen", "Resumen"],
            ["credito", "Crédito"],
            ["documentos", "Documentos"],
            ["taller", "Taller"],
            ["ops", "Ops"],
          ] as const
        ).map(([value, label]) => (
          <TabsTrigger
            key={value}
            value={value}
            className="min-h-11 flex-none touch-manipulation px-3 sm:min-h-8"
          >
            {label}
          </TabsTrigger>
        ))}
      </TabsList>

      <TabsContent value="resumen" className="flex flex-col gap-6">
        <ClientInfoSummary pipeline={pipeline} bikes={bikes} />
        <ClientPipelineView
          pipeline={pipeline}
          visitadores={visitadores}
          bikes={bikes}
          productosCredito={productosCredito}
          showTracking={false}
          showRenting={false}
        />
      </TabsContent>

      <TabsContent value="credito" className="flex flex-col gap-6">
        <ClienteCreditoTab pipeline={pipeline} />
      </TabsContent>

      <TabsContent value="documentos" className="flex flex-col gap-4">
        {pipeline.compra ? (
          <ConductorPanel
            compra={pipeline.compra}
            userId={pipeline.user.id}
            embedded
          />
        ) : (
          <p className="text-sm text-muted-foreground">
            No hay compra para documentos de conductor.
          </p>
        )}
      </TabsContent>

      <TabsContent value="taller" className="flex flex-col gap-4">
        {ordenesTaller.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Sin órdenes de taller.
          </p>
        ) : (
          <ClienteTallerOrdenes ordenes={ordenesTaller} />
        )}
      </TabsContent>

      <TabsContent value="ops" className="flex flex-col gap-4">
        {opsSlot}
      </TabsContent>
    </Tabs>
  );
}
