import React from 'react';
import { DiagnosticResult } from '@/types/xtream';
import { CheckCircle2, AlertTriangle, XCircle, Info } from 'lucide-react';

interface ConnectionAlertProps {
  diagnostic: DiagnosticResult | null;
}

export const ConnectionAlert: React.FC<ConnectionAlertProps> = ({ diagnostic }) => {
  if (!diagnostic) return null;

  const isSuccess = diagnostic.ok;
  const isAuth = diagnostic.type === 'auth_error';
  const isNetwork = diagnostic.type === 'network_or_cors';

  return (
    <div
      role="alert"
      className={`p-4 rounded-xl border text-sm transition-all animate-fadeIn ${
        isSuccess
          ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-200'
          : isAuth
          ? 'bg-amber-950/40 border-amber-500/50 text-amber-200'
          : isNetwork
          ? 'bg-rose-950/40 border-rose-500/50 text-rose-200'
          : 'bg-surface border-border text-white'
      }`}
    >
      <div className="flex items-start gap-3">
        {isSuccess ? (
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
        ) : isAuth ? (
          <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        ) : isNetwork ? (
          <XCircle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
        ) : (
          <Info className="w-5 h-5 text-muted shrink-0 mt-0.5" />
        )}

        <div className="flex-1 space-y-1">
          <p className="font-semibold leading-tight">{diagnostic.message}</p>
          {diagnostic.details && (
            <p className="text-xs opacity-85 leading-relaxed font-mono">
              {diagnostic.details}
            </p>
          )}
        </div>
      </div>
    </div>
  );
};

export default ConnectionAlert;
