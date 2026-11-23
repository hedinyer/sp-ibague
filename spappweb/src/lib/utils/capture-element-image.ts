const COLOR_PROPS = [
  "color",
  "backgroundColor",
  "borderTopColor",
  "borderRightColor",
  "borderBottomColor",
  "borderLeftColor",
  "outlineColor",
] as const;

function camelToKebab(value: string): string {
  return value.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function applyComputedColors(source: Element, clone: Element) {
  if (!(source instanceof HTMLElement) || !(clone instanceof HTMLElement)) {
    return;
  }

  const computed = window.getComputedStyle(source);
  for (const prop of COLOR_PROPS) {
    const value = computed[prop];
    if (!value || value === "transparent" || value === "rgba(0, 0, 0, 0)") {
      continue;
    }
    clone.style.setProperty(camelToKebab(prop), value);
  }

  const sourceChildren = Array.from(source.children);
  const cloneChildren = Array.from(clone.children);
  sourceChildren.forEach((child, index) => {
    const cloneChild = cloneChildren[index];
    if (cloneChild) applyComputedColors(child, cloneChild);
  });
}

function expandScrollables(root: HTMLElement) {
  root.style.overflow = "visible";
  root.style.maxHeight = "none";
  root.querySelectorAll<HTMLElement>("*").forEach((node) => {
    const style = node.style;
    if (!style) return;
    const computed = window.getComputedStyle(node);
    if (
      computed.overflow === "auto" ||
      computed.overflow === "scroll" ||
      computed.overflowY === "auto" ||
      computed.overflowY === "scroll" ||
      computed.maxHeight !== "none"
    ) {
      style.overflow = "visible";
      style.overflowY = "visible";
      style.maxHeight = "none";
    }
  });
}

export async function captureElementAsPng(
  element: HTMLElement,
  options?: {
    hideSelector?: string;
    showSelector?: string;
  },
): Promise<Blob> {
  const { default: html2canvas } = await import("html2canvas-pro");
  const canvas = await html2canvas(element, {
    backgroundColor: "#ffffff",
    scale: 2,
    useCORS: true,
    logging: false,
    onclone: (_doc, clonedElement) => {
      expandScrollables(clonedElement);

      if (options?.hideSelector) {
        clonedElement.querySelectorAll(options.hideSelector).forEach((node) => {
          (node as HTMLElement).style.display = "none";
        });
      }

      if (options?.showSelector) {
        clonedElement.querySelectorAll(options.showSelector).forEach((node) => {
          const el = node as HTMLElement;
          el.style.display = "block";
        });
      }

      clonedElement
        .querySelectorAll<HTMLElement>("[data-export-force-show]")
        .forEach((node) => {
          node.style.display = "block";
          node.style.maxHeight = "none";
          node.style.overflow = "visible";
        });

      applyComputedColors(element, clonedElement);
    },
  });

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("No se pudo generar la imagen."));
          return;
        }
        resolve(blob);
      },
      "image/png",
      1,
    );
  });
}

export async function copyImageBlobToClipboard(blob: Blob): Promise<void> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    throw new Error("Tu navegador no permite copiar imágenes al portapapeles.");
  }

  await navigator.clipboard.write([
    new ClipboardItem({
      "image/png": blob,
    }),
  ]);
}

export function downloadImageBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
