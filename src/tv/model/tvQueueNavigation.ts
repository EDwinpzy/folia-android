import type { StageLoopMode } from '../../types';
import { nextQueueIndex, prevQueueIndex, queueLoopMode } from '../../utils/playbackNeighbors';
// src/tv/model/tvQueueNavigation.ts
// TV queue steps use the shared loop rules, while Personal FM asks for a new batch at the tail.

export type TvQueueStep =
    | { type: 'play'; index: number }
    | { type: 'fetch-personal-fm' }
    | { type: 'none' };

export const shouldLoopTvCurrentTrack = (
    loopMode: StageLoopMode,
    isPersonalFm: boolean,
): boolean => loopMode === 'one' && !isPersonalFm;

export const nextTvQueueStep = (
    queueLength: number,
    currentIndex: number,
    isPersonalFm: boolean,
    loopMode: StageLoopMode,
): TvQueueStep => {
    if (queueLength <= 0) return { type: 'none' };
    const nextIndex = nextQueueIndex(
        queueLength,
        currentIndex,
        queueLoopMode(loopMode, isPersonalFm),
    );
    if (nextIndex >= 0) return { type: 'play', index: nextIndex };
    return isPersonalFm ? { type: 'fetch-personal-fm' } : { type: 'none' };
};

export const previousTvQueueStep = (
    queueLength: number,
    currentIndex: number,
    isPersonalFm: boolean,
    loopMode: StageLoopMode,
): TvQueueStep => {
    if (queueLength <= 0) return { type: 'none' };
    const previousIndex = prevQueueIndex(
        queueLength,
        currentIndex,
        queueLoopMode(loopMode, isPersonalFm),
    );
    return previousIndex >= 0 ? { type: 'play', index: previousIndex } : { type: 'none' };
};
