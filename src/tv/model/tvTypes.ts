// src/tv/model/tvTypes.ts

import type { MotionValue } from 'framer-motion';
import type { RefObject } from 'react';
import type {
    LyricData,
    SongResult,
    StageLoopMode,
    VisualizerBackgroundMode,
    VisualizerMode,
} from '../../types';
import type { PersonalFmLaunch } from '../../types/personalFm';

export type TvPage = 'home' | 'player';

export type TvOverlay =
    | 'controls'
    | 'effects'
    | 'queue'
    | 'collection'
    | 'search'
    | 'login'
    | 'exit';

export type TvPlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export type TvPlayerModel = {
    audioRef: RefObject<HTMLAudioElement | null>;
    currentSong: SongResult | null;
    currentIndex: number;
    queue: SongResult[];
    loopMode: StageLoopMode;
    isPersonalFm: boolean;
    lyrics: LyricData | null;
    status: TvPlaybackStatus;
    error: string | null;
    currentTime: MotionValue<number>;
    positionRevision: number;
    duration: number;
    visualizerMode: VisualizerMode;
    backgroundMode: VisualizerBackgroundMode;
    isLyricsLoading: boolean;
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
