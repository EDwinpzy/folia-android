import { useState } from 'react';
import { Check, ChevronRight, Languages, Music2, Sparkles, UserRound } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSettingsModalStore } from '../stores/useSettingsModalStore';
import type { TvAccountModel } from '../tv/hooks/useTvAccount';
import { openDefaultMusicPlayerSettings } from './androidCarSettings';

// Only expose preferences and system actions available on the head unit.
const languages = [
    ['system', 'options.appLanguageSystem'], ['zh-CN', 'options.appLanguageZhCN'],
    ['zh-TW', 'options.appLanguageZhTW'], ['en', 'options.appLanguageEnUS'],
    ['in', 'options.appLanguageInID'], ['vi', 'options.appLanguageViVN'],
] as const;

export const CarSettings = ({ account, onOpenAccount, onOpenEffects }: {
    account: TvAccountModel;
    onOpenAccount: () => void;
    onOpenEffects: () => void;
}) => {
    const { t } = useTranslation();
    const language = useSettingsModalStore(state => state.appLanguagePreference);
    const setLanguage = useSettingsModalStore(state => state.handleSetAppLanguagePreference);
    const [notice, setNotice] = useState('');
    const openDefaults = async () => {
        setNotice('tv.car.openingSettings');
        const result = await openDefaultMusicPlayerSettings();
        setNotice(result.opened ? 'tv.car.settingsOpened' : 'tv.car.unavailable');
    };

    return (
        <section className="car-settings">
            <div className="car-settings-group">
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-account" onClick={onOpenAccount}>
                    <span className="car-settings-icon is-blue"><UserRound size={17} /></span>
                    <span className="car-settings-label">{t('tv.home.loginTitle')}</span>
                    <small>{account.providerLabel} · {account.activeAccount?.user?.nickname || t('tv.home.login')}</small>
                    <ChevronRight className="car-settings-chevron" size={18} />
                </button>
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-effects" onClick={onOpenEffects}>
                    <span className="car-settings-icon is-pink"><Sparkles size={17} /></span>
                    <span className="car-settings-label">{t('tv.effects.title')}</span>
                    <ChevronRight className="car-settings-chevron" size={18} />
                </button>
                <button type="button" data-tv-focusable="true" data-tv-focus-key="settings-default"
                    disabled={notice === 'tv.car.openingSettings'} onClick={() => void openDefaults()}>
                    <span className="car-settings-icon is-green"><Music2 size={17} /></span>
                    <span className="car-settings-label">{t('tv.car.defaultPlayer')}</span>
                    <ChevronRight className="car-settings-chevron" size={18} />
                </button>
            </div>
            <p className="car-settings-footnote" role="status">{t(notice || 'tv.car.defaultHint')}</p>

            <h2 className="car-settings-section-title"><Languages size={15} />{t('options.appLanguage')}</h2>
            <div className="car-settings-group car-languages">
                {languages.map(([id, label]) => {
                    const selected = language === id;
                    return (
                        <button type="button" key={id} data-tv-focusable="true" data-tv-focus-key={`settings-lang-${id}`}
                            aria-pressed={selected} onClick={() => void setLanguage(id)}>
                            <span className="car-settings-label">{t(label, id === 'system' ? {} : { lng: id })}</span>
                            {selected && <Check className="car-settings-check" size={18} />}
                        </button>
                    );
                })}
            </div>
        </section>
    );
};
