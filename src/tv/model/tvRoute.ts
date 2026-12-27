// src/tv/model/tvRoute.ts

import type { TvLayerId } from '../input/focusDom';
import type { TvOverlay, TvPage } from './tvTypes';

export type TvRoute = {
    page: TvPage;
    overlay: TvOverlay | null;
};

export const TV_HOME_ROUTE: TvRoute = { page: 'home', overlay: null };

export const resolveTvLayer = (route: TvRoute): TvLayerId => {
    if (route.overlay) return route.overlay;
    return route.page === 'player' ? 'player' : 'home';
};

/**
 * 播放页的底部控制栏只属于 controls 层；TV 队列打开时只显示队列面板。
 * 车机队列继续叠在播放控制栏上方，保持原有的底部控制区。
 */
export const isTvPlayerControlsVisible = (route: TvRoute, isCar = false): boolean => (
    route.page === 'player'
    && (route.overlay === 'controls' || (isCar && route.overlay === 'queue'))
);

/** 菜单键在播放器上直接打开队列；队列已经打开或不在播放器时保持当前路由。 */
export const resolveTvQueueRoute = (route: TvRoute): TvRoute => (
    route.page === 'player' && route.overlay !== 'queue'
        ? { ...route, overlay: 'queue' }
        : route
);

/** 特效面板只能从播放器控制栏打开；分包晚到不能覆盖用户已经切到的其他层。 */
export const resolveTvEffectsRoute = (route: TvRoute): TvRoute => (
    route.page === 'player' && route.overlay === 'controls'
        ? { ...route, overlay: 'effects' }
        : route
);

/**
 * Returns the route one Back press should reveal. The TV home root opens the leave overlay so the
 * listener explicitly chooses background playback or a full exit; it never falls through to
 * Android's generic moveTaskToBack path without feedback.
 */
export const resolveTvBackRoute = (
    route: TvRoute,
    { offerExit = true }: { offerExit?: boolean } = {},
): TvRoute | null => {
    if (
        route.overlay === 'login'
        || route.overlay === 'collection'
        || route.overlay === 'search'
        || route.overlay === 'controls'
        || route.overlay === 'exit'
    ) {
        return { ...route, overlay: null };
    }
    if (route.overlay === 'queue') {
        return route.page === 'home' ? TV_HOME_ROUTE : { ...route, overlay: 'controls' };
    }
    if (route.overlay === 'effects') {
        return route.page === 'home' ? TV_HOME_ROUTE : { ...route, overlay: 'controls' };
    }
    if (route.page === 'player') return TV_HOME_ROUTE;
    if (!offerExit) return null;
    return { page: 'home', overlay: 'exit' };
};
