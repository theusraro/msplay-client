import React, { useState, useEffect } from 'react';
import type { MSPlayVodMovie, MSPlaySeries, MSPlayEpisode } from '@/types/xtream';
import { Button } from '@/components/common/Button';
import {
  X,
  Play,
  Star,
  Clock,
  Calendar,
  Film,
  Clapperboard,
} from 'lucide-react';

interface MediaDetailsModalProps {
  movie?: MSPlayVodMovie | null;
  series?: MSPlaySeries | null;
  onClose: () => void;
  onPlayMovie?: (movie: MSPlayVodMovie) => void;
  onPlayEpisode?: (episode: MSPlayEpisode, series: MSPlaySeries) => void;
  savedProgressSeconds?: number;
}

export const MediaDetailsModal: React.FC<MediaDetailsModalProps> = ({
  movie,
  series,
  onClose,
  onPlayMovie,
  onPlayEpisode,
  savedProgressSeconds = 0,
}) => {
  const [selectedSeasonNumber, setSelectedSeasonNumber] = useState<number>(1);

  // Fecha ao pressionar tecla Escape
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onClose]);

  if (!movie && !series) return null;

  const title = movie?.name || series?.name || '';
  const poster = movie?.posterUrl || series?.posterUrl || '';
  const backdrop = series?.backdropUrl || movie?.posterUrl || '';
  const rating = movie?.rating || series?.rating;
  const year = movie?.year || series?.year;
  const plot = movie?.plot || series?.plot || 'Sinopse não informada pelo provedor.';
  const genre = movie?.genre || series?.genre;
  const director = movie?.director || series?.director;
  const cast = movie?.cast || series?.cast;

  const formatDuration = (seconds?: number) => {
    if (!seconds || seconds <= 0) return null;
    const hrs = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return hrs > 0 ? `${hrs}h ${mins}m` : `${mins} min`;
  };

  const selectedSeason = series?.seasons?.find((s) => s.seasonNumber === selectedSeasonNumber) || series?.seasons?.[0];

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-3 sm:p-6 overflow-y-auto">
      <div className="relative w-full max-w-4xl bg-surface border border-border/80 rounded-2xl shadow-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
        {/* Imagem de Fundo Superior (Backdrop) */}
        {backdrop && (
          <div className="absolute inset-0 h-64 overflow-hidden opacity-25 pointer-events-none">
            <img src={backdrop} alt="" className="w-full h-full object-cover blur-sm" />
            <div className="absolute inset-0 bg-gradient-to-b from-transparent via-surface/80 to-surface" />
          </div>
        )}

        {/* Botão Fechar */}
        <button
          type="button"
          onClick={onClose}
          className="absolute top-4 right-4 z-20 p-2 rounded-full bg-black/60 hover:bg-black/90 text-white/80 hover:text-white border border-border/40 transition-colors tv-focusable"
          title="Fechar"
        >
          <X className="w-5 h-5" />
        </button>

        {/* Conteúdo com Scroll */}
        <div className="overflow-y-auto p-6 sm:p-8 relative z-10 space-y-6 custom-scrollbar">
          {/* Cabeçalho do Título */}
          <div className="flex flex-col sm:flex-row gap-6 items-start">
            {/* Pôster */}
            <div className="w-36 sm:w-44 aspect-[2/3] rounded-xl bg-elevated border border-border/60 overflow-hidden shrink-0 shadow-lg relative flex items-center justify-center">
              <div className="text-muted">
                {movie ? <Film className="w-10 h-10 opacity-40" /> : <Clapperboard className="w-10 h-10 opacity-40" />}
              </div>
              {poster && (
                <img
                  src={poster}
                  alt={title}
                  className="w-full h-full object-cover absolute inset-0 z-10 bg-elevated"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              )}
            </div>

            {/* Informações Principais */}
            <div className="flex-1 space-y-3">
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider bg-primary/20 text-primary border border-primary/30">
                  {movie ? 'Filme' : 'Série'}
                </span>
                {year && (
                  <span className="flex items-center gap-1 text-xs text-muted font-mono">
                    <Calendar className="w-3 h-3 text-muted" />
                    {year}
                  </span>
                )}
                {rating !== undefined && (
                  <span className="flex items-center gap-1 text-xs text-amber-400 font-semibold font-mono">
                    <Star className="w-3 h-3 fill-amber-400" />
                    {rating.toFixed(1)}
                  </span>
                )}
                {movie?.durationSecs && (
                  <span className="flex items-center gap-1 text-xs text-muted font-mono">
                    <Clock className="w-3 h-3 text-muted" />
                    {formatDuration(movie.durationSecs)}
                  </span>
                )}
              </div>

              <h2 className="text-xl sm:text-2xl font-bold text-white leading-tight">
                {title}
              </h2>

              {genre && (
                <div className="text-xs text-primary/90 font-medium">
                  {genre}
                </div>
              )}

              <p className="text-xs sm:text-sm text-white/80 leading-relaxed max-w-2xl">
                {plot}
              </p>

              {/* Botão de Play para Filme */}
              {movie && onPlayMovie && (
                <div className="pt-2">
                  <Button
                    size="md"
                    onClick={() => onPlayMovie(movie)}
                    className="shadow-lg shadow-primary/25 tv-focusable"
                  >
                    <Play className="w-4 h-4 mr-2 fill-white" />
                    <span>
                      {savedProgressSeconds > 30
                        ? `Continuar assistindo (${Math.floor(savedProgressSeconds / 60)}m)`
                        : 'Assistir Filme'}
                    </span>
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* Créditos Adicionais */}
          {(director || cast) && (
            <div className="pt-2 border-t border-border/40 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs text-muted">
              {director && (
                <div>
                  <span className="text-white/60 block">Direção:</span>
                  <span className="text-white/90">{director}</span>
                </div>
              )}
              {cast && (
                <div>
                  <span className="text-white/60 block">Elenco:</span>
                  <span className="text-white/90">{cast}</span>
                </div>
              )}
            </div>
          )}

          {/* Seletor de Temporadas e Episódios (Para Séries) */}
          {series && series.seasons && series.seasons.length > 0 && (
            <div className="pt-4 border-t border-border/40 space-y-4">
              {/* Abas de Temporadas */}
              <div className="flex items-center gap-2 overflow-x-auto pb-1 custom-scrollbar">
                {series.seasons.map((season) => {
                  const isSelected = selectedSeason?.seasonNumber === season.seasonNumber;
                  return (
                    <button
                      key={season.seasonNumber}
                      type="button"
                      onClick={() => setSelectedSeasonNumber(season.seasonNumber)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors tv-focusable ${
                        isSelected
                          ? 'bg-primary text-white shadow-md shadow-primary/20'
                          : 'bg-elevated/60 text-muted hover:text-white hover:bg-elevated/90'
                      }`}
                    >
                      {season.name || `Temporada ${season.seasonNumber}`}
                      <span className="ml-1.5 opacity-60 font-mono text-[10px]">
                        ({season.episodeCount || season.episodes?.length || 0})
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Lista de Episódios da Temporada */}
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1 custom-scrollbar">
                {selectedSeason?.episodes && selectedSeason.episodes.length > 0 ? (
                  selectedSeason.episodes.map((ep) => (
                    <div
                      key={ep.id}
                      tabIndex={0}
                      role="button"
                      onClick={() => onPlayEpisode && onPlayEpisode(ep, series)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onPlayEpisode && onPlayEpisode(ep, series);
                        }
                      }}
                      className="group flex items-center justify-between p-3 rounded-xl bg-elevated/40 hover:bg-elevated/80 border border-border/40 hover:border-border/80 transition-all cursor-pointer tv-focusable"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-surface/80 flex items-center justify-center shrink-0 text-muted group-hover:text-primary transition-colors">
                          <Play className="w-4 h-4 fill-current ml-0.5" />
                        </div>
                        <div className="flex flex-col min-w-0">
                          <span className="text-xs font-medium text-white group-hover:text-primary transition-colors truncate">
                            {ep.episodeNumber}. {ep.title}
                          </span>
                          {ep.durationSecs && (
                            <span className="text-[10px] text-muted font-mono">
                              {formatDuration(ep.durationSecs)}
                            </span>
                          )}
                        </div>
                      </div>

                      <Button
                        size="sm"
                        variant="ghost"
                        className="opacity-0 group-hover:opacity-100 transition-opacity"
                      >
                        Assistir
                      </Button>
                    </div>
                  ))
                ) : (
                  <div className="text-xs text-muted text-center py-6">
                    Nenhum episódio cadastrado nesta temporada.
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
