// Convert Android's millisecond argument into a bounded TV seek in seconds.
export const resolveTvVoiceSeek = (
    argument: string | null,
    duration: number,
    absolute: boolean,
): number | null => {
    if (!argument || !/^-?\d+$/.test(argument) || !Number.isFinite(duration) || duration <= 0) return null;
    const seconds = Number(argument) / 1000;
    if (!Number.isFinite(seconds) || Math.abs(seconds) > 36000) return null;
    return absolute ? Math.max(0, Math.min(seconds, duration)) : seconds;
};
