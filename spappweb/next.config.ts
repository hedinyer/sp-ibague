import path from "node:path";
import type { NextConfig } from "next";

const allowedDevOrigins = (process.env.ALLOWED_DEV_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  // El git root está en el padre (SPsolucionesBGA). Sin turbopack.root,
  // el dev con turbo arma mal las rutas. No pongas outputFileTracingRoot:
  // Vercel busca .next en /vercel/path0 (el padre) y el deploy falla con ENOENT.
  turbopack: {
    root: path.join(__dirname),
  },
  ...(allowedDevOrigins.length > 0 ? { allowedDevOrigins } : {}),
  env: {
    ...(process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? {
          NEXT_PUBLIC_VERCEL_PROJECT_PRODUCTION_URL:
            process.env.VERCEL_PROJECT_PRODUCTION_URL,
        }
      : {}),
    ...(process.env.VERCEL_URL
      ? { NEXT_PUBLIC_VERCEL_URL: process.env.VERCEL_URL }
      : {}),
  },
  reactCompiler: true,
  serverExternalPackages: ["sharp"],
  experimental: {
    viewTransition: true,
    // prefetch={true} en la barra usa el TTL estático. 30s, no 5 min:
    // stock y caja no pueden quedar viejos entre secciones.
    staleTimes: {
      dynamic: 30,
      static: 30,
    },
    serverActions: {
      // Fotos de cámara móvil pueden superar 1 MB (límite por defecto de Next.js)
      bodySizeLimit: "15mb",
    },
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.supabase.co",
        pathname: "/storage/v1/object/public/**",
      },
    ],
  },
};

export default nextConfig;
