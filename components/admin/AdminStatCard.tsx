/**
 * Fase 7. Tarjeta presentacional para métricas del panel administrativo.
 * Depende solo de props e iconos Lucide; no consulta Supabase ni formatea valores.
 * Conserva las variantes de tono y de valor para reutilizarla sin lógica de negocio.
 */
import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';

export type AdminStatTone = 'green' | 'blue' | 'purple' | 'amber';

export type AdminStatCardProps = {
  icon: LucideIcon;
  label: string;
  value: ReactNode;
  description: string;
  tone: AdminStatTone;
  valueVariant?: 'metric' | 'text';
};

// Clases completas para que Tailwind las detecte al compilar.
const toneStyles: Record<AdminStatTone, string> = {
  green: 'bg-green-50 text-green-600',
  blue: 'bg-blue-50 text-blue-600',
  purple: 'bg-purple-50 text-purple-600',
  amber: 'bg-amber-50 text-amber-600',
};

export function AdminStatCard({
  icon: Icon,
  label,
  value,
  description,
  tone,
  valueVariant = 'metric',
}: AdminStatCardProps) {
  return (
    <div className="bg-white p-6 rounded-4xl shadow-sm border border-ink/20">
      <div className="flex items-center gap-3 mb-3">
        <div className={`p-2 rounded-xl ${toneStyles[tone]}`}>
          <Icon size={20} aria-hidden />
        </div>
        <span className="text-[12px] font-black uppercase tracking-widest opacity-40">
          {label}
        </span>
      </div>
      <p className={valueVariant === 'text' ? 'text-sm font-black truncate uppercase' : 'text-2xl font-black'}>
        {value}
      </p>
      <p className="text-[12px] mt-1 opacity-50">{description}</p>
    </div>
  );
}
