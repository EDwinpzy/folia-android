import { useEffect, useRef } from 'react';
import {
    BUILTIN_VISUALIZER_BACKGROUND_MODES,
    BUILTIN_VISUALIZER_MODES,
} from '../../types/visualizerModes';
import type { TvPlayerModel } from '../model/tvTypes';
import { resolveTvVoiceSeek } from '../model/tvVoiceSeek';
import type { TvSongLikeModel } from './useTvSongLike';

// Apply a command addressed to the active television player.

type VoiceControl = {
    operation: string;
    argument: string | null;
};

type VoiceControls = {
    enabled: boolean;
    player: TvPlayerModel;
    like: TvSongLikeModel;
    openQueue: () => boolean;
    closeQueue: () => boolean;
    openSearch: () => void;
    openEffects: () => boolean;
};

const nextMode = <Mode extends string>(modes: readonly Mode[], current: string): Mode | undefined =>
    modes[(modes.findIndex(mode => mode === current) + 1) % modes.length];

const applyControl = (command: VoiceControl, controls: VoiceControls): boolean => {
    const { player, like } = controls;
    switch (command.operation) {
        case 'queue_open': return controls.openQueue();
        case 'queue_close': return controls.closeQueue();
        case 'search_open': controls.openSearch(); return true;
        case 'effects_open': return controls.openEffects();
        case 'lyrics_next': {
            const mode = nextMode(BUILTIN_VISUALIZER_MODES, player.visualizerMode);
            if (!mode) return false;
            player.setVisualizerMode(mode);
            return true;
        }
        case 'background_next': {
            const mode = nextMode(
                BUILTIN_VISUALIZER_BACKGROUND_MODES.filter(mode => mode !== 'url'),
                player.backgroundMode,
            );
            if (!mode) return false;
            player.setBackgroundMode(mode);
            return true;
        }
    }
    if (!player.currentSong) return false;
    switch (command.operation) {
        case 'play': player.resumeCurrent(); return true;
        case 'pause': player.pause(); return true;
        case 'next': return player.next();
        case 'previous': return player.skipPrevious();
        case 'favorite_on':
        case 'favorite_off':
            if (like.disabled || like.pending) return false;
            if (like.isLiked !== (command.operation === 'favorite_on')) like.toggle();
            return true;
        case 'restart':
            player.seekTo(0);
            player.resumeCurrent();
            return true;
        case 'seek_relative':
        case 'seek_absolute': {
            const absolute = command.operation === 'seek_absolute';
            const seconds = resolveTvVoiceSeek(command.argument, player.duration, absolute);
            if (seconds === null) return false;
            if (absolute) player.seekTo(seconds);
            else player.seekBy(seconds);
            return true;
        }
        default: return false;
    }
};

export const useTvVoiceControls = (controls: VoiceControls): void => {
    const latest = useRef(controls);
    latest.current = controls;

    useEffect(() => {
        if (!controls.enabled) return undefined;
        const receive = (event: Event) => {
            const command = (event as CustomEvent<VoiceControl>).detail;
            if (typeof command?.operation === 'string' && applyControl(command, latest.current)) {
                event.preventDefault();
            }
        };
        window.addEventListener('folia-tv-voice-control', receive);
        return () => window.removeEventListener('folia-tv-voice-control', receive);
    }, [controls.enabled]);
};
