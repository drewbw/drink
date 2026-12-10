'use dom';

import { useEffect, useRef, useState } from 'react';
import type { DOMProps } from 'expo/dom';

import Heatwave, { type HeatwaveProps } from './Heatwave';
import { drawShareStory, type ShareStory } from './shareStory';

// Heatwave draws with WebGL, which blanks a canvas's picture as soon as each frame is shown, so the share story
// could only copy the heat at an exact moment (and found nothing at any other). This page asks every WebGL context
// to keep its last frame instead; Heatwave itself is untouched.
if (typeof HTMLCanvasElement !== 'undefined') {
  const getContext = HTMLCanvasElement.prototype.getContext as (this: HTMLCanvasElement, type: string, options?: Record<string, unknown>) => RenderingContext | null;
  (HTMLCanvasElement.prototype as unknown as { getContext: typeof getContext }).getContext = function keepFrames(this: HTMLCanvasElement, type: string, options?: Record<string, unknown>) {
    return getContext.call(this, type, type === 'webgl2' || type === 'webgl' ? { ...options, preserveDrawingBuffer: true } : options);
  };
}
import './HeatwaveStage.css';

/**
 * The React Bits Heatwave component, running as it was written: a web page inside the app (an Expo DOM component),
 * with Heatwave.jsx untouched. This file only stages it:
 *  - each new look mounts fresh Heatwaves over the last ones (fading in over them, background and all), so their
 *    own intro grows the arcs out of their sources;
 *  - a finger is the component's cursor (it heats and bends the arcs, a tap sends its click wave), and the same
 *    touches are reported to the app as tap / hold / pull-down;
 *  - `pulse` fires the component's click wave from the app, `shot` asks for the frame on screen as a picture;
 *  - `filmGrain` lays moving film grain over the page, past what the component's own grain (capped at 1) can do.
 *    With a low `dpr` in the look, the component draws at a coarse resolution that is scaled up with hard pixel
 *    edges (see HeatwaveStage.css), so its own grain comes out chunky too.
 */
type Frame = { left: number; top: number; width: number; height: number };
/**
 * One Heatwave on the page: the component's own props (anything left out is its default), plus where its box sits.
 * Heatwave sizes its arcs to its box, so a box smaller than the page, or off its edge, frames the heat: a fan
 * rising from the middle, a glow in a corner. The component's own `fade` melts the box's edges away.
 */
export type HeatwaveWave = Pick<HeatwaveProps, 'colors' | 'source' | 'tilt' | 'spacing' | 'spread' | 'stretch' | 'sharpness' | 'heat' | 'fill' | 'haze' | 'grain' | 'fade' | 'speed' | 'intro'> & {
  /** The box, as fractions of the page (it may run off the edges). The whole page when left out. */
  frame?: Frame;
};
/** A scene: the page colour, and the Heatwaves drawn over it (each on a transparent canvas). */
export type HeatwaveLook = { backgroundColor?: string; waves: readonly HeatwaveWave[] };

type Props = {
  look: HeatwaveLook;
  /** Changes when the look does. */
  lookKey: string;
  /** Behind everything; a look's own background wins. */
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
  /** Strength of the film grain over the page, 0 (none) to 1. */
  filmGrain?: number;
  /** The recap's share story: bump `storyRequest` to have it drawn over the heat on screen, handed to `onStory`. */
  story?: ShareStory;
  storyRequest?: number;
  onStory?: (image: string | null) => Promise<void>;
  dom?: DOMProps;
};

const SWAP_MS = 900;

export default function HeatwaveStage({ look, lookKey, backgroundColor, paused = false, pulse = 0, shot = 0, filmGrain = 0, story, storyRequest = 0, onStory, onHold, onTap, onPull, onShot }: Props) {
  // A tile of noise, made once: each pixel black or white at a random strength.
  const [noise, setNoise] = useState<string | null>(null);
  useEffect(() => {
    if (!filmGrain) return;
    const tile = document.createElement('canvas');
    tile.width = 160;
    tile.height = 160;
    const context = tile.getContext('2d');
    if (!context) return;
    const image = context.createImageData(160, 160);
    for (let at = 0; at < image.data.length; at += 4) {
      const value = Math.random();
      const shade = value > .5 ? 255 : 0;
      image.data[at] = shade; image.data[at + 1] = shade; image.data[at + 2] = shade;
      image.data[at + 3] = Math.round(Math.abs(value - .5) * 2 * 255);
    }
    context.putImageData(image, 0, 0);
    setNoise(tile.toDataURL('image/png'));
  }, [filmGrain]);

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

  const handlers = useRef({ onHold, onTap, onPull, onShot, onStory });
  handlers.current = { onHold, onTap, onPull, onShot, onStory };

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
        image = canvases[canvases.length - 1]?.toDataURL('image/png') ?? null;
      } catch { image = null; }
      void handlers.current.onShot?.(image);
    });
    return () => cancelAnimationFrame(frame);
  }, [shot]);

  // Development only: lets a browser test call the composer on this exact page.
  useEffect(() => { if (__DEV__) (window as unknown as { __drawShareStory?: typeof drawShareStory }).__drawShareStory = drawShareStory; }, []);
  // The share story, drawn from the newest layer's heat straight after Heatwave has drawn it (a WebGL canvas is
  // blank once the frame is presented), then the grid and type over it.
  const storyRef = useRef(story);
  storyRef.current = story;
  const drawn = useRef(storyRequest);
  useEffect(() => {
    if (storyRequest === drawn.current || !storyRef.current) return;
    drawn.current = storyRequest;
    let cancelled = false;
    const frame = requestAnimationFrame(() => {
      const layers = document.querySelectorAll('.heatwave-stage-layer');
      const top = layers[layers.length - 1];
      const canvases = top ? Array.from(top.querySelectorAll<HTMLCanvasElement>('canvas.heatwave-canvas')) : [];
      void drawShareStory(storyRef.current!, canvases)
        .then((image) => { if (!cancelled) void handlers.current.onStory?.(image); })
        .catch(() => { if (!cancelled) void handlers.current.onStory?.(null); });
    });
    return () => { cancelled = true; cancelAnimationFrame(frame); };
  }, [storyRequest]);

  return <div className="heatwave-stage" style={{ background: layers[0].look.backgroundColor ?? backgroundColor }}>
    {layers.map((layer) => <div key={layer.id} className="heatwave-stage-layer" style={{ background: layer.look.backgroundColor ?? backgroundColor }}>
      {layer.look.waves.map(({ frame, ...props }, at) => {
        const box = frame ?? { left: 0, top: 0, width: 1, height: 1 };
        return <div key={at} className="heatwave-stage-frame" style={{ left: `${box.left * 100}%`, top: `${box.top * 100}%`, width: `${box.width * 100}%`, height: `${box.height * 100}%` }}>
          <Heatwave {...props} backgroundColor="transparent" paused={paused} intro mouseInteraction clickWave />
        </div>;
      })}
    </div>)}
    {noise ? <div className="heatwave-stage-grain" style={{ backgroundImage: `url(${noise})`, opacity: filmGrain }} /> : null}
  </div>;
}
