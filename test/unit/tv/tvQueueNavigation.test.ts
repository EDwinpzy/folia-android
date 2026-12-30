import { describe, expect, it } from 'vitest';
import {
    nextTvQueueStep,
    previousTvQueueStep,
    shouldLoopTvCurrentTrack,
} from '@/tv/model/tvQueueNavigation';

// test/unit/tv/tvQueueNavigation.test.ts
// TV's queue follows the shared loop modes; Personal FM still fetches past its first batch.

describe('TV queue navigation', () => {
    it('loops the current track only in single-track mode outside Personal FM', () => {
        expect(shouldLoopTvCurrentTrack('one', false)).toBe(true);
        expect(shouldLoopTvCurrentTrack('one', true)).toBe(false);
        expect(shouldLoopTvCurrentTrack('all', false)).toBe(false);
        expect(shouldLoopTvCurrentTrack('off', false)).toBe(false);
    });

    it('wraps an ordinary queue only in list-loop mode', () => {
        expect(nextTvQueueStep(3, 2, false, 'all')).toEqual({ type: 'play', index: 0 });
        expect(previousTvQueueStep(3, 0, false, 'all')).toEqual({ type: 'play', index: 2 });
    });

    it('stops at queue edges when looping is off', () => {
        expect(nextTvQueueStep(3, 2, false, 'off')).toEqual({ type: 'none' });
        expect(previousTvQueueStep(3, 0, false, 'off')).toEqual({ type: 'none' });
        expect(nextTvQueueStep(3, 0, false, 'off')).toEqual({ type: 'play', index: 1 });
        expect(previousTvQueueStep(3, 1, false, 'off')).toEqual({ type: 'play', index: 0 });
    });

    it('treats manual skips at the edges like loop-off in single-track mode', () => {
        expect(nextTvQueueStep(3, 0, false, 'one')).toEqual({ type: 'play', index: 1 });
        expect(nextTvQueueStep(3, 2, false, 'one')).toEqual({ type: 'none' });
        expect(previousTvQueueStep(3, 0, false, 'one')).toEqual({ type: 'none' });
    });

    it('fetches a new Personal FM batch instead of replaying the first track', () => {
        const visited: number[] = [];
        let index = 0;
        let step = nextTvQueueStep(3, index, true, 'all');
        while (step.type === 'play') {
            visited.push(step.index);
            index = step.index;
            step = nextTvQueueStep(3, index, true, 'all');
        }

        expect(visited).toEqual([1, 2]);
        expect(step).toEqual({ type: 'fetch-personal-fm' });
    });

    it('keeps Personal FM advancing even when the shared mode is single-track loop', () => {
        expect(nextTvQueueStep(3, 1, true, 'one')).toEqual({ type: 'play', index: 2 });
        expect(nextTvQueueStep(3, 2, true, 'one')).toEqual({ type: 'fetch-personal-fm' });
    });

    it('does not wrap backwards to the tail of a Personal FM batch', () => {
        expect(previousTvQueueStep(3, 0, true, 'all')).toEqual({ type: 'none' });
        expect(previousTvQueueStep(3, 1, true, 'all')).toEqual({ type: 'play', index: 0 });
    });
});
