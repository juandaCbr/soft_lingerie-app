<!-- L5. Instalar y operar Soft Lingerie con Next.js, Supabase y PM2. Mantener secretos y respaldos fuera de Git. -->
# Soft Lingerie

Tienda de lencería de Valledupar con catálogo, carrito, DaviPay Smart Checkout, rastreo y panel administrativo. Next.js 16, React 19, TypeScript y Supabase. Precios en COP.

[Pagos y pruebas](docs/payments/README.md) · [Mantenimiento](docs/modo-mantenimiento.md) · [Estado de la migración](docs/payments/migration-progress.md) · [Mejoras propuestas](recomendations.md)

## Desarrollo local

Usa Node 22 y npm. Desde la raíz del repositorio, instala las dependencias con `npm ci`. Si todavía no tienes `.env`, crea una copia de [la plantilla](.env_example) con `Copy-Item .env_example .env` en PowerShell o `cp .env_example .env` en Linux.

| Configuración | Uso |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Proyecto de desarrollo. Configura también las URL de retorno en Supabase Auth. |
| `SUPABASE_SERVICE_ROLE_KEY`, `CHECKOUT_SESSION_SECRET` | Solo servidor. Usa un secreto estable de 32 bytes aleatorios en hexadecimal para firmar pedidos. |
| `NEXT_PUBLIC_SITE_URL`, `UPLOAD_DIR` | Origen del sitio y directorio de imágenes con permisos de escritura. En local puedes usar `./uploads`. |
| `DAVIPAY_*`, `PAYMENT_PROVIDER` | La plantilla bloquea cobros. Para probar sin dinero real sigue la [guía del simulador](docs/payments/README.md#pruebas-locales). |
| `NTFY_*`, `PUSHOVER_*` | Avisos de venta y revisión. ntfy es el canal principal y Pushover el respaldo. |

Ejecuta `npm run dev` y abre [localhost:3000](http://localhost:3000). Comprueba primero el proyecto de Supabase. El servidor local y la compilación pueden acceder a la base configurada incluso con los pagos bloqueados. Nunca subas `.env` a Git.

## Despliegue

En Contabo hay **un único script**, `~/htdocs/deploy.sh`, fuera del repositorio. Tras publicar los cambios aprobados en `main`, entra como `soft-lingerie` y ejecuta con autorización

```bash
cd ~/htdocs
./deploy.sh
```

El script compara `main` con GitHub. Si hay cambios, compila un clon, conserva `.env` y `uploads`, activa la nueva versión y comprueba ambos procesos de PM2. Si falla la activación, intenta restaurar la versión anterior. Los cambios SQL se gestionan por separado.

Para comprobar la versión instalada y el estado de los procesos

```bash
cd ~/htdocs/soft-lingerie.com
git status -sb
git log -1 --oneline
npx pm2 list
```

Deben estar en línea `soft-lingerie` y `soft-lingerie-davipay`. Si falla una confirmación, consulta [la cola](docs/payments/cola-davipay.md). Conserva los respaldos privados en `~/htdocs/soft-backup-*` y vigila el espacio libre. No repitas los instaladores de la migración ni el piloto.

## Imágenes

Las fotos nuevas se guardan en disco. Supabase conserva las referencias en `productos.imagenes_locales`. En el VPS usa la ruta absoluta configurada en `UPLOAD_DIR`. Si falla el alta, revisa el borrador oculto antes de publicarlo.

- El navegador reduce las fotos y el servidor genera WebP con Sharp. Por defecto admite 8 fotos por petición, 20 MB en total, 5 MB por archivo y 40 megapíxeles por foto. El navegador admite originales de hasta 100 MB.
- El límite por usuario es de 20 subidas y 120 operaciones por minuto. Un error `429` indica cuándo reintentar. Ante `507`, revisa las cuotas de 2 GB en total, 20 MB por producto y 512 MB libres en disco. No se borran imágenes automáticamente.
- Ajusta `IMAGE_*` en el servidor y reinicia la aplicación con autorización. Los límites en memoria son por proceso. Revisa también los ejemplos de nginx para [imágenes](scripts/nginx-image-api.conf.example) y [pagos](scripts/nginx-payment-api.conf.example). Valida con `nginx -t` antes de recargar.

Los scripts `npm run lint` y `npm run test:images` comprueban el código y las imágenes. Para compilar y servir la versión de producción se usan `npm run build` y `npm run start`.

Proyecto privado de Juan David Cabrera Gutierrez.
