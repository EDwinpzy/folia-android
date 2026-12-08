// src/tv/hooks/useTvPlaybackQueue.ts

import { useCallback, useEffect, useRef, useState } from 'react';
import { getFromCache, saveToCache } from '../../services/db';
import { toPersonalFmRequestOptions } from '../../services/onlineMusic/fmModes';
import { omni } from '../../services/onlineMusic/omni';
import { retireBlobUrl } from '../../services/playbackBlobUrls';
import { useAudioSettingsStore } from '../../stores/useAudioSettingsStore';
import { useOnlineProviderAccountStore } from '../../stores/useOnlineProviderAccountStore';
import type { LyricData, SongResult } from '../../types';
import type { VisualizerBackgroundMode, VisualizerMode } from '../../types';
import type { PersonalFmLaunch } from '../../types/personalFm';
import { freshFmSongs } from '../../utils/fmQueue';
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
    next: () => void;
    previous: () => void;
    skipPrevious: () => void;
    seekBy: (deltaSeconds: number) => void;
    seekTo: (seconds: number) => void;
    setVisualizerMode: (mode: VisualizerMode) => void;
    setBackgroundMode: (mode: VisualizerBackgroundMode) => void;
};

/**
 * TV's single-deck queue. Source resolution and lyric matching are shared with the phone app, but
 * TV keeps its own current/queue state instead of mounting App's large controller graph.
 */
export const useTvPlaybackQueue = (transport: TvAudioTransport): TvPlaybackQueueModel => {
    const audioQuality = useAudioSettingsStore(state => state.audioQuality);
    const activeProviderId = useOnlineProviderAccountStore(state => state.activeProviderId);
    const userId = useOnlineProviderAccountStore(state => {
        const providerId = state.activeProviderId;
        return state.accounts[providerId]?.user?.id ?? null;
    });
    const [queue, setQueue] = useState<SongResult[]>([]);
    const [currentIndex, setCurrentIndex] = useState(-1);
    const [tvSong, setTvSong] = useState<SongResult | null>(null);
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
    const activeProviderIdRef = useRef(activeProviderId);
    const fmGenerationRef = useRef(0);
    const fmFetchingRef = useRef(false);
    const requestIdRef = useRef(0);
    const restoredRef = useRef(false);
    const mountedRef = useRef(true);
    const {
        reset,
        pause,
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

    const startPlayback = useCallback((
        songs: SongResult[],
        startIndex: number,
        personalFm: PersonalFmLaunch | null,
    ) => {
        if (songs.length === 0) return;
        const boundedIndex = Math.max(0, Math.min(songs.length - 1, startIndex));
        const song = songs[boundedIndex];
        if (!song) return;

        personalFmRef.current = personalFm;
        fmGenerationRef.current += 1;
        fmFetchingRef.current = false;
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
                loadSource(resolved.audioSrc, true);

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
        startPlayback(songs, startIndex, null);
    }, [startPlayback]);

    const playPersonalFm = useCallback((
        songs: SongResult[],
        launch: PersonalFmLaunch,
        startIndex = 0,
    ) => {
        startPlayback(songs, startIndex, launch);
    }, [startPlayback]);

    const playQueueItem = useCallback((index: number) => {
        const songs = queueRef.current;
        if (index < 0 || index >= songs.length) return;
        startPlayback(songs, index, personalFmRef.current);
    }, [startPlayback]);

    const extendPersonalFm = useCallback(async () => {
        const launch = personalFmRef.current;
        if (!launch || fmFetchingRef.current) return;

        fmFetchingRef.current = true;
        const generation = fmGenerationRef.current;
        const base = queueRef.current;
        try {
            const batch = await omni.getPersonalFm(
                toPersonalFmRequestOptions(launch, launch.station),
            );
            if (!mountedRef.current || generation !== fmGenerationRef.current) return;

            const fresh = freshFmSongs(base, batch);
            if (fresh.length === 0) {
                setError('personal-fm-empty');
                return;
            }
            startPlayback([...base, ...fresh], base.length, launch);
        } catch (error) {
            if (!mountedRef.current || generation !== fmGenerationRef.current) return;
            console.warn('[TV FM] next batch failed', error);
            setError('personal-fm-unavailable');
        } finally {
            if (generation === fmGenerationRef.current) fmFetchingRef.current = false;
        }
    }, [startPlayback]);

    const resumeCurrent = useCallback(() => {
        if (!tvSongRef.current) return;
        if (hasSource && queueRef.current.length > 0) {
            void resume();
            return;
        }
        startPlayback(queueRef.current, indexRef.current, personalFmRef.current);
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
        );
        if (step.type === 'play') startPlayback(songs, step.index, personalFmRef.current);
        else if (step.type === 'fetch-personal-fm') void extendPersonalFm();
    }, [extendPersonalFm, startPlayback]);

    const previous = useCallback(() => {
        const position = transport.currentTime.get();
        if (position > 3) {
            seekTransport(-position);
            return;
        }
        const songs = queueRef.current;
        const step = previousTvQueueStep(
            songs.length,
            indexRef.current,
            personalFmRef.current !== null,
        );
        if (step.type === 'play') startPlayback(songs, step.index, personalFmRef.current);
    }, [seekTransport, startPlayback, transport.currentTime]);

    const skipPrevious = useCallback(() => {
        const songs = queueRef.current;
        const step = previousTvQueueStep(
            songs.length,
            indexRef.current,
            personalFmRef.current !== null,
        );
        if (step.type === 'play') startPlayback(songs, step.index, personalFmRef.current);
    }, [startPlayback]);

    const seekBy = useCallback((deltaSeconds: number) => {
        seekTransport(deltaSeconds);
    }, [seekTransport]);

    const seekTo = useCallback((seconds: number) => {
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
        if (activeProviderIdRef.current === activeProviderId) return;
        activeProviderIdRef.current = activeProviderId;
        if (personalFmRef.current === null) return;
        personalFmRef.current = null;
        fmGenerationRef.current += 1;
        fmFetchingRef.current = false;
        console.info(`[TV FM] provider changed to ${activeProviderId}; Personal FM ended`);
    }, [activeProviderId]);

    return {
        currentSong: tvSong,
        currentIndex,
        queue,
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
        setVisualizerMode,
        setBackgroundMode,
    };
};
