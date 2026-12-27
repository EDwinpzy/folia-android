// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { requestFoliaExtension } from '../../../src/services/foliaExtensionBridge';

// Replays the page and bridge messages with a virtual clock, without calling upstream.
const emit = (data: Record<string, unknown>) => {
    window.dispatchEvent(new MessageEvent('message', {
        source: window,
        data: { source: 'folia-extension-bridge', ...data },
    }));
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
});

it('honours an explicit request timeout and retains the regular bridge deadline otherwise', async () => {
    const post = vi.spyOn(window, 'postMessage').mockImplementation(() => {});
    const poll = requestFoliaExtension({ provider: 'kugou', operation: 'login_qr_check', timeoutMs: 65_000 });
    emit({ type: 'FOLIA_BRIDGE_PONG', extId: 'folia-native-android' });
    await vi.advanceTimersByTimeAsync(46_000);
    const id = (post.mock.calls.at(-1)?.[0] as { id: string }).id;
    emit({ type: 'FOLIA_API_RESPONSE', id, ok: true, data: { status: 1 } });
    await expect(poll).resolves.toEqual({ status: 1 });

    const lookup = requestFoliaExtension({ provider: 'kugou', operation: 'user_detail' });
    const rejected = expect(lookup).rejects.toThrow('FOLIA_EXTENSION_BRIDGE_TIMEOUT');
    await vi.advanceTimersByTimeAsync(45_000);
    await rejected;
});
