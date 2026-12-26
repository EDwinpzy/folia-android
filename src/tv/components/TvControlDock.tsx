// src/tv/components/TvControlDock.tsx

import { CarSeekBar } from '../../car/CarSeekBar';
import { motion, useMotionValueEvent, useTransform } from 'framer-motion';
import {
    ChevronDown,
    Heart,
    ListMusic,
    Pause,
    Play,
    SkipBack,
    SkipForward,
    Sparkles,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useCallback, useEffect, useRef } from 'react';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import type { TvSongLikeModel } from '../hooks/useTvSongLike';
import { formatTvTime } from '../model/tvLyricFill';
import type { TvPlayerModel } from '../model/tvTypes';
import { resolveTvSongCoverUrl, TV_COVER_SIZE } from '../services/tvPlaybackSource';

const TvProgress = ({ player, constrained }: { player: TvPlayerModel; constrained: boolean }) => {
    const positionLabelRef = useRef<HTMLSpanElement>(null);
    const remainingLabelRef = useRef<HTMLSpanElement>(null);
    const lastClockBucketRef = useRef(Number.NaN);
    const clockStepSeconds = constrained ? 10 : 1;
    const progress = useTransform(player.currentTime, time => (
        player.duration > 0 ? Math.max(0, Math.min(1, time / player.duration)) : 0
    ));
    const writeClock = useCallback((time: number) => {
        const safeTime = Number.isFinite(time) ? Math.max(0, time) : 0;
        const bucket = Math.floor(safeTime / clockStepSeconds);
        if (bucket === lastClockBucketRef.current) return;
        lastClockBucketRef.current = bucket;
        if (positionLabelRef.current) {
            positionLabelRef.current.textContent = formatTvTime(safeTime);
        }
        if (remainingLabelRef.current) {
            remainingLabelRef.current.textContent = `-${formatTvTime(Math.max(0, player.duration - safeTime))}`;
        }
    }, [clockStepSeconds, player.duration]);

    useMotionValueEvent(player.currentTime, 'change', writeClock);
    useEffect(() => {
        lastClockBucketRef.current = Number.NaN;
        writeClock(player.currentTime.get());
    }, [player.currentTime, writeClock]);

    return (
        <div className="tv-control-progress">
            <span ref={positionLabelRef}>{formatTvTime(player.currentTime.get())}</span>
            <div className="tv-control-track">
                <motion.i style={{ scaleX: progress }} />
            </div>
            <span ref={remainingLabelRef}>
                -{formatTvTime(Math.max(0, player.duration - player.currentTime.get()))}
            </span>
        </div>
    );
};

export const TvControlDock = ({
    player,
    like,
    constrained,
    onOpenQueue,
    onOpenEffects,
    onSeekingChange,
    onHome,
    onPrevious = player.previous,
}: {
    player: TvPlayerModel;
    like: TvSongLikeModel;
    constrained: boolean;
    onOpenQueue: () => void;
    onOpenEffects?: () => void;
    onSeekingChange?: (seeking: boolean) => void;
    onHome?: () => void;
    onPrevious?: () => void;
}) => {
    const { t } = useTranslation();
    const song = player.currentSong;
    const coverUrl = resolveTvSongCoverUrl(song, TV_COVER_SIZE.row);
    return (
        <section id="tv-layer-controls" data-tv-layer="controls" className="tv-control-dock">
            {onHome ? (
                <CarSeekBar player={player} onSeekingChange={onSeekingChange} />
            ) : (
                <TvProgress player={player} constrained={constrained} />
            )}
            <div className="tv-control-main">
                {onHome && (
                    <button
                        type="button"
                        className="car-home-button"
                        data-tv-focusable="true"
                        data-tv-focus-key="controls-home"
                        data-tv-focus-group="controls-actions"
                        data-tv-focus-axis="horizontal"
                        aria-label={t('ui.backToHome')}
                        onClick={onHome}
                    >
                        <ChevronDown size={30} />
                    </button>
                )}
                <div className="tv-control-song">
                    {coverUrl && <img src={coverUrl} alt="" loading="eager" decoding="async" />}
                    <span>
                        <strong>{song?.name || t('tv.player.noSong')}</strong>
                        <small>{song ? getSongArtistLabel(song) : t('tv.home.chooseSong')}</small>
                    </span>
                </div>
                <div
                    className="tv-control-buttons"
                    data-tv-focus-group="controls-actions"
                    data-tv-focus-axis="horizontal"
                >
                    <span className="tv-control-transport">
                        <button
                            type="button"
                            data-tv-focusable="true"
                            data-tv-focus-key="controls-prev"
                            onClick={onPrevious}
                            aria-label={t('tv.player.previous')}
                        >
                            <SkipBack size={24} fill="currentColor" />
                        </button>
                        <button
                            type="button"
                            className="is-primary"
                            data-tv-focusable="true"
                            data-tv-focus-key="controls-play"
                            onClick={player.togglePlayback}
                            aria-label={player.status === 'playing' ? t('tv.player.pause') : t('tv.player.play')}
                        >
                            {player.status === 'playing'
                                ? <Pause size={28} fill="currentColor" />
                                : <Play size={28} fill="currentColor" />}
                        </button>
                        <button
                            type="button"
                            data-tv-focusable="true"
                            data-tv-focus-key="controls-next"
                            onClick={player.next}
                            aria-label={t('tv.player.next')}
                        >
                            <SkipForward size={24} fill="currentColor" />
                        </button>
                    </span>
                    <span className="tv-control-utilities">
                        <button
                            type="button"
                            className={`is-utility${like.isLiked ? ' is-liked' : ''}`}
                            data-tv-focusable="true"
                            data-tv-focus-key="controls-like"
                            onClick={like.toggle}
                            aria-label={
                                like.disabledReason
                                || (like.isLiked ? t('player.unlike') : t('player.like'))
                            }
                            aria-pressed={like.isLiked}
                            aria-busy={like.pending || undefined}
                            title={like.disabledReason}
                            disabled={like.disabled}
                        >
                            <Heart
                                size={21}
                                fill={like.isLiked ? 'currentColor' : 'none'}
                            />
                        </button>
                        <button
                            type="button"
                            className="is-utility"
                            data-tv-focusable="true"
                            data-tv-focus-key="controls-queue"
                            onClick={onOpenQueue}
                            aria-label={t('tv.player.queue')}
                        >
                            <ListMusic size={21} />
                        </button>
                        {onOpenEffects && (
                            <button
                                type="button"
                                className="is-utility"
                                data-tv-focusable="true"
                                data-tv-focus-key="controls-effects"
                                onClick={onOpenEffects}
                                aria-label={t('tv.effects.open')}
                            >
                                <Sparkles size={21} />
                            </button>
                        )}
                    </span>
                </div>
            </div>
        </section>
    );
};
