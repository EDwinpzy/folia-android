// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { LocalSong } from '@/types';

const dbMock = vi.hoisted(() => ({
    getLocalSongs: vi.fn(),
    saveLocalSongs: vi.fn(),
}));
vi.mock('@/services/db', () => dbMock);

import { scanAndroidDeviceMusic } from '@/services/nativeLocalMusic';

const existingSong = (patch: Partial<LocalSong>): LocalSong => ({
    id: 'song-a',
    fileName: 'track.mp3',
    filePath: 'Android/MediaStore/1',
    nativeAudioRef: '1',
    duration: 1000,
    fileSize: 5000,
    fileLastModified: 10,
    mimeType: 'audio/mpeg',
    addedAt: 10,
    title: 'track',
    titleOrigin: 'import',
    importedMetadata: { title: 'track', artistNames: [], albumName: '', titleSource: 'filename' } as never,
    folderName: 'Android 本地音乐',
    hasManualLyricSelection: false,
    noAutoMatch: false,
    ...patch,
});

beforeEach(() => {
    dbMock.getLocalSongs.mockReset();
    dbMock.saveLocalSongs.mockReset().mockResolvedValue(undefined);
});

afterEach(() => vi.unstubAllGlobals());

it('updates the audio ref when a scanned file moves and never merges two distinct tracks by name and size', async () => {
    dbMock.getLocalSongs.mockResolvedValue([
        existingSong({ id: 'old-a', nativeAudioRef: '/storage/emulated/0/Music/a/track.mp3' }),
        existingSong({ id: 'keep-b', fileName: 'other.mp3', nativeAudioRef: '/storage/emulated/0/Music/other.mp3' }),
    ]);
    const scanLocalAudio = vi.fn().mockResolvedValue({
        tracks: [
            { id: 'file-new-a', fileName: 'track.mp3', title: 'Song A', artist: 'Artist A', duration: 2000, fileSize: 5000 },
            { id: 'file-new-b', fileName: 'track.mp3', title: 'Song B', artist: 'Artist B', duration: 2100, fileSize: 5000 },
        ],
    });
    vi.stubGlobal('Capacitor', {
        getPlatform: () => 'android',
        Plugins: { FoliaNative: { scanLocalAudio, localAudioServerPort: async () => ({ port: 1234 }) } },
    });

    const result = await scanAndroidDeviceMusic({ allowAllFilesPrompt: false, includeFileSystem: false });

    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({ id: 'old-a', nativeAudioRef: 'file-new-a', duration: 2000, title: 'Song A' });
    expect(result[1]).toMatchObject({ nativeAudioRef: 'file-new-b', title: 'Song B' });
    expect(result[0].id).not.toBe(result[1].id);
    expect(dbMock.saveLocalSongs).toHaveBeenCalledWith(expect.arrayContaining([
        expect.objectContaining({ nativeAudioRef: 'file-new-a' }),
        expect.objectContaining({ nativeAudioRef: 'file-new-b' }),
    ]));
});

it('requests all-files access before scanning USB folders and skips saving when denied', async () => {
    dbMock.getLocalSongs.mockResolvedValue([]);
    const scanLocalAudio = vi.fn().mockResolvedValue({ tracks: [] });
    const requestAllFilesAccess = vi.fn().mockResolvedValue({ granted: false });
    vi.stubGlobal('Capacitor', {
        getPlatform: () => 'android',
        Plugins: { FoliaNative: { scanLocalAudio, requestAllFilesAccess, localAudioServerPort: async () => ({ port: 1234 }) } },
    });

    const denied = await scanAndroidDeviceMusic({ allowAllFilesPrompt: false, includeFileSystem: true });
    expect(requestAllFilesAccess).toHaveBeenCalledTimes(1);
    expect(scanLocalAudio).not.toHaveBeenCalled();
    expect(denied.needsAllFilesAccess).toBe(true);
    expect(dbMock.saveLocalSongs).not.toHaveBeenCalled();

    requestAllFilesAccess.mockResolvedValue({ granted: true });
    scanLocalAudio.mockResolvedValue({
        tracks: [{ id: 'file-usb', path: '/storage/usb/UsbDrive/usb.mp3', fileName: 'usb.mp3', title: 'USB Song', artist: '', duration: 3000, fileSize: 900 }],
    });
    const granted = await scanAndroidDeviceMusic({ allowAllFilesPrompt: false, includeFileSystem: true });
    expect(granted.needsAllFilesAccess).toBe(false);
    expect(granted[0]).toMatchObject({ nativeAudioRef: 'file-usb', filePath: '/storage/usb/UsbDrive/usb.mp3' });
});
