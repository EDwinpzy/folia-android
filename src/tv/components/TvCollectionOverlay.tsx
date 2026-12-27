// src/tv/components/TvCollectionOverlay.tsx

import { useLayoutEffect, useRef } from 'react';
import { focusTvElement } from '../input/focusDom';
import { ListMusic, Loader2, Play, RefreshCw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { getSongArtistLabel } from '../../services/onlineMusic/songMetadata';
import type { SongResult } from '../../types';
import type { ProviderCollection } from '../../types/onlineMusic';
import { useTvCollectionTracks } from '../hooks/useTvCollectionTracks';
import { resolveTvSongCoverUrl, TV_COVER_SIZE } from '../services/tvPlaybackSource';
import { TvOverlayCloseButton } from './TvOverlayCloseButton';
import { useCarSheetPresentation } from '../../car/carMotion';
import { dismissTvOverlayOnBackdrop } from './tvOverlayDismiss';

export const TvCollectionOverlay = ({
    collection,
    onPlayTracks,
    onClose,
    showCloseButton = true,
    paginate = false,
    car = false,
}: {
    collection: ProviderCollection;
    onPlayTracks: (tracks: SongResult[], startIndex: number) => void;
    onClose?: () => void;
    showCloseButton?: boolean;
    paginate?: boolean;
    car?: boolean;
}) => {
    const { t } = useTranslation();
    const panelRef = useRef<HTMLDivElement>(null);
    const sheetHandlers = useCarSheetPresentation(car, panelRef, onClose);
    const { tracks, isLoading, error, reload, hasMore, loadingMore, moreError, loadMore } =
        useTvCollectionTracks(collection, paginate);
    const firstNewRow = useRef<number | null>(null);
    const list = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const index = firstNewRow.current;
        if (index === null || loadingMore) return;
        firstNewRow.current = null;
        if (index < tracks.length && (document.activeElement === document.body
            || document.activeElement?.getAttribute('data-tv-focus-key') === 'collection-more')) {
            focusTvElement(list.current?.querySelectorAll<HTMLButtonElement>('.tv-track-row')[index] ?? null);
        }
    }, [loadingMore, tracks]);

    const playFrom = (index: number) => {
        if (hasMore) void loadMore(songs => onPlayTracks(songs, index));
        else onPlayTracks(tracks, index);
    };

    return (
        <section
            id="tv-layer-collection"
            data-tv-layer="collection"
            className="tv-overlay tv-collection-overlay"
            onClick={dismissTvOverlayOnBackdrop(onClose)}
        >
            <div
                ref={panelRef}
                className={`tv-overlay-panel${car ? ' is-car-sheet' : ''}`}
                role="dialog"
                aria-modal="true"
                aria-labelledby="tv-collection-title"
                {...sheetHandlers}
            >
                {car && <div className="car-sheet-grabber" aria-hidden="true"><span /></div>}
                <header className="tv-overlay-header" style={car ? { touchAction: 'none' } : undefined}>
                    <div>
                        <span className="tv-overlay-icon"><ListMusic size={22} /></span>
                        <span>
                            <h2 id="tv-collection-title">{collection.name}</h2>
                        </span>
                    </div>
                    {onClose && showCloseButton && <TvOverlayCloseButton onClose={onClose} />}
                </header>

                <div className="tv-collection-body">
                    {isLoading ? (
                        <div className="tv-overlay-empty">
                            <Loader2 size={28} className="tv-spin" />
                            <span>{t('tv.collection.loading')}</span>
                        </div>
                    ) : error ? (
                        <div className="tv-overlay-empty">
                            <span>{t('tv.collection.error')}</span>
                            <button
                                type="button"
                                data-tv-focusable="true"
                                data-tv-focus-key="collection-retry"
                                onClick={reload}
                            >
                                <RefreshCw size={18} />
                                {t('tv.collection.retry')}
                            </button>
                        </div>
                    ) : tracks.length === 0 && !hasMore ? (
                        <div className="tv-overlay-empty">{t('tv.collection.empty')}</div>
                    ) : (
                        <>
                            <button
                                type="button"
                                className="tv-play-all"
                                data-tv-focusable="true"
                                data-tv-focus-key="collection-play-all"
                                aria-busy={loadingMore}
                                onClick={() => playFrom(0)}
                            >
                                <Play size={20} fill="currentColor" />
                                {loadingMore ? t('tv.collection.loading') : t('tv.collection.playAll')}
                                {moreError && <span role="alert">{t('tv.collection.error')}</span>}
                            </button>
                            <div
                                ref={list}
                                className="tv-overlay-list"
                                data-tv-focus-group="collection-list"
                                data-tv-focus-axis="vertical"
                            >
                                {tracks.map((song, index) => {
                                    const coverUrl = resolveTvSongCoverUrl(song, TV_COVER_SIZE.row);
                                    return (
                                        <button
                                            key={`${song.id}-${index}`}
                                            type="button"
                                            className="tv-track-row"
                                            data-tv-focusable="true"
                                            data-tv-focus-key={`collection-track-${song.id}-${index}`}
                                            onClick={() => playFrom(index)}
                                        >
                                            <span className="tv-track-index">{index + 1}</span>
                                            {coverUrl
                                                ? <img src={coverUrl} alt="" loading="lazy" decoding="async" />
                                                : <span className="tv-track-cover-fallback" />}
                                            <span className="tv-track-copy">
                                                <strong>{song.name}</strong>
                                                <small>{getSongArtistLabel(song) || '—'}</small>
                                            </span>
                                        </button>
                                    );
                                })}
                                {hasMore && (
                                    <button type="button" className="car-load-more" data-tv-focusable="true"
                                        data-tv-focus-key="collection-more" aria-busy={loadingMore}
                                        onClick={() => {
                                            if (loadingMore) return;
                                            firstNewRow.current = tracks.length;
                                            void loadMore();
                                        }}>
                                        {loadingMore ? t('tv.collection.loading')
                                            : moreError ? t('tv.collection.retry') : t('home.loadMore')}
                                    </button>
                                )}
                            </div>
                        </>
                    )}
                </div>
            </div>
        </section>
    );
};
