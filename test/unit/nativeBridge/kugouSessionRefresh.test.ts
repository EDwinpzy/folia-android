import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearKugouAuthSession, refreshKugouSession } from '@/nativeBridge/api/kugou.js';

// test/unit/nativeBridge/kugouSessionRefresh.test.ts
// Verifies KuGou token rotation persistence and native WorkManager background session synchronization.

describe('KuGou session refresh and background sync', () => {
    let localState: Record<string, any>;
    let cookieJar: Record<string, string>;
    let syncBackground: ReturnType<typeof vi.fn>;
    let readBackground: ReturnType<typeof vi.fn>;
    let clearBackground: ReturnType<typeof vi.fn>;

    beforeEach(() => {
        localState = {
            kgPlatformMigration: 'lite-v1',
            kgLoginPersist: {
                userid: '123',
                KugooID: '123',
                token: 'old-token',
                t: 'old-token',
                savedAt: 1000,
            },
        };
        cookieJar = { userid: '123', token: 'old-token', t: 'old-token' };
        syncBackground = vi.fn().mockResolvedValue(undefined);
        readBackground = vi.fn().mockResolvedValue(null);
        clearBackground = vi.fn().mockResolvedValue(undefined);

        vi.stubGlobal('Capacitor', {
            Plugins: {
                FoliaNative: {
                    syncKugouBackgroundSession: syncBackground,
                    readKugouBackgroundSession: readBackground,
                    clearKugouBackgroundSession: clearBackground,
                },
            },
        });
        vi.stubGlobal('chrome', {
            storage: {
                local: {
                    get: vi.fn(async (keys: string[]) => {
                        const out: Record<string, any> = {};
                        for (const key of keys) if (key in localState) out[key] = localState[key];
                        return out;
                    }),
                    set: vi.fn(async (patch: Record<string, any>) => {
                        Object.assign(localState, patch);
                    }),
                    remove: vi.fn(async (keys: string[]) => {
                        for (const key of keys) delete localState[key];
                    }),
                },
            },
            cookies: {
                get: vi.fn(async ({ name }: { name: string }) => (cookieJar[name] ? { value: cookieJar[name] } : null)),
                getAll: vi.fn(async () => Object.entries(cookieJar).map(([name, value]) => ({ name, value }))),
                set: vi.fn(async ({ name, value }: { name: string; value: string }) => {
                    cookieJar[name] = value;
                }),
                remove: vi.fn(async ({ name }: { name: string }) => {
                    delete cookieJar[name];
                }),
            },
        });
    });

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('rotates persisted token and syncs the native background session on refresh', async () => {
        vi.stubGlobal('fetch', vi.fn(async (input: string) => {
            if (new URL(input).pathname === '/v5/login_by_token') {
                return Response.json({
                    status: 1,
                    data: { userid: '123', token: 'rotated-token', t1: 'next-t1', vip_token: 'vip-tok', vip_type: 6 },
                });
            }
            return Response.json({ status: 0 });
        }));

        const result = await refreshKugouSession('userid=123; token=old-token');
        expect(result).toMatchObject({
            status: 1,
            data: { userid: '123', token: 'rotated-token', vip_token: 'vip-tok', t1: 'next-t1' },
        });
        expect(localState.kgLoginPersist.token).toBe('rotated-token');
        expect(syncBackground).toHaveBeenCalledWith(expect.objectContaining({
            userid: '123',
            token: 'rotated-token',
            t1: 'next-t1',
        }));
    });

    it('reports authExpired on 20018 and clears native background session on logout', async () => {
        vi.stubGlobal('fetch', vi.fn(async () => Response.json({ status: 0, error_code: 20018, data: null })));
        const result = await refreshKugouSession('userid=123; token=old-token');
        expect(result).toMatchObject({ status: 0, authExpired: true, errorCode: 20018 });

        await clearKugouAuthSession();
        expect(clearBackground).toHaveBeenCalledOnce();
    });
});
