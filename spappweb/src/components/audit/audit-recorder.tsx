"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

type Tipo = "clic" | "texto" | "navegacion" | "accion";

type Evento = {
  tipo: Tipo;
  ruta: string;
  etiqueta: string;
  detalle?: Record<string, unknown>;
};

const cola: Evento[] = [];
let temporizador: ReturnType<typeof setTimeout> | undefined;
let ultimaRuta = "";

function rutaActual(): string {
  return `${location.pathname}${location.search}`;
}

function omitido(nodo: EventTarget | null): boolean {
  return nodo instanceof Element && !!nodo.closest("[data-audit='omitir']");
}

function textoDe(nodo: Element): string {
  const aria = nodo.getAttribute("aria-label");
  if (aria) return aria.trim();
  const propio = nodo.textContent?.replace(/\s+/g, " ").trim() ?? "";
  return propio.slice(0, 160);
}

function esSecreto(campo: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): boolean {
  if (campo instanceof HTMLInputElement && campo.type === "password") return true;
  const bolsa = `${campo.name} ${campo.id} ${campo.getAttribute("autocomplete") ?? ""}`.toLowerCase();
  return /password|contrase|token|secret|clave/.test(bolsa);
}

function encolar(evento: Evento) {
  cola.push(evento);
  if (cola.length >= 20) {
    void vaciar();
    return;
  }
  if (temporizador) return;
  temporizador = setTimeout(() => {
    temporizador = undefined;
    void vaciar();
  }, 1500);
}

async function vaciar() {
  if (temporizador) {
    clearTimeout(temporizador);
    temporizador = undefined;
  }
  if (cola.length === 0) return;
  const eventos = cola.splice(0, 40);
  const cuerpo = JSON.stringify({ eventos });
  try {
    if (document.visibilityState === "hidden" && navigator.sendBeacon) {
      navigator.sendBeacon(
        "/api/acciones",
        new Blob([cuerpo], { type: "application/json" }),
      );
      return;
    }
    await fetch("/api/acciones", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: cuerpo,
      keepalive: true,
    });
  } catch {
    // el registro no puede tumbar la pantalla
  }
}

function detalleFetch(input: RequestInfo | URL, init?: RequestInit): Record<string, unknown> {
  const metodo = (
    init?.method ??
    (input instanceof Request ? input.method : "GET")
  ).toUpperCase();
  const detalle: Record<string, unknown> = { metodo };
  const body = init?.body;
  if (typeof body === "string") {
    detalle.cuerpo = body.slice(0, 1500);
  } else if (body instanceof FormData) {
    const campos: Record<string, string> = {};
    for (const [clave, valor] of body.entries()) {
      if (/password|contrase|token|secret|clave/i.test(clave)) {
        campos[clave] = "[omitido]";
      } else if (typeof valor === "string") {
        campos[clave] = valor.slice(0, 300);
      } else {
        campos[clave] = `[archivo ${valor.name}]`;
      }
    }
    detalle.campos = campos;
  }
  return detalle;
}

export function AuditRecorder() {
  const pathname = usePathname();

  useEffect(() => {
    const ruta = rutaActual();
    if (ruta === ultimaRuta) return;
    ultimaRuta = ruta;
    encolar({
      tipo: "navegacion",
      ruta,
      etiqueta: document.title.slice(0, 160),
    });
  }, [pathname]);

  useEffect(() => {
    const original = window.fetch.bind(window);

    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      try {
        const crudo =
          typeof input === "string"
            ? input
            : input instanceof URL
              ? input.href
              : input.url;
        const url = new URL(crudo, location.origin);
        const headers = new Headers(
          init?.headers ?? (input instanceof Request ? input.headers : undefined),
        );
        const esAccion =
          headers.has("next-action") || url.pathname.startsWith("/api/");
        if (
          url.origin === location.origin &&
          url.pathname !== "/api/acciones" &&
          esAccion
        ) {
          encolar({
            tipo: "accion",
            ruta: `${url.pathname}${url.search}`,
            etiqueta: headers.get("next-action") ? "server action" : url.pathname,
            detalle: detalleFetch(input, init),
          });
        }
      } catch {
        // seguir con el fetch real
      }
      return original(input, init);
    };

    const alClic = (event: MouseEvent) => {
      const nodo = event.target;
      if (!(nodo instanceof Element) || omitido(nodo)) return;
      const control = nodo.closest(
        "button, a, [role='button'], input, select, textarea, label",
      );
      if (!control) return;
      const enlace = control.closest("a");
      encolar({
        tipo: "clic",
        ruta: rutaActual(),
        etiqueta: textoDe(control) || control.tagName.toLowerCase(),
        detalle: enlace?.getAttribute("href")
          ? { href: enlace.getAttribute("href") }
          : undefined,
      });
    };

    const textos = new Map<EventTarget, ReturnType<typeof setTimeout>>();
    const alTexto = (event: Event) => {
      const campo = event.target;
      if (
        !(
          campo instanceof HTMLInputElement ||
          campo instanceof HTMLTextAreaElement ||
          campo instanceof HTMLSelectElement
        ) ||
        omitido(campo) ||
        esSecreto(campo)
      ) {
        return;
      }
      if (campo instanceof HTMLSelectElement && event.type !== "change") return;
      if (!(campo instanceof HTMLSelectElement) && event.type === "change") return;
      const previo = textos.get(campo);
      if (previo) clearTimeout(previo);
      textos.set(
        campo,
        setTimeout(() => {
          textos.delete(campo);
          const nombre =
            campo.getAttribute("aria-label") ||
            campo.name ||
            campo.id ||
            campo.tagName.toLowerCase();
          const valor =
            campo instanceof HTMLInputElement && campo.type === "file"
              ? [...(campo.files ?? [])]
                  .map((archivo) => `[archivo ${archivo.name}]`)
                  .join(", ")
              : campo.value.slice(0, 1500);
          encolar({
            tipo: "texto",
            ruta: rutaActual(),
            etiqueta: nombre,
            detalle: { campo: nombre, valor },
          });
        }, 600),
      );
    };

    const alSalir = () => {
      void vaciar();
    };

    document.addEventListener("click", alClic, true);
    document.addEventListener("input", alTexto, true);
    document.addEventListener("change", alTexto, true);
    window.addEventListener("pagehide", alSalir);

    return () => {
      window.fetch = original;
      document.removeEventListener("click", alClic, true);
      document.removeEventListener("input", alTexto, true);
      document.removeEventListener("change", alTexto, true);
      window.removeEventListener("pagehide", alSalir);
      for (const timer of textos.values()) clearTimeout(timer);
    };
  }, []);

  return null;
}
