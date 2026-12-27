import { describe, expect, it } from 'vitest';
import { resolveTvVoiceSeek } from '../../../src/tv/model/tvVoiceSeek';

// Voice seeks can move backward and clamp absolute positions to the playing track.
describe('resolveTvVoiceSeek', () => {
    it('converts relative travel and bounds absolute positions', () => {
        expect(resolveTvVoiceSeek('-30000', 90, false)).toBe(-30);
        expect(resolveTvVoiceSeek('120000', 90, true)).toBe(90);
        expect(resolveTvVoiceSeek('-1000', 90, true)).toBe(0);
    });

    it('rejects invalid times and unavailable durations', () => {
        expect(resolveTvVoiceSeek('', 90, true)).toBeNull();
        expect(resolveTvVoiceSeek('Infinity', 90, false)).toBeNull();
        expect(resolveTvVoiceSeek('36001000', 90, false)).toBeNull();
        expect(resolveTvVoiceSeek('1000', 0, true)).toBeNull();
    });
});
