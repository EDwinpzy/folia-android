import { useMotionValueEvent } from 'framer-motion';
import { useCallback, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { getPlaybackSongKey } from '../utils/appPlaybackGuards';
import { resolveTvRemoteAction } from '../tv/input/tvKeys';
import { formatTvTime } from '../tv/model/tvLyricFill';
import type { TvPlayerModel } from '../tv/model/tvTypes';

// Preview locally during a drag and commit one seek on the native change event.
export const CarSeekBar = ({ player, onSeekingChange }: {
    player: Pick<TvPlayerModel, 'currentTime' | 'duration' | 'currentSong' | 'currentIndex' | 'seekTo'>;
    onSeekingChange?: (seeking: boolean) => void;
}) => {
    const { t } = useTranslation();
    const { currentTime, duration, seekTo } = player;
    const input = useRef<HTMLInputElement>(null);
    const elapsed = useRef<HTMLSpanElement>(null);
    const dragging = useRef(false);
    const lastTick = useRef(-1);
    const track = player.currentSong ? getPlaybackSongKey(player.currentSong) : '';
    const sliderKey = `${player.currentIndex}:${track}`;
    const length = Number.isFinite(duration) && duration > 0 ? duration : 0;
    const paint = useCallback((seconds: number) => {
        if (!input.current || !elapsed.current) return;
        const position = Math.min(length, Math.max(0, seconds));
        const tick = Math.floor(position * 4);
        if (!dragging.current && lastTick.current === tick) return;
        lastTick.current = tick;
        const label = formatTvTime(position);
        if (elapsed.current.textContent !== label) {
            elapsed.current.textContent = label;
            input.current.setAttribute('aria-valuetext', label);
        }
        input.current.style.setProperty('--played', length ? `${position / length * 100}%` : '0%');
        if (!dragging.current) input.current.value = String(position);
    }, [length]);

    useMotionValueEvent(currentTime, 'change', time => {
        if (!dragging.current) paint(time);
    });
    useEffect(() => {
        const slider = input.current;
        if (!slider) return;
        const commit = () => {
            dragging.current = false;
            if (length && slider === input.current) seekTo(slider.valueAsNumber);
        };
        slider.addEventListener('change', commit);
        return () => slider.removeEventListener('change', commit);
    }, [length, seekTo, sliderKey]);
    useEffect(() => {
        lastTick.current = -1;
        if (!dragging.current) paint(currentTime.get());
    }, [currentTime, paint, sliderKey]);
    useEffect(() => () => {
        dragging.current = false;
        onSeekingChange?.(false);
    }, [onSeekingChange, sliderKey]);

    return (
        <div className="car-seek">
            <span ref={elapsed} />
            <input
                key={sliderKey}
                type="range"
                data-tv-focusable="true"
                data-tv-focus-key="car-progress"
                data-tv-remote-input="true"
                aria-label={t('ui.progress')}
                ref={input}
                disabled={!length}
                min={0}
                max={length}
                step="any"
                onPointerDown={event => {
                    event.currentTarget.setPointerCapture(event.pointerId);
                    onSeekingChange?.(true);
                }}
                onLostPointerCapture={() => onSeekingChange?.(false)}
                onKeyDown={event => {
                    const action = resolveTvRemoteAction(event);
                    if (action !== 'left' && action !== 'right') return;
                    event.preventDefault();
                    const delta = action === 'left' ? -10 : 10;
                    seekTo(Math.max(0, Math.min(length, currentTime.get() + delta)));
                }}
                onInput={event => {
                    dragging.current = true;
                    paint(event.currentTarget.valueAsNumber);
                }}
                onPointerCancel={() => {
                    dragging.current = false;
                    onSeekingChange?.(false);
                    lastTick.current = -1;
                    paint(currentTime.get());
                }}
            />
            <span>{formatTvTime(length)}</span>
        </div>
    );
};
