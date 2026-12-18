<!-- L4. Instalar la tienda con Supabase y Smart Checkout. No publicar secretos ni habilitar cobros locales. -->
# Soft Lingerie App

Tienda en línea construida con Next.js: catálogo, carrito, checkout alojado con DaviPay y panel administrativo.

**Autor:** Juan David Cabrera Gutierrez — [juandacabrera178@gmail.com](mailto:juandacabrera178@gmail.com)

## Requisitos

- [Node.js](https://nodejs.org/) 20 o superior (recomendado)
- npm (incluido con Node)
- Cuenta [Supabase](https://supabase.com/) y proyecto configurado
- Cuenta DaviPay para el checkout alojado. La plantilla inicia con los pagos bloqueados.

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

3. Abre `.env` y sustituye cada valor placeholder por tus credenciales reales (Supabase y servicios que vayas a usar). Las variables están comentadas en `.env_example` para orientarte.

4. En el panel de Supabase, en **Authentication → URL Configuration**, añade la URL de tu app (por ejemplo `http://localhost:3000` y la de producción) en **Redirect URLs** si usas recuperación de contraseña o registro desde checkout.

## Variables de entorno (resumen)

| Variable | Uso |
|----------|-----|
| `NEXT_PUBLIC_SUPABASE_URL` | URL del proyecto Supabase |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Clave anónima (cliente) |
| `SUPABASE_SERVICE_ROLE_KEY` | Clave de servicio (solo servidor: APIs checkout, admin) |
| `PAYMENT_PROVIDER`, `DAVIPAY_PAYMENT_MODE` | Selector y ambiente de pago. Mantén los valores de la plantilla hasta configurar el entorno. |
| `CHECKOUT_SESSION_SECRET` | Secreto aleatorio y estable de 32 bytes en hexadecimal, solo en servidor. |
| `DAVIPAY_PUBLIC_KEY`, `DAVIPAY_PRIVATE_KEY`, `DAVIPAY_CUSTOMER_ID`, `DAVIPAY_P_KEY` | Credenciales de Smart Checkout, solo en servidor. |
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

## Protección de las APIs de imágenes

Además de validar sesión y perfil admin, el servidor permite por defecto 8 fotos y
20 MB de cuerpo multipart por petición, 5 MB por archivo y 40 megapíxeles por foto.
Los formularios consultan esos límites y preparan las fotos antes de guardar el producto.
El tamaño original se controla con `IMAGE_UPLOAD_MAX_ORIGINAL_MB` (100 MB por defecto)
y los formularios reducen sus dimensiones y calidad;
el original no se envía al servidor. El navegador debe poder leer el formato de la foto.
Si el navegador no puede convertir una imagen, muestran el nombre y el motivo sin enviar
el original silenciosamente. El límite individual puede ajustarse con
`IMAGE_UPLOAD_MAX_FILE_MB` (por defecto 5); aumentar `IMAGE_UPLOAD_MAX_MB` solo cambia
el total de la solicitud. El límite de Nginx también debe permitir el total elegido.
La página consulta estos límites al servidor: una vez desplegado el código, cambiar
el `.env` y reiniciar la aplicación actualiza los límites sin recompilar el navegador.
Solo procesa el primer fotograma y convierte a WebP con un tiempo máximo por operación.
Limita a 20 subidas y 120 operaciones por minuto por usuario, responde `429` con
`Retry-After` al excederlos y admite una subida simultánea por proceso.

Antes de guardar comprueba el uso físico de `UPLOAD_DIR/productos` (incluidos archivos
huérfanos): máximo 2 GB en total y 20 MB por producto, conservando 512 MB libres en el
volumen. Al alcanzar una cuota responde `507`; no elimina fotos automáticamente.
Todos estos valores se pueden ajustar con las variables `IMAGE_*` de `.env_example`.
No hace falta modificar el `.env` existente para activar los valores por defecto.

El límite de frecuencia vive en memoria y se reinicia con el proceso. Para varios
workers o instancias, usar además límites compartidos en el proxy y cuotas del sistema
de archivos: la comprobación de espacio de la app no es una reserva atómica entre procesos.
El ejemplo `scripts/nginx-image-api.conf.example` frena peticiones por IP y tamaño
antes de Next.js. Hay que adaptarlo al VPS y validarlo con `nginx -t`; no se instala solo.

Los registros de subida y limpieza incluyen usuario, producto y cantidad, nunca tokens.
Los errores HTTP no revelan rutas físicas. Esto no sustituye habilitar MFA para admins
ni comprobar en Supabase que las políticas/grants impidan cambiar `perfiles.es_admin`
desde un cliente y escribir productos sin autorización. No se modifican políticas
de la base de datos ni la configuración de cuentas al desplegar estos cambios.

Referencias: [límites de subida de OWASP](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html),
[límites de entrada de Sharp](https://sharp.pixelplumbing.com/api-constructor/)
y [limitación de peticiones en Nginx](https://nginx.org/en/docs/http/ngx_http_limit_req_module.html).

## Scripts

```bash
npm run dev    # Servidor de desarrollo → http://localhost:3000
npm run build  # Compilación de producción
npm run start  # Ejecutar build en producción
npm run lint   # ESLint
npm run test:images # Regresión de imágenes: disco temporal, sin red ni base de datos real
```

## Despliegue

En Contabo, tras publicar en `main`, ejecuta `~/htdocs/deploy.sh` como usuario de la tienda. El archivo reside fuera del repositorio. Compila un clon y gestiona la aplicación y el lector de confirmaciones de PM2. Las migraciones SQL se revisan por separado.

Consulta la [guía de pagos](docs/payments/README.md) y el [estado del despliegue](docs/payments/migration-progress.md) antes de cambiar el ambiente o el mantenimiento.

## Licencia

Privado / según el repositorio.
