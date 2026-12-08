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

const Harness = ({ transport }: { transport: TvAudioTransport }) => {
    queue = useTvPlaybackQueue(transport);
    return null;
};

const renderQueue = async (transport: TvAudioTransport) => {
    await act(async () => {
        root.render(createElement(Harness, { transport }));
        await Promise.resolve();
    });
};

beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    useOnlineProviderAccountStore.setState({ activeProviderId: 'netease' });
    mocks.getPersonalFm.mockReset();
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

describe('TV Personal FM queue', () => {
    it('fetches and plays a new batch after the last queued track', async () => {
        const transport = createTransport();
        await renderQueue(transport);

        await act(async () => {
            queue.playPersonalFm([onlineSong('a'), onlineSong('b'), onlineSong('c')], launch);
            await Promise.resolve();
        });
        await act(async () => {
            queue.next();
            queue.next();
            await Promise.resolve();
        });
        expect(queue.currentSong?.id).toBe('c');

        mocks.getPersonalFm.mockResolvedValue([onlineSong('d')]);
        await act(async () => {
            queue.next();
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(mocks.getPersonalFm).toHaveBeenCalledWith({ mode: 'DEFAULT', submode: null });
        expect(queue.queue.map(song => song.id)).toEqual(['a', 'b', 'c', 'd']);
        expect(queue.currentSong?.id).toBe('d');
    });

    it('does not replay the first track when the next batch has nothing new', async () => {
        const transport = createTransport();
        await renderQueue(transport);

        await act(async () => {
            queue.playPersonalFm([onlineSong('a'), onlineSong('b')], launch);
            await Promise.resolve();
        });
        await act(async () => {
            queue.next();
            await Promise.resolve();
        });
        expect(queue.currentSong?.id).toBe('b');

        mocks.getPersonalFm.mockResolvedValue([onlineSong('a'), onlineSong('b')]);
        await act(async () => {
            queue.next();
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(queue.queue.map(song => song.id)).toEqual(['a', 'b']);
        expect(queue.currentSong?.id).toBe('b');
        expect(queue.error).toBe('personal-fm-empty');
    });

    it('keeps FM mode when playback restarts from the current track', async () => {
        const transport = createTransport();
        await renderQueue(transport);

        await act(async () => {
            queue.playPersonalFm([onlineSong('a'), onlineSong('b')], launch);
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

        mocks.getPersonalFm.mockResolvedValue([onlineSong('c')]);
        await act(async () => {
            queue.next();
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(1);
        expect(queue.queue.map(song => song.id)).toEqual(['a', 'b', 'c']);
        expect(queue.currentSong?.id).toBe('c');
    });

    it('keeps FM mode when selecting an item from the current FM queue', async () => {
        const transport = createTransport();
        await renderQueue(transport);

        await act(async () => {
            queue.playPersonalFm([onlineSong('a'), onlineSong('b')], launch);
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

        mocks.getPersonalFm.mockResolvedValue([onlineSong('c')]);
        await act(async () => {
            queue.next();
            await Promise.resolve();
            await Promise.resolve();
        });

        expect(mocks.getPersonalFm).toHaveBeenCalledTimes(1);
        expect(queue.queue.map(song => song.id)).toEqual(['a', 'b', 'c']);
        expect(queue.currentSong?.id).toBe('c');
    });

    it('ends FM when the active provider changes', async () => {
        const transport = createTransport();
        await renderQueue(transport);

        await act(async () => {
            queue.playPersonalFm([onlineSong('a'), onlineSong('b')], launch);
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
        await act(async () => {
            queue.next();
            await Promise.resolve();
        });

        expect(mocks.getPersonalFm).not.toHaveBeenCalled();
        expect(queue.currentSong?.id).toBe('a');
    });
});
