import { describe, expect, it } from 'vitest';
import { nextTvQueueStep, previousTvQueueStep } from '@/tv/model/tvQueueNavigation';

// test/unit/tv/tvQueueNavigation.test.ts
// TV's queue must wrap only for ordinary playback; Personal FM has to fetch past its first batch.

describe('TV queue navigation', () => {
    it('wraps an ordinary queue from its last track to its first', () => {
        expect(nextTvQueueStep(3, 2, false)).toEqual({ type: 'play', index: 0 });
        expect(previousTvQueueStep(3, 0, false)).toEqual({ type: 'play', index: 2 });
    });

    it('fetches a new Personal FM batch instead of replaying the first track', () => {
        const visited: number[] = [];
        let index = 0;
        let step = nextTvQueueStep(3, index, true);
        while (step.type === 'play') {
            visited.push(step.index);
            index = step.index;
            step = nextTvQueueStep(3, index, true);
        }

        expect(visited).toEqual([1, 2]);
        expect(step).toEqual({ type: 'fetch-personal-fm' });
    });

    it('does not wrap backwards to the tail of a Personal FM batch', () => {
        expect(previousTvQueueStep(3, 0, true)).toEqual({ type: 'none' });
        expect(previousTvQueueStep(3, 1, true)).toEqual({ type: 'play', index: 0 });
    });
});
