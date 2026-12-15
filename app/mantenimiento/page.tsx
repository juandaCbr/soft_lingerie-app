import type { Metadata } from 'next';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, ArrowUpRight, Heart, Instagram, MapPin, MessageCircle, PackageCheck, Sparkles } from 'lucide-react';
import { CieloRosa } from '@/components/ui/CieloRosa';
import { CONTACT_EMAIL, CONTACT_INSTAGRAM_HANDLE, CONTACT_INSTAGRAM_URL, CONTACT_WHATSAPP_NUMBER } from '@/app/lib/contacto';

export const metadata: Metadata = {
  title: 'Pronto estaremos de vuelta',
  description: 'Seguimos cerca de ti. Recibe asesoría personalizada de Soft Lingerie por WhatsApp mientras renovamos nuestra tienda.',
  robots: { index: false, follow: true },
};

const whatsapp = `https://wa.me/${CONTACT_WHATSAPP_NUMBER}?text=${encodeURIComponent('¡Hola! Vi que la tienda está en actualización y me gustaría recibir asesoría sobre sus prendas.')}`;
const photos = [
  { name: 'Bloom', src: '/images/maintenance/bloom.webp', position: 'lg:left-0 lg:top-[10%] lg:-rotate-[9deg]', tilt: '-rotate-3' },
  { name: 'Atenea', src: '/images/maintenance/atenea.webp', position: 'lg:right-0 lg:top-0 lg:rotate-[8deg]', tilt: 'rotate-3' },
  { name: 'Petal', src: '/images/maintenance/petal.webp', position: 'lg:bottom-0 lg:left-[27%] lg:z-10 lg:-rotate-2', tilt: '-rotate-2' },
];

export default function MaintenancePage() {
  return (
    <div className="bg-cream font-display text-ink">
      <header className="mx-auto flex min-h-20 max-w-7xl items-center justify-between gap-3 px-5 py-4 sm:px-8 md:min-h-24">
        <Link href="/" aria-label="Soft Lingerie, inicio" className="inline-flex shrink-0 items-center gap-3">
          <Image src="/logo.jpg" alt="" width={48} height={48} className="h-10 w-10 rounded-full object-cover ring-1 ring-ink/10 sm:h-12 sm:w-12" />
          <span className="flex flex-col leading-none">
            <span className="text-xl font-extrabold tracking-[-0.05em] sm:text-2xl">SOFT</span>
            <span className="mt-1 font-accent text-[9px] font-semibold uppercase tracking-[0.36em] sm:text-[10px]">Lingerie</span>
          </span>
        </Link>
        <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-semibold shadow-sm ring-1 ring-ink/5 transition-colors hover:bg-brand-accent/50 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ink">
          <MessageCircle size={18} aria-hidden /> <span>Escríbenos</span>
        </a>
      </header>

      <main className="px-2 pb-3 sm:px-3">
        <CieloRosa as="section" variante="pagina" banco="top-[88%]" className="px-5 pb-16 pt-9 sm:px-10 sm:pb-20 sm:pt-12 lg:px-14 lg:py-16 xl:px-20">
          <div className="relative z-10 mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[1.05fr_1fr] lg:gap-10 xl:gap-16">
            <div className="min-w-0 text-center lg:text-left">
              <span className="inline-flex items-center gap-2 rounded-full bg-white/65 px-4 py-2 text-[13px] font-medium ring-1 ring-white/80 sm:text-sm">
                <Sparkles size={15} aria-hidden /> Seguimos cerca de ti
              </span>
              <h1 className="mt-6 text-[clamp(2.75rem,6.8vw,5.6rem)] font-bold leading-[0.98] tracking-[-0.055em]">
                Pronto estaremos<br /><span className="font-accent font-semibold tracking-[-0.055em]">de vuelta.</span>
              </h1>
              <p className="mx-auto mt-6 max-w-md text-base leading-relaxed text-ink/80 lg:mx-0 lg:text-lg">
                Estamos renovando nuestra tienda para brindarte una mejor experiencia de compra.
              </p>
              <p className="mx-auto mt-3 max-w-md text-[15px] leading-relaxed text-ink/75 lg:mx-0 lg:text-base">
                Mientras tanto, seguimos atendiendo por WhatsApp. Escríbenos para consultar disponibilidad, encontrar tu talla ideal o recibir ayuda con tu pedido.
              </p>

              <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="group mt-7 inline-flex min-h-16 w-full items-center justify-center gap-2 rounded-full bg-[#075e54] px-4 py-4 text-[15px] font-bold text-white shadow-xl shadow-[#075e54]/20 ring-4 ring-white/65 transition-[background-color,transform] hover:-translate-y-0.5 hover:bg-[#064e46] focus-visible:outline-2 focus-visible:outline-offset-8 focus-visible:outline-[#075e54] motion-reduce:transform-none sm:w-auto sm:gap-3 sm:px-7 sm:text-base">
                <MessageCircle size={24} strokeWidth={1.8} aria-hidden />
                <span>Hablemos por WhatsApp</span>
                <ArrowUpRight size={20} className="hidden transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 sm:block motion-reduce:transform-none" aria-hidden />
              </a>
              <p className="mt-4 inline-flex items-center justify-center gap-2 text-[13px] text-ink/75 sm:text-sm lg:justify-start">
                <Heart size={14} aria-hidden /> Atención personalizada y discreta
              </p>

              <div className="mx-auto mt-8 flex max-w-md items-start gap-3 rounded-2xl bg-white/70 p-4 text-left ring-1 ring-white/70 lg:mx-0">
                <PackageCheck size={23} strokeWidth={1.6} className="mt-0.5 shrink-0" aria-hidden />
                <div className="min-w-0">
                  <p className="text-sm font-semibold">¿Ya tienes un pedido?</p>
                  <a href={whatsapp} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex min-h-11 items-center gap-2 text-sm text-ink/80 underline decoration-ink/30 underline-offset-4 hover:text-ink">
                    Consulta por WhatsApp <ArrowRight size={15} aria-hidden />
                  </a>
                </div>
              </div>
            </div>

            <div aria-hidden="true" className="relative mx-auto w-full max-w-lg pb-5 lg:pb-0">
              <div className="pointer-events-none absolute inset-[8%] rounded-full bg-white/25 blur-3xl" />
              <div className="relative grid grid-cols-3 items-start gap-2 px-1 sm:gap-4 lg:block lg:aspect-[1.05/1] lg:px-0">
                {photos.map(photo => (
                  <div key={photo.name} className={`rounded-[1.15rem] bg-white p-1.5 shadow-xl shadow-ink/15 ring-1 ring-white/80 sm:rounded-[1.5rem] sm:p-2.5 lg:absolute lg:w-[45%] ${photo.tilt} ${photo.position}`}>
                    <Image src={photo.src} alt="" width={700} height={933} sizes="(max-width: 640px) 29vw, (max-width: 1024px) 150px, 240px" className="aspect-[3/4] w-full rounded-[0.85rem] object-cover sm:rounded-[1.1rem]" />
                    <p className="py-2 text-center font-accent text-[13px] font-semibold italic sm:py-3 sm:text-base">{photo.name}</p>
                  </div>
                ))}
              </div>
              <p className="relative mt-7 text-center text-[11px] font-semibold uppercase tracking-[0.22em] text-ink/65 sm:text-xs lg:mt-9">Un poquito de Soft, siempre contigo</p>
            </div>
          </div>
        </CieloRosa>
      </main>

      <footer className="relative overflow-hidden rounded-t-[2rem] bg-ink px-6 pb-6 pt-9 text-white sm:px-8 md:rounded-t-[2.5rem]">
        <div aria-hidden className="pointer-events-none absolute -bottom-8 right-2 select-none text-[clamp(7rem,24vw,19rem)] font-extrabold leading-none tracking-[-0.07em] text-white/[0.035]">SOFT</div>
        <div className="relative mx-auto max-w-6xl">
          <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-lg font-semibold">Nuestra esencia sigue aquí.</p>
              <p className="mt-2 inline-flex items-center gap-2 text-sm text-white/75"><MapPin size={15} aria-hidden /> Valledupar, Colombia</p>
            </div>
            <a href={CONTACT_INSTAGRAM_URL} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 w-fit items-center gap-3 rounded-full bg-white/10 px-5 py-3 text-sm font-medium transition-colors hover:bg-white/20 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white">
              <Instagram size={19} aria-hidden /> {CONTACT_INSTAGRAM_HANDLE} <ArrowUpRight size={16} aria-hidden />
            </a>
          </div>
          <div className="mt-7 flex flex-col gap-4 border-t border-white/15 pt-5 text-[13px] text-white/70 sm:flex-row sm:items-center sm:justify-between">
            <p>© {new Date().getFullYear()} Soft Lingerie</p>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <a href={`mailto:${CONTACT_EMAIL}`} className="break-all py-2 hover:text-white">Correo de contacto</a>
              <Link href="/admin" className="py-2 hover:text-white">Acceso administrativo</Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
