import { Car, FolderOpen, Heart, History, Search, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SongResult } from '../types';
import { getPlaybackSongKey, isSamePlaybackSong } from '../utils/appPlaybackGuards';
import { TvCarMediaGrid } from '../tv/components/TvCarMediaGrid';
import { TvHeader } from '../tv/components/TvHeader';
import { TvSongCard } from '../tv/components/TvSongCard';
import type { TvAccountModel } from '../tv/hooks/useTvAccount';
import type { TvLibraryModel } from '../tv/hooks/useTvLibrary';
import { CAR_HOME_ROW_SIZE, selectTvCarQueueWindow } from '../tv/model/tvCarHome';
import type { TvPlayerModel } from '../tv/model/tvTypes';
import { TvCarToolbar } from './TvCarToolbar';
import { useCarLibraryActions } from './useCarLibraryActions';

// Keep transport within reach while the passenger browses or imports tracks.
const sections = [
    { id: 'recent', label: 'home.exploreRecent', icon: History },
    { id: 'liked', label: 'tv.home.liked', icon: Heart },
    { id: 'local', label: 'localMusic.folder', icon: FolderOpen },
] as const;

export type CarLibraryView = {
    section: typeof sections[number]['id'];
    limit: number;
};

export const initialCarView: CarLibraryView = { section: 'recent', limit: CAR_HOME_ROW_SIZE };

type CarHomeProps = {
    account: TvAccountModel;
    library: TvLibraryModel;
    player: TvPlayerModel;
    view: CarLibraryView;
    onViewChange: (view: CarLibraryView) => void;
    onActivateHero: () => void;
    onOpenPlayer: () => void;
    onOpenQueue: () => void;
    onOpenSearch: () => void;
    onOpenAccount: () => void;
    onPlayTracks: (songs: SongResult[], index: number) => void;
    inert: boolean;
};

export const CarHome = ({
    account, library, player, view, onViewChange, onActivateHero, onOpenPlayer,
    onOpenQueue, onOpenSearch, onOpenAccount, onPlayTracks, inert,
}: CarHomeProps) => {
    const { t } = useTranslation();
    const { section, limit } = view;
    const { busy, result, importMusic } = useCarLibraryActions(library.refreshLocalSongs);
    const tracks = {
        recent: library.recentPlayedSongs,
        liked: library.likedSongs,
        local: library.localSongs,
    }[section];
    const queue = selectTvCarQueueWindow(player.queue, player.currentIndex);
    const showQueue = section === 'recent' && queue.songs.length > 1;
    const needsLogin = section === 'liked' && !account.isAuthenticated;
    const loading = (section === 'liked' && library.isLoadingLiked)
        || (section === 'local' && library.isLoadingLocal);
    const emptyLabel = {
        recent: t('scratchpad.historyEmpty'),
        liked: needsLogin ? t('tv.home.loginForLiked')
            : library.likedError ? t('tv.home.likedError') : t('tv.home.likedEmpty'),
        local: t('localMusic.noLocalMusic'),
    }[section];
    const importStatus = result && result.status !== 'success' && {
        unavailable: t('tv.car.unavailable'),
        empty: t('tv.car.empty'),
        error: t('tv.car.actionFailed'),
    }[result.status];

    return (
        <div id="tv-layer-home" data-tv-layer="home" className="tv-page tv-home-page" inert={inert || undefined}>
            <TvHeader
                userName={account.isAuthenticated ? account.activeAccount.user?.nickname : null}
                providerLabel={account.providerLabel}
                isAuthenticated={account.isAuthenticated}
                onOpenAccount={onOpenAccount}
                onOpenSearch={onOpenSearch}
            >
                <div className="tv-car-header-brand">
                    <span className="tv-car-header-mark" aria-hidden="true"><Car size={26} /></span>
                    <span><strong>{t('tv.car.brand')}</strong><small>{t('tv.car.title')}</small></span>
                </div>
            </TvHeader>
            <TvCarToolbar
                player={player}
                onActivateHero={onActivateHero}
                onOpenPlayer={player.currentSong ? onOpenPlayer : onOpenSearch}
                onOpenQueue={onOpenQueue}
            />
            <main className="car-library">
                <nav data-tv-focus-group="car-sections" data-tv-focus-axis="horizontal">
                    {sections.map(({ id, label, icon: Icon }) => (
                        <button
                            key={id}
                            type="button"
                            data-tv-focusable="true"
                            data-tv-focus-key={`car-section-${id}`}
                            aria-pressed={section === id}
                            onClick={() => {
                                if (id === section) return;
                                onViewChange({ section: id, limit: CAR_HOME_ROW_SIZE });
                            }}
                        >
                            <Icon size={22} />
                            <span>{t(label)}</span>
                        </button>
                    ))}
                </nav>
                <div className="car-library-body" key={section} data-tv-focus-container="home-body">
                    {section === 'local' && (
                        <div className="car-import">
                            <button
                                type="button"
                                data-tv-focusable="true"
                                data-tv-focus-key="car-import"
                                disabled={Boolean(busy) || loading}
                                onClick={() => void importMusic()}
                            >
                                <FolderOpen size={22} />
                                {busy ? t('tv.car.importing') : t('tv.car.import')}
                            </button>
                            <span role="status">{importStatus || t('tv.common.trackCount', { count: tracks.length })}</span>
                        </div>
                    )}
                    {tracks.length > 0 ? (
                        <TvCarMediaGrid focusGroup={`home-${section}`}>
                            {tracks.slice(0, limit).map((song, index) => {
                                const key = getPlaybackSongKey(song);
                                return (
                                    <TvSongCard
                                        key={key}
                                        focusKey={`home-${section}-${key}`}
                                        song={song}
                                        isCurrent={isSamePlaybackSong(player.currentSong, song)}
                                        onActivate={() => onPlayTracks(tracks, index)}
                                    />
                                );
                            })}
                        </TvCarMediaGrid>
                    ) : !showQueue && (
                        <div className="car-empty">
                            <strong>{loading ? t('tv.home.loading') : emptyLabel}</strong>
                            {!loading && section !== 'local' && (
                                <button
                                    type="button"
                                    data-tv-focusable="true"
                                    data-tv-focus-key="car-empty-action"
                                    onClick={needsLogin ? onOpenAccount : onOpenSearch}
                                >
                                    {needsLogin ? <UserRound size={22} /> : <Search size={22} />}
                                    {needsLogin ? t('tv.home.login') : t('tv.search.action')}
                                </button>
                            )}
                        </div>
                    )}
                    {tracks.length > limit && (
                        <button
                            type="button"
                            className="car-load-more"
                            data-tv-focusable="true"
                            data-tv-focus-key="car-load-more"
                            onClick={() => onViewChange({ section, limit: limit + CAR_HOME_ROW_SIZE })}
                        >
                            {t('home.loadMore')}
                        </button>
                    )}
                    {showQueue && (
                        <TvCarMediaGrid title={t('tv.player.queue')} focusGroup="home-car-queue">
                            {queue.songs.map((song, offset) => {
                                const index = queue.startIndex + offset;
                                return (
                                    <TvSongCard
                                        key={`${song.id}-${index}`}
                                        song={song}
                                        focusKey={`home-car-queue-${index}`}
                                        isCurrent={index === player.currentIndex}
                                        onActivate={() => player.playQueueItem(index)}
                                    />
                                );
                            })}
                        </TvCarMediaGrid>
                    )}
                </div>
            </main>
        </div>
    );
};
