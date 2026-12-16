export function Logo({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <div className={`flex items-center gap-3`}>
      <div className={`${className} rounded-2xl bg-gradient-to-br from-bora-500 to-bora-700 p-2 text-white shadow-soft`}>
        <svg viewBox="0 0 24 24" fill="none" className="h-full w-full">
          <path d="M4 7.5A3.5 3.5 0 0 1 7.5 4h9A3.5 3.5 0 0 1 20 7.5V13a3.5 3.5 0 0 1-3.5 3.5H9l-4 3.5V16.5A3.5 3.5 0 0 1 4 13V7.5Z" fill="currentColor" fillOpacity=".95"/>
          <path d="M9 7.5h3.2c1.55 0 2.8 1.05 2.8 2.35S13.75 12.2 12.2 12.2H9V7.5Z" fill="#2563EB"/>
          <path d="M9 12.2h3.6c1.55 0 2.8 1.05 2.8 2.35s-1.25 2.35-2.8 2.35H9v-4.7Z" fill="#1D4ED8"/>
        </svg>
      </div>
      <div>
        <div className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">BORA <span className="text-bora-600">Messenger</span></div>
        <div className="text-xs text-slate-500 dark:text-slate-400">Fast. Secure. Connected.</div>
      </div>
    </div>
  );
}

export function LogoMark({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <div className={`${className} rounded-2xl bg-gradient-to-br from-bora-500 to-bora-700 p-2 text-white shadow-soft`}>
      <svg viewBox="0 0 24 24" fill="none" className="h-full w-full">
        <path d="M4 7.5A3.5 3.5 0 0 1 7.5 4h9A3.5 3.5 0 0 1 20 7.5V13a3.5 3.5 0 0 1-3.5 3.5H9l-4 3.5V16.5A3.5 3.5 0 0 1 4 13V7.5Z" fill="currentColor" fillOpacity=".95"/>
        <path d="M9 7.5h3.2c1.55 0 2.8 1.05 2.8 2.35S13.75 12.2 12.2 12.2H9V7.5Z" fill="#2563EB"/>
        <path d="M9 12.2h3.6c1.55 0 2.8 1.05 2.8 2.35s-1.25 2.35-2.8 2.35H9v-4.7Z" fill="#1D4ED8"/>
      </svg>
    </div>
  );
}
