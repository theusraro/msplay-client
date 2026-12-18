import React, { useEffect, useState } from 'react';
import { EpgService, ChannelEpg } from '@/services/epgService';
import { Clock, Calendar, Tv } from 'lucide-react';

interface EpgBarProps {
  streamId?: number;
  channelName?: string;
  className?: string;
}

export const EpgBar: React.FC<EpgBarProps> = ({ streamId, channelName, className = '' }) => {
  const [epg, setEpg] = useState<ChannelEpg | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    if (!streamId) {
      setEpg(null);
      return;
    }

    let isMounted = true;
    setIsLoading(true);

    EpgService.getChannelEpg(streamId).then((data) => {
      if (isMounted) {
        setEpg(data);
        setIsLoading(false);
      }
    });

    // Atualiza a cada 45 segundos para re-computar percentual do programa ao vivo
    const timer = setInterval(() => {
      if (isMounted && streamId) {
        EpgService.getChannelEpg(streamId).then((data) => {
          if (isMounted) setEpg(data);
        });
      }
    }, 45000);

    return () => {
      isMounted = false;
      clearInterval(timer);
    };
  }, [streamId]);

  if (!streamId) return null;

  const formatTime = (d: Date) => {
    return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false });
  };

  const current = epg?.current;
  const next = epg?.next;

  return (
    <div className={`bg-surface/95 backdrop-blur-md border border-border/80 rounded-xl p-3.5 shadow-lg flex flex-col gap-2 ${className}`}>
      {/* Cabeçalho do Canal e Status */}
      <div className="flex items-center justify-between text-xs">
        <div className="flex items-center gap-2 font-semibold text-white">
          <Tv className="w-4 h-4 text-primary" />
          <span className="truncate max-w-[200px] sm:max-w-md">{channelName || 'Canal Ao Vivo'}</span>
        </div>
        <div className="flex items-center gap-1.5 text-muted">
          <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
          <span className="font-mono text-[10px] uppercase tracking-wider text-red-400 font-bold">AO VIVO</span>
        </div>
      </div>

      {isLoading && !epg ? (
        <div className="text-xs text-muted py-1 animate-pulse">Carregando programação do canal...</div>
      ) : current ? (
        <div className="space-y-1.5">
          {/* Programa Atual */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
            <span className="font-medium text-white truncate max-w-lg">{current.title}</span>
            <div className="flex items-center gap-1 text-[11px] text-muted font-mono shrink-0">
              <Clock className="w-3 h-3 text-primary" />
              <span>{formatTime(current.start)} - {formatTime(current.end)}</span>
            </div>
          </div>

          {/* Barra de Progresso do Programa */}
          <div className="w-full bg-border/60 rounded-full h-1.5 overflow-hidden">
            <div
              className="bg-primary h-full transition-all duration-500 ease-out rounded-full"
              style={{ width: `${current.progressPercent}%` }}
            />
          </div>

          {/* Próximo Programa */}
          {next && (
            <div className="flex items-center gap-1.5 text-[11px] text-muted truncate pt-0.5">
              <Calendar className="w-3 h-3 shrink-0 text-muted" />
              <span className="text-white/70">A seguir:</span>
              <span className="font-medium text-white/90 truncate">{next.title}</span>
              <span className="text-muted/80 font-mono text-[10px]">({formatTime(next.start)})</span>
            </div>
          )}
        </div>
      ) : (
        <div className="text-xs text-muted/70 italic py-1">
          Guia de programação não disponível para este canal no momento.
        </div>
      )}
    </div>
  );
};
