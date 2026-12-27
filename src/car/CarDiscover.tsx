import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { UserRound } from 'lucide-react';
import { TvRadioCards } from '../tv/components/TvHomeLibrarySection';
import { TvPlaylistCard } from '../tv/components/TvPlaylistCard';
import type { ProviderCollection } from '../types/onlineMusic';

// Car library browsing uses the same account, recommendation and explore feeds as the app.
export type CarDiscoverProps = ComponentProps<typeof TvRadioCards> & {
    section: 'playlists' | 'radio';
    playlists: ProviderCollection[];
    onOpenAccount: () => void;
};

export const CarDiscover = (props: CarDiscoverProps) => {
    const { t } = useTranslation();
    const { account, section, playlists, online, onOpenAccount, onOpenCollection } = props;
    const radio = section === 'radio';
    if (!account.isAuthenticated) return (
        <div className="car-empty-state">
            <div className="car-empty-icon"><UserRound size={30} strokeWidth={1.8} /></div>
            <p>{radio ? t('tv.home.loginForRadio') : t('tv.home.loginForPlaylists')}</p>
            <div className="car-actions">
                <button type="button" className="car-primary-pill" data-tv-focusable="true" data-tv-focus-key="car-online-login"
                    onClick={onOpenAccount}>{t('tv.home.login')}</button>
            </div>
        </div>
    );
    return (
        <>
            {radio && online.radioActionError && <p role="alert">{t('tv.home.radioPlaybackError')}</p>}
            {!radio && !playlists.length && <p className="car-notice">{t('tv.home.playlistsEmpty')}</p>}
            <div className="car-grid">
                {radio ? <TvRadioCards {...props} /> : playlists.map(collection => {
                    const id = `playlist-${collection.type}-${collection.id}`;
                    return <TvPlaylistCard key={id} focusKey={id} collection={collection}
                        onActivate={onOpenCollection} />;
                })}
            </div>
        </>
    );
};
