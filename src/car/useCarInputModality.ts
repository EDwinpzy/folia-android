// src/car/useCarInputModality.ts

import { useEffect, useState } from 'react';

/**
 * Car screens are touch-first. Keep TV focus styling available for steering-wheel and head-unit
 * keys, but do not leave remote-control focus rings on controls the driver just tapped.
 */
export const useCarInputModality = (enabled: boolean): boolean => {
    const [touch, setTouch] = useState(enabled);
    useEffect(() => {
        if (!enabled) return undefined;
        const useTouchInput = () => setTouch(true);
        const useKeyboardInput = () => setTouch(false);

        window.addEventListener('pointerdown', useTouchInput, true);
        window.addEventListener('touchstart', useTouchInput, true);
        window.addEventListener('keydown', useKeyboardInput, true);
        return () => {
            window.removeEventListener('pointerdown', useTouchInput, true);
            window.removeEventListener('touchstart', useTouchInput, true);
            window.removeEventListener('keydown', useKeyboardInput, true);
        };
    }, [enabled]);
    return enabled && touch;
};
