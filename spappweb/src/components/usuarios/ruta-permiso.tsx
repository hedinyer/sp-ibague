"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { rutaPermitida } from "@/lib/auth/permisos";
import { SEDE } from "@/lib/auth/sede";

export function RutaPermiso({
  permisos,
  esSuper,
}: {
  permisos: string[] | null;
  esSuper: boolean;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const permitida =
    pathname === "/sin-permiso" ||
    rutaPermitida(pathname, permisos, esSuper, SEDE);

  useEffect(() => {
    if (permitida) return;
    router.replace("/sin-permiso");
  }, [permitida, router]);

  return null;
}
