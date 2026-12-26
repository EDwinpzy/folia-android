import { AudioLines, FolderOpen, Heart, History, Play, Search, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SongResult } from '../types';
import { getPlaybackSongKey, isSamePlaybackSong } from '../utils/appPlaybackGuards';
import { formatTvTime } from '../tv/model/tvLyricFill';
import { TvHeader } from '../tv/components/TvHeader';
import { TvSongCard } from '../tv/components/TvSongCard';
import type { TvAccountModel } from '../tv/hooks/useTvAccount';
import type { TvLibraryModel } from '../tv/hooks/useTvLibrary';
import { CAR_HOME_ROW_SIZE } from '../tv/model/tvCarHome';
import type { TvPlayerModel } from '../tv/model/tvTypes';
import { TvCarToolbar } from './TvCarToolbar';
import { useCarLibraryActions } from './useCarLibraryActions';

// Keep transport within reach while the passenger browses or imports tracks.
const sections = [
    { id: 'recent', label: 'home.exploreRecent', icon: History },
    { id: 'liked', label: 'tv.home.liked', icon: Heart },
    { id: 'local', label: 'libraryTui.sourceLocal', icon: FolderOpen },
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

    const openLocal = () => onViewChange({ section: 'local', limit: CAR_HOME_ROW_SIZE });
    const title = sections.find(item => item.id === section) ?? sections[0];

    return (
        <div id="tv-layer-home" data-tv-layer="home" className="tv-page tv-home-page" inert={inert || undefined}>
            <TvHeader
                userName={account.isAuthenticated ? account.activeAccount.user?.nickname : null}
                providerLabel={account.providerLabel}
                isAuthenticated={account.isAuthenticated}
                onOpenAccount={onOpenAccount}
                onOpenSearch={onOpenSearch}
            >
                <div className="car-brand">
                    <AudioLines size={32} aria-hidden="true" />
                    {t('tv.car.brand')}
                </div>
            </TvHeader>
            <nav className="car-rail" data-tv-focus-group="car-sections" data-tv-focus-axis="vertical">
                {sections.map(({ id, label, icon: Icon }) => (
                    <button
                        key={id}
                        type="button"
                        data-tv-focusable="true"
                        data-tv-focus-key={`car-section-${id}`}
                        aria-pressed={section === id}
                        onClick={() => {
                            if (id !== section) onViewChange({ section: id, limit: CAR_HOME_ROW_SIZE });
                        }}
                    >
                        <Icon size={26} />
                        <span>{t(label)}</span>
                    </button>
                ))}
            </nav>
            <main className="car-library-body" key={section} data-tv-focus-container="home-body">
                <div className={`car-scenery${tracks.length ? '' : ' is-empty'}`}>
                    <h1>{t(title.label)}</h1>
                    <span role="status">
                        {section === 'local' && importStatus || (loading ? t('tv.home.loading')
                            : tracks.length ? t('tv.common.trackCount', { count: tracks.length }) : emptyLabel)}
                    </span>
                    <div className="car-actions">
                        {tracks.length > 0 ? (
                            <button type="button" data-tv-focusable="true" data-tv-focus-key="car-play-all"
                                onClick={() => onPlayTracks(tracks, 0)}>
                                <Play size={20} fill="currentColor" />{t('tv.collection.playAll')}
                            </button>
                        ) : !loading && section !== 'local' && (
                            <button type="button" data-tv-focusable="true" data-tv-focus-key="car-empty-action"
                                onClick={needsLogin ? onOpenAccount : onOpenSearch}>
                                {needsLogin ? <UserRound size={22} /> : <Search size={22} />}
                                {needsLogin ? t('tv.home.login') : t('tv.search.action')}
                            </button>
                        )}
                        {(section === 'local' || (section === 'recent' && !tracks.length)) && (
                            <div className="car-import">
                                <button type="button" data-tv-focusable="true" data-tv-focus-key="car-import"
                                    disabled={Boolean(busy) || library.isLoadingLocal}
                                    onClick={() => {
                                        if (section !== 'local') openLocal();
                                        if (section === 'local' || !library.localSongs.length) void importMusic();
                                    }}>
                                    <FolderOpen size={21} />
                                    {busy ? t('tv.car.importing') : section === 'recent' && library.localSongs.length
                                        ? t('libraryTui.sourceLocal') : t('tv.car.import')}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
                <div className="car-tracks" data-tv-focus-group={`home-${section}`} data-tv-focus-axis="vertical">
                    {tracks.slice(0, limit).map((song, index) => {
                        const key = getPlaybackSongKey(song);
                        return (
                            <div className="car-row" key={key}>
                                <TvSongCard
                                    focusKey={`home-${section}-${key}`}
                                    song={song}
                                    isCurrent={isSamePlaybackSong(player.currentSong, song)}
                                    onActivate={() => onPlayTracks(tracks, index)}
                                />
                                <span>{song.durationMs > 0 ? formatTvTime(song.durationMs / 1000) : ''}</span>
                            </div>
                        );
                    })}
                </div>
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
            </main>
            <TvCarToolbar
                player={player}
                onActivateHero={onActivateHero}
                onOpenPlayer={player.currentSong ? onOpenPlayer : onOpenSearch}
                onOpenQueue={onOpenQueue}
            />
        </div>
    );
};
