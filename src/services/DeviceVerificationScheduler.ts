import { VerifyRpcResult } from '@/types/device';
import { isOperationsBlocked } from './networkTolerance';
import { verifyDeviceSession } from './deviceVerificationService';

export type SchedulerState = 'IDLE' | 'VERIFYING' | 'BACKOFF_WAITING' | 'BLOCKED_OFFLINE' | 'TERMINATED';

export interface SchedulerCallbacks {
  onSessionActive?: (deviceId: string) => void;
  onSessionRevoked?: (revokedAt?: string) => void;
  onFingerprintMismatch?: () => void;
  onSubscriptionInactive?: (message: string) => void;
  onAuthFailed?: () => void;
  onDeviceNotFound?: () => void;
  onToleranceWarning?: (delayMs: number) => void;
  onOperationsBlocked?: () => void;
}

export class DeviceVerificationScheduler {
  private static instance: DeviceVerificationScheduler | null = null;

  private state: SchedulerState = 'IDLE';
  private sessionEpoch = 0;
  private currentUserId: string | null = null;
  private currentDeviceId: string | null = null;
  private currentFingerprintHash: string | null = null;
  private callbacks: SchedulerCallbacks = {};

  // Mutex de transporte global: serializa qualquer RPC na rede e impede concorrencia fisica
  private transportMutex: Promise<void> = Promise.resolve();
  private activeAbortController: AbortController | null = null;
  private hasPendingCheck = false;
  private activeTimerId: number | null = null;
  private consecutiveFailures = 0;
  private lastEventCheckTimestamp = 0;

  private readonly BACKOFF_SCHEDULE_MS = [2000, 4000, 8000, 16000, 60000];
  private readonly NORMAL_INTERVAL_MS = 300000;

  private boundOnVisibilityChange: () => void;
  private boundOnOnline: () => void;

  private constructor() {
    this.boundOnVisibilityChange = this.handleVisibilityChange.bind(this);
    this.boundOnOnline = this.handleOnline.bind(this);
  }

  public static getInstance(): DeviceVerificationScheduler {
    if (!DeviceVerificationScheduler.instance) {
      DeviceVerificationScheduler.instance = new DeviceVerificationScheduler();
    }
    return DeviceVerificationScheduler.instance;
  }

  public start(
    userId: string,
    deviceId: string,
    fingerprintHash: string,
    callbacks: SchedulerCallbacks
  ): void {
    this.stop();

    this.sessionEpoch += 1;
    this.currentUserId = userId;
    this.currentDeviceId = deviceId;
    this.currentFingerprintHash = fingerprintHash;
    this.callbacks = callbacks;
    this.consecutiveFailures = 0;
    this.state = 'IDLE';

    if (typeof window !== 'undefined') {
      document.addEventListener('visibilitychange', this.boundOnVisibilityChange);
      window.addEventListener('online', this.boundOnOnline);
    }

    this.enqueueVerification(this.sessionEpoch);
  }

  public stop(): void {
    this.sessionEpoch += 1; // Invalida qualquer resposta em voo imediatamente
    this.clearTimer();

    if (this.activeAbortController) {
      this.activeAbortController.abort();
      this.activeAbortController = null;
    }

    this.state = 'TERMINATED';
    this.hasPendingCheck = false;
    this.currentUserId = null;
    this.currentDeviceId = null;
    this.currentFingerprintHash = null;
    this.callbacks = {};

    if (typeof window !== 'undefined') {
      document.removeEventListener('visibilitychange', this.boundOnVisibilityChange);
      window.removeEventListener('online', this.boundOnOnline);
    }
  }

  public requestVerification(): void {
    if (this.state === 'TERMINATED' || !this.currentUserId || !this.currentDeviceId) return;

    if (this.state === 'VERIFYING') {
      this.hasPendingCheck = true;
      return;
    }

    this.enqueueVerification(this.sessionEpoch);
  }

  private enqueueVerification(epoch: number): void {
    this.transportMutex = this.transportMutex
      .catch(() => {})
      .then(async () => {
        if (epoch !== this.sessionEpoch || this.state === 'TERMINATED') {
          return;
        }
        await this.performVerificationFlight(epoch);
      });
  }

  private async performVerificationFlight(epoch: number): Promise<void> {
    if (!this.currentUserId || !this.currentDeviceId || !this.currentFingerprintHash) return;

    this.clearTimer();
    this.state = 'VERIFYING';

    const userId = this.currentUserId;
    const deviceId = this.currentDeviceId;
    const fingerprintHash = this.currentFingerprintHash;
    const abortController = new AbortController();
    this.activeAbortController = abortController;

    let result: VerifyRpcResult;

    try {
      result = await verifyDeviceSession(userId, deviceId, fingerprintHash, abortController.signal);
    } catch {
      result = { ok: false, status: 'UNEXPECTED_ERROR', message: 'Exceção crítica local no scheduler.' };
    } finally {
      this.activeAbortController = null;
    }

    // Se a sessão mudou ou stop() foi chamado durante a RPC, o resultado é sumariamente DESCARTADO
    const currentState = this.state as SchedulerState;
    if (epoch !== this.sessionEpoch || currentState === 'TERMINATED') {
      return;
    }

    this.processResult(result, epoch);

    const postState = this.state as SchedulerState;
    if (this.hasPendingCheck && postState !== 'TERMINATED') {
      this.hasPendingCheck = false;
      const delay = postState === 'BACKOFF_WAITING' ? this.calculateBackoffDelay() : 0;
      this.scheduleNext(delay, epoch);
    }
  }

  private processResult(res: VerifyRpcResult, epoch: number): void {
    const userId = this.currentUserId!;
    const deviceId = this.currentDeviceId!;

    if (res.ok && res.status === 'active') {
      this.consecutiveFailures = 0;
      this.state = 'IDLE';
      this.callbacks.onSessionActive?.(res.deviceId || deviceId);
      this.scheduleNext(this.NORMAL_INTERVAL_MS, epoch);
      return;
    }

    if (!res.ok) {
      switch (res.status) {
        case 'revoked': {
          const cb = this.callbacks.onSessionRevoked;
          const revokedAt = res.revokedAt;
          this.stop();
          cb?.(revokedAt);
          break;
        }

        case 'fingerprint_mismatch': {
          const cb = this.callbacks.onFingerprintMismatch;
          this.stop();
          cb?.();
          break;
        }

        case 'subscription_inactive': {
          const cb = this.callbacks.onSubscriptionInactive;
          const msg = res.message;
          this.stop();
          cb?.(msg);
          break;
        }

        case 'AUTH_FAILED': {
          const cb = this.callbacks.onAuthFailed;
          this.stop();
          cb?.();
          break;
        }

        case 'not_found':
        case 'invalid_device_id':
        case 'invalid_fingerprint': {
          const cb = this.callbacks.onDeviceNotFound;
          this.stop();
          cb?.();
          break;
        }

        case 'inconsistent_state':
        case 'NETWORK_ERROR':
        case 'SERVER_ERROR':
        case 'UNEXPECTED_ERROR': {
          this.consecutiveFailures += 1;
          const blocked = isOperationsBlocked(userId, deviceId);

          if (!blocked) {
            this.state = 'BACKOFF_WAITING';
            const delay = this.calculateBackoffDelay();
            this.callbacks.onToleranceWarning?.(delay);
            this.scheduleNext(delay, epoch);
          } else {
            this.state = 'BLOCKED_OFFLINE';
            this.callbacks.onOperationsBlocked?.();
            this.scheduleNext(this.BACKOFF_SCHEDULE_MS[this.BACKOFF_SCHEDULE_MS.length - 1], epoch);
          }
          break;
        }
      }
    }
  }

  private calculateBackoffDelay(): number {
    const index = Math.min(this.consecutiveFailures - 1, this.BACKOFF_SCHEDULE_MS.length - 1);
    return this.BACKOFF_SCHEDULE_MS[Math.max(0, index)];
  }

  private scheduleNext(delayMs: number, epoch: number): void {
    this.clearTimer();
    if (this.state === 'TERMINATED' || epoch !== this.sessionEpoch) return;

    this.activeTimerId = window.setTimeout(() => {
      this.activeTimerId = null;
      this.enqueueVerification(epoch);
    }, delayMs);
  }

  private clearTimer(): void {
    if (this.activeTimerId !== null) {
      clearTimeout(this.activeTimerId);
      this.activeTimerId = null;
    }
  }

  private handleVisibilityChange(): void {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      const now = Date.now();
      if (now - this.lastEventCheckTimestamp < 2000) return;
      this.lastEventCheckTimestamp = now;

      if (this.state === 'BACKOFF_WAITING' || this.state === 'BLOCKED_OFFLINE') {
        this.requestVerification();
      }
    }
  }

  private handleOnline(): void {
    const now = Date.now();
    if (now - this.lastEventCheckTimestamp < 2000) return;
    this.lastEventCheckTimestamp = now;

    this.consecutiveFailures = 0;
    this.requestVerification();
  }
}
