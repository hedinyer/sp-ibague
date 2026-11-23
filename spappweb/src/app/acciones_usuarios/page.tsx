import { abrirAcciones } from "@/lib/audit/abrir";
import { getAccionesVista } from "@/lib/audit/registrar";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

type Fila = {
  id: number;
  creado_at: string;
  user_id: number | null;
  usuario: string | null;
  ruta: string;
  tipo: string;
  etiqueta: string;
  detalle: Record<string, unknown> | null;
};

const ANONIMO = "__anonimo__";

function hoyBogota(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Bogota",
  }).format(new Date());
}

function diaValido(raw: string | undefined): string {
  if (raw && /^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  return hoyBogota();
}

function rango(dia: string): { desde: string; hasta: string } {
  const desde = new Date(`${dia}T00:00:00-05:00`);
  const hasta = new Date(desde.getTime() + 24 * 60 * 60 * 1000);
  return { desde: desde.toISOString(), hasta: hasta.toISOString() };
}

function hora(iso: string): string {
  return new Intl.DateTimeFormat("es-CO", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    timeZone: "America/Bogota",
  }).format(new Date(iso));
}

function detalleTexto(detalle: Record<string, unknown> | null): string {
  if (!detalle || Object.keys(detalle).length === 0) return "";
  try {
    return JSON.stringify(detalle);
  } catch {
    return "";
  }
}

export default async function AccionesUsuariosPage({
  searchParams,
}: {
  searchParams: Promise<{ dia?: string; usuario?: string; e?: string }>;
}) {
  const params = await searchParams;
  const vista = await getAccionesVista();
  if (!vista.abierta) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-background px-4">
        <form
          action={abrirAcciones}
          data-audit="omitir"
          className="flex w-full max-w-sm flex-col gap-4 rounded-xl border border-border bg-card p-6"
        >
          <div>
            <h1 className="text-xl font-semibold">Acciones</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Clave de 7 caracteres.
            </p>
          </div>
          <input
            name="clave"
            type="password"
            inputMode="text"
            autoComplete="off"
            maxLength={7}
            required
            aria-label="Clave"
            className="h-11 rounded-lg border border-input bg-transparent px-3 text-base"
          />
          {params.e === "1" ? (
            <p className="text-sm text-destructive" role="alert">
              Clave incorrecta.
            </p>
          ) : null}
          <button
            type="submit"
            className="h-11 rounded-lg bg-primary text-sm font-medium text-primary-foreground"
          >
            Entrar
          </button>
        </form>
      </main>
    );
  }

  const dia = diaValido(params.dia);
  const elegido = params.usuario?.trim() || "";
  const { desde, hasta } = rango(dia);
  const supabase = createAdminClient();
  const { data: marcas, error: errorMarcas } = await supabase
    .from("accion_usuario")
    .select("usuario, user_id")
    .gte("creado_at", desde)
    .lt("creado_at", hasta)
    .limit(8000);
  if (errorMarcas) console.error("[accion_usuario]", errorMarcas.message);

  const conteo = new Map<string, { nombre: string; n: number }>();
  for (const marca of marcas ?? []) {
    const nombre = marca.usuario?.trim() || "";
    const clave = nombre || ANONIMO;
    const previo = conteo.get(clave);
    if (previo) previo.n += 1;
    else conteo.set(clave, { nombre: nombre || "Anónimo", n: 1 });
  }
  const personas = [...conteo.entries()].sort((a, b) => b[1].n - a[1].n);

  let filas: Fila[] = [];
  if (elegido) {
    let consulta = supabase
      .from("accion_usuario")
      .select("id, creado_at, user_id, usuario, ruta, tipo, etiqueta, detalle")
      .gte("creado_at", desde)
      .lt("creado_at", hasta)
      .order("creado_at", { ascending: true })
      .limit(400);
    consulta =
      elegido === ANONIMO
        ? consulta.is("usuario", null)
        : consulta.eq("usuario", elegido);
    const { data, error } = await consulta;
    if (error) console.error("[accion_usuario]", error.message);
    filas = (data ?? []) as Fila[];
  }

  return (
    <main className="min-h-dvh bg-background text-foreground">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 py-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-2xl font-semibold">Acciones</h1>
            <p className="text-sm text-muted-foreground">
              Qué tocó, escribió y envió cada usuario.
            </p>
          </div>
          <form method="get" className="flex items-center gap-2">
            <input
              type="date"
              name="dia"
              defaultValue={dia}
              aria-label="Día"
              className="h-11 rounded-lg border border-input bg-transparent px-3"
            />
            {elegido ? (
              <input type="hidden" name="usuario" value={elegido} />
            ) : null}
            <button
              type="submit"
              className="h-11 rounded-lg border border-border px-4 text-sm font-medium"
            >
              Ver día
            </button>
          </form>
        </div>

        <div className="grid gap-6 lg:grid-cols-[16rem_1fr]">
          <aside className="flex flex-col gap-1">
            {personas.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Este día no hay acciones.
              </p>
            ) : (
              personas.map(([clave, persona]) => {
                const activo = clave === elegido;
                const href = `/acciones_usuarios?dia=${dia}&usuario=${encodeURIComponent(clave)}`;
                return (
                  <a
                    key={clave}
                    href={href}
                    className={`flex items-center justify-between rounded-lg px-3 py-2 text-sm ${activo ? "bg-muted font-medium" : "hover:bg-muted/60"}`}
                  >
                    <span>{persona.nombre}</span>
                    <span className="text-muted-foreground">{persona.n}</span>
                  </a>
                );
              })
            )}
          </aside>

          <section>
            {!elegido ? (
              <p className="text-sm text-muted-foreground">
                Elige un usuario.
              </p>
            ) : filas.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Sin acciones en este día.
              </p>
            ) : (
              <ol className="flex flex-col">
                {filas.map((fila, indice) => {
                  const extra = detalleTexto(fila.detalle);
                  return (
                    <li key={fila.id} className="relative flex gap-3 pb-4">
                      {indice < filas.length - 1 ? (
                        <span
                          aria-hidden
                          className="absolute top-3 left-[5px] h-[calc(100%-4px)] w-px bg-border"
                        />
                      ) : null}
                      <span
                        aria-hidden
                        className="relative z-10 mt-1.5 size-[11px] shrink-0 rounded-full border-2 border-foreground bg-background"
                      />
                      <div className="min-w-0">
                        <p className="text-xs text-muted-foreground">
                          {hora(fila.creado_at)} · {fila.tipo} · {fila.ruta}
                        </p>
                        <p className="font-medium break-words">{fila.etiqueta}</p>
                        {extra ? (
                          <p className="break-words text-sm text-muted-foreground">
                            {extra}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
