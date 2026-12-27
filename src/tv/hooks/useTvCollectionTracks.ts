// src/tv/hooks/useTvCollectionTracks.ts

import { useCallback, useEffect, useRef, useState } from 'react';
import { omni } from '../../services/onlineMusic/omni';
import type { SongResult } from '../../types';
import type { ProviderCollection } from '../../types/onlineMusic';

const TV_COLLECTION_TRACK_LIMIT = 120;

export type TvCollectionTracksModel = {
    tracks: SongResult[];
    isLoading: boolean;
    error: string | null;
    reload: () => void;
    hasMore: boolean;
    loadingMore: boolean;
    moreError: boolean;
    loadMore: (playAll?: (songs: SongResult[]) => void) => Promise<void>;
};

/** Loads one bounded page for the TV collection sheet; low-memory devices never build a large list. */
export const useTvCollectionTracks = (collection: ProviderCollection, paginate = false): TvCollectionTracksModel => {
    const [tracks, setTracks] = useState<SongResult[]>([]);
    const [isLoading, setIsLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [revision, setRevision] = useState(0);
    const requestRef = useRef(0);
    const [nextOffset, setNextOffset] = useState<number | null>(null);
    const [loadingMore, setLoadingMore] = useState(false);
    const [moreError, setMoreError] = useState(false);
    const fetching = useRef(false);

    const reload = useCallback(() => setRevision(value => value + 1), []);

    useEffect(() => {
        const requestId = ++requestRef.current;
        setNextOffset(null);
        setLoadingMore(false);
        setMoreError(false);
        fetching.current = false;
        setIsLoading(true);
        setError(null);
        void omni.getCollectionTracks(collection, {
            limit: TV_COLLECTION_TRACK_LIMIT,
            offset: 0,
        })
            .then(page => {
                if (requestRef.current !== requestId) return;
                setTracks(page.items);
                if (paginate && page.hasMore && page.nextOffset > 0) setNextOffset(page.nextOffset);
            })
            .catch(loadError => {
                if (requestRef.current !== requestId) return;
                console.warn('[TV Collection] Track load failed', loadError);
                setTracks([]);
                setError(loadError instanceof Error ? loadError.message : 'collection-tracks-unavailable');
            })
            .finally(() => {
                if (requestRef.current === requestId) setIsLoading(false);
            });
        return () => { requestRef.current += 1; };
    }, [collection, paginate, revision]);

    // Browsing reads one more page. Play all finishes the queue without rendering thousands of rows.
    const loadMore = async (playAll?: (songs: SongResult[]) => void) => {
        if (fetching.current || nextOffset === null) return;
        const requestId = requestRef.current;
        fetching.current = true;
        setLoadingMore(true);
        setMoreError(false);
        const songs = [...tracks];
        let offset = nextOffset;
        try {
            do {
                const page = await omni.getCollectionTracks(collection, { limit: TV_COLLECTION_TRACK_LIMIT, offset });
                if (requestId !== requestRef.current) return;
                songs.push(...page.items);
                if (page.hasMore && (!page.items.length || !(page.nextOffset > offset))) {
                    throw new Error('Collection cursor stalled');
                }
                if (!playAll) {
                    setTracks(songs);
                    setNextOffset(page.hasMore ? page.nextOffset : null);
                    return;
                }
                if (!page.hasMore) break;
                offset = page.nextOffset;
            } while (true);
            playAll(songs);
        } catch (loadError) {
            if (requestId !== requestRef.current) return;
            console.warn('[TV Collection] Further tracks unavailable', loadError);
            setMoreError(true);
        } finally {
            if (requestId === requestRef.current) {
                fetching.current = false;
                setLoadingMore(false);
            }
        }
    };

    return { tracks, isLoading, error, reload, hasMore: nextOffset !== null, loadingMore, moreError, loadMore };
};
