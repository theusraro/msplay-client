import React, { useEffect, useState, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useCatalogStore } from '@/store/catalogStore';
import { usePlayerEngine } from '@/hooks/usePlayerEngine';
import { useProfileStore } from '@/store/profileStore';
import { StreamUrlBuilder } from '@/services/streamUrlBuilder';
import { fetchProfileFavorites, addProfileFavorite, removeProfileFavorite } from '@/services/profileService';
import { ChannelGrid } from '@/components/live/ChannelGrid';
import { EpgBar } from '@/components/live/EpgBar';
import { Logo } from '@/components/common/Logo';
import { Button } from '@/components/common/Button';
import type { MSPlayLiveChannel, MSPlayCategory } from '@/types/xtream';
import {
  Tv,
  Film,
  Clapperboard,
  Search,
  Settings,
  Maximize2,
  Minimize2,
  RefreshCw,
  AlertTriangle,
  Lock,
  Volume2,
  VolumeX,
} from 'lucide-react';

export const LiveChannelsPage: React.FC = () => {
  const navigate = useNavigate();
  const { activeProfile } = useProfileStore();

  const {
    categories,
    activeCategory,
    liveChannels,
    isLoading: isCatalogLoading,
    loadCategories,
    selectCategory,
  } = useCatalogStore();

  const {
    videoRef,
    loadStream,
    playbackState,
    error: playerError,
    stop,
    setMuted,
  } = usePlayerEngine();

  const [selectedChannel, setSelectedChannel] = useState<MSPlayLiveChannel | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [favorites, setFavorites] = useState<string[]>([]);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [isAudioMuted, setIsAudioMuted] = useState(false);
  const playerContainerRef = useRef<HTMLDivElement>(null);

  // Inicializa categorias Live
  useEffect(() => {
    loadCategories('live');
    return () => {
      stop();
    };
  }, [loadCategories, stop]);

  // Carrega favoritos persistidos no Supabase para o perfil ativo
  useEffect(() => {
    if (!activeProfile) return;
    let isMounted = true;
    fetchProfileFavorites(activeProfile.id).then((res) => {
      if (isMounted && res.ok && res.favorites) {
        const liveFavs = res.favorites
          .filter((f) => f.content_type === 'live')
          .map((f) => String(f.stream_id));
        setFavorites(liveFavs);
      }
    });
    return () => {
      isMounted = false;
    };
  }, [activeProfile]);

  // Ao selecionar um canal, constrói a URL e inicia a reprodução
  const handleSelectChannel = useCallback(
    async (channel: MSPlayLiveChannel) => {
      setSelectedChannel(channel);

      try {
        const streamSource = await StreamUrlBuilder.buildLiveStreamSource(channel, 'm3u8');
        await loadStream(streamSource);
      } catch (err: unknown) {
        console.error('[LiveChannelsPage] Erro ao carregar canal:', err);
      }
    },
    [loadStream]
  );

  // Seleciona o primeiro canal da lista automaticamente se nada estiver tocando
  useEffect(() => {
    if (!selectedChannel && liveChannels.length > 0 && playbackState === 'idle') {
      handleSelectChannel(liveChannels[0]);
    }
  }, [liveChannels, selectedChannel, playbackState, handleSelectChannel]);

  // Alterna canal favorito com persistência por perfil
  const handleToggleFavorite = async (channel: MSPlayLiveChannel) => {
    const idStr = String(channel.streamId);
    const isCurrentlyFav = favorites.includes(idStr);

    // Atualização otimista na UI
    setFavorites((prev) =>
      isCurrentlyFav ? prev.filter((id) => id !== idStr) : [...prev, idStr]
    );

    if (!activeProfile) return;

    if (isCurrentlyFav) {
      await removeProfileFavorite(activeProfile.id, 'live', idStr);
    } else {
      const res = await addProfileFavorite({
        profileId: activeProfile.id,
        contentType: 'live',
        streamId: idStr,
        title: channel.name,
        posterUrl: channel.iconUrl,
        categoryId: channel.categoryId,
      });

      if (!res.ok) {
        // Reverte se rejeitado pelo controle parental do servidor
        setFavorites((prev) => prev.filter((id) => id !== idStr));
      }
    }
  };

  // Controle de Fullscreen
  const toggleFullscreen = () => {
    if (!playerContainerRef.current) return;

    if (!document.fullscreenElement) {
      playerContainerRef.current.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => {});
    } else {
      document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => {});
    }
  };

  const toggleMute = () => {
    const next = !isAudioMuted;
    setIsAudioMuted(next);
    setMuted(next);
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
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-primary/20 text-primary border border-primary/40 flex items-center gap-1.5 tv-focusable"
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
              className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted hover:text-white hover:bg-elevated/60 transition-colors flex items-center gap-1.5 tv-focusable"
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
              {activeProfile.is_kids && (
                <span className="px-1 py-0.2 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold">KIDS</span>
              )}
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

      {/* Conteúdo Principal: Sidebar de Categorias + Player & Grade */}
      <div className="flex-1 flex flex-col md:flex-row overflow-hidden">
        {/* Sidebar de Categorias */}
        <aside className="w-full md:w-64 bg-surface/70 border-r border-border/40 flex flex-col shrink-0 overflow-hidden">
          <div className="p-3 border-b border-border/40 font-semibold text-xs tracking-wider text-muted uppercase flex items-center justify-between">
            <span>Categorias ({categories.length})</span>
            {isCatalogLoading && <RefreshCw className="w-3.5 h-3.5 animate-spin text-primary" />}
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

        {/* Área Central: Player + EPG + Grade de Canais */}
        <main className="flex-1 flex flex-col lg:flex-row overflow-hidden p-3 sm:p-4 gap-4">
          {/* Lado Esquerdo / Superior: Player de Vídeo e EPG */}
          <div className="w-full lg:w-7/12 flex flex-col gap-3 shrink-0">
            {/* Contêiner de Vídeo */}
            <div
              ref={playerContainerRef}
              className={`relative bg-black rounded-2xl overflow-hidden border border-border/60 shadow-2xl aspect-video flex items-center justify-center ${
                isFullscreen ? 'fixed inset-0 z-50 rounded-none border-none aspect-auto' : ''
              }`}
            >
              <video
                ref={videoRef}
                playsInline
                autoPlay
                className="w-full h-full object-contain"
              />

              {/* Overlay de Carregamento / Buffering */}
              {playbackState === 'loading' && (
                <div className="absolute inset-0 bg-black/60 backdrop-blur-sm flex flex-col items-center justify-center gap-2">
                  <div className="w-8 h-8 border-3 border-primary border-t-transparent rounded-full animate-spin" />
                  <span className="text-xs font-medium text-white/90">Sintonizando canal...</span>
                </div>
              )}

              {playbackState === 'buffering' && (
                <div className="absolute top-4 right-4 bg-black/60 px-2.5 py-1 rounded-lg text-xs flex items-center gap-2 border border-border/40">
                  <span className="w-2 h-2 rounded-full bg-amber-400 animate-ping" />
                  <span className="text-[11px] text-muted">Buffering...</span>
                </div>
              )}

              {/* Overlay de Bloqueio Parental */}
              {playerError?.category === 'parental' && (
                <div className="absolute inset-0 bg-black/85 backdrop-blur-md flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <div className="w-12 h-12 rounded-full bg-amber-500/20 text-amber-400 flex items-center justify-center border border-amber-500/40">
                    <Lock className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-bold text-white">Conteúdo Restrito</h3>
                  <p className="text-xs text-muted max-w-sm">
                    {playerError.message || 'Este canal está bloqueado para o perfil atual.'}
                  </p>
                </div>
              )}

              {/* Overlay de Erro de Conexão ou Mídia */}
              {playerError && playerError.category !== 'parental' && (
                <div className="absolute inset-0 bg-black/80 flex flex-col items-center justify-center gap-3 p-6 text-center">
                  <AlertTriangle className="w-8 h-8 text-red-400" />
                  <h3 className="text-sm font-semibold text-white">Falha ao reproduzir canal</h3>
                  <p className="text-xs text-muted max-w-sm">{playerError.message}</p>
                  {selectedChannel && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => handleSelectChannel(selectedChannel)}
                    >
                      <RefreshCw className="w-3.5 h-3.5 mr-1.5" />
                      Tentar Novamente
                    </Button>
                  )}
                </div>
              )}

              {/* Controles Flutuantes de Tela Cheia e Mudo */}
              <div className="absolute bottom-3 right-3 flex items-center gap-2 opacity-80 hover:opacity-100 transition-opacity">
                <button
                  type="button"
                  onClick={toggleMute}
                  className="p-2 rounded-lg bg-black/60 hover:bg-black/80 text-white border border-border/40 tv-focusable"
                  title={isAudioMuted ? 'Ativar Áudio' : 'Mutar Áudio'}
                >
                  {isAudioMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                </button>
                <button
                  type="button"
                  onClick={toggleFullscreen}
                  className="p-2 rounded-lg bg-black/60 hover:bg-black/80 text-white border border-border/40 tv-focusable"
                  title={isFullscreen ? 'Sair da tela cheia' : 'Tela Cheia'}
                >
                  {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {/* Barra de EPG / Informações do Programa */}
            <EpgBar
              streamId={selectedChannel?.streamId}
              channelName={selectedChannel?.name}
            />
          </div>

          {/* Lado Direito / Inferior: Grade de Canais */}
          <div className="w-full lg:w-5/12 flex-1 flex flex-col min-h-0">
            <ChannelGrid
              channels={liveChannels}
              activeChannelId={selectedChannel?.id}
              onSelectChannel={handleSelectChannel}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              favorites={favorites}
              onToggleFavorite={handleToggleFavorite}
              isLoading={isCatalogLoading}
            />
          </div>
        </main>
      </div>
    </div>
  );
};

export default LiveChannelsPage;
