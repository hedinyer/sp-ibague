"use client";

import { useState } from "react";
import { FileText, History } from "lucide-react";
import type { CotizacionRow } from "@/lib/actions/cotizacion-actions";
import { CotizacionManager } from "@/components/tienda/cotizacion-manager";
import { CotizacionesHistorial } from "@/components/tienda/cotizaciones-historial";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

type Vista = "cotizar" | "historial";

export function CotizacionTabs({
  iniciales,
  enEdicion,
}: {
  iniciales: CotizacionRow[];
  enEdicion: CotizacionRow | null;
}) {
  const [vista, setVista] = useState<Vista>("cotizar");
  const [edicion, setEdicion] = useState<CotizacionRow | null>(enEdicion);
  /** Fuerza remontar el formulario al abrir otra cotización. */
  const [formKey, setFormKey] = useState(0);
  const [historial, setHistorial] = useState<CotizacionRow[]>(iniciales);

  /** Al guardar, la fila aparece en el historial sin recargar la página. */
  function onGuardada(cot: CotizacionRow) {
    setHistorial((prev) => {
      const resto = prev.filter((r) => r.id !== cot.id);
      return [cot, ...resto];
    });
  }

  return (
    <Tabs value={vista} onValueChange={(v) => setVista(v as Vista)}>
      <TabsList className="h-auto w-full flex-wrap justify-start gap-1 sm:w-auto">
        <TabsTrigger value="cotizar" className="min-h-10 gap-1.5">
          <FileText className="h-4 w-4" aria-hidden="true" />
          Cotizar
        </TabsTrigger>
        <TabsTrigger value="historial" className="min-h-10 gap-1.5">
          <History className="h-4 w-4" aria-hidden="true" />
          Historial cotizaciones
        </TabsTrigger>
      </TabsList>

      <TabsContent value="cotizar" className="mt-4">
        <CotizacionManager
          key={`${edicion?.id ?? "nueva"}-${formKey}`}
          initial={edicion}
          onGuardada={onGuardada}
        />
      </TabsContent>

      <TabsContent value="historial" className="mt-4">
        <CotizacionesHistorial
          initial={historial}
          onEditar={(cot) => {
            setEdicion(cot);
            setFormKey((n) => n + 1);
            setVista("cotizar");
          }}
        />
      </TabsContent>
    </Tabs>
  );
}
