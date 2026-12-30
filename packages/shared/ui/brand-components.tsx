import type { ReactNode } from 'react';

export function StarkPageTitle({app}:{app:'Admin'|'Kiosk'|'Enrollment'}) {
  return <h1 className="stark-page-title"><span className="stark-brand">STARK</span> {app}</h1>;
}

export function RefreshIcon({size=20}:{size?:number}={}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M20 11a8 8 0 1 0-2.34 6.66M20 4v7h-7"/></svg>;
}

// A status line with the decorative spinner. The text always carries the state.
export function StarkPending({children,className,role}:{children:ReactNode;className?:string;role?:'status'}) {
  return <p role={role} className={['stark-pending',className].filter(Boolean).join(' ')}><span className="stark-spinner" aria-hidden="true"/>{children}</p>;
}
