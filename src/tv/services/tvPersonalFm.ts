import { toPersonalFmRequestOptions } from '../../services/onlineMusic/fmModes';
import { omni } from '../../services/onlineMusic/omni';
import type { SongResult } from '../../types';
import type { PersonalFmLaunch } from '../../types/personalFm';
import { freshFmSongs } from '../../utils/fmQueue';

// Assemble one TV radio batch from providers that only return a few tracks per request.
export const TV_PERSONAL_FM_BATCH_SIZE = 20;
export const TV_PERSONAL_FM_REFILL_THRESHOLD = 2;
const MAX_BATCH_REQUESTS = 10;
const MAX_REQUESTS_WITHOUT_NEW_SONGS = 2;

export const loadTvPersonalFmBatch = async (
    launch: PersonalFmLaunch,
    queuedSongs: readonly SongResult[],
    isCurrent: () => boolean,
): Promise<SongResult[]> => {
    const options = toPersonalFmRequestOptions(launch, launch.station);
    const songs: SongResult[] = [];
    let requestsWithoutNewSongs = 0;
    for (let request = 0; request < MAX_BATCH_REQUESTS && isCurrent(); request += 1) {
        let batch: SongResult[];
        try {
            batch = await omni.getPersonalFm(options);
        } catch (error) {
            if (!isCurrent()) return [];
            if (songs.length === 0) throw error;
            console.warn('[TV FM] partial batch', error);
            break;
        }
        if (!isCurrent()) return [];
        const fresh = freshFmSongs([...queuedSongs, ...songs], batch);
        songs.push(...fresh.slice(0, TV_PERSONAL_FM_BATCH_SIZE - songs.length));
        requestsWithoutNewSongs = fresh.length === 0 ? requestsWithoutNewSongs + 1 : 0;
        if (songs.length === TV_PERSONAL_FM_BATCH_SIZE || requestsWithoutNewSongs >= MAX_REQUESTS_WITHOUT_NEW_SONGS) break;
    }
    return songs;
};
