// src/tv/hooks/useTvPlaybackQueue.ts

import { useCallback, useEffect, useRef, useState } from 'react';
import { getFromCache, saveToCache } from '../../services/db';
import { retireBlobUrl } from '../../services/playbackBlobUrls';
import { useAudioSettingsStore } from '../../stores/useAudioSettingsStore';
import {
    useOnlineProviderAccountStore,
    type OnlineProviderAccountState,
} from '../../stores/useOnlineProviderAccountStore';
import type { LyricData, SongResult, StageLoopMode } from '../../types';
import type { VisualizerBackgroundMode, VisualizerMode } from '../../types';
import type { PersonalFmLaunch } from '../../types/personalFm';
import type { TvAudioTransport } from './useTvAudioTransport';
import { isLocalPlaybackSong } from '../../utils/appPlaybackGuards';
import {
    DEFAULT_VISUALIZER_BACKGROUND_MODE,
    DEFAULT_VISUALIZER_MODE,
    isBuiltinVisualizerBackgroundMode,
    isBuiltinVisualizerMode,
} from '../../types/visualizerModes';
import type { TvPlaybackStatus } from '../model/tvTypes';
import { nextTvQueueStep, previousTvQueueStep } from '../model/tvQueueNavigation';
import {
    loadTvSongAudio,
    loadTvSongLyrics,
    TvPlaybackSourceError,
} from '../services/tvPlaybackSource';
import { loadTvPersonalFmBatch, TV_PERSONAL_FM_REFILL_THRESHOLD } from '../services/tvPersonalFm';

const TV_VISUALIZER_MODE_STORAGE_KEY = 'folia_tv_visualizer_mode';
const TV_BACKGROUND_MODE_STORAGE_KEY = 'folia_tv_background_mode';

const readVisualizerMode = (): VisualizerMode => {
    if (typeof localStorage === 'undefined') return DEFAULT_VISUALIZER_MODE;
    const stored = localStorage.getItem(TV_VISUALIZER_MODE_STORAGE_KEY);
    return isBuiltinVisualizerMode(stored) ? stored : DEFAULT_VISUALIZER_MODE;
};

const readBackgroundMode = (): VisualizerBackgroundMode => {
    if (typeof localStorage === 'undefined') return DEFAULT_VISUALIZER_BACKGROUND_MODE;
    const stored = localStorage.getItem(TV_BACKGROUND_MODE_STORAGE_KEY);
    return isBuiltinVisualizerBackgroundMode(stored)
        ? stored
        : DEFAULT_VISUALIZER_BACKGROUND_MODE;
};

export type TvPlaybackQueueModel = {
    currentSong: SongResult | null;
    currentIndex: number;
    queue: SongResult[];
    loopMode: StageLoopMode;
    isPersonalFm: boolean;
    lyrics: LyricData | null;
    status: TvPlaybackStatus;
    error: string | null;
    duration: number;
    isLyricsLoading: boolean;
    visualizerMode: VisualizerMode;
    backgroundMode: VisualizerBackgroundMode;
    playQueue: (songs: SongResult[], startIndex?: number) => void;
    playPersonalFm: (songs: SongResult[], launch: PersonalFmLaunch, startIndex?: number) => void;
    playQueueItem: (index: number) => void;
    togglePlayback: () => void;
    resumeCurrent: () => void;
    pause: () => void;
    next: () => boolean;
    previous: () => void;
    skipPrevious: () => boolean;
    seekBy: (deltaSeconds: number) => void;
    seekTo: (seconds: number) => void;
    toggleLoopMode: () => void;
    setVisualizerMode: (mode: VisualizerMode) => void;
    setBackgroundMode: (mode: VisualizerBackgroundMode) => void;
};

/**
 * TV's single-deck queue. Source resolution and lyric matching are shared with the phone app, but
 * TV keeps its own current/queue state instead of mounting App's large controller graph.
 */
export const useTvPlaybackQueue = (transport: TvAudioTransport, isCar = false): TvPlaybackQueueModel => {
    const audioQuality = useAudioSettingsStore(state => state.audioQuality);
    const selectedLoopMode = useAudioSettingsStore(state => state.loopMode);
    // The car surface keeps its existing queue wrapping until it has its own mode control.
    const loopMode = isCar ? 'all' : selectedLoopMode;
    const toggleLoopMode = useAudioSettingsStore(state => state.handleToggleLoopMode);
    const activeProviderId = useOnlineProviderAccountStore(state => state.activeProviderId);
    const userId = useOnlineProviderAccountStore(state => {
        const providerId = state.activeProviderId;
        return state.accounts[providerId]?.user?.id ?? null;
    });
    const [queue, setQueue] = useState<SongResult[]>([]);
    const [currentIndex, setCurrentIndex] = useState(-1);
    const [tvSong, setTvSong] = useState<SongResult | null>(null);
    const [isPersonalFm, setIsPersonalFm] = useState(false);
    const [lyrics, setLyrics] = useState<LyricData | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [isLyricsLoading, setIsLyricsLoading] = useState(false);
    const [visualizerMode, setVisualizerModeState] = useState<VisualizerMode>(readVisualizerMode);
    const [backgroundMode, setBackgroundModeState] = useState<VisualizerBackgroundMode>(
        readBackgroundMode,
    );
    const queueRef = useRef<SongResult[]>([]);
    const indexRef = useRef(-1);
    const tvSongRef = useRef<SongResult | null>(null);
    const personalFmRef = useRef<PersonalFmLaunch | null>(null);
    const fmOwnerRef = useRef({ providerId: activeProviderId, userId });
    const fmGenerationRef = useRef(0);
    const fmFetchingRef = useRef(false);
    const fmPrefetchRef = useRef<{ length: number; index: number } | null>(null);
    const [fmRefillRevision, setFmRefillRevision] = useState(0);
    const fmWaitingIndexRef = useRef<number | null>(null);
    const requestIdRef = useRef(0);
    const restoredRef = useRef(false);
    const mountedRef = useRef(true);
    const {
        reset,
        pause: pauseTransport,
        resume,
        seekBy: seekTransport,
        seekTo: seekTransportTo,
        loadSource,
        hasSource,
        fail,
    } = transport;

    const commitQueue = useCallback((songs: SongResult[], index: number) => {
        queueRef.current = songs;
        indexRef.current = index;
        setQueue(songs);
        setCurrentIndex(index);
    }, []);

    const setPersonalFmSession = useCallback((launch: PersonalFmLaunch | null) => {
        personalFmRef.current = launch;
        setIsPersonalFm(launch !== null);
        fmGenerationRef.current += 1;
        fmFetchingRef.current = false;
        fmPrefetchRef.current = null;
        fmWaitingIndexRef.current = null;
    }, []);

    const playWhenReadyRef = useRef(true);
    const startPlayback = useCallback((
        songs: SongResult[],
        startIndex: number,
    ) => {
        if (songs.length === 0) return;
        const boundedIndex = Math.max(0, Math.min(songs.length - 1, startIndex));
        const song = songs[boundedIndex];
        if (!song) return;

        fmWaitingIndexRef.current = null;
        playWhenReadyRef.current = true;
        const requestId = ++requestIdRef.current;
        const isCurrent = () => requestIdRef.current === requestId;
        commitQueue(songs, boundedIndex);
        tvSongRef.current = song;
        setTvSong(song);
        setLyrics(null);
        setError(null);
        setIsLyricsLoading(false);
        reset();
        void Promise.all([
            saveToCache('last_song', song),
            saveToCache('last_queue', songs),
        ]).catch(() => undefined);

        void (async () => {
            try {
                const resolved = await loadTvSongAudio(song, audioQuality, isCurrent);
                if (!isCurrent()) return;
                tvSongRef.current = resolved.song;
                setTvSong(resolved.song);
                retireBlobUrl(resolved.audioSrc);
                loadSource(resolved.audioSrc, playWhenReadyRef.current);

                await loadTvSongLyrics({
                    song: resolved.song,
                    localSong: resolved.localSong,
                    userId,
                    isCurrent,
                    onLyrics: nextLyrics => {
                        if (isCurrent()) setLyrics(nextLyrics);
                    },
                    onLoadingChange: loading => {
                        if (isCurrent()) setIsLyricsLoading(loading);
                    },
                });
            } catch (loadError) {
                if (!isCurrent() || (loadError instanceof DOMException && loadError.name === 'AbortError')) return;
                const reason = loadError instanceof TvPlaybackSourceError
                    ? loadError.reason
                    : loadError instanceof Error
                        ? loadError.message
                        : 'unknown';
                setError(reason);
                setIsLyricsLoading(false);
                fail();
            }
        })();
    }, [audioQuality, commitQueue, fail, loadSource, reset, userId]);

    const playQueue = useCallback((songs: SongResult[], startIndex = 0) => {
        if (songs.length === 0) return;
        setPersonalFmSession(null);
        startPlayback(songs, startIndex);
    }, [setPersonalFmSession, startPlayback]);

    const playPersonalFm = useCallback((
        songs: SongResult[],
        launch: PersonalFmLaunch,
        startIndex = 0,
    ) => {
        if (songs.length === 0) return;
        setPersonalFmSession(launch);
        startPlayback(songs, startIndex);
    }, [setPersonalFmSession, startPlayback]);

    const playQueueItem = useCallback((index: number) => {
        const songs = queueRef.current;
        if (index < 0 || index >= songs.length) return;
        startPlayback(songs, index);
    }, [startPlayback]);

    const extendPersonalFm = useCallback(async (advanceAtTail: boolean) => {
        const launch = personalFmRef.current;
        if (!launch) return;
        if (advanceAtTail) fmWaitingIndexRef.current = indexRef.current;
        if (fmFetchingRef.current) return;

        fmFetchingRef.current = true;
        const generation = fmGenerationRef.current;
        const isCurrent = () => {
            const account = useOnlineProviderAccountStore.getState();
            const accounts: Partial<Record<string, OnlineProviderAccountState>> = account.accounts;
            return mountedRef.current && generation === fmGenerationRef.current
                && account.activeProviderId === activeProviderId
                && (accounts[activeProviderId]?.user?.id ?? null) === userId;
        };
        const base = queueRef.current;
        const startedAt = indexRef.current;
        fmPrefetchRef.current = { length: base.length, index: startedAt };
        try {
            const fresh = await loadTvPersonalFmBatch(launch, base, isCurrent);
            if (!isCurrent()) return;

            const waitingForNext = fmWaitingIndexRef.current === indexRef.current;
            if (fresh.length === 0) {
                if (waitingForNext) setError('personal-fm-empty');
                return;
            }
            const extended = [...base, ...fresh];
            if (waitingForNext) {
                startPlayback(extended, base.length);
            } else {
                commitQueue(extended, indexRef.current);
                void saveToCache('last_queue', extended).catch(() => undefined);
            }
        } catch (error) {
            if (!isCurrent()) return;
            console.warn('[TV FM] next batch failed', error);
            if (fmWaitingIndexRef.current === indexRef.current) setError('personal-fm-unavailable');
        } finally {
            if (isCurrent()) {
                fmFetchingRef.current = false;
                fmWaitingIndexRef.current = null;
                if (queueRef.current === base && indexRef.current > startedAt) {
                    setFmRefillRevision(revision => revision + 1);
                }
            }
        }
    }, [activeProviderId, commitQueue, startPlayback, userId]);

    const pause = useCallback(() => {
        fmWaitingIndexRef.current = null;
        playWhenReadyRef.current = false;
        pauseTransport();
    }, [pauseTransport]);

    const resumeCurrent = useCallback(() => {
        if (!tvSongRef.current) return;
        fmWaitingIndexRef.current = null;
        if (hasSource && queueRef.current.length > 0) {
            void resume();
            return;
        }
        startPlayback(queueRef.current, indexRef.current);
    }, [hasSource, resume, startPlayback]);

    const togglePlayback = useCallback(() => {
        if (transport.status === 'playing') {
            pause();
            return;
        }
        if (transport.status === 'paused' && hasSource) {
            void resume();
            return;
        }
        resumeCurrent();
    }, [hasSource, pause, resume, resumeCurrent, transport.status]);

    const next = useCallback(() => {
        const songs = queueRef.current;
        const step = nextTvQueueStep(
            songs.length,
            indexRef.current,
            personalFmRef.current !== null,
            loopMode,
        );
        if (step.type === 'play') startPlayback(songs, step.index);
        else if (step.type === 'fetch-personal-fm') void extendPersonalFm(true);
        return step.type !== 'none';
    }, [extendPersonalFm, loopMode, startPlayback]);

    const previous = useCallback(() => {
        const position = transport.currentTime.get();
        if (position > 3) {
            fmWaitingIndexRef.current = null;
            seekTransport(-position);
            return;
        }
        const songs = queueRef.current;
        const step = previousTvQueueStep(
            songs.length,
            indexRef.current,
            personalFmRef.current !== null,
            loopMode,
        );
        if (step.type === 'play') startPlayback(songs, step.index);
    }, [loopMode, seekTransport, startPlayback, transport.currentTime]);

    const skipPrevious = useCallback(() => {
        const songs = queueRef.current;
        const step = previousTvQueueStep(
            songs.length,
            indexRef.current,
            personalFmRef.current !== null,
            loopMode,
        );
        if (step.type === 'play') startPlayback(songs, step.index);
        return step.type === 'play';
    }, [loopMode, startPlayback]);

    const seekBy = useCallback((deltaSeconds: number) => {
        fmWaitingIndexRef.current = null;
        seekTransport(deltaSeconds);
    }, [seekTransport]);

    const seekTo = useCallback((seconds: number) => {
        fmWaitingIndexRef.current = null;
        seekTransportTo(seconds);
    }, [seekTransportTo]);

    const setVisualizerMode = useCallback((mode: VisualizerMode) => {
        if (!isBuiltinVisualizerMode(mode)) return;
        setVisualizerModeState(mode);
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(TV_VISUALIZER_MODE_STORAGE_KEY, mode);
        }
    }, []);

    const setBackgroundMode = useCallback((mode: VisualizerBackgroundMode) => {
        if (!isBuiltinVisualizerBackgroundMode(mode)) return;
        setBackgroundModeState(mode);
        if (typeof localStorage !== 'undefined') {
            localStorage.setItem(TV_BACKGROUND_MODE_STORAGE_KEY, mode);
        }
    }, []);

    useEffect(() => {
        if (restoredRef.current) return;
        restoredRef.current = true;
        void Promise.all([
            getFromCache<SongResult>('last_song'),
            getFromCache<SongResult[]>('last_queue'),
        ]).then(([lastSong, lastQueue]) => {
            if (
                !mountedRef.current
                || !lastSong
                || tvSongRef.current
                || queueRef.current.length > 0
            ) return;
            const restoredQueue = Array.isArray(lastQueue) && lastQueue.length > 0 ? lastQueue : [lastSong];
            const restoredIndex = Math.max(0, restoredQueue.findIndex(song => (
                isLocalPlaybackSong(song) && isLocalPlaybackSong(lastSong)
                    ? song.localRef?.songId === lastSong.localRef?.songId
                    : song.id === lastSong.id
            )));
            commitQueue(restoredQueue, restoredIndex);
            tvSongRef.current = lastSong;
            setTvSong(lastSong);
        }).catch(() => undefined);
    }, [commitQueue]);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            requestIdRef.current += 1;
            pause();
        };
    }, [pause]);

    useEffect(() => {
        const owner = fmOwnerRef.current;
        if (owner.providerId === activeProviderId && owner.userId === userId) return;
        fmOwnerRef.current = { providerId: activeProviderId, userId };
        if (personalFmRef.current !== null) setPersonalFmSession(null);
    }, [activeProviderId, setPersonalFmSession, userId]);

    useEffect(() => {
        const attempt = fmPrefetchRef.current;
        if (
            personalFmRef.current === null
            || currentIndex < 0
            || queue.length - currentIndex > TV_PERSONAL_FM_REFILL_THRESHOLD
            || (attempt?.length === queue.length && attempt.index >= currentIndex)
        ) return;
        void extendPersonalFm(false);
    }, [currentIndex, extendPersonalFm, fmRefillRevision, queue]);

    return {
        currentSong: tvSong,
        currentIndex,
        queue,
        loopMode,
        isPersonalFm,
        lyrics,
        status: transport.status,
        error,
        duration: transport.duration,
        isLyricsLoading,
        visualizerMode,
        backgroundMode,
        playQueue,
        playPersonalFm,
        playQueueItem,
        togglePlayback,
        resumeCurrent,
        pause,
        next,
        previous,
        skipPrevious,
        seekBy,
        seekTo,
        toggleLoopMode,
        setVisualizerMode,
        setBackgroundMode,
    };
};
