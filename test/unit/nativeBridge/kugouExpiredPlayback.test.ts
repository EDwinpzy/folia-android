import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearKugouAuthSession, getKGLoginStatus, handleKGLoginQrCheck, handleKGSongUrl } from '@/nativeBridge/api/kugou.js';

// 验证酷狗拒绝旧登录凭证后，免费播放仍可使用游客请求。
describe('KuGou expired session', () => {
    const remove = vi.fn().mockResolvedValue(undefined);
    const requests: URL[] = [];

    beforeEach(() => {
        requests.length = 0;
        remove.mockClear();
        vi.stubGlobal('chrome', {
            storage: { local: {
                get: vi.fn().mockResolvedValue({ kgPlatformMigration: 'lite-v1' }),
                set: vi.fn().mockResolvedValue(undefined),
                remove,
            } },
            cookies: { get: vi.fn().mockResolvedValue(null), getAll: vi.fn().mockResolvedValue([]), remove },
        });
        vi.stubGlobal('fetch', vi.fn(async (input: string) => {
            const url = new URL(input);
            requests.push(url);
            const body = url.pathname === '/v5/login_by_token'
                ? { status: 0, error_code: 20018, data: null }
                : url.pathname === '/v5/url' && url.searchParams.get('userid') === '0'
                    ? { status: 1, url: ['https://example.invalid/audio.mp3'] }
                    : { status: 0 };
            return Response.json(body);
        }));
    });

    afterEach(() => vi.unstubAllGlobals());

    it('reports the rejected login without deleting credentials during the check', async () => {
        const status = await getKGLoginStatus('userid=123; token=example-token');
        expect(status).toMatchObject({ loggedIn: false, authExpired: true, errorCode: 20018 });
        expect(remove).not.toHaveBeenCalled();
    });

    it('requests a standard quality URL without the rejected credentials', async () => {
        const result = await handleKGSongUrl('base-hash', '1', '2', 'lossless', 'userid=123; token=example-token', {
            hashSq: 'lossless-hash',
        });
        expect(result).toMatchObject({ playable: true, loggedIn: false, level: 'standard', source: 'v5' });
        const guest = requests.find(url => url.pathname === '/v5/url' && url.searchParams.get('userid') === '0');
        expect(guest?.searchParams.get('hash')).toBe('base-hash');
        expect(guest?.searchParams.has('token')).toBe(false);
        expect(guest?.searchParams.get('IsFreePart')).toBe('1');
        expect(remove).not.toHaveBeenCalled();
    });

    it('does not restore credentials when logout races a token refresh', async () => {
        let started!: () => void;
        let finish!: (response: Response) => void;
        const loginStarted = new Promise<void>(resolve => { started = resolve; });
        const loginResponse = new Promise<Response>(resolve => { finish = resolve; });
        const setCookie = vi.fn().mockResolvedValue(undefined);
        const setStorage = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('chrome', {
            storage: { local: {
                get: vi.fn().mockResolvedValue({ kgPlatformMigration: 'lite-v1' }),
                set: setStorage,
                remove,
            } },
            cookies: { get: vi.fn().mockResolvedValue(null), getAll: vi.fn().mockResolvedValue([]), set: setCookie, remove },
        });
        vi.stubGlobal('fetch', vi.fn(async (input: string) => {
            if (new URL(input).pathname === '/v5/login_by_token') {
                started();
                return loginResponse;
            }
            return Response.json({ status: 0 });
        }));
        const status = getKGLoginStatus('userid=123; token=example-token');
        await loginStarted;
        const logout = clearKugouAuthSession();
        finish(Response.json({ status: 1, data: { token: 'new-token', vip_token: 'new-vip', vip_type: 6 } }));
        await logout;
        expect(await status).toMatchObject({ loggedIn: false, sessionChanged: true });
        expect(setCookie).not.toHaveBeenCalled();
        expect(setStorage.mock.calls.some(([value]) => 'kgVipSession' in value)).toBe(false);
    });

    it('discards a QR login response received after logout', async () => {
        let started!: () => void;
        let finish!: (response: Response) => void;
        const checkStarted = new Promise<void>(resolve => { started = resolve; });
        const checkResponse = new Promise<Response>(resolve => { finish = resolve; });
        const setCookie = vi.fn().mockResolvedValue(undefined);
        vi.stubGlobal('chrome', {
            storage: { local: {
                get: vi.fn().mockResolvedValue({ kgPlatformMigration: 'lite-v1' }),
                set: vi.fn().mockResolvedValue(undefined),
                remove,
            } },
            cookies: { get: vi.fn().mockResolvedValue(null), getAll: vi.fn().mockResolvedValue([]), set: setCookie, remove },
        });
        vi.stubGlobal('fetch', vi.fn(async (input: string) => {
            if (new URL(input).pathname === '/v2/get_userinfo_qrcode') {
                started();
                return checkResponse;
            }
            return Response.json({ status: 0 });
        }));
        const check = handleKGLoginQrCheck('example-qr');
        await checkStarted;
        await clearKugouAuthSession();
        finish(Response.json({ status: 1, data: { status: 4, userid: '123', token: 'example-token' } }));
        expect(await check).toMatchObject({ loggedIn: false, sessionChanged: true });
        expect(setCookie).not.toHaveBeenCalled();
    });
});
