export function Logo({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <div className="flex items-center gap-3">
      <div className={`${className} rounded-2xl bg-gradient-to-br from-bora-600 via-violet-500 to-accent-500 p-2 text-white shadow-glow ring-1 ring-white/20`}>
        <svg viewBox="0 0 24 24" fill="none" className="h-full w-full">
          <path d="M4 7.5A3.5 3.5 0 0 1 7.5 4h9A3.5 3.5 0 0 1 20 7.5V13a3.5 3.5 0 0 1-3.5 3.5H9l-4 3.5V16.5A3.5 3.5 0 0 1 4 13V7.5Z" fill="currentColor" fillOpacity=".96"/>
          <path d="M8 8h4.2a2 2 0 1 1 0 4H8V8Z" fill="#C7D2FE"/>
          <path d="M8 12h4.7a2.1 2.1 0 1 1 0 4.2H8V12Z" fill="#A5F3FC"/>
        </svg>
      </div>
      <div>
        <div className="text-lg font-bold tracking-tight text-slate-900 dark:text-white">Chattera</div>
        <div className="text-xs text-slate-500 dark:text-slate-400">Fast. Secure. Connected.</div>
      </div>
    </div>
  );
}

export function LogoMark({ className = 'h-10 w-10' }: { className?: string }) {
  return (
    <div className={`${className} rounded-2xl bg-gradient-to-br from-bora-600 via-violet-500 to-accent-500 p-2 text-white shadow-glow ring-1 ring-white/20`}>
      <svg viewBox="0 0 24 24" fill="none" className="h-full w-full">
        <path d="M4 7.5A3.5 3.5 0 0 1 7.5 4h9A3.5 3.5 0 0 1 20 7.5V13a3.5 3.5 0 0 1-3.5 3.5H9l-4 3.5V16.5A3.5 3.5 0 0 1 4 13V7.5Z" fill="currentColor" fillOpacity=".96"/>
        <path d="M8 8h4.2a2 2 0 1 1 0 4H8V8Z" fill="#C7D2FE"/>
        <path d="M8 12h4.7a2.1 2.1 0 1 1 0 4.2H8V12Z" fill="#A5F3FC"/>
      </svg>
    </div>
  );
}
