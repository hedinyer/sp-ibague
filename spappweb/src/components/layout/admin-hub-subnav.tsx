"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  findNavGroupByPathname,
  isChildActive,
  navGroupsForSession,
  pathMatchesHref,
  type AdminNavGroup,
} from "@/components/layout/admin-nav-links";
import { usePermisosValor } from "@/components/usuarios/permisos-context";
import { cn } from "@/lib/utils";

const HUBS_CON_BARRA = new Set(["motos", "tienda"]);

export function AdminHubSubnavSlot({ hideEquipo }: { hideEquipo: boolean }) {
  const pathname = usePathname();
  const group = findNavGroupByPathname(pathname);
  const hubId =
    group && HUBS_CON_BARRA.has(group.id)
      ? group.id
      : pathMatchesHref(pathname, "/tarjetas-propiedad")
        ? "motos"
        : null;
  if (!hubId) return null;
  return <AdminHubSubnav hubId={hubId} hideEquipo={hideEquipo} />;
}

export function AdminHubSubnav({
  hubId,
  hideEquipo = false,
}: {
  hubId: AdminNavGroup["id"];
  hideEquipo?: boolean;
}) {
  const pathname = usePathname();
  const { permisos, esSuper } = usePermisosValor();
  const group = navGroupsForSession({ hideEquipo, permisos, esSuper }).find(
    (g) => g.id === hubId,
  );
  if (!group || group.children.length === 0) return null;

  return (
    <nav
      aria-label={`${group.label}: secciones`}
      className="flex w-full gap-1 overflow-x-auto rounded-xl bg-muted p-1"
    >
      {group.children.map(({ href, label }) => {
        const active = isChildActive(pathname, href);
        return (
          <Link
            key={href}
            href={href}
            prefetch={true}
            className={cn(
              "min-h-11 shrink-0 touch-manipulation rounded-lg px-3 py-2 text-center text-sm font-medium transition-colors sm:flex-1",
              active
                ? "bg-background text-foreground shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
