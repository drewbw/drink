import type { Cocktail } from '../cocktails';
import { AGAVE } from './agave';
import { APERITIVO } from './aperitivo';
import { GIN } from './gin';
import { RUM } from './rum';
import { VODKA } from './vodka';
import { WHISKEY } from './whiskey';

/** The wider recipe library, by family. The original core list lives in cocktails.ts. */
export const LIBRARY: Cocktail[] = [...GIN, ...VODKA, ...RUM, ...WHISKEY, ...AGAVE, ...APERITIVO];
