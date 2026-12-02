import type { GlassShape } from '../components/DrinkArtwork';
import { MY_BAR_ITEMS } from './myBar';
import { LIBRARY } from './cocktailLibrary';
import { DRINKS } from './drinkLibrary';

/**
 * The cocktail library for Mix: well-known classics with specs a home bar can follow. Ingredients point at bar
 * items (with stand-ins where one works just as well); a null key is something every kitchen has (ice, salt, hot
 * water). Optional ingredients never stop a cocktail from being "ready".
 */
export type Ingredient = { key: string | null; alt?: string[]; name: string; amount: string; optional?: boolean };
export type Flavour = { sweet: number; sour: number; bitter: number; boozy: number; fresh: number };
/** What kind of drink: Mix covers cocktails and everything else you'd make at home. */
export type DrinkCategory = 'cocktail' | 'coffee' | 'tea' | 'smoothie' | 'shake' | 'juice' | 'refresher';
export const DRINK_CATEGORIES: { key: DrinkCategory; label: string }[] = [
  { key: 'cocktail', label: 'Cocktails' }, { key: 'coffee', label: 'Coffee' }, { key: 'tea', label: 'Tea' }, { key: 'smoothie', label: 'Smoothies' },
  { key: 'shake', label: 'Shakes' }, { key: 'juice', label: 'Juices' }, { key: 'refresher', label: 'Refreshers' },
];
/** How the drink looks in the glass, beyond its colour: layers, foam, toppings, a straw. */
export type DrinkLook = {
  /** A layer floated on top (espresso on an iced latte) or settled at the bottom (syrup, condensed milk). */
  float?: string; sink?: string;
  /** Milk foam, a thick cappuccino cap, a smoothie froth, or whipped coffee. */
  foam?: 'milk' | 'thick' | 'froth' | 'whipped-coffee';
  whip?: boolean; drizzle?: string; sprinkles?: boolean; marshmallows?: boolean;
  straw?: string; scoop?: string; pearls?: boolean; tag?: string;
  art?: 'heart' | 'rosetta' | 'dot';
  opaque?: boolean;
};
export type Cocktail = {
  key: string;
  name: string;
  /** Two words for the card: how it tastes. */
  taste: string;
  description: string;
  shape: GlassShape;
  glass: string;
  liquid: string;
  /** 1 Easy (built in the glass), 2 Medium (shaken, stirred or muddled), 3 Advanced (extra technique). */
  difficulty: 1 | 2 | 3;
  minutes: number;
  strength: 'Light' | 'Medium' | 'Strong';
  flavour: Flavour;
  ingredients: Ingredient[];
  method: string[];
  garnish?: string;
  /** Cocktail unless set. */
  category?: DrinkCategory;
  look?: DrinkLook;
  /** Variants (oat milk, caramel, protein...) point at their base drink, and say what's different in a few words. */
  variantOf?: string;
  variant?: string;
};
export const categoryOf = (cocktail: Cocktail): DrinkCategory => cocktail.category ?? 'cocktail';

const ice = (amount = 'Plenty'): Ingredient => ({ key: null, name: 'Ice', amount });

/** The original core list. The wider library (hundreds more, by family) lives in ./cocktailLibrary. */
const CORE: Cocktail[] = [
  { key: 'margarita', name: 'Margarita', taste: 'Bright · Tart', description: 'Tequila, orange liqueur and fresh lime, shaken hard and served with a salted rim.',
    shape: 'coupe', glass: 'Coupe', liquid: '#DEDFA1', difficulty: 2, minutes: 3, strength: 'Strong', flavour: { sweet: 2, sour: 4, bitter: 0, boozy: 3, fresh: 3 },
    ingredients: [{ key: 'tequila', name: 'Tequila', amount: '50 ml' }, { key: 'triple-sec', name: 'Triple sec', amount: '25 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '25 ml' }, { key: null, name: 'Salt', amount: 'For the rim', optional: true }, ice('For shaking')],
    method: ['Run a lime wedge around half the rim of a chilled coupe and dip it in salt.', 'Add 50 ml tequila, 25 ml triple sec and 25 ml fresh lime juice to a shaker.', 'Fill the shaker with ice and shake hard for 12 seconds.', 'Strain into the coupe.'], garnish: 'Lime wheel' },
  { key: 'mojito', name: 'Mojito', taste: 'Minty · Bright', description: 'White rum, lime and mint, lightly muddled and lengthened with soda. Summer in a glass.',
    shape: 'highball', glass: 'Highball', liquid: '#D8E6B7', difficulty: 2, minutes: 4, strength: 'Medium', flavour: { sweet: 2, sour: 3, bitter: 0, boozy: 2, fresh: 5 },
    ingredients: [{ key: 'white-rum', name: 'White rum', amount: '45 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '25 ml' }, { key: 'simple-syrup', name: 'Sugar syrup', amount: '15 ml' }, { key: 'mint', name: 'Mint leaves', amount: '8 leaves' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water', amount: '100 ml' }, ice('Crushed')],
    method: ['Put 8 mint leaves, 15 ml sugar syrup and 25 ml fresh lime juice in a highball glass.', 'Press the mint gently with a muddler 3 or 4 times, just to release the oils.', 'Add 45 ml white rum and fill the glass with crushed ice.', 'Top with 100 ml soda water and stir up from the bottom for 10 seconds.'], garnish: 'Mint sprig' },
  { key: 'daiquiri', name: 'Daiquiri', taste: 'Crisp · Tart', description: 'Rum, lime and sugar in perfect balance. Three ingredients, nowhere to hide.',
    shape: 'coupe', glass: 'Coupe', liquid: '#E4E6B4', difficulty: 2, minutes: 3, strength: 'Strong', flavour: { sweet: 2, sour: 4, bitter: 0, boozy: 3, fresh: 3 },
    ingredients: [{ key: 'white-rum', name: 'White rum', amount: '60 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '25 ml' }, { key: 'simple-syrup', name: 'Sugar syrup', amount: '15 ml' }, ice('For shaking')],
    method: ['Add 60 ml white rum, 25 ml fresh lime juice and 15 ml sugar syrup to a shaker.', 'Fill the shaker with ice and shake hard for 12 seconds.', 'Fine strain into a chilled coupe.'], garnish: 'Lime wheel' },
  { key: 'old-fashioned', name: 'Old Fashioned', taste: 'Rich · Spirit-forward', description: 'Whiskey, a touch of sugar and bitters, stirred slowly over ice. The original cocktail.',
    shape: 'rocks', glass: 'Rocks', liquid: '#C47A32', difficulty: 1, minutes: 3, strength: 'Strong', flavour: { sweet: 2, sour: 0, bitter: 2, boozy: 5, fresh: 0 },
    ingredients: [{ key: 'bourbon', alt: ['whiskey'], name: 'Bourbon', amount: '60 ml' }, { key: 'simple-syrup', name: 'Sugar syrup', amount: '1 tsp' }, { key: 'bitters', name: 'Bitters', amount: '2 dashes' }, { key: 'orange', name: 'Orange peel', amount: '1 strip', optional: true }, ice('1 large cube')],
    method: ['Add 60 ml bourbon, 1 tsp sugar syrup and 2 dashes of bitters to a rocks glass.', 'Add one large ice cube and stir for 30 seconds.', 'Twist 1 strip of orange peel over the glass to release the oils, then drop it in.'], garnish: 'Orange peel' },
  { key: 'negroni', name: 'Negroni', taste: 'Bitter · Bold', description: 'Equal parts gin, Campari and sweet vermouth. Bittersweet, bold and very Italian.',
    shape: 'rocks', glass: 'Rocks', liquid: '#CE5A29', difficulty: 1, minutes: 2, strength: 'Strong', flavour: { sweet: 2, sour: 0, bitter: 5, boozy: 4, fresh: 1 },
    ingredients: [{ key: 'gin', name: 'Gin', amount: '30 ml' }, { key: 'campari', name: 'Campari', amount: '30 ml' }, { key: 'sweet-vermouth', name: 'Sweet vermouth', amount: '30 ml' }, { key: 'orange', name: 'Orange peel', amount: '1 strip', optional: true }, ice()],
    method: ['Fill a rocks glass with ice.', 'Add 30 ml gin, 30 ml Campari and 30 ml sweet vermouth.', 'Stir for 20 seconds until well chilled.', 'Twist 1 strip of orange peel over the glass and drop it in.'], garnish: 'Orange peel' },
  { key: 'aperol-spritz', name: 'Aperol Spritz', taste: 'Bittersweet · Bubbly', description: 'Aperol, prosecco and a splash of soda. The golden-hour drink.',
    shape: 'wine', glass: 'Wine glass', liquid: '#EF9639', difficulty: 1, minutes: 1, strength: 'Light', flavour: { sweet: 3, sour: 1, bitter: 3, boozy: 1, fresh: 4 },
    ingredients: [{ key: 'prosecco', alt: ['champagne'], name: 'Prosecco', amount: '90 ml' }, { key: 'aperol', name: 'Aperol', amount: '60 ml' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water', amount: '30 ml' }, { key: 'orange', name: 'Orange slice', amount: '1 slice', optional: true }, ice()],
    method: ['Fill a wine glass with ice.', 'Pour in 90 ml prosecco, then 60 ml Aperol, then 30 ml soda water.', 'Give it one gentle stir and add 1 orange slice.'], garnish: 'Orange slice' },
  { key: 'espresso-martini', name: 'Espresso Martini', taste: 'Coffee · Smooth', description: 'Vodka, coffee liqueur and fresh espresso, shaken until silky with a crema on top.',
    shape: 'coupe', glass: 'Coupe', liquid: '#5A3826', difficulty: 2, minutes: 4, strength: 'Medium', flavour: { sweet: 3, sour: 0, bitter: 2, boozy: 3, fresh: 0 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '50 ml' }, { key: 'coffee-liqueur', name: 'Coffee liqueur', amount: '25 ml' }, { key: 'espresso', name: 'Fresh espresso', amount: '30 ml' }, { key: 'simple-syrup', name: 'Sugar syrup', amount: '10 ml', optional: true }, ice('For shaking')],
    method: ['Add 50 ml vodka, 25 ml coffee liqueur and 30 ml fresh espresso to a shaker, plus 10 ml sugar syrup if you like it sweeter.', 'Fill the shaker with ice and shake very hard for 15 seconds to build a foam.', 'Fine strain into a chilled coupe.'], garnish: 'Three coffee beans' },
  { key: 'moscow-mule', name: 'Moscow Mule', taste: 'Spicy · Zesty', description: 'Vodka and lime under a big pour of ginger beer. Cold, spicy and easy.',
    shape: 'mug', glass: 'Mug', liquid: '#D8AF67', difficulty: 1, minutes: 2, strength: 'Medium', flavour: { sweet: 2, sour: 2, bitter: 0, boozy: 2, fresh: 4 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '50 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '15 ml' }, { key: 'ginger-beer', alt: ['ginger-ale'], name: 'Ginger beer', amount: '120 ml' }, ice()],
    method: ['Fill a mug with ice.', 'Add 50 ml vodka and 15 ml fresh lime juice.', 'Top with 120 ml ginger beer and stir gently once.'], garnish: 'Lime wedge' },
  { key: 'dark-and-stormy', name: 'Dark ’n’ Stormy', taste: 'Spicy · Deep', description: 'Dark rum floated over ginger beer, with a squeeze of lime.',
    shape: 'highball', glass: 'Highball', liquid: '#B98745', difficulty: 1, minutes: 1, strength: 'Medium', flavour: { sweet: 3, sour: 1, bitter: 0, boozy: 3, fresh: 3 },
    ingredients: [{ key: 'dark-rum', alt: ['spiced-rum'], name: 'Dark rum', amount: '60 ml' }, { key: 'ginger-beer', alt: ['ginger-ale'], name: 'Ginger beer', amount: '100 ml' }, { key: 'lime', name: 'Lime', amount: '1 wedge', optional: true }, ice()],
    method: ['Fill a highball glass with ice.', 'Pour in 100 ml ginger beer.', 'Slowly pour 60 ml dark rum over the back of a spoon so it floats on the ginger beer.', 'Squeeze in 1 lime wedge.'], garnish: 'Lime wedge' },
  { key: 'gin-and-tonic', name: 'Gin & Tonic', taste: 'Crisp · Botanical', description: 'Good gin, good tonic, lots of ice. Simple, and always right.',
    shape: 'highball', glass: 'Highball', liquid: '#E8EFEA', difficulty: 1, minutes: 1, strength: 'Light', flavour: { sweet: 1, sour: 1, bitter: 2, boozy: 2, fresh: 5 },
    ingredients: [{ key: 'gin', name: 'Gin', amount: '50 ml' }, { key: 'tonic-water', name: 'Tonic water', amount: '150 ml' }, { key: 'lime', alt: ['lemon'], name: 'Lime', amount: '1 wedge', optional: true }, ice()],
    method: ['Fill a highball glass right to the brim with ice.', 'Add 50 ml gin.', 'Pour 150 ml tonic water down a bar spoon to keep the bubbles.', 'Squeeze in 1 lime wedge and drop it in.'], garnish: 'Lime wedge' },
  { key: 'cosmopolitan', name: 'Cosmopolitan', taste: 'Tart · Fruity', description: 'Vodka, orange liqueur, cranberry and lime. Pink, sharp and very ’90s.',
    shape: 'coupe', glass: 'Coupe', liquid: '#D7818D', difficulty: 2, minutes: 3, strength: 'Medium', flavour: { sweet: 3, sour: 3, bitter: 0, boozy: 3, fresh: 2 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '40 ml' }, { key: 'triple-sec', name: 'Triple sec', amount: '15 ml' }, { key: 'cranberry-juice', name: 'Cranberry juice', amount: '30 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '15 ml' }, ice('For shaking')],
    method: ['Add 40 ml vodka, 15 ml triple sec, 30 ml cranberry juice and 15 ml fresh lime juice to a shaker.', 'Fill the shaker with ice and shake hard for 12 seconds.', 'Strain into a chilled coupe.'], garnish: 'Orange twist' },
  { key: 'whiskey-sour', name: 'Whiskey Sour', taste: 'Tart · Silky', description: 'Whiskey, lemon and sugar, shaken with egg white for a soft, foamy top.',
    shape: 'rocks', glass: 'Rocks', liquid: '#E6C169', difficulty: 3, minutes: 5, strength: 'Medium', flavour: { sweet: 3, sour: 4, bitter: 1, boozy: 3, fresh: 1 },
    ingredients: [{ key: 'bourbon', alt: ['whiskey', 'scotch'], name: 'Bourbon', amount: '60 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '30 ml' }, { key: 'simple-syrup', name: 'Sugar syrup', amount: '20 ml' }, { key: 'eggs', name: 'Egg white', amount: '1', optional: true }, { key: 'bitters', name: 'Bitters', amount: '1 dash', optional: true }, ice()],
    method: ['Add 60 ml bourbon, 30 ml fresh lemon juice, 20 ml sugar syrup and 1 egg white (if using) to a shaker.', 'Dry shake without ice for 10 seconds to whip the egg white.', 'Fill the shaker with ice and shake hard for 12 seconds.', 'Strain into a rocks glass over fresh ice.', 'Dot the foam with 1 dash of bitters.'], garnish: 'Lemon peel' },
  { key: 'tom-collins', name: 'Tom Collins', taste: 'Lemony · Fizzy', description: 'Gin lemonade for grown-ups: gin, lemon and sugar, topped with soda.',
    shape: 'highball', glass: 'Highball', liquid: '#F1EDC8', difficulty: 2, minutes: 3, strength: 'Light', flavour: { sweet: 2, sour: 3, bitter: 0, boozy: 2, fresh: 5 },
    ingredients: [{ key: 'gin', name: 'Gin', amount: '50 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '25 ml' }, { key: 'simple-syrup', name: 'Sugar syrup', amount: '15 ml' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water', amount: '100 ml' }, ice()],
    method: ['Add 50 ml gin, 25 ml fresh lemon juice and 15 ml sugar syrup to a shaker.', 'Fill the shaker with ice and shake for 10 seconds.', 'Strain into a highball glass filled with ice.', 'Top with 100 ml soda water and stir once.'], garnish: 'Lemon wheel' },
  { key: 'paloma', name: 'Paloma', taste: 'Bright · Tangy', description: 'Mexico’s favourite: tequila and lime with grapefruit soda and a pinch of salt.',
    shape: 'highball', glass: 'Highball', liquid: '#F2B7A6', difficulty: 1, minutes: 2, strength: 'Medium', flavour: { sweet: 2, sour: 3, bitter: 1, boozy: 2, fresh: 5 },
    ingredients: [{ key: 'tequila', name: 'Tequila', amount: '50 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '15 ml' }, { key: 'grapefruit-soda', alt: ['grapefruit-juice'], name: 'Grapefruit soda', amount: '120 ml' }, { key: null, name: 'Salt', amount: 'A pinch', optional: true }, ice()],
    method: ['Fill a highball glass with ice.', 'Add 50 ml tequila, 15 ml fresh lime juice and a pinch of salt.', 'Top with 120 ml grapefruit soda and stir gently once.'], garnish: 'Grapefruit wedge' },
  { key: 'pina-colada', name: 'Piña Colada', taste: 'Creamy · Tropical', description: 'Rum, pineapple and coconut, shaken (or blended) until frothy. Holiday mode.',
    shape: 'highball', glass: 'Highball', liquid: '#F3E6B8', difficulty: 2, minutes: 4, strength: 'Medium', flavour: { sweet: 5, sour: 1, bitter: 0, boozy: 2, fresh: 2 },
    ingredients: [{ key: 'white-rum', alt: ['dark-rum', 'spiced-rum'], name: 'White rum', amount: '50 ml' }, { key: 'pineapple-juice', name: 'Pineapple juice', amount: '90 ml' }, { key: 'coconut-cream', name: 'Coconut cream', amount: '30 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '10 ml', optional: true }, ice()],
    method: ['Add 50 ml white rum, 90 ml pineapple juice and 30 ml coconut cream to a shaker, plus 10 ml fresh lime juice if you like it sharper.', 'Fill the shaker with ice and shake hard for 15 seconds until frothy, or blend with a cup of ice for a frozen one.', 'Pour into a highball glass filled with ice.'], garnish: 'Pineapple wedge' },
  { key: 'manhattan', name: 'Manhattan', taste: 'Rich · Velvety', description: 'Whiskey and sweet vermouth with bitters, stirred cold and served up.',
    shape: 'coupe', glass: 'Coupe', liquid: '#9C4A2A', difficulty: 2, minutes: 3, strength: 'Strong', flavour: { sweet: 3, sour: 0, bitter: 2, boozy: 5, fresh: 0 },
    ingredients: [{ key: 'bourbon', alt: ['whiskey'], name: 'Bourbon', amount: '50 ml' }, { key: 'sweet-vermouth', name: 'Sweet vermouth', amount: '20 ml' }, { key: 'bitters', name: 'Bitters', amount: '2 dashes' }, ice('For stirring')],
    method: ['Add 50 ml bourbon, 20 ml sweet vermouth and 2 dashes of bitters to a mixing glass or jug.', 'Fill it with ice and stir for 30 seconds.', 'Strain into a chilled coupe.'], garnish: 'Cocktail cherry' },
  { key: 'dry-martini', name: 'Dry Martini', taste: 'Dry · Clean', description: 'Ice-cold gin with a whisper of dry vermouth. The most elegant drink there is.',
    shape: 'coupe', glass: 'Coupe', liquid: '#EEF0E6', difficulty: 2, minutes: 3, strength: 'Strong', flavour: { sweet: 0, sour: 0, bitter: 1, boozy: 5, fresh: 2 },
    ingredients: [{ key: 'gin', alt: ['vodka'], name: 'Gin', amount: '60 ml' }, { key: 'dry-vermouth', name: 'Dry vermouth', amount: '10 ml' }, ice('For stirring')],
    method: ['Put a coupe in the freezer for 10 minutes.', 'Add 60 ml gin and 10 ml dry vermouth to a mixing glass or jug.', 'Fill it with ice and stir for 30 seconds until very cold.', 'Strain into the frozen coupe.'], garnish: 'Lemon twist or an olive' },
  { key: 'french-75', name: 'French 75', taste: 'Bubbly · Lemony', description: 'A gin sour topped with champagne. Celebratory and dangerously easy.',
    shape: 'wine', glass: 'Flute or wine glass', liquid: '#F0E3A8', difficulty: 2, minutes: 3, strength: 'Medium', flavour: { sweet: 2, sour: 3, bitter: 0, boozy: 3, fresh: 4 },
    ingredients: [{ key: 'gin', name: 'Gin', amount: '30 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '15 ml' }, { key: 'simple-syrup', name: 'Sugar syrup', amount: '10 ml' }, { key: 'champagne', alt: ['prosecco'], name: 'Champagne', amount: '60 ml' }, { key: null, name: 'Ice', amount: 'For shaking' }],
    method: ['Add 30 ml gin, 15 ml fresh lemon juice and 10 ml sugar syrup to a shaker.', 'Fill the shaker with ice and shake for 10 seconds.', 'Strain into a chilled flute.', 'Top with 60 ml champagne.'], garnish: 'Lemon twist' },
  { key: 'caipirinha', name: 'Caipirinha', taste: 'Zesty · Raw', description: 'Brazil’s national drink: cachaça muddled with fresh lime and sugar.',
    shape: 'rocks', glass: 'Rocks', liquid: '#DCE7A8', difficulty: 2, minutes: 3, strength: 'Strong', flavour: { sweet: 3, sour: 4, bitter: 0, boozy: 4, fresh: 3 },
    ingredients: [{ key: 'cachaca', name: 'Cachaça', amount: '50 ml' }, { key: 'lime', name: 'Lime', amount: '4 wedges' }, { key: 'simple-syrup', name: 'Sugar syrup', amount: '20 ml' }, ice('Crushed')],
    method: ['Cut half a lime into 4 wedges and put them in a rocks glass with 20 ml sugar syrup.', 'Muddle firmly for 10 seconds to press out the juice.', 'Fill the glass with crushed ice and add 50 ml cachaça.', 'Stir for 10 seconds, then pack in more crushed ice.'] },
  { key: 'cuba-libre', name: 'Cuba Libre', taste: 'Sweet · Zesty', description: 'Rum and cola, saved by a good squeeze of fresh lime.',
    shape: 'highball', glass: 'Highball', liquid: '#5B3A2A', difficulty: 1, minutes: 1, strength: 'Medium', flavour: { sweet: 4, sour: 1, bitter: 0, boozy: 2, fresh: 3 },
    ingredients: [{ key: 'white-rum', alt: ['dark-rum', 'spiced-rum'], name: 'Rum', amount: '50 ml' }, { key: 'coke', alt: ['diet-coke'], name: 'Coke', amount: '120 ml' }, { key: 'lime', name: 'Lime', amount: '1 wedge', optional: true }, ice()],
    method: ['Fill a highball glass with ice.', 'Squeeze 1 lime wedge over the ice and drop it in.', 'Add 50 ml rum, then top with 120 ml coke and stir gently once.'], garnish: 'Lime wedge' },
  { key: 'screwdriver', name: 'Screwdriver', taste: 'Juicy · Easy', description: 'Vodka and orange juice. Breakfast of nobody, brunch of champions.',
    shape: 'highball', glass: 'Highball', liquid: '#F2A83F', difficulty: 1, minutes: 1, strength: 'Light', flavour: { sweet: 3, sour: 2, bitter: 0, boozy: 2, fresh: 4 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '50 ml' }, { key: 'orange-juice', name: 'Orange juice', amount: '120 ml' }, ice()],
    method: ['Fill a highball glass with ice.', 'Add 50 ml vodka, then top with 120 ml orange juice.', 'Stir for 5 seconds.'], garnish: 'Orange slice' },
  { key: 'sea-breeze', name: 'Sea Breeze', taste: 'Tart · Refreshing', description: 'Vodka with cranberry and grapefruit. Light, tart and pink.',
    shape: 'highball', glass: 'Highball', liquid: '#DC8F98', difficulty: 1, minutes: 1, strength: 'Light', flavour: { sweet: 2, sour: 3, bitter: 1, boozy: 2, fresh: 4 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '40 ml' }, { key: 'cranberry-juice', name: 'Cranberry juice', amount: '120 ml' }, { key: 'grapefruit-juice', name: 'Grapefruit juice', amount: '30 ml' }, ice()],
    method: ['Fill a highball glass with ice.', 'Add 40 ml vodka, 120 ml cranberry juice and 30 ml grapefruit juice.', 'Stir for 5 seconds.'], garnish: 'Lime wedge' },
  { key: 'tequila-sunrise', name: 'Tequila Sunrise', taste: 'Fruity · Sunny', description: 'Tequila and orange juice with grenadine sinking through it like a sunrise.',
    shape: 'highball', glass: 'Highball', liquid: '#EF9639', difficulty: 1, minutes: 2, strength: 'Medium', flavour: { sweet: 4, sour: 1, bitter: 0, boozy: 2, fresh: 3 },
    ingredients: [{ key: 'tequila', name: 'Tequila', amount: '45 ml' }, { key: 'orange-juice', name: 'Orange juice', amount: '90 ml' }, { key: 'grenadine', name: 'Grenadine', amount: '15 ml' }, ice()],
    method: ['Fill a highball glass with ice.', 'Add 45 ml tequila and 90 ml orange juice and stir.', 'Slowly pour 15 ml grenadine down the side of the glass so it sinks. Don’t stir.'], garnish: 'Orange slice' },
  { key: 'white-russian', name: 'White Russian', taste: 'Creamy · Coffee', description: 'Vodka and coffee liqueur, softened with a float of cream.',
    shape: 'rocks', glass: 'Rocks', liquid: '#D9C09A', difficulty: 1, minutes: 2, strength: 'Medium', flavour: { sweet: 4, sour: 0, bitter: 1, boozy: 3, fresh: 0 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '50 ml' }, { key: 'coffee-liqueur', name: 'Coffee liqueur', amount: '20 ml' }, { key: 'cream', alt: ['milk'], name: 'Cream', amount: '30 ml' }, ice()],
    method: ['Fill a rocks glass with ice.', 'Add 50 ml vodka and 20 ml coffee liqueur and stir for 5 seconds.', 'Pour 30 ml cream slowly over the back of a spoon so it floats on the drink.'] },
  { key: 'black-russian', name: 'Black Russian', taste: 'Coffee · Bold', description: 'Vodka and coffee liqueur on ice. Two ingredients, one mood.',
    shape: 'rocks', glass: 'Rocks', liquid: '#3A2418', difficulty: 1, minutes: 1, strength: 'Strong', flavour: { sweet: 3, sour: 0, bitter: 1, boozy: 4, fresh: 0 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '50 ml' }, { key: 'coffee-liqueur', name: 'Coffee liqueur', amount: '20 ml' }, ice()],
    method: ['Fill a rocks glass with ice.', 'Add 50 ml vodka and 20 ml coffee liqueur.', 'Stir for 10 seconds.'] },
  { key: 'amaretto-sour', name: 'Amaretto Sour', taste: 'Nutty · Tart', description: 'Sweet almond liqueur sharpened with lemon, with an optional silky foam.',
    shape: 'rocks', glass: 'Rocks', liquid: '#E6B45C', difficulty: 2, minutes: 4, strength: 'Light', flavour: { sweet: 4, sour: 3, bitter: 0, boozy: 2, fresh: 1 },
    ingredients: [{ key: 'amaretto', name: 'Amaretto', amount: '50 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '25 ml' }, { key: 'simple-syrup', name: 'Sugar syrup', amount: '5 ml', optional: true }, { key: 'eggs', name: 'Egg white', amount: '1', optional: true }, ice()],
    method: ['Add 50 ml amaretto and 25 ml fresh lemon juice to a shaker, plus 5 ml sugar syrup and 1 egg white if using.', 'If you added egg white, dry shake without ice for 10 seconds.', 'Fill the shaker with ice and shake hard for 12 seconds.', 'Strain into a rocks glass over fresh ice.'], garnish: 'Lemon peel' },
  { key: 'hugo', name: 'Hugo Spritz', taste: 'Floral · Bubbly', description: 'Elderflower, prosecco, mint and lime. The spritz for people who don’t like bitter.',
    shape: 'wine', glass: 'Wine glass', liquid: '#E8EDC0', difficulty: 1, minutes: 2, strength: 'Light', flavour: { sweet: 3, sour: 1, bitter: 0, boozy: 1, fresh: 5 },
    ingredients: [{ key: 'elderflower-liqueur', name: 'Elderflower liqueur', amount: '20 ml' }, { key: 'prosecco', alt: ['champagne'], name: 'Prosecco', amount: '90 ml' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water', amount: '30 ml' }, { key: 'mint', name: 'Mint', amount: '6 leaves', optional: true }, { key: 'lime', name: 'Lime', amount: '1 wedge', optional: true }, ice()],
    method: ['Clap 6 mint leaves between your hands and drop them into a wine glass.', 'Fill the glass with ice.', 'Add 20 ml elderflower liqueur, 90 ml prosecco and 30 ml soda water.', 'Squeeze in 1 lime wedge and stir gently once.'], garnish: 'Mint sprig' },
  { key: 'americano', name: 'Americano', taste: 'Bittersweet · Fizzy', description: 'Campari and sweet vermouth lengthened with soda. A lighter Negroni.',
    shape: 'highball', glass: 'Highball', liquid: '#CA4A39', difficulty: 1, minutes: 1, strength: 'Light', flavour: { sweet: 2, sour: 0, bitter: 4, boozy: 1, fresh: 3 },
    ingredients: [{ key: 'campari', name: 'Campari', amount: '30 ml' }, { key: 'sweet-vermouth', name: 'Sweet vermouth', amount: '30 ml' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water', amount: '120 ml' }, ice()],
    method: ['Fill a highball glass with ice.', 'Add 30 ml Campari and 30 ml sweet vermouth.', 'Top with 120 ml soda water and stir gently once.'], garnish: 'Orange slice' },
  { key: 'boulevardier', name: 'Boulevardier', taste: 'Bitter · Warm', description: 'A Negroni made with bourbon instead of gin. Rounder, warmer, deeper.',
    shape: 'rocks', glass: 'Rocks', liquid: '#A8432A', difficulty: 1, minutes: 2, strength: 'Strong', flavour: { sweet: 2, sour: 0, bitter: 4, boozy: 4, fresh: 0 },
    ingredients: [{ key: 'bourbon', alt: ['whiskey'], name: 'Bourbon', amount: '40 ml' }, { key: 'campari', name: 'Campari', amount: '30 ml' }, { key: 'sweet-vermouth', name: 'Sweet vermouth', amount: '30 ml' }, ice()],
    method: ['Add 40 ml bourbon, 30 ml Campari and 30 ml sweet vermouth to a mixing glass or jug.', 'Fill it with ice and stir for 25 seconds.', 'Strain into a rocks glass over one large ice cube.'], garnish: 'Orange peel' },
  { key: 'gimlet', name: 'Gimlet', taste: 'Sharp · Clean', description: 'Gin and lime cordial, shaken cold. Old-school and pin-sharp.',
    shape: 'coupe', glass: 'Coupe', liquid: '#DCE7A8', difficulty: 2, minutes: 2, strength: 'Strong', flavour: { sweet: 2, sour: 3, bitter: 0, boozy: 4, fresh: 3 },
    ingredients: [{ key: 'gin', name: 'Gin', amount: '60 ml' }, { key: 'lime-cordial', name: 'Lime cordial', amount: '15 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '10 ml', optional: true }, ice('For shaking')],
    method: ['Add 60 ml gin and 15 ml lime cordial to a shaker, plus 10 ml fresh lime juice for extra snap.', 'Fill the shaker with ice and shake hard for 12 seconds.', 'Strain into a chilled coupe.'], garnish: 'Lime wheel' },
  { key: 'sidecar', name: 'Sidecar', taste: 'Warm · Citrus', description: 'Brandy, orange liqueur and lemon. A 1920s Paris classic.',
    shape: 'coupe', glass: 'Coupe', liquid: '#E2A85A', difficulty: 2, minutes: 3, strength: 'Strong', flavour: { sweet: 2, sour: 3, bitter: 0, boozy: 4, fresh: 1 },
    ingredients: [{ key: 'brandy', name: 'Brandy', amount: '50 ml' }, { key: 'triple-sec', name: 'Triple sec', amount: '20 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '20 ml' }, ice('For shaking')],
    method: ['Add 50 ml brandy, 20 ml triple sec and 20 ml fresh lemon juice to a shaker.', 'Fill the shaker with ice and shake hard for 12 seconds.', 'Strain into a chilled coupe, with a sugared rim if you like.'], garnish: 'Orange twist' },
  { key: 'long-island', name: 'Long Island Iced Tea', taste: 'Boozy · Sweet', description: 'Five spirits, lemon and a splash of cola. Tastes like iced tea, isn’t.',
    shape: 'highball', glass: 'Highball', liquid: '#B27A4A', difficulty: 2, minutes: 4, strength: 'Strong', flavour: { sweet: 3, sour: 2, bitter: 0, boozy: 5, fresh: 2 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '15 ml' }, { key: 'gin', name: 'Gin', amount: '15 ml' }, { key: 'white-rum', name: 'White rum', amount: '15 ml' }, { key: 'tequila', name: 'Tequila', amount: '15 ml' }, { key: 'triple-sec', name: 'Triple sec', amount: '15 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '25 ml' }, { key: 'simple-syrup', name: 'Sugar syrup', amount: '15 ml' }, { key: 'coke', alt: ['diet-coke'], name: 'Coke', amount: '30 ml' }, ice()],
    method: ['Add 15 ml vodka, 15 ml gin, 15 ml white rum, 15 ml tequila and 15 ml triple sec to a shaker.', 'Add 25 ml fresh lemon juice and 15 ml sugar syrup.', 'Fill the shaker with ice and shake for 10 seconds.', 'Strain into a highball glass filled with fresh ice.', 'Top with 30 ml coke.'], garnish: 'Lemon wedge' },
  { key: 'irish-coffee', name: 'Irish Coffee', taste: 'Warm · Creamy', description: 'Hot coffee and whiskey, sweetened and crowned with lightly whipped cream.',
    shape: 'mug', glass: 'Mug', liquid: '#5A3826', difficulty: 2, minutes: 4, strength: 'Medium', flavour: { sweet: 3, sour: 0, bitter: 2, boozy: 2, fresh: 0 },
    ingredients: [{ key: 'whiskey', alt: ['bourbon', 'scotch'], name: 'Irish whiskey', amount: '40 ml' }, { key: 'espresso', name: 'Hot coffee', amount: '120 ml' }, { key: 'simple-syrup', alt: ['honey'], name: 'Sugar syrup', amount: '15 ml' }, { key: 'cream', name: 'Cream, lightly whipped', amount: '30 ml' }],
    method: ['Warm a mug with hot water, then tip it out.', 'Add 40 ml Irish whiskey, 15 ml sugar syrup and 120 ml hot coffee and stir.', 'Pour 30 ml lightly whipped cream over the back of a spoon so it floats.'] },
  { key: 'lemon-drop', name: 'Lemon Drop', taste: 'Sweet · Sour', description: 'Vodka and lemon, shaken sweet and sharp, with a sugared rim.',
    shape: 'coupe', glass: 'Coupe', liquid: '#F3E39A', difficulty: 2, minutes: 3, strength: 'Medium', flavour: { sweet: 4, sour: 4, bitter: 0, boozy: 3, fresh: 2 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '50 ml' }, { key: 'triple-sec', name: 'Triple sec', amount: '15 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '25 ml' }, { key: 'simple-syrup', name: 'Sugar syrup', amount: '10 ml' }, ice('For shaking')],
    method: ['Wet half the rim of a chilled coupe and dip it in sugar.', 'Add 50 ml vodka, 15 ml triple sec, 25 ml fresh lemon juice and 10 ml sugar syrup to a shaker.', 'Fill the shaker with ice and shake hard for 12 seconds.', 'Strain into the sugar-rimmed coupe.'], garnish: 'Lemon twist' },
  { key: 'mimosa', name: 'Mimosa', taste: 'Juicy · Bubbly', description: 'Bubbles and orange juice. Brunch, sorted.',
    shape: 'wine', glass: 'Flute or wine glass', liquid: '#F2B25C', difficulty: 1, minutes: 1, strength: 'Light', flavour: { sweet: 3, sour: 2, bitter: 0, boozy: 1, fresh: 4 },
    ingredients: [{ key: 'prosecco', alt: ['champagne'], name: 'Prosecco', amount: '90 ml' }, { key: 'orange-juice', name: 'Orange juice', amount: '60 ml' }],
    method: ['Pour 60 ml orange juice into a flute.', 'Slowly top with 90 ml prosecco so it doesn’t fizz over.'] },
  { key: 'bloody-mary', name: 'Bloody Mary', taste: 'Savoury · Spicy', description: 'Vodka and tomato with lemon, spice and seasoning. The great brunch fix.',
    shape: 'highball', glass: 'Highball', liquid: '#B7482A', difficulty: 2, minutes: 4, strength: 'Light', flavour: { sweet: 1, sour: 2, bitter: 0, boozy: 2, fresh: 2 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '45 ml' }, { key: 'tomato-juice', name: 'Tomato juice', amount: '120 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '15 ml' }, { key: null, name: 'Hot sauce, salt & pepper', amount: 'To taste', optional: true }, ice()],
    method: ['Add 45 ml vodka, 120 ml tomato juice and 15 ml fresh lemon juice to a shaker tin with ice.', 'Pour it gently back and forth into a second glass 6 times to mix without frothing.', 'Pour everything, ice included, into a highball glass.', 'Season to taste with hot sauce, salt and pepper.'], garnish: 'Celery stick' },
  { key: 'sex-on-the-beach', name: 'Sex on the Beach', taste: 'Fruity · Sweet', description: 'Vodka and peach with orange and cranberry. Unashamedly fun.',
    shape: 'highball', glass: 'Highball', liquid: '#E8825C', difficulty: 1, minutes: 2, strength: 'Medium', flavour: { sweet: 5, sour: 2, bitter: 0, boozy: 2, fresh: 3 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '40 ml' }, { key: 'peach-schnapps', name: 'Peach schnapps', amount: '20 ml' }, { key: 'orange-juice', name: 'Orange juice', amount: '40 ml' }, { key: 'cranberry-juice', name: 'Cranberry juice', amount: '40 ml' }, ice()],
    method: ['Fill a highball glass with ice.', 'Add 40 ml vodka, 20 ml peach schnapps, 40 ml orange juice and 40 ml cranberry juice.', 'Stir for 5 seconds.'], garnish: 'Orange slice' },
  { key: 'spiced-rum-ginger', name: 'Spiced Rum & Ginger', taste: 'Spiced · Easy', description: 'Spiced rum with ginger ale and lime. The easiest crowd-pleaser.',
    shape: 'highball', glass: 'Highball', liquid: '#C99554', difficulty: 1, minutes: 1, strength: 'Light', flavour: { sweet: 3, sour: 1, bitter: 0, boozy: 2, fresh: 3 },
    ingredients: [{ key: 'spiced-rum', alt: ['dark-rum'], name: 'Spiced rum', amount: '50 ml' }, { key: 'ginger-ale', alt: ['ginger-beer'], name: 'Ginger ale', amount: '120 ml' }, { key: 'lime', name: 'Lime', amount: '1 wedge', optional: true }, ice()],
    method: ['Fill a highball glass with ice.', 'Add 50 ml spiced rum, then top with 120 ml ginger ale.', 'Squeeze in 1 lime wedge and stir gently once.'], garnish: 'Lime wedge' },
  { key: 'whisky-highball', name: 'Whisky Highball', taste: 'Crisp · Dry', description: 'Whisky and very cold soda. The drink Japan perfected.',
    shape: 'highball', glass: 'Highball', liquid: '#E6C58A', difficulty: 1, minutes: 1, strength: 'Light', flavour: { sweet: 0, sour: 0, bitter: 1, boozy: 2, fresh: 5 },
    ingredients: [{ key: 'scotch', alt: ['whiskey', 'bourbon'], name: 'Scotch', amount: '50 ml' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water', amount: '150 ml' }, { key: 'lemon', name: 'Lemon peel', amount: '1 strip', optional: true }, ice()],
    method: ['Fill a highball glass with ice and add 50 ml Scotch.', 'Stir for 10 seconds to chill the whisky.', 'Gently pour in 150 ml cold soda water and give it one lift with a spoon.', 'Twist 1 strip of lemon peel over the glass and drop it in.'], garnish: 'Lemon peel' },
  { key: 'mudslide', name: 'Mudslide', taste: 'Dessert · Creamy', description: 'Vodka, coffee liqueur and Irish cream. Dessert in a glass.',
    shape: 'rocks', glass: 'Rocks', liquid: '#B08463', difficulty: 1, minutes: 2, strength: 'Medium', flavour: { sweet: 5, sour: 0, bitter: 1, boozy: 3, fresh: 0 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '30 ml' }, { key: 'coffee-liqueur', name: 'Coffee liqueur', amount: '30 ml' }, { key: 'irish-cream', name: 'Irish cream', amount: '30 ml' }, { key: 'cream', alt: ['milk'], name: 'Cream', amount: '30 ml', optional: true }, ice()],
    method: ['Add 30 ml vodka, 30 ml coffee liqueur and 30 ml Irish cream to a shaker, plus 30 ml cream for a richer drink.', 'Fill the shaker with ice and shake for 10 seconds.', 'Strain into a rocks glass over fresh ice.'] },
  { key: 'rum-punch', name: 'Rum Punch', taste: 'Tropical · Juicy', description: 'Dark rum with pineapple, orange, lime and a splash of grenadine.',
    shape: 'highball', glass: 'Highball', liquid: '#E8825C', difficulty: 1, minutes: 2, strength: 'Medium', flavour: { sweet: 4, sour: 2, bitter: 0, boozy: 2, fresh: 4 },
    ingredients: [{ key: 'dark-rum', alt: ['spiced-rum', 'white-rum'], name: 'Dark rum', amount: '50 ml' }, { key: 'pineapple-juice', name: 'Pineapple juice', amount: '60 ml' }, { key: 'orange-juice', name: 'Orange juice', amount: '60 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '15 ml' }, { key: 'grenadine', name: 'Grenadine', amount: '10 ml' }, ice()],
    method: ['Add 50 ml dark rum, 60 ml pineapple juice, 60 ml orange juice, 15 ml fresh lime juice and 10 ml grenadine to a shaker.', 'Fill the shaker with ice and shake for 10 seconds.', 'Strain into a highball glass filled with fresh ice.'], garnish: 'Pineapple wedge' },
  { key: 'mint-julep', name: 'Mint Julep', taste: 'Minty · Smooth', description: 'Bourbon, sugar and mint over a mountain of crushed ice.',
    shape: 'rocks', glass: 'Rocks or julep cup', liquid: '#D6DDA6', difficulty: 2, minutes: 4, strength: 'Strong', flavour: { sweet: 2, sour: 0, bitter: 0, boozy: 4, fresh: 4 },
    ingredients: [{ key: 'bourbon', name: 'Bourbon', amount: '60 ml' }, { key: 'simple-syrup', name: 'Sugar syrup', amount: '10 ml' }, { key: 'mint', name: 'Mint leaves', amount: '8 leaves' }, ice('Crushed')],
    method: ['Put 8 mint leaves and 10 ml sugar syrup in a rocks glass or julep cup.', 'Press the mint gently with a muddler 3 or 4 times, just to release the oils.', 'Pack the glass with crushed ice and add 60 ml bourbon.', 'Stir for 20 seconds until the glass frosts, then mound more crushed ice over it.'], garnish: 'Big mint sprig' },
  { key: 'hot-toddy', name: 'Hot Toddy', taste: 'Warm · Soothing', description: 'Whiskey, honey and lemon in hot water. For cold nights and sore throats.',
    shape: 'mug', glass: 'Mug', liquid: '#D9A55A', difficulty: 1, minutes: 3, strength: 'Medium', flavour: { sweet: 3, sour: 2, bitter: 0, boozy: 2, fresh: 1 },
    ingredients: [{ key: 'whiskey', alt: ['bourbon', 'scotch', 'brandy'], name: 'Whiskey', amount: '50 ml' }, { key: 'honey', alt: ['simple-syrup'], name: 'Honey', amount: '1 tbsp' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '15 ml' }, { key: null, name: 'Hot water', amount: '120 ml' }],
    method: ['Add 1 tbsp honey and 120 ml hot water to a mug and stir until the honey dissolves.', 'Add 50 ml whiskey and 15 ml fresh lemon juice and stir.'], garnish: 'Lemon wheel' },
  { key: 'limoncello-spritz', name: 'Limoncello Spritz', taste: 'Lemony · Bubbly', description: 'Limoncello, prosecco and soda. Sunshine on the Amalfi coast.',
    shape: 'wine', glass: 'Wine glass', liquid: '#F3E39A', difficulty: 1, minutes: 1, strength: 'Light', flavour: { sweet: 4, sour: 2, bitter: 0, boozy: 1, fresh: 5 },
    ingredients: [{ key: 'limoncello', name: 'Limoncello', amount: '50 ml' }, { key: 'prosecco', alt: ['champagne'], name: 'Prosecco', amount: '75 ml' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water', amount: '25 ml' }, ice()],
    method: ['Fill a wine glass with ice.', 'Add 50 ml limoncello.', 'Pour in 75 ml prosecco, then 25 ml soda water, and stir gently once.'], garnish: 'Lemon slice and mint sprig' },
  { key: 'blue-lagoon', name: 'Blue Lagoon', taste: 'Sweet · Citrus', description: 'Vodka and blue curaçao topped with lemonade. Bright blue and proud of it.',
    shape: 'highball', glass: 'Highball', liquid: '#3E8FD0', difficulty: 1, minutes: 1, strength: 'Medium', flavour: { sweet: 4, sour: 2, bitter: 0, boozy: 2, fresh: 3 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '40 ml' }, { key: 'blue-curacao', name: 'Blue curaçao', amount: '20 ml' }, { key: 'lemonade', alt: ['lemon-lime-soda'], name: 'Lemonade', amount: '120 ml' }, ice()],
    method: ['Fill a highball glass with ice.', 'Add 40 ml vodka and 20 ml blue curaçao.', 'Top with 120 ml lemonade and stir gently once.'], garnish: 'Lemon wheel' },
  { key: 'vodka-cranberry', name: 'Cape Codder', taste: 'Tart · Clean', description: 'Vodka and cranberry with a squeeze of lime. Simple and crisp.',
    shape: 'highball', glass: 'Highball', liquid: '#B9435B', difficulty: 1, minutes: 1, strength: 'Light', flavour: { sweet: 2, sour: 3, bitter: 0, boozy: 2, fresh: 4 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '50 ml' }, { key: 'cranberry-juice', name: 'Cranberry juice', amount: '120 ml' }, { key: 'lime', name: 'Lime', amount: '1 wedge', optional: true }, ice()],
    method: ['Fill a highball glass with ice.', 'Add 50 ml vodka and 120 ml cranberry juice.', 'Squeeze in 1 lime wedge and stir gently once.'], garnish: 'Lime wedge' },
];

export const COCKTAILS: Cocktail[] = [...CORE, ...LIBRARY, ...DRINKS];
/** Every variant of a base drink (and the base itself), for "make it your way". */
export const VARIANTS = new Map<string, Cocktail[]>();
for (const cocktail of COCKTAILS) { const base = cocktail.variantOf ?? cocktail.key; VARIANTS.set(base, [...(VARIANTS.get(base) ?? []), cocktail]); }
/** The well-known classics (the original core list), favoured when picking a drink to feature. */
export const CLASSICS = new Set(CORE.map((cocktail) => cocktail.key));

export const COCKTAIL_BY_KEY = new Map(COCKTAILS.map((cocktail) => [cocktail.key, cocktail]));

export const hasIngredient = (ingredient: Ingredient, bar: Set<string>) =>
  ingredient.key === null || bar.has(ingredient.key) || Boolean(ingredient.alt?.some((key) => bar.has(key)));

/** What's needed that isn't on your shelf (optional extras and kitchen staples never count). */
export function missingFor(cocktail: Cocktail, bar: Set<string>) {
  return cocktail.ingredients.filter((ingredient) => !ingredient.optional && !hasIngredient(ingredient, bar));
}

export type Suggestion = { cocktail: Cocktail; missing: Ingredient[] };
/** Every cocktail with what it's missing, sorted: ready first, then closest, then easiest. */
export function suggestCocktails(bar: Set<string>): Suggestion[] {
  return COCKTAILS.map((cocktail) => ({ cocktail, missing: missingFor(cocktail, bar) }))
    .sort((a, b) => a.missing.length - b.missing.length || a.cocktail.difficulty - b.cocktail.difficulty || a.cocktail.name.localeCompare(b.cocktail.name));
}

/** The items that would make the most new cocktails ready on their own ("Add limes: +6 cocktails"). */
export function bestNextBuys(bar: Set<string>, limit = 3) {
  const gains = new Map<string, number>();
  for (const cocktail of COCKTAILS) {
    const missing = missingFor(cocktail, bar);
    if (missing.length !== 1 || !missing[0].key) continue;
    gains.set(missing[0].key, (gains.get(missing[0].key) ?? 0) + 1);
  }
  return [...gains].filter(([key]) => MY_BAR_ITEMS.has(key)).sort((a, b) => b[1] - a[1]).slice(0, limit)
    .map(([key, unlocks]) => ({ item: MY_BAR_ITEMS.get(key)!, unlocks }));
}

export const DIFFICULTY = { 1: 'Easy', 2: 'Medium', 3: 'Advanced' } as const;

/** The short filters along the top of the cocktail list. */
export const COCKTAIL_FILTERS = [
  { key: 'all', label: 'All', test: () => true },
  { key: 'easy', label: 'Easy', test: (cocktail: Cocktail) => cocktail.difficulty === 1 },
  { key: 'refreshing', label: 'Refreshing', test: (cocktail: Cocktail) => cocktail.flavour.fresh >= 4 },
  { key: 'sweet', label: 'Sweet', test: (cocktail: Cocktail) => cocktail.flavour.sweet >= 4 },
  { key: 'sour', label: 'Sour', test: (cocktail: Cocktail) => cocktail.flavour.sour >= 3 },
  { key: 'bitter', label: 'Bitter', test: (cocktail: Cocktail) => cocktail.flavour.bitter >= 3 },
  { key: 'strong', label: 'Strong', test: (cocktail: Cocktail) => cocktail.strength === 'Strong' },
  { key: 'zero', label: 'Alcohol-free', test: (cocktail: Cocktail) => cocktail.flavour.boozy === 0 },
] as const;
export type CocktailFilter = typeof COCKTAIL_FILTERS[number]['key'];

/** A pale wash of the drink's colour for card and hero backgrounds. */
export function wash(hex: string, alpha = 0.16) {
  const value = hex.replace('#', '');
  const channel = (index: number) => parseInt(value.slice(index, index + 2), 16);
  const mix = (index: number) => Math.round(255 - (255 - channel(index)) * alpha).toString(16).padStart(2, '0');
  return `#${mix(0)}${mix(2)}${mix(4)}`;
}

// ---------------------------------------------------------------------------------------------
// drink2 Intelligence: "what are you craving?" read against flavour, style and what's in your bar.
// ---------------------------------------------------------------------------------------------

type Trait = { label: string; words: RegExp; score: (cocktail: Cocktail) => number };
/** Served warm: a mug with no ice in it (a copper mug of Moscow Mule is iced, so it isn't). */
export const isHot = (cocktail: Cocktail) => (cocktail.shape === 'mug' || cocktail.shape === 'cup') && !cocktail.ingredients.some((item) => item.key === null && item.name === 'Ice' && !/^for /i.test(item.amount));
export const uses = (cocktail: Cocktail, ...keys: string[]) => cocktail.ingredients.some((ingredient) => ingredient.key !== null && [ingredient.key, ...(ingredient.alt ?? [])].some((key) => keys.includes(key)));
const TRAITS: Trait[] = [
  { label: 'Refreshing', words: /\b(cold|cool|refresh\w*|fresh|crisp|summer\w*|hot day|thirst\w*|icy|chill\w*)\b/, score: (c) => c.flavour.fresh / 5 * 2 + (isHot(c) ? -2 : 0) },
  { label: 'Light', words: /\b(light|easy[- ]?drinking|low|lighter|not too strong|session\w*|weak)\b/, score: (c) => c.strength === 'Light' ? 2 : c.strength === 'Medium' ? .6 : -1 },
  { label: 'Strong', words: /\b(strong|boozy|stiff|spirit[- ]?forward|potent|heavy)\b/, score: (c) => c.flavour.boozy / 5 * 2 + (c.strength === 'Strong' ? 1 : 0) },
  { label: 'Sweet', words: /\b(sweet|dessert|sugary|treat)\b/, score: (c) => c.flavour.sweet / 5 * 2 },
  { label: 'Sour', words: /\b(sour|tart|tangy|sharp|citrus\w*|zesty|zingy)\b/, score: (c) => c.flavour.sour / 5 * 2 },
  { label: 'Bitter', words: /\b(bitter\w*|aperitivo?|aperitif|italian|negroni)\b/, score: (c) => c.flavour.bitter / 5 * 2 },
  { label: 'Fruity', words: /\b(fruity|fruit|juicy|berry|berries|peach\w*|orange)\b/, score: (c) => uses(c, 'orange-juice', 'pineapple-juice', 'cranberry-juice', 'grapefruit-juice', 'apple-juice', 'mango-juice', 'peach-juice', 'peach-schnapps', 'grenadine', 'strawberries', 'raspberries', 'blackberries', 'watermelon', 'passion-fruit', 'raspberry-liqueur', 'cherry-liqueur', 'apricot-liqueur', 'banana-liqueur', 'melon-liqueur', 'creme-de-cassis', 'apple-schnapps') ? 2 : 0 },
  { label: 'Coffee', words: /\b(coffee|espresso|caffeine|latte|wake me up|pick[- ]?me[- ]?up)\b/, score: (c) => uses(c, 'espresso', 'coffee-liqueur') ? 3 : -1 },
  { label: 'Creamy', words: /\b(creamy|cream|silky|smooth|rich|indulgent)\b/, score: (c) => uses(c, 'cream', 'milk', 'coconut-cream', 'irish-cream', 'eggs', 'creme-de-cacao') ? 2.5 : 0 },
  { label: 'Boba', words: /\b(bubble teas?|boba|pearls)\b/, score: (c) => uses(c, 'tapioca-pearls') ? 4 : -1 },
  { label: 'Bubbly', words: /\b(bubbly|bubbles|fizz\w*|sparkl\w*|spritz|prosecco|champagne|celebrat\w*|brunch)\b/, score: (c) => uses(c, 'prosecco', 'champagne') ? 3 : uses(c, 'soda-water', 'tonic-water', 'sparkling-water') ? 1.2 : 0 },
  { label: 'Warm', words: /\b(warm|hot|cosy|cozy|winter|cold night|sore throat)\b/, score: (c) => isHot(c) ? 3 : -1 },
  { label: 'Tropical', words: /\b(tropical|beach|holiday|vacation|island|pineapple|coconut)\b/, score: (c) => uses(c, 'pineapple-juice', 'coconut-cream', 'coconut-rum', 'passion-fruit', 'mango-juice', 'orgeat', 'falernum', 'banana-liqueur') ? 3 : c.key === 'mojito' || c.key === 'daiquiri' ? 1 : 0 },
  { label: 'Minty', words: /\b(mint\w*)\b/, score: (c) => uses(c, 'mint', 'creme-de-menthe') ? 3 : 0 },
  { label: 'Spicy', words: /\b(spic\w*|ginger|kick)\b/, score: (c) => uses(c, 'ginger-beer', 'ginger-ale', 'ginger', 'chilli') ? 3 : uses(c, 'tomato-juice') ? 2 : 0 },
  { label: 'Easy', words: /\b(easy|quick|simple|lazy|fast|no effort)\b/, score: (c) => c.difficulty === 1 ? 2 : c.difficulty === 2 ? .3 : -1 },
  { label: 'Fancy', words: /\b(fancy|impress\w*|classy|elegant|date)\b/, score: (c) => c.shape === 'coupe' ? 1.5 : 0 },
  { label: 'Healthy', words: /\b(healthy|detox|clean|green|vitamins?|wellness|nutritious|goodness)\b/, score: (c) => uses(c, 'spinach', 'kale', 'celery', 'cucumber', 'ginger', 'turmeric', 'beetroot') ? 3 : categoryOf(c) === 'juice' || categoryOf(c) === 'smoothie' ? 1.5 : -1 },
  { label: 'Breakfast', words: /\b(breakfast|morning)\b/, score: (c) => ['coffee', 'tea', 'smoothie', 'juice'].includes(categoryOf(c)) ? 2 : -1 },
  { label: 'Savoury', words: /\b(savou?ry|salty|hangover)\b/, score: (c) => uses(c, 'tomato-juice') ? 3 : c.ingredients.some((item) => item.key === null && /salt|worcestershire|olive brine/i.test(item.name)) ? 1.5 : 0 },
  { label: 'Herbal', words: /\b(herbal|herby|botanical\w*|basil|rosemary|chartreuse|absinthe|aniseed)\b/, score: (c) => uses(c, 'basil', 'rosemary', 'green-chartreuse', 'yellow-chartreuse', 'benedictine', 'absinthe', 'cucumber') ? 2.5 : 0 },
  { label: 'Alcohol-free', words: /\b(no|zero|without|non)[- ]?(alcohol\w*|booze|proof)\b|\balcohol[- ]free\b|\bmocktail\w*|\bvirgin\b|\bsober\b|\bdry january\b|\bdriving\b/, score: (c) => c.flavour.boozy === 0 ? 4 : -4 },
];
const SPIRITS: Record<string, string[]> = {
  vodka: ['vodka'], gin: ['gin', 'sloe-gin'], rum: ['white-rum', 'dark-rum', 'spiced-rum', 'coconut-rum'], tequila: ['tequila'], mezcal: ['mezcal'], agave: ['tequila', 'mezcal'],
  whiskey: ['whiskey', 'bourbon', 'rye', 'scotch'], whisky: ['whiskey', 'bourbon', 'rye', 'scotch'], bourbon: ['bourbon'], rye: ['rye'], scotch: ['scotch'],
  brandy: ['brandy', 'apple-brandy'], cognac: ['brandy'], pisco: ['pisco'], cachaca: ['cachaca'], absinthe: ['absinthe'], chartreuse: ['green-chartreuse', 'yellow-chartreuse'],
  aperol: ['aperol'], campari: ['campari'], amaretto: ['amaretto'], baileys: ['irish-cream'], kahlua: ['coffee-liqueur'], midori: ['melon-liqueur'], jager: ['jagermeister'], jagermeister: ['jagermeister'],
  prosecco: ['prosecco', 'champagne'], champagne: ['champagne', 'prosecco'], wine: ['red-wine', 'white-wine', 'rose-wine'], sherry: ['sherry'], port: ['port'], beer: ['beer'], cider: ['cider'],
};

/** Words that ask for a kind of drink. */
const CATEGORY_WORDS: [DrinkCategory, RegExp, string][] = [
  ['coffee', /\b(coffees?|lattes?|cappuccinos?|flat whites?|espressos?|mochas?|cold brew|frappes?|macchiatos?|long blacks?|americanos?|hot chocolates?|cocoa|caffeine)\b/, 'Coffee'],
  ['tea', /\b(teas?|chai|matcha|boba|bubble tea|earl grey|chamomile|rooibos|london fog)\b/, 'Tea'],
  ['smoothie', /\b(smoothies?)\b/, 'Smoothies'],
  ['shake', /\b(shakes?|milkshakes?|thickshakes?|spiders?|floats?)\b/, 'Shakes'],
  ['juice', /\b(juices?|juicing|wellness shots?)\b/, 'Juices'],
  ['refresher', /\b(lemonades?|limeades?|sodas?|refreshers?|agua frescas?|infused water|kombucha|mocktails?)\b/, 'Refreshers'],
  ['cocktail', /\b(cocktails?)\b/, 'Cocktails'],
];

export type CravingMatch = Suggestion & { reasons: string[]; score: number };
export type CravingResult = { understood: string[]; matches: CravingMatch[] };

/** Reads a craving and ranks every cocktail against it, nudging what you can make right now to the top. */
export function readCraving(text: string, bar: Set<string>): CravingResult {
  const said = text.toLocaleLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  const traits = TRAITS.filter((trait) => trait.words.test(said));
  const spirits = Object.entries(SPIRITS).filter(([word]) => new RegExp(`\\b${word}\\b`).test(said));
  const kinds = CATEGORY_WORDS.filter(([, words]) => words.test(said));
  const wantsWhatIHave = /\b(what i (have|got)|can make|in my bar|tonight|right now)\b/.test(said);
  const words = said.split(/[^a-z]+/).filter((word) => word.length > 2);
  const understood = [...new Set([...kinds.map(([, , label]) => label), ...traits.map((trait) => trait.label), ...spirits.map(([word]) => word[0].toUpperCase() + word.slice(1)), ...(wantsWhatIHave ? ['Ready now'] : [])])];
  const specific = traits.length > 0 || spirits.length > 0 || kinds.length > 0;
  const matches = COCKTAILS.map((cocktail) => {
    const missing = missingFor(cocktail, bar);
    const reasons: string[] = [];
    // How well it fits what was asked for; being makeable only changes the order among good fits.
    let fit = 0;
    for (const trait of traits) { const value = trait.score(cocktail); fit += value; if (value >= 1.4) reasons.push(trait.label); }
    if (kinds.length) { const kind = kinds.find(([category]) => category === categoryOf(cocktail)); if (kind) { fit += 4; reasons.push(kind[2]); } else fit -= 3; }
    // Variants (oat milk, caramel...) stay out of the way unless they're the best match.
    if (cocktail.variantOf) fit -= .3;
    for (const [word, keys] of spirits) { if (uses(cocktail, ...keys)) { fit += 3; reasons.push(word[0].toUpperCase() + word.slice(1)); } else fit -= 2; }
    // Words that are in the drink's name always count ("iced oat latte" finds the Iced Oat Latte first).
    fit += words.filter((word) => !/^(and|the|with|something|some|want|like|for|make|drink|drinks)$/.test(word) && cocktail.name.toLocaleLowerCase().includes(word)).length * 1.6;
    // Nothing recognised: fall back to the words themselves against the name, taste and story.
    if (!specific) {
      const haystack = `${cocktail.name} ${cocktail.taste} ${cocktail.description}`.toLocaleLowerCase();
      fit += words.filter((word) => haystack.includes(word)).length * 2;
    }
    const relevant = specific ? fit > 1 && reasons.length > 0 : fit > 0 || wantsWhatIHave && missing.length === 0;
    const score = fit + (missing.length === 0 ? (wantsWhatIHave ? 4 : 1.5) : missing.length === 1 ? .5 : 0);
    if (wantsWhatIHave && missing.length === 0) reasons.push('Ready now');
    return { cocktail, missing, reasons: [...new Set(reasons)].slice(0, 3), score, relevant };
  }).filter((match) => match.relevant && (!wantsWhatIHave || match.missing.length === 0))
    .sort((a, b) => b.score - a.score || a.missing.length - b.missing.length || a.cocktail.difficulty - b.cocktail.difficulty);
  return { understood, matches: matches.slice(0, 12).map(({ relevant: _relevant, ...match }) => match) };
}

/**
 * Picks for you: cocktails you can make now, leaning towards the taste of what you've rated well (by flavour
 * profile), skipping what you made in the last day. Falls back to the closest ones when nothing is ready.
 */
export function madeForYou(bar: Set<string>, made: { key: string; at: string; rating: number }[], limit = 2): Suggestion[] {
  const liked = made.filter((entry) => entry.rating >= 4).map((entry) => COCKTAIL_BY_KEY.get(entry.key)).filter((cocktail): cocktail is Cocktail => Boolean(cocktail));
  const recent = new Set(made.filter((entry) => Date.now() - Date.parse(entry.at) < 24 * 3600_000).map((entry) => entry.key));
  const keys: (keyof Flavour)[] = ['sweet', 'sour', 'bitter', 'boozy', 'fresh'];
  const taste = liked.length ? keys.map((key) => liked.reduce((sum, cocktail) => sum + cocktail.flavour[key], 0) / liked.length) : null;
  const distance = (cocktail: Cocktail) => taste ? keys.reduce((sum, key, index) => sum + (cocktail.flavour[key] - taste[index]) ** 2, 0) : cocktail.difficulty;
  const pool = suggestCocktails(bar).filter((suggestion) => !recent.has(suggestion.cocktail.key));
  const readyNow = pool.filter((suggestion) => suggestion.missing.length === 0).sort((a, b) => distance(a.cocktail) - distance(b.cocktail));
  const close = pool.filter((suggestion) => suggestion.missing.length === 1).sort((a, b) => distance(a.cocktail) - distance(b.cocktail));
  return [...readyNow, ...close].slice(0, limit);
}

/** A random cocktail, from what you can make when you can make anything. */
export function surprise(bar: Set<string>, not?: string) {
  const all = suggestCocktails(bar);
  const ready = all.filter((suggestion) => suggestion.missing.length === 0 && suggestion.cocktail.key !== not);
  const pool = ready.length ? ready : all.filter((suggestion) => suggestion.cocktail.key !== not);
  return pool[Math.floor(Math.random() * pool.length)]?.cocktail ?? null;
}

export type ShoppingItem = { key: string; name: string; tint: string; for: string[] };
/** What to buy: everything your saved cocktails still need (and which drinks each is for), most useful first. */
export function shoppingList(bar: Set<string>, saved: Set<string>): ShoppingItem[] {
  const needs = new Map<string, Set<string>>();
  for (const key of saved) {
    const cocktail = COCKTAIL_BY_KEY.get(key);
    if (!cocktail) continue;
    for (const ingredient of missingFor(cocktail, bar)) {
      if (!ingredient.key) continue;
      const set = needs.get(ingredient.key) ?? new Set<string>();
      set.add(cocktail.name);
      needs.set(ingredient.key, set);
    }
  }
  return [...needs].map(([key, drinks]) => ({ key, name: MY_BAR_ITEMS.get(key)?.name ?? key, tint: MY_BAR_ITEMS.get(key)?.tint ?? '#E6E6E1', for: [...drinks] }))
    .sort((a, b) => b.for.length - a.for.length || a.name.localeCompare(b.name));
}

/** "Today", "Yesterday", "3 days ago", or the date. */
export function madeWhen(iso: string, now = new Date()) {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return '';
  const day = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 7) return `${days} days ago`;
  return at.toLocaleDateString('en-NZ', { day: 'numeric', month: 'short' });
}
