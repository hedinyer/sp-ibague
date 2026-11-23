"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Pencil, Search, Trash2 } from "lucide-react";
import {
  createTarjetaPropiedad,
  deleteTarjetaPropiedad,
  updateTarjetaPropiedad,
} from "@/lib/actions/tarjeta-propiedad-actions";
import type { TarjetaPropiedadRow } from "@/lib/pipeline/types";
import { STORAGE_BUCKETS } from "@/lib/supabase/storage-buckets";
import { uploadImageFromBrowser } from "@/lib/utils/upload-image-client";
import { ImageFileField } from "@/components/ui/image-file-field";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

function normalizeSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
}

function normalizePlaca(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, "");
}

export function TarjetasPropiedadManager({
  tarjetas,
}: {
  tarjetas: TarjetaPropiedadRow[];
}) {
  const router = useRouter();
  const [frente, setFrente] = useState<File | null>(null);
  const [reverso, setReverso] = useState<File | null>(null);
  const [placa, setPlaca] = useState("");
  const [aliado, setAliado] = useState("");
  const [query, setQuery] = useState("");
  const [editing, setEditing] = useState<TarjetaPropiedadRow | null>(null);
  const [savePending, startSave] = useTransition();

  const filtered = useMemo(() => {
    const q = normalizeSearch(query.trim());
    if (!q) return tarjetas;
    const terms = q.split(/\s+/);
    return tarjetas.filter((t) => {
      const haystack = normalizeSearch(
        `${t.placa ?? ""} ${t.propietario ?? ""}`,
      );
      return terms.every((term) => haystack.includes(term));
    });
  }, [tarjetas, query]);

  function resetForm() {
    setFrente(null);
    setReverso(null);
    setPlaca("");
    setAliado("");
  }

  function save() {
    if (!frente) {
      toast.error("Sube la foto del frente.");
      return;
    }
    if (!reverso) {
      toast.error("Sube la foto del reverso.");
      return;
    }
    const placaTrim = normalizePlaca(placa);
    if (placaTrim.length < 5) {
      toast.error("Indica una placa válida.");
      return;
    }
    const aliadoTrim = aliado.trim();
    if (aliadoTrim.length < 2) {
      toast.error("Indica el nombre del aliado.");
      return;
    }

    startSave(async () => {
      try {
        const [imagenUrl, imagenReversoUrl] = await Promise.all([
          uploadImageFromBrowser(
            STORAGE_BUCKETS.garajeImagenes,
            "tarjetas/frente",
            frente,
          ),
          uploadImageFromBrowser(
            STORAGE_BUCKETS.garajeImagenes,
            "tarjetas/reverso",
            reverso,
          ),
        ]);
        await createTarjetaPropiedad({
          placa: placaTrim,
          propietario: aliadoTrim,
          imagen_url: imagenUrl,
          imagen_reverso_url: imagenReversoUrl,
        });
        toast.success("Tarjeta guardada.");
        resetForm();
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
      }
    });
  }

  function saveEdit(input: {
    id: string;
    placa: string;
    propietario: string;
    imagen_url: string;
    imagen_reverso_url: string | null;
    frente: File | null;
    reverso: File | null;
  }) {
    const placaTrim = normalizePlaca(input.placa);
    if (placaTrim.length < 5) {
      toast.error("Indica una placa válida.");
      return;
    }
    const aliadoTrim = input.propietario.trim();
    if (aliadoTrim.length < 2) {
      toast.error("Indica el nombre del aliado.");
      return;
    }

    startSave(async () => {
      try {
        const [imagenUrl, imagenReversoUrl] = await Promise.all([
          input.frente
            ? uploadImageFromBrowser(
                STORAGE_BUCKETS.garajeImagenes,
                "tarjetas/frente",
                input.frente,
              )
            : Promise.resolve(input.imagen_url),
          input.reverso
            ? uploadImageFromBrowser(
                STORAGE_BUCKETS.garajeImagenes,
                "tarjetas/reverso",
                input.reverso,
              )
            : Promise.resolve(input.imagen_reverso_url),
        ]);
        await updateTarjetaPropiedad({
          id: input.id,
          placa: placaTrim,
          propietario: aliadoTrim,
          imagen_url: imagenUrl,
          imagen_reverso_url: imagenReversoUrl,
        });
        toast.success("Tarjeta actualizada.");
        setEditing(null);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo guardar.");
      }
    });
  }

  function remove(id: string) {
    startSave(async () => {
      try {
        await deleteTarjetaPropiedad(id);
        toast.success("Tarjeta eliminada.");
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "No se pudo eliminar.");
      }
    });
  }

  return (
    <div className="flex flex-col gap-8">
      <section className="flex flex-col gap-4 rounded-lg border p-4">
        <div>
          <h2 className="text-base font-semibold">Nueva tarjeta</h2>
          <p className="text-sm text-muted-foreground">
            Sube frente y reverso, indica placa y aliado, y guarda.
          </p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <ImageFileField
            label="Frente (anverso)"
            file={frente}
            onFileChange={setFrente}
            enableCamera
            disabled={savePending}
            fileInputId="tp-frente-file"
            cameraInputId="tp-frente-camera"
          />
          <ImageFileField
            label="Reverso"
            file={reverso}
            onFileChange={setReverso}
            enableCamera
            disabled={savePending}
            fileInputId="tp-reverso-file"
            cameraInputId="tp-reverso-camera"
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tp-placa">Placa</Label>
            <Input
              id="tp-placa"
              value={placa}
              onChange={(e) => setPlaca(e.target.value.toUpperCase())}
              placeholder="ABC12D"
              disabled={savePending}
              className="uppercase"
              autoComplete="off"
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="tp-aliado">Aliado</Label>
            <Input
              id="tp-aliado"
              value={aliado}
              onChange={(e) => setAliado(e.target.value)}
              placeholder="Nombre del aliado"
              disabled={savePending}
              autoComplete="name"
            />
          </div>
        </div>

        <Button
          type="button"
          className="w-full sm:w-auto"
          disabled={savePending}
          onClick={save}
        >
          {savePending ? <Spinner data-icon="inline-start" /> : null}
          Guardar
        </Button>
      </section>

      <Dialog
        open={editing != null}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
      >
        <section className="flex flex-col gap-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <h2 className="text-base font-semibold">Registradas</h2>
            {tarjetas.length > 0 ? (
              <div className="relative w-full sm:max-w-sm" role="search">
                <label htmlFor="tp-buscar" className="sr-only">
                  Buscar tarjetas
                </label>
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
                <Input
                  id="tp-buscar"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Buscar por placa o aliado…"
                  className="min-h-11 pl-9"
                  inputMode="search"
                  autoComplete="off"
                />
              </div>
            ) : null}
          </div>
          <p className="sr-only" role="status">
            {query.trim()
              ? `${filtered.length} ${
                  filtered.length === 1
                    ? "tarjeta encontrada"
                    : "tarjetas encontradas"
                }`
              : `${tarjetas.length} ${
                  tarjetas.length === 1 ? "tarjeta" : "tarjetas"
                }`}
          </p>
          {tarjetas.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Sin tarjetas</EmptyTitle>
                <EmptyDescription>
                  Guarda la primera tarjeta con frente, reverso, placa y aliado.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : filtered.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Sin coincidencias</EmptyTitle>
                <EmptyDescription>
                  No hay tarjetas que coincidan con “{query.trim()}”.
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : (
            <div className="overflow-x-auto rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-28">Fotos</TableHead>
                    <TableHead>Placa</TableHead>
                    <TableHead>Aliado</TableHead>
                    <TableHead className="w-24" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filtered.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell>
                        <div className="flex gap-1">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={t.imagen_url}
                            alt={`${t.placa ?? "tarjeta"} frente`}
                            className="size-12 rounded object-cover"
                          />
                          {t.imagen_reverso_url ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={t.imagen_reverso_url}
                              alt={`${t.placa ?? "tarjeta"} reverso`}
                              className="size-12 rounded object-cover"
                            />
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="font-medium">
                        {t.placa ?? "—"}
                      </TableCell>
                      <TableCell>{t.propietario ?? "—"}</TableCell>
                      <TableCell>
                        <div className="flex justify-end gap-1">
                          <DialogTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              disabled={savePending}
                              aria-label={`Editar ${t.placa ?? "tarjeta"}`}
                              onClick={() => setEditing(t)}
                            >
                              <Pencil />
                            </Button>
                          </DialogTrigger>
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                disabled={savePending}
                                aria-label={`Eliminar ${t.placa ?? "tarjeta"}`}
                              >
                                <Trash2 className="text-destructive" />
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>
                                  Eliminar tarjeta
                                </AlertDialogTitle>
                                <AlertDialogDescription>
                                  Se borrará el registro de{" "}
                                  {t.placa ?? "esta tarjeta"}. Las imágenes en
                                  storage no se eliminan.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                <AlertDialogAction
                                  onClick={() => remove(t.id)}
                                >
                                  Eliminar
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>

        {editing ? (
          <EditTarjetaDialog
            tarjeta={editing}
            pending={savePending}
            onSave={saveEdit}
          />
        ) : null}
      </Dialog>
    </div>
  );
}

function EditTarjetaDialog({
  tarjeta,
  pending,
  onSave,
}: {
  tarjeta: TarjetaPropiedadRow;
  pending: boolean;
  onSave: (input: {
    id: string;
    placa: string;
    propietario: string;
    imagen_url: string;
    imagen_reverso_url: string | null;
    frente: File | null;
    reverso: File | null;
  }) => void;
}) {
  const [frente, setFrente] = useState<File | null>(null);
  const [reverso, setReverso] = useState<File | null>(null);
  const [placa, setPlaca] = useState(tarjeta.placa ?? "");
  const [aliado, setAliado] = useState(tarjeta.propietario ?? "");

  useEffect(() => {
    setFrente(null);
    setReverso(null);
    setPlaca(tarjeta.placa ?? "");
    setAliado(tarjeta.propietario ?? "");
  }, [tarjeta]);

  return (
      <DialogContent
        className="bg-background sm:max-w-lg"
        onCloseAutoFocus={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>Editar tarjeta</DialogTitle>
          <DialogDescription>
            Cambia placa, aliado o las fotos de{" "}
            {tarjeta?.placa ?? "esta tarjeta"}.
          </DialogDescription>
        </DialogHeader>
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <ImageFileField
                label="Frente (anverso)"
                existingUrl={tarjeta.imagen_url}
                file={frente}
                onFileChange={setFrente}
                enableCamera
                enableDialogPaste
                disabled={pending}
                fileInputId="tp-edit-frente-file"
                cameraInputId="tp-edit-frente-camera"
              />
              <ImageFileField
                label="Reverso"
                existingUrl={tarjeta.imagen_reverso_url}
                file={reverso}
                onFileChange={setReverso}
                enableCamera
                enableDialogPaste
                disabled={pending}
                fileInputId="tp-edit-reverso-file"
                cameraInputId="tp-edit-reverso-camera"
              />
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="tp-edit-placa">Placa</FieldLabel>
                <Input
                  id="tp-edit-placa"
                  value={placa}
                  onChange={(e) => setPlaca(e.target.value.toUpperCase())}
                  placeholder="ABC12D"
                  disabled={pending}
                  className="uppercase"
                  autoComplete="off"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="tp-edit-aliado">Aliado</FieldLabel>
                <Input
                  id="tp-edit-aliado"
                  value={aliado}
                  onChange={(e) => setAliado(e.target.value)}
                  placeholder="Nombre del aliado"
                  disabled={pending}
                  autoComplete="name"
                />
              </Field>
            </div>
          </FieldGroup>
        <DialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline" disabled={pending}>
              Cancelar
            </Button>
          </DialogClose>
          <Button
            type="button"
            disabled={pending}
            onClick={() => {
              onSave({
                id: tarjeta.id,
                placa,
                propietario: aliado,
                imagen_url: tarjeta.imagen_url,
                imagen_reverso_url: tarjeta.imagen_reverso_url,
                frente,
                reverso,
              });
            }}
          >
            {pending ? <Spinner data-icon="inline-start" /> : null}
            Guardar cambios
          </Button>
        </DialogFooter>
      </DialogContent>
  );
}
