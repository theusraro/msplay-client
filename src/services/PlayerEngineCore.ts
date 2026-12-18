import Hls, { ErrorData, ErrorTypes } from 'hls.js';
import {
  PlaybackState,
  PlayerError,
  StreamSource,
  AudioTrack,
  SubtitleTrack,
  VideoQuality,
  PlayerStats,
  PlayerBufferProfile,
} from '@/types/player';
import { UserProfile } from '@/types/profile';
import { getBufferProfile, detectPlayerCapabilities, DEFAULT_RETRY_CONFIG, PlayerRetryConfig } from '@/services/playerConfig';
import { verifyPlaybackAccess } from '@/services/playbackManager';

export type PlayerStateListener = (state: PlaybackState) => void;
export type PlayerErrorListener = (error: PlayerError | null) => void;
export type PlayerStatsListener = (stats: PlayerStats) => void;
export type TracksListener = (audio: AudioTrack[], subtitles: SubtitleTrack[], qualities: VideoQuality[]) => void;

export class PlayerEngineCore {
  private videoElement: HTMLVideoElement | null = null;
  private hls: Hls | null = null;
  private currentSource: StreamSource | null = null;
  private currentProfile: UserProfile | null = null;
  private currentState: PlaybackState = 'idle';
  private currentError: PlayerError | null = null;

  // Controle estrito de ciclo de vida e cancelamento por epoch
  private currentSessionEpoch = 0;

  // Gerenciamento de reconexão e recuperação
  private retryCount = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stallTimer: ReturnType<typeof setTimeout> | null = null;
  private mediaErrorRecoveryCount = 0;
  private retryConfig: PlayerRetryConfig = { ...DEFAULT_RETRY_CONFIG };

  // Ouvintes de eventos
  private stateListeners = new Set<PlayerStateListener>();
  private errorListeners = new Set<PlayerErrorListener>();
  private statsListeners = new Set<PlayerStatsListener>();
  private tracksListeners = new Set<TracksListener>();

  // Armazenamento de trilhas
  private audioTracks: AudioTrack[] = [];
  private subtitleTracks: SubtitleTrack[] = [];
  private videoQualities: VideoQuality[] = [];

  constructor(videoElement?: HTMLVideoElement | null) {
    if (videoElement) {
      this.attachVideoElement(videoElement);
    }
  }

  public attachVideoElement(video: HTMLVideoElement): void {
    if (this.videoElement === video) return;

    this.detachVideoElement();
    this.videoElement = video;
    this.registerVideoListeners(video);
  }

  public detachVideoElement(): void {
    if (!this.videoElement) return;

    this.unregisterVideoListeners(this.videoElement);
    this.videoElement = null;
  }

  /**
   * Registra ouvintes nativos do elemento de vídeo
   */
  private registerVideoListeners(video: HTMLVideoElement): void {
    video.addEventListener('play', this.onVideoPlay);
    video.addEventListener('playing', this.onVideoPlaying);
    video.addEventListener('pause', this.onVideoPause);
    video.addEventListener('waiting', this.onVideoWaiting);
    video.addEventListener('ended', this.onVideoEnded);
    video.addEventListener('timeupdate', this.onVideoTimeUpdate);
    video.addEventListener('error', this.onVideoNativeError);
  }

  private unregisterVideoListeners(video: HTMLVideoElement): void {
    video.removeEventListener('play', this.onVideoPlay);
    video.removeEventListener('playing', this.onVideoPlaying);
    video.removeEventListener('pause', this.onVideoPause);
    video.removeEventListener('waiting', this.onVideoWaiting);
    video.removeEventListener('ended', this.onVideoEnded);
    video.removeEventListener('timeupdate', this.onVideoTimeUpdate);
    video.removeEventListener('error', this.onVideoNativeError);
  }

  // Callbacks de eventos do elemento <video>
  private onVideoPlay = () => {
    if (this.currentState !== 'buffering' && this.currentState !== 'loading') {
      this.setState('playing');
    }
  };

  private onVideoPlaying = () => {
    this.clearStallTimer();
    this.setState('playing');
  };

  private onVideoPause = () => {
    if (this.currentState !== 'ended' && this.currentState !== 'error') {
      this.setState('paused');
    }
  };

  private onVideoWaiting = () => {
    if (this.currentState === 'playing') {
      this.setState('buffering');
      this.startStallWatchdog();
    }
  };

  private onVideoEnded = () => {
    this.setState('ended');
  };

  private onVideoTimeUpdate = () => {
    this.emitStats();
  };

  private onVideoNativeError = () => {
    if (!this.videoElement || !this.videoElement.error) return;
    const mediaError = this.videoElement.error;

    let code = 'MEDIA_ERR_UNKNOWN';
    let message = 'Erro desconhecido na reprodução de mídia.';

    switch (mediaError.code) {
      case mediaError.MEDIA_ERR_ABORTED:
        return; // Operação cancelada voluntariamente
      case mediaError.MEDIA_ERR_NETWORK:
        code = 'MEDIA_ERR_NETWORK';
        message = 'Falha de rede ao descarregar mídia.';
        break;
      case mediaError.MEDIA_ERR_DECODE:
        code = 'MEDIA_ERR_DECODE';
        message = 'Falha na decodificação do formato de vídeo.';
        break;
      case mediaError.MEDIA_ERR_SRC_NOT_SUPPORTED:
        code = 'MEDIA_ERR_SRC_NOT_SUPPORTED';
        message = 'Formato ou codec de mídia incompatível com este dispositivo.';
        break;
    }

    this.setError({
      code,
      category: 'media',
      message,
      details: mediaError.message,
      isRecoverable: false,
    });
  };

  /**
   * Inicia o carregamento seguro de uma nova fonte com autorização parental e invalidação por epoch
   */
  public async loadSource(
    source: StreamSource,
    profile: UserProfile,
    bufferOverride?: Partial<PlayerBufferProfile>
  ): Promise<boolean> {
    // Incremento de epoch: qualquer operação assíncrona anterior é imediatamente invalidada
    this.currentSessionEpoch += 1;
    const sessionEpoch = this.currentSessionEpoch;

    // Limpeza profunda de instâncias e timers anteriores antes de alocar nova sessão
    this.resetInternalState();

    this.currentSource = source;
    this.currentProfile = profile;
    this.setState('authorizing');

    // 1. Autorização Obrigatória no Plano de Controle (Fase 2B/2C)
    const access = await verifyPlaybackAccess(profile, {
      contentType: source.type,
      streamId: source.streamId,
      categoryId: source.categoryId,
    });

    // Se o usuário trocou de canal durante a requisição assíncrona, descarta sem executar
    if (this.currentSessionEpoch !== sessionEpoch) {
      return false;
    }

    if (!access.allowed) {
      this.setError({
        code: 'PARENTAL_BLOCKED',
        category: 'parental',
        message: access.message || 'Reprodução bloqueada pelo controle parental.',
        isRecoverable: false,
      });
      return false;
    }

    // 2. Inicialização do Elemento e Motor de Mídia
    if (!this.videoElement) {
      this.setError({
        code: 'NO_VIDEO_ELEMENT',
        category: 'unknown',
        message: 'Nenhum elemento de vídeo associado ao motor de reprodução.',
        isRecoverable: false,
      });
      return false;
    }

    this.setState('loading');
    const capabilities = detectPlayerCapabilities(this.videoElement);
    const bufferConfig = getBufferProfile(source.type, bufferOverride);

    // Rota 1: MP4 progressivo direto em filmes e séries
    const isDirectMp4 = source.format === 'mp4' || source.url.toLowerCase().endsWith('.mp4');

    if (isDirectMp4) {
      return this.loadNativeSource(source.url, sessionEpoch);
    }

    // Rota 2: Hls.js em navegadores baseados em Chromium / Android TV
    if (capabilities.canUseHlsJs) {
      return this.loadHlsSource(source.url, bufferConfig, sessionEpoch);
    }

    // Rota 3: HLS Nativo (Safari / iOS)
    if (capabilities.canUseNativeHls) {
      return this.loadNativeSource(source.url, sessionEpoch);
    }

    // Rota 4: Dispositivo sem suporte
    this.setError({
      code: 'UNSUPPORTED_BROWSER',
      category: 'unsupported',
      message: 'Este navegador ou dispositivo não possui suporte a reprodução HLS.',
      isRecoverable: false,
    });
    return false;
  }

  /**
   * Inicialização com Hls.js
   */
  private loadHlsSource(
    url: string,
    bufferConfig: PlayerBufferProfile,
    sessionEpoch: number
  ): boolean {
    if (!this.videoElement) return false;

    try {
      this.hls = new Hls({
        maxBufferLength: bufferConfig.maxBufferLength,
        maxMaxBufferLength: bufferConfig.maxMaxBufferLength,
        maxBufferSize: bufferConfig.maxBufferSize,
        backBufferLength: bufferConfig.backBufferLength,
        lowLatencyMode: bufferConfig.lowLatencyMode,
        enableWorker: bufferConfig.enableWorker,
        autoStartLoad: true,
      });

      this.hls.attachMedia(this.videoElement);

      this.hls.on(Hls.Events.MEDIA_ATTACHED, () => {
        if (this.currentSessionEpoch !== sessionEpoch || !this.hls) return;
        this.hls.loadSource(url);
      });

      this.hls.on(Hls.Events.MANIFEST_PARSED, (_event, data) => {
        if (this.currentSessionEpoch !== sessionEpoch) return;

        // Atualiza qualidades de vídeo
        this.videoQualities = data.levels.map((level, index) => ({
          id: index,
          name: level.height ? `${level.height}p` : `Qualidade ${index + 1}`,
          width: level.width,
          height: level.height,
          bitrate: level.bitrate,
        }));

        this.emitTracks();

        // Seek inicial se for VOD e houver progresso salvo
        if (this.currentSource?.initialProgressSeconds && this.videoElement) {
          this.videoElement.currentTime = this.currentSource.initialProgressSeconds;
        }

        // Inicia reprodução
        this.play();
      });

      this.hls.on(Hls.Events.AUDIO_TRACKS_UPDATED, (_event, data) => {
        if (this.currentSessionEpoch !== sessionEpoch) return;
        this.audioTracks = data.audioTracks.map((track) => ({
          id: track.id,
          name: track.name || track.lang || `Áudio ${track.id + 1}`,
          lang: track.lang,
          default: track.default,
        }));
        this.emitTracks();
      });

      this.hls.on(Hls.Events.SUBTITLE_TRACKS_UPDATED, (_event, data) => {
        if (this.currentSessionEpoch !== sessionEpoch) return;
        this.subtitleTracks = data.subtitleTracks.map((track) => ({
          id: track.id,
          name: track.name || track.lang || `Legenda ${track.id + 1}`,
          lang: track.lang,
          default: track.default,
        }));
        this.emitTracks();
      });

      this.hls.on(Hls.Events.ERROR, (_event, errorData) => {
        if (this.currentSessionEpoch !== sessionEpoch) return;
        this.handleHlsError(errorData);
      });

      return true;
    } catch (err: unknown) {
      this.setError({
        code: 'HLS_INIT_EXCEPTION',
        category: 'media',
        message: 'Falha ao instanciar o motor HLS.',
        details: err instanceof Error ? err.message : String(err),
        isRecoverable: false,
      });
      return false;
    }
  }

  /**
   * Inicialização com tag <video> nativa (MP4 ou Safari HLS)
   */
  private loadNativeSource(url: string, sessionEpoch: number): boolean {
    if (!this.videoElement) return false;

    try {
      this.videoElement.src = url;
      this.videoElement.load();

      if (this.currentSource?.initialProgressSeconds) {
        this.videoElement.currentTime = this.currentSource.initialProgressSeconds;
      }

      if (this.currentSessionEpoch === sessionEpoch) {
        this.play();
      }

      return true;
    } catch (err: unknown) {
      this.setError({
        code: 'NATIVE_LOAD_FAILED',
        category: 'media',
        message: 'Falha ao carregar stream nativamente.',
        details: err instanceof Error ? err.message : String(err),
        isRecoverable: false,
      });
      return false;
    }
  }

  /**
   * Gerenciamento e máquina de recuperação de erros HLS
   */
  private handleHlsError(data: ErrorData): void {
    const isFatal = data.fatal;
    const responseStatus = data.response?.code;

    // 1. Erros HTTP Não Recuperáveis (403 Proibido, 404 Não Encontrado, 410 Expirado)
    if (responseStatus === 403 || responseStatus === 404 || responseStatus === 410) {
      this.destroyHls();
      this.setError({
        code: `HTTP_${responseStatus}`,
        category: 'network',
        message:
          responseStatus === 404
            ? 'Canal ou conteúdo não encontrado no servidor do provedor.'
            : 'Acesso recusado pelo provedor. Verifique o status da assinatura.',
        httpStatus: responseStatus,
        isRecoverable: false,
      });
      return;
    }

    if (!isFatal) {
      // Erro não-fatal gerenciado internamente pelo Hls.js
      return;
    }

    // 2. Erros Fatais de Rede: recuperação progressiva com Backoff Exponencial
    if (data.type === ErrorTypes.NETWORK_ERROR) {
      if (this.retryCount < this.retryConfig.maxAttempts) {
        this.retryCount += 1;
        const delay = Math.min(
          this.retryConfig.initialDelayMs * Math.pow(this.retryConfig.backoffFactor, this.retryCount - 1),
          this.retryConfig.maxDelayMs
        );

        this.setState('buffering');
        this.retryTimer = setTimeout(() => {
          if (this.hls) {
            this.hls.startLoad();
          }
        }, delay);
        return;
      }

      // Limite de retries excedido
      this.destroyHls();
      this.setError({
        code: 'NETWORK_RETRY_EXCEEDED',
        category: 'network',
        message: 'Conexão interrompida com o servidor de streaming.',
        details: 'Número máximo de tentativas de reconexão esgotado.',
        isRecoverable: false,
      });
      return;
    }

    // 3. Erros Fatais de Mídia
    if (data.type === ErrorTypes.MEDIA_ERROR) {
      if (this.mediaErrorRecoveryCount === 0 && this.hls) {
        this.mediaErrorRecoveryCount += 1;
        this.hls.recoverMediaError();
        return;
      }

      // Se falhar uma segunda vez e for erro específico de codec de áudio
      const details = data.details || '';
      const isAudioCodecError =
        details.includes('audio') || details.includes('aac') || details.includes('bufferAddCodecError');

      if (this.mediaErrorRecoveryCount === 1 && isAudioCodecError && this.hls) {
        this.mediaErrorRecoveryCount += 1;
        this.hls.swapAudioCodec();
        this.hls.recoverMediaError();
        return;
      }

      // Falha definitiva de mídia/decodificação
      this.destroyHls();
      this.setError({
        code: 'MEDIA_DECODE_FATAL',
        category: 'media',
        message: 'Falha fatal na decodificação de vídeo do stream.',
        details: data.details,
        isRecoverable: false,
      });
      return;
    }

    // 4. Outros erros fatais irrecuperáveis
    this.destroyHls();
    this.setError({
      code: 'FATAL_UNKNOWN_ERROR',
      category: 'unknown',
      message: 'Ocorreu um erro irrecuperável durante a reprodução.',
      details: data.details,
      isRecoverable: false,
    });
  }

  /**
   * Monitoramento de congelamento de buffer (Stall Watchdog) em canais ao vivo
   */
  private startStallWatchdog(): void {
    this.clearStallTimer();

    // Aplica-se primordialmente a Live Streams
    if (this.currentSource?.type !== 'live') return;

    this.stallTimer = setTimeout(() => {
      if (this.hls && this.currentState === 'buffering') {
        // Força resync saltando para a borda ao vivo
        const livePos = this.hls.liveSyncPosition;
        if (livePos !== null && this.videoElement) {
          this.videoElement.currentTime = livePos;
        }
        this.hls.startLoad();
      }
    }, this.retryConfig.stallTimeoutMs);
  }

  private clearStallTimer(): void {
    if (this.stallTimer) {
      clearTimeout(this.stallTimer);
      this.stallTimer = null;
    }
  }

  private clearRetryTimer(): void {
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
  }

  /**
   * Controle de Reprodução
   */
  public play(): void {
    if (this.videoElement) {
      this.videoElement.play().catch(() => {
        // Bloqueio comum de autoplay por política do navegador
        this.setState('paused');
      });
    }
  }

  public pause(): void {
    if (this.videoElement) {
      this.videoElement.pause();
    }
  }

  public seek(seconds: number): void {
    if (this.videoElement) {
      this.videoElement.currentTime = Math.max(0, seconds);
    }
  }

  public setVolume(volume: number): void {
    if (this.videoElement) {
      this.videoElement.volume = Math.max(0, Math.min(1, volume));
    }
  }

  public setMuted(muted: boolean): void {
    if (this.videoElement) {
      this.videoElement.muted = muted;
    }
  }

  /**
   * Gerenciamento de Trilhas e Qualidades
   */
  public setAudioTrack(id: number): void {
    if (this.hls) {
      this.hls.audioTrack = id;
    }
  }

  public setSubtitleTrack(id: number): void {
    if (this.hls) {
      this.hls.subtitleTrack = id;
    }
  }

  public setVideoQuality(id: number): void {
    if (this.hls) {
      this.hls.currentLevel = id; // -1 = Auto
    }
  }

  public getAudioTracks(): AudioTrack[] {
    return this.audioTracks;
  }

  public getSubtitleTracks(): SubtitleTrack[] {
    return this.subtitleTracks;
  }

  public getVideoQualities(): VideoQuality[] {
    return this.videoQualities;
  }

  public getCurrentState(): PlaybackState {
    return this.currentState;
  }

  public getCurrentProfile(): UserProfile | null {
    return this.currentProfile;
  }

  public getCurrentSource(): StreamSource | null {
    return this.currentSource;
  }

  public getCurrentError(): PlayerError | null {
    return this.currentError;
  }

  /**
   * Limpeza de estado interno entre canais sem desmontar o elemento de vídeo
   */
  private resetInternalState(): void {
    this.clearRetryTimer();
    this.clearStallTimer();
    this.retryCount = 0;
    this.mediaErrorRecoveryCount = 0;
    this.currentError = null;

    this.audioTracks = [];
    this.subtitleTracks = [];
    this.videoQualities = [];

    this.destroyHls();

    if (this.videoElement) {
      this.videoElement.pause();
      this.videoElement.removeAttribute('src');
      this.videoElement.load();
    }
  }

  private destroyHls(): void {
    if (this.hls) {
      this.hls.stopLoad();
      this.hls.detachMedia();
      this.hls.destroy();
      this.hls = null;
    }
  }

  /**
   * Desmontagem Completa e Liberação de Recursos
   */
  public destroy(): void {
    // Invalida epoch para qualquer promessa pendente
    this.currentSessionEpoch += 1;

    this.resetInternalState();
    this.detachVideoElement();

    this.stateListeners.clear();
    this.errorListeners.clear();
    this.statsListeners.clear();
    this.tracksListeners.clear();

    this.currentState = 'idle';
  }

  /**
   * Subscrições e Notificações de Estado
   */
  private setState(state: PlaybackState): void {
    if (this.currentState === state) return;
    this.currentState = state;
    this.stateListeners.forEach((listener) => listener(state));
  }

  private setError(error: PlayerError | null): void {
    this.currentError = error;
    if (error) {
      this.setState('error');
    }
    this.errorListeners.forEach((listener) => listener(error));
  }

  private emitTracks(): void {
    this.tracksListeners.forEach((l) => l(this.audioTracks, this.subtitleTracks, this.videoQualities));
  }

  private emitStats(): void {
    if (!this.videoElement) return;

    let bufferedSeconds = 0;
    const time = this.videoElement.currentTime;
    const buffered = this.videoElement.buffered;

    for (let i = 0; i < buffered.length; i++) {
      if (buffered.start(i) <= time && time <= buffered.end(i)) {
        bufferedSeconds = buffered.end(i) - time;
        break;
      }
    }

    const stats: PlayerStats = {
      currentTime: time,
      duration: this.videoElement.duration || 0,
      bufferedSeconds: Math.max(0, bufferedSeconds),
      bandwidthEstimate: this.hls?.bandwidthEstimate,
    };

    this.statsListeners.forEach((listener) => listener(stats));
  }

  public onStateChange(listener: PlayerStateListener): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  public onError(listener: PlayerErrorListener): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  public onStats(listener: PlayerStatsListener): () => void {
    this.statsListeners.add(listener);
    return () => this.statsListeners.delete(listener);
  }

  public onTracks(listener: TracksListener): () => void {
    this.tracksListeners.add(listener);
    return () => this.tracksListeners.delete(listener);
  }
}
