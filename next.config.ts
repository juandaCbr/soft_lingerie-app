// Fase 5. Next.js usa el renderizador de correo nativo de Node en la API privada. Preservar rutas de imágenes.
import type { NextConfig } from 'next';

/**
 * /uploads/* no vive en public/: lo sirve `app/uploads/[[...path]]/route.ts` leyendo UPLOAD_DIR.
 * next/image con optimización puede pedir la imagen al mismo host; localhost y SITE_URL deben estar permitidos.
 */
const remotePatterns: Array<{
  protocol: 'http' | 'https';
  hostname: string;
  port: string;
  pathname: string;
}> = [
  {
    protocol: 'https',
    hostname: '**.supabase.co',
    port: '',
    pathname: '/storage/v1/object/public/**',
  },
  {
    protocol: 'http',
    hostname: 'localhost',
    port: '3000',
    pathname: '/uploads/**',
  },
  {
    protocol: 'http',
    hostname: '127.0.0.1',
    port: '3000',
    pathname: '/uploads/**',
  },
];

if (process.env.NEXT_PUBLIC_SITE_URL) {
  try {
    const u = new URL(process.env.NEXT_PUBLIC_SITE_URL);
    remotePatterns.push({
      protocol: u.protocol === 'https:' ? 'https' : 'http',
      hostname: u.hostname,
      port: u.port || '',
      pathname: '/uploads/**',
    });
  } catch {
    /* ignore */
  }
}

const nextConfig: NextConfig = {
  serverExternalPackages: ['@react-email/render'],
  // Solo para `npm run dev`: permite abrir el servidor de desarrollo desde el celular en la misma
  // red Wi-Fi (http://<IP-del-PC>:3000). No tiene efecto en el build ni en producción.
  allowedDevOrigins: ['192.168.0.198', '192.168.*.*'],
  images: {
    // AVIF primero (pesa ~20-30 % menos que WebP en las fotos de productos); WebP para navegadores viejos
    formats: ['image/avif', 'image/webp'],
    remotePatterns,
    localPatterns: [
      { pathname: '/images/**', search: '' },
      { pathname: '/uploads/**', search: '' },
      { pathname: '/logo.jpg', search: '' },
    ],
    // Permite SVG en next/image (nuestro placeholder /images/placeholder.svg).
    // La CSP restringe ejecución de scripts dentro del SVG.
    dangerouslyAllowSVG: true,
    contentSecurityPolicy: "default-src 'self'; script-src 'none'; sandbox;",
  },
};

export default nextConfig;
