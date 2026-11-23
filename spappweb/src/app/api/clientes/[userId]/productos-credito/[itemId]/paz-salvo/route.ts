import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth/session";
import { generatePazSalvoProductoCreditoPdf } from "@/lib/pipeline/producto-credito-paz-salvo-generate";

export const maxDuration = 30;

export async function GET(
  _request: Request,
  context: {
    params: Promise<{ userId: string; itemId: string }>;
  },
) {
  try {
    await requireAdminSession();
    const { userId: rawUser, itemId } = await context.params;
    const userId = Number(rawUser);
    if (!Number.isInteger(userId) || userId <= 0) {
      return NextResponse.json({ error: "Cliente inválido." }, { status: 400 });
    }
    if (!itemId?.trim()) {
      return NextResponse.json(
        { error: "Producto inválido." },
        { status: 400 },
      );
    }

    const { buffer, filename } = await generatePazSalvoProductoCreditoPdf(
      userId,
      itemId.trim(),
    );
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "No se pudo generar el paz y salvo.";
    const status = message === "No autorizado" ? 401 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
