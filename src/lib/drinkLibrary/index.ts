import type { Cocktail } from '../cocktails';
import { COFFEE } from './coffee';
import { TEA } from './tea';
import { SMOOTHIES } from './smoothies';
import { SHAKES } from './shakes';
import { JUICES } from './juices';
import { REFRESHERS } from './refreshers';

/** Coffee, tea, smoothies, shakes, juices and refreshers, generated from carefully written base recipes. */
export const DRINKS: Cocktail[] = [...COFFEE, ...TEA, ...SMOOTHIES, ...SHAKES, ...JUICES, ...REFRESHERS];
