import type { ComponentType } from 'react';

/** Types for the React Bits Heatwave component (Heatwave.jsx, kept exactly as published). */
export type HeatwaveProps = {
  colors?: readonly string[]; backgroundColor?: string; source?: 'bottom' | 'top' | 'left' | 'right' | 'center';
  tilt?: number; spacing?: number; spread?: number; stretch?: number; sharpness?: number; heat?: number; fill?: number; haze?: number;
  shimmer?: number; speed?: number; grain?: number; fade?: number; opacity?: number; intro?: boolean;
  mouseInteraction?: boolean; mouseStrength?: number; clickWave?: boolean; paused?: boolean; dpr?: number; className?: string;
};
declare const Heatwave: ComponentType<HeatwaveProps>;
export default Heatwave;
