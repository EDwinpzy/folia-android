// test/unit/tv/tvRoute.test.ts

import { describe, expect, it } from 'vitest';
import {
    isTvPlayerControlsVisible,
    resolveTvBackRoute,
    resolveTvEffectsRoute,
    resolveTvLayer,
    resolveTvQueueRoute,
    TV_HOME_ROUTE,
} from '../../../src/tv/model/tvRoute';

describe('TV route layers', () => {
    it('shows the player controls only for the controls layer', () => {
        expect(isTvPlayerControlsVisible({ page: 'player', overlay: 'controls' })).toBe(true);
        expect(isTvPlayerControlsVisible({ page: 'player', overlay: 'queue' })).toBe(false);
        expect(isTvPlayerControlsVisible({ page: 'player', overlay: null })).toBe(false);
        expect(isTvPlayerControlsVisible(TV_HOME_ROUTE)).toBe(false);
    });

    it('keeps the car controls under its queue', () => {
        const queue = { page: 'player', overlay: 'queue' } as const;

        expect(isTvPlayerControlsVisible(queue, true)).toBe(true);
        expect(isTvPlayerControlsVisible({ page: 'player', overlay: null }, true)).toBe(false);
        expect(isTvPlayerControlsVisible(TV_HOME_ROUTE, true)).toBe(false);
    });

    it('gives every overlay its own focus layer', () => {
        expect(resolveTvLayer(TV_HOME_ROUTE)).toBe('home');
        expect(resolveTvLayer({ page: 'player', overlay: null })).toBe('player');
        expect(resolveTvLayer({ page: 'player', overlay: 'controls' })).toBe('controls');
        expect(resolveTvLayer({ page: 'player', overlay: 'effects' })).toBe('effects');
        expect(resolveTvLayer({ page: 'player', overlay: 'queue' })).toBe('queue');
        expect(resolveTvLayer({ page: 'home', overlay: 'collection' })).toBe('collection');
        expect(resolveTvLayer({ page: 'home', overlay: 'login' })).toBe('login');
        expect(resolveTvLayer({ page: 'home', overlay: 'exit' })).toBe('exit');
    });

    it('closes one layer at a time and opens the leave choice at the home root', () => {
        expect(resolveTvBackRoute({ page: 'home', overlay: 'login' })).toEqual(TV_HOME_ROUTE);
        expect(resolveTvBackRoute({ page: 'home', overlay: 'collection' })).toEqual(TV_HOME_ROUTE);
        expect(resolveTvBackRoute({ page: 'home', overlay: 'queue' })).toEqual(TV_HOME_ROUTE);
        expect(resolveTvBackRoute({ page: 'home', overlay: 'exit' })).toEqual(TV_HOME_ROUTE);
        expect(resolveTvBackRoute({ page: 'player', overlay: 'controls' })).toEqual({
            page: 'player',
            overlay: null,
        });
        expect(resolveTvBackRoute({ page: 'player', overlay: 'queue' })).toEqual({
            page: 'player',
            overlay: 'controls',
        });
        expect(resolveTvBackRoute({ page: 'player', overlay: 'effects' })).toEqual({
            page: 'player',
            overlay: 'controls',
        });
        expect(resolveTvBackRoute({ page: 'player', overlay: null })).toEqual(TV_HOME_ROUTE);
        expect(resolveTvBackRoute(TV_HOME_ROUTE)).toEqual({
            page: 'home',
            overlay: 'exit',
        });
    });

    it('lets the car surface hand the root Back press to Android instead of opening an exit chooser', () => {
        expect(resolveTvBackRoute(TV_HOME_ROUTE, { offerExit: false })).toBeNull();
        expect(resolveTvBackRoute(
            { page: 'player', overlay: null },
            { offerExit: false },
        )).toEqual(TV_HOME_ROUTE);
        expect(resolveTvBackRoute(
            { page: 'home', overlay: 'search' },
            { offerExit: false },
        )).toEqual(TV_HOME_ROUTE);
    });

    it('focuses the effects panel only when the player controls still own the foreground', () => {
        expect(resolveTvEffectsRoute({ page: 'player', overlay: 'controls' })).toEqual({
            page: 'player',
            overlay: 'effects',
        });
        expect(resolveTvEffectsRoute({ page: 'player', overlay: 'queue' })).toEqual({
            page: 'player',
            overlay: 'queue',
        });
        expect(resolveTvEffectsRoute({ page: 'player', overlay: null })).toEqual({
            page: 'player',
            overlay: null,
        });
        expect(resolveTvEffectsRoute(TV_HOME_ROUTE)).toEqual(TV_HOME_ROUTE);
    });

    it('opens the queue from every player layer and leaves an open queue or another page alone', () => {
        const hiddenPlayer = { page: 'player', overlay: null } as const;
        const queue = { page: 'player', overlay: 'queue' } as const;

        expect(resolveTvQueueRoute(hiddenPlayer)).toEqual(queue);
        expect(resolveTvQueueRoute({ page: 'player', overlay: 'controls' })).toEqual(queue);
        expect(resolveTvQueueRoute({ page: 'player', overlay: 'effects' })).toEqual(queue);
        expect(resolveTvQueueRoute(queue)).toBe(queue);
        expect(resolveTvQueueRoute(TV_HOME_ROUTE)).toBe(TV_HOME_ROUTE);
        expect(resolveTvQueueRoute({ page: 'home', overlay: 'collection' })).toEqual({
            page: 'home',
            overlay: 'collection',
        });
    });
});
