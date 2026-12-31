import React, { useEffect } from 'react';
import { AlertCircle, X } from 'lucide-react';

interface ToastProps {
  message: string | null;
  onDismiss: () => void;
  className?: string;
}

/** Message court signalant qu'une action n'a pas abouti. Disparaît seul. */
export const Toast: React.FC<ToastProps> = ({ message, onDismiss, className = 'bottom-6' }) => {
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(onDismiss, 6000);
    return () => clearTimeout(timer);
  }, [message, onDismiss]);

  if (!message) return null;
  return (
    <div
      role="alert"
      className={`fixed left-1/2 -translate-x-1/2 z-[110] w-max max-w-[calc(100vw-2rem)] sm:max-w-md px-4 py-3 rounded-xl bg-[#1A1218] border border-rose-500/35 text-rose-100 text-xs shadow-2xl flex items-start gap-2.5 ${className}`}
    >
      <AlertCircle className="w-4 h-4 text-rose-300 shrink-0 mt-px" />
      <span className="leading-relaxed">{message}</span>
      <button onClick={onDismiss} aria-label="Fermer" className="text-rose-300/70 hover:text-white">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};

/** Encart affiché à la place d'une section dont le chargement a échoué. */
export const LoadError: React.FC<{ message: string; onRetry?: () => void }> = ({ message, onRetry }) => (
  <div className="rounded-2xl bg-[#0D0D12] border border-amber-400/20 px-5 py-12 text-center space-y-3">
    <AlertCircle className="w-7 h-7 text-amber-300/80 mx-auto" />
    <p className="text-sm text-zinc-300 max-w-md mx-auto">{message}</p>
    {onRetry && (
      <button
        onClick={onRetry}
        className="px-3.5 py-1.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] border border-white/[0.08] text-xs font-semibold text-zinc-200"
      >
        Réessayer
      </button>
    )}
  </div>
);
