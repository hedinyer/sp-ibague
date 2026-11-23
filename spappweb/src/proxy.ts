import { NextRequest, NextResponse } from "next/server";
import { getIronSession } from "iron-session";
import {
  hasAdminAccess,
  sessionOptions,
  type SessionData,
} from "@/lib/auth/session";
import {
  hasVisitadorAccess,
  visitadorSessionOptions,
  type VisitadorSessionData,
} from "@/lib/auth/visitador-session";

const adminProtectedPrefixes = [
  "/inbox",
  "/clientes",
  "/crear-cliente",
  "/visitadores",
  "/catalogo",
  "/productos-credito",
  "/inventario",
  "/caja",
  "/venta",
  "/venta-contado",
  "/cotizacion",
  "/garaje",
  "/recogidas",
  "/vendidas",
  "/tarjetas-propiedad",
  "/historial-ventas",
  "/historial-pagos",
  "/solicitudes",
  "/taller",
  "/motos-vendidas",
  "/usuarios",
  "/sin-permiso",
];

const visitadorProtectedPrefixes = [
  "/visitador/mis-visitas",
  "/visitador/visitas",
];

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-pathname", pathname);
  const response = NextResponse.next({
    request: { headers: requestHeaders },
  });

  const needsAdminSession =
    pathname === "/" ||
    pathname === "/login" ||
    adminProtectedPrefixes.some((p) => pathname.startsWith(p));
  const needsVisitadorSession =
    pathname === "/visitador/login" ||
    visitadorProtectedPrefixes.some((p) => pathname.startsWith(p));

  const adminSession = needsAdminSession
    ? await getIronSession<SessionData>(request, response, sessionOptions)
    : null;
  const visitadorSession = needsVisitadorSession
    ? await getIronSession<VisitadorSessionData>(
        request,
        response,
        visitadorSessionOptions,
      )
    : null;

  const isAdminLoggedIn = adminSession ? hasAdminAccess(adminSession) : false;
  const isVisitadorLoggedIn = visitadorSession
    ? hasVisitadorAccess(visitadorSession)
    : false;

  const isAdminProtected = adminProtectedPrefixes.some((p) =>
    pathname.startsWith(p),
  );
  const isVisitadorProtected = visitadorProtectedPrefixes.some((p) =>
    pathname.startsWith(p),
  );

  if (pathname === "/login" && isAdminLoggedIn) {
    return NextResponse.redirect(new URL("/inbox", request.url));
  }

  if (pathname === "/visitador/login" && isVisitadorLoggedIn) {
    return NextResponse.redirect(
      new URL("/visitador/mis-visitas", request.url),
    );
  }

  if (pathname === "/hojadevida/login") {
    return NextResponse.redirect(new URL("/hojadevida", request.url));
  }

  if (pathname === "/") {
    return NextResponse.redirect(
      new URL(isAdminLoggedIn ? "/inbox" : "/login", request.url),
    );
  }

  if (isAdminProtected && !isAdminLoggedIn) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if (isVisitadorProtected && !isVisitadorLoggedIn) {
    return NextResponse.redirect(new URL("/visitador/login", request.url));
  }

  return response;
}

export const config = {
  matcher: [
    "/",
    "/login",
    "/inbox",
    "/inbox/:path*",
    "/clientes",
    "/clientes/:path*",
    "/crear-cliente",
    "/visitadores/:path*",
    "/catalogo/:path*",
    "/productos-credito/:path*",
    "/inventario/:path*",
    "/caja",
    "/caja/:path*",
    "/venta",
    "/venta/:path*",
    "/venta-contado",
    "/venta-contado/:path*",
    "/cotizacion",
    "/cotizacion/:path*",
    "/garaje",
    "/garaje/:path*",
    "/recogidas",
    "/recogidas/:path*",
    "/vendidas",
    "/vendidas/:path*",
    "/tarjetas-propiedad",
    "/tarjetas-propiedad/:path*",
    "/historial-ventas",
    "/historial-ventas/:path*",
    "/historial-pagos",
    "/historial-pagos/:path*",
    "/solicitudes/:path*",
    "/taller",
    "/taller/:path*",
    "/motos-vendidas",
    "/motos-vendidas/:path*",
    "/usuarios",
    "/usuarios/:path*",
    "/sin-permiso",
    "/visitador/login",
    "/visitador/mis-visitas",
    "/visitador/mis-visitas/:path*",
    "/visitador/visitas/:path*",
    "/hojadevida/login",
  ],
};
