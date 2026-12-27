import { expect, test } from '@playwright/test';

// Exercise the actual car entry with isolated history and silent audio and no credentials.
test.use({ hasTouch: true, locale: 'zh-CN' });

test('car library and transport stay reachable across head unit sizes', async ({ page }) => {
    await page.goto('/car.html');
    const key = (id: string) => page.locator(`[data-tv-focus-key="${id}"]`);
    await page.setViewportSize({ width: 1280, height: 720 });
    await key('car-play').focus();
    await page.keyboard.press('ArrowUp');
    await expect(key('car-open-player')).toBeFocused({ timeout: 3000 });
    await page.keyboard.press('ArrowRight');
    await expect(key('car-empty-action')).toBeFocused({ timeout: 3000 });
    for (const [width, height] of [[1280, 720], [800, 480], [1024, 600], [1920, 1080]]) {
        await page.setViewportSize({ width, height });
        for (const section of ['liked', 'playlists', 'radio', 'settings', 'local', 'recent']) {
            const tab = key('car-section-' + section);
            await tab.tap();
            await expect(tab).toHaveAttribute('aria-pressed', 'true');
            for (const id of ['car-play', 'car-open-queue', 'home-search', 'home-account']) {
                await expect(key(id)).toBeInViewport({ ratio: 0.99 });
                const box = await key(id).boundingBox();
                expect(Math.min(box!.width, box!.height)).toBeGreaterThanOrEqual(47);
            }
            expect(await page.locator('.car-cockpit').evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
        }
    }
    await page.setViewportSize({ width: 800, height: 480 });
    await key('car-section-settings').tap();
    for (const id of ['settings-effects', 'home-search', 'car-open-queue', 'home-account']) {
        await key(id).tap();
        await expect(page.locator('.tv-overlay-panel')).toBeVisible();
        await expect(page.locator('.tv-overlay-panel')).toBeInViewport();
        await page.keyboard.press('Escape');
        await expect(page.locator('.tv-overlay-panel')).toBeHidden();
    }
});

test('recent songs open the full player and return to the library', async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    // Supply a silent PCM clip at the media boundary, preserving the actual player and queue.
    const clip = Buffer.alloc(44 + 8000 * 30, 128);
    clip.write('RIFF');
    clip.writeUInt32LE(clip.length - 8, 4);
    clip.write('WAVEfmt ', 8);
    clip.writeUInt32LE(16, 16);
    clip.writeUInt16LE(1, 20);
    clip.writeUInt16LE(1, 22);
    clip.writeUInt32LE(8000, 24);
    clip.writeUInt32LE(8000, 28);
    clip.writeUInt16LE(1, 32);
    clip.writeUInt16LE(8, 34);
    clip.write('data', 36);
    clip.writeUInt32LE(clip.length - 44, 40);
    await page.route('**/tvPlaybackSource.ts*', async route => {
        const url = new URL(route.request().url());
        if (url.searchParams.has('original')) return route.continue();
        url.searchParams.set('original', '1');
        await route.fulfill({ contentType: 'application/javascript', body: `
            export * from '${url.pathname}${url.search}';
            export const loadTvSongAudio = async song => ({
                song, localSong: null, audioSrc: 'data:audio/wav;base64,${clip.toString('base64')}',
            });
            export const loadTvSongLyrics = async ({ onLyrics }) => onLyrics(null);
        ` });
    });
    await page.addInitScript(() => {
        localStorage.setItem('folia_recent_plays', JSON.stringify({
            '#local:': ['山间晚风', '日落公路', '遥远的海岸线'.repeat(10), '夜色渐浓', '星河', '城市漫游', '晴日', '晨光'].map((name, id) => ({
                name, id: id + 1, artists: [{ id, name: 'Folia Studio' }], album: { id, name },
                durationMs: 183000 + id * 7200, sourceRef: { kind: 'local', mediaId: String(id + 1) },
            })),
        }));
    });
    await page.goto('/car.html');
    await expect(page.locator('.car-row')).toHaveCount(8);
    await expect(page.locator('.car-row button').first()).toHaveCSS('content-visibility', 'visible');
    await page.locator('.car-row button').first().tap();
    await expect(page.locator('.car-song-copy strong')).toHaveText('山间晚风');
    await expect.poll(async () => Number(await page.locator('.tv-car-console input').inputValue())).toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath('playing.png') });
    await keyTap('car-open-player');
    await expect(page.locator('.tv-player-page')).toBeVisible();
    await expect(page.locator('.tv-control-dock')).toBeVisible();
    await expect(page.locator('.car-player-artwork')).toBeVisible();
    await expect.poll(async () => Number(await page.locator('.tv-control-dock input').inputValue())).toBeGreaterThan(0);
    await page.screenshot({ path: testInfo.outputPath('player.png') });
    await page.setViewportSize({ width: 800, height: 480 });
    await page.screenshot({ path: testInfo.outputPath('small.png') });
    await keyTap('controls-next');
    await expect(page.locator('.car-player-artwork strong')).toHaveText('日落公路');
    await keyTap('controls-home');
    await expect(page.locator('.car-cockpit')).toBeVisible();

    async function keyTap(id: string) {
        await page.locator(`[data-tv-focus-key="${id}"]`).tap({ timeout: 5000 });
    }
});
