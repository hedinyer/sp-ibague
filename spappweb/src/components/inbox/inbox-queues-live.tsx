"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bike, ShoppingBag, Store } from "lucide-react";
import { refreshInboxQueues } from "@/lib/actions/inbox-actions";
import { createAnonClient } from "@/lib/supabase/anon";
import type { BikeRow, InboxQueue } from "@/lib/pipeline/types";
import { QueueCards } from "@/components/inbox/queue-cards";
import { VenderMotoSheet } from "@/components/inbox/vender-moto-sheet";
import { VenderProductosSheet } from "@/components/inbox/vender-productos-sheet";
import { PageHeader } from "@/components/layout/page-header";
import { isMobileTouchDevice } from "@/lib/client/is-mobile-touch-device";
import { listBikesForVenta } from "@/lib/actions/inbox-actions";
import { Button } from "@/components/ui/button";

const INBOX_REALTIME_TABLES = [
  "users_documents",
  "visitas",
  "user_moto_compra",
  "morosos",
  "motos_para_recoger",
  "ordenes_taller",
  "orden_taller_repuestos",
] as const;

interface InboxQueuesLiveProps {
  initialQueues: InboxQueue[];
  bikes?: BikeRow[];
}

function pendingSummary(total: number) {
  if (total === 0) return "Todo al día. No hay tareas pendientes.";
  return `${total} tarea${total === 1 ? "" : "s"} pendiente${total === 1 ? "" : "s"}.`;
}

export function InboxQueuesLive({
  initialQueues,
  bikes: initialBikes = [],
}: InboxQueuesLiveProps) {
  const [queues, setQueues] = useState(initialQueues);
  const [bikes, setBikes] = useState(initialBikes);
  const [venderOpen, setVenderOpen] = useState(false);
  const [productosOpen, setProductosOpen] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const refreshingRef = useRef(false);

  useEffect(() => {
    setQueues(initialQueues);
  }, [initialQueues]);

  const refreshQueues = useCallback(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);

    debounceRef.current = setTimeout(() => {
      if (refreshingRef.current) return;
      refreshingRef.current = true;

      void refreshInboxQueues()
        .then(setQueues)
        .catch(() => undefined)
        .finally(() => {
          refreshingRef.current = false;
        });
    }, 300);
  }, []);

  useEffect(() => {
    const supabase = createAnonClient();
    const channel = supabase.channel("inbox_queues");

    for (const table of INBOX_REALTIME_TABLES) {
      channel.on(
        "postgres_changes",
        { event: "*", schema: "public", table },
        refreshQueues,
      );
    }

    void channel.subscribe();

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      void supabase.removeChannel(channel);
    };
  }, [refreshQueues]);

  const totalPending = queues.reduce((sum, queue) => sum + queue.count, 0);
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    setDesktop(!isMobileTouchDevice());
  }, []);

  function openVenderMoto() {
    setVenderOpen(true);
    if (bikes.length > 0) return;
    void listBikesForVenta()
      .then(setBikes)
      .catch(() => undefined);
  }

  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-4">
        <PageHeader
          title="Hoy"
          description={pendingSummary(totalPending)}
          action={
            <div className="flex flex-wrap gap-2 sm:justify-end">
              {desktop ? (
                <Button type="button" variant="outline" asChild>
                  <Link href="/caja">
                    <Store data-icon="inline-start" />
                    Abrir caja
                  </Link>
                </Button>
              ) : null}
              <Button
                type="button"
                variant="outline"
                onClick={() => setProductosOpen(true)}
              >
                <ShoppingBag data-icon="inline-start" />
                Venta productos
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={openVenderMoto}
              >
                <Bike data-icon="inline-start" />
                Vender moto
              </Button>
            </div>
          }
        />
        <div className="flex items-center justify-center gap-4 rounded-xl border border-border bg-card px-4 py-3">
          {/* ponytail: <img> evita el warning de aspect-ratio de next/image en logos estáticos */}
          <img
            src="/beralogo.jpg"
            alt="Bera"
            className="h-[60px] w-auto object-contain sm:h-[72px]"
          />
          <img
            src="/solucionespinillalogo.jpeg"
            alt="Soluciones Pinilla"
            className="h-[60px] w-auto object-contain sm:h-[72px]"
          />
        </div>
      </div>
      <QueueCards queues={queues} />
      <VenderMotoSheet
        bikes={bikes}
        open={venderOpen}
        onOpenChange={setVenderOpen}
      />
      <VenderProductosSheet
        open={productosOpen}
        onOpenChange={setProductosOpen}
      />
    </div>
  );
}
