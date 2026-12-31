import React from 'react';
import { Loader2, RefreshCw, WifiOff } from 'lucide-react';
import type { SchoolData } from '@/hooks/useSchoolData';
import { formatLastSync } from '@/utils/schoolTime';

export const BootScreen: React.FC = () => (
  <div className="flex-1 flex flex-col items-center justify-center obsidian-glow gap-4">
    <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-accent/90 to-accent/30 border border-white/15 flex items-center justify-center shadow-glow">
      <span className="text-xl font-extrabold text-white">N</span>
    </div>
    <div className="flex items-center gap-2 text-xs text-zinc-400">
      <Loader2 className="w-3.5 h-3.5 text-accent animate-spin" />
      <span>Reconnexion à ton espace…</span>
    </div>
  </div>
);

export const OfflineBanner: React.FC<{ school: SchoolData }> = ({ school }) => (
  <div className="shrink-0 px-4 py-2 bg-amber-500/12 border-b border-amber-400/25 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
    <div className="flex items-center gap-2 min-w-0">
      <WifiOff className="w-3.5 h-3.5 text-amber-300 shrink-0" />
      <span className="font-semibold shrink-0">Mode hors ligne</span>
      <span className="text-amber-200/80">
        {school.lastSyncedAt
          ? `Données du ${formatLastSync(school.lastSyncedAt)}.`
          : 'Les données affichées ne sont pas à jour.'}{' '}
        {school.offlineReason}
      </span>
    </div>
    <button
      onClick={school.refresh}
      disabled={school.refreshing}
      className="px-2.5 py-1 rounded-lg bg-amber-400/20 hover:bg-amber-400/30 border border-amber-400/35 text-amber-100 font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
    >
      <RefreshCw className={`w-3 h-3 ${school.refreshing ? 'animate-spin' : ''}`} />
      <span>Réessayer</span>
    </button>
  </div>
);
