"use client";

import { Suspense, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import Navbar from './Navbar';
import SiteFooter from './SiteFooter';
import { MaintenanceMonitor } from './MaintenanceMonitor';

export function SiteChrome({ children }: { children: ReactNode }) {
  const maintenance = usePathname() === '/mantenimiento';
  return <>
    <Suspense fallback={null}><MaintenanceMonitor /></Suspense>
    {!maintenance && <Navbar />}
    <div className={`min-h-screen w-full overflow-x-hidden ${maintenance ? '' : 'pt-16 md:pt-20'}`}>{children}</div>
    {!maintenance && <SiteFooter />}
  </>;
}
