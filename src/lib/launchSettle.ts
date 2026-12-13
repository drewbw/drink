import { useEffect, useRef } from 'react';

/**
 * The app's first screen says when it has everything it is going to show, so the boot curtain (components/BootScreen
 * LaunchCurtain) can lift on a finished screen: the greeting, a live event's card, the recap card, stayovers and
 * alerts already in place, instead of each arriving after the screen has been revealed.
 *
 * Anything on that screen that reads something before it can draw takes a hold as it mounts and lets go when its
 * first read has come back (with or without anything to show). Once the curtain has gone, holds are no-ops.
 */
const holds = new Set<object>();
const listeners = new Set<() => void>();
let open = true;
const nothing = () => undefined;

export function holdLaunch(): () => void {
  if (!open) return nothing;
  const hold = {};
  holds.add(hold);
  return () => { if (holds.delete(hold)) listeners.forEach((listener) => listener()); };
}
/** A hold for the component's life: call the returned function when its first read is in. Released on unmount too. */
export function useLaunchHold() {
  const release = useRef<(() => void) | null>(null);
  if (release.current === null) release.current = holdLaunch();
  useEffect(() => release.current!, []);
  return release.current;
}
export const launchSettled = () => holds.size === 0;
export function subscribeLaunch(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
/** The curtain is lifting: nothing holds it any more. */
export function closeLaunch() {
  open = false;
  holds.clear();
}
