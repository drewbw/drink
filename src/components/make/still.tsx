import { createElement, type ComponentType } from 'react';

/**
 * The make stage draws every step as a still. These stand in for Reanimated's hooks and animated components, so the
 * whole stage (tools, pours, effects and the glass being made) is worked out once, in ordinary code, when a step is
 * shown, and handed to react-native-svg as plain props.
 *
 * Nothing on the stage runs on the UI thread any more: there are no worklets to fail there (which took the whole app
 * down rather than just the drawing), no per-frame work, and a problem in a drawing is an ordinary render error that
 * SafeMakeStage catches. The drawing code itself is unchanged: it was already written as pure functions of a clock.
 */

/** A value the drawing reads through `.value`, as it would a shared value. */
export type SharedValue<T> = { readonly value: T };

export function useStillValue<T>(make: () => T): SharedValue<T> {
  return { value: make() };
}

export function useStillProps<T>(make: () => T): T {
  return make();
}

type Drawn = { matrix?: number[] } & Record<string, unknown>;

/**
 * A drawing element that takes the props it would have been animated with. A group's `matrix` (a native-only prop
 * when animated) is passed as an ordinary transform: react-native-svg reads six numbers as [a, b, c, d, e, f].
 */
export function stillComponent<P extends object>(Component: ComponentType<P>) {
  return function Still(props: P & { animatedProps?: object }) {
    const { animatedProps, ...rest } = props;
    if (!animatedProps) return createElement(Component, rest as unknown as P);
    const { matrix, ...drawn } = animatedProps as Drawn;
    return createElement(Component, { ...rest, ...drawn, ...(matrix ? { transform: matrix } : null) } as unknown as P);
  };
}
