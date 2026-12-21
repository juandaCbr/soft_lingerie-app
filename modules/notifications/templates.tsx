// Tras fase 7. Numeración visible de pedidos en Supabase. Conservar referencias de pago e historial.
// Fase 7.5 y saludo. React Email usa la instantánea del evento, incluido el nombre del cliente.
// Validar la URL sin consultar el catálogo ni exponer guías locales.
/* eslint-disable @next/next/no-img-element -- Los clientes de correo requieren imágenes HTML con URL absoluta. */
import React from 'react';
import { render, toPlainText } from '@react-email/render';
import { contactWhatsAppHref } from '@/app/lib/contacto';
import { getProductoImage } from '@/app/lib/image-helper';
import { enlaceRastreo } from '@/modules/transportadoras/catalogo';
import type { Job, Render } from './processor';

const site = 'https://soft-lingerie.com';
const plum = '#4a1d44';
// Equivale a bg-cream de app/globals.css. El correo necesita el color en línea.
const cream = '#fff7ff';
const serif = '"Playfair Display", Georgia, serif';
const currency = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 });
const money = (amount: number) => '$' + currency.format(amount) + ' COP';

type Fields = Record<string, unknown>;
function field(data: Fields, key: string) {
  const value = data[key];
  if (typeof value !== 'string' || !value.trim()) throw Error('Falta campo de correo: ' + key);
  return value.trim();
}
function amount(data: Fields, key: string) {
  const value = data[key];
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0)
    throw Error('Importe inválido');
  return value;
}

// Saludo con el primer nombre de la instantánea. Si falta o no es válido, se omite sin bloquear el envío.
function nombreSaludo(data: Fields) {
  const value = data.cliente;
  if (typeof value !== 'string') return null;
  const first = value.normalize('NFC').replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim().split(/\s+/)[0] ?? '';
  // Omitir datos de contacto, etiquetas y valores que no parezcan un nombre.
  if (!/^\p{L}[\p{L}\p{M}]*(?:[-'’‐‑]\p{L}[\p{L}\p{M}]*)*$/u.test(first)) return null;
  const corto = Array.from(first).slice(0, 40).join('');
  // El checkout guarda mayúsculas sostenidas. Respetar las mayúsculas internas de nombres históricos.
  if (corto !== corto.toLocaleUpperCase('es-CO') && corto !== corto.toLocaleLowerCase('es-CO')) return corto;
  return corto.toLocaleLowerCase('es-CO').replace(/(^|[-'’‐‑])\p{L}/gu, inicio => inicio.toLocaleUpperCase('es-CO'));
}

// No cargar recursos externos ni incluir imágenes en el cuerpo del mensaje.
function thumbnail(path: unknown) {
  if (typeof path === 'string' && /^\/uploads\/productos\/[\w-]+\/[\w.-]+\.webp$/i.test(path)) {
    return (
      site + getProductoImage({ imagenes_locales: [{ thumb: path, detail: path }] }, 0, 'thumb')
    );
  }
  return site + '/images/placeholder.webp';
}

function Purchase({ data }: { data: Fields }) {
  const items: unknown = data.productos;
  if (!Array.isArray(items) || !items.length) throw Error('Compra sin productos');
  return (
    <>
      <p>Recibimos tu pago. Te avisaremos cuando tu pedido esté en camino.</p>
      <table role="presentation" width="100%" cellSpacing="0" style={{ tableLayout: 'fixed' }}>
        <tbody>
          {items.map((item: unknown, index) => {
            if (!item || typeof item !== 'object' || Array.isArray(item))
              throw Error('Producto inválido');
            const product = item as Fields;
            const quantity = amount(product, 'cantidad');
            if (!quantity) throw Error('Cantidad inválida');
            const price = amount(product, 'precio_unitario');
            return (
              <tr key={index}>
                <td width="64" style={{ padding: '14px 0', borderTop: '1px solid #eee2e4' }}>
                  <img
                    src={thumbnail(product.thumb)}
                    alt=""
                    width="48"
                    height="60"
                    style={{ display: 'block', borderRadius: 6, objectFit: 'cover' }}
                  />
                </td>
                <td style={{ padding: '14px 0', borderTop: '1px solid #eee2e4' }}>
                  <strong>{field(product, 'nombre')}</strong>
                  <br />
                  Talla {field(product, 'talla')} · {field(product, 'color')}
                  <br />
                  {quantity} × {money(price)} = {money(quantity * price)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div style={{ backgroundColor: cream, padding: 16, borderRadius: 8 }}>
        Envío · {money(amount(data, 'envio'))}
        <br />
        <strong>Total pagado · {money(amount(data, 'total'))}</strong>
      </div>
      <p>
        <strong>Dirección de entrega:</strong>
        <br />
        {field(data, 'direccion')}
      </p>
    </>
  );
}

function content({ plantilla, datos }: Job) {
  switch (plantilla) {
    case 'compra_v1':
      return { title: 'Tu compra está confirmada', body: <Purchase data={datos} /> };
    case 'despacho_nacional_v1': {
      const guia = field(datos, 'guia');
      if (/^DOMICILIO-/i.test(guia)) throw Error('Guía interna en despacho nacional');
      return {
        title: 'Tu pedido está en camino',
        body: (
          <>
            <p>
              Entregamos tu paquete a <strong>{field(datos, 'transportadora')}</strong>.
            </p>
            <div
              style={{ backgroundColor: cream, borderRadius: 12, padding: 16, textAlign: 'center' }}
            >
              Número de guía
              <br />
              <strong
                style={{ fontSize: 20, color: plum, userSelect: 'all', wordBreak: 'break-all' }}
              >
                {guia}
              </strong>
            </div>
            <p>
              Selecciona y copia la guía. Abre la página de la transportadora y pégala en el campo
              de rastreo.
            </p>
          </>
        ),
      };
    }
    case 'despacho_local_v1':
      return {
        title: 'Tu pedido salió a domicilio',
        body: (
          <p>
            El domiciliario ya va en camino en Valledupar. Mantén tu teléfono a la mano para
            coordinar la entrega.
          </p>
        ),
      };
    case 'entrega_v1':
      return {
        title: 'Gracias por elegirnos',
        body: (
          <>
            <p>Tu pedido figura como entregado. Esperamos que disfrutes cada prenda.</p>
            <p>
              <strong>Para cuidar tus prendas</strong>
              <br />
              Te recomendamos lavar tus prendas a mano con agua fría y jabón suave. Evita
              retorcerlas y déjalas secar a la sombra.
            </p>
            <p>Si aún no recibes el paquete o necesitas ayuda, escríbenos por WhatsApp.</p>
          </>
        ),
      };
    default:
      throw Error('Plantilla desconocida');
  }
}

export const renderNotification: Render = async (job) => {
  const reference = field(job.datos, 'referencia');
  const nombre = nombreSaludo(job.datos);
  const national = job.plantilla === 'despacho_nacional_v1';
  const tracking = national
    ? enlaceRastreo(job.datos.url_rastreo)
    : site + '/rastreo?ref=' + encodeURIComponent(reference);
  const { title, body } = content(job);
  const html = await render(
    <html lang="es-CO">
      <head>
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>{job.asunto}</title>
        <style>
          {
            '@media(max-width:480px){.card{padding:22px 18px!important}h1{font-size:26px!important}}'
          }
        </style>
      </head>
      <body
        style={{
          margin: 0,
          backgroundColor: cream,
          color: '#412d38',
          fontFamily: 'Inter, Arial, sans-serif',
          fontSize: 16,
          lineHeight: 1.55,
        }}
      >
        <table
          role="presentation"
          width="100%"
          cellSpacing="0"
          cellPadding="0"
          style={{ backgroundColor: cream }}
        >
          <tbody>
            <tr>
              <td align="center" style={{ padding: '24px 10px' }}>
                <table
                  role="presentation"
                  width="100%"
                  cellSpacing="0"
                  cellPadding="0"
                  style={{
                    maxWidth: 600,
                    tableLayout: 'fixed',
                    backgroundColor: '#ffffff',
                    borderRadius: 14,
                  }}
                >
                  <tbody>
                    <tr>
                      <td
                        className="card"
                        align="left"
                        style={{
                          padding: '32px 40px',
                          overflowWrap: 'anywhere',
                          wordBreak: 'break-word',
                        }}
                      >
                        <div style={{ textAlign: 'center' }}>
                          <img
                            src={site + '/logo.jpg'}
                            alt="Soft Lingerie"
                            width="84"
                            height="84"
                          />
                          <h1
                            style={{
                              margin: '12px 0',
                              fontFamily: serif,
                              fontSize: 32,
                              lineHeight: 1.2,
                              color: plum,
                            }}
                          >
                            {title}
                          </h1>
                          <p style={{ fontSize: 14, color: '#745464' }}>Pedido {typeof job.datos.numero_pedido === 'number' ? '#' + job.datos.numero_pedido : reference}</p>
                        </div>
                        {nombre && (
                          <p style={{ margin: '0 0 18px', fontSize: 18, fontWeight: 700, color: plum }}>
                            Hola, {nombre}
                          </p>
                        )}
                        {body}
                        {tracking && (
                          <p style={{ textAlign: 'center', margin: '26px 0' }}>
                            <a
                              href={tracking}
                              style={{
                                display: 'inline-block',
                                padding: '12px 24px',
                                backgroundColor: plum,
                                borderRadius: 24,
                                color: '#ffffff',
                                textDecoration: 'none',
                                fontWeight: 600,
                              }}
                            >
                              {national ? 'Rastrear mi envío' : 'Consultar mi pedido'}
                            </a>
                          </p>
                        )}
                        <div
                          style={{
                            textAlign: 'center',
                            borderTop: '1px solid #eee2e4',
                            paddingTop: 18,
                            fontSize: 14,
                          }}
                        >
                          <strong style={{ fontFamily: serif, color: plum }}>Soft Lingerie</strong>
                          <br />
                          <a href={contactWhatsAppHref()} style={{ color: plum }}>
                            Habla con nosotros por WhatsApp
                          </a>
                        </div>
                      </td>
                    </tr>
                  </tbody>
                </table>
              </td>
            </tr>
          </tbody>
        </table>
      </body>
    </html>,
  );
  return { html, text: toPlainText(html) };
};
