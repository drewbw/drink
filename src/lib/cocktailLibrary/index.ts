import type { Cocktail } from '../cocktails';
import { AGAVE } from './agave';
import { AGAVE_MORE } from './agave2';
import { APERITIVO } from './aperitivo';
import { APERITIVO_MORE } from './aperitivo2';
import { BRANDY } from './brandy';
import { GIN } from './gin';
import { GIN_MORE } from './gin2';
import { LIQUEURS } from './liqueurs';
import { RUM } from './rum';
import { RUM_MORE } from './rum2';
import { VODKA } from './vodka';
import { VODKA_MORE } from './vodka2';
import { WHISKEY } from './whiskey';
import { WHISKEY_MORE } from './whiskey2';
import { ZERO_PROOF } from './zero';

/** The wider recipe library, by family. The original core list lives in cocktails.ts. */
export const LIBRARY: Cocktail[] = [
  ...GIN, ...GIN_MORE, ...VODKA, ...VODKA_MORE, ...RUM, ...RUM_MORE, ...WHISKEY, ...WHISKEY_MORE, ...BRANDY,
  ...AGAVE, ...AGAVE_MORE, ...APERITIVO, ...APERITIVO_MORE, ...LIQUEURS, ...ZERO_PROOF,
];
