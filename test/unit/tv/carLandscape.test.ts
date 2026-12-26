// @vitest-environment jsdom
import { motionValue } from 'framer-motion';
import { act, createElement, type ComponentProps } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CarHome } from '@/car/CarHome';
import { CarSeekBar } from '@/car/CarSeekBar';
import { pickAndroidLocalMusic } from '@/services/nativeLocalMusic';
import { CAR_HOME_ROW_SIZE } from '@/tv/model/tvCarHome';
import type { SongResult } from '@/types';

// Exercise real car controls without a native WebView or a playback service.
vi.mock('@/tv/services/tvPlaybackSource', () => ({
    resolveTvSongCoverUrl: () => null,
    TV_COVER_SIZE: { card: 200 },
}));
vi.mock('@/services/nativeLocalMusic', () => ({
    isAndroidNativeRuntime: () => true,
    pickAndroidLocalMusic: vi.fn(),
    scanAndroidDeviceMusic: vi.fn(),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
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
        account: { isAuthenticated: false },
        library: { localSongs: tracks, likedSongs: [], recentPlayedSongs: [] },
        player: { ...makePlayer(), queue: [] },
        view: { section: 'local', limit: CAR_HOME_ROW_SIZE },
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
    const expanded = { section: 'local' as const, limit: CAR_HOME_ROW_SIZE * 2 };
    expect(props.onViewChange).toHaveBeenCalledWith(expanded);
    act(() => root.render(null));
    act(() => root.render(createElement(CarHome, { ...props, view: expanded })));
    const cards = container.querySelectorAll<HTMLButtonElement>('.tv-media-card');
    expect(cards).toHaveLength(tracks.length);
    cards[tracks.length - 1].click();
    expect(onPlayTracks).toHaveBeenCalledWith(tracks, tracks.length - 1);
});

it('distinguishes cancelling the picker from confirming an empty folder', async () => {
    const refreshLocalSongs = vi.fn();
    const props = {
        account: { isAuthenticated: false },
        library: { localSongs: [], likedSongs: [], recentPlayedSongs: [], refreshLocalSongs },
        player: { ...makePlayer(), queue: [] },
        view: { section: 'local', limit: CAR_HOME_ROW_SIZE },
    } as unknown as ComponentProps<typeof CarHome>;
    act(() => root.render(createElement(CarHome, props)));
    const button = container.querySelector<HTMLButtonElement>('.car-import button');
    if (!button) throw new Error('Missing import button');
    const status = container.querySelector('[role="status"]');
    const original = status?.textContent;
    vi.mocked(pickAndroidLocalMusic).mockResolvedValueOnce([]);
    await act(async () => {
        button.click();
        await Promise.resolve();
    });
    expect(status?.textContent).toBe(original);
    vi.mocked(pickAndroidLocalMusic).mockRejectedValueOnce(
        new Error('Picker returned RESULT_OK without a readable document uri'),
    );
    await act(async () => {
        button.click();
        await Promise.resolve();
    });
    expect(status?.textContent).not.toBe(original);
    expect(refreshLocalSongs).not.toHaveBeenCalled();
});

it('keeps the queue separate and links an empty history to existing local music', () => {
    const track = { id: 1, name: 'Drive', artists: [], durationMs: 92000 };
    const onViewChange = vi.fn();
    const onOpenQueue = vi.fn();
    const props = {
        account: { isAuthenticated: false },
        library: { localSongs: [track], likedSongs: [], recentPlayedSongs: [] },
        player: { ...makePlayer(), queue: [track, track] },
        view: { section: 'recent', limit: CAR_HOME_ROW_SIZE },
        onViewChange,
        onOpenQueue,
    } as unknown as ComponentProps<typeof CarHome>;
    act(() => root.render(createElement(CarHome, props)));
    expect(container.querySelectorAll('.tv-media-card')).toHaveLength(0);
    container.querySelector<HTMLButtonElement>('[data-tv-focus-key="car-open-queue"]')?.click();
    expect(onOpenQueue).toHaveBeenCalledOnce();
    const rail = container.querySelector('[data-tv-focus-group="car-transport"]');
    expect(rail?.getAttribute('data-tv-focus-axis')).toBe('horizontal');
    expect(rail?.querySelector('[data-tv-focus-key="car-open-queue"]')).toBeTruthy();
    container.querySelector<HTMLButtonElement>('[data-tv-focus-key="car-import"]')?.click();
    expect(onViewChange).toHaveBeenCalledWith({ section: 'local', limit: CAR_HOME_ROW_SIZE });
});
