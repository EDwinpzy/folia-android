import type { TvRemoteAction } from './tvKeys';

// Resolves horizontal presses on the full-screen TV player before dispatching playback actions.
export const TV_SEEK_HOLD_MS = 420;
export const TV_SEEK_DOUBLE_TAP_MS = 320;
const HOLD_SEEK_INTERVAL_MS = 200;
const HOLD_SEEK_STEP_SECONDS = 3;
const TAP_SEEK_STEP_SECONDS = 10;

export type TvHorizontalDirection = Extract<TvRemoteAction, 'left' | 'right'>;

type PlaybackActions = {
    seekBy: (seconds: number) => void;
    skipPrevious: () => void;
    next: () => void;
};

export const createTvPlaybackHorizontalGesture = () => {
    let held: { direction: TvHorizontalDirection; doubleTap: boolean; seeking: boolean } | null = null;
    let pending: TvHorizontalDirection | null = null;
    let holdTimer: ReturnType<typeof setTimeout> | undefined;
    let repeatTimer: ReturnType<typeof setInterval> | undefined;
    let tapTimer: ReturnType<typeof setTimeout> | undefined;

    const stopHold = () => {
        clearTimeout(holdTimer);
        clearInterval(repeatTimer);
        held = null;
    };

    const clearTap = () => {
        clearTimeout(tapTimer);
        pending = null;
    };

    const seek = (direction: TvHorizontalDirection, seconds: number, actions: PlaybackActions) => {
        actions.seekBy(direction === 'left' ? -seconds : seconds);
    };

    return {
        press(direction: TvHorizontalDirection, actions: PlaybackActions) {
            if (held?.direction === direction) return;
            stopHold();
            const doubleTap = pending === direction;
            if (pending && !doubleTap) seek(pending, TAP_SEEK_STEP_SECONDS, actions);
            clearTap();

            const press = { direction, doubleTap, seeking: false };
            held = press;
            holdTimer = setTimeout(() => {
                press.seeking = true;
                const step = () => seek(direction, HOLD_SEEK_STEP_SECONDS, actions);
                step();
                repeatTimer = setInterval(step, HOLD_SEEK_INTERVAL_MS);
            }, TV_SEEK_HOLD_MS);
        },
        release(direction: TvHorizontalDirection, actions: PlaybackActions) {
            const press = held;
            if (!press || press.direction !== direction) return;
            stopHold();
            if (press.seeking) return;
            if (press.doubleTap) {
                if (direction === 'left') actions.skipPrevious();
                else actions.next();
                return;
            }
            pending = direction;
            tapTimer = setTimeout(() => {
                clearTap();
                seek(direction, TAP_SEEK_STEP_SECONDS, actions);
            }, TV_SEEK_DOUBLE_TAP_MS);
        },
        finish(actions: PlaybackActions) {
            const direction = pending;
            stopHold();
            clearTap();
            if (direction) seek(direction, TAP_SEEK_STEP_SECONDS, actions);
        },
        clear: () => {
            stopHold();
            clearTap();
        },
    };
};
