// @vitest-environment jsdom

import { motionValue } from 'framer-motion';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// test/unit/tv/tvControlDock.test.ts
// The TV control dock places play order immediately left of favorite and reflects the shared mode.

vi.mock('react-i18next', () => ({
    initReactI18next: { type: '3rdParty', init: vi.fn() },
    useTranslation: () => ({
        t: (key: string, options?: { mode?: string }) => (
            options?.mode ? `${key}(${options.mode})` : key
        ),
    }),
}));

import type { StageLoopMode } from '@/types';
import { TvControlDock } from '@/tv/components/TvControlDock';
import type { TvSongLikeModel } from '@/tv/hooks/useTvSongLike';
import type { TvPlayerModel } from '@/tv/model/tvTypes';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const like: TvSongLikeModel = {
    isLiked: false,
    disabled: false,
    pending: false,
    notice: null,
    toggle: vi.fn(),
};

const makePlayer = (
    loopMode: StageLoopMode,
    toggleLoopMode: () => void,
    isPersonalFm = false,
): TvPlayerModel => ({
    audioRef: { current: null },
    currentSong: null,
    currentIndex: -1,
    queue: [],
    loopMode,
    isPersonalFm,
    lyrics: null,
    status: 'paused',
    error: null,
    currentTime: motionValue(0),
    positionRevision: 0,
    duration: 0,
    visualizerMode: 'classic',
    backgroundMode: 'latent',
    isLyricsLoading: false,
    playQueue: vi.fn(),
    playPersonalFm: vi.fn(),
    playQueueItem: vi.fn(),
    togglePlayback: vi.fn(),
    resumeCurrent: vi.fn(),
    pause: vi.fn(),
    next: vi.fn(),
    previous: vi.fn(),
    skipPrevious: vi.fn(),
    seekBy: vi.fn(),
    seekTo: vi.fn(),
    toggleLoopMode,
    setVisualizerMode: vi.fn(),
    setBackgroundMode: vi.fn(),
});

let container: HTMLDivElement;
let root: Root;

const renderDock = async (
    player: TvPlayerModel,
    showPlayOrder = true,
) => {
    await act(async () => {
        root.render(createElement(TvControlDock, {
            player,
            like,
            constrained: false,
            showPlayOrder,
            onOpenQueue: vi.fn(),
        }));
    });
};

beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
});

afterEach(() => {
    act(() => root.unmount());
    container.remove();
    vi.clearAllMocks();
});

describe('TvControlDock play order', () => {
    it('hides play order on the car surface', async () => {
        await renderDock(makePlayer('off', vi.fn()), false);
        expect(container.querySelector('[data-tv-focus-key="controls-order"]')).toBeNull();
        expect(container.querySelector('[data-tv-focus-key="controls-like"]')).not.toBeNull();
    });

    it('places the play order button immediately left of favorite', async () => {
        await renderDock(makePlayer('off', vi.fn()));

        const keys = Array.from(
            container.querySelectorAll('.tv-control-utilities button'),
            button => button.getAttribute('data-tv-focus-key'),
        );
        expect(keys).toEqual(['controls-order', 'controls-like', 'controls-queue']);
    });

    it('cycles the shared mode and reflects its state and label', async () => {
        const toggleLoopMode = vi.fn();
        await renderDock(makePlayer('off', toggleLoopMode));

        const button = container.querySelector<HTMLButtonElement>('[data-tv-focus-key="controls-order"]');
        expect(button?.getAttribute('aria-label')).toBe(
            'tv.player.playOrder(tv.player.playOrderOff)',
        );
        expect(button?.getAttribute('aria-pressed')).toBe('false');
        expect(button?.classList.contains('is-order-active')).toBe(false);

        await act(async () => button?.click());
        expect(toggleLoopMode).toHaveBeenCalledOnce();

        await renderDock(makePlayer('one', toggleLoopMode));
        expect(button?.getAttribute('aria-label')).toBe(
            'tv.player.playOrder(player.loopOne)',
        );
        expect(button?.getAttribute('aria-pressed')).toBe('true');
        expect(button?.classList.contains('is-order-active')).toBe(true);
    });

    it('shows Personal FM as continuous and disables the loop control', async () => {
        const toggleLoopMode = vi.fn();
        await renderDock(makePlayer('one', toggleLoopMode, true));

        const button = container.querySelector<HTMLButtonElement>('[data-tv-focus-key="controls-order"]');
        expect(button?.disabled).toBe(true);
        expect(button?.getAttribute('aria-label')).toBe(
            'tv.player.playOrder(tv.player.playOrderFm)',
        );
        expect(button?.getAttribute('aria-pressed')).toBe('false');
        expect(button?.classList.contains('is-order-active')).toBe(false);

        await act(async () => button?.click());
        expect(toggleLoopMode).not.toHaveBeenCalled();
    });

});
