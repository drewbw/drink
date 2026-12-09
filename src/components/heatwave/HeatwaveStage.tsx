'use dom';

import { useEffect, useRef, useState } from 'react';
import type { DOMProps } from 'expo/dom';

import Heatwave, { type HeatwaveProps } from './Heatwave';
import './HeatwaveStage.css';

/**
 * The React Bits Heatwave component, running as it was written: a web page inside the app (an Expo DOM component),
 * with Heatwave.jsx untouched. This file only stages it:
 *  - each new look mounts a fresh Heatwave over the last one, so its own intro grows the arcs out of the source;
 *  - a finger is the component's cursor (it heats and bends the arcs, a tap sends its click wave), and the same
 *    touches are reported to the app as tap / hold / pull-down;
 *  - `pulse` fires the component's click wave from the app, `shot` asks for the frame on screen as a picture.
 */
export type HeatwaveLook = Pick<HeatwaveProps, 'colors' | 'source' | 'tilt' | 'spacing' | 'spread' | 'stretch' | 'sharpness' | 'heat' | 'fill' | 'haze' | 'shimmer' | 'speed' | 'grain' | 'fade'>;
type Props = {
  look: HeatwaveLook;
  /** Changes when the look does. */
  lookKey: string;
  backgroundColor: string;
  paused?: boolean;
  /** Bump to send a wave out from the source. */
  pulse?: number;
  /** Bump to be handed the current frame through `onShot`. */
  shot?: number;
  onHold?: (down: boolean) => Promise<void>;
  /** A quick tap, with where it landed across the width (0 to 1). */
  onTap?: (x: number) => Promise<void>;
  onPull?: () => Promise<void>;
  onShot?: (image: string | null) => Promise<void>;
  dom?: DOMProps;
};

const SWAP_MS = 900;

export default function HeatwaveStage({ look, lookKey, backgroundColor, paused = false, pulse = 0, shot = 0, onHold, onTap, onPull, onShot }: Props) {
  // The newest look on top; the one before it stays underneath until the new one has faded in.
  const [layers, setLayers] = useState(() => [{ id: 0, key: lookKey, look }]);
  const serial = useRef(0);
  useEffect(() => {
    setLayers((now) => now[now.length - 1].key === lookKey ? now : [...now.slice(-1), { id: ++serial.current, key: lookKey, look }]);
    const timer = setTimeout(() => setLayers((now) => now.length > 1 && now[now.length - 1].key === lookKey ? now.slice(-1) : now), SWAP_MS);
    return () => clearTimeout(timer);
    // The look only changes with its key.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookKey]);

  const handlers = useRef({ onHold, onTap, onPull, onShot });
  handlers.current = { onHold, onTap, onPull, onShot };

  // The same touches Heatwave is listening to, read as story gestures for the app.
  useEffect(() => {
    let start: { at: number; x: number; y: number; id: number } | null = null;
    const down = (event: PointerEvent) => {
      if (!event.isTrusted || start) return;
      start = { at: Date.now(), x: event.clientX, y: event.clientY, id: event.pointerId };
      void handlers.current.onHold?.(true);
    };
    const up = (event: PointerEvent) => {
      if (!event.isTrusted || !start || event.pointerId !== start.id) return;
      const dx = event.clientX - start.x;
      const dy = event.clientY - start.y;
      const quick = Date.now() - start.at < 300 && Math.hypot(dx, dy) < 14;
      start = null;
      void handlers.current.onHold?.(false);
      if (event.type === 'pointercancel') return;
      if (dy > 90 && dy > Math.abs(dx) * 1.5) void handlers.current.onPull?.();
      else if (quick) void handlers.current.onTap?.(event.clientX / Math.max(1, window.innerWidth));
    };
    const menu = (event: Event) => event.preventDefault();
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('contextmenu', menu);
    return () => {
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('contextmenu', menu);
    };
  }, []);

  // A wave on request: the component sends one for any primary press inside it.
  const pulsed = useRef(pulse);
  useEffect(() => {
    if (pulse === pulsed.current) return;
    pulsed.current = pulse;
    window.dispatchEvent(new PointerEvent('pointerdown', { button: 0, clientX: window.innerWidth / 2, clientY: window.innerHeight / 2 }));
  }, [pulse]);

  // The frame on screen, read straight after the component has drawn it (a WebGL canvas is blank once presented).
  const taken = useRef(shot);
  useEffect(() => {
    if (shot === taken.current) return;
    taken.current = shot;
    const frame = requestAnimationFrame(() => {
      let image: string | null = null;
      try {
        const canvases = document.querySelectorAll<HTMLCanvasElement>('canvas.heatwave-canvas');
        image = canvases[canvases.length - 1]?.toDataURL('image/jpeg', .92) ?? null;
      } catch { image = null; }
      void handlers.current.onShot?.(image);
    });
    return () => cancelAnimationFrame(frame);
  }, [shot]);

  return <div className="heatwave-stage" style={{ background: backgroundColor }}>
    {layers.map((layer) => <div key={layer.id} className="heatwave-stage-layer">
      <Heatwave {...layer.look} backgroundColor={backgroundColor} paused={paused} intro mouseInteraction clickWave />
    </div>)}
  </div>;
}
