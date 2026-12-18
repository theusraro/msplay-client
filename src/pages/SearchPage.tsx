import React, { useState, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCatalogStore } from '@/store/catalogStore';
import { usePlayerEngine } from '@/hooks/usePlayerEngine';
import { StreamUrlBuilder } from '@/services/streamUrlBuilder';
import { MediaDetailsModal } from '@/components/media/MediaDetailsModal';
import { Logo } from '@/components/common/Logo';
import { Button } from '@/components/common/Button';
import type { MSPlayVodMovie, MSPlaySeries, MSPlayEpisode } from '@/types/xtream';
import {
  Tv,
  Film,
  Clapperboard,
  Search,
  Star,
  X,
  ArrowLeft,
  Lock,
} from 'lucide-react';

type SearchFilterType = 'all' | 'live' | 'vod' | 'series';

export const SearchPage: React.FC = () => {
  const navigate = useNavigate();
  const { liveChannels, vodMovies, seriesList, loadVodDetails, loadSeriesDetails } = useCatalogStore();
  const { videoRef, loadStream, error: playerError, stop } = usePlayerEngine();

  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<SearchFilterType>('all');
  const [modalMovie, setModalMovie] = useState<MSPlayVodMovie | null>(null);
  const [modalSeries, setModalSeries] = useState<MSPlaySeries | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const playerContainerRef = useRef<HTMLDivElement>(null);

  const trimmedQuery = searchQuery.trim().toLowerCase();

  const matchingChannels = useMemo(() => {
    if (!trimmedQuery || trimmedQuery.length < 2) return [];
    return liveChannels.filter((c) => c.name.toLowerCase().includes(trimmedQuery));
  }, [liveChannels, trimmedQuery]);

  const matchingMovies = useMemo(() => {
    if (!trimmedQuery || trimmedQuery.length < 2) return [];
    return vodMovies.filter((m) => m.name.toLowerCase().includes(trimmedQuery));
  }, [vodMovies, trimmedQuery]);

  const matchingSeries = useMemo(() => {
    if (!trimmedQuery || trimmedQuery.length < 2) return [];
    return seriesList.filter((s) => s.name.toLowerCase().includes(trimmedQuery));
  }, [seriesList, trimmedQuery]);

  const totalResults = matchingChannels.length + matchingMovies.length + matchingSeries.length;

  const handleOpenMovie = async (movie: MSPlayVodMovie) => {
    setModalMovie(movie);
    const details = await loadVodDetails(movie.streamId);
    if (details) setModalMovie(details);
  };

  const handleOpenSeries = async (series: MSPlaySeries) => {
    setModalSeries(series);
    const details = await loadSeriesDetails(series.seriesId);
    if (details) setModalSeries(details);
  };

  const handlePlayMovie = async (movie: MSPlayVodMovie) => {
    try {
      const source = await StreamUrlBuilder.buildVodStreamSource(movie);
      setIsPlaying(true);
      setModalMovie(null);
      await loadStream(source);
    } catch (err: unknown) {
      console.error('[SearchPage] Falha ao iniciar filme:', err);
    }
  };

  const handlePlayEpisode = async (episode: MSPlayEpisode, series: MSPlaySeries) => {
    try {
      const source = await StreamUrlBuilder.buildEpisodeStreamSource(episode, series);
      setIsPlaying(true);
      setModalSeries(null);
      await loadStream(source);
    } catch (err: unknown) {
      console.error('[SearchPage] Falha ao iniciar episódio:', err);
    }
  };

  const handleClosePlayer = () => {
    stop();
    setIsPlaying(false);
  };

  return (
    <div className="min-h-screen bg-dark flex flex-col text-white">
      {/* Topbar */}
      <header className="h-14 border-b border-border/50 bg-surface/90 px-4 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-4">
          <button
            onClick={() => navigate(-1)}
            className="p-2 rounded-lg bg-elevated/60 text-muted hover:text-white transition-colors tv-focusable"
            title="Voltar"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <Logo size="sm" />
        </div>

        <nav className="flex items-center gap-1 text-xs">
          <button
            onClick={() => navigate('/channels')}
            className="px-3 py-1.5 rounded-lg text-muted hover:text-white hover:bg-elevated/60 transition-colors flex items-center gap-1.5 tv-focusable"
          >
            <Tv className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Canais</span>
          </button>
          <button
            onClick={() => navigate('/vod')}
            className="px-3 py-1.5 rounded-lg text-muted hover:text-white hover:bg-elevated/60 transition-colors flex items-center gap-1.5 tv-focusable"
          >
            <Film className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Filmes</span>
          </button>
          <button
            onClick={() => navigate('/series')}
            className="px-3 py-1.5 rounded-lg text-muted hover:text-white hover:bg-elevated/60 transition-colors flex items-center gap-1.5 tv-focusable"
          >
            <Clapperboard className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Séries</span>
          </button>
        </nav>
      </header>

      {/* Conteúdo da Busca */}
      <main className="flex-1 max-w-5xl w-full mx-auto p-4 sm:p-6 flex flex-col gap-6">
        {/* Campo de Entrada de Busca */}
        <div className="flex flex-col gap-3">
          <div className="relative">
            <Search className="w-5 h-5 text-muted absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              autoFocus
              placeholder="Buscar por canais, filmes ou séries..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-surface border border-border/80 focus:border-primary rounded-2xl pl-12 pr-10 py-3.5 text-sm text-white placeholder-muted focus:outline-none transition-all shadow-lg tv-focusable"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-muted hover:text-white p-1 rounded-full tv-focusable"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          {/* Filtros por Categoria */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1 custom-scrollbar text-xs">
            <button
              onClick={() => setFilterType('all')}
              className={`px-3 py-1.5 rounded-xl font-medium transition-colors tv-focusable ${
                filterType === 'all'
                  ? 'bg-primary text-white font-semibold'
                  : 'bg-elevated/60 text-muted hover:text-white'
              }`}
            >
              Todos ({totalResults})
            </button>
            <button
              onClick={() => setFilterType('live')}
              className={`px-3 py-1.5 rounded-xl font-medium transition-colors tv-focusable ${
                filterType === 'live'
                  ? 'bg-primary text-white font-semibold'
                  : 'bg-elevated/60 text-muted hover:text-white'
              }`}
            >
              Canais Ao Vivo ({matchingChannels.length})
            </button>
            <button
              onClick={() => setFilterType('vod')}
              className={`px-3 py-1.5 rounded-xl font-medium transition-colors tv-focusable ${
                filterType === 'vod'
                  ? 'bg-primary text-white font-semibold'
                  : 'bg-elevated/60 text-muted hover:text-white'
              }`}
            >
              Filmes ({matchingMovies.length})
            </button>
            <button
              onClick={() => setFilterType('series')}
              className={`px-3 py-1.5 rounded-xl font-medium transition-colors tv-focusable ${
                filterType === 'series'
                  ? 'bg-primary text-white font-semibold'
                  : 'bg-elevated/60 text-muted hover:text-white'
              }`}
            >
              Séries ({matchingSeries.length})
            </button>
          </div>
        </div>

        {/* Resultados */}
        <div className="flex-1 space-y-6">
          {!trimmedQuery ? (
            <div className="flex flex-col items-center justify-center py-20 text-muted gap-2 text-center">
              <Search className="w-10 h-10 opacity-30" />
              <p className="text-xs">Digite pelo menos 2 caracteres para pesquisar.</p>
            </div>
          ) : totalResults === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-muted gap-2 text-center">
              <X className="w-10 h-10 opacity-30" />
              <p className="text-sm font-medium text-white/80">Nenhum resultado encontrado para "{searchQuery}".</p>
              <p className="text-xs">Tente buscar por termos mais genéricos.</p>
            </div>
          ) : (
            <>
              {/* Seção de Canais Ao Vivo */}
              {(filterType === 'all' || filterType === 'live') && matchingChannels.length > 0 && (
                <section className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                    <Tv className="w-3.5 h-3.5 text-primary" />
                    <span>Canais Ao Vivo ({matchingChannels.length})</span>
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                    {matchingChannels.slice(0, 12).map((channel) => (
                      <div
                        key={channel.id}
                        tabIndex={0}
                        role="button"
                        onClick={() => navigate('/channels')}
                        className="flex items-center gap-3 p-2.5 rounded-xl bg-surface border border-border/40 hover:border-primary cursor-pointer transition-all tv-focusable"
                      >
                        <div className="w-8 h-8 rounded-lg bg-elevated flex items-center justify-center shrink-0">
                          <Tv className="w-4 h-4 text-primary" />
                        </div>
                        <span className="text-xs font-medium text-white truncate">{channel.name}</span>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Seção de Filmes */}
              {(filterType === 'all' || filterType === 'vod') && matchingMovies.length > 0 && (
                <section className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                    <Film className="w-3.5 h-3.5 text-primary" />
                    <span>Filmes ({matchingMovies.length})</span>
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                    {matchingMovies.slice(0, 15).map((movie) => (
                      <div
                        key={movie.id}
                        tabIndex={0}
                        role="button"
                        onClick={() => handleOpenMovie(movie)}
                        className="group flex flex-col bg-elevated/40 hover:bg-elevated/80 border border-border/40 hover:border-primary rounded-xl overflow-hidden cursor-pointer transition-all hover:scale-[1.02] tv-focusable"
                      >
                        <div className="aspect-[2/3] w-full bg-surface relative">
                          {movie.posterUrl ? (
                            <img src={movie.posterUrl} alt={movie.name} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-muted">
                              <Film className="w-8 h-8 opacity-40" />
                            </div>
                          )}
                          {movie.rating && (
                            <div className="absolute top-2 right-2 bg-black/70 px-1.5 py-0.5 rounded text-[10px] font-bold font-mono text-amber-300 flex items-center gap-1">
                              <Star className="w-2.5 h-2.5 fill-amber-300" />
                              <span>{movie.rating.toFixed(1)}</span>
                            </div>
                          )}
                        </div>
                        <div className="p-2 truncate">
                          <span className="text-xs font-medium text-white block truncate">{movie.name}</span>
                          {movie.year && <span className="text-[10px] text-muted font-mono">{movie.year}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Seção de Séries */}
              {(filterType === 'all' || filterType === 'series') && matchingSeries.length > 0 && (
                <section className="space-y-3">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted flex items-center gap-1.5">
                    <Clapperboard className="w-3.5 h-3.5 text-primary" />
                    <span>Séries ({matchingSeries.length})</span>
                  </h3>
                  <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                    {matchingSeries.slice(0, 15).map((series) => (
                      <div
                        key={series.id}
                        tabIndex={0}
                        role="button"
                        onClick={() => handleOpenSeries(series)}
                        className="group flex flex-col bg-elevated/40 hover:bg-elevated/80 border border-border/40 hover:border-primary rounded-xl overflow-hidden cursor-pointer transition-all hover:scale-[1.02] tv-focusable"
                      >
                        <div className="aspect-[2/3] w-full bg-surface relative">
                          {series.posterUrl ? (
                            <img src={series.posterUrl} alt={series.name} className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-muted">
                              <Clapperboard className="w-8 h-8 opacity-40" />
                            </div>
                          )}
                          {series.rating && (
                            <div className="absolute top-2 right-2 bg-black/70 px-1.5 py-0.5 rounded text-[10px] font-bold font-mono text-amber-300 flex items-center gap-1">
                              <Star className="w-2.5 h-2.5 fill-amber-300" />
                              <span>{series.rating.toFixed(1)}</span>
                            </div>
                          )}
                        </div>
                        <div className="p-2 truncate">
                          <span className="text-xs font-medium text-white block truncate">{series.name}</span>
                          {series.year && <span className="text-[10px] text-muted font-mono">{series.year}</span>}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </main>

      {/* Modal de Detalhes de Filme */}
      {modalMovie && (
        <MediaDetailsModal
          movie={modalMovie}
          onClose={() => setModalMovie(null)}
          onPlayMovie={handlePlayMovie}
        />
      )}

      {/* Modal de Detalhes de Série */}
      {modalSeries && (
        <MediaDetailsModal
          series={modalSeries}
          onClose={() => setModalSeries(null)}
          onPlayEpisode={handlePlayEpisode}
        />
      )}

      {/* Player de Tela Cheia Integrado na Busca */}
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

          {playerError?.category === 'parental' && (
            <div className="absolute inset-0 bg-black/90 flex flex-col items-center justify-center gap-3 p-6 text-center z-50">
              <div className="w-12 h-12 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/40">
                <Lock className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white">Conteúdo Restrito</h3>
              <p className="text-xs text-muted max-w-sm">
                {playerError.message || 'Este conteúdo está bloqueado para o perfil atual.'}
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

export default SearchPage;
