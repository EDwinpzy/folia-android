// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SongResult } from '@/types';
import type { PersonalFmLaunch } from '@/types/personalFm';

// test/unit/tv/tvPlaybackQueue.test.ts
// TV's queue keeps Personal FM going with a fresh batch instead of wrapping its first three tracks.

const mocks = vi.hoisted(() => ({
    getPersonalFm: vi.fn(),
    getFromCache: vi.fn(),
    saveToCache: vi.fn(),
    retireBlobUrl: vi.fn(),
    loadTvSongAudio: vi.fn(),
    loadTvSongLyrics: vi.fn(),
}));

vi.mock('@/services/db', () => ({
    getFromCache: mocks.getFromCache,
    saveToCache: mocks.saveToCache,
}));

vi.mock('@/services/playbackBlobUrls', () => ({
    retireBlobUrl: mocks.retireBlobUrl,
}));

vi.mock('@/services/onlineMusic/omni', () => ({
    omni: {
        getPersonalFm: mocks.getPersonalFm,
    },
}));

vi.mock('@/tv/services/tvPlaybackSource', () => ({
    loadTvSongAudio: mocks.loadTvSongAudio,
    loadTvSongLyrics: mocks.loadTvSongLyrics,
    TvPlaybackSourceError: class TvPlaybackSourceError extends Error {},
}));

import {
    useTvPlaybackQueue,
    type TvPlaybackQueueModel,
} from '@/tv/hooks/useTvPlaybackQueue';
import type { TvAudioTransport } from '@/tv/hooks/useTvAudioTransport';
import { useAudioSettingsStore } from '@/stores/useAudioSettingsStore';
import { useOnlineProviderAccountStore } from '@/stores/useOnlineProviderAccountStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const onlineSong = (mediaId: string): SongResult => ({
    id: mediaId,
    name: mediaId,
    artists: [],
    album: { id: '', name: '' },
    durationMs: 1000,
    sourceRef: { kind: 'online', providerId: 'netease', mediaId },
} as unknown as SongResult);

const launch: PersonalFmLaunch = { mode: 'DEFAULT', scene: null };

const createTransport = (): TvAudioTransport => ({
    audioRef: { current: null },
    currentTime: { get: () => 0 } as TvAudioTransport['currentTime'],
    positionRevision: 0,
    status: 'idle',
    duration: 0,
    hasSource: false,
    loadSource: vi.fn(),
    resume: vi.fn().mockResolvedValue(true),
    pause: vi.fn(),
    seekBy: vi.fn(),
    seekTo: vi.fn(),
    reset: vi.fn(),
    fail: vi.fn(),
});

let container: HTMLDivElement;
let root: Root;
let queue: TvPlaybackQueueModel;

const Harness = ({ transport, isCar }: { transport: TvAudioTransport; isCar: boolean }) => {
    queue = useTvPlaybackQueue(transport, isCar);
    return null;
};

const renderQueue = async (transport: TvAudioTransport, isCar = false) => {
    await act(async () => {
        root.render(createElement(Harness, { transport, isCar }));
        await Promise.resolve();
    });
};

const settleQueue = async () => {
    await Promise.resolve();
};

beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    useOnlineProviderAccountStore.setState({ activeProviderId: 'netease' });
    useAudioSettingsStore.setState({ loopMode: 'off' });
    mocks.getPersonalFm.mockReset().mockResolvedValue([]);
    mocks.getFromCache.mockReset().mockResolvedValue(null);
    mocks.saveToCache.mockReset().mockResolvedValue(undefined);
    mocks.retireBlobUrl.mockReset();
    mocks.loadTvSongAudio.mockReset().mockImplementation((song: SongResult) => Promise.resolve({
        song,
        audioSrc: `blob:${song.id}`,
    }));
    mocks.loadTvSongLyrics.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.restoreAllMocks();
});

const seed = ['a', 'b', 'c', 'd', 'e'].map(onlineSong);
const batchOf = (start: number) => Array.from({ length: 5 }, (_, i) => onlineSong(String(start + i)));
const queueIds = () => queue.queue.map(song => song.id);

describe('TV Personal FM queue', () => {
    it('adds 20 unique songs at two remaining and keeps the current track playing', async () => {
        const transport = createTransport();
        await renderQueue(transport);
        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await settleQueue();
        });
        await act(async () => {
            queue.playQueueItem(2);
            await settleQueue();
        });
        expect(mocks.getPersonalFm).not.toHaveBeenCalled();

        mocks.getPersonalFm
            .mockResolvedValueOnce(seed)
            .mockResolvedValueOnce(batchOf(0))
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce(batchOf(5))
            .mockResolvedValueOnce(batchOf(10))
            .mockResolvedValueOnce(batchOf(15));
        await act(async () => {
            queue.next();
            await settleQueue();
        });

        expect(mocks.getPersonalFm).toHaveBeenCalledWith({ mode: 'DEFAULT', submode: null });
        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(6);
        expect(queueIds()).toEqual([...seed.map(song => song.id), ...Array.from({ length: 20 }, (_, i) => String(i))]);
        expect(queue.currentSong?.id).toBe('d');
        expect(transport.loadSource).toHaveBeenCalledTimes(3);
    });

    it('joins the prefetch when next is pressed at the tail and advances once', async () => {
        await renderQueue(createTransport());
        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await settleQueue();
        });
        let finish!: (songs: SongResult[]) => void;
        mocks.getPersonalFm.mockReturnValueOnce(new Promise<SongResult[]>(resolve => { finish = resolve; }));

        await act(async () => {
            queue.playQueueItem(3);
            await settleQueue();
        });
        await act(async () => {
            queue.next();
            queue.next();
            queue.next();
            await settleQueue();
        });
        expect(queue.currentSong?.id).toBe('e');
        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(1);

        await act(async () => {
            finish(batchOf(0));
            await settleQueue();
        });
        expect(queue.currentSong?.id).toBe('0');
        expect(queue.queue).toHaveLength(10);
    });

    it.each(['pause', 'seek'] as const)('does not advance after %s cancels a pending tail skip', async action => {
        await renderQueue(createTransport());
        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await settleQueue();
        });
        let finish!: (songs: SongResult[]) => void;
        mocks.getPersonalFm.mockReturnValueOnce(new Promise<SongResult[]>(resolve => { finish = resolve; }));
        await act(async () => {
            queue.playQueueItem(4);
            await settleQueue();
        });
        await act(async () => {
            queue.next();
            if (action === 'pause') queue.pause();
            else queue.seekBy(-10);
            await settleQueue();
        });
        await act(async () => {
            finish(batchOf(0));
            await settleQueue();
        });
        expect(queue.queue).toHaveLength(10);
        expect(queue.currentSong?.id).toBe('e');
    });

    it('retries prefetch on the last track after a penultimate-track request failed', async () => {
        await renderQueue(createTransport());
        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await settleQueue();
        });
        let finish!: (songs: SongResult[]) => void;
        mocks.getPersonalFm
            .mockReturnValueOnce(new Promise<SongResult[]>(resolve => { finish = resolve; }))
            .mockResolvedValueOnce([])
            .mockResolvedValueOnce(batchOf(0));
        await act(async () => {
            queue.playQueueItem(3);
            await settleQueue();
        });
        await act(async () => {
            queue.next();
            await settleQueue();
        });
        await act(async () => {
            finish([]);
            await settleQueue();
        });
        expect(queue.queue).toHaveLength(10);
        expect(queue.currentSong?.id).toBe('e');
    });

    it('stops after repeated duplicate responses and never wraps the FM queue', async () => {
        await renderQueue(createTransport());
        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await settleQueue();
        });
        mocks.getPersonalFm.mockResolvedValue(seed);
        await act(async () => {
            queue.playQueueItem(4);
            await settleQueue();
        });
        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(2);
        expect(queue.error).toBeNull();

        await act(async () => {
            queue.next();
            await settleQueue();
        });
        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(4);
        expect(queueIds()).toEqual(seed.map(song => song.id));
        expect(queue.currentSong?.id).toBe('e');
        expect(queue.error).toBe('personal-fm-empty');
    });

    it('keeps FM mode when playback restarts from the current track', async () => {
        const transport = createTransport();
        await renderQueue(transport);

        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await Promise.resolve();
        });
        await act(async () => {
            queue.next();
            await Promise.resolve();
        });
        await act(async () => {
            queue.resumeCurrent();
            await Promise.resolve();
        });
        expect(queue.currentSong?.id).toBe('b');

        mocks.getPersonalFm.mockResolvedValueOnce([onlineSong('f')]);
        await act(async () => {
            queue.playQueueItem(3);
            await settleQueue();
        });

        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(3);
        expect(queueIds()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
        expect(queue.currentSong?.id).toBe('d');
    });

    it('keeps FM mode when selecting an item from the current FM queue', async () => {
        const transport = createTransport();
        await renderQueue(transport);

        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await Promise.resolve();
        });
        await act(async () => {
            queue.playQueueItem(0);
            await Promise.resolve();
        });
        await act(async () => {
            queue.next();
            await Promise.resolve();
        });
        expect(queue.currentSong?.id).toBe('b');

        mocks.getPersonalFm.mockResolvedValueOnce([onlineSong('f')]);
        await act(async () => {
            queue.playQueueItem(3);
            await settleQueue();
        });

        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(3);
        expect(queueIds()).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
        expect(queue.currentSong?.id).toBe('d');
    });

    it('ends FM when the active provider changes', async () => {
        const transport = createTransport();
        await renderQueue(transport);

        await act(async () => {
            queue.playPersonalFm(seed, launch);
            await Promise.resolve();
        });
        await act(async () => {
            queue.next();
            await Promise.resolve();
        });
        expect(queue.currentSong?.id).toBe('b');

        await act(async () => {
            useOnlineProviderAccountStore.getState().setActiveProviderId('qishui');
            await Promise.resolve();
        });
        let advanced = true;
        await act(async () => {
            queue.playQueueItem(4);
            advanced = queue.next();
            await settleQueue();
        });

        expect(mocks.getPersonalFm).not.toHaveBeenCalled();
        expect(advanced).toBe(false);
        expect(queue.currentSong?.id).toBe('e');
    });
});

describe('TV play order', () => {
    it('preserves car queue wrapping independently of the TV loop setting', async () => {
        useAudioSettingsStore.setState({ loopMode: 'one' });
        await renderQueue(createTransport(), true);
        await act(async () => {
            queue.playQueue(['a', 'b'].map(onlineSong), 1);
            await settleQueue();
        });
        expect(queue.loopMode).toBe('all');
        await act(async () => {
            expect(queue.next()).toBe(true);
            await settleQueue();
        });
        expect(queue.currentSong?.id).toBe('a');
        expect(useAudioSettingsStore.getState().loopMode).toBe('one');
    });

    it('uses the shared loop mode for queue edges and manual skips', async () => {
        await renderQueue(createTransport());
        await act(async () => {
            queue.playQueue(['a', 'b', 'c'].map(onlineSong));
            await settleQueue();
        });
        await act(async () => {
            queue.playQueueItem(2);
            await settleQueue();
        });

        await act(async () => {
            expect(queue.next()).toBe(false);
            await settleQueue();
        });
        expect(queue.currentSong?.id).toBe('c');

        await act(async () => {
            useAudioSettingsStore.getState().handleSetLoopMode('all');
            await settleQueue();
        });
        await act(async () => {
            expect(queue.next()).toBe(true);
            await settleQueue();
        });
        expect(queue.currentSong?.id).toBe('a');

        await act(async () => {
            useAudioSettingsStore.getState().handleSetLoopMode('one');
            await settleQueue();
        });
        await act(async () => {
            queue.playQueueItem(2);
            await settleQueue();
        });
        await act(async () => {
            expect(queue.next()).toBe(false);
            await settleQueue();
        });
        expect(queue.currentSong?.id).toBe('c');
    });

    it('exposes the shared mode toggle to TV controls', async () => {
        await renderQueue(createTransport());

        await act(async () => {
            queue.toggleLoopMode();
            await settleQueue();
        });
        expect(queue.loopMode).toBe('all');

        await act(async () => {
            queue.toggleLoopMode();
            await settleQueue();
        });
        expect(queue.loopMode).toBe('one');

        await act(async () => {
            queue.toggleLoopMode();
            await settleQueue();
        });
        expect(queue.loopMode).toBe('off');
    });
});
