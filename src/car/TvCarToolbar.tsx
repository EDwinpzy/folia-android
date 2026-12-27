// src/car/TvCarToolbar.tsx

import {
    ListMusic,
    Music2,
    Pause,
    Play,
    SkipBack,
    SkipForward,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getSongArtistLabel } from '../services/onlineMusic/songMetadata';
import type { TvPlayerModel } from '../tv/model/tvTypes';
import { resolveTvSongCoverUrl, TV_COVER_SIZE } from '../tv/services/tvPlaybackSource';
import { CarSeekBar } from './CarSeekBar';

export const TvCarToolbar = ({
    player,
    onTransportAction,
    onActivateHero,
    onOpenPlayer,
    onOpenQueue,
}: {
    player: TvPlayerModel;
    onTransportAction: () => void;
    onActivateHero: () => void;
    onOpenPlayer: () => void;
    onOpenQueue: () => void;
}) => {
    const { t } = useTranslation();
    const song = player.currentSong;
    const coverUrl = resolveTvSongCoverUrl(song, TV_COVER_SIZE.card);
    const isPlaying = player.status === 'playing';
    const transportLabel = isPlaying ? t('tv.player.pause') : t('tv.player.play');
    const detail = player.status === 'loading' ? t('tv.car.preparing')
        : player.status === 'error' ? t('tv.player.playbackFailed')
            : song ? getSongArtistLabel(song) || t('localMusic.unknownArtist') : t('tv.home.chooseSong');

    const togglePlayback = () => {
        if (song) player.togglePlayback();
        else onActivateHero();
    };

    return (
        <section
            id="tv-layer-car-console"
            onClickCapture={onTransportAction}
            onPointerDownCapture={onTransportAction}
            className="tv-car-console"
            aria-label={t('tv.car.title')}
        >
            <button
                type="button"
                className="tv-car-now-playing"
                data-tv-focusable="true"
                data-tv-focus-key="car-open-player"
                onClick={onOpenPlayer}
            >
                <span className="tv-car-art" aria-hidden="true">
                    {coverUrl ? <img src={coverUrl} alt="" decoding="async" /> : <Music2 size={48} />}
                </span>
                <span className="car-song-copy">
                    <strong>{song?.name || t('tv.car.noSong')}</strong>
                    <small aria-live="polite">{detail}</small>
                </span>
            </button>
            <div className="tv-car-transport" data-tv-focus-group="car-transport" data-tv-focus-axis="horizontal">
                <button
                    type="button"
                    data-tv-focusable="true"
                    data-tv-focus-key="car-previous"
                    disabled={!song}
                    onClick={player.skipPrevious}
                    aria-label={t('tv.player.previous')}
                >
                    <SkipBack size={28} fill="currentColor" />
                </button>
                <button
                    type="button"
                    className="is-primary"
                    data-tv-focusable="true"
                    data-tv-focus-key="car-play"
                    onClick={togglePlayback}
                    aria-label={transportLabel}
                >
                    {isPlaying
                        ? <Pause size={34} fill="currentColor" />
                        : <Play size={34} fill="currentColor" />}
                </button>
                <button
                    type="button"
                    data-tv-focusable="true"
                    data-tv-focus-key="car-next"
                    disabled={!song}
                    onClick={player.next}
                    aria-label={t('tv.player.next')}
                >
                    <SkipForward size={28} fill="currentColor" />
                </button>
            </div>
            <button
                type="button"
                className="tv-car-queue"
                data-tv-focusable="true"
                data-tv-focus-key="car-open-queue"
                onClick={onOpenQueue}
                aria-label={t('tv.player.queue')}
            >
                <ListMusic size={26} /><span>{t('tv.player.queue')}</span>
            </button>
            <CarSeekBar player={player} />
        </section>
    );
};
