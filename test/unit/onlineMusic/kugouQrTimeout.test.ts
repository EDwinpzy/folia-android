import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleKGLoginQrCheck, resolveKgQrTimeoutAsWaiting } from '@/nativeBridge/api/kugou.js';

// test/unit/onlineMusic/kugouQrTimeout.test.ts
// 现场报告：酷狗扫码轮询被安卓桥的 15 秒上限误杀（`Bridged request timed out after 15000ms`
// @ login-user.kugou.com/v2/get_userinfo_qrcode），前端直接判成 check-error、会话作废。
// 这个端点本来就是长轮询，超时只代表「还没扫码」，前几次要按等待处理。

describe('KuGou QR long-poll timeout policy', () => {
    it('keeps polling through the first consecutive timeouts', () => {
        expect(resolveKgQrTimeoutAsWaiting(1)).toBe(true);
        expect(resolveKgQrTimeoutAsWaiting(2)).toBe(true);
    });

    it('reports a real failure once the budget is exhausted', () => {
        expect(resolveKgQrTimeoutAsWaiting(3)).toBe(false);
        expect(resolveKgQrTimeoutAsWaiting(9)).toBe(false);
    });

    it('honours an explicit budget', () => {
        expect(resolveKgQrTimeoutAsWaiting(0, 1)).toBe(true);
        expect(resolveKgQrTimeoutAsWaiting(1, 1)).toBe(false);
    });
});

afterEach(() => vi.unstubAllGlobals());

const installBridgeStorage = () => {
    const jar = new Map<string, { name: string; value: string }>();
    const store: Record<string, any> = {};
    vi.stubGlobal('chrome', {
        storage: { local: {
            get: (keys: string[]) => Promise.resolve(Object.fromEntries(keys.filter(k => k in store).map(k => [k, store[k]]))),
            set: (items: Record<string, unknown>) => Promise.resolve(Object.assign(store, items)),
            remove: (keys: string[]) => Promise.resolve(keys.forEach(k => delete store[k])),
        } },
        cookies: {
            get: ({ name }: { name: string }) => Promise.resolve(jar.get(name) ?? null),
            getAll: () => Promise.resolve([...jar.values()]),
            set: ({ name, value }: { name: string; value: string }) => {
                jar.set(name, { name, value });
                return Promise.resolve(jar.get(name));
            },
            remove: ({ name }: { name: string }) => {
                jar.delete(name);
                return Promise.resolve({ name });
            },
        },
    });
    return { jar, store };
};

describe('native KuGou QR session writes', () => {
    it('acknowledges Folia QR confirmation without fetching a profile during the poll', async () => {
        const { jar } = installBridgeStorage();
        vi.stubGlobal('localStorage', { getItem: () => null, removeItem: () => {} });
        const fetchLogin = vi.fn().mockResolvedValue(Response.json({
            data: { status: 4, userid: '42', token: 'test-only' },
        }));
        vi.stubGlobal('fetch', fetchLogin);
        const { beginQrLogin } = await import('@/nativeBridge/api/kugou.js');
        beginQrLogin();

        const result = await handleKGLoginQrCheck('test-qr', { includeProfile: false });

        expect(result).toEqual({
            provider: 'kg', status: 4, code: 4, loggedIn: true, userId: '42',
            profile: { userid: '42', nickname: '酷狗 42', avatar: '', vipType: 0 },
        });
        expect(jar.get('token')?.value).toBe('test-only');
        expect(fetchLogin).toHaveBeenCalledOnce();
    });

    it('ignores a late confirmation after refresh, cancellation or logout', async () => {
        const { jar } = installBridgeStorage();
        vi.stubGlobal('localStorage', { getItem: () => null, removeItem: () => {} });
        const { beginQrLogin, cancelQrLogin, clearKgSession, handleKGLoginQrKey } =
            await import('@/nativeBridge/api/kugou.js');

        const assertStaleDropsWrite = async (cancel: () => void | Promise<void>) => {
            let release!: (response: Response) => void;
            const fetchMock = vi.fn(() => new Promise<Response>(resolve => { release = resolve; }));
            vi.stubGlobal('fetch', fetchMock);
            beginQrLogin();
            const pending = handleKGLoginQrCheck('qr-old', { includeProfile: false });
            await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
            await cancel();
            release(Response.json({ data: { status: 4, userid: 'old-user', token: 'old-token' } }));
            expect(await pending).toMatchObject({ loggedIn: false, stale: true });
            expect(jar.get('token')).toBeUndefined();
        };

        await assertStaleDropsWrite(() => { beginQrLogin(); });
        vi.stubGlobal('fetch', vi.fn()
            .mockResolvedValueOnce(Response.json({ data: { qrcode: 'qr-cancelled' } }))
            .mockImplementationOnce(() => new Promise<Response>(resolve => {
                setTimeout(() => resolve(Response.json({ data: { status: 4, userid: 'x', token: 'x' } })), 20);
            })));
        await handleKGLoginQrKey();
        const cancelledPoll = handleKGLoginQrCheck('qr-cancelled', { includeProfile: false });
        cancelQrLogin('qr-cancelled');
        expect(await cancelledPoll).toMatchObject({ loggedIn: false, stale: true });
        expect(jar.get('token')).toBeUndefined();
        await assertStaleDropsWrite(() => clearKgSession());
    });

    it('drops account A VIP cookies before saving account B without VIP fields', async () => {
        const { jar, store } = installBridgeStorage();
        vi.stubGlobal('localStorage', { getItem: () => null, removeItem: () => {} });
        const { beginQrLogin } = await import('@/nativeBridge/api/kugou.js');
        jar.set('vip_token', { name: 'vip_token', value: 'vip-of-A' });
        jar.set('vip_type', { name: 'vip_type', value: '6' });
        store.foliaBridgeKgCookie = 'vip_token=vip-of-A; vip_type=6; token=token-A; userid=user-A';
        store.kgVipSession = { userId: 'user-A', vipToken: 'vip-of-A', isVip: true };

        vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({
            data: { status: 4, userid: 'user-B', token: 'token-B', nickname: 'B' },
        })));
        beginQrLogin();
        const result = await handleKGLoginQrCheck('qr-B', { includeProfile: false });

        expect(result).toMatchObject({ status: 4, loggedIn: true, userId: 'user-B' });
        expect(jar.get('token')?.value).toBe('token-B');
        expect(jar.has('vip_token')).toBe(false);
        expect(jar.has('vip_type')).toBe(false);
        expect(String(store.foliaBridgeKgCookie)).not.toContain('vip_token');
        expect(String(store.foliaBridgeKgCookie)).not.toContain('vip-of-A');
        expect(store.kgLoginPersist?.userId).toBeUndefined();
        expect(store.kgLoginPersist?.userid).toBe('user-B');
    });
});
