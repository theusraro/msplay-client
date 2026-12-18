import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Logo } from '@/components/common/Logo';
import { Button } from '@/components/common/Button';
import { useAuthStore } from '@/store/authStore';
import { useProfileStore } from '@/store/profileStore';
import { useDeviceSession } from '@/hooks/useDeviceSession';
import { WatchHistoryItem, ProfileFavorite } from '@/types/profile';
import {
  fetchWatchHistory,
  fetchProfileFavorites,
  verifyPlaybackAccess,
  syncWatchProgress,
} from '@/services/playbackManager';
import {
  CheckCircle2,
  Tv,
  Shield,
  Settings,
  LogOut,
  Users,
  Film,
  Heart,
  Play,
  Lock,
  Baby,
  AlertTriangle,
  RotateCcw,
  Loader2,
} from 'lucide-react';

const AVATAR_ICONS: Record<string, string> = {
  avatar_01: '👤',
  avatar_02: '🚀',
  avatar_03: '🌟',
  avatar_04: '🦁',
  avatar_05: '⚡',
  avatar_kids: '🧸',
};

export const DashboardPage: React.FC = () => {
  const navigate = useNavigate();
  const { user, signOut } = useAuthStore();
  const { activeProfile } = useProfileStore();
  const { platform, instanceId } = useDeviceSession();

  const [history, setHistory] = useState<WatchHistoryItem[]>([]);
  const [favorites, setFavorites] = useState<ProfileFavorite[]>([]);
  const [isLoadingContent, setIsLoadingContent] = useState(false);

  // Estados de teste interativo de reprodução e autorização parental
  const [testCategory, setTestCategory] = useState<'infantil' | 'adult'>('infantil');
  const [playbackStatus, setPlaybackStatus] = useState<{
    allowed?: boolean;
    status?: string;
    message?: string;
  } | null>(null);
  const [isAuthorizing, setIsAuthorizing] = useState(false);

  const loadProfileData = useCallback(async () => {
    if (!activeProfile) return;
    setIsLoadingContent(true);

    try {
      const [histRes, favRes] = await Promise.all([
        fetchWatchHistory(activeProfile.id),
        fetchProfileFavorites(activeProfile.id),
      ]);

      if (histRes.ok && histRes.history) {
        setHistory(histRes.history);
      }
      if (favRes.ok && favRes.favorites) {
        setFavorites(favRes.favorites);
      }
    } finally {
      setIsLoadingContent(false);
    }
  }, [activeProfile]);

  useEffect(() => {
    loadProfileData();
  }, [loadProfileData]);

  // Teste interativo de validação de autorização de reprodução
  const handleTestPlayback = async () => {
    if (!activeProfile) return;
    setIsAuthorizing(true);
    setPlaybackStatus(null);

    const streamId = `test_stream_${Date.now()}`;
    const contentType = 'movie';

    const result = await verifyPlaybackAccess(activeProfile, {
      contentType,
      streamId,
      categoryId: testCategory,
    });

    setPlaybackStatus(result);
    setIsAuthorizing(false);

    // Se a autorização for concedida, simula o salvamento de progresso inicial
    if (result.allowed) {
      await syncWatchProgress({
        profileId: activeProfile.id,
        contentType,
        streamId,
        title: `Teste ${testCategory === 'adult' ? 'Filme Adulto' : 'Desenho Infantil'}`,
        durationSeconds: 3600,
        progressSeconds: 120,
        categoryId: testCategory,
      });
      await loadProfileData();
    }
  };

  const avatarIcon = activeProfile
    ? AVATAR_ICONS[activeProfile.avatar_id] || (activeProfile.is_kids ? '🧸' : '👤')
    : '👤';

  return (
    <div className="min-h-screen bg-dark flex flex-col items-center px-4 py-8">
      {/* Header */}
      <header className="w-full max-w-4xl flex justify-between items-center mb-6 py-3 border-b border-border/50">
        <Logo size="md" />
        <div className="flex items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => navigate('/profiles')}
            className="flex items-center gap-1.5 text-xs text-muted hover:text-white"
          >
            <Users className="w-4 h-4" />
            <span>Alternar Perfil</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => signOut()}
            className="flex items-center gap-1.5 text-xs"
          >
            <LogOut className="w-4 h-4" />
            <span>Sair</span>
          </Button>
        </div>
      </header>

      {/* Conteúdo Principal */}
      <main className="w-full max-w-4xl space-y-6">
        {/* Banner do Perfil Ativo */}
        {activeProfile && (
          <div className="bg-gradient-to-r from-surface to-elevated border border-border/80 rounded-2xl p-5 sm:p-6 shadow-xl flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="flex items-center gap-4 text-center sm:text-left">
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-2xl bg-surface border-2 border-primary/40 flex items-center justify-center text-3xl sm:text-4xl shadow-inner shrink-0">
                {avatarIcon}
              </div>
              <div className="space-y-1">
                <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                  <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                    {activeProfile.name}
                  </h2>
                  {activeProfile.is_main && (
                    <span className="px-2 py-0.5 rounded-full bg-primary/20 text-primary text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                      <Shield className="w-3 h-3" /> Principal
                    </span>
                  )}
                  {activeProfile.is_kids && (
                    <span className="px-2 py-0.5 rounded-full bg-pink-500/20 text-pink-400 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                      <Baby className="w-3 h-3" /> Kids
                    </span>
                  )}
                  {activeProfile.has_pin && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-400 text-[10px] font-bold uppercase tracking-wider flex items-center gap-1">
                      <Lock className="w-3 h-3" /> PIN Ativo
                    </span>
                  )}
                </div>
                <p className="text-xs text-muted">
                  Sessão ativa neste dispositivo • Dados e histórico isolados por perfil
                </p>
              </div>
            </div>

            <Button
              variant="secondary"
              size="sm"
              onClick={() => navigate('/profiles')}
              className="flex items-center gap-2 text-xs shrink-0"
            >
              <Users className="w-4 h-4" />
              <span>Gerenciar Perfis</span>
            </Button>
          </div>
        )}

        {/* Console de Validação de Reprodução e Controle Parental */}
        <div className="bg-surface border border-border rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-primary text-xs font-semibold uppercase tracking-wider">
              <Play className="w-4 h-4" />
              <span>Teste de Autorização Prévia e Controle Parental</span>
            </div>
            {activeProfile?.is_kids && (
              <span className="text-[11px] font-medium text-pink-400 bg-pink-950/40 border border-pink-500/30 px-2 py-0.5 rounded-md">
                Categorias adultas bloqueadas para este perfil
              </span>
            )}
          </div>

          <p className="text-xs text-muted leading-relaxed">
            Antes de inicializar qualquer stream Xtream, o app consulta o plano de controle no Supabase via RPC <code>authorize_playback</code>. Se o perfil for Kids e a categoria for restrita, a reprodução é imediatamente bloqueada.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <div className="flex items-center gap-2 bg-elevated/80 border border-border/80 rounded-xl p-1 text-xs">
              <button
                type="button"
                onClick={() => setTestCategory('infantil')}
                className={`px-3 py-1.5 rounded-lg font-medium tv-focusable transition-colors ${
                  testCategory === 'infantil'
                    ? 'bg-primary text-white shadow-sm'
                    : 'text-muted hover:text-white'
                }`}
              >
                Categoria Livre (Infantil)
              </button>
              <button
                type="button"
                onClick={() => setTestCategory('adult')}
                className={`px-3 py-1.5 rounded-lg font-medium tv-focusable transition-colors ${
                  testCategory === 'adult'
                    ? 'bg-red-600 text-white shadow-sm'
                    : 'text-muted hover:text-white'
                }`}
              >
                Categoria Restrita (Adulto)
              </button>
            </div>

            <Button
              variant="primary"
              size="sm"
              disabled={isAuthorizing}
              onClick={handleTestPlayback}
              className="flex items-center gap-2 text-xs"
            >
              {isAuthorizing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Validando...</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5" />
                  <span>Testar Abertura de Stream</span>
                </>
              )}
            </Button>
          </div>

          {/* Feedback de Autorização */}
          {playbackStatus && (
            <div
              className={`p-3.5 rounded-xl border text-xs flex items-start gap-2.5 transition-all ${
                playbackStatus.allowed
                  ? 'bg-emerald-950/40 border-emerald-500/50 text-emerald-200'
                  : 'bg-red-950/40 border-red-500/50 text-red-200'
              }`}
            >
              {playbackStatus.allowed ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              )}
              <div className="space-y-0.5">
                <p className="font-semibold">{playbackStatus.message}</p>
                <p className="opacity-80 font-mono text-[11px]">
                  Status: {playbackStatus.status} • Categoria: {testCategory}
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Seção de Histórico de Reprodução */}
        <div className="bg-surface border border-border rounded-2xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-white font-semibold text-sm">
              <Film className="w-4 h-4 text-primary" />
              <span>Continuar Assistindo</span>
            </div>
            <button
              onClick={loadProfileData}
              disabled={isLoadingContent}
              className="p-1.5 text-muted hover:text-white rounded-lg tv-focusable transition-colors"
              title="Recarregar"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${isLoadingContent ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {isLoadingContent ? (
            <div className="py-6 flex justify-center text-muted">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : history.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted/70 border border-dashed border-border/60 rounded-xl">
              Nenhum conteúdo em andamento para este perfil.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {history.map((item) => {
                const percent = item.duration_seconds > 0
                  ? Math.min(100, Math.round((item.progress_seconds / item.duration_seconds) * 100))
                  : 0;
                return (
                  <div
                    key={item.id}
                    className="p-3 bg-elevated/50 border border-border/60 rounded-xl space-y-2 hover:border-primary/40 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white truncate max-w-[180px]">
                        {item.title}
                      </span>
                      <span className="text-[10px] text-muted uppercase font-mono">
                        {item.content_type}
                      </span>
                    </div>

                    {/* Barra de Progresso */}
                    <div className="space-y-1">
                      <div className="w-full h-1.5 bg-dark rounded-full overflow-hidden">
                        <div
                          className="h-full bg-primary rounded-full transition-all"
                          style={{ width: `${percent}%` }}
                        />
                      </div>
                      <div className="flex justify-between text-[10px] text-muted">
                        <span>{Math.floor(item.progress_seconds / 60)}m assistidos</span>
                        <span>{percent}%</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Seção de Favoritos */}
        <div className="bg-surface border border-border rounded-2xl p-6 space-y-4">
          <div className="flex items-center gap-2 text-white font-semibold text-sm">
            <Heart className="w-4 h-4 text-red-500" />
            <span>Meus Favoritos</span>
          </div>

          {isLoadingContent ? (
            <div className="py-6 flex justify-center text-muted">
              <Loader2 className="w-6 h-6 animate-spin text-primary" />
            </div>
          ) : favorites.length === 0 ? (
            <div className="py-8 text-center text-xs text-muted/70 border border-dashed border-border/60 rounded-xl">
              Nenhum canal ou filme adicionado aos favoritos deste perfil.
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {favorites.map((fav) => (
                <div
                  key={fav.id}
                  className="p-3 bg-elevated/50 border border-border/60 rounded-xl text-center space-y-1"
                >
                  <p className="text-xs font-semibold text-white truncate">{fav.title}</p>
                  <p className="text-[10px] text-muted uppercase">{fav.content_type}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Status da Sessão e Dispositivo (Fase 2A) */}
        <div className="bg-surface/60 border border-border rounded-2xl p-5 text-xs text-muted space-y-3">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div className="flex items-center gap-2 text-white font-semibold">
              <Tv className="w-4 h-4 text-primary" />
              <span>Instância e Dispositivo Ativo (Fase 2A)</span>
            </div>
            <span className="text-[10px] text-emerald-400 bg-emerald-950/40 border border-emerald-500/30 px-2 py-0.5 rounded-full">
              Sessão Autorizada
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3 bg-elevated/40 border border-border/50 rounded-xl">
              <span className="block text-[10px] text-muted uppercase font-semibold">Plataforma</span>
              <span className="font-bold text-white uppercase">{platform}</span>
            </div>
            <div className="p-3 bg-elevated/40 border border-border/50 rounded-xl truncate">
              <span className="block text-[10px] text-muted uppercase font-semibold">ID da Instância</span>
              <span className="font-mono text-white text-[11px]" title={instanceId}>{instanceId.substring(0, 16)}...</span>
            </div>
            <div className="p-3 bg-elevated/40 border border-border/50 rounded-xl truncate">
              <span className="block text-[10px] text-muted uppercase font-semibold">Conta Mestre</span>
              <span className="font-medium text-white truncate">{user?.email}</span>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <Button
              variant="primary"
              size="sm"
              onClick={() => navigate('/channels')}
              className="text-xs flex items-center gap-1.5 shadow-md shadow-primary/20 tv-focusable"
            >
              <span>Abrir Canais Ao Vivo</span>
            </Button>

            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate('/setup-xtream')}
              className="text-xs flex items-center gap-1.5 tv-focusable"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Configurar Provedor Xtream</span>
            </Button>
          </div>
        </div>
      </main>
    </div>
  );
};

export default DashboardPage;
