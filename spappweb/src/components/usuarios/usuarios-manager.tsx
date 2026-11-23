"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { arbolDeSede, arbolVisitador, hojasDe, type PermisoNodo } from "@/lib/auth/permisos";
import { SEDE } from "@/lib/auth/sede";
import {
  guardarUsuario,
  type AuditoriaRow,
  type UsuarioStaff,
} from "@/lib/actions/usuarios-actions";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type AlcanceOpcion = { slug: string; label: string };

export function UsuariosManager({
  staff,
  auditoria,
  alcances,
}: {
  staff: UsuarioStaff[];
  auditoria: AuditoriaRow[];
  alcances: AlcanceOpcion[];
}) {
  const router = useRouter();
  const [tab, setTab] = useState<"personal" | "clientes">("personal");
  const [q, setQ] = useState("");
  const [clientes, setClientes] = useState<UsuarioStaff[]>([]);
  const [edit, setEdit] = useState<UsuarioStaff | null | "nuevo">(null);
  const [error, setError] = useState("");
  const [pending, start] = useTransition();

  const lista = tab === "personal" ? staff : clientes;

  function buscar() {
    start(async () => {
      const { buscarUsuariosCliente } = await import("@/lib/actions/usuarios-actions");
      setClientes(await buscarUsuariosCliente(q));
    });
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex gap-2">
        <Button type="button" variant={tab === "personal" ? "default" : "outline"} onClick={() => setTab("personal")}>
          Personal
        </Button>
        <Button type="button" variant={tab === "clientes" ? "default" : "outline"} onClick={() => setTab("clientes")}>
          Clientes
        </Button>
        {tab === "personal" ? (
          <Button type="button" className="ml-auto" onClick={() => setEdit("nuevo")}>
            Nuevo usuario
          </Button>
        ) : null}
      </div>

      {tab === "clientes" ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            buscar();
          }}
        >
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Usuario del cliente" />
          <Button type="submit" disabled={pending}>Buscar</Button>
        </form>
      ) : null}

      <ul className="divide-y rounded-lg border">
        {lista.map((u) => (
          <li key={u.id} className="flex items-center gap-3 px-3 py-2 text-sm">
            <span className="min-w-0 flex-1 font-medium">{u.user}</span>
            <span className="text-muted-foreground">
              {u.esSuper
                ? "super"
                : u.status === "admin" && u.esVisitador
                  ? "admin · visitador"
                  : u.status}
            </span>
            <span className="text-muted-foreground">{u.activo ? "activo" : "inactivo"}</span>
            <Button type="button" variant="outline" size="sm" onClick={() => setEdit(u)}>
              Editar
            </Button>
          </li>
        ))}
        {lista.length === 0 ? (
          <li className="px-3 py-4 text-sm text-muted-foreground">Sin resultados.</li>
        ) : null}
      </ul>

      {edit ? (
        <Editor
          key={edit === "nuevo" ? "nuevo" : edit.id}
          usuario={edit === "nuevo" ? null : edit}
          alcances={alcances}
          pending={pending}
          error={error}
          onClose={() => {
            setEdit(null);
            setError("");
          }}
          onSave={(input) => {
            setError("");
            start(async () => {
              try {
                await guardarUsuario(input);
                setEdit(null);
                router.refresh();
              } catch (e) {
                setError(e instanceof Error ? e.message : "No se pudo guardar");
              }
            });
          }}
        />
      ) : null}

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">Bitácora</h2>
        <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
          {auditoria.map((row) => (
            <li key={row.id}>
              {row.createdAt.slice(0, 16).replace("T", " ")} · {row.actorUser} · {row.accion}
              {row.objetivoId != null ? ` · #${row.objetivoId}` : ""}
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Editor({
  usuario,
  alcances,
  pending,
  error,
  onClose,
  onSave,
}: {
  usuario: UsuarioStaff | null;
  alcances: AlcanceOpcion[];
  pending: boolean;
  error: string;
  onClose: () => void;
  onSave: (input: {
    id?: number;
    user: string;
    password?: string;
    status: "admin" | "visitador";
    activo: boolean;
    accesoCompleto: boolean;
    permisos: string[];
    alcance: string | null;
  }) => void;
}) {
  const esSuper = usuario?.esSuper === true;
  const [user, setUser] = useState(usuario?.user ?? "");
  const [password, setPassword] = useState("");
  const [status, setStatus] = useState<"admin" | "visitador">(
    usuario?.status === "visitador" ? "visitador" : "admin",
  );
  const [activo, setActivo] = useState(usuario?.activo !== false);
  const [accesoCompleto, setAccesoCompleto] = useState(
    usuario ? usuario.permisos == null : false,
  );
  const [elegidos, setElegidos] = useState<string[]>(usuario?.permisos ?? []);
  const [alcance, setAlcance] = useState(usuario?.alcance ?? "");
  const arbol = useMemo(
    () => (status === "visitador" ? arbolVisitador(SEDE) : arbolDeSede(SEDE)),
    [status],
  );

  function toggle(nodo: PermisoNodo, on: boolean) {
    const ids = hojasDe(nodo);
    setElegidos((prev) => {
      const next = new Set(prev);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return [...next];
    });
    setAccesoCompleto(false);
  }

  return (
    <form
      className="flex flex-col gap-4 rounded-lg border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          id: usuario?.id,
          user,
          password: password.trim() || undefined,
          status,
          activo: esSuper ? true : activo,
          accesoCompleto: esSuper ? true : accesoCompleto,
          permisos: elegidos,
          alcance: alcance || null,
        });
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-sm">
          Usuario
          <Input value={user} onChange={(e) => setUser(e.target.value)} required />
        </label>
        <label className="flex flex-col gap-1 text-sm">
          {usuario ? "Nueva clave" : "Clave"}
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required={!usuario}
            autoComplete="new-password"
          />
        </label>
      </div>
      {esSuper ? (
        <p className="text-sm text-muted-foreground">
          Superusuario: se puede cambiar usuario y clave. El acceso completo no se quita.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap gap-4 text-sm">
            <label className="flex items-center gap-2">
              Estado
              <select
                className="rounded-md border bg-background px-2 py-1"
                value={status}
                onChange={(e) => setStatus(e.target.value as "admin" | "visitador")}
              >
                <option value="admin">Admin</option>
                <option value="visitador">Visitador</option>
              </select>
            </label>
            <label className="flex items-center gap-2">
              <Checkbox checked={activo} onCheckedChange={(v) => setActivo(v === true)} />
              Activo
            </label>
            <label className="flex items-center gap-2">
              <Checkbox
                checked={accesoCompleto}
                onCheckedChange={(v) => setAccesoCompleto(v === true)}
              />
              Acceso completo
            </label>
            <label className="flex items-center gap-2">
              Clientes
              <select
                className="rounded-md border bg-background px-2 py-1"
                value={alcance}
                onChange={(e) => setAlcance(e.target.value)}
              >
                <option value="">Todos</option>
                {alcances.map((a) => (
                  <option key={a.slug} value={a.slug}>{a.label}</option>
                ))}
              </select>
            </label>
          </div>
          {!accesoCompleto ? (
            <div className="flex flex-col gap-3">
              {arbol.map((nodo) => (
                <Arbol key={nodo.id} nodo={nodo} elegidos={elegidos} onToggle={toggle} />
              ))}
            </div>
          ) : null}
        </>
      )}
      {error ? <p className="text-sm text-destructive">{error}</p> : null}
      <div className="flex gap-2">
        <Button type="submit" disabled={pending}>Guardar</Button>
        <Button type="button" variant="outline" onClick={onClose}>Cerrar</Button>
      </div>
      <Label className="sr-only">Permisos</Label>
    </form>
  );
}

function Arbol({
  nodo,
  elegidos,
  onToggle,
}: {
  nodo: PermisoNodo;
  elegidos: string[];
  onToggle: (nodo: PermisoNodo, on: boolean) => void;
}) {
  const hojas = hojasDe(nodo);
  const marcadas = hojas.filter((id) => elegidos.includes(id)).length;
  const checked = marcadas === hojas.length;
  return (
    <fieldset className="flex flex-col gap-2 rounded-md border p-3">
      <label className="flex items-center gap-2 text-sm font-medium">
        <Checkbox
          checked={checked ? true : marcadas > 0 ? "indeterminate" : false}
          onCheckedChange={(v) => onToggle(nodo, v === true)}
        />
        {nodo.label}
      </label>
      {nodo.children?.length ? (
        <div className="grid gap-2 pl-6 sm:grid-cols-2">
          {nodo.children.map((hijo) => (
            <Arbol key={hijo.id} nodo={hijo} elegidos={elegidos} onToggle={onToggle} />
          ))}
        </div>
      ) : null}
    </fieldset>
  );
}
