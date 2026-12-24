import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    createTvPlaybackHorizontalGesture,
    TV_SEEK_DOUBLE_TAP_MS,
    TV_SEEK_HOLD_MS,
} from '@/tv/input/tvPlaybackHorizontalGesture';

// Exercise all three gestures with fake timers, including cancellation and release.
describe('TV full-screen horizontal gestures', () => {
    const setup = () => ({
        gesture: createTvPlaybackHorizontalGesture(),
        actions: { seekBy: vi.fn(), skipPrevious: vi.fn(), next: vi.fn() },
    });

    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it.each([['left', -10], ['right', 10]] as const)('seeks once for a single %s tap', (direction, offset) => {
        const { gesture, actions } = setup();
        gesture.press(direction, actions);
        gesture.release(direction, actions);
        expect(actions.seekBy).not.toHaveBeenCalled();
        vi.advanceTimersByTime(TV_SEEK_DOUBLE_TAP_MS);
        expect(actions.seekBy).toHaveBeenCalledExactlyOnceWith(offset);
    });

    it.each([['left', 'skipPrevious'], ['right', 'next']] as const)('skips a track for a double %s tap', (direction, skip) => {
        const { gesture, actions } = setup();
        gesture.press(direction, actions);
        gesture.release(direction, actions);
        vi.advanceTimersByTime(100);
        gesture.press(direction, actions);
        gesture.release(direction, actions);
        vi.advanceTimersByTime(TV_SEEK_DOUBLE_TAP_MS);
        expect(actions[skip]).toHaveBeenCalledTimes(1);
        expect(actions.seekBy).not.toHaveBeenCalled();
    });

    it.each([['left', -3], ['right', 3]] as const)('seeks repeatedly on %s hold until release', (direction, step) => {
        const { gesture, actions } = setup();
        gesture.press(direction, actions);
        vi.advanceTimersByTime(TV_SEEK_HOLD_MS - 1);
        expect(actions.seekBy).not.toHaveBeenCalled();
        vi.advanceTimersByTime(401);
        gesture.release(direction, actions);
        vi.advanceTimersByTime(1_000);
        expect(actions.seekBy.mock.calls).toEqual([[step], [step], [step]]);
        expect(actions.next).not.toHaveBeenCalled();
        expect(actions.skipPrevious).not.toHaveBeenCalled();
    });

    it('commits a released tap before handling another player control', () => {
        const { gesture, actions } = setup();
        gesture.press('right', actions);
        gesture.release('right', actions);
        gesture.finish(actions);
        vi.advanceTimersByTime(1_000);
        expect(actions.seekBy).toHaveBeenCalledExactlyOnceWith(10);
    });

    it('cancels a pending tap and stops a hold when leaving the player', () => {
        const { gesture, actions } = setup();
        gesture.press('right', actions);
        gesture.release('right', actions);
        gesture.clear();
        vi.advanceTimersByTime(1_000);
        expect(actions.seekBy).not.toHaveBeenCalled();
        gesture.press('right', actions);
        vi.advanceTimersByTime(TV_SEEK_HOLD_MS);
        gesture.clear();
        vi.advanceTimersByTime(1_000);
        expect(actions.seekBy).toHaveBeenCalledExactlyOnceWith(3);
    });
});
