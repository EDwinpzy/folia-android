// src/car/useCarLibraryActions.ts

import { useCallback, useRef, useState } from 'react';
import {
    isAndroidNativeRuntime,
    scanAndroidDeviceMusic,
} from '../services/nativeLocalMusic';
import {
    openDefaultMusicPlayerSettings,
    type DefaultMusicSettingsMode,
} from './androidCarSettings';

export type CarLibraryActionKind = 'scan' | 'default-player';

export type CarLibraryActionResult = {
    kind: CarLibraryActionKind;
    status: 'success' | 'empty' | 'error' | 'unavailable';
    count?: number;
    settingsMode?: DefaultMusicSettingsMode;
};

export type CarLibraryActionsModel = {
    busy: CarLibraryActionKind | null;
    result: CarLibraryActionResult | null;
    needsAllFilesAccess: boolean;
    scanDeviceMusic: () => Promise<void>;
    scanAllFilesMusic: () => Promise<void>;
    openDefaultPlayerSettings: () => Promise<void>;
};

/** Car-only local-library actions. The shared TV library supplies the post-import refresh. */
export const useCarLibraryActions = (
    refreshLocalSongs: () => Promise<number>,
): CarLibraryActionsModel => {
    const [busy, setBusy] = useState<CarLibraryActionKind | null>(null);
    const [result, setResult] = useState<CarLibraryActionResult | null>(null);
    const [needsAllFilesAccess, setNeedsAllFilesAccess] = useState(false);
    const busyRef = useRef(false);

    const run = useCallback(async (
        kind: CarLibraryActionKind,
        action: () => Promise<CarLibraryActionResult | null>,
    ) => {
        if (busyRef.current) return;
        busyRef.current = true;
        setBusy(kind);
        setResult(null);
        try {
            setResult(await action());
        } catch (error) {
            console.warn('[Car] Library action failed', error);
            setResult({ kind, status: 'error' });
        } finally {
            busyRef.current = false;
            setBusy(null);
        }
    }, []);

    const scanWith = useCallback(async (allowAllFilesPrompt: boolean, includeFileSystem: boolean) => {
        await run('scan', async () => {
            if (!isAndroidNativeRuntime()) {
                return { kind: 'scan', status: 'unavailable' };
            }
            const scan = await scanAndroidDeviceMusic({ allowAllFilesPrompt, includeFileSystem });
            setNeedsAllFilesAccess(scan.needsAllFilesAccess === true);
            if (scan.needsAllFilesAccess) return { kind: 'scan', status: 'unavailable' };
            const count = await refreshLocalSongs();
            return {
                kind: 'scan',
                status: count > 0 ? 'success' : 'empty',
                count,
            };
        });
    }, [refreshLocalSongs, run]);

    const scanDeviceMusic = useCallback(() => scanWith(false, false), [scanWith]);
    const scanAllFilesMusic = useCallback(() => scanWith(true, true), [scanWith]);

    const openDefaultPlayerSettings = useCallback(async () => {
        await run('default-player', async () => {
            const response = await openDefaultMusicPlayerSettings();
            return {
                kind: 'default-player',
                status: response.opened ? 'success' : 'unavailable',
                settingsMode: response.mode,
            };
        });
    }, [run]);

    return {
        busy,
        result,
        needsAllFilesAccess,
        scanDeviceMusic,
        scanAllFilesMusic,
        openDefaultPlayerSettings,
    };
};
