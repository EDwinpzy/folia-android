// src/tv/TvApp.tsx

import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { applyKeepScreenOn, readStoredKeepScreenOn } from '../services/androidKeepScreenOn';
import { omni } from '../services/onlineMusic/omni';
import { useNativeBackButton } from '../hooks/useNativeBackButton';
import { canRetryLogin } from '../library/core/account/accountRules';
import { useCarInitialFocus } from '../car/useCarInitialFocus';
import { useCarInputModality } from '../car/useCarInputModality';
import { CarHome, initialCarView } from '../car/CarHome';
import {
    DAILY_RECOMMENDATIONS_CARD_ID,
    PERSONAL_FM_CARD_ID,
} from '../library/core/home/homeCards';
import type { SongResult } from '../types';
import type { ProviderCollection } from '../types/onlineMusic';
import type { PersonalFmLaunch } from '../types/personalFm';
import { TvChunkFailureOverlay } from './components/TvChunkFailureOverlay';
import { TvChunkLoadBoundary } from './components/TvChunkLoadBoundary';
import { TvCarRecentPlaysRecorder } from './components/TvCarRecentPlaysRecorder';
import { TvCollectionOverlay } from './components/TvCollectionOverlay';
import { TvExitOverlay } from './components/TvExitOverlay';
import { TvLoginOverlay } from './components/TvLoginOverlay';
import { TvQueueOverlay } from './components/TvQueueOverlay';
import { TvSearchOverlay } from './components/TvSearchOverlay';
import { useTvAccount } from './hooks/useTvAccount';
import { useTvControlsAutoHide } from './hooks/useTvControlsAutoHide';
import { useTvFocus } from './hooks/useTvFocus';
import { useTvLibrary } from './hooks/useTvLibrary';
import { useTvNativePlayback } from './hooks/useTvNativePlayback';
import { useTvOnlineHome } from './hooks/useTvOnlineHome';
import { useTvPerformanceProfile } from './hooks/useTvPerformanceProfile';
import { useTvPlayer } from './hooks/useTvPlayer';
import { useTvRemote } from './hooks/useTvRemote';
import { useTvVoicePlay } from './hooks/useTvVoicePlay';
import { getPlaybackSongKey } from '../utils/appPlaybackGuards';
import { clickFocusedTvElement } from './input/focusDom';
import { isTvDirection, type TvRemoteAction } from './input/tvKeys';
import { createTvPlaybackHorizontalGesture } from './input/tvPlaybackHorizontalGesture';
import {
    createTvTrackSkipGesture,
    handleTvPlayerHorizontalAction,
    TV_TRACK_SKIP_INTERVAL_MS,
} from './input/tvTrackSkipGesture';
import { shouldRevealTvPlayerChrome } from './model/tvPlayerChrome';
import { selectTvVoiceNamedItem } from './model/tvVoiceEntry';
import { selectTvVoicePlayQueue } from './model/tvVoicePlay';
import {
    isTvPlayerControlsVisible,
    resolveTvBackRoute,
    resolveTvEffectsRoute,
    resolveTvLayer,
    resolveTvQueueRoute,
    TV_HOME_ROUTE,
    type TvRoute,
} from './model/tvRoute';
import { TvHome } from './pages/TvHome';

let playerImportPromise: Promise<typeof import('./pages/TvPlayer')> | null = null;
let effectsImportPromise: Promise<typeof import('./components/TvEffectsOverlay')> | null = null;

// Reuse the in-flight import so a user action cannot start a second Vite preload that skips
// the CSS dependency still being loaded by the idle prefetch.
const loadTvPlayer = () => {
    playerImportPromise ??= import('./pages/TvPlayer');
    return playerImportPromise;
};
const loadTvEffectsOverlay = () => {
    effectsImportPromise ??= import('./components/TvEffectsOverlay');
    return effectsImportPromise;
};

const TvPlayer = lazy(() => loadTvPlayer().then(module => ({ default: module.TvPlayer })));
const TvEffectsOverlay = lazy(() => (
    loadTvEffectsOverlay().then(module => ({ default: module.TvEffectsOverlay }))
));

const RESET_FOCUS_MEMORY_LAYERS = [
    'exit',
    'login',
    'collection',
    'search',
    'queue',
    'effects',
    'failure',
] as const;

export const TvApp = ({ variant = 'tv' }: { variant?: 'tv' | 'car' } = {}) => {
    const isCar = variant === 'car';
    const player = useTvPlayer();
    const nativePlayback = useTvNativePlayback(player, isCar ? 'car' : 'tv');
    const performanceProfile = useTvPerformanceProfile();
    const constrained = isCar || performanceProfile.tier === 'constrained';
    useCarInitialFocus(isCar);
    const touchInput = useCarInputModality(isCar);
    const account = useTvAccount({ onProviderSwitch: player.pause });
    const library = useTvLibrary(account);
    const online = useTvOnlineHome(account);
    const { cancelRadioPlayback } = online;
    const currentSongKey = player.currentSong ? getPlaybackSongKey(player.currentSong) : null;
    const playbackHorizontalGesture = useMemo(createTvPlaybackHorizontalGesture, []);
    const trackSkipGestureRef = useRef(createTvTrackSkipGesture());
    const pendingChromeRevealTimerRef = useRef<number | null>(null);
    const [carSeeking, setCarSeeking] = useState(false);
    const [carView, setCarView] = useState(initialCarView);
    const [route, setRoute] = useState<TvRoute>(TV_HOME_ROUTE);
    const [collection, setCollection] = useState<ProviderCollection | null>(null);
    const [loginError, setLoginError] = useState<string | null>(null);
    const [chunkFailure, setChunkFailure] = useState(false);
    const loginCompletionBaselineRef = useRef<number | null>(null);
    const playerChunkPrefetchFailedRef = useRef(false);
    const effectsChunkPrefetchFailedRef = useRef(false);
    const routeRef = useRef(route);
    routeRef.current = route;
    const activeLayer = chunkFailure ? 'failure' : resolveTvLayer(route);

    const reportChunkFailure = useCallback((error: unknown) => {
        console.warn('[TV App] Chunk load failed', error);
        if (routeRef.current.page === 'player' || routeRef.current.overlay === 'effects') setChunkFailure(true);
    }, []);

    const dismissChunkFailure = useCallback(() => {
        setChunkFailure(false);
        setRoute(TV_HOME_ROUTE);
    }, []);

    useNativeBackButton();

    useEffect(() => {
        const idleWindow = window as Window & {
            requestIdleCallback?: (
                callback: () => void,
                options?: { timeout: number },
            ) => number;
            cancelIdleCallback?: (handle: number) => void;
        };
        let idleHandle: number | null = null;
        let timeoutHandle: number | null = null;
        const preload = () => {
            void loadTvPlayer().catch(error => {
                console.warn('[TV App] Player chunk preload failed', error);
                playerChunkPrefetchFailedRef.current = true;
            });
            if (isCar) return;
            void loadTvEffectsOverlay().catch(error => {
                console.warn('[TV App] Effects chunk preload failed', error);
                effectsChunkPrefetchFailedRef.current = true;
            });
        };
        if (typeof idleWindow.requestIdleCallback === 'function') {
            idleHandle = idleWindow.requestIdleCallback(preload, { timeout: 3500 });
        } else {
            timeoutHandle = window.setTimeout(preload, 1200);
        }
        return () => {
            if (idleHandle !== null) idleWindow.cancelIdleCallback?.(idleHandle);
            if (timeoutHandle !== null) window.clearTimeout(timeoutHandle);
        };
    }, [isCar]);

    const closeAccount = useCallback(() => {
        if (account.pendingSwitch) account.cancelSwitch(account.pendingSwitch.request.id);
        account.closeLogin();
        setRoute(current => ({ ...current, overlay: null }));
        setLoginError(null);
        loginCompletionBaselineRef.current = null;
    }, [account.cancelSwitch, account.closeLogin, account.pendingSwitch]);

    const cancelPendingChromeReveal = useCallback(() => {
        if (pendingChromeRevealTimerRef.current === null) return;
        window.clearTimeout(pendingChromeRevealTimerRef.current);
        pendingChromeRevealTimerRef.current = null;
    }, []);

    const revealPlayerChrome = useCallback(() => {
        cancelPendingChromeReveal();
        setRoute(current => (
            current.page === 'player' && !current.overlay
                ? { ...current, overlay: 'controls' }
                : current
        ));
    }, [cancelPendingChromeReveal]);

    const schedulePlayerChromeReveal = useCallback(() => {
        cancelPendingChromeReveal();
        // A hidden-player horizontal press may start a double-tap skip. Delay chrome
        // activation until the second press can no longer complete that gesture.
        pendingChromeRevealTimerRef.current = window.setTimeout(() => {
            pendingChromeRevealTimerRef.current = null;
            trackSkipGestureRef.current.clear();
            revealPlayerChrome();
        }, TV_TRACK_SKIP_INTERVAL_MS);
    }, [cancelPendingChromeReveal, revealPlayerChrome]);

    const closeControls = useCallback(() => {
        cancelPendingChromeReveal();
        trackSkipGestureRef.current.clear();
        setRoute(current => (
            current.overlay === 'controls' ? { ...current, overlay: null } : current
        ));
    }, [cancelPendingChromeReveal]);

    const hideControls = useCallback(() => closeControls(), [closeControls]);
    const touchControls = useTvControlsAutoHide({
        active: !isCar && !chunkFailure && !carSeeking && route.page === 'player' && route.overlay === 'controls',
        onHide: hideControls,
    });
    const revealPlayerChromeFromTouch = useCallback(() => {
        revealPlayerChrome();
        touchControls();
    }, [revealPlayerChrome, touchControls]);
    const defaultFocus = useMemo(() => ({
        home: isCar ? 'car-play' : 'home-hero',
        controls: 'controls-play',
        effects: `effects-lyrics-${player.visualizerMode}`,
        queue: player.currentIndex >= 0
            ? 'queue-current'
            : player.queue[0]
                ? `queue-${player.queue[0].id}-0`
                : undefined,
        collection: 'collection-play-all',
        search: 'search-input',
        exit: 'exit-background',
        failure: 'failure-home',
        login: account.pendingSwitch
            ? 'login-switch-confirm'
            : account.login?.methods[0]
                ? `login-method-${account.login.methods[0].id}`
                : account.login
                    ? account.login.localService.failed
                        ? 'login-restart'
                        : canRetryLogin(account.login, Date.now())
                            ? 'login-retry'
                            : `login-provider-${account.activeProviderId}`
                    : `login-provider-${account.activeProviderId}`,
    }), [
        account.activeProviderId,
        account.login,
        account.pendingSwitch,
        isCar,
        player.currentIndex,
        player.queue[0]?.id,
        player.visualizerMode,
    ]);
    const { moveFocus } = useTvFocus(
        activeLayer,
        `${route.page}:${route.overlay}:${collection?.id ?? ''}:${player.currentIndex}:${
            account.login?.phase ?? ''
        }:${account.pendingSwitch?.request.id ?? ''}`,
        defaultFocus,
        RESET_FOCUS_MEMORY_LAYERS,
    );

    const goBack = useCallback((): boolean => {
        cancelRadioPlayback();
        if (route.overlay === 'login') {
            closeAccount();
            return true;
        }
        const next = isCar && route.page === 'player' && route.overlay === 'controls'
            ? TV_HOME_ROUTE
            : resolveTvBackRoute(route, { offerExit: !isCar });
        if (!next) return false;
        if (route.overlay === 'collection') setCollection(null);
        setRoute(next);
        return true;
    }, [cancelRadioPlayback, closeAccount, isCar, route]);

    const handleAction = useCallback((
        action: TvRemoteAction,
        { repeat }: { repeat: boolean },
    ): boolean => {
        if (
            !isCar && !chunkFailure && route.page === 'player' && route.overlay === null
            && (action === 'left' || action === 'right')
        ) {
            if (!repeat) playbackHorizontalGesture.press(action, player);
            return true;
        }
        if (action === 'back' || chunkFailure || route.page !== 'player' || route.overlay !== null) {
            playbackHorizontalGesture.clear();
        } else {
            playbackHorizontalGesture.finish(player);
        }

        if (action === 'back') {
            cancelPendingChromeReveal();
            trackSkipGestureRef.current.clear();
            if (chunkFailure) {
                setChunkFailure(false);
                setRoute(TV_HOME_ROUTE);
                return true;
            }
            return goBack();
        }

        if (chunkFailure) {
            if (action === 'ok') return clickFocusedTvElement();
            if (isTvDirection(action)) return moveFocus(action);
            return true;
        }

        if (!isCar && route.page === 'player' && action === 'menu') {
            cancelPendingChromeReveal();
            trackSkipGestureRef.current.clear();
            if (route.overlay !== 'queue') console.info('[TV Player] Menu opened queue');
            setRoute(resolveTvQueueRoute);
            return true;
        }

        if (handleTvPlayerHorizontalAction({
            route,
            action,
            repeat,
            now: performance.now(),
            gesture: trackSkipGestureRef.current,
            cancelPendingChromeReveal,
            scheduleChromeReveal: schedulePlayerChromeReveal,
            skipPrevious: player.skipPrevious,
            next: player.next,
            moveFocus,
        })) return true;

        if (route.page === 'player' && !route.overlay && shouldRevealTvPlayerChrome(action)) {
            trackSkipGestureRef.current.clear();
            revealPlayerChrome();
            return true;
        }

        cancelPendingChromeReveal();
        // Any other action abandons an in-flight hidden-player skip gesture.
        trackSkipGestureRef.current.clear();

        if (action === 'ok') return clickFocusedTvElement();
        if (isTvDirection(action)) return moveFocus(action);
        if (action === 'menu') return false;
        return false;
    }, [
        cancelPendingChromeReveal,
        chunkFailure,
        goBack,
        isCar,
        playbackHorizontalGesture,
        player,
        revealPlayerChrome,
        route,
        moveFocus,
        schedulePlayerChromeReveal,
    ]);

    useLayoutEffect(() => () => playbackHorizontalGesture.clear(), [
        playbackHorizontalGesture,
        route.page,
        route.overlay,
        chunkFailure,
        currentSongKey,
        player.currentIndex,
    ]);

    useTvRemote({
        onAction: handleAction,
        onRelease: action => {
            if (action === 'left' || action === 'right') playbackHorizontalGesture.release(action, player);
        },
        onReset: playbackHorizontalGesture.clear,
        onHandledKey: () => {
            if (!chunkFailure && route.overlay === 'controls') touchControls();
        },
    });

    useEffect(() => {
        if (route.overlay !== 'login' || account.pendingSwitch) return;
        const completion = account.lastLoginCompletion;
        if (
            !completion
            || completion.outcome !== 'completed'
            || completion.sessionId === loginCompletionBaselineRef.current
        ) return;
        loginCompletionBaselineRef.current = completion.sessionId;
        setRoute(current => ({ ...current, overlay: null }));
        setLoginError(null);
    }, [account.lastLoginCompletion, account.pendingSwitch, route.overlay]);

    useEffect(() => {
        applyKeepScreenOn(route.page === 'player' || readStoredKeepScreenOn());
    }, [route.page]);

    useEffect(() => () => cancelPendingChromeReveal(), [cancelPendingChromeReveal]);

    const openAccount = useCallback(() => {
        cancelRadioPlayback();
        setLoginError(null);
        loginCompletionBaselineRef.current = account.lastLoginCompletion?.sessionId ?? null;
        setRoute(current => ({ ...current, overlay: 'login' }));
    }, [account.lastLoginCompletion, cancelRadioPlayback]);

    const openSearch = useCallback(() => {
        cancelRadioPlayback();
        setRoute(current => (
            current.page === 'home' ? { ...current, overlay: 'search' } : current
        ));
    }, [cancelRadioPlayback]);

    const openPlayer = useCallback(() => {
        if (playerChunkPrefetchFailedRef.current) {
            setChunkFailure(true);
            return;
        }
        setRoute(current => ({ ...current, page: 'player', overlay: isCar ? 'controls' : null }));
    }, [isCar]);

    const openCarQueue = useCallback(() => {
        cancelRadioPlayback();
        setRoute(current => ({ ...current, overlay: 'queue' }));
    }, [cancelRadioPlayback]);

    const openEffects = useCallback(() => {
        if (effectsChunkPrefetchFailedRef.current) {
            setChunkFailure(true);
            return;
        }
        void loadTvEffectsOverlay()
            .then(() => {
                setRoute(resolveTvEffectsRoute);
            })
            .catch(reportChunkFailure);
    }, [reportChunkFailure]);

    const leaveInBackground = useCallback(() => {
        setRoute(current => (
            current.overlay === 'exit' ? { ...current, overlay: null } : current
        ));
        void nativePlayback.moveToBackground().then(moved => {
            if (moved) return;
            setRoute(current => (
                current.overlay ? current : { ...current, overlay: 'exit' }
            ));
        });
    }, [nativePlayback.moveToBackground]);

    const exitTvApp = useCallback(() => {
        void nativePlayback.exitApp();
    }, [nativePlayback.exitApp]);

    const activateHero = useCallback(() => {
        cancelRadioPlayback();
        if (player.currentSong) {
            player.resumeCurrent();
            openPlayer();
            return;
        }
        if (library.localSongs.length > 0) {
            player.playQueue(library.localSongs, 0);
            openPlayer();
            return;
        }
        if (library.likedSongs.length > 0) {
            player.playQueue(library.likedSongs, 0);
            openPlayer();
            return;
        }
        if (!account.isAuthenticated) openAccount();
    }, [account.isAuthenticated, cancelRadioPlayback, library.likedSongs, library.localSongs, openAccount, openPlayer, player]);

    const playTracks = useCallback((songs: SongResult[], startIndex: number, stayOnHome = false) => {
        if (songs.length === 0) return;
        cancelRadioPlayback();
        player.playQueue(songs, startIndex);
        setCollection(null);
        if (!stayOnHome) openPlayer();
    }, [cancelRadioPlayback, openPlayer, player]);

    const playPersonalFm = useCallback((
        songs: SongResult[],
        launch: PersonalFmLaunch,
    ) => {
        if (songs.length === 0) return;
        player.playPersonalFm(songs, launch);
        setCollection(null);
        openPlayer();
    }, [openPlayer, player]);

    const playCollection = useCallback(async (
        collection: ProviderCollection | null | undefined,
    ): Promise<boolean> => {
        if (!collection) return false;
        try {
            const limit = Math.min(200, Math.max(1, collection.trackCount ?? 100));
            const page = await omni.getCollectionTracks(collection, { limit, offset: 0 });
            const playable = selectTvVoicePlayQueue(page.items, '');
            if (!playable) return false;
            playTracks(playable.songs, playable.startIndex);
            return true;
        } catch (error) {
            console.warn('[TV Voice] Collection playback failed', error);
            return false;
        }
    }, [playTracks]);

    const playVoiceEntry = useCallback(async (
        entry: string,
        query: string | null,
    ): Promise<boolean> => {
        switch (entry) {
            case 'music.resume':
                activateHero();
                return true;
            case 'music.liked':
                if (library.likedSongs.length === 0) return false;
                playTracks(library.likedSongs, 0);
                return true;
            case 'music.local':
                if (library.localSongs.length === 0) return false;
                playTracks(library.localSongs, 0);
                return true;
            case 'music.recent':
                if (library.recentLocalSongs.length === 0) return false;
                playTracks(library.recentLocalSongs, 0);
                return true;
            case 'music.personal_fm': {
                const playback = await online.playPersonalFm();
                if (!playback) return false;
                playPersonalFm(playback.songs, playback.launch);
                return true;
            }
            case 'music.daily_recommendations': {
                const songs = await online.playDailyRecommendations();
                if (!songs) return false;
                playTracks(songs, 0);
                return true;
            }
            case 'music.cloud':
                return playCollection(library.playlists.find(item => item.type === 'cloud'));
            case 'music.playlist':
                return playCollection(selectTvVoiceNamedItem(library.playlists, query));
            case 'music.album': {
                const card = selectTvVoiceNamedItem(online.albumCards, query);
                return playCollection(card?.raw as ProviderCollection | undefined);
            }
            case 'music.radio': {
                const card = selectTvVoiceNamedItem(
                    online.radioCards.filter(item => (
                        item.id !== PERSONAL_FM_CARD_ID
                        && item.id !== DAILY_RECOMMENDATIONS_CARD_ID
                    )),
                    query,
                );
                if (!card) return false;
                const selection =
                    (card.raw as { personalFm?: PersonalFmLaunch } | undefined)?.personalFm;
                if (selection) {
                    const playback = await online.playPersonalFm(selection);
                    if (!playback) return false;
                    playPersonalFm(playback.songs, playback.launch);
                    return true;
                }
                return playCollection(card?.raw as ProviderCollection | undefined);
            }
            default:
                return false;
        }
    }, [
        activateHero,
        library.likedSongs,
        library.localSongs,
        library.playlists,
        library.recentLocalSongs,
        online.albumCards,
        online.playDailyRecommendations,
        online.playPersonalFm,
        online.radioCards,
        playCollection,
        playPersonalFm,
        playTracks,
    ]);

    useTvVoicePlay({
        onPlayTracks: playTracks,
        onResume: activateHero,
        onPlayEntry: playVoiceEntry,
    });

    const openCollection = useCallback((nextCollection: ProviderCollection) => {
        cancelRadioPlayback();
        setCollection(nextCollection);
        setRoute(current => ({ ...current, overlay: 'collection' }));
    }, [cancelRadioPlayback]);

    return (
        <div
            className={`tv-app${route.page === 'player' ? ' is-player' : ''}${
                constrained ? ' is-constrained' : ''
            }${isCar ? ' is-car' : ''}${touchInput ? ' is-touch-input' : ''}`}
            data-tv-performance-tier={performanceProfile.tier}
            data-tv-variant={variant}
        >
            <audio
                ref={player.audioRef}
                className="tv-audio"
                preload="metadata"
                playsInline
                crossOrigin="anonymous"
            />
            {isCar && (
                <TvCarRecentPlaysRecorder
                    audioRef={player.audioRef}
                    currentSong={player.currentSong}
                />
            )}
            <TvChunkLoadBoundary
                key={route.page}
                onChunkError={reportChunkFailure}
            >
                {route.page === 'home' && isCar ? (
                    <CarHome
                        account={account}
                        library={library}
                        player={player}
                        online={online}
                        onOpenCollection={openCollection}
                        onPlayPersonalFm={playPersonalFm}
                        onOpenEffects={() => setRoute({ page: 'home', overlay: 'effects' })}
                        view={carView}
                        onViewChange={view => {
                            cancelRadioPlayback();
                            setCarView(view);
                        }}
                        onActivateHero={() => {
                            const songs = library.recentPlayedSongs.length ? library.recentPlayedSongs : library.likedSongs;
                            if (songs.length) playTracks(songs, 0, true);
                            else openSearch();
                        }}
                        onOpenPlayer={openPlayer}
                        onOpenQueue={openCarQueue}
                        onOpenAccount={openAccount}
                        onOpenSearch={openSearch}
                        onPlayTracks={(songs, index) => playTracks(songs, index, true)}
                        inert={route.overlay !== null}
                    />
                ) : route.page === 'home' ? (
                    <TvHome
                        account={account}
                        library={library}
                        online={online}
                        player={player}
                        onActivateHero={activateHero}
                        onOpenAccount={openAccount}
                        onOpenSearch={openSearch}
                        onPlayTracks={playTracks}
                        onPlayPersonalFm={playPersonalFm}
                        onOpenCollection={openCollection}
                        inert={route.overlay !== null}
                    />
                ) : (
                    <Suspense fallback={<div className="tv-page tv-player-page" aria-busy="true" />}>
                        <TvPlayer
                            player={player}
                            controlsOpen={isTvPlayerControlsVisible(route, isCar)}
                            constrained={constrained}
                            isCar={isCar}
                            onSeekingChange={isCar ? setCarSeeking : undefined}
                            onHome={isCar ? () => setRoute(TV_HOME_ROUTE) : undefined}
                            onOpenQueue={() => setRoute(current => ({ ...current, overlay: 'queue' }))}
                            onOpenEffects={openEffects}
                            onRevealControls={revealPlayerChromeFromTouch}
                            onSongLikeChanged={library.applyLikedSongChange}
                            inert={route.overlay !== null && route.overlay !== 'controls'}
                        />
                    </Suspense>
                )}
                {route.overlay === 'queue' && (
                    <TvQueueOverlay
                        queue={player.queue}
                        currentIndex={player.currentIndex}
                        car={isCar}
                        onClose={isCar ? goBack : undefined}
                        onPlay={index => {
                            cancelRadioPlayback();
                            player.playQueueItem(index);
                            setRoute({ page: 'player', overlay: 'controls' });
                        }}
                    />
                )}
                {route.overlay === 'effects' && (
                    <TvChunkLoadBoundary onChunkError={reportChunkFailure}>
                        <Suspense fallback={null}>
                            <TvEffectsOverlay
                                car={isCar}
                                visualizerMode={player.visualizerMode}
                                backgroundMode={player.backgroundMode}
                                onVisualizerModeChange={player.setVisualizerMode}
                                onBackgroundModeChange={player.setBackgroundMode}
                                onClose={isCar ? goBack : undefined}
                            />
                        </Suspense>
                    </TvChunkLoadBoundary>
                )}
                {route.overlay === 'collection' && collection && (
                    <TvCollectionOverlay
                        collection={collection}
                        car={isCar}
                        paginate={isCar}
                        onPlayTracks={playTracks}
                        onClose={isCar ? goBack : undefined}
                    />
                )}
                {route.overlay === 'search' && (
                    <TvSearchOverlay
                        car={isCar}
                        onPlayTracks={playTracks}
                        onClose={isCar ? goBack : undefined}
                    />
                )}
                {route.overlay === 'login' && (
                    <TvLoginOverlay
                        car={isCar}
                        account={account}
                        startError={loginError}
                        onSwitchConfirmed={closeAccount}
                        onClose={isCar ? goBack : undefined}
                    />
                )}
                {route.overlay === 'exit' && !isCar && (
                    <TvExitOverlay
                        isPlaying={player.status === 'playing'}
                        canBackground={nativePlayback.canBackground}
                        canExit={nativePlayback.canExit}
                        onBackground={leaveInBackground}
                        onExit={exitTvApp}
                        onClose={isCar ? goBack : undefined}
                    />
                )}
            </TvChunkLoadBoundary>
            {chunkFailure && <TvChunkFailureOverlay onBackHome={dismissChunkFailure} />}
        </div>
    );
};
