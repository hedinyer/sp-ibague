import {
  permisoDeRuta,
  tienePermiso,
} from "@/lib/auth/permisos";
import {
  BadgeCheck,
  Banknote,
  Bike,
  ClipboardList,
  CreditCard,
  FileText,
  History,
  IdCard,
  LogOut,
  Package,
  PackageSearch,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Store,
  Warehouse,
  UserCheck,
  UserSearch,
  Users,
  Shield,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export type AdminNavLink = {
  href: string;
  label: string;
  icon: LucideIcon;
};

export type AdminNavGroup = {
  id: string;
  label: string;
  href: string;
  icon: LucideIcon;
  /** Sub-rutas del hub; vacío = link simple (Hoy, Clientes) */
  children: AdminNavLink[];
};

export const adminNavGroups: AdminNavGroup[] = [
  {
    id: "hoy",
    label: "Hoy",
    href: "/inbox",
    icon: ClipboardList,
    children: [],
  },
  {
    id: "clientes",
    label: "Clientes",
    href: "/clientes",
    icon: UserSearch,
    children: [],
  },
  {
    id: "historial-pagos",
    label: "Historial pagos",
    href: "/historial-pagos",
    icon: Receipt,
    children: [],
  },
  {
    id: "motos",
    label: "Motos",
    href: "/recogidas",
    icon: Warehouse,
    children: [
      // ponytail: Motos = patio+retenidas (tabs). Contado cobro; Vendidas historial; En calle cartera.
      { href: "/catalogo", label: "Referencia", icon: Bike },
      { href: "/recogidas", label: "Motos", icon: PackageSearch },
      { href: "/venta-contado", label: "Contado", icon: Banknote },
      { href: "/motos-vendidas", label: "Vendidas", icon: BadgeCheck },
      { href: "/vendidas", label: "En calle", icon: ShoppingBag },
      { href: "/tarjetas-propiedad", label: "Tarjetas", icon: IdCard },
    ],
  },
  {
    id: "tienda",
    label: "Tienda",
    href: "/venta",
    icon: ShoppingCart,
    children: [
      { href: "/venta", label: "Vender", icon: ShoppingCart },
      { href: "/cotizacion", label: "Cotización", icon: FileText },
      { href: "/caja", label: "Caja", icon: Store },
      { href: "/inventario", label: "Inventario", icon: Package },
      { href: "/productos-credito", label: "Extras a cuotas", icon: CreditCard },
      { href: "/historial-ventas", label: "Historial", icon: History },
    ],
  },
  {
    id: "taller",
    label: "Taller",
    href: "/taller",
    icon: Wrench,
    children: [
      { href: "/taller", label: "Tablero", icon: Wrench },
      { href: "/taller/sebastian", label: "Aprobar repuestos", icon: UserCheck },
      { href: "/taller/mecanicos", label: "Mecánicos", icon: Users },
    ],
  },
  {
    id: "equipo",
    label: "Equipo",
    href: "/visitadores",
    icon: Users,
    children: [],
  },
];

export function pathMatchesHref(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function findNavGroupByPathname(
  pathname: string,
): AdminNavGroup | undefined {
  return adminNavGroups.find((group) => {
    if (group.children.length === 0) {
      return pathMatchesHref(pathname, group.href);
    }
    return group.children.some((child) => pathMatchesHref(pathname, child.href));
  });
}

export function isGroupActive(pathname: string, group: AdminNavGroup): boolean {
  if (group.children.length === 0) {
    return pathMatchesHref(pathname, group.href);
  }
  return group.children.some((child) => pathMatchesHref(pathname, child.href));
}

export function isChildActive(pathname: string, href: string): boolean {
  if (pathMatchesHref(pathname, href)) return true;
  // Motos cubre patio: /garaje y /garaje/nueva
  if (href === "/recogidas" && pathMatchesHref(pathname, "/garaje")) return true;
  return false;
}

export function navGroupsForAdminScope(hideEquipo: boolean): AdminNavGroup[] {
  if (!hideEquipo) return adminNavGroups;
  return adminNavGroups
    .filter((g) => g.id !== "equipo")
    .map((g) => {
      if (g.id !== "motos") return g;
      return {
        ...g,
        children: g.children.filter(
          (c) => c.href !== "/motos-vendidas" && c.href !== "/vendidas",
        ),
      };
    });
}

export function navGroupsForSession(opts: {
  hideEquipo: boolean;
  permisos: string[] | null;
  esSuper: boolean;
}): AdminNavGroup[] {
  const base = navGroupsForAdminScope(opts.hideEquipo);
  const filtered =
    opts.permisos == null
      ? base
      : base.flatMap((group) => {
          if (group.children.length === 0) {
            const id = permisoDeRuta(group.href);
            if (id && !tienePermiso(opts.permisos, id, opts.esSuper)) return [];
            return [group];
          }
          const children = group.children.filter((child) => {
            const id = permisoDeRuta(child.href);
            return !id || tienePermiso(opts.permisos, id, opts.esSuper);
          });
          if (children.length === 0) return [];
          return [{ ...group, children, href: children[0]?.href ?? group.href }];
        });
  if (!opts.esSuper) return filtered;
  return [
    ...filtered,
    {
      id: "usuarios",
      label: "Usuarios",
      href: "/usuarios",
      icon: Shield,
      children: [],
    },
  ];
}

export { LogOut as AdminLogoutIcon };
