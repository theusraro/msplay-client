import React, { useEffect, useState, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCatalogStore } from '@/store/catalogStore';
import { usePlayerEngine } from '@/hooks/usePlayerEngine';
import { useProfileStore } from '@/store/profileStore';
import { StreamUrlBuilder } from '@/services/streamUrlBuilder';
import { MediaDetailsModal } from '@/components/media/MediaDetailsModal';
import { Logo } from '@/components/common/Logo';
import { Button } from '@/components/common/Button';
import type { MSPlaySeries, MSPlayEpisode, MSPlayCategory } from '@/types/xtream';
import {
  Tv,
  Film,
  Clapperboard,
  Search,
  Star,
  Settings,
  RefreshCw,
  Play,
  X,
  Lock,
} from 'lucide-react';

export const SeriesPage: React.FC = () => {
  const navigate = useNavigate();
  const { activeProfile } = useProfileStore();

  const {
    categories,
    activeCategory,
    seriesList,
    selectedSeriesDetails,
    isLoading,
    loadCategories,
    selectCategory,
    loadSeriesDetails,
  } = useCatalogStore();

  const {
    videoRef,
    loadStream,
    error: playerError,
    stop,
  } = usePlayerEngine();

  const [searchQuery, setSearchQuery] = useState('');
  const [modalSeries, setModalSeries] = useState<MSPlaySeries | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const playerContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    loadCategories('series');
    return () => {
      stop();
    };
  }, [loadCategories, stop]);

  // Filtro de séries da categoria ativa
  const filteredSeries = useMemo(() => {
    if (!searchQuery.trim()) return seriesList;
    const q = searchQuery.toLowerCase().trim();
    return seriesList.filter((s) => s.name.toLowerCase().includes(q));
  }, [seriesList, searchQuery]);

  // Ao clicar em uma série, busca temporadas e episódios sob demanda e abre modal
  const handleOpenDetails = async (series: MSPlaySeries) => {
    setModalSeries(series);
    const details = await loadSeriesDetails(series.seriesId);
    if (details) {
      setModalSeries(details);
    }
  };

  // Ao clicar em Assistir Episódio
  const handlePlayEpisode = async (episode: MSPlayEpisode, series: MSPlaySeries) => {
    try {
      const source = await StreamUrlBuilder.buildEpisodeStreamSource(episode, series);
      setIsPlaying(true);
      setModalSeries(null);
      await loadStream(source);
    } catch (err: unknown) {
      console.error('[SeriesPage] Falha ao iniciar episódio:', err);
    }
  };

  const handleClosePlayer = () => {
    stop();
    setIsPlaying(false);
  };

  return (
    <div className="min-h-screen bg-dark flex flex-col text-white">
      {/* Topbar Global */}
      <header className="h-14 border-b border-border/50 bg-surface/90 px-4 flex items-center justify-between shrink-0 z-20">
        <div className="flex items-center gap-6">
          <Logo size="sm" />
          <nav className="hidden md:flex items-center gap-1">
            <button
              onClick={() => navigate('/channels')}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted hover:text-white hover:bg-elevated/60 transition-colors flex items-center gap-1.5 tv-focusable"
            >
              <Tv className="w-3.5 h-3.5" />
              <span>Canais Ao Vivo</span>
            </button>
            <button
              onClick={() => navigate('/vod')}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted hover:text-white hover:bg-elevated/60 transition-colors flex items-center gap-1.5 tv-focusable"
            >
              <Film className="w-3.5 h-3.5" />
              <span>Filmes</span>
            </button>
            <button
              onClick={() => navigate('/series')}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary/20 text-primary border border-primary/40 flex items-center gap-1.5 tv-focusable"
            >
              <Clapperboard className="w-3.5 h-3.5" />
              <span>Séries</span>
            </button>
            <button
              onClick={() => navigate('/search')}
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted hover:text-white hover:bg-elevated/60 transition-colors flex items-center gap-1.5 tv-focusable"
            >
              <Search className="w-3.5 h-3.5" />
              <span>Buscar</span>
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-3 text-xs">
          {activeProfile && (
            <div className="flex items-center gap-2 px-2.5 py-1 rounded-lg bg-elevated/60 border border-border/40">
              <span className="w-2 h-2 rounded-full bg-emerald-400" />
              <span className="font-medium text-white">{activeProfile.name}</span>
            </div>
          )}

          <button
            onClick={() => navigate('/setup-xtream')}
            className="p-2 text-muted hover:text-white hover:bg-elevated/60 rounded-lg transition-colors tv-focusable"
            title="Configurações do Servidor"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Conteúdo Principal: Sidebar de Categorias + Grade de Séries */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
        {/* Sidebar de Categorias de Séries */}
        <aside className="w-full md:w-64 bg-surface/70 border-r border-border/40 flex flex-col shrink-0 overflow-hidden">
          <div className="p-3 border-b border-border/40 font-semibold text-xs tracking-wider text-muted uppercase flex items-center justify-between">
            <span>Categorias Séries ({categories.length})</span>
            {isLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin text-primary" />}
          </div>

          <div className="flex-1 overflow-y-auto p-2 space-y-1 custom-scrollbar">
            {categories.map((cat: MSPlayCategory) => {
              const isSelected = activeCategory?.id === cat.id;
              return (
                <button
                  key={cat.id}
                  onClick={() => selectCategory(cat)}
                  tabIndex={0}
                  className={`w-full text-left px-3 py-2 rounded-xl text-xs font-medium transition-all flex items-center justify-between tv-focusable ${
                    isSelected
                      ? 'bg-primary text-white shadow-md shadow-primary/20 font-semibold'
                      : 'text-muted hover:text-white hover:bg-elevated/50 focus:bg-elevated/80'
                  }`}
                >
                  <span className="truncate">{cat.name}</span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Grade de Séries */}
        <main className="flex-1 flex flex-col overflow-hidden p-4 sm:p-6 gap-4">
          {/* Barra Superior de Busca */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-bold text-white flex items-center gap-2">
                <Clapperboard className="w-5 h-5 text-primary" />
                <span>{activeCategory?.name || 'Catálogo de Séries'}</span>
              </h1>
              <p className="text-xs text-muted mt-0.5">
                {filteredSeries.length} títulos disponíveis nesta categoria
              </p>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Filtrar séries..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full bg-elevated/70 border border-border/60 rounded-xl pl-9 pr-4 py-2 text-xs text-white placeholder-muted focus:outline-none focus:border-primary transition-all tv-focusable"
              />
            </div>
          </div>

          {/* Grade de Pôsteres */}
          <div className="flex-1 overflow-y-auto pr-1 custom-scrollbar">
            {isLoading ? (
              <div className="flex flex-col items-center justify-center h-64 text-muted gap-2">
                <div className="w-8 h-8 border-3 border-primary border-t-transparent rounded-full animate-spin" />
                <span className="text-xs">Carregando catálogo de séries...</span>
              </div>
            ) : filteredSeries.length === 0 ? (
              <div className="flex flex-col items-center justify-center h-64 text-muted text-center p-6">
                <Clapperboard className="w-12 h-12 opacity-30 mb-2" />
                <span className="text-sm">Nenhuma série encontrada nesta categoria.</span>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 sm:gap-4">
                {filteredSeries.map((series) => (
                  <div
                    key={series.id}
                    tabIndex={0}
                    role="button"
                    onClick={() => handleOpenDetails(series)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleOpenDetails(series);
                      }
                    }}
                    className="group flex flex-col bg-elevated/40 hover:bg-elevated/80 border border-border/40 hover:border-primary rounded-xl overflow-hidden cursor-pointer transition-all hover:scale-[1.03] hover:shadow-xl hover:shadow-primary/10 focus:border-primary focus:ring-2 focus:ring-primary/60 tv-focusable"
                  >
                    {/* Imagem do Pôster */}
                    <div className="aspect-[2/3] w-full bg-surface relative overflow-hidden">
                      {series.posterUrl ? (
                        <img
                          src={series.posterUrl}
                          alt={series.name}
                          loading="lazy"
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                          onError={(e) => {
                            (e.target as HTMLElement).style.display = 'none';
                          }}
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-muted">
                          <Clapperboard className="w-8 h-8 opacity-40" />
                        </div>
                      )}

                      {/* Nota da Série */}
                      {series.rating !== undefined && (
                        <div className="absolute top-2 right-2 bg-black/70 backdrop-blur-md px-1.5 py-0.5 rounded text-[10px] font-bold font-mono text-amber-300 flex items-center gap-1 border border-border/40">
                          <Star className="w-2.5 h-2.5 fill-amber-300" />
                          <span>{series.rating.toFixed(1)}</span>
                        </div>
                      )}

                      {/* Botão de Play no Hover */}
                      <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                        <div className="w-10 h-10 rounded-full bg-primary flex items-center justify-center text-white shadow-lg">
                          <Play className="w-5 h-5 fill-white ml-0.5" />
                        </div>
                      </div>
                    </div>

                    {/* Informações Resumidas */}
                    <div className="p-2.5 flex flex-col gap-0.5">
                      <span className="text-xs font-semibold text-white/90 truncate group-hover:text-primary transition-colors">
                        {series.name}
                      </span>
                      {series.year && (
                        <span className="text-[10px] text-muted font-mono">
                          {series.year}
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </main>
      </div>

      {/* Modal de Detalhes da Série */}
      {modalSeries && (
        <MediaDetailsModal
          series={selectedSeriesDetails?.seriesId === modalSeries.seriesId ? selectedSeriesDetails : modalSeries}
          onClose={() => setModalSeries(null)}
          onPlayEpisode={handlePlayEpisode}
        />
      )}

      {/* Player de Tela Cheia para Episódio */}
      {isPlaying && (
        <div
          ref={playerContainerRef}
          className="fixed inset-0 z-50 bg-black flex items-center justify-center"
        >
          <video
            ref={videoRef}
            playsInline
            autoPlay
            controls
            className="w-full h-full object-contain"
          />

          <button
            type="button"
            onClick={handleClosePlayer}
            className="absolute top-4 right-4 z-50 p-2.5 rounded-full bg-black/70 hover:bg-black text-white border border-border/60 transition-all tv-focusable"
            title="Fechar Reprodução"
          >
            <X className="w-6 h-6" />
          </button>

          {/* Overlay de Bloqueio Parental */}
          {playerError?.category === 'parental' && (
            <div className="absolute inset-0 bg-black/90 flex flex-col items-center justify-center gap-3 p-6 text-center z-50">
              <div className="w-12 h-12 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/40">
                <Lock className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white">Conteúdo Restrito</h3>
              <p className="text-xs text-muted max-w-sm">
                {playerError.message || 'Este episódio está bloqueado para o perfil atual.'}
              </p>
              <Button onClick={handleClosePlayer} size="sm">
                Fechar
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

export default SeriesPage;
