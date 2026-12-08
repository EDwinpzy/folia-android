// src/tv/model/tvQueueNavigation.ts
// TV queue steps: ordinary queues wrap, while Personal FM asks for a new batch at the tail.

export type TvQueueStep =
    | { type: 'play'; index: number }
    | { type: 'fetch-personal-fm' }
    | { type: 'none' };

export const nextTvQueueStep = (
    queueLength: number,
    currentIndex: number,
    isPersonalFm: boolean,
): TvQueueStep => {
    if (queueLength <= 0) return { type: 'none' };
    const nextIndex = currentIndex < 0 ? 0 : currentIndex + 1;
    if (nextIndex < queueLength) return { type: 'play', index: nextIndex };
    return isPersonalFm ? { type: 'fetch-personal-fm' } : { type: 'play', index: 0 };
};

export const previousTvQueueStep = (
    queueLength: number,
    currentIndex: number,
    isPersonalFm: boolean,
): TvQueueStep => {
    if (queueLength <= 0) return { type: 'none' };
    if (currentIndex <= 0) {
        return isPersonalFm ? { type: 'none' } : { type: 'play', index: queueLength - 1 };
    }
    return { type: 'play', index: currentIndex - 1 };
};
