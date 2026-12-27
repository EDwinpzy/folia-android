// @vitest-environment jsdom
import { motionValue } from 'framer-motion';
import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TvCollectionOverlay } from '@/tv/components/TvCollectionOverlay';
import { resolveTvBackRoute, TV_HOME_ROUTE } from '@/tv/model/tvRoute';
import { CarHome } from '@/car/CarHome';
import { CarSeekBar } from '@/car/CarSeekBar';
import { omni } from '@/services/onlineMusic/omni';
import { useExploreFeedStore } from '@/stores/useExploreFeedStore';
import { DAILY_RECOMMENDATIONS_CARD_ID } from '@/library/core/home/homeCards';
import { CAR_HOME_ROW_SIZE } from '@/tv/model/tvCarHome';
import type { SongResult } from '@/types';

// Exercise real car controls without a native WebView or a playback service.
vi.mock('@/tv/services/tvPlaybackSource', () => ({
    resolveTvSongCoverUrl: () => null,
    resolveTvCoverUrl: () => null,
    TV_COVER_SIZE: { card: 200 },
}));
vi.mock('@/components/app/home/explore/ownSections', () => ({ listenedSongsOf: () => [] }));
vi.mock('@/services/onlineMusic/omni', () => ({
    omni: { supportsExplore: vi.fn(() => true), getExploreFeed: vi.fn(), getCollectionTracks: vi.fn() },
}));
const scanDeviceMusicMock = vi.hoisted(() => vi.fn());
vi.mock('@/services/nativeLocalMusic', () => ({
    isAndroidNativeRuntime: () => true,
    scanAndroidDeviceMusic: scanDeviceMusicMock,
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
    vi.mocked(omni.supportsExplore).mockReturnValue(true);
    useExploreFeedStore.getState().clear();
    scanDeviceMusicMock.mockReset();
    scanDeviceMusicMock.mockResolvedValue([]);
    container = document.createElement('div');
    root = createRoot(container);
});
afterEach(() => act(() => root.unmount()));

const makePlayer = () => ({
    currentTime: motionValue(12),
    currentIndex: 0,
    currentSong: null,
    duration: 100,
    seekTo: vi.fn(),
});

describe('car transport', () => {
    it('disables unknown duration and clamps physical-key seeks', () => {
        const player = makePlayer();
        act(() => root.render(createElement(CarSeekBar, { player: { ...player, duration: NaN } })));
        const input = container.querySelector('input');
        if (!input) throw new Error('Missing seek slider');
        expect(input.disabled).toBe(true);
        act(() => root.render(createElement(CarSeekBar, { player })));
        player.currentTime.set(96);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
        expect(player.seekTo).toHaveBeenCalledWith(100);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', keyCode: 21, bubbles: true }));
        expect(player.seekTo).toHaveBeenLastCalledWith(86);
    });

    it('previews until release and rejects gestures from the previous track', () => {
        const player = makePlayer();
        act(() => root.render(createElement(CarSeekBar, { player })));
        const input = container.querySelector('input');
        if (!input) throw new Error('Missing seek slider');
        input.value = '42';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        player.currentTime.set(14);
        expect(input.value).toBe('42');
        expect(player.seekTo).not.toHaveBeenCalled();
        input.dispatchEvent(new Event('change', { bubbles: true }));
        expect(player.seekTo).toHaveBeenCalledWith(42);
        input.value = '71';
        input.dispatchEvent(new Event('input', { bubbles: true }));
        input.dispatchEvent(new Event('pointercancel', { bubbles: true }));
        expect(input.value).toBe('14');
        act(() => root.render(createElement(CarSeekBar, { player: { ...player, currentIndex: 1 } })));
        input.dispatchEvent(new Event('change', { bubbles: true }));
        expect(player.seekTo).toHaveBeenCalledTimes(1);
    });
});

it('opens the selected local track beyond the initial window with the complete queue', () => {
    const tracks = Array.from({ length: CAR_HOME_ROW_SIZE + 2 }, (_, id) => ({
        id, name: String(id), artists: [], sourceRef: { kind: 'local', mediaId: String(id) },
    })) as unknown as SongResult[];
    const onPlayTracks = vi.fn();
    const props = {
        online: { cancelRadioPlayback: vi.fn() },
        account: { isAuthenticated: false },
        library: { localSongs: [], likedSongs: [], recentPlayedSongs: tracks },
        player: { ...makePlayer(), queue: [] },
        view: { section: 'recent', limit: CAR_HOME_ROW_SIZE },
        onViewChange: vi.fn(),
        onPlayTracks,
    } as unknown as ComponentProps<typeof CarHome>;
    act(() => root.render(createElement(CarHome, props)));
    expect(container.querySelectorAll('.tv-media-card')).toHaveLength(CAR_HOME_ROW_SIZE);
    container.querySelector<HTMLButtonElement>('[data-tv-focus-key="car-play-all"]')?.click();
    expect(onPlayTracks).toHaveBeenCalledWith(tracks, 0);
    const more = container.querySelector<HTMLButtonElement>('.car-load-more');
    if (!more) throw new Error('Missing load more action');
    act(() => more.click());
    const expanded = { section: 'recent' as const, limit: CAR_HOME_ROW_SIZE * 2 };
    expect(props.onViewChange).toHaveBeenCalledWith(expanded);
    act(() => root.render(null));
    act(() => root.render(createElement(CarHome, { ...props, view: expanded })));
    const cards = container.querySelectorAll<HTMLButtonElement>('.tv-media-card');
    expect(cards).toHaveLength(tracks.length);
    cards[tracks.length - 1].click();
    expect(onPlayTracks).toHaveBeenCalledWith(tracks, tracks.length - 1);
});

const menuProps = (section: ComponentProps<typeof CarHome>['view']['section']) => ({
    account: { isAuthenticated: true, activeAccount: { user: { id: 77 } }, activeProviderId: 'test' },
    library: { localSongs: [], likedSongs: [], recentPlayedSongs: [], refreshLocalSongs: vi.fn().mockResolvedValue(0), playlists: [{ id: 9, name: 'Drive', type: 'playlist' }] },
    player: { ...makePlayer(), queue: [] },
    view: { section, limit: CAR_HOME_ROW_SIZE },
    onViewChange: vi.fn(),
    onActivateHero: vi.fn(),
    onOpenQueue: vi.fn(),
    onOpenAccount: vi.fn(),
    onOpenEffects: vi.fn(),
    onOpenCollection: vi.fn(),
    onPlayTracks: vi.fn(),
    online: {
        cancelRadioPlayback: vi.fn(),
        canUseRadio: true, radioStatus: 'ready', radioCards: [{ id: DAILY_RECOMMENDATIONS_CARD_ID, name: 'Daily' }],
        playDailyRecommendations: vi.fn().mockResolvedValue([{ id: 12 }]),
    },
}) as unknown as ComponentProps<typeof CarHome>;

const click = (key: string) => {
    const button = container.querySelector<HTMLButtonElement>(`[data-tv-focus-key="${key}"]`);
    if (!button) throw new Error(`Missing ${key}`);
    act(() => button.click());
};

it('shows six destinations without explore and keeps local music and queue reachable', () => {
    const props = menuProps('recent');
    act(() => root.render(createElement(CarHome, props)));
    expect(container.querySelectorAll('.car-rail button')).toHaveLength(6);
    expect(container.querySelector('[data-tv-focus-key="car-section-explore"]')).toBeNull();
    for (const section of ['local', 'playlists', 'radio', 'settings']) {
        click(`car-section-${section}`);
        expect(props.onViewChange).toHaveBeenCalledWith({ section, limit: CAR_HOME_ROW_SIZE });
    }
    click('car-play');
    expect(props.online.cancelRadioPlayback).toHaveBeenCalledOnce();
    click('car-open-queue');
    expect(props.onOpenQueue).toHaveBeenCalledOnce();
    expect(container.querySelector('[data-tv-focus-group="car-transport"]')?.getAttribute('data-tv-focus-axis')).toBe('horizontal');
});

it('automatically scans device music when local music opens', async () => {
    const props = menuProps('local');
    scanDeviceMusicMock.mockResolvedValue([]);
    await act(async () => root.render(createElement(CarHome, props)));
    expect(scanDeviceMusicMock).toHaveBeenCalledTimes(1);
    expect(scanDeviceMusicMock).toHaveBeenCalledWith({ allowAllFilesPrompt: false, includeFileSystem: false });
    expect(container.querySelector('[data-tv-focus-key="car-scan-all-files"]')).not.toBeNull();
    expect(container.querySelector('.car-topbar')).not.toBeNull();
    expect(container.querySelector('.car-scenery')).toBeNull();
});

it('opens playlists and provides login on signed-out recommendations', () => {
    const props = menuProps('playlists');
    act(() => root.render(createElement(CarHome, props)));
    click('playlist-playlist-9');
    expect(props.onOpenCollection).toHaveBeenCalledWith(props.library.playlists[0]);
    const guest = menuProps('radio');
    guest.account.isAuthenticated = false;
    act(() => root.render(createElement(CarHome, guest)));
    click('car-online-login');
    expect(guest.onOpenAccount).toHaveBeenCalledOnce();
});

it('plays daily recommendations through the existing radio model', async () => {
    const props = menuProps('radio');
    act(() => root.render(createElement(CarHome, props)));
    await act(async () => click(`home-radio-${DAILY_RECOMMENDATIONS_CARD_ID}`));
    expect(props.onPlayTracks).toHaveBeenCalledWith([{ id: 12 }], 0);
});

it('opens account and effect controls from settings', () => {
    const props = menuProps('settings');
    act(() => root.render(createElement(CarHome, props)));
    click('settings-account');
    click('settings-effects');
    expect(props.onOpenAccount).toHaveBeenCalledOnce();
    expect(props.onOpenEffects).toHaveBeenCalledOnce();
});

it('returns from the car effects chooser to home without leaving a controls overlay', () => {
    expect(resolveTvBackRoute({ page: 'home', overlay: 'effects' })).toEqual(TV_HOME_ROUTE);
});

it('uses provider offsets to browse a long car playlist and play every remaining page', async () => {
    const props = menuProps('playlists');
    const tracks = Array.from({ length: 243 }, (_, id) => ({
        id, name: String(id), artists: [], album: { id, name: 'Test' }, durationMs: 90000,
        sourceRef: { kind: 'online' as const, providerId: 'test', mediaId: String(id) },
    }));
    HTMLElement.prototype.scrollIntoView ??= vi.fn();
    document.body.append(container);
    const read = vi.mocked(omni.getCollectionTracks);
    read.mockImplementation(async (_, { offset, limit }) => ({
        items: tracks.slice(offset, offset + limit),
        hasMore: offset + limit < tracks.length,
        nextOffset: offset + limit,
    }));
    await act(async () => root.render(createElement(TvCollectionOverlay, {
        collection: props.library.playlists[0], paginate: true, onPlayTracks: props.onPlayTracks,
    })));
    expect(container.querySelectorAll('.tv-track-row')).toHaveLength(120);
    await act(async () => click('collection-track-119-119'));
    expect(props.onPlayTracks).toHaveBeenCalledWith(tracks, 119);
    await act(async () => click('collection-more'));
    expect(document.activeElement?.getAttribute('data-tv-focus-key')).toBe('collection-track-120-120');
    expect(container.querySelectorAll('.tv-track-row')).toHaveLength(240);
    await act(async () => click('collection-play-all'));
    expect(props.onPlayTracks).toHaveBeenCalledWith(tracks, 0);
    expect(read.mock.calls.map(([, page]) => page.offset)).toEqual([0, 120, 240, 120, 240]);
    container.querySelector<HTMLButtonElement>('[data-tv-focus-key="collection-more"]')?.focus();
    await act(async () => click('collection-more'));
    expect(document.activeElement?.getAttribute('data-tv-focus-key')).toBe('collection-track-240-240');
    container.remove();
});
