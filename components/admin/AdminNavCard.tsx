/**
 * Fase 7. Tarjeta de navegación reutilizable para los accesos del panel administrativo.
 * Depende de next/link, iconos Lucide y props tipadas; conserva las variantes grande, compacta y destacada.
 * No contiene lógica de negocio ni acceso a datos.
 */
import Link from 'next/link';
import { ArrowRight, type LucideIcon } from 'lucide-react';

export type AdminNavCardSize = 'large' | 'compact';
export type AdminNavCardVariant = 'default' | 'featured';

export type AdminNavCardProps = {
  href: string;
  icon: LucideIcon;
  title: string;
  description: string;
  size?: AdminNavCardSize;
  variant?: AdminNavCardVariant;
  cta?: string;
  descriptionTone?: 'subtle' | 'regular';
};

const sizeStyles: Record<AdminNavCardSize, {
  root: string;
  icon: string;
  iconSize: number;
  title: string;
  description: string;
}> = {
  large: {
    root: 'p-8',
    icon: 'w-16 h-16 mb-6',
    iconSize: 32,
    title: 'text-xl font-bold mb-2',
    description: 'text-xs',
  },
  compact: {
    root: 'p-6 hover:shadow-md',
    icon: 'w-12 h-12 mb-4',
    iconSize: 24,
    title: 'text-lg font-bold mb-1',
    description: 'text-[13px]',
  },
};

export function AdminNavCard({
  href,
  icon: Icon,
  title,
  description,
  size = 'large',
  variant = 'default',
  cta,
  descriptionTone,
}: AdminNavCardProps) {
  const featured = variant === 'featured';
  const styles = sizeStyles[size];
  const tone = descriptionTone ?? (size === 'large' ? 'regular' : 'subtle');

  const rootClassName = featured
    ? `group bg-ink ${size === 'large' ? 'p-8' : 'p-6'} rounded-4xl transition-all hover:shadow-2xl hover:scale-[1.02] flex flex-col items-center text-center text-white`
    : `group bg-white ${styles.root} rounded-4xl border border-ink/20 hover:border-ink/60 transition-all flex flex-col items-center text-center`;
  const iconClassName = `${styles.icon} rounded-2xl flex items-center justify-center ${featured ? 'bg-white/20 text-white' : 'bg-brand-primary/80 text-ink'} group-hover:scale-110 transition-transform`;
  const descriptionClassName = `${styles.description} ${featured ? 'text-white/60 mb-4' : tone === 'regular' ? 'text-ink/60' : 'text-ink/50'}`;

  return (
    <Link href={href} className={rootClassName}>
      <div className={iconClassName}>
        <Icon size={styles.iconSize} strokeWidth={1.5} aria-hidden />
      </div>
      <h2 className={`${styles.title} ${featured ? '' : 'text-ink'}`.trim()}>{title}</h2>
      <p className={descriptionClassName}>{description}</p>
      {cta && (
        <div className="mt-auto flex items-center gap-2 text-[12px] font-black uppercase tracking-widest opacity-80">
          {cta} <ArrowRight size={12} aria-hidden />
        </div>
      )}
    </Link>
  );
}
