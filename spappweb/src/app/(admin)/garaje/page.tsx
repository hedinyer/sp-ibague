import { redirect } from "next/navigation";

/** El inventario vive en Motos (`/recogidas`). */
export default function GarajePage() {
  redirect("/recogidas");
}
