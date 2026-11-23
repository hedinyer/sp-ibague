import { NextResponse } from "next/server";
import { requireAdminSession } from "@/lib/auth/session";
import { generateHistorialPagosPdf } from "@/lib/pipeline/historial-pagos-generate";

export const maxDuration = 60;

export async function GET(
  _request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  try {
    await requireAdminSession();
    const { userId: raw } = await context.params;
    const userId = Number(raw);
    if (!Number.isInteger(userId) || userId <= 0) {
      return NextResponse.json({ error: "Cliente inválido." }, { status: 400 });
    }
    const { buffer, filename } = await generateHistorialPagosPdf(userId);
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "No se pudo generar el informe.";
    const status = message === "No autorizado" ? 401 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
