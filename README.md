# Soft Lingerie App

Tienda en línea construida con Next.js: catálogo, carrito, checkout con Wompi y panel administrativo.

**Autor:** Juan David Cabrera Gutierrez — [juandacabrera178@gmail.com](mailto:juandacabrera178@gmail.com)

## Requisitos

- [Node.js](https://nodejs.org/) 20 o superior (recomendado)
- npm (incluido con Node)
- Cuenta [Supabase](https://supabase.com/) y proyecto configurado
- Cuenta [Wompi](https://wompi.co/) para pagos (claves de prueba o producción)

## Instalación

1. Clona el repositorio e instala dependencias:

```bash
git clone <url-del-repositorio>
cd soft_lingerie-app
npm install
```

2. Crea el archivo de entorno a partir del ejemplo:

**Windows (PowerShell)**

```powershell
Copy-Item .env_example .env
```

**macOS / Linux**

```bash
cp .env_example .env
```

3. Abre `.env` y sustituye cada valor placeholder por tus credenciales reales (Supabase, Wompi, etc.). Las variables están comentadas en `.env_example` para orientarte.

4. En el panel de Supabase, en **Authentication → URL Configuration**, añade la URL de tu app (por ejemplo `http://localhost:3000` y la de producción) en **Redirect URLs** si usas recuperación de contraseña o registro desde checkout.

## Variables de entorno (resumen)

| Variable | Uso |
|----------|-----|
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clave anónima (cliente) |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave de servicio (solo servidor: APIs checkout, admin) |
| `NEXT_PUBLIC_WOMPI_*`, `WOMPI_*` | Integración de pagos Wompi |
| `PUSHOVER_*` | Notificaciones push al admin (opcional) |
| `NEXT_PUBLIC_SITE_URL` | URL pública del sitio |
| `UPLOAD_DIR` | Ruta local para subidas de imágenes |

Las imágenes se almacenan en el disco del servidor, nunca en Supabase Storage.
En local puede usarse `UPLOAD_DIR=./uploads`; en el VPS configura una ruta absoluta
del sistema de archivos (por ejemplo `/srv/soft-lingerie/uploads`), no una URL HTTP.
El usuario que ejecuta Next.js necesita permisos de lectura y escritura en ese volumen persistente.
Las nuevas fotos quedan bajo `productos/{id}/`; las carpetas antiguas siguen funcionando
y cambiar el nombre de una prenda no mueve sus archivos. Supabase guarda las referencias
`/uploads/...` en `productos.imagenes_locales`.

Si falla el alta, el producto queda oculto como borrador. Revisa sus datos e imágenes
en edición y, una vez completo, actívalo desde la lista de productos.

No subas `.env` al repositorio; solo `.env_example` sirve como plantilla.

## Scripts

```bash
npm run dev    # Servidor de desarrollo → http://localhost:3000
npm run build  # Compilación de producción
npm run start  # Ejecutar build en producción
npm run lint   # ESLint
npm run test:images # Regresión de imágenes: disco temporal, sin red ni base de datos real
```

## Despliegue

Genera un build con `npm run build`, configura las mismas variables de entorno en tu servidor (VPS, hosting, etc.) y asegúrate de que `NEXT_PUBLIC_SITE_URL` apunte al dominio público (por ejemplo `https://tu-dominio.com`).

## Licencia

Privado / según el repositorio.
