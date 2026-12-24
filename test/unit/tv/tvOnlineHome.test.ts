// @vitest-environment jsdom

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LibraryHomeFeedOwner, LibraryHomeFeedSnapshot } from '@/library/core/home/homeModel.contract';
import type { TvAccountModel } from '@/tv/hooks/useTvAccount';
import type { TvOnlineHomeModel } from '@/tv/hooks/useTvOnlineHome';
import type { SongResult } from '@/types';
import type { PersonalFmLaunch } from '@/types/personalFm';

// test/unit/tv/tvOnlineHome.test.ts
// TV 在线首页的电台播放请求：用户离开当前页面后，晚到的私人 FM 结果不能再接管播放。

const mocks = vi.hoisted(() => ({
    createTvOnlineHomeResources: vi.fn(),
    loadTvPersonalFmBatch: vi.fn(),
}));

vi.mock('react-i18next', () => ({
    useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock('@/services/onlineMusic/omni', () => ({
    omni: {
        getDailySongs: vi.fn(),
    },
}));

vi.mock('@/stores/usePersonalFmModeStore', () => ({
    getPersonalFmSelection: () => ({ mode: 'DEFAULT', scene: null }),
}));

vi.mock('@/library/core/home/online/onlineHomeProvider.service', () => ({
    readOnlineProviderCapabilities: () => ({
        search: true,
        playback: true,
        lyrics: true,
        auth: true,
        userLibrary: false,
        playlists: false,
        albums: false,
        artists: false,
        recommendations: true,
        mutations: false,
        wordByWordLyrics: false,
    }),
}));

vi.mock('@/tv/services/tvOnlineHomeFeeds', () => ({
    createTvOnlineHomeResources: mocks.createTvOnlineHomeResources,
    isAbortError: (error: unknown) => (
        typeof error === 'object'
        && error !== null
        && (error as { name?: unknown }).name === 'AbortError'
    ),
    sameOnlineHomeFeedOwner: (
        left: { providerId: string; userId: unknown } | null,
        right: { providerId: string; userId: unknown } | null,
    ) => (
        left !== null
        && right !== null
        && left.providerId === right.providerId
        && String(left.userId) === String(right.userId)
    ),
}));

vi.mock('@/tv/services/tvPersonalFm', () => ({
    loadTvPersonalFmBatch: mocks.loadTvPersonalFmBatch,
}));

import { useTvOnlineHome } from '@/tv/hooks/useTvOnlineHome';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const account = {
    activeProviderId: 'kugou',
    activeAccount: { user: { id: 'listener' } },
} as unknown as TvAccountModel;

const launch: PersonalFmLaunch = { mode: 'DEFAULT', scene: null };

const onlineSong = (mediaId: string): SongResult => ({
    id: mediaId,
    name: mediaId,
    artists: [],
    album: { id: '', name: '' },
    durationMs: 1000,
    sourceRef: { kind: 'online', providerId: 'kugou', mediaId },
} as unknown as SongResult);

const createFeed = <TData,>(empty: TData) => {
    let snapshot: LibraryHomeFeedSnapshot<TData> = {
        owner: null,
        status: 'idle',
        loaded: false,
        data: empty,
    };
    return {
        getSnapshot: () => snapshot,
        subscribe: () => () => undefined,
        setOwner: (owner: LibraryHomeFeedOwner | null) => {
            snapshot = { owner, status: 'idle', loaded: false, data: empty };
        },
        ensure: vi.fn().mockResolvedValue(undefined),
        reload: vi.fn().mockResolvedValue(undefined),
    };
};

let container: HTMLDivElement;
let root: Root;
let online: TvOnlineHomeModel;

const Probe = () => {
    online = useTvOnlineHome(account);
    return null;
};

beforeEach(() => {
    mocks.createTvOnlineHomeResources.mockReset().mockReturnValue({
        favoriteAlbums: createFeed([]),
        radioFeed: createFeed(null),
    });
    mocks.loadTvPersonalFmBatch.mockReset();
    container = document.body.appendChild(document.createElement('div'));
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
});

describe('TV online home radio playback', () => {
    it('drops a Personal FM result that arrives after cancellation', async () => {
        let finish!: (songs: SongResult[]) => void;
        mocks.loadTvPersonalFmBatch.mockReturnValue(new Promise<SongResult[]>(resolve => {
            finish = resolve;
        }));
        act(() => root.render(createElement(Probe)));

        let pending!: ReturnType<TvOnlineHomeModel['playPersonalFm']>;
        act(() => {
            pending = online.playPersonalFm(launch);
        });
        expect(mocks.loadTvPersonalFmBatch).toHaveBeenCalledTimes(1);

        act(() => online.cancelRadioPlayback());

        let result: Awaited<typeof pending> | undefined;
        await act(async () => {
            finish([onlineSong('late')]);
            result = await pending;
        });
        expect(result).toBeNull();
    });
});
