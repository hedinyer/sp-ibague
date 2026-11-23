import { NextResponse } from "next/server";
import {
  registrarEventos,
  type EventoEntrante,
} from "@/lib/audit/registrar";

export const runtime = "nodejs";

export async function POST(request: Request) {
  let body: { eventos?: EventoEntrante[] };
  try {
    body = (await request.json()) as { eventos?: EventoEntrante[] };
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
  const eventos = Array.isArray(body.eventos) ? body.eventos : [];
  await registrarEventos(eventos);
  return NextResponse.json({ ok: true });
}
