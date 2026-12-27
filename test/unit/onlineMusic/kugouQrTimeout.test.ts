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

it('acknowledges Folia QR confirmation without fetching a profile during the poll', async () => {
    const fetchLogin = vi.fn().mockResolvedValue(Response.json({
        data: { status: 4, userid: '42', token: 'test-only' },
    }));
    vi.stubGlobal('fetch', fetchLogin);
    const store: Record<string, unknown> = {};
    vi.stubGlobal('chrome', {
        storage: { local: {
            get: () => Promise.resolve(store),
            set: (items: Record<string, unknown>) => Promise.resolve(Object.assign(store, items)),
        } },
        cookies: { getAll: () => Promise.resolve([]), set: () => Promise.resolve(undefined) },
    });

    const result = await handleKGLoginQrCheck('test-qr', { includeProfile: false });

    expect(result).toEqual({
        provider: 'kg', status: 4, code: 4, loggedIn: true, userId: '42',
        profile: { userid: '42', nickname: '酷狗 42', avatar: '', vipType: 0 },
    });
    expect(fetchLogin).toHaveBeenCalledOnce();
});
