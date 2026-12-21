// Fase 7.3. Accesos del panel Next.js, incluidos correos y transportadoras. Cada API valida el perfil administrativo.
// Las tarjetas presentacionales viven en AdminStatCard y AdminNavCard; este archivo conserva datos y navegación.
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { supabase } from '@/app/lib/supabase';
import { MaintenanceControl } from '@/components/admin/MaintenanceControl';
import { AdminStatCard, type AdminStatCardProps } from '@/components/admin/AdminStatCard';
import { AdminNavCard, type AdminNavCardProps } from '@/components/admin/AdminNavCard';
import {
  PlusCircle,
  ShoppingBag,
  Mail,
  Truck,
  PackageOpen,
  BarChart3,
  TrendingUp,
  DollarSign,
  Award,
  Calendar,
  Palette,
} from 'lucide-react';

// Interfaz para el mapeo de registros de ventas desde Supabase
interface Venta {
  id: string;
  fecha: string;
  monto_total: number;
  estado_pago: string;
  detalle_compra: { nombre?: string; quantity?: number }[];
}

const accesosPrincipales: AdminNavCardProps[] = [
  {
    href: '/admin/productos/nuevo',
    icon: PlusCircle,
    title: 'Nuevo Producto',
    description: 'Sube fotos y precios al catalogo.',
  },
  {
    href: '/admin/pedidos',
    icon: ShoppingBag,
    title: 'Ventas Reales',
    description: 'Gestiona pedidos en tiempo real.',
  },
  {
    href: '/admin/productos',
    icon: PackageOpen,
    title: 'Inventario',
    description: 'Edita stock y visibilidad de prendas.',
  },
  {
    href: '/admin/estadisticas',
    icon: BarChart3,
    title: 'Análisis',
    description: 'Graficas de rendimiento y crecimiento.',
    variant: 'featured',
    cta: 'Ver Reportes',
  },
];

const accesosAjustes: AdminNavCardProps[] = [
  {
    href: '/admin/colores',
    icon: Palette,
    title: 'Colores',
    description: 'Crea y gestiona la paleta de colores.',
    size: 'compact',
  },
  {
    href: '/admin/notificaciones',
    icon: Mail,
    title: 'Correos de pedidos',
    description: 'Consulta envíos, cuota y plantillas.',
    size: 'compact',
  },
  {
    href: '/admin/transportadoras',
    icon: Truck,
    title: 'Transportadoras',
    description: 'Gestiona empresas y links de rastreo.',
    size: 'compact',
    descriptionTone: 'regular',
  },
];

export default function AdminDashboard() {
  const [stats, setStats] = useState({
    totalSemana: 0,
    totalMes: 0,
    totalPedidos: 0,
    ticketPromedio: 0,
    productoEstrella: 'Cargando...',
    ventasHoy: 0,
  });

  useEffect(() => {
    async function obtenerYCalcularEstadisticas() {
      try {
        // Consulta exclusiva de transacciones aprobadas para integridad de metricas
        const { data: ventas, error } = await supabase
          .from('ventas_realizadas')
          .select('*')
          .eq('estado_pago', 'APROBADO');

        if (error) throw error;

        if (ventas) {
          const ahora = new Date();
          const unaSemanaAtras = new Date();
          unaSemanaAtras.setDate(ahora.getDate() - 7);
          const unMesAtras = new Date();
          unMesAtras.setDate(ahora.getDate() - 30);
          const hoy = new Date();
          hoy.setHours(0, 0, 0, 0);

          let sumaSemana = 0;
          let sumaMes = 0;
          let sumaHoy = 0;
          const conteoProductos: { [key: string]: number } = {};

          ventas.forEach((venta: Venta) => {
            const fechaVenta = new Date(venta.fecha);
            const monto = Number(venta.monto_total);

            if (fechaVenta >= unaSemanaAtras) sumaSemana += monto;
            if (fechaVenta >= unMesAtras) sumaMes += monto;
            if (fechaVenta >= hoy) sumaHoy += monto;

            if (Array.isArray(venta.detalle_compra)) {
              venta.detalle_compra.forEach((item) => {
                const nombre = item.nombre || 'S/N';
                conteoProductos[nombre] = (conteoProductos[nombre] || 0) + (item.quantity || 1);
              });
            }
          });

          const productoMasVendido =
            Object.entries(conteoProductos).sort((a, b) => b[1] - a[1])[0]?.[0] || 'N/A';

          setStats({
            totalSemana: sumaSemana,
            totalMes: sumaMes,
            totalPedidos: ventas.length,
            ticketPromedio:
              ventas.length > 0
                ? sumaMes /
                  (ventas.filter((v: Venta) => new Date(v.fecha) >= unMesAtras).length || 1)
                : 0,
            productoEstrella: productoMasVendido,
            ventasHoy: sumaHoy,
          });
        }
      } catch (error) {
        console.error('Error en el procesamiento de datos:', error);
      }
    }

    obtenerYCalcularEstadisticas();

    // Configuracion de escucha en tiempo real para la tabla ventas_realizadas
    const canalVentas = supabase
      .channel('cambios-dashboard-admin')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ventas_realizadas' }, () => {
        // Se dispara el recalculo ante cualquier cambio en la tabla
        obtenerYCalcularEstadisticas();
      })
      .subscribe();

    return () => {
      supabase.removeChannel(canalVentas);
    };
  }, []);

  const metricas: AdminStatCardProps[] = [
    {
      icon: DollarSign,
      label: 'Ventas (30d)',
      value: `$${stats.totalMes.toLocaleString('es-CO')}`,
      description: 'Ingresos totales brutos del mes.',
      tone: 'green',
    },
    {
      icon: Calendar,
      label: 'Ventas (7d)',
      value: `$${stats.totalSemana.toLocaleString('es-CO')}`,
      description: 'Flujo de caja de la ultima semana.',
      tone: 'blue',
    },
    {
      icon: TrendingUp,
      label: 'Ticket Promedio',
      value: `$${Math.round(stats.ticketPromedio).toLocaleString('es-CO')}`,
      description: 'Gasto medio por cada clienta.',
      tone: 'purple',
    },
    {
      icon: Award,
      label: 'Top Ventas',
      value: stats.productoEstrella,
      description: 'Articulo con mayor rotacion.',
      tone: 'amber',
      valueVariant: 'text',
    },
  ];

  return (
    <div className="min-h-screen bg-cream p-4 md:p-10 text-ink">
      <div className="max-w-6xl mx-auto">
        <header className="mb-10">
          <h1 className="text-3xl md:text-4xl font-black font-display text-ink mb-2 uppercase tracking-tighter">
            Panel de Administración
          </h1>
          <p className="text-ink/70">Bienvenida. Resumen operativo de Soft Lingerie.</p>
        </header>

        {/* Resumen ejecutivo de metricas financieras */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-10">
          {metricas.map((metrica) => (
            <AdminStatCard key={metrica.label} {...metrica} />
          ))}
        </div>

        {/* Grid de navegacion funcional */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
          {accesosPrincipales.map((acceso) => (
            <AdminNavCard key={acceso.href} {...acceso} />
          ))}
        </div>

        {/* Fila de Ajustes de la tienda — espacio para hasta 4 tarjetas en pantallas grandes */}
        <div className="mt-6">
          <p className="text-[12px] font-black uppercase tracking-[0.3em] opacity-25 mb-4 ml-1">
            Ajustes de la Tienda
          </p>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            {accesosAjustes.map((acceso) => (
              <AdminNavCard key={acceso.href} {...acceso} />
            ))}
          </div>
        </div>

        {/* Indicador de ventas del dia actual */}
        <div className="mt-12 p-8 bg-white rounded-[2.5rem] border border-dashed border-ink/20 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-6">
            <div className="w-14 h-14 bg-green-500 rounded-full flex items-center justify-center text-white shadow-lg shadow-green-100">
              <TrendingUp size={28} />
            </div>
            <div>
              <p className="text-[12px] font-black uppercase tracking-widest opacity-40 leading-none mb-1">
                Total de hoy
              </p>
              <p className="text-3xl font-black text-ink">
                ${stats.ventasHoy.toLocaleString('es-CO')}{' '}
                <span className="text-xs opacity-30">COP</span>
              </p>
            </div>
          </div>
          <Link
            href="/admin/pedidos?hoy=1"
            className="px-8 py-4 bg-ink text-white rounded-2xl font-bold text-[12px] uppercase tracking-widest hover:bg-[#5c2454] transition-colors shadow-lg"
          >
            Ver pedidos hoy
          </Link>
        </div>

        <div className="mt-8">
          <MaintenanceControl />
        </div>
      </div>
    </div>
  );
}
