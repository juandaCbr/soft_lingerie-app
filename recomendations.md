<!-- L5. Propuestas de catálogo y tienda en Next.js. Validar prioridades con datos antes de implementar. -->
# Mejoras propuestas

Estas prioridades orientan la planificación. Antes de empezar, comprueba qué sigue pendiente en la versión actual y acuerda el alcance.

## P0 · Rendimiento y SEO

1. **Imagen principal de inicio.** Medir el LCP y optimizar tamaño, prioridad y calidad sin desplazar el contenido durante la carga.
2. **Variantes por grupo.** Decidir si cada color merece contenido y URL propios. Si representan el mismo producto, consolidar la URL canónica y revisar redirecciones.

## P1 · Compra y descubrimiento

3. Crear páginas de categoría indexables con contenido propio.
4. Mantener visible «Añadir al carrito» en móvil sin tapar la selección de talla.
5. Mostrar filtros activos y permitir quitarlos individualmente o todos a la vez.
6. Revisar el autocompletado de contacto y envío en navegadores móviles.
7. Alinear robots, sitemap y URL canónicas con la estrategia de variantes.
8. Describir producto, color y vista en los textos alternativos de las fotos.
9. Incorporar zoom y gestos táctiles a la galería con controles accesibles.

## P2 · Según uso y crecimiento

10. Paginar desde el servidor si el volumen del catálogo afecta la descarga, memoria o filtrado. La carga visual progresiva por sí sola no reduce la consulta.
11. Facilitar la consulta del total y el resumen de pedido al desplazarse en móvil.
12. Mostrar la ruta de navegación en pantalla y mantenerla coherente con el marcado estructurado.
13. Indicar el avance entre envío y pago.
14. Revisar las imágenes secundarias y el uso de `next/image`.
15. Mostrar avisos de pocas unidades solo con inventario real de la talla elegida.
16. Evaluar contenido editorial si hay responsables y un calendario de publicación.

## P3 · Requieren validación previa

17. Probar navegación inferior móvil con analítica y pruebas de uso.
18. Evaluar una PWA sin almacenar en caché operaciones de pago ni datos privados.
19. Añadir reseñas y `AggregateRating` cuando existan opiniones reales y moderación.
20. Evaluar `hreflang` al incorporar otros idiomas o mercados.
21. Comprobar Brotli, HTTP/2 y HTTP/3 en el servidor o CDN antes de cambiar la configuración.
22. Evaluar carga de datos en servidor para páginas administrativas.
23. Dividir `colombia.ts` si el tamaño del paquete lo justifica.
