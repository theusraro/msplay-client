import React, { useMemo } from 'react';
import type { MSPlayLiveChannel } from '@/types/xtream';
import { Search, Star, Archive, Tv } from 'lucide-react';

interface ChannelGridProps {
  channels: MSPlayLiveChannel[];
  activeChannelId?: string;
  onSelectChannel: (channel: MSPlayLiveChannel) => void;
  searchQuery: string;
  onSearchChange: (query: string) => void;
  favorites: string[];
  onToggleFavorite: (channel: MSPlayLiveChannel) => void;
  isLoading?: boolean;
}

export const ChannelGrid: React.FC<ChannelGridProps> = ({
  channels,
  activeChannelId,
  onSelectChannel,
  searchQuery,
  onSearchChange,
  favorites,
  onToggleFavorite,
  isLoading = false,
}) => {
  // Filtro em tempo real por nome do canal
  const filteredChannels = useMemo(() => {
    if (!searchQuery.trim()) return channels;
    const q = searchQuery.toLowerCase().trim();
    return channels.filter((c) => c.name.toLowerCase().includes(q));
  }, [channels, searchQuery]);

  return (
    <div className="flex flex-col h-full bg-surface/60 rounded-2xl border border-border/60 overflow-hidden">
      {/* Barra de Busca de Canais */}
      <div className="p-3 border-b border-border/40 bg-surface/80 flex items-center gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Buscar canal nesta categoria..."
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            className="w-full bg-elevated/70 border border-border/60 rounded-xl pl-9 pr-4 py-2 text-xs text-white placeholder-muted focus:outline-none focus:border-primary transition-all tv-focusable"
          />
        </div>
        <div className="text-[11px] font-mono text-muted shrink-0 px-1">
          {filteredChannels.length} {filteredChannels.length === 1 ? 'canal' : 'canais'}
        </div>
      </div>

      {/* Grade / Lista de Canais */}
      <div className="flex-1 overflow-y-auto p-3 space-y-1.5 custom-scrollbar">
        {isLoading ? (
          <div className="flex flex-col items-center justify-center h-48 text-muted gap-2">
            <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
            <span className="text-xs">Carregando canais da categoria...</span>
          </div>
        ) : filteredChannels.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-48 text-muted gap-2 text-center p-4">
            <Tv className="w-8 h-8 opacity-40" />
            <span className="text-xs">Nenhum canal encontrado.</span>
            {searchQuery && (
              <button
                onClick={() => onSearchChange('')}
                className="text-xs text-primary underline mt-1 tv-focusable"
              >
                Limpar busca
              </button>
            )}
          </div>
        ) : (
          filteredChannels.map((channel, index) => {
            const isActive = activeChannelId === channel.id;
            const isFav = favorites.includes(String(channel.streamId));

            return (
              <div
                key={channel.id}
                tabIndex={0}
                role="button"
                data-tv-focus="true"
                onClick={() => onSelectChannel(channel)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectChannel(channel);
                  }
                }}
                className={`group flex items-center justify-between p-2.5 rounded-xl border transition-all cursor-pointer select-none tv-focusable ${
                  isActive
                    ? 'bg-primary/20 border-primary text-white shadow-md shadow-primary/10 ring-1 ring-primary'
                    : 'bg-elevated/40 border-border/30 text-white/90 hover:bg-elevated/80 hover:border-border/80 focus:bg-elevated/90 focus:border-primary focus:ring-2 focus:ring-primary/50'
                }`}
              >
                {/* Ícone e Nome do Canal */}
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <div className="w-9 h-9 rounded-lg bg-surface/90 border border-border/40 flex items-center justify-center shrink-0 overflow-hidden relative">
                    <span className="text-[10px] font-bold text-muted font-mono select-none">
                      {channel.name.slice(0, 2).toUpperCase()}
                    </span>
                    {channel.iconUrl && (
                      <img
                        src={channel.iconUrl}
                        alt={channel.name}
                        className="w-full h-full object-contain p-0.5 absolute inset-0 bg-surface/90 z-10"
                        onError={(e) => {
                          (e.target as HTMLElement).style.display = 'none';
                        }}
                      />
                    )}
                  </div>

                  <div className="flex flex-col min-w-0">
                    <span className="text-xs font-medium truncate group-hover:text-white transition-colors">
                      {channel.name}
                    </span>
                    <span className="text-[10px] font-mono text-muted">
                      #{index + 1}
                    </span>
                  </div>
                </div>

                {/* Badges e Ações */}
                <div className="flex items-center gap-1.5 shrink-0 ml-2">
                  {channel.hasArchive && (
                    <span
                      title={`Gravação disponível (${channel.archiveDurationHours}h)`}
                      className="hidden sm:flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-primary/15 text-primary text-[9px] font-mono"
                    >
                      <Archive className="w-2.5 h-2.5" />
                      <span>REC</span>
                    </span>
                  )}

                  <button
                    type="button"
                    title={isFav ? 'Remover dos favoritos' : 'Favoritar canal'}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavorite(channel);
                    }}
                    className={`p-1.5 rounded-lg transition-colors tv-focusable ${
                      isFav
                        ? 'text-amber-400 hover:text-amber-300'
                        : 'text-muted/60 hover:text-white hover:bg-surface/60'
                    }`}
                  >
                    <Star className={`w-4 h-4 ${isFav ? 'fill-amber-400' : ''}`} />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
