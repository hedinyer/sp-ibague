"use client";

import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { usePermisosValor } from "@/components/usuarios/permisos-context";
import { primeraRuta } from "@/lib/auth/permisos";
import { SEDE } from "@/lib/auth/sede";

export default function SinPermisoPage() {
  const router = useRouter();
  const { permisos, esSuper } = usePermisosValor();

  function volver() {
    const destino = primeraRuta(permisos, esSuper, SEDE);
    if (destino) router.push(destino);
    else router.back();
  }

  return (
    <div className="flex min-h-[70vh] flex-col items-center justify-center gap-8 px-4 text-center">
      <p className="max-w-md text-base text-balance text-foreground">
        Lo sentimos, no tienes permiso para realizar esa acción, contacta al
        administrador.
      </p>
      <Button type="button" className="min-h-11 min-w-40" onClick={volver}>
        Volver
      </Button>
    </div>
  );
}
