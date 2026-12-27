import { animate, useMotionValue, type AnimationPlaybackControls } from 'framer-motion';
import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

// Apple-style critically damped springs for car bottom sheets. Gestures stay interruptible
// from the current presentation offset at any moment and never lock out input.
export const CAR_SPRING_SHEET = { type: 'spring' as const, bounce: 0, stiffness: 380, damping: 34 };
export const CAR_SPRING_SETTLE = { type: 'spring' as const, bounce: 0, stiffness: 440, damping: 40 };
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const DRAG_SLOP_PX = 10;

const prefersReducedMotion = (): boolean => (
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
        ? window.matchMedia(REDUCED_MOTION_QUERY).matches
        : false
);

export const useCarSheetPresentation = (
    enabled: boolean,
    panelRef: RefObject<HTMLDivElement | null>,
    onClose?: () => void,
) => {
    const y = useMotionValue(0);
    const state = useRef({
        pointerId: -1,
        startY: 0,
        baseOffset: 0,
        lastY: 0,
        lastTime: 0,
        velocity: 0,
        active: false,
        moved: false,
    });
    const closeRef = useRef(onClose);
    closeRef.current = onClose;
    const activeAnim = useRef<AnimationPlaybackControls | null>(null);
    const closingRef = useRef(false);
    const cancellingCloseRef = useRef(false);

    useEffect(() => {
        const panel = panelRef.current;
        if (!enabled || !panel) return undefined;
        const update = (value: number) => {
            panel.style.transform = Math.abs(value) < 0.5 ? '' : `translate3d(0, ${value.toFixed(1)}px, 0)`;
            panel.style.opacity = value > 0 ? String(Math.max(0.35, 1 - value / Math.max(300, panel.offsetHeight * 1.4))) : '';
        };
        const unsubscribe = y.on('change', update);
        if (prefersReducedMotion()) {
            panel.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
        } else {
            y.set(90);
            activeAnim.current = animate(y, 0, CAR_SPRING_SHEET);
        }
        return () => {
            unsubscribe();
            activeAnim.current?.stop();
        };
    }, [enabled, panelRef, y]);

    const onHandlePointerDown = useCallback((event: ReactPointerEvent<HTMLElement>) => {
        if (!enabled || !onClose || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        const target = event.target as Element | null;
        if (target?.closest('button, input, a')) return;
        if (!target?.closest('.car-sheet-grabber, .tv-overlay-header')) return;
        const wasClosing = closingRef.current;
        closingRef.current = false;
        activeAnim.current?.stop();
        const liveOffset = y.get();
        cancellingCloseRef.current = wasClosing;
        state.current = {
            pointerId: event.pointerId,
            startY: event.clientY,
            baseOffset: liveOffset,
            lastY: event.clientY,
            lastTime: performance.now(),
            velocity: 0,
            active: true,
            moved: false,
        };
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* Synthetic event. */ }
    }, [enabled, onClose, y]);

    const onHandlePointerMove = useCallback((event: ReactPointerEvent<HTMLElement>) => {
        const s = state.current;
        if (!s.active || s.pointerId !== event.pointerId) return;
        const travel = event.clientY - s.startY;
        if (!s.moved) {
            if (Math.abs(travel) < DRAG_SLOP_PX) return;
            s.moved = true;
        }
        const now = performance.now();
        const dt = Math.max(1, now - s.lastTime);
        s.velocity = s.velocity * 0.45 + ((event.clientY - s.lastY) / dt * 1000) * 0.55;
        s.lastY = event.clientY;
        s.lastTime = now;
        y.set(Math.max(0, s.baseOffset + travel));
    }, [y]);

    const finishDrag = useCallback((event: ReactPointerEvent<HTMLElement>) => {
        const s = state.current;
        if (!s.active || s.pointerId !== event.pointerId) return;
        try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* Already released. */ }
        s.active = false;
        if (!s.moved && y.get() < 0.5) return;
        const wasCancellingClose = cancellingCloseRef.current;
        cancellingCloseRef.current = false;
        const idleMs = Math.max(0, performance.now() - s.lastTime - 40);
        const effectiveVelocity = s.velocity * Math.exp(-idleMs / 120);
        const currentOffset = y.get();
        const height = panelRef.current?.offsetHeight || 520;
        const shouldClose = !wasCancellingClose && (
            currentOffset > height * 0.24 || (currentOffset > 60 && effectiveVelocity > 1200)
        );
        if (shouldClose) {
            closingRef.current = true;
            activeAnim.current = animate(y, height + 100, {
                ...CAR_SPRING_SHEET,
                velocity: Math.min(1600, Math.max(0, effectiveVelocity)),
            });
            void activeAnim.current.finished.then(() => {
                if (closingRef.current) closeRef.current?.();
            }).catch(() => undefined);
        } else if (prefersReducedMotion()) {
            activeAnim.current = animate(y, 0, { duration: 0.12, ease: 'easeOut' });
        } else {
            activeAnim.current = animate(y, 0, CAR_SPRING_SETTLE);
        }
    }, [panelRef, y]);

    if (!enabled || !onClose) return null;
    return {
        onPointerDown: onHandlePointerDown,
        onPointerMove: onHandlePointerMove,
        onPointerUp: finishDrag,
        onPointerCancel: finishDrag,
    };
};
