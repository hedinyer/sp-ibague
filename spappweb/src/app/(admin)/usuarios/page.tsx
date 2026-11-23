import { redirect } from "next/navigation";
import { PageHeader } from "@/components/layout/page-header";
import { UsuariosManager } from "@/components/usuarios/usuarios-manager";
import { loadAcceso } from "@/lib/auth/acceso";
import { getSession, hasAdminAccess } from "@/lib/auth/session";
import { REFERRAL_SOURCES } from "@/lib/referrals";
import {
  listAuditoriaUsuarios,
  listUsuariosStaff,
} from "@/lib/actions/usuarios-actions";

export const dynamic = "force-dynamic";

export default async function UsuariosPage() {
  const session = await getSession();
  if (!hasAdminAccess(session) || session.userId == null) redirect("/login");
  const acceso = await loadAcceso(session.userId);
  if (!acceso.esSuper) redirect("/inbox");

  const [staff, auditoria] = await Promise.all([
    listUsuariosStaff(),
    listAuditoriaUsuarios(),
  ]);

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Usuarios"
        description="Personal, clientes y permisos de esta sede."
      />
      <UsuariosManager
        staff={staff}
        auditoria={auditoria}
        alcances={REFERRAL_SOURCES.map((s) => ({ slug: s.slug, label: s.label }))}
      />
    </div>
  );
}
