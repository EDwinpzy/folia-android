import { OnlineProviderError } from '../../../types/onlineMusic';
import { readProviderSessionValue } from '../providerStorage';
import { requestKugou } from './kugouTransport';

// src/services/onlineMusic/kugou/kugouSessionRefresh.ts
// Periodic keep-alive for KuGou sessions (every 6 hours + foreground/network recovery) so
// long-lived Android TV/car/web sessions rotate tokens before KuGou rejects them with 20018.

export const KUGOU_SESSION_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000;

let timer: ReturnType<typeof setInterval> | null = null;
let listenersAttached = false;
let lastAttemptAt = 0;
let lastSuccessAt = 0;
let running: Promise<void> | null = null;
let routeMissing = false;

const hasKugouSession = (): boolean => Boolean(
    (readProviderSessionValue('kugou', 'userid') || '').trim(),
);

const isDue = (): boolean => {
    const ref = Math.max(lastSuccessAt, lastAttemptAt);
    return ref === 0 || (Date.now() - ref) >= KUGOU_SESSION_REFRESH_INTERVAL_MS;
};

const refreshOnce = async (): Promise<void> => {
    if (routeMissing || !hasKugouSession()) return;
    const userId = (readProviderSessionValue('kugou', 'userid') || '').trim();
    const token = (readProviderSessionValue('kugou', 'token') || '').trim();
    if (!userId) return;
    lastAttemptAt = Date.now();
    try {
        const response = await requestKugou<any>('login_token', {
            userid: userId,
            ...(token ? { token } : {}),
        });
        const body = response?.data ?? response;
        const status = Number(response?.status ?? body?.status ?? 0);
        const errorCode = Number(response?.error_code ?? response?.errcode ?? body?.error_code ?? body?.errcode ?? 0);
        if (errorCode === 152 || errorCode === 20018) {
            stopKugouSessionRefresh();
            console.warn('[KugouProvider] session-refresh:expired', { errorCode });
            return;
        }
        if (status === 1 || (typeof body?.token === 'string' && body.token.trim())) {
            lastSuccessAt = Date.now();
            console.info('[KugouProvider] session-refresh:ok');
        }
    } catch (error) {
        if (error instanceof OnlineProviderError && error.code === 'unsupported') {
            routeMissing = true;
            stopKugouSessionRefresh();
            return;
        }
        if (error instanceof OnlineProviderError && error.code === 'auth-required') {
            stopKugouSessionRefresh();
            console.warn('[KugouProvider] session-refresh:auth-required', error);
            return;
        }
        console.warn('[KugouProvider] session-refresh:failed', error);
    }
};

/** Trigger one deduplicated refresh request. */
export const refreshKugouSession = (): Promise<void> => {
    running ??= refreshOnce().finally(() => { running = null; });
    return running;
};

const triggerIfDue = (): void => {
    if (!hasKugouSession()) {
        stopKugouSessionRefresh();
        return;
    }
    if (isDue()) void refreshKugouSession();
};

const handleVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') triggerIfDue();
};

const handleOnline = (): void => {
    triggerIfDue();
};

const detachListeners = (): void => {
    if (!listenersAttached) return;
    listenersAttached = false;
    if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
    if (typeof window !== 'undefined') {
        window.removeEventListener('online', handleOnline);
    }
};

/** Keep the active KuGou session fresh across timer, foreground, and network recovery. */
export const keepKugouSessionFresh = (): void => {
    if (routeMissing || !hasKugouSession()) return;
    if (!timer) {
        timer = setInterval(triggerIfDue, KUGOU_SESSION_REFRESH_INTERVAL_MS);
    }
    if (!listenersAttached) {
        listenersAttached = true;
        if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', handleVisibilityChange);
        }
        if (typeof window !== 'undefined') {
            window.addEventListener('online', handleOnline);
        }
    }
    if (isDue()) void refreshKugouSession();
};

/** Stop periodic KuGou session refresh on sign-out or confirmed expiry. */
export const stopKugouSessionRefresh = (): void => {
    if (timer) clearInterval(timer);
    timer = null;
    detachListeners();
    lastAttemptAt = 0;
    lastSuccessAt = 0;
};

/** Test helper to reset module state across cases. */
export const resetKugouSessionRefresh = (): void => {
    stopKugouSessionRefresh();
    running = null;
    routeMissing = false;
};
