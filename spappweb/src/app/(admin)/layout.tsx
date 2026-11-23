import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { AdminHubSubnavSlot } from "@/components/layout/admin-hub-subnav";
import { AdminMobileNav } from "@/components/layout/admin-mobile-nav";
import { AdminSidebar } from "@/components/layout/admin-sidebar";
import { PermisosProvider } from "@/components/usuarios/permisos-context";
import { RutaPermiso } from "@/components/usuarios/ruta-permiso";
import { loadAcceso } from "@/lib/auth/acceso";
import { getAdminClientReferralScope } from "@/lib/auth/admin-client-scope";
import { rutaPermitida } from "@/lib/auth/permisos";
import { getSession } from "@/lib/auth/session";

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const clientScope = await getAdminClientReferralScope();
  const hideEquipo = Boolean(clientScope);
  const session = await getSession();
  const acceso =
    session.userId != null ? await loadAcceso(session.userId) : null;
  const esSuper = acceso?.esSuper === true;
  const permisos = esSuper ? null : (acceso?.permisos ?? null);
  const path = (await headers()).get("x-pathname") ?? "";
  if (path && path !== "/sin-permiso" && acceso && !rutaPermitida(path, permisos, esSuper)) {
    redirect("/sin-permiso");
  }

  return (
    <PermisosProvider permisos={permisos} esSuper={esSuper}>
      <div className="flex h-dvh max-h-dvh flex-col overflow-hidden bg-background text-foreground lg:h-screen lg:max-h-screen lg:flex-row">
        <AdminSidebar
          className="admin-sidebar hidden lg:flex"
          hideEquipo={hideEquipo}
          referralScope={clientScope}
        />
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <AdminMobileNav hideEquipo={hideEquipo} referralScope={clientScope} />
          <main className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain bg-muted/30 [-webkit-overflow-scrolling:touch] max-lg:pt-[calc(3.5rem+env(safe-area-inset-top,0px))]">
            <div className="mx-auto max-w-[1313px] px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-6 sm:py-8">
              <RutaPermiso permisos={permisos} esSuper={esSuper} />
              <div className="flex flex-col gap-6">
                <AdminHubSubnavSlot hideEquipo={hideEquipo} />
                {children}
              </div>
            </div>
          </main>
        </div>
      </div>
    </PermisosProvider>
  );
}
