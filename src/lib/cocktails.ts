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
  /** Where it comes from: who made it, when and why, in two to four sentences. */
  story?: string;
  /** How a good bartender gets it right: the details that make it great, not just fine. */
  tips?: string[];
  /** When to drink it and what to eat with it. */
  pairing?: string;
  /** Other ways to take it, each "Name: what changes". */
  twists?: string[];
  /** Before you start: homemade syrups and their ratios, glassware, ice and garnish to get ready. */
  prep?: string[];
  /** How to make it for a crowd (or why not to). */
  batch?: string;
};
export const categoryOf = (cocktail: Cocktail): DrinkCategory => cocktail.category ?? 'cocktail';

const ice = (amount = 'Plenty'): Ingredient => ({ key: null, name: 'Ice', amount });

/** The original core list. The wider library (hundreds more, by family) lives in ./cocktailLibrary. */
const CORE: Cocktail[] = [
  { key: 'margarita', name: 'Margarita', taste: 'Bright · Tart', description: 'Blanco tequila, Cointreau and fresh lime, shaken hard and served under a half-salted rim. Sharp, peppery agave meets bright orange and lime, and a pinch of salt makes every flavour louder.',
    shape: 'coupe', glass: 'Coupe', liquid: '#DEDFA1', difficulty: 2, minutes: 4, strength: 'Strong', flavour: { sweet: 2, sour: 4, bitter: 0, boozy: 3, fresh: 3 },
    ingredients: [{ key: 'tequila', name: 'Blanco tequila (100% agave)', amount: '50 ml' }, { key: 'triple-sec', name: 'Cointreau (or a good triple sec)', amount: '20 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '25 ml' }, { key: 'agave-syrup', alt: ['simple-syrup'], name: 'Agave syrup (1:1)', amount: '5 ml', optional: true }, { key: null, name: 'Saline solution (20%)', amount: '2 drops', optional: true }, { key: null, name: 'Flaky sea salt', amount: 'For half the rim', optional: true }, { key: 'lime', name: 'Lime wheel, to garnish', amount: '1 wheel', optional: true }, ice('For shaking')],
    method: [
      'Put a coupe in the freezer for at least 10 minutes so the drink stays ice-cold to the last sip.',
      'Run a cut lime wedge around the outside of half the rim, then roll that half in flaky salt on a saucer. Tap off any loose salt and return the glass to the freezer.',
      'Squeeze 25 ml fresh lime juice into a shaker first, then add 20 ml Cointreau and 2 drops of saline if you have it: it sharpens the lime without tasting salty.',
      'Add 50 ml blanco tequila. If your limes are very sharp, add 5 ml agave syrup too.',
      'Fill the shaker to the top with cubed ice, so the drink chills fast instead of just getting watery.',
      'Seal and shake hard for 12 to 15 seconds, until the outside of the tin is frosted and painfully cold to hold.',
      'Double strain through the shaker’s strainer and a fine sieve into the salted coupe, pouring onto the unsalted side so the rim stays crisp.',
      'Float a thin lime wheel on top. Taste: if it makes you pucker, add 5 ml agave next time; if it’s flat, add a little more lime.',
    ], garnish: 'Lime wheel and a half salt rim',
    story: 'Nobody knows who made the first Margarita. Claims run from Carlos “Danny” Herrera at Rancho La Gloria near Tijuana around 1938 to Dallas socialite Margaret Sames in Acapulco in 1948, and none can be proven. What is clear is that it’s a tequila take on the old Daisy (margarita is Spanish for daisy), a family of spirit, citrus and orange liqueur drinks popular from the late 1800s. The frozen version boomed after Mariano Martinez built a frozen Margarita machine from a soft-serve ice cream maker in Dallas in 1971; it now sits in the Smithsonian.',
    tips: [
      'Use 100% agave blanco tequila: Olmeca Altos or Espolòn are great value, Fortaleza or Tapatio Blanco are superb. Mixto tequila tastes hot and flat.',
      'Cointreau gives a drier, cleaner orange than cheap triple sec. With a sweeter triple sec, drop it to 15 ml and skip the agave.',
      'Two drops of saline is the modern bartender’s trick: it lifts the lime and the agave without making the drink taste salty, which is handy if you skip the rim.',
      'Squeeze the lime no more than a few hours before serving. Bottled juice tastes dull and metallic, and no amount of syrup fixes it.',
      'Salt only the outside of half the rim. Salt inside the glass drops into the drink and over-seasons it, and the half rim lets every sip choose.',
      'Too sour: add 5 ml agave. Too sweet: add 5 ml lime. Too hot and boozy: shake 3 seconds longer for a little more dilution.',
    ],
    twists: [
      'Tommy’s Margarita: skip the orange liqueur, use 25 ml agave syrup (1:1) and serve on the rocks (Julio Bermejo, Tommy’s, San Francisco, 1990s).',
      'Spicy Margarita: muddle 2 thin slices of fresh jalapeño in the shaker before adding everything else.',
      'Mezcal Margarita: swap 20 ml of the tequila for mezcal for a gentle smoky edge.',
      'Frozen Margarita: blend everything with 1 cup of ice and an extra 10 ml agave until smooth.',
    ],
    pairing: 'Made for a long afternoon outside, or the first drink of a Friday night. Brilliant with fish tacos, guacamole and chips, ceviche or anything off the grill with a squeeze of lime.',
    prep: [
      'Saline solution (20%): dissolve 20 g fine salt in 80 ml warm water. It keeps indefinitely in a dropper bottle.',
      'Agave syrup (1:1): stir equal parts agave nectar and warm water until loose. Keeps a month in the fridge.',
      'Chill your coupes in the freezer and set out a saucer of flaky sea salt (Maldon is perfect) for the rims.',
      'Cut thin lime wheels for the garnish and keep them under a damp paper towel until serving.',
    ],
    batch: 'For 8: mix 400 ml tequila and 160 ml Cointreau in a bottle and chill. On the day, squeeze 200 ml lime juice and keep it in the fridge. Per drink, shake 70 ml of the mix with 25 ml lime juice (and 2 drops saline) over ice and strain into salted coupes. For a jug on the rocks, add 100 ml cold water to the full batch with the lime and pour over ice.' },
  { key: 'mojito', name: 'Mojito', taste: 'Minty · Bright', description: 'White rum, fresh lime, sugar and a handful of mint, churned with crushed ice and lifted with soda. Cool, zesty and sweetly herbal: Cuba’s great summer cooler and still the most refreshing drink on the list.',
    shape: 'highball', glass: 'Highball', liquid: '#D8E6B7', difficulty: 2, minutes: 5, strength: 'Medium', flavour: { sweet: 2, sour: 3, bitter: 0, boozy: 2, fresh: 5 },
    ingredients: [{ key: 'white-rum', name: 'White rum (Cuban style)', amount: '50 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '25 ml' }, { key: 'simple-syrup', name: 'Sugar syrup (1:1)', amount: '15 ml' }, { key: 'mint', name: 'Fresh spearmint leaves', amount: '10 leaves' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water, chilled', amount: '50 ml' }, { key: 'bitters', name: 'Angostura bitters', amount: '2 dashes', optional: true }, { key: 'mint', name: 'Mint sprig, to garnish', amount: '1 big sprig', optional: true }, { key: 'lime', name: 'Lime wheel, to garnish', amount: '1 wheel', optional: true }, ice('Crushed')],
    method: [
      'Put a highball glass in the freezer for a few minutes so the crushed ice doesn’t melt on contact.',
      'Drop 10 fresh mint leaves into the glass with 15 ml sugar syrup and 25 ml fresh lime juice.',
      'Press the mint gently with a muddler 3 or 4 times, just to bruise it. Don’t grind or shred it, or it turns grassy and bitter.',
      'Add 50 ml white rum, then fill the glass two-thirds full with crushed ice.',
      'Churn with a bar spoon from the bottom up for about 10 seconds, pulling the mint up through the ice, until the glass frosts.',
      'Pour in 50 ml chilled soda water, then pack more crushed ice on top to form a little dome.',
      'Add 2 dashes of Angostura over the ice if you like: it adds a spicy depth, as many Havana bars still do.',
      'Slap a big mint sprig between your palms to release its aroma and tuck it in beside a straw, so you smell the mint as you sip.',
    ], garnish: 'Big mint sprig and lime wheel',
    story: 'The Mojito grew out of the Draque, a 19th-century Cuban mix of aguardiente, sugar, lime and mint, said to be named after Sir Francis Drake. With the arrival of lighter Cuban rum (Bacardí was founded in Santiago in 1862) it became the Mojito, and by the 1930s it was a Havana fixture at bars like La Bodeguita del Medio. The famous Hemingway graffito there praising its Mojitos is widely believed to be a later fake. The drink went global in the early 2000s, helped along when James Bond ordered one in Die Another Day (2002).',
    tips: [
      'Bruise, don’t pulverise: torn mint releases chlorophyll and bitterness; a few gentle presses give you the sweet oils.',
      'Use spearmint (the common garden mint), not peppermint, which tastes like toothpaste. Pick the top, youngest leaves.',
      'Rum: Havana Club 3 Años is the classic; Plantation 3 Stars or Bacardí Carta Blanca work well; Diplomático Planas makes it plusher.',
      'Crushed ice is key: it chills fast and dilutes to the right strength. Bash cubes in a clean tea towel with a rolling pin if you have none.',
      'Keep the soda short. More than 60 ml and it tastes like minty water.',
      'Too sweet: add 5 ml lime. Too sharp: add 5 ml syrup. Flat-tasting: your mint is tired, so use fresher leaves.',
    ],
    twists: [
      'Mojito Royale: top with 60 ml champagne instead of soda.',
      'Old Cuban: shake 45 ml aged rum, 20 ml lime, 20 ml syrup, 6 mint leaves and 2 dashes Angostura, strain into a coupe and top with champagne (Audrey Saunders, New York, 2001).',
      'Berry Mojito: muddle 4 raspberries or 2 strawberries with the mint.',
      'Virgin Mojito: skip the rum and top with 100 ml soda or ginger ale.',
    ],
    pairing: 'A hot-afternoon drink for the garden or the beach. Lovely with Cuban sandwiches, grilled prawns, pork tacos or salty fried snacks like tostones.',
    prep: [
      'Sugar syrup (1:1): stir equal weights of white sugar and hot water until clear. Cool, bottle and keep in the fridge for up to a month.',
      'Crushed ice: crush a big bowl of cubes in a tea towel with a rolling pin, and keep it in the freezer until you build.',
      'Keep the mint fresh: stand the bunch in a glass of cold water like flowers, and pick the best sprigs for garnish.',
    ],
    batch: 'Mojitos are best built one by one, but you can prep: mix 400 ml rum with 120 ml sugar syrup and chill, and squeeze 200 ml lime on the day. Per drink, gently press 10 mint leaves with 25 ml lime in the glass, add 65 ml of the rum mix and crushed ice, churn, top with 50 ml soda and garnish. For a jug, bruise a big handful of mint in the jug, add everything with 400 ml soda and fill glasses with crushed ice.' },
  { key: 'daiquiri', name: 'Daiquiri', taste: 'Crisp · Tart', description: 'White rum, fresh lime and sugar shaken ice-cold and served straight up. Three ingredients and nowhere to hide: clean, bright and just sweet enough, which is why bartenders judge each other by it.',
    shape: 'coupe', glass: 'Coupe', liquid: '#E4E6B4', difficulty: 2, minutes: 3, strength: 'Strong', flavour: { sweet: 2, sour: 4, bitter: 0, boozy: 3, fresh: 3 },
    ingredients: [{ key: 'white-rum', name: 'White rum (lightly aged)', amount: '60 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '25 ml' }, { key: 'simple-syrup', name: 'Sugar syrup (1:1)', amount: '15 ml' }, { key: null, name: 'Saline solution (20%)', amount: '2 drops', optional: true }, { key: 'lime', name: 'Lime wheel, to garnish', amount: '1 thin wheel', optional: true }, ice('For shaking')],
    method: [
      'Put a coupe in the freezer for at least 10 minutes. A Daiquiri is small, so a frozen glass keeps it cold to the end.',
      'Squeeze 25 ml fresh lime juice into a shaker and add 15 ml sugar syrup.',
      'Add 60 ml white rum, plus 2 drops of saline if you have it: it rounds off the lime’s edges.',
      'Dip a straw in and taste: it should be bright but not puckering. Add 2 to 5 ml syrup or lime to balance before you add ice.',
      'Fill the shaker to the top with cubed ice, seal and shake as hard as you can for 12 to 15 seconds, until the tin frosts over.',
      'Double strain through the shaker’s strainer and a fine sieve into the frozen coupe, so no ice shards water it down.',
      'Float a thin lime wheel on top, or leave it bare like the bars of Havana, and drink it while it’s at its coldest.',
    ], garnish: 'Thin lime wheel (optional)',
    story: 'Named after the Daiquirí iron mines near Santiago de Cuba, where American mining engineer Jennings Cox is said to have mixed rum, lime and sugar for his men around 1898. Navy officer Lucius Johnson took it to the Army and Navy Club in Washington in 1909. In the 1920s and ’30s Constantino Ribalaigua Vert at El Floridita in Havana perfected it, blending frozen versions for regulars including Ernest Hemingway. Today bartenders around the world order a Daiquiri as their after-shift handshake.',
    tips: [
      'Choose a clean, lightly aged white rum: Havana Club 3 Años or Plantation 3 Stars for value, Probitas or Diplomático Planas for something special. Overproof or funky Jamaican rum makes a different drink.',
      'Limes vary hugely, so taste before you shake and adjust the syrup by 5 ml either way.',
      'Shake hard: the aeration gives a Daiquiri its light, almost fizzy texture and a fine froth on top.',
      'The saline is a modern touch, not in the classic: 2 drops make the rum taste rounder and the lime brighter.',
      'Use big, fresh, dry cubes from the freezer. Wet, small ice over-dilutes and the drink tastes thin.',
      'Serve it small and very cold, and drink it within 10 minutes while it is.',
    ],
    twists: [
      'Hemingway Daiquiri (Papa Doble): drop the syrup, add 15 ml maraschino and 15 ml pink grapefruit juice.',
      'Frozen Daiquiri: blend everything with a cup of crushed ice, Floridita style.',
      'Strawberry Daiquiri: muddle 3 ripe strawberries in the shaker first and add 5 ml extra syrup.',
      'Daiquiri No. 3 style: swap 15 ml of the rum for a rich aged rum for a deeper, rounder drink.',
    ],
    pairing: 'A perfect aperitif, or the drink that starts a night. Try it with salted plantain chips, ceviche, prawn cocktail or anything fried and crisp.',
    prep: [
      'Sugar syrup (1:1): stir equal weights of white sugar and hot water until clear. Cool, bottle and keep in the fridge for up to a month.',
      'Saline solution (20%): dissolve 20 g fine salt in 80 ml warm water. It keeps indefinitely in a dropper bottle.',
      'Freeze your coupes and fill a bowl with fresh, dry ice cubes straight from the freezer.',
    ],
    batch: 'For 8: mix 480 ml rum and 120 ml sugar syrup (with 16 drops of saline) and chill. Squeeze 200 ml lime juice on the day. Per drink, shake 75 ml of the mix with 25 ml lime over ice and double strain. For a no-shake freezer batch, add the lime and 150 ml cold water to the full mix, keep in the fridge for up to 6 hours and pour straight into frozen coupes.' },
  { key: 'old-fashioned', name: 'Old Fashioned', taste: 'Rich · Spirit-forward', description: 'Bourbon or rye, a spoon of rich demerara syrup and Angostura, stirred silky and poured over one big cube with a fragrant orange twist. Warm caramel, spice and orange oil: the original cocktail, and still the benchmark.',
    shape: 'rocks', glass: 'Rocks', liquid: '#C47A32', difficulty: 2, minutes: 4, strength: 'Strong', flavour: { sweet: 2, sour: 0, bitter: 2, boozy: 5, fresh: 0 },
    ingredients: [{ key: 'bourbon', alt: ['rye', 'whiskey'], name: 'Bourbon or rye (45% or stronger)', amount: '60 ml' }, { key: 'simple-syrup', name: 'Rich demerara syrup (2:1)', amount: '7.5 ml' }, { key: 'bitters', name: 'Angostura bitters', amount: '2 dashes' }, { key: 'bitters', name: 'Orange bitters', amount: '1 dash', optional: true }, { key: 'orange', name: 'Wide orange peel, to express', amount: '1 strip', optional: true }, { key: null, name: 'Cocktail cherry (Luxardo), to garnish', amount: '1', optional: true }, ice('1 large cube, plus ice for stirring')],
    method: [
      'Put a rocks glass and one big ice cube in the freezer for 10 minutes.',
      'Add 7.5 ml rich demerara syrup (a generous barspoon), 2 dashes of Angostura and 1 dash of orange bitters to a mixing glass.',
      'Add 60 ml bourbon or rye and give it a quick stir to dissolve the syrup into the whiskey.',
      'Fill the mixing glass three-quarters full with cubed ice and stir smoothly for 25 to 30 seconds, until the outside of the glass beads with condensation.',
      'Put the big cube in the chilled rocks glass and strain the drink over it.',
      'Cut a wide strip of orange peel with a Y-peeler, no white pith. Hold it skin-side down over the glass and pinch it hard to spray the oils across the drink.',
      'Rub the peel around the rim, then drop it in. Add a cherry if you like.',
      'Taste: if it’s too hot, stir it in the glass for 10 seconds more; if it’s too sweet, use a barspoon less syrup next time.',
    ], garnish: 'Orange peel (and a cherry, if you like)',
    story: 'In 1806 a New York paper defined a “cock-tail” as spirit, sugar, water and bitters, and that is exactly this drink. By the 1880s, as bartenders added curaçao and absinthe to their cocktails, drinkers began asking for whiskey cocktails made the “old-fashioned” way. The Pendennis Club in Louisville often claims it, but the name simply means the old recipe. The muddled fruit-salad version came after Prohibition; the modern revival, led by bars like New York’s Pegu Club and Death & Co in the 2000s, went back to basics.',
    tips: [
      'Bourbon at 45% or higher stands up to the dilution: Buffalo Trace or Wild Turkey 101 for value, Woodford Reserve or Elijah Craig for depth. Rittenhouse or Sazerac rye makes a spicier, drier drink.',
      'Rich 2:1 demerara syrup adds body and a toffee note plain sugar can’t. It’s a modern switch from the classic sugar cube, and it dissolves perfectly.',
      'Stirring in a mixing glass, rather than in the serving glass, gives exact dilution (about 20%) and a silkier drink. Taste after 25 seconds.',
      'One big, clear cube melts slowly, so the last sip is as good as the first. Small cubes turn it watery in 10 minutes.',
      'Express the orange properly: the oil on the surface is the first thing you smell and taste. Skip the muddled orange and soda.',
      'Too sweet: cut the syrup to 5 ml. Too harsh: stir 10 seconds longer. Flat: add a third dash of Angostura.',
    ],
    twists: [
      'Rye Old Fashioned: use rye and garnish with both a lemon and an orange peel.',
      'Oaxaca Old Fashioned: 45 ml reposado tequila and 15 ml mezcal with 5 ml agave syrup and 2 dashes mole bitters, flamed orange peel (Phil Ward, Death & Co, 2007).',
      'Rum Old Fashioned: use a rich aged rum such as Appleton 12 or El Dorado 12 with Angostura and orange bitters.',
      'Benton’s Old Fashioned: bacon fat-washed bourbon with maple syrup (Don Lee, PDT, New York, 2007).',
    ],
    pairing: 'An evening sipper, before or after dinner. Great with steak, smoked meats or barbecue, a cheese board with aged cheddar, or dark chocolate and candied pecans.',
    prep: [
      'Rich demerara syrup (2:1): stir 200 g demerara sugar into 100 ml hot water until dissolved. Cool and bottle; it keeps 2 months in the fridge.',
      'Ice: freeze big clear cubes in a silicone mould (an insulated cooler in the freezer gives the clearest ice). Keep them frozen until the last moment.',
      'Cut wide orange peels with a Y-peeler, skimming off just the orange skin with no white pith.',
    ],
    batch: 'For 8: mix 480 ml bourbon, 60 ml rich demerara syrup, 16 dashes Angostura, 8 dashes orange bitters and 120 ml cold water (the stirring dilution, about 20%) in a bottle. Keep it in the freezer for up to 3 months; it won’t freeze. To serve, pour 85 ml over a big cube in each glass and express a fresh orange peel over the top.' },
  { key: 'negroni', name: 'Negroni', taste: 'Bitter · Bold', description: 'Equal parts gin, Campari and sweet vermouth, stirred and poured over one big cube with a fresh orange twist. Bitter orange, rich herbs and juniper all at once: the Italian aperitivo that converted the world to bitter.',
    shape: 'rocks', glass: 'Rocks', liquid: '#CE5A29', difficulty: 2, minutes: 3, strength: 'Strong', flavour: { sweet: 2, sour: 0, bitter: 5, boozy: 4, fresh: 1 },
    ingredients: [{ key: 'gin', name: 'London dry gin', amount: '30 ml' }, { key: 'campari', name: 'Campari', amount: '30 ml' }, { key: 'sweet-vermouth', name: 'Italian sweet vermouth (rosso)', amount: '30 ml' }, { key: null, name: 'Saline solution (20%)', amount: '1 drop', optional: true }, { key: 'orange', name: 'Wide orange peel or half wheel, to garnish', amount: '1', optional: true }, ice('1 large cube, plus ice for stirring')],
    method: [
      'Put a rocks glass and one big ice cube in the freezer for 10 minutes.',
      'Add 30 ml sweet vermouth and 30 ml Campari to a mixing glass, cheapest first, so a slip costs little.',
      'Add 30 ml London dry gin, plus 1 drop of saline if you have it: it softens the bitterness without tasting salty.',
      'Fill the mixing glass three-quarters full with cubed ice and stir smoothly for 20 to 25 seconds, until the outside beads with condensation.',
      'Put the big cube in the chilled glass and strain the drink over it.',
      'Cut a wide strip of orange peel, hold it skin-side down over the glass and pinch it to spray the oils over the drink.',
      'Rub the peel around the rim and drop it in, or tuck in a half orange wheel instead for a juicier, softer finish.',
    ], garnish: 'Orange peel or half orange wheel',
    story: 'The story goes that around 1919 Count Camillo Negroni asked bartender Fosco Scarselli at Caffè Casoni in Florence to strengthen his Americano by swapping the soda for gin. Historians debate the details (the Count’s own life is hazy), but the Negroni family later founded a distillery that sold a bottled version. Orson Welles, filming in Rome in 1947, said the bitters were excellent for the liver and the gin was bad for it, so they balanced out. It became a cult bartender’s drink in the 2000s and now has its own Negroni Week every September.',
    tips: [
      'Your vermouth matters as much as your gin: Cocchi Vermouth di Torino or Carpano Antica make it plush; Martini Rosso is fine on a budget. Keep opened vermouth in the fridge and use it within a month.',
      'A punchy London dry gin stands up to Campari: Beefeater or Tanqueray are bartender favourites. Delicate floral gins disappear.',
      'Stir it rather than just pouring over ice: 20% dilution takes the edge off the bitterness and knits it together.',
      'If it’s too bitter for you, try 40 ml gin, 25 ml Campari and 25 ml vermouth before giving up on it.',
      'One big cube keeps it cold without drowning it. Lots of small cubes melt fast and turn it thin within 10 minutes.',
    ],
    twists: [
      'Negroni Sbagliato: swap the gin for prosecco, build over ice in a wine glass (Mirko Stocchetto, Bar Basso, Milan, 1972).',
      'Boulevardier: swap the gin for 45 ml bourbon or rye.',
      'White Negroni: 40 ml gin, 25 ml Lillet Blanc and 20 ml Suze (Wayne Collins, 2001).',
      'Mezcal Negroni: swap the gin for mezcal for a smoky, earthy version.',
    ],
    pairing: 'The aperitivo hour drink, best before dinner. Perfect with salty bites: green olives, salami, Parmesan chunks, crisps or arancini.',
    prep: [
      'Open a fresh bottle of sweet vermouth if yours has been sitting at room temperature: oxidised vermouth tastes flat and sour.',
      'Freeze big clear cubes in a silicone mould and chill your rocks glasses.',
      'Cut wide orange peels with a Y-peeler, avoiding the bitter white pith. Keep them under a damp paper towel.',
    ],
    batch: 'For 8: mix 240 ml gin, 240 ml Campari, 240 ml sweet vermouth and 150 ml cold water (the stirring dilution) in a bottle. Keep it in the fridge for up to 2 weeks (the vermouth fades after that) or in the freezer for a colder pour. To serve, pour 110 ml over a big cube and express an orange peel over each glass.' },
  { key: 'aperol-spritz', name: 'Aperol Spritz', taste: 'Bittersweet · Bubbly', description: 'Aperol, dry prosecco and a splash of soda over plenty of ice, with a slice of orange. Bittersweet orange, rhubarb and bubbles: the golden-hour drink of every Italian piazza.',
    shape: 'wine', glass: 'Wine glass', liquid: '#EF9639', difficulty: 1, minutes: 2, strength: 'Light', flavour: { sweet: 3, sour: 1, bitter: 3, boozy: 1, fresh: 4 },
    ingredients: [{ key: 'prosecco', alt: ['champagne'], name: 'Dry (brut) prosecco, chilled', amount: '90 ml' }, { key: 'aperol', name: 'Aperol, chilled', amount: '60 ml' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water, chilled', amount: '30 ml' }, { key: 'orange', name: 'Orange slice, to garnish', amount: '1 slice', optional: true }, { key: null, name: 'Green olive on a pick (Venetian style)', amount: '1', optional: true }, ice()],
    method: [
      'Chill the prosecco, Aperol and soda in the fridge for at least an hour: warm ingredients melt the ice and flatten the bubbles.',
      'Fill a large wine glass right to the top with cubed ice. More ice means slower melting, not more water.',
      'Pour in 90 ml cold prosecco first, tilting the glass slightly so it keeps its bubbles.',
      'Add 60 ml Aperol. It’s denser than the wine, so it sinks and mixes itself in.',
      'Top with 30 ml cold soda water.',
      'Give it one gentle lift from the bottom with a bar spoon. Don’t stir hard, or you knock out the fizz.',
      'Tuck a half orange slice between the ice and the glass, and add a green olive on a pick if you want it the Venetian way.',
    ], garnish: 'Orange slice',
    story: 'The spritz dates to the 1800s, when Austrian soldiers in the Veneto “sprayed” (spritzen) the local wine with water to soften it. The Barbieri brothers launched Aperol in Padua in 1919, and the Aperol Spritz became a Veneto favourite in the decades after the Second World War. The 3-2-1 recipe (prosecco, Aperol, soda) was pushed hard after Campari Group bought Aperol in 2003, and the drink became a global summer icon.',
    tips: [
      'Use a dry (brut) prosecco, not extra dry, which is confusingly sweeter: the Aperol already brings plenty of sugar.',
      'Everything should be fridge-cold and the glass full of ice, or it goes flat and watery fast.',
      'Pour prosecco first: Aperol is denser and mixes itself in as it sinks.',
      'The 3-2-1 ratio is the official one. For a drier, more grown-up spritz, try 100 ml prosecco, 50 ml Aperol and 30 ml soda.',
      'A big orange slice adds juice and aroma; give it a squeeze before you drop it in if you like it a touch sweeter.',
      'Too sweet: add a little more soda. Too bitter: add 10 ml more prosecco.',
    ],
    twists: [
      'Campari Spritz: swap Aperol for Campari for a more bitter, less sweet drink.',
      'Select Spritz: use Select aperitivo and garnish with a big green olive, the Venetian way.',
      'Hugo Spritz: elderflower liqueur, prosecco, soda, mint and lime for a non-bitter spritz.',
      'Spritz Bianco: just white wine and soda, the original Austrian-era spritz.',
    ],
    pairing: 'Golden hour on a terrace, before dinner. Serve with cicchetti: olives, crisps, bruschetta, prosciutto and melon, or fried courgette flowers.',
    prep: [
      'Chill the prosecco, Aperol and soda in the fridge for at least an hour, ideally overnight.',
      'Make or buy plenty of ice: each spritz needs a full glass, about 8 to 10 cubes.',
      'Cut thick orange half-slices and keep them covered in the fridge.',
    ],
    batch: 'For 8: chill one 750 ml bottle of prosecco, 480 ml Aperol and 240 ml soda. Don’t premix the prosecco and soda or they go flat. Fill 8 wine glasses with ice, pour 90 ml prosecco into each, then 60 ml Aperol and 30 ml soda, and garnish. For a jug, pour the Aperol in first, then the prosecco and soda, lift once, and pour over ice-filled glasses within 15 minutes.' },
  { key: 'espresso-martini', name: 'Espresso Martini', taste: 'Coffee · Smooth', description: 'Vodka, coffee liqueur and a just-pulled espresso, shaken until silky and crowned with a thick, tan crema. Rich roasted coffee, a whisper of sweetness and a clean vodka kick: the drink that wakes you up and gets you going at once.',
    shape: 'coupe', glass: 'Coupe', liquid: '#5A3826', difficulty: 2, minutes: 5, strength: 'Strong', flavour: { sweet: 3, sour: 0, bitter: 2, boozy: 3, fresh: 0 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '50 ml' }, { key: 'coffee-liqueur', name: 'Coffee liqueur (Mr Black or Kahlúa)', amount: '25 ml' }, { key: 'espresso', alt: ['cold-brew'], name: 'Fresh espresso', amount: '30 ml' }, { key: 'simple-syrup', name: 'Sugar syrup (1:1)', amount: '5–10 ml', optional: true }, { key: null, name: 'Saline solution (20%) or a tiny pinch of salt', amount: '2 drops', optional: true }, { key: null, name: 'Coffee beans, to garnish', amount: '3', optional: true }, ice('For shaking')],
    method: [
      'Put a coupe in the freezer for at least 10 minutes.',
      'Pull a single 30 ml shot of espresso and let it sit for 1 minute to take the scorching edge off.',
      'Add 25 ml coffee liqueur and 50 ml vodka to a shaker, plus 5 to 10 ml sugar syrup if you like it sweeter, and 2 drops of saline to tame the coffee’s bitterness.',
      'Pour in the 30 ml espresso last, so it’s as fresh as possible when you shake.',
      'Fill the shaker to the top with cubed ice, seal it tightly (hot coffee builds pressure) and shake very hard for 15 to 20 seconds to whip up a thick crema.',
      'Double strain through the shaker’s strainer and a fine sieve into the frozen coupe, tapping the sieve so all the foam comes through.',
      'Let it settle for 20 seconds, until a firm, pale crema forms on top.',
      'Lay three coffee beans in the centre of the foam: by tradition they stand for health, wealth and happiness.',
    ], garnish: 'Three coffee beans',
    story: 'Created by Dick Bradsell at the Soho Brasserie in London in the 1980s, after a young model asked for a drink that would wake her up and then, in her own blunter words, knock her down. He first called it the Vodka Espresso, later the Pharmaceutical Stimulant, and the Martini name came with the ’90s fashion for anything served in a cocktail glass. Bradsell, one of the most influential bartenders of his generation, also created the Bramble. The Espresso Martini has become one of the most ordered cocktails in the world.',
    tips: [
      'Use fresh espresso: the crema comes from the oils in a just-pulled shot. Cold brew concentrate works but foams less; instant coffee barely foams at all.',
      'Mr Black is drier and more coffee-forward (add the syrup); Kahlúa is sweeter (skip it). Tia Maria sits in between.',
      'Shake harder and longer than feels necessary: that is where the dense foam comes from.',
      'Very hot espresso melts the ice too fast and thins the drink. One minute of cooling is the sweet spot; don’t chill it completely or the crema suffers.',
      'A pinch of salt or 2 drops of saline smooths the bitterness, a modern bartender trick borrowed from baristas.',
      'Too bitter: add 5 ml syrup. Too sweet: use a drier coffee liqueur or 5 ml less syrup. Thin foam: more ice, harder shake, fresher coffee.',
    ],
    twists: [
      'Tequila Espresso Martini: swap the vodka for reposado tequila.',
      'Salted Caramel Espresso Martini: use 10 ml caramel syrup and a pinch of salt in place of the sugar syrup.',
      'Carajillo: 50 ml Licor 43 over ice, topped with a shot of espresso, the Spanish cousin.',
      'Espresso Rumtini: swap the vodka for a rich aged rum for a deeper, toffee-tinged drink.',
    ],
    pairing: 'After dinner, or to start a big night. Pairs with tiramisu, chocolate brownies, biscotti or a baked cheesecake.',
    prep: [
      'Sugar syrup (1:1): stir equal weights of white sugar and hot water until clear. Keeps a month in the fridge.',
      'Saline solution (20%): dissolve 20 g fine salt in 80 ml warm water. It keeps indefinitely in a dropper bottle.',
      'Warm up your coffee machine and freeze the coupes. Set out 3 coffee beans per glass.',
    ],
    batch: 'For 8: mix 400 ml vodka, 200 ml coffee liqueur and 40 to 80 ml sugar syrup in a bottle and keep it in the freezer. Brew 240 ml espresso (or strong cold brew concentrate) within an hour of serving and keep it cool, not cold. Per drink, shake 80 ml of the mix with 30 ml coffee very hard over ice and double strain. Don’t pre-mix the coffee in: it loses its crema.' },
  { key: 'moscow-mule', name: 'Moscow Mule', taste: 'Spicy · Zesty', description: 'Vodka and fresh lime under a big pour of fiery ginger beer, served ice-cold in a copper mug. Spicy, zesty and endlessly refreshing, with a ginger burn that lingers just long enough.',
    shape: 'mug', glass: 'Copper mug', liquid: '#D8AF67', difficulty: 1, minutes: 2, strength: 'Medium', flavour: { sweet: 2, sour: 2, bitter: 0, boozy: 2, fresh: 4 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '50 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '15 ml' }, { key: 'ginger-beer', alt: ['ginger-ale'], name: 'Spicy ginger beer, chilled', amount: '120 ml' }, { key: 'bitters', name: 'Angostura bitters', amount: '1 dash', optional: true }, { key: 'lime', name: 'Lime wedge, to garnish', amount: '1 wedge', optional: true }, { key: 'mint', name: 'Mint sprig, to garnish', amount: '1 sprig', optional: true }, ice()],
    method: [
      'Put a copper mug (or a highball glass) in the freezer for 10 minutes. Copper chills fast and stays frosty in your hand.',
      'Fill the mug to the top with cubed ice.',
      'Squeeze in 15 ml fresh lime juice.',
      'Add 50 ml vodka.',
      'Top with 120 ml cold, spicy ginger beer, pouring slowly down a bar spoon so it keeps its fizz.',
      'Lift gently from the bottom once with the bar spoon to mix. Add a dash of Angostura on top if you like a spicy depth.',
      'Garnish with a lime wedge and a slapped mint sprig, and serve with a straw.',
    ], garnish: 'Lime wedge and mint sprig',
    story: 'Born in 1941 out of three people with things to sell: John G. Martin of Heublein, who had bought the struggling Smirnoff vodka brand; Jack Morgan, owner of the Cock ’n’ Bull pub in Los Angeles, who was making his own ginger beer; and, by most accounts, Sophie Berezinski, who needed to shift a stock of copper mugs. Martin toured bars with a Polaroid camera, photographing bartenders with the drink and leaving one copy at the bar to show the next. It made vodka famous in America, and the copper mug is now as much a part of the drink as the ginger.',
    tips: [
      'The ginger beer makes or breaks it. Choose a fiery one: Fever-Tree Spiced Orange or Ginger Beer, Bundaberg or Old Jamaica. Ginger ale makes a much softer drink.',
      'Any clean vodka works: Smirnoff is the original, Absolut or Ketel One are a step up.',
      'Fresh lime is essential. Squeeze it straight in, and drop the spent shell in for extra aroma if you like.',
      'Fill the mug right up with ice. The more ice, the slower it melts and the colder it stays.',
      'Don’t stir hard or you knock out the bubbles. One lift from the bottom is enough.',
      'Too sweet: add 5 ml more lime. Not spicy enough: muddle a thin slice of fresh ginger in the mug first.',
    ],
    twists: [
      'Kentucky Mule: swap the vodka for bourbon.',
      'Mexican Mule: swap the vodka for blanco tequila.',
      'Gin-Gin Mule: gin, lime, mint and ginger beer, shaken and topped with soda (Audrey Saunders, Pegu Club, New York).',
      'London Mule: swap the vodka for gin.',
    ],
    pairing: 'An easy afternoon or party drink. Great with spicy food: Thai fishcakes, chicken wings, pork dumplings or salt and pepper squid.',
    prep: [
      'Chill copper mugs (or highballs) in the freezer and keep the ginger beer in the coldest part of the fridge.',
      'Squeeze fresh lime juice, or cut limes into wedges to squeeze straight in.',
      'Keep mint sprigs fresh standing in a glass of cold water.',
    ],
    batch: 'For 8: mix 400 ml vodka and 120 ml fresh lime juice and chill (use within 6 hours). Keep 1 litre of ginger beer cold and unopened. Per drink, pour 65 ml of the mix over a mug full of ice and top with 120 ml ginger beer. For a jug, add the ginger beer just before serving and pour over ice-filled mugs straight away.' },
  { key: 'dark-and-stormy', name: 'Dark ’n’ Stormy', taste: 'Spicy · Deep', description: 'Spicy ginger beer under a dark cloud of rich, molasses-heavy Bermudan rum. Ginger fire, burnt caramel and a squeeze of lime: as dramatic to look at as it is easy to drink.',
    shape: 'highball', glass: 'Highball', liquid: '#B98745', difficulty: 1, minutes: 2, strength: 'Medium', flavour: { sweet: 3, sour: 1, bitter: 0, boozy: 3, fresh: 3 },
    ingredients: [{ key: 'dark-rum', alt: ['spiced-rum'], name: 'Black rum (ideally Gosling’s Black Seal)', amount: '60 ml' }, { key: 'ginger-beer', alt: ['ginger-ale'], name: 'Spicy ginger beer, chilled', amount: '100 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '10 ml', optional: true }, { key: 'lime', name: 'Lime wedge, to garnish', amount: '1 wedge', optional: true }, ice()],
    method: [
      'Put a highball glass in the freezer for a few minutes.',
      'Fill the glass to the top with cubed ice.',
      'Squeeze in 10 ml fresh lime juice if you like it brighter (Bermuda bars are split on it).',
      'Pour in 100 ml cold ginger beer, leaving about 2 cm at the top.',
      'Hold a bar spoon upside down just above the surface and pour 60 ml dark rum slowly over the back of it, so it floats in a dark cloud on top.',
      'Garnish with a lime wedge on the rim and serve with a straw, so the drinker can stir in the storm when they’re ready.',
    ], garnish: 'Lime wedge',
    story: 'Bermuda’s own drink, said to date from just after the First World War, when Gosling’s Black Seal rum met the ginger beer brewed by the Royal Navy on the island. Island lore says an old sailor named it, saying it was the colour of a cloud only a fool would sail under. Gosling Brothers trademarked the name in the US in 1991, so strictly a Dark ’n’ Stormy is made only with Gosling’s rum. Bermuda now treats it as its national drink.',
    tips: [
      'Gosling’s Black Seal is the official rum. Any rich, dark rum works: Myers’s, Kraken or Appleton Estate Signature are good stand-ins.',
      'Pick a fiery ginger beer (Gosling’s own, Fever-Tree, Bundaberg or Old Jamaica). Ginger ale is too mild to stand up to dark rum.',
      'Float the rum slowly over a spoon for the storm-cloud look. Pour it fast and it just mixes in.',
      'Lime is optional in Bermuda, but 10 ml cuts the sweetness of the rum and ginger beautifully.',
      'Fill the glass with ice so the ginger beer stays cold and fizzy.',
      'Too sweet: more lime. Too fiery: swap 30 ml of the ginger beer for soda water.',
    ],
    twists: [
      'Spiced Storm: swap the dark rum for spiced rum.',
      'Dark ’n’ Stormy Royale: top with a splash of dry sparkling wine.',
      'Safe Harbour: Gosling’s with ginger ale instead of ginger beer for a gentler drink.',
    ],
    pairing: 'A summer barbecue or boat drink. Brilliant with jerk chicken, fish cakes, grilled pork or spicy prawns.',
    prep: [
      'Chill the ginger beer well: warm ginger beer goes flat over ice.',
      'Cut limes into wedges; squeeze juice if you’re using it.',
      'Freeze plenty of cubed ice: each drink needs a full glass.',
    ],
    batch: 'This is a build-and-float drink, so don’t mix it ahead. For 8, chill 800 ml ginger beer and set out 480 ml dark rum and 80 ml lime juice. Line up 8 ice-filled glasses, add lime and ginger beer to each, then float 60 ml rum on each one at the table for the show.' },
  { key: 'gin-and-tonic', name: 'Gin & Tonic', taste: 'Crisp · Botanical', description: 'London dry gin and a premium tonic poured over a glass packed with ice, finished with a twist of citrus. Crisp juniper, a clean bitter quinine edge and lively bubbles: simple, but sublime when it’s done right.',
    shape: 'highball', glass: 'Highball', liquid: '#E8EFEA', difficulty: 1, minutes: 2, strength: 'Light', flavour: { sweet: 1, sour: 1, bitter: 2, boozy: 2, fresh: 5 },
    ingredients: [{ key: 'gin', name: 'London dry gin', amount: '50 ml' }, { key: 'tonic-water', name: 'Premium Indian tonic water, chilled', amount: '150 ml' }, { key: 'lime', alt: ['lemon'], name: 'Lime wedge, to squeeze', amount: '1 wedge', optional: true }, { key: 'lemon', name: 'Lemon or grapefruit peel, to express', amount: '1 strip', optional: true }, ice()],
    method: [
      'Put a highball or copa glass in the freezer for 10 minutes, and keep the tonic in the coldest part of the fridge.',
      'Fill the glass right to the top with large, dry cubes of ice. A full glass melts slower, so the drink stays cold and fizzy.',
      'Pour in 50 ml gin and stir it for 5 seconds over the ice to chill it.',
      'Open a fresh bottle or can of tonic and pour 150 ml slowly down a bar spoon (or the inside of the glass) to keep every bubble.',
      'Lift gently once from the bottom with the bar spoon. Don’t stir hard.',
      'Squeeze a lime wedge over the top and drop it in, or express a strip of lemon peel over the glass and tuck it in for a cleaner, aromatic finish.',
    ], garnish: 'Lime wedge or lemon peel',
    story: 'British officers in 19th-century India drank quinine, the anti-malarial from cinchona bark, in sweetened soda water to make it palatable, and added their gin ration to make it better still. Schweppes launched its Indian Tonic Water in 1870. Winston Churchill is said to have claimed the gin and tonic had saved more Englishmen’s lives than all the doctors in the Empire. Spain’s gin-tonic craze of the 2000s, with giant copa glasses and elaborate garnishes, set off the modern premium tonic boom.',
    tips: [
      'Gin: Beefeater or Tanqueray for a classic juniper-forward G&T; Sipsmith or Fords for something more refined; a citrusy gin like Tanqueray No. Ten pairs well with grapefruit peel.',
      'Tonic is two-thirds of the drink: Fever-Tree Indian, Fentimans or Schweppes 1783 are cleaner than budget tonic. Light tonic works if you prefer less sugar.',
      'Use small bottles or cans so every drink gets fresh fizz. A half-empty bottle from yesterday is flat.',
      'The ratio is 1:3. Go 1:2 for a stronger drink, or 1:4 for a long, light one.',
      'Pack the glass with ice. Two or three cubes melt in minutes and water it down; a full glass keeps it cold.',
      'Match the garnish to the gin: lime for classic London dry, pink grapefruit peel for citrus gins, cucumber for Hendrick’s, rosemary for herbal gins.',
    ],
    twists: [
      'Spanish Gin Tonic: serve in a big copa glass with lots of ice, a long lemon peel and a few juniper berries.',
      'Pink G&T: use pink gin with a few raspberries or strawberries and pink grapefruit peel.',
      'Gin Rickey: swap the tonic for soda water and add 15 ml fresh lime juice for a drier drink.',
      'Tonic & Vermouth: use 50 ml dry or blanc vermouth instead of gin for a lighter aperitif.',
    ],
    pairing: 'The anytime drink, perfect before dinner or on a warm evening. Great with salted nuts, crisps, smoked salmon, fish and chips or Indian snacks like samosas and pakoras.',
    prep: [
      'Chill the tonic, the gin and the glasses well ahead. Warm tonic loses its bubbles the moment it hits ice.',
      'Make or buy plenty of large ice cubes; you’ll need a full glass per drink.',
      'Cut lime wedges, or wide lemon or grapefruit peels with a Y-peeler (no white pith).',
    ],
    batch: 'Don’t pre-mix: tonic goes flat. For 8, keep the 400 ml gin in the freezer and 1.2 litres of tonic (ideally 200 ml bottles or cans) in the fridge. Set up a station: ice-filled glasses, 50 ml gin each, then top each glass with fresh tonic and garnish to order.' },
  { key: 'cosmopolitan', name: 'Cosmopolitan', taste: 'Tart · Fruity', description: 'Citrus vodka, Cointreau, fresh lime and a splash of cranberry, shaken pink and finished with a flamed orange twist. Tart, crisp and just fruity enough, and far drier and more grown-up than its reputation.',
    shape: 'coupe', glass: 'Coupe', liquid: '#D7818D', difficulty: 2, minutes: 4, strength: 'Medium', flavour: { sweet: 3, sour: 3, bitter: 0, boozy: 3, fresh: 2 },
    ingredients: [{ key: 'vodka', name: 'Citrus vodka (or plain vodka)', amount: '40 ml' }, { key: 'triple-sec', name: 'Cointreau', amount: '15 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '15 ml' }, { key: 'cranberry-juice', name: 'Cranberry juice', amount: '30 ml' }, { key: 'orange', name: 'Orange peel, to flame or express', amount: '1 coin-sized strip', optional: true }, ice('For shaking')],
    method: [
      'Put a coupe or martini glass in the freezer for at least 10 minutes.',
      'Add 30 ml cranberry juice and 15 ml fresh lime juice to a shaker.',
      'Add 15 ml Cointreau and 40 ml citrus vodka.',
      'Fill the shaker to the top with cubed ice and shake hard for 12 to 15 seconds, until the tin is frosted.',
      'Double strain through the shaker’s strainer and a fine sieve into the chilled glass.',
      'To flame the peel: hold a lit match 5 cm above the drink, then pinch a coin-sized orange peel skin-side towards the flame so the oils spark over the surface.',
      'Rub the peel around the rim and drop it in, or just express it without the flame if you prefer.',
    ], garnish: 'Flamed orange twist',
    story: 'Several bartenders shaped it. Cheryl Cook in South Beach, Miami, is usually credited with the first version in the mid-1980s; Toby Cecchini at The Odeon in New York refined it around 1988 with Absolut Citron, Cointreau, fresh lime and Ocean Spray; and Dale DeGroff popularised the flamed orange garnish at the Rainbow Room. Madonna was photographed sipping one at the Rainbow Room in 1996, and Sex and the City made it the drink of the late ’90s.',
    tips: [
      'Absolut Citron is the original vodka; plain vodka works fine. Ketel One Citroen is a good step up.',
      'Use cranberry juice cocktail, not pure cranberry, which is too tart. The drink should be pale pink, not ruby red, so don’t add more.',
      'Cointreau gives a cleaner orange than cheap triple sec and keeps the drink dry.',
      'Flaming the peel caramelises the oils for a toasty orange aroma; hold it far enough away that you don’t scorch the peel.',
      'Too tart: add 5 ml sugar syrup. Too sweet: add 5 ml lime. Too pink and fruity: cut the cranberry to 20 ml.',
    ],
    twists: [
      'White Cosmo: swap the cranberry for white cranberry or elderflower liqueur and white grape juice.',
      'Cosmo Royale: top with a splash of champagne.',
      'Ruby Cosmo: use pink grapefruit juice instead of cranberry.',
    ],
    pairing: 'A pre-dinner or party drink. Lovely with sushi, smoked salmon blinis, goat’s cheese tartlets or a bowl of salted popcorn.',
    prep: [
      'Chill the coupes in the freezer and keep the cranberry juice in the fridge.',
      'Cut coin-sized orange peels (about 3 cm) with a sharp knife, leaving a little pith so they hold together when flamed.',
      'Squeeze lime juice on the day: it fades after a few hours.',
    ],
    batch: 'For 8: mix 320 ml citrus vodka, 120 ml Cointreau and 240 ml cranberry juice in a bottle and chill. Add 120 ml fresh lime juice on the day. Per drink, shake 100 ml of the mix over ice and strain. For a no-shake party version, add 160 ml cold water to the full batch, keep it in the freezer for an hour, and pour straight into chilled glasses.' },
  { key: 'whiskey-sour', name: 'Whiskey Sour', taste: 'Tart · Silky', description: 'Bourbon, fresh lemon and sugar shaken with egg white into a silky sour with a cloud of foam and a few drops of bitters on top. Warm vanilla and oak, bright lemon and a velvet texture: the best introduction to whiskey cocktails there is.',
    shape: 'rocks', glass: 'Rocks', liquid: '#E6C169', difficulty: 3, minutes: 5, strength: 'Medium', flavour: { sweet: 3, sour: 4, bitter: 1, boozy: 3, fresh: 1 },
    ingredients: [{ key: 'bourbon', alt: ['whiskey', 'scotch', 'rye'], name: 'Bourbon', amount: '50 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '25 ml' }, { key: 'simple-syrup', name: 'Sugar syrup (1:1)', amount: '20 ml' }, { key: 'eggs', name: 'Egg white (or 25 ml aquafaba)', amount: '1 (about 25 ml)', optional: true }, { key: 'bitters', name: 'Angostura bitters, to garnish', amount: '3 drops', optional: true }, { key: 'orange', name: 'Orange slice, to garnish', amount: '½ slice', optional: true }, { key: null, name: 'Cocktail cherry, to garnish', amount: '1', optional: true }, ice()],
    method: [
      'Put a rocks glass in the freezer for a few minutes.',
      'Separate an egg and add the white (about 25 ml) to a shaker. Add 25 ml fresh lemon juice and 20 ml sugar syrup.',
      'Add 50 ml bourbon.',
      'Seal and dry shake (no ice) hard for 15 seconds. This whips the egg white into a foam; hold the lid firmly, as it builds pressure.',
      'Open, fill the shaker to the top with cubed ice, and shake hard again for 12 seconds, until the tin is frosted.',
      'Fill the chilled glass with fresh ice (or one big cube) and double strain the drink over it through a fine sieve, for the smoothest foam.',
      'Let the foam settle for 30 seconds, then drop 3 drops of Angostura onto it. Drag a cocktail stick through them for a pattern if you like.',
      'Add a half orange slice and a cherry on a pick. Taste: if it’s too sharp, add 5 ml syrup next time.',
    ], garnish: 'Angostura drops, orange slice and cherry',
    story: 'Sours are one of the oldest families of mixed drink, descended from sailors’ rations of spirit and citrus. Jerry Thomas printed a Whiskey Sour in his 1862 Bar-Tender’s Guide. Egg white (making it a “Boston Sour”) was an optional extra in old bar books that became the modern default during the cocktail revival. In the US it even has its own day, National Whiskey Sour Day, on 25 August.',
    tips: [
      'Bourbon: Buffalo Trace, Maker’s Mark or Wild Turkey 101 all work well; a high-rye bourbon such as Four Roses gives extra spice.',
      'Egg white is optional but transformative: it softens the acidity and gives a silky texture. Use very fresh eggs, or 25 ml aquafaba (chickpea water) for a vegan foam.',
      'Reverse dry shake for an even thicker foam: shake with ice first, strain out the ice, then shake again without ice.',
      'The ratio is 2:1:¾ (whiskey, lemon, syrup). If it’s too sharp, add 5 ml syrup; too sweet, add 5 ml lemon.',
      'Bitters on top add aroma and look beautiful; they’re there to smell as you sip.',
    ],
    twists: [
      'New York Sour: float 20 ml dry red wine on top for a two-tone sour.',
      'Penicillin: blended Scotch with honey-ginger syrup and lemon, topped with smoky Islay whisky (Sam Ross, Milk & Honey, 2005).',
      'Gold Rush: swap the syrup for 20 ml honey syrup and skip the egg (T.J. Siegal, Milk & Honey).',
      'Amaretto Sour: swap the whiskey for amaretto and some bourbon.',
    ],
    pairing: 'A great pre-dinner sour. Perfect with burgers, fried chicken, smoked ribs, cheese boards, or a slice of lemon tart.',
    prep: [
      'Sugar syrup (1:1): stir equal weights of white sugar and hot water until clear. Keeps a month in the fridge.',
      'Use fresh eggs and keep them cold. Separate the whites into a small jug just before you start.',
      'Squeeze lemons within a few hours of serving and strain out the pips.',
    ],
    batch: 'Never batch the egg white: it must be shaken fresh. For 8, mix 400 ml bourbon and 160 ml sugar syrup in a bottle (keeps for months). On the day, squeeze 200 ml lemon juice. Per drink, put 70 ml of the mix, 25 ml lemon and a fresh egg white in the shaker, dry shake, shake with ice and strain.' },
  { key: 'tom-collins', name: 'Tom Collins', taste: 'Lemony · Fizzy', description: 'Gin, fresh lemon and sugar, shaken and lengthened with plenty of soda in a tall glass packed with ice. A grown-up sparkling lemonade: crisp, light and perfectly balanced.',
    shape: 'highball', glass: 'Collins', liquid: '#F1EDC8', difficulty: 2, minutes: 3, strength: 'Light', flavour: { sweet: 2, sour: 3, bitter: 0, boozy: 2, fresh: 5 },
    ingredients: [{ key: 'gin', name: 'Old Tom or London dry gin', amount: '50 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '25 ml' }, { key: 'simple-syrup', name: 'Sugar syrup (1:1)', amount: '20 ml' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water, chilled', amount: '100 ml' }, { key: 'lemon', name: 'Lemon wheel, to garnish', amount: '1 wheel', optional: true }, { key: null, name: 'Cocktail cherry, to garnish', amount: '1', optional: true }, ice()],
    method: [
      'Put a Collins or tall highball glass in the freezer for a few minutes, and keep the soda in the fridge.',
      'Add 25 ml fresh lemon juice and 20 ml sugar syrup to a shaker.',
      'Add 50 ml gin, fill the shaker with ice and shake briefly for 6 to 8 seconds, just to chill. The soda will do the rest of the diluting.',
      'Fill the glass to the top with fresh cubed ice and strain the drink over it.',
      'Top with 100 ml cold soda water, pouring slowly down a bar spoon so it keeps its bubbles.',
      'Lift gently once from the bottom with the spoon to mix.',
      'Garnish with a lemon wheel and a cherry on a cocktail pick, and serve with a straw.',
    ], garnish: 'Lemon wheel and cherry',
    story: 'Its roots are in a gin punch served by John Collins, head waiter at Limmer’s Hotel in London, in the early 1800s. In 1874 New York fell for the “Great Tom Collins Hoax”, a prank in which people were told a man named Tom Collins had been insulting them in a nearby bar, sending them off to find him. Jerry Thomas printed the Tom Collins in his 1876 guide, made with Old Tom gin, the sweeter style of the time. The tall Collins glass is named after the drink.',
    tips: [
      'Old Tom gin (Hayman’s, Ransom) gives a softer, rounder, more historic drink. London dry (Beefeater, Tanqueray) makes it crisper.',
      'Shake briefly: the soda adds dilution, so you only need to chill, not water down.',
      'Very fresh, very cold soda makes it lively. Use a just-opened small bottle.',
      'Balance to your lemons: if they’re very sharp, take the syrup up to 25 ml; if sweet, bring it down to 15 ml.',
      'Too sweet: add a squeeze of lemon. Too weak: use 80 ml soda instead of 100 ml.',
    ],
    twists: [
      'John Collins: swap the gin for bourbon (or the original Dutch genever).',
      'Vodka Collins: swap the gin for vodka for a cleaner drink.',
      'Elderflower Collins: replace 10 ml of the syrup with 15 ml elderflower liqueur.',
      'Gin Fizz: same ingredients shaken hard, served without ice in a smaller glass with a short top of soda.',
    ],
    pairing: 'A long, light afternoon drink. Lovely with fish and chips, prawn sandwiches, fresh oysters or a summer salad.',
    prep: [
      'Sugar syrup (1:1): stir equal weights of white sugar and hot water until clear. Keeps a month in the fridge.',
      'Cut lemon wheels for garnish and keep them covered in the fridge.',
      'Chill the soda water and freeze plenty of ice: each drink needs a tall glass full.',
    ],
    batch: 'For 8: mix 400 ml gin and 160 ml sugar syrup and chill. Squeeze 200 ml lemon juice on the day and add it to the mix. Per drink, pour 95 ml of the mix over a tall glass of ice and top with 100 ml soda. For a jug, combine the mix with 800 ml soda right before serving and pour over ice.' },
  { key: 'paloma', name: 'Paloma', taste: 'Bright · Tangy', description: 'Blanco tequila and fresh lime topped with grapefruit soda over ice, with a pinch of salt to make it sing. Tangy, bittersweet and sparkling: Mexico’s favourite tequila drink, and easier and more refreshing than a Margarita.',
    shape: 'highball', glass: 'Highball', liquid: '#F2B7A6', difficulty: 1, minutes: 3, strength: 'Medium', flavour: { sweet: 2, sour: 3, bitter: 1, boozy: 2, fresh: 5 },
    ingredients: [{ key: 'tequila', name: 'Blanco tequila (100% agave)', amount: '50 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '15 ml' }, { key: 'grapefruit-soda', alt: ['grapefruit-juice'], name: 'Grapefruit soda (Jarritos Toronja, Ting or Fever-Tree)', amount: '120 ml' }, { key: null, name: 'Salt', amount: 'A pinch, plus some for the rim', optional: true }, { key: 'grapefruit', name: 'Grapefruit wedge, to garnish', amount: '1 wedge', optional: true }, ice()],
    method: [
      'Chill a highball glass in the freezer for a few minutes, and keep the grapefruit soda in the fridge.',
      'For a salt rim, run a lime wedge around the outside of the rim and roll it in flaky salt (or a mix of salt and Tajín). Tap off the excess.',
      'Fill the glass to the top with cubed ice.',
      'Add 15 ml fresh lime juice and a small pinch of salt: it brightens the grapefruit and the agave.',
      'Add 50 ml blanco tequila and stir for 5 seconds to chill it.',
      'Top with 120 ml cold grapefruit soda, pouring slowly so it keeps its fizz, then lift gently once from the bottom.',
      'Tuck a grapefruit wedge on the rim and serve with a straw.',
    ], garnish: 'Grapefruit wedge and a salt rim',
    story: 'Its origins are hazy and no reliable creator is known. The Paloma (“dove”) is a Mexican home and cantina drink that took off as grapefruit sodas like Squirt and Jarritos Toronja spread through Mexico from the 1950s. In Mexico it’s far more commonly ordered than the Margarita, and it’s often made with tequila and Squirt straight from the bottle.',
    tips: [
      'Use 100% agave blanco tequila: Olmeca Altos, Espolòn or Cimarrón. A reposado makes a rounder, warmer Paloma.',
      'Grapefruit soda varies: Jarritos Toronja is sweet and classic, Ting is tart and Caribbean, Fever-Tree Pink Grapefruit is drier and less sweet.',
      'The pinch of salt in the drink is the secret: it makes the grapefruit taste juicier and tames the bitterness.',
      'For a fresher, less sweet version, use 60 ml fresh pink grapefruit juice, 10 ml agave syrup and 60 ml soda water instead of grapefruit soda.',
      'Too sweet: add 5 ml more lime. Too bitter: add 5 ml agave syrup.',
    ],
    twists: [
      'Fresh Paloma: 60 ml fresh pink grapefruit juice, 10 ml agave and soda water instead of grapefruit soda.',
      'Mezcal Paloma: swap half the tequila for mezcal for a smoky edge.',
      'Spicy Paloma: muddle 2 slices of jalapeño in the glass, or rim it with Tajín.',
      'Cantarito: tequila with orange, lime and grapefruit juice and grapefruit soda, served in a clay pot in Jalisco.',
    ],
    pairing: 'A sunny afternoon drink. Perfect with tacos al pastor, fish tacos, ceviche, guacamole or spicy grilled chicken.',
    prep: [
      'Chill the grapefruit soda and the glasses well ahead.',
      'Set out a saucer of flaky salt (mixed half and half with Tajín if you like it spicy) for the rims.',
      'Cut grapefruit wedges and squeeze fresh lime juice on the day.',
    ],
    batch: 'For 8: mix 400 ml tequila, 120 ml lime juice and a teaspoon of salt in a jug and chill (use within 6 hours). Keep 1 litre of grapefruit soda cold. Per drink, pour 65 ml of the mix over a salt-rimmed glass of ice and top with 120 ml soda. For a jug, add the soda just before serving.' },
  { key: 'pina-colada', name: 'Piña Colada', taste: 'Creamy · Tropical', description: 'White rum, pineapple and sweet cream of coconut blended with ice until thick, smooth and frosty. Pure holiday in a glass: creamy coconut, juicy pineapple and a squeeze of lime to keep it bright.',
    shape: 'highball', glass: 'Hurricane', liquid: '#F3E6B8', difficulty: 2, minutes: 5, strength: 'Medium', flavour: { sweet: 5, sour: 1, bitter: 0, boozy: 2, fresh: 2 },
    ingredients: [{ key: 'white-rum', alt: ['dark-rum', 'spiced-rum'], name: 'White rum (Puerto Rican style)', amount: '50 ml' }, { key: 'pineapple-juice', name: 'Pineapple juice, chilled', amount: '90 ml' }, { key: 'coconut-cream', name: 'Cream of coconut (Coco López)', amount: '30 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '10 ml', optional: true }, { key: 'dark-rum', name: 'Dark rum float', amount: '10 ml', optional: true }, { key: 'pineapple', name: 'Pineapple wedge, to garnish', amount: '1 wedge', optional: true }, { key: null, name: 'Cocktail cherry, to garnish', amount: '1', optional: true }, ice('1 cup (about 150 g), for blending')],
    method: [
      'Put a hurricane or tall glass in the freezer for 10 minutes.',
      'Shake the can of cream of coconut well (it separates), then add 30 ml to a blender.',
      'Add 90 ml cold pineapple juice and 10 ml fresh lime juice: the lime cuts through the sweetness.',
      'Add 50 ml white rum and 1 cup (about 150 g) of ice cubes.',
      'Blend on high for 15 to 20 seconds, until smooth and thick, with no ice chunks rattling.',
      'Pour into the chilled glass. For extra depth, float 10 ml dark rum on top by pouring it slowly over the back of a spoon.',
      'Garnish with a pineapple wedge and a cherry on a pick, and serve straight away with a straw.',
    ], garnish: 'Pineapple wedge and cherry',
    story: 'Ramón “Monchito” Marrero at the Caribe Hilton in San Juan, Puerto Rico, is most often credited with creating it in 1954, the same year Ramón López Irizarry launched Coco López cream of coconut, which made it possible. A fellow Hilton bartender, Ricardo García, and the Barrachina restaurant in Old San Juan (Ramón Portas Mingot, 1963) also claim it. Puerto Rico made it the national drink in 1978, and Rupert Holmes’s 1979 hit Escape (The Piña Colada Song) made it world-famous.',
    tips: [
      'Cream of coconut (Coco López, Goya) is sweetened and thick; it is not the same as coconut cream or coconut milk, which make a bland, chalky drink.',
      'Rum: Don Q Cristal or Bacardí Carta Blanca are the Puerto Rican classics. Swap 20 ml for a dark rum like Appleton or Plantation Original Dark for more flavour.',
      'Don’t over-ice the blender: too much ice makes a bland slushy. You want it thick but pourable.',
      'No blender? Shake everything hard with ice and strain over crushed ice: lighter, but delicious.',
      'Too sweet: add 5 ml more lime. Too thin: add a few more ice cubes and blend again.',
    ],
    twists: [
      'Painkiller: dark Navy rum, pineapple, orange and cream of coconut over crushed ice with nutmeg (Soggy Dollar Bar, British Virgin Islands).',
      'Chi Chi: swap the rum for vodka.',
      'Lava Flow: blend with 4 strawberries and pour the strawberry mix in first for red swirls.',
      'Virgin Colada: leave out the rum and add 30 ml more pineapple juice.',
    ],
    pairing: 'A beach or pool drink, or dessert on a hot night. Great with jerk chicken, coconut prawns, grilled pineapple or fish tacos.',
    prep: [
      'Chill the pineapple juice and shake the cream of coconut well; once opened, transfer it to a jar and keep it in the fridge for up to a week.',
      'Freeze plenty of ice: each drink needs about a cup.',
      'Cut pineapple wedges for garnish and keep them covered in the fridge.',
    ],
    batch: 'For 8: mix 400 ml rum, 720 ml pineapple juice, 240 ml cream of coconut and 80 ml lime juice in a jug and chill (it keeps 1 day). To serve, blend in two or three batches, 2 cups of the mix with 2 to 3 cups of ice each time, and pour straight into chilled glasses. For a no-blender party, shake per drink or pour over crushed ice.' },
  { key: 'manhattan', name: 'Manhattan', taste: 'Rich · Velvety', description: 'Rye whiskey, sweet vermouth and Angostura, stirred until silky and served straight up with a dark cherry. Spicy, rich and velvety, with dried fruit, vanilla and a long, warm finish.',
    shape: 'coupe', glass: 'Coupe', liquid: '#9C4A2A', difficulty: 2, minutes: 4, strength: 'Strong', flavour: { sweet: 3, sour: 0, bitter: 2, boozy: 5, fresh: 0 },
    ingredients: [{ key: 'rye', alt: ['bourbon', 'whiskey'], name: 'Rye whiskey (or bourbon)', amount: '60 ml' }, { key: 'sweet-vermouth', name: 'Italian sweet vermouth', amount: '30 ml' }, { key: 'bitters', name: 'Angostura bitters', amount: '2 dashes' }, { key: 'bitters', name: 'Orange bitters', amount: '1 dash', optional: true }, { key: null, name: 'Cocktail cherry (Luxardo or brandied), to garnish', amount: '1', optional: true }, { key: 'orange', name: 'Orange peel, to express', amount: '1 strip', optional: true }, ice('For stirring')],
    method: [
      'Put a coupe or Nick & Nora glass in the freezer for at least 10 minutes.',
      'Add 2 dashes of Angostura and 1 dash of orange bitters to a mixing glass.',
      'Add 30 ml sweet vermouth, then 60 ml rye whiskey.',
      'Fill the mixing glass three-quarters full with cubed ice.',
      'Stir smoothly with a bar spoon for 25 to 30 seconds, until the outside of the mixing glass beads with condensation and the drink tastes softer.',
      'Strain through a julep or Hawthorne strainer into the chilled glass.',
      'Drop a cherry into the glass. If you like, express an orange peel over the top and discard it for a brighter aroma.',
    ], garnish: 'Cocktail cherry',
    story: 'Born in New York in the 1870s or ’80s, possibly at the Manhattan Club. The popular tale that it was invented for a party thrown by Jennie Jerome (Winston Churchill’s mother) in 1874 is a myth: she was in England at the time, about to give birth to Winston. Early recipes used rye and often equal parts vermouth; the 2:1 ratio became the standard in the 20th century. It spawned a family of classics, from the Rob Roy to the Brooklyn and the Red Hook.',
    tips: [
      'Rye gives a spicier, drier Manhattan: Rittenhouse, Wild Turkey Rye or Sazerac Rye. Bourbon (Buffalo Trace, Woodford) makes it rounder and sweeter.',
      'Vermouth is a third of the drink: Cocchi di Torino or Carpano Antica make it plush; Martini Rosso is lighter. Keep opened vermouth in the fridge.',
      'Always stir, never shake: shaking clouds it and leaves ice shards in a drink that should be clear and silky.',
      'Use a proper cocktail cherry (Luxardo Maraschino or brandied), not a bright red glacé cherry.',
      'Too sweet: go 65 ml whiskey to 25 ml vermouth. Too hot: stir 10 seconds longer.',
    ],
    twists: [
      'Perfect Manhattan: split the vermouth into 15 ml sweet and 15 ml dry, with a lemon twist.',
      'Rob Roy: swap the rye for blended Scotch.',
      'Black Manhattan: swap the vermouth for Averna amaro (Todd Smith, Bourbon & Branch, San Francisco).',
      'Brooklyn: rye, dry vermouth, maraschino and a dash of amaro.',
    ],
    pairing: 'A classic before-dinner drink, or a nightcap. Pairs with steak, roast beef, salted nuts, blue cheese or dark chocolate.',
    prep: [
      'Chill the coupes in the freezer and keep your vermouth in the fridge.',
      'Have proper cocktail cherries ready (Luxardo or brandied), with a pick for each glass.',
      'Use plenty of fresh, dry ice for stirring: wet ice over-dilutes.',
    ],
    batch: 'For 8: mix 480 ml rye, 240 ml sweet vermouth, 16 dashes Angostura, 8 dashes orange bitters and 170 ml cold water (the stirring dilution) in a bottle. Keep in the freezer for up to 2 weeks. Pour 110 ml straight into each chilled coupe and add a cherry.' },
  { key: 'dry-martini', name: 'Dry Martini', taste: 'Dry · Clean', description: 'London dry gin and a measure of dry vermouth, stirred ice-cold and served straight up with a lemon twist or an olive. Crisp, clean and aromatic: the most elegant drink there is.',
    shape: 'coupe', glass: 'Martini glass', liquid: '#EEF0E6', difficulty: 2, minutes: 4, strength: 'Strong', flavour: { sweet: 0, sour: 0, bitter: 1, boozy: 5, fresh: 2 },
    ingredients: [{ key: 'gin', alt: ['vodka'], name: 'London dry gin', amount: '60 ml' }, { key: 'dry-vermouth', name: 'Dry vermouth (French)', amount: '15 ml' }, { key: 'bitters', name: 'Orange bitters', amount: '1 dash', optional: true }, { key: 'lemon', name: 'Lemon peel, to express', amount: '1 strip', optional: true }, { key: null, name: 'Green olive, to garnish', amount: '1 or 3', optional: true }, ice('For stirring')],
    method: [
      'Put a martini glass or coupe in the freezer for at least 15 minutes, and keep the gin in the freezer too if you can.',
      'Add 15 ml dry vermouth and 1 dash of orange bitters to a mixing glass.',
      'Add 60 ml London dry gin.',
      'Fill the mixing glass three-quarters full with cubed ice and stir smoothly for 30 seconds, until the outside is frosty and beaded with condensation.',
      'Strain through a julep or Hawthorne strainer into the frozen glass.',
      'For a twist, cut a strip of lemon peel, hold it skin-side down over the glass and pinch it to spray the oils, then rub it on the rim.',
      'Drop in the twist, or skip it and add a green olive (or three) on a pick instead.',
    ], garnish: 'Lemon twist or an olive',
    story: 'The Martini evolved from the Martinez, a sweet gin and vermouth drink in New York and San Francisco bar books of the 1880s. As London dry gin and French dry vermouth took over, it became drier, and a 1911 claim credits Martini di Arma di Taggia at New York’s Knickerbocker Hotel with an early dry version. Through the 20th century the vermouth kept shrinking, to Churchill’s famous bow in the direction of France. The cocktail revival brought vermouth back: today most top bars serve it around 4:1 or 5:1.',
    tips: [
      'Gin: Tanqueray, Beefeater or Plymouth for a classic Martini; Sipsmith or Fords for something more refined. Vodka works too, but it’s a different drink.',
      'Fresh vermouth is everything: Dolin Dry or Noilly Prat Original Dry. An open bottle keeps a month in the fridge; warm, old vermouth makes it taste stale.',
      'This spec uses 15 ml vermouth (4:1), a little wetter than the old 6:1 house standard. For drier, use 10 ml; for a classic 1930s style, 20 ml.',
      'Stir, don’t shake: stirring keeps it crystal clear and silky. Bond’s shaken version is cloudy and watery.',
      'Everything cold: frozen glass, gin from the freezer and plenty of ice. A Martini should be painfully cold.',
      'Twist or olive: lemon makes it bright and aromatic; olives make it savoury. Rinse olives first unless you want it dirty.',
    ],
    twists: [
      'Dirty Martini: add 10 to 15 ml olive brine and garnish with olives.',
      'Gibson: garnish with a pickled cocktail onion instead.',
      'Vesper: 45 ml gin, 15 ml vodka and 7.5 ml Lillet Blanc, shaken, with a lemon peel (Ian Fleming, Casino Royale, 1953).',
      '50/50 Martini: equal parts gin and dry vermouth for a softer, lower-alcohol drink.',
    ],
    pairing: 'Before dinner, or with a seafood platter. Brilliant with oysters, smoked salmon, salted almonds, olives or a plate of fried calamari.',
    prep: [
      'Freeze the gin and the glasses for at least an hour before serving.',
      'Keep dry vermouth in the fridge, and buy small bottles if you don’t use much.',
      'Cut wide lemon peels with a Y-peeler, no white pith, or rinse a few olives and put them on picks.',
    ],
    batch: 'Martinis batch perfectly. For 8: mix 480 ml gin, 120 ml dry vermouth, 8 dashes orange bitters and 120 ml cold water (the stirring dilution) in a bottle. Keep it in the freezer overnight; it won’t freeze. Pour 90 ml straight into each frozen glass and garnish with a twist or olive.' },
  { key: 'french-75', name: 'French 75', taste: 'Bubbly · Lemony', description: 'Gin, fresh lemon and sugar, shaken and topped with chilled champagne in a flute. Bright, lemony and dangerously easy: it hits like the field gun it’s named after.',
    shape: 'wine', glass: 'Flute', liquid: '#F0E3A8', difficulty: 2, minutes: 4, strength: 'Medium', flavour: { sweet: 2, sour: 3, bitter: 0, boozy: 3, fresh: 4 },
    ingredients: [{ key: 'gin', name: 'London dry gin', amount: '30 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '15 ml' }, { key: 'simple-syrup', name: 'Sugar syrup (1:1)', amount: '10 ml' }, { key: 'champagne', alt: ['prosecco'], name: 'Brut champagne, chilled', amount: '60 ml' }, { key: 'lemon', name: 'Long lemon twist, to garnish', amount: '1', optional: true }, ice('For shaking')],
    method: [
      'Chill a champagne flute in the freezer for 10 minutes, and keep the champagne in the fridge.',
      'Add 15 ml fresh lemon juice and 10 ml sugar syrup to a shaker.',
      'Add 30 ml gin, fill the shaker with ice and shake hard for 10 seconds, until the tin is frosted.',
      'Double strain through a fine sieve into the chilled flute, so no ice shards kill the bubbles.',
      'Slowly top with 60 ml cold champagne, pouring down the inside of the tilted glass so it doesn’t foam over.',
      'Express a long lemon twist over the glass, skin-side down, then drop it in.',
    ], garnish: 'Long lemon twist',
    story: 'Named after the French 75 mm field gun of the First World War, because it hits with similar force. An early version (with calvados and grenadine) appeared in Harry MacElhone’s 1922 ABC of Mixing Cocktails; the gin, lemon, sugar and champagne version became standard after Harry Craddock’s Savoy Cocktail Book of 1930. It appears in the 1942 film Casablanca, ordered at Rick’s Café. In New Orleans, Arnaud’s French 75 Bar serves it with cognac, as many locals prefer.',
    tips: [
      'Use a brut champagne or crémant; prosecco works but makes it sweeter, so cut the syrup to 5 ml.',
      'A crisp, citrusy London dry gin like Tanqueray or Beefeater suits it best. Try cognac for a richer, rounder drink.',
      'Double straining keeps ice shards out, so the bubbles last longer.',
      'Pour the champagne slowly and at an angle; never stir hard, or you’ll lose the fizz.',
      'Too sharp: add 5 ml more syrup. Too sweet: add 5 ml more lemon or a little more champagne.',
    ],
    twists: [
      'French 76: swap the gin for vodka.',
      'French 95: swap the gin for bourbon.',
      'Cognac 75: swap the gin for cognac, as served at Arnaud’s French 75 Bar in New Orleans.',
      'Elderflower 75: replace the syrup with 10 ml elderflower liqueur.',
    ],
    pairing: 'Brunch, celebrations or the start of a dinner party. Perfect with oysters, smoked salmon, eggs Benedict or a cheese soufflé.',
    prep: [
      'Sugar syrup (1:1): stir equal weights of white sugar and hot water until clear. Keeps a month in the fridge.',
      'Chill the champagne for at least 3 hours, and the flutes for 10 minutes in the freezer.',
      'Cut long lemon twists with a Y-peeler and keep them under a damp paper towel.',
    ],
    batch: 'For 8: mix 240 ml gin and 80 ml sugar syrup and chill. Squeeze 120 ml lemon juice on the day and add it to the mix. Per drink, shake 55 ml of the mix over ice, strain into a flute and top with 60 ml champagne. For a no-shake version, add 60 ml cold water to the full mix, chill well, pour 60 ml into each flute and top with champagne. One 750 ml bottle serves 8 to 10.' },
  { key: 'caipirinha', name: 'Caipirinha', taste: 'Zesty · Raw', description: 'Fresh lime and sugar muddled together, topped with cachaça and crushed ice. Zesty, grassy and wonderfully raw, with lime oil in every sip: Brazil’s national cocktail.',
    shape: 'rocks', glass: 'Rocks', liquid: '#DCE7A8', difficulty: 2, minutes: 4, strength: 'Strong', flavour: { sweet: 3, sour: 4, bitter: 0, boozy: 4, fresh: 3 },
    ingredients: [{ key: 'cachaca', name: 'Cachaça (unaged or lightly aged)', amount: '50 ml' }, { key: 'lime', name: 'Fresh lime', amount: '½ lime, cut into 4 wedges' }, { key: 'simple-syrup', name: 'White caster sugar (or 15 ml sugar syrup)', amount: '2 tsp' }, ice('Crushed')],
    method: [
      'Roll a lime firmly on the board to loosen the juice, then cut off the ends and halve it lengthways.',
      'Cut out the white pith running down the centre of one half (it’s bitter), then cut that half into 4 wedges.',
      'Put the 4 lime wedges skin-side up in a sturdy rocks glass and sprinkle over 2 tsp caster sugar.',
      'Muddle firmly for about 10 seconds: the sugar grinds against the skin and releases the oils as well as the juice.',
      'Add 50 ml cachaça and stir to dissolve the sugar.',
      'Fill the glass to the top with crushed ice and stir from the bottom up for 10 seconds, until the glass frosts.',
      'Top with a little more crushed ice and serve with a short straw. Taste: if it’s too sharp, stir in a little more sugar.',
    ], garnish: 'Lime wedges in the glass',
    story: 'Born in the Brazilian countryside in the early 20th century. A popular story ties it to São Paulo state around 1918, when a folk remedy of cachaça, lime, garlic and honey was taken against the Spanish flu, until someone dropped the garlic and added ice and sugar. The name is a diminutive of caipira, a word for country people. Brazil legally defined the drink in 2003, and it’s the country’s national cocktail.',
    tips: [
      'Cachaça is made from fresh sugar cane juice, so it’s grassier than rum: Leblon, Novo Fogo or Yaguara Branca are great; Avuá Prata is superb.',
      'Granulated or caster sugar is traditional: it acts as an abrasive, pulling oil from the lime skin. Syrup works but loses some aroma.',
      'Cut out the pith from the centre of the lime, or the drink turns bitter.',
      'Muddle firmly but don’t smash the peel to pulp, or you get bitter skin flavours.',
      'Crushed ice is essential: it chills and dilutes the strong drink quickly.',
      'Too sour: add ½ tsp sugar. Too sweet: squeeze in a little more lime.',
    ],
    twists: [
      'Caipiroska: swap the cachaça for vodka.',
      'Caipifruta: muddle in a handful of passion fruit, strawberries or pineapple with the lime.',
      'Caipiríssima: swap the cachaça for white rum.',
      'Batida: blend cachaça with fruit juice and condensed milk.',
    ],
    pairing: 'A Brazilian barbecue (churrasco) drink. Lovely with grilled meat, pão de queijo, fried snacks or feijoada.',
    prep: [
      'Crush plenty of ice: wrap cubes in a tea towel and bash with a rolling pin. Keep in the freezer.',
      'Choose fresh, heavy limes with thin skins; they have the most juice and the least bitterness.',
      'Use a sturdy rocks glass that can take muddling, or muddle in a shaker and pour it all in.',
    ],
    batch: 'Caipirinhas are best muddled to order, as the lime oils fade fast. For 8, prep ahead: cut 4 limes into 32 de-pithed wedges, measure 16 tsp sugar and chill 400 ml cachaça. For a quick party version, muddle all the wedges with the sugar in a jug, add the cachaça, stir well, and pour over glasses packed with crushed ice.' },
  { key: 'cuba-libre', name: 'Cuba Libre', taste: 'Sweet · Zesty', description: 'Rum and ice-cold cola with a generous squeeze of fresh lime. The lime turns a simple rum and Coke into a proper cocktail: sweet, zesty and refreshing.',
    shape: 'highball', glass: 'Highball', liquid: '#5B3A2A', difficulty: 1, minutes: 2, strength: 'Medium', flavour: { sweet: 4, sour: 1, bitter: 0, boozy: 2, fresh: 3 },
    ingredients: [{ key: 'white-rum', alt: ['dark-rum', 'spiced-rum'], name: 'White or lightly aged rum', amount: '50 ml' }, { key: 'coke', alt: ['diet-coke'], name: 'Coca-Cola (Mexican cane sugar Coke is best), chilled', amount: '120 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '10 ml' }, { key: 'bitters', name: 'Angostura bitters', amount: '2 dashes', optional: true }, { key: 'lime', name: 'Lime wedge, to garnish', amount: '1 wedge', optional: true }, ice()],
    method: [
      'Put a highball glass in the freezer for a few minutes, and keep the cola in the fridge.',
      'Cut a lime into quarters. Squeeze 10 ml of juice (about one quarter) into the glass and drop in the spent shell for extra lime oil.',
      'Fill the glass to the top with cubed ice.',
      'Add 50 ml rum, plus 2 dashes of Angostura if you like extra spice.',
      'Top with 120 ml cold cola, pouring slowly so it keeps its fizz.',
      'Lift gently once from the bottom with a bar spoon and garnish with a fresh lime wedge.',
    ], garnish: 'Lime wedge',
    story: 'Rum and Coca-Cola were first mixed in Havana around 1900, after the Spanish-American War, when American soldiers and Cuban locals toasted “¡Por Cuba libre!” (to a free Cuba). The best-known account, from a 1960s affidavit by Fausto Rodríguez, was used in Bacardí advertising. The Andrews Sisters’ 1945 hit Rum and Coca-Cola made it famous worldwide. Bacardí still promotes it as one of the most popular rum drinks in the world.',
    tips: [
      'Rum: Havana Club 3 Años or Bacardí Carta Blanca are classic; an aged rum such as Havana Club 7 or Plantation 5 makes it richer.',
      'Mexican Coca-Cola, made with cane sugar, tastes cleaner and less cloying than corn-syrup cola.',
      'The lime is what makes it a Cuba Libre, not a rum and Coke. Squeeze it and drop the shell in for the oils.',
      'Angostura is a bartender’s trick: two dashes add spice and cut the sweetness.',
      'Keep the ratio at about 1:2½. More cola and it tastes like soft drink; less and it’s harsh.',
    ],
    twists: [
      'Cuba Pintada: equal parts rum and cola, plus a little soda.',
      'Cuba Libre Spiced: use spiced rum and add a cinnamon stick.',
      'Kalimotxo: red wine and cola, the Basque Country’s favourite.',
    ],
    pairing: 'An easy party or barbecue drink. Great with Cuban sandwiches, pulled pork, burgers or salty snacks.',
    prep: [
      'Chill the cola well and buy small bottles or cans so every drink is fizzy.',
      'Cut limes into quarters and keep them covered in the fridge.',
      'Freeze plenty of ice: each drink needs a full glass.',
    ],
    batch: 'Don’t premix the cola: it goes flat. For 8, set out 400 ml rum, 8 limes cut into quarters and 1 litre of cold cola. Build each drink in its glass: squeeze a lime quarter in, add ice, 50 ml rum and top with 120 ml cola.' },
  { key: 'screwdriver', name: 'Screwdriver', taste: 'Juicy · Easy', description: 'Vodka and freshly squeezed orange juice over plenty of ice. Sweet, juicy and bright, with a clean kick: proof that two ingredients are enough when one of them is fresh.',
    shape: 'highball', glass: 'Highball', liquid: '#F2A83F', difficulty: 1, minutes: 3, strength: 'Light', flavour: { sweet: 3, sour: 2, bitter: 0, boozy: 2, fresh: 4 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '50 ml' }, { key: 'orange-juice', name: 'Freshly squeezed orange juice, chilled', amount: '120 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '5 ml', optional: true }, { key: 'bitters', name: 'Orange or Angostura bitters', amount: '1 dash', optional: true }, { key: 'orange', name: 'Orange slice, to garnish', amount: '1 slice', optional: true }, ice()],
    method: [
      'Squeeze 2 or 3 oranges (about 120 ml) and strain out the pips. Chill the juice for 10 minutes if the oranges were at room temperature.',
      'Put a highball glass in the freezer for a few minutes, then fill it to the top with cubed ice.',
      'Pour in 50 ml vodka.',
      'Add 5 ml lemon juice if your oranges are very sweet: it brightens the drink without making it sour.',
      'Top with 120 ml cold orange juice.',
      'Stir from the bottom for 5 seconds to mix, and add a dash of bitters on top for a little depth if you like.',
      'Tuck an orange slice into the glass and serve with a straw.',
    ], garnish: 'Orange slice',
    story: 'The name is usually explained by a story of American oil workers in the Persian Gulf (or Turkey) in the late 1940s secretly adding vodka to their orange juice and stirring it with a screwdriver. Nobody has proven it, but Time magazine was already mentioning the drink by name in 1949. It became a symbol of the vodka boom that followed, and the parent of a whole family of orange-juice drinks, from the Harvey Wallbanger to the Fuzzy Navel.',
    tips: [
      'Fresh juice transforms it. Carton juice tastes flat; if you must use it, choose not-from-concentrate and add 5 ml lemon.',
      'Valencia or blood oranges make the most flavourful juice; navel oranges are sweeter but turn bitter after an hour.',
      'Any clean vodka works: Smirnoff, Absolut or Ketel One. Save the fancy bottles for a Martini.',
      'Keep it cold: chilled juice and a glass full of ice means less melting and a brighter drink.',
      'Too sweet: add a squeeze of lemon. Too strong: add 30 ml more orange juice.',
    ],
    twists: [
      'Harvey Wallbanger: float 15 ml Galliano on top.',
      'Fuzzy Navel: swap the vodka for peach schnapps.',
      'Sloe Screw: swap half the vodka for sloe gin.',
      'Blood Orange Screwdriver: use fresh blood orange juice for a deep red, berry-tinged drink.',
    ],
    pairing: 'Brunch and lazy weekend mornings. Great with eggs Benedict, pancakes, a bacon sandwich or fresh fruit.',
    prep: [
      'Squeeze the oranges no more than a few hours ahead and keep the juice covered in the fridge.',
      'Chill the vodka in the freezer and the glasses for a few minutes.',
      'Cut orange slices for garnish.',
    ],
    batch: 'For 8: squeeze about 1 litre of orange juice (around 20 oranges) on the day. Mix it with 400 ml chilled vodka (and 40 ml lemon juice if the oranges are sweet) in a jug, keep in the fridge, and pour over ice-filled glasses within 3 hours.' },
  { key: 'sea-breeze', name: 'Sea Breeze', taste: 'Tart · Refreshing', description: 'Vodka with cranberry and pink grapefruit juice, served long over ice. Tart, slightly bitter and very refreshing, with a gorgeous sunset blush.',
    shape: 'highball', glass: 'Highball', liquid: '#DC8F98', difficulty: 1, minutes: 2, strength: 'Light', flavour: { sweet: 2, sour: 3, bitter: 1, boozy: 2, fresh: 4 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '40 ml' }, { key: 'cranberry-juice', name: 'Cranberry juice, chilled', amount: '120 ml' }, { key: 'grapefruit-juice', name: 'Fresh pink grapefruit juice', amount: '30 ml' }, { key: 'lime', name: 'Lime wedge, to garnish', amount: '1 wedge', optional: true }, ice()],
    method: [
      'Put a highball glass in the freezer for a few minutes.',
      'Squeeze 30 ml fresh pink grapefruit juice (about a quarter of a grapefruit) and strain it.',
      'Fill the glass to the top with cubed ice.',
      'Add 40 ml vodka, then 120 ml cold cranberry juice.',
      'Pour 30 ml grapefruit juice slowly on top, so it settles in a pale layer over the red.',
      'Squeeze a lime wedge over the glass and drop it in; give it a quick stir before you drink.',
    ], garnish: 'Lime wedge',
    story: 'An earlier Sea Breeze of the 1920s and ’30s was made with gin and grenadine. The vodka, cranberry and grapefruit version we drink today took off in the 1960s and ’70s, helped along by Ocean Spray, the cranberry growers’ cooperative, which printed recipes for cranberry cocktails on its packaging. It became one of the defining drinks of the 1980s and is on the IBA list of official cocktails.',
    tips: [
      'Use cranberry juice cocktail (Ocean Spray) rather than 100% cranberry, which is very tart.',
      'Fresh pink grapefruit juice makes a big difference: brighter, less bitter and more fragrant than carton juice.',
      'For a frothier, more integrated drink, shake everything with ice and strain over fresh ice.',
      'Swap the vodka for a citrus vodka (Absolut Citron) to bring out the grapefruit.',
      'Too tart: add 10 ml sugar syrup. Too sweet: add more grapefruit and a squeeze of lime.',
    ],
    twists: [
      'Bay Breeze: swap the grapefruit for pineapple juice.',
      'Cape Codder: drop the grapefruit for a simple vodka-cranberry.',
      'Salty Dog: vodka and grapefruit with a salt rim.',
      'Madras: swap the grapefruit for orange juice.',
    ],
    pairing: 'Summer afternoons and beach holidays. Great with grilled fish, prawn salads or a cheese board.',
    prep: [
      'Chill the cranberry juice and the vodka well ahead.',
      'Squeeze the pink grapefruit juice within a few hours of serving.',
      'Cut lime wedges for garnish.',
    ],
    batch: 'For 8: mix 320 ml vodka, 960 ml cranberry juice and 240 ml fresh pink grapefruit juice in a jug and chill (use within 6 hours). Pour 190 ml over each ice-filled glass and add a lime wedge.' },
  { key: 'tequila-sunrise', name: 'Tequila Sunrise', taste: 'Fruity · Sunny', description: 'Tequila and fresh orange juice with grenadine sinking to the bottom to make a red-to-gold sunrise. Juicy, sweet and fruity, and one of the prettiest drinks you can make.',
    shape: 'highball', glass: 'Highball', liquid: '#EF9639', difficulty: 1, minutes: 3, strength: 'Medium', flavour: { sweet: 4, sour: 1, bitter: 0, boozy: 2, fresh: 3 },
    ingredients: [{ key: 'tequila', name: 'Blanco tequila (100% agave)', amount: '45 ml' }, { key: 'orange-juice', name: 'Freshly squeezed orange juice', amount: '90 ml' }, { key: 'grenadine', name: 'Grenadine (ideally homemade)', amount: '15 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '5 ml', optional: true }, { key: 'orange', name: 'Orange slice, to garnish', amount: '1 slice', optional: true }, { key: null, name: 'Cocktail cherry, to garnish', amount: '1', optional: true }, ice()],
    method: [
      'Put a highball glass in the freezer for a few minutes.',
      'Fill the glass to the top with cubed ice.',
      'Add 45 ml tequila, 90 ml fresh orange juice and 5 ml lime juice if your oranges are sweet. Stir for 5 seconds.',
      'Hold a bar spoon against the inside of the glass, just above the ice, and pour 15 ml grenadine slowly down it.',
      'Let the grenadine sink to the bottom by itself and spread upwards: that’s your sunrise. Don’t stir.',
      'Garnish with an orange slice and a cherry, and serve with a straw so the drinker can stir it when they’re ready.',
    ], garnish: 'Orange slice and cherry',
    story: 'The first Tequila Sunrise was made by Gene Sulit at the Arizona Biltmore Hotel in the 1930s, with tequila, crème de cassis, lime and soda. The version we know came from Bobby Lozoff and Billy Rice at the Trident in Sausalito, California, in the early 1970s. The Rolling Stones drank it through their 1972 American tour, and the Eagles named a song after it in 1973. It became one of the signature drinks of the 1970s.',
    tips: [
      'Use 100% agave blanco tequila: Olmeca Altos, Espolòn or Cazcabel. A reposado makes it warmer and rounder.',
      'Homemade grenadine, made from real pomegranate, tastes of fruit, not just sugar and red dye, and makes the biggest difference of all.',
      'Fresh orange juice is far brighter than carton; a few drops of lime keep it from tasting sweet and flat.',
      'Pour the grenadine slowly down the side of the glass. Dumping it in mixes it straight through and you lose the sunrise.',
      'Too sweet: cut the grenadine to 10 ml and add more lime.',
    ],
    twists: [
      'Tequila Sunset: swap the grenadine for crème de cassis (closer to the 1930s original) or float dark rum.',
      'Arizona Biltmore Sunrise: tequila, crème de cassis, lime and soda water.',
      'Vodka Sunrise: swap the tequila for vodka.',
      'Virgin Sunrise: leave out the tequila and add 30 ml more orange juice.',
    ],
    pairing: 'A brunch or pool drink. Lovely with huevos rancheros, breakfast burritos, fish tacos or fresh fruit.',
    prep: [
      'Homemade grenadine: warm 250 ml pomegranate juice with 250 g sugar until dissolved, cool and add a few drops of orange flower water. Keeps 2 weeks in the fridge.',
      'Squeeze the oranges within a few hours of serving.',
      'Cut orange slices and set out cherries on picks.',
    ],
    batch: 'For 8: mix 360 ml tequila, 720 ml fresh orange juice and 40 ml lime juice in a jug and chill (use within 4 hours). Keep 120 ml grenadine aside. Pour 140 ml of the mix over each ice-filled glass, then add 15 ml grenadine down the side of each glass so the sunrise forms at the table.' },
  { key: 'white-russian', name: 'White Russian', taste: 'Creamy · Coffee', description: 'Vodka and coffee liqueur over ice, crowned with a float of fresh cream. Sweet, rich and creamy, like an iced coffee with a kick, and the Dude’s favourite.',
    shape: 'rocks', glass: 'Rocks', liquid: '#D9C09A', difficulty: 1, minutes: 2, strength: 'Medium', flavour: { sweet: 4, sour: 0, bitter: 1, boozy: 3, fresh: 0 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '50 ml' }, { key: 'coffee-liqueur', name: 'Coffee liqueur (Kahlúa)', amount: '20 ml' }, { key: 'cream', alt: ['milk'], name: 'Fresh single cream (or half-and-half)', amount: '30 ml' }, { key: null, name: 'Grated nutmeg or cocoa, to garnish', amount: 'A pinch', optional: true }, ice('1 large cube or plenty of cubes')],
    method: [
      'Put a rocks glass in the freezer for a few minutes.',
      'Fill the glass with cubed ice, or one big cube.',
      'Add 20 ml coffee liqueur, then 50 ml vodka, and stir for 10 seconds to chill.',
      'Whisk 30 ml cold cream in a small jug for 5 seconds, just to thicken it slightly so it floats.',
      'Pour the cream slowly over the back of a spoon onto the drink, so it sits on top in a layer.',
      'Serve with a stirrer so the drinker can swirl the cream through. Grate a little nutmeg on top if you like.',
    ], garnish: 'None, or a little grated nutmeg',
    story: 'The White Russian grew out of the Black Russian, with cream added. It first shows up in print in the mid-1960s, and the “Russian” refers only to the vodka. It had a long life as a 1970s party drink, then was reborn as a cult classic after The Big Lebowski (1998), where Jeff Bridges’ character, The Dude, drinks nine of them (he calls them Caucasians). Fans still meet at Lebowski Fests to drink them in his honour.',
    tips: [
      'Kahlúa is the classic coffee liqueur. Mr Black is drier and more coffee-forward; take it to 25 ml.',
      'Single cream or half-and-half floats best. Double cream is very rich; milk is lighter but won’t float.',
      'Whisking the cream for a few seconds helps it float and gives a velvety texture.',
      'Stir the vodka and coffee liqueur over ice before adding the cream, so it’s cold all the way through.',
      'Too sweet: add 10 ml more vodka. Too strong: add 10 ml more cream.',
    ],
    twists: [
      'Black Russian: leave out the cream.',
      'Mudslide: add 30 ml Irish cream.',
      'Dirty Russian: swap the cream for chocolate milk.',
      'Oat White Russian: use oat milk or barista oat cream for a dairy-free version.',
    ],
    pairing: 'An after-dinner or late-night drink. Great with tiramisu, chocolate cake, biscotti or a bowl of popcorn.',
    prep: [
      'Chill the cream in the coldest part of the fridge.',
      'Freeze big ice cubes, or plenty of standard cubes.',
      'Have a small whisk or milk frother ready to thicken the cream.',
    ],
    batch: 'For 8: mix 400 ml vodka and 160 ml coffee liqueur in a bottle and chill (keeps for months). Keep 240 ml cream cold and whisk it lightly just before serving. Pour 70 ml of the mix over ice in each glass and float 30 ml cream on top.' },
  { key: 'black-russian', name: 'Black Russian', taste: 'Coffee · Bold', description: 'Vodka and coffee liqueur stirred over ice. Dark, rich and bittersweet, like an iced espresso with a kick.',
    shape: 'rocks', glass: 'Rocks', liquid: '#3A2418', difficulty: 1, minutes: 2, strength: 'Strong', flavour: { sweet: 3, sour: 0, bitter: 1, boozy: 4, fresh: 0 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '50 ml' }, { key: 'coffee-liqueur', name: 'Coffee liqueur (Kahlúa or Mr Black)', amount: '20 ml' }, { key: 'orange', name: 'Orange peel, to express', amount: '1 strip', optional: true }, { key: null, name: 'Saline solution (20%)', amount: '1 drop', optional: true }, ice('1 large cube, plus ice for stirring')],
    method: [
      'Put a rocks glass and one big ice cube in the freezer for 10 minutes.',
      'Add 20 ml coffee liqueur and 50 ml vodka to a mixing glass.',
      'Add 1 drop of saline if you have it: it tames the bitterness of the coffee.',
      'Fill the mixing glass three-quarters full with ice and stir for 20 seconds, until the outside beads with condensation.',
      'Put the big cube in the chilled glass and strain the drink over it.',
      'Express a strip of orange peel skin-side down over the glass to spray the oils, then drop it in or discard.',
    ], garnish: 'Orange peel (optional)',
    story: 'Created in 1949 by Gustave Tops, bartender at the Hotel Metropole in Brussels, for Perle Mesta, the American ambassador to Luxembourg. The Russian name comes from the vodka and the Cold War mood of the time. It became the parent of the White Russian and a whole family of creamy coffee drinks. It’s on the IBA list of official cocktails.',
    tips: [
      'Kahlúa gives a sweeter drink; Mr Black is drier and more coffee-forward, so take it to 25 ml.',
      'Stirring over ice, rather than just pouring, gives a silkier drink with the right dilution.',
      'One big cube keeps it cold without watering it down.',
      'An orange peel adds aroma and lifts the coffee; it’s a modern touch, not in the original.',
      'Too sweet: use 60 ml vodka. Too strong: add 5 ml more coffee liqueur.',
    ],
    twists: [
      'White Russian: float 30 ml cream on top.',
      'Espresso Black Russian: add 15 ml fresh espresso and shake it hard for a frothy top.',
      'Brave Bull: swap the vodka for tequila.',
      'Colorado Bulldog: a White Russian topped with cola.',
    ],
    pairing: 'A nightcap or after-dinner drink. Great with dark chocolate, tiramisu or biscotti.',
    prep: [
      'Chill the vodka in the freezer and freeze big ice cubes.',
      'Cut wide orange peels with a Y-peeler, no white pith.',
    ],
    batch: 'For 8: mix 400 ml vodka, 160 ml coffee liqueur and 100 ml cold water (the stirring dilution) in a bottle and keep in the freezer. Pour 80 ml over a big cube in each glass and express an orange peel over the top.' },
  { key: 'amaretto-sour', name: 'Amaretto Sour', taste: 'Nutty · Tart', description: 'Amaretto shaken with a splash of strong bourbon, fresh lemon and egg white into a silky, foamy sour. Sweet marzipan and cherry, balanced by tart lemon and a warm whiskey backbone: the modern version that made a ’70s guilty pleasure great.',
    shape: 'rocks', glass: 'Rocks', liquid: '#E6B45C', difficulty: 3, minutes: 5, strength: 'Medium', flavour: { sweet: 4, sour: 3, bitter: 0, boozy: 2, fresh: 1 },
    ingredients: [{ key: 'amaretto', name: 'Amaretto', amount: '45 ml' }, { key: 'bourbon', name: 'Cask-strength or bottled-in-bond bourbon', amount: '20 ml', optional: true }, { key: 'lemon', name: 'Fresh lemon juice', amount: '30 ml' }, { key: 'simple-syrup', name: 'Rich sugar syrup (2:1)', amount: '5 ml', optional: true }, { key: 'eggs', name: 'Egg white', amount: '½ (about 15 ml)', optional: true }, { key: 'lemon', name: 'Lemon peel, to garnish', amount: '1 strip', optional: true }, { key: null, name: 'Cocktail cherry, to garnish', amount: '1', optional: true }, ice()],
    method: [
      'Put a rocks glass in the freezer for a few minutes.',
      'Separate an egg and add half the white (about 15 ml) to a shaker. Add 30 ml fresh lemon juice and 5 ml rich syrup.',
      'Add 45 ml amaretto and 20 ml bourbon.',
      'Seal and dry shake (no ice) hard for 15 seconds to whip up the egg white.',
      'Open, fill the shaker with ice and shake hard again for 12 seconds, until the tin is frosted.',
      'Fill the chilled glass with fresh ice and double strain the drink over it through a fine sieve.',
      'Let the foam settle for 30 seconds, then express a lemon peel over the top and add a cherry on a pick.',
    ], garnish: 'Lemon peel and cherry',
    story: 'Amaretto liqueur comes from Saronno in Lombardy (Disaronno claims a recipe dating to 1525), but the sour was an American creation that peaked in the 1970s as amaretto brands promoted it. In 2012 Portland bartender Jeffrey Morgenthaler reworked it with cask-strength bourbon, rich syrup and egg white, and published the recipe on his blog, calling it the best Amaretto Sour in the world. His version turned it into a respected modern classic, now made in bars everywhere.',
    tips: [
      'This is Jeffrey Morgenthaler’s modern spec: the bourbon adds backbone and cuts the sweetness. Without it, use 60 ml amaretto and skip the syrup.',
      'Amaretto: Disaronno is the classic; Lazzaroni or Luxardo Amaretto di Saschira are less sweet and nuttier.',
      'Booker’s, Wild Turkey 101 or any bottled-in-bond bourbon gives the right punch.',
      'Half an egg white is enough: it gives a silky texture without making it too foamy.',
      'Too sweet: add 5 ml lemon. Too sour: add 5 ml rich syrup.',
    ],
    twists: [
      'Classic Amaretto Sour: 60 ml amaretto, 30 ml lemon and 5 ml syrup, no bourbon, no egg.',
      'Amaretto Stone Sour: add 30 ml orange juice.',
      'Godfather: amaretto and Scotch, stirred over ice.',
      'Vegan Amaretto Sour: use 15 ml aquafaba instead of egg white.',
    ],
    pairing: 'Before or after dinner. Great with almond biscuits, cheesecake, roast chicken or a cheese board.',
    prep: [
      'Rich sugar syrup (2:1): stir 200 g sugar into 100 ml hot water until clear. Keeps 2 months in the fridge.',
      'Use very fresh eggs. Separate a white, beat it lightly with a fork, then measure 15 ml per drink.',
      'Squeeze lemons within a few hours of serving.',
    ],
    batch: 'Never batch the egg white: shake it fresh. For 8, mix 360 ml amaretto, 160 ml bourbon and 40 ml rich syrup in a bottle (keeps for months). On the day, squeeze 240 ml lemon juice. Per drink, shake 70 ml of the mix, 30 ml lemon and 15 ml egg white, dry shake first, then shake with ice and strain.' },
  { key: 'hugo', name: 'Hugo Spritz', taste: 'Floral · Bubbly', description: 'Elderflower liqueur, prosecco and soda poured over ice with fresh mint and lime. Light, floral and sparkling, with none of the bitterness of an Aperol Spritz.',
    shape: 'wine', glass: 'Wine glass', liquid: '#E8EDC0', difficulty: 1, minutes: 2, strength: 'Light', flavour: { sweet: 3, sour: 1, bitter: 0, boozy: 1, fresh: 5 },
    ingredients: [{ key: 'elderflower-liqueur', name: 'Elderflower liqueur (St-Germain) or syrup', amount: '20 ml' }, { key: 'prosecco', alt: ['champagne'], name: 'Dry prosecco, chilled', amount: '90 ml' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water, chilled', amount: '30 ml' }, { key: 'mint', name: 'Fresh mint', amount: '6 leaves, plus a sprig', optional: true }, { key: 'lime', name: 'Lime wheel or wedge', amount: '1', optional: true }, ice()],
    method: [
      'Put 6 mint leaves in a large wine glass and clap them gently between your palms first to release their aroma.',
      'Add 20 ml elderflower liqueur and squeeze in a lime wedge (or add a lime wheel).',
      'Fill the glass to the top with cubed ice.',
      'Pour in 90 ml cold prosecco slowly, tilting the glass to keep the bubbles.',
      'Top with 30 ml cold soda water.',
      'Lift gently once from the bottom with a bar spoon and garnish with a mint sprig.',
    ], garnish: 'Mint sprig and lime wheel',
    story: 'Created in 2005 by Roland Gruber at the San Zeno bar in Naturns, South Tyrol, as an alternative to the Spritz Veneziano. His original used lemon balm syrup; elderflower took over as the drink spread across Austria, Germany and Switzerland. It nearly got called Otto. Within a few years it had become the summer drink of the Alps, and today it’s a fixture on bar menus around the world.',
    tips: [
      'St-Germain is the classic liqueur; elderflower cordial (Belvoir, Bottlegreen) works well too, and makes it lighter in alcohol.',
      'Use a dry (brut) prosecco: the elderflower brings enough sweetness.',
      'Clap the mint rather than muddling it: you want fragrance, not bitterness.',
      'Keep everything fridge-cold and the glass full of ice to protect the bubbles.',
      'Too sweet: add more soda and a squeeze of lime. Too weak: use less soda.',
    ],
    twists: [
      'Original Hugo: use lemon balm syrup instead of elderflower, as Roland Gruber did.',
      'Hugo Royale: use champagne instead of prosecco.',
      'Cucumber Hugo: add a few thin cucumber ribbons.',
      'Hugo Zero: use elderflower cordial and alcohol-free sparkling wine.',
    ],
    pairing: 'A summer afternoon drink, perfect for a garden party. Lovely with goat’s cheese salads, smoked trout, cucumber sandwiches or fresh berries.',
    prep: [
      'Chill the prosecco, soda and elderflower liqueur for at least an hour.',
      'Keep mint sprigs fresh standing in a glass of cold water.',
      'Cut lime wheels for garnish.',
    ],
    batch: 'For 8: chill 160 ml elderflower liqueur, one 750 ml bottle of prosecco and 240 ml soda. In a large jug, gently press a handful of mint with the elderflower liqueur and 4 lime wheels, then add the prosecco and soda just before serving. Pour over ice-filled glasses within 15 minutes.' },
  { key: 'americano', name: 'Americano', taste: 'Bittersweet · Fizzy', description: 'Campari and sweet vermouth lengthened with soda over ice, with a slice of orange. Bittersweet, herbal and fizzy, and light enough to drink all afternoon: the Negroni’s gentler, older sibling.',
    shape: 'highball', glass: 'Highball', liquid: '#CA4A39', difficulty: 1, minutes: 2, strength: 'Light', flavour: { sweet: 2, sour: 0, bitter: 4, boozy: 1, fresh: 3 },
    ingredients: [{ key: 'campari', name: 'Campari', amount: '30 ml' }, { key: 'sweet-vermouth', name: 'Italian sweet vermouth', amount: '30 ml' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water, very cold', amount: '90 ml' }, { key: 'orange', name: 'Orange slice or peel, to garnish', amount: '1', optional: true }, { key: 'lemon', name: 'Lemon peel, to express', amount: '1 strip', optional: true }, ice()],
    method: [
      'Put a highball or rocks glass in the freezer for a few minutes.',
      'Fill the glass to the top with cubed ice.',
      'Add 30 ml sweet vermouth and 30 ml Campari.',
      'Stir for 10 seconds to chill and mix the two before the soda goes in.',
      'Top with 90 ml cold soda water, pouring slowly to keep the fizz, then lift gently once from the bottom.',
      'Tuck in a half orange slice, or express a lemon peel over the top for a brighter finish.',
    ], garnish: 'Orange slice',
    story: 'It began in the 1860s at Gaspare Campari’s bar in Milan as the Milano-Torino: Campari from Milan and sweet vermouth from Turin. With soda added it became the Americano, possibly because it was popular with American visitors, though nobody knows for sure. It’s the first drink James Bond orders in Ian Fleming’s Casino Royale (1953). Around 1919, swapping its soda for gin gave the world the Negroni.',
    tips: [
      'A rich Italian vermouth (Cocchi di Torino, Carpano Antica) makes it plusher; Martini Rosso keeps it lighter.',
      'Use very cold, very fizzy soda: a lively soda lifts the bitter-orange aroma.',
      'Stir the Campari and vermouth over ice first, so they’re cold before the soda goes in.',
      'Try lemon peel instead of orange: Italians often do, and it makes it drier.',
      'Too bitter: add 10 ml more vermouth. Too sweet: add more soda.',
    ],
    twists: [
      'Milano-Torino: leave out the soda and serve over ice.',
      'Negroni: swap the soda for 30 ml gin.',
      'Negroni Sbagliato: swap the soda for prosecco.',
      'Aperol Americano: use Aperol instead of Campari for a softer, sweeter drink.',
    ],
    pairing: 'The perfect light aperitivo. Brilliant with olives, crisps, salami, focaccia or a plate of Parmesan.',
    prep: [
      'Keep the vermouth in the fridge once opened, and chill the soda well.',
      'Cut orange half-slices or lemon peels for garnish.',
    ],
    batch: 'For 8: mix 240 ml Campari and 240 ml sweet vermouth in a bottle and chill (keeps 2 weeks in the fridge). Keep 720 ml soda cold and unopened. Per drink, pour 60 ml of the mix over a glass of ice and top with 90 ml soda.' },
  { key: 'boulevardier', name: 'Boulevardier', taste: 'Bitter · Warm', description: 'Bourbon or rye, Campari and sweet vermouth, stirred and served over a big cube with orange. A Negroni’s richer, warmer cousin: bittersweet orange, vanilla and spice, perfect for cold evenings.',
    shape: 'rocks', glass: 'Rocks', liquid: '#A8432A', difficulty: 2, minutes: 3, strength: 'Strong', flavour: { sweet: 2, sour: 0, bitter: 4, boozy: 4, fresh: 0 },
    ingredients: [{ key: 'bourbon', alt: ['rye', 'whiskey'], name: 'Bourbon or rye (high-proof)', amount: '45 ml' }, { key: 'campari', name: 'Campari', amount: '30 ml' }, { key: 'sweet-vermouth', name: 'Italian sweet vermouth', amount: '30 ml' }, { key: 'orange', name: 'Orange peel, to express', amount: '1 strip', optional: true }, { key: null, name: 'Cocktail cherry, to garnish', amount: '1', optional: true }, ice('1 large cube, plus ice for stirring')],
    method: [
      'Put a rocks glass (or a coupe, if you prefer it straight up) and a big ice cube in the freezer for 10 minutes.',
      'Add 30 ml sweet vermouth and 30 ml Campari to a mixing glass.',
      'Add 45 ml bourbon or rye.',
      'Fill the mixing glass three-quarters full with ice and stir for 25 to 30 seconds, until the outside beads with condensation.',
      'Put the big cube in the chilled glass and strain the drink over it (or strain into the coupe with no ice).',
      'Express an orange peel skin-side down over the glass, rub it on the rim and drop it in. Add a cherry if you like.',
    ], garnish: 'Orange peel',
    story: 'Erskine Gwynne, an American writer who ran a Paris magazine called the Boulevardier, was a regular at Harry’s New York Bar. Harry MacElhone credited him with the drink in his 1927 book Barflies and Cocktails, where it was equal parts. It was largely forgotten until the 2000s, when bartenders rediscovered it during the Negroni boom. The modern spec, with a little more whiskey, is the one served in most bars today.',
    tips: [
      'The 1½ : 1 : 1 ratio (more whiskey than the original equal parts) lets the whiskey lead. Go equal parts for a sweeter, more bitter drink.',
      'A high-proof bourbon or rye stands up to the Campari: Wild Turkey 101, Rittenhouse Rye or Old Forester 100.',
      'Rye makes it drier and spicier; bourbon makes it richer and rounder.',
      'Stir long enough: it needs dilution to soften the bitterness.',
      'Too bitter: add 5 ml more vermouth. Too sweet: add 5 ml more whiskey.',
    ],
    twists: [
      'Old Pal: swap the sweet vermouth for dry vermouth and use rye.',
      'Negroni: swap the whiskey for gin.',
      'Boulevardier Straight Up: serve in a chilled coupe with no ice.',
      'Smoky Boulevardier: rinse the glass with 5 ml Islay Scotch first.',
    ],
    pairing: 'Before dinner on a cold evening, or as a nightcap. Great with charcuterie, roast pork, aged cheese or dark chocolate.',
    prep: [
      'Freeze big clear cubes and chill the rocks glasses.',
      'Keep the vermouth in the fridge once opened.',
      'Cut wide orange peels with a Y-peeler, no white pith.',
    ],
    batch: 'For 8: mix 360 ml whiskey, 240 ml Campari, 240 ml sweet vermouth and 170 ml cold water (the stirring dilution) in a bottle. Keep in the freezer or fridge for up to 2 weeks. Pour 125 ml over a big cube in each glass and express an orange peel over the top.' },
  { key: 'gimlet', name: 'Gimlet', taste: 'Sharp · Clean', description: 'Gin and lime cordial shaken ice-cold, with a little fresh lime to sharpen it. Crisp, zesty and clean, with a sweet-sour lime flavour that’s like nothing else.',
    shape: 'coupe', glass: 'Coupe', liquid: '#DCE7A8', difficulty: 2, minutes: 3, strength: 'Strong', flavour: { sweet: 2, sour: 3, bitter: 0, boozy: 4, fresh: 3 },
    ingredients: [{ key: 'gin', name: 'London dry or Navy-strength gin', amount: '60 ml' }, { key: 'lime-cordial', name: 'Lime cordial (homemade or Rose’s)', amount: '20 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '10 ml', optional: true }, { key: 'lime', name: 'Lime wheel, to garnish', amount: '1 thin wheel', optional: true }, ice('For shaking')],
    method: [
      'Put a coupe in the freezer for at least 10 minutes.',
      'Add 20 ml lime cordial and 10 ml fresh lime juice to a shaker. The fresh juice adds brightness that bottled cordial lacks.',
      'Add 60 ml gin.',
      'Fill the shaker with ice and shake hard for 12 to 15 seconds, until the tin is frosted.',
      'Double strain through a fine sieve into the chilled coupe.',
      'Float a thin lime wheel on top. Taste: if it’s too sweet, add 5 ml more fresh lime next time.',
    ], garnish: 'Lime wheel',
    story: 'In 1867 the British Merchant Shipping Act required ships to carry lime juice against scurvy, and the same year Lauchlan Rose of Leith patented a way to preserve it with sugar: Rose’s lime cordial. Naval officers mixed it with gin. The name may come from Surgeon Rear-Admiral Sir Thomas Gimlette or from the gimlet, a small boring tool, but neither is proven. Raymond Chandler’s The Long Goodbye (1953) called for half gin, half Rose’s, and the drink became a mid-century favourite.',
    tips: [
      'Homemade lime cordial tastes far brighter than Rose’s; see Before you start.',
      'Gin: Plymouth Navy Strength is the classic; Tanqueray or Beefeater work brilliantly.',
      'Some modern bars make it with fresh lime and sugar syrup (60 ml gin, 25 ml lime, 15 ml syrup). It’s more like a gin Daiquiri, but very good.',
      'Shake hard and serve in a very cold glass: the drink should be crisp and icy.',
      'Too sweet: add 5 ml fresh lime. Too sour: add 5 ml cordial.',
    ],
    twists: [
      'Vodka Gimlet: swap the gin for vodka.',
      'Basil Gimlet: muddle 5 basil leaves in the shaker first.',
      'Gimlet on the rocks: serve over ice in a rocks glass, the 1950s way.',
      'Kamikaze: vodka, triple sec and lime in equal parts.',
    ],
    pairing: 'Before dinner, or with seafood. Lovely with oysters, prawn cocktail, Thai salads or fried fish.',
    prep: [
      'Lime cordial: zest 4 limes into 200 g sugar, rub together and leave for 2 hours. Add 200 ml lime juice, stir until dissolved, strain. Keeps 2 weeks in the fridge.',
      'Chill your coupes in the freezer.',
      'Cut thin lime wheels for garnish.',
    ],
    batch: 'For 8: mix 480 ml gin and 160 ml lime cordial in a bottle (keeps for weeks). Add 80 ml fresh lime juice on the day. Per drink, shake 90 ml of the mix over ice and strain. For a freezer batch, add 120 ml water with the lime, keep in the freezer for up to 6 hours, and pour straight into chilled coupes.' },
  { key: 'sidecar', name: 'Sidecar', taste: 'Warm · Citrus', description: 'Cognac, Cointreau and fresh lemon, shaken and served under a half sugar rim. Warm, fruity cognac meets bright citrus: a timeless, elegant sour.',
    shape: 'coupe', glass: 'Coupe', liquid: '#E2A85A', difficulty: 2, minutes: 4, strength: 'Strong', flavour: { sweet: 2, sour: 3, bitter: 0, boozy: 4, fresh: 1 },
    ingredients: [{ key: 'brandy', name: 'Cognac (VS or VSOP)', amount: '50 ml' }, { key: 'triple-sec', name: 'Cointreau', amount: '20 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '20 ml' }, { key: 'simple-syrup', name: 'Sugar syrup (1:1)', amount: '5 ml', optional: true }, { key: null, name: 'Caster sugar', amount: 'For half the rim', optional: true }, { key: 'orange', name: 'Orange peel, to express', amount: '1 strip', optional: true }, ice('For shaking')],
    method: [
      'Put a coupe in the freezer for at least 10 minutes.',
      'Run a lemon wedge around the outside of half the rim and roll it in caster sugar. Tap off any loose sugar.',
      'Add 20 ml fresh lemon juice and 20 ml Cointreau to a shaker, plus 5 ml syrup if your lemons are very sharp.',
      'Add 50 ml cognac.',
      'Fill the shaker with ice and shake hard for 12 to 15 seconds, until the tin is frosted.',
      'Double strain through a fine sieve into the sugar-rimmed coupe.',
      'Express an orange peel skin-side down over the glass and discard it, or drop it in.',
    ], garnish: 'Half sugar rim and orange twist',
    story: 'The Sidecar first appears in print in 1922, in both Harry MacElhone’s ABC of Mixing Cocktails and Robert Vermeire’s Cocktails: How to Mix Them. Harry’s New York Bar and the Ritz in Paris both claim it. The usual story is that it was made for an American army captain who arrived at the bar in a motorbike sidecar. Early recipes used equal parts; the cognac-heavy spec became the standard later in the century.',
    tips: [
      'Cognac: a VS like Pierre Ferrand 1840 or Hennessy VS is great; a VSOP like Rémy Martin VSOP makes it rounder. Spanish brandy is a good budget swap.',
      'Cointreau gives a cleaner, drier drink than sweet triple sec.',
      'The half sugar rim balances the tart lemon; skip it if you prefer it drier.',
      'Taste your lemons: very sharp ones need the 5 ml syrup.',
      'Too sweet: add 5 ml more lemon. Too sour: add 5 ml syrup or Cointreau.',
    ],
    twists: [
      'Between the Sheets: half cognac, half white rum.',
      'Chelsea Sidecar: swap the cognac for gin.',
      'Breakfast Sidecar: add a barspoon of orange marmalade.',
      'Apple Sidecar: use calvados instead of cognac.',
    ],
    pairing: 'An elegant pre-dinner drink. Lovely with pâté, roast chicken, French cheeses or a slice of orange cake.',
    prep: [
      'Sugar syrup (1:1): stir equal weights of white sugar and hot water until clear. Keeps a month in the fridge.',
      'Chill the coupes and set out a saucer of caster sugar for the rims.',
      'Cut wide orange peels and squeeze lemons on the day.',
    ],
    batch: 'For 8: mix 400 ml cognac and 160 ml Cointreau in a bottle (keeps for months). Squeeze 160 ml lemon juice on the day. Per drink, shake 70 ml of the mix with 20 ml lemon over ice and strain. For a no-shake party version, add the lemon and 120 ml cold water to the full batch and keep in the freezer for an hour before pouring.' },
  { key: 'long-island', name: 'Long Island Iced Tea', taste: 'Boozy · Sweet', description: 'Five white spirits, fresh lemon and sugar shaken together, topped with a splash of cola for the iced-tea colour. Surprisingly balanced and dangerously easy to drink, with no tea in sight.',
    shape: 'highball', glass: 'Highball', liquid: '#B27A4A', difficulty: 2, minutes: 4, strength: 'Strong', flavour: { sweet: 3, sour: 2, bitter: 0, boozy: 5, fresh: 2 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '15 ml' }, { key: 'gin', name: 'Gin', amount: '15 ml' }, { key: 'white-rum', name: 'White rum', amount: '15 ml' }, { key: 'tequila', name: 'Blanco tequila', amount: '15 ml' }, { key: 'triple-sec', name: 'Cointreau or triple sec', amount: '15 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '25 ml' }, { key: 'simple-syrup', name: 'Sugar syrup (1:1)', amount: '15 ml' }, { key: 'coke', alt: ['diet-coke'], name: 'Cola, chilled', amount: '30 ml' }, { key: 'lemon', name: 'Lemon wedge, to garnish', amount: '1 wedge', optional: true }, ice()],
    method: [
      'Put a tall highball glass in the freezer for a few minutes.',
      'Add 25 ml fresh lemon juice and 15 ml sugar syrup to a shaker.',
      'Add 15 ml each of vodka, gin, white rum, blanco tequila and Cointreau.',
      'Fill the shaker with ice and shake for 10 seconds, until the tin is frosted.',
      'Fill the chilled glass to the top with fresh ice and strain the drink over it.',
      'Top with 30 ml cold cola, just enough to turn it the colour of iced tea.',
      'Garnish with a lemon wedge and serve with a straw.',
    ], garnish: 'Lemon wedge',
    story: 'Robert “Rosebud” Butt says he created it in 1972 at the Oak Beach Inn in Hampton Bays, Long Island, in a contest to make a drink using triple sec. A separate claim places a Prohibition-era version in Long Island, Tennessee. Either way, it became the defining bar drink of the 1980s. Today it sits on the IBA list of official cocktails.',
    tips: [
      'Fresh lemon and proper syrup instead of sour mix is the single biggest upgrade: it turns a hangover in a glass into a balanced drink.',
      'Use decent, clean spirits; the drink can hide a lot, but not rough tequila.',
      'Keep the cola to a splash: it’s there for colour, not flavour.',
      'Shake it instead of just pouring: it chills and blends the spirits properly.',
      'It packs 75 ml of spirit, about two and a half standard drinks. Sip slowly.',
    ],
    twists: [
      'Long Beach Iced Tea: swap the cola for cranberry juice.',
      'Tokyo Iced Tea: swap the cola for lemonade and the triple sec for melon liqueur.',
      'Electric Iced Tea: swap the triple sec for blue curaçao and the cola for lemonade.',
      'Texas Tea: add 15 ml bourbon.',
    ],
    pairing: 'A party drink. Great with wings, nachos, burgers or loaded fries.',
    prep: [
      'Sugar syrup (1:1): stir equal weights of white sugar and hot water until clear. Keeps a month in the fridge.',
      'Chill the cola and squeeze the lemons on the day.',
      'Cut lemon wedges for garnish.',
    ],
    batch: 'For 8: mix 120 ml each of vodka, gin, white rum, tequila and Cointreau with 120 ml sugar syrup in a bottle and chill. Add 200 ml lemon juice on the day. Per drink, shake 115 ml of the mix over ice, strain over fresh ice and top with 30 ml cola. For a jug, add 160 ml cold water and the cola just before pouring over ice.' },
  { key: 'irish-coffee', name: 'Irish Coffee', taste: 'Warm · Creamy', description: 'Hot coffee sweetened with brown sugar and spiked with Irish whiskey, under a thick layer of cold, lightly whipped cream. You sip the hot coffee through the cool cream: warming, rich and comforting.',
    shape: 'mug', glass: 'Glass mug', liquid: '#5A3826', difficulty: 3, minutes: 6, strength: 'Medium', flavour: { sweet: 3, sour: 0, bitter: 2, boozy: 2, fresh: 0 },
    ingredients: [{ key: 'whiskey', alt: ['bourbon', 'scotch'], name: 'Irish whiskey', amount: '40 ml' }, { key: 'espresso', alt: ['instant-coffee', 'cold-brew'], name: 'Hot filter coffee (freshly brewed)', amount: '120 ml' }, { key: 'simple-syrup', alt: ['honey'], name: 'Rich demerara syrup (2:1)', amount: '15 ml' }, { key: 'cream', name: 'Double cream, lightly whipped', amount: '30 ml' }, { key: null, name: 'Grated nutmeg, to garnish', amount: 'A pinch', optional: true }],
    method: [
      'Fill a heatproof glass mug with hot water and leave it for a minute to warm, then tip the water out.',
      'Whisk 30 ml cold double cream in a jar or jug for 10 to 15 seconds, until it just thickens but still pours. It should look like melted ice cream.',
      'Add 15 ml rich demerara syrup to the warm glass.',
      'Pour in 120 ml hot, freshly brewed coffee and stir until the syrup dissolves.',
      'Add 40 ml Irish whiskey and stir again.',
      'Hold a spoon upside down just above the coffee and pour the cream slowly over the back of it, so it floats in a thick layer about 1 cm deep.',
      'Don’t stir: sip the hot coffee through the cold cream. Grate a little nutmeg on top if you like.',
    ], garnish: 'Cream float (nutmeg optional)',
    story: 'Created around 1943 by chef Joe Sheridan at the flying-boat terminal at Foynes, County Limerick, to warm up cold, tired passengers from a delayed transatlantic flight. When one asked if it was Brazilian coffee, he said no, it was Irish coffee. In 1952 travel writer Stanton Delaplane brought it to the Buena Vista Cafe in San Francisco, where owner Jack Koeppler spent weeks trying to get the cream to float properly. The Buena Vista still serves thousands every day.',
    tips: [
      'Whiskey: Jameson or Powers are classic; Redbreast 12 or Teeling Small Batch make it richer.',
      'The cream must be lightly whipped, not stiff, and cold: it should pour slowly and float. Too runny and it sinks; too thick and it sits like a lid.',
      'Sugar is essential: it makes the coffee denser so the cream floats. Rich demerara syrup gives a deeper caramel note.',
      'Use filter or long black coffee, not espresso, which is too strong and bitter here.',
      'Warm the glass first, or the drink goes lukewarm before you’ve finished it.',
      'Cream sinking: whip it a few seconds longer, add a little more sugar to the coffee, and pour more slowly.',
    ],
    twists: [
      'Dead Rabbit Irish Coffee: 35 ml Irish whiskey, 15 ml rich demerara syrup, 120 ml coffee and a nutmeg-dusted cream top (The Dead Rabbit, New York).',
      'Calypso Coffee: swap the whiskey for dark rum and add 15 ml coffee liqueur.',
      'Baileys Coffee: use Irish cream instead of whiskey and syrup.',
      'Iced Irish Coffee: shake the whiskey, syrup and cold brew with ice, strain over ice and top with cream.',
    ],
    pairing: 'After dinner, or on a cold winter afternoon. Perfect with sticky toffee pudding, chocolate cake, shortbread or a slice of fruitcake.',
    prep: [
      'Rich demerara syrup (2:1): stir 200 g demerara sugar into 100 ml hot water until dissolved. Keeps 2 months in the fridge.',
      'Chill the cream thoroughly; it whips best straight from the fridge.',
      'Brew fresh filter coffee just before serving and keep it hot.',
    ],
    batch: 'For 8: brew 1 litre of strong filter coffee and keep it hot in a flask. Mix 320 ml whiskey and 120 ml demerara syrup in a jug. Lightly whip 240 ml cream in a bowl. Warm the glasses, add 55 ml of the whiskey mix and 120 ml coffee to each, then float the cream on top one by one. Don’t batch the cream onto the coffee ahead.' },
  { key: 'lemon-drop', name: 'Lemon Drop', taste: 'Sweet · Sour', description: 'Vodka, Cointreau, fresh lemon and sugar, shaken and served in a sugar-rimmed glass. Sweet, sour and zingy, like a sherbet lemon sweet with a kick.',
    shape: 'coupe', glass: 'Coupe', liquid: '#F3E39A', difficulty: 2, minutes: 4, strength: 'Medium', flavour: { sweet: 4, sour: 4, bitter: 0, boozy: 3, fresh: 2 },
    ingredients: [{ key: 'vodka', name: 'Vodka (citrus vodka is great)', amount: '50 ml' }, { key: 'triple-sec', name: 'Cointreau or triple sec', amount: '15 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '25 ml' }, { key: 'simple-syrup', name: 'Sugar syrup (1:1)', amount: '10 ml' }, { key: null, name: 'Caster sugar', amount: 'For the rim', optional: true }, { key: 'lemon', name: 'Lemon twist, to garnish', amount: '1', optional: true }, ice('For shaking')],
    method: [
      'Put a coupe or martini glass in the freezer for at least 10 minutes.',
      'Run a lemon wedge around the outside of the rim and roll it in caster sugar. Tap off any loose sugar.',
      'Add 25 ml fresh lemon juice, 10 ml sugar syrup and 15 ml Cointreau to a shaker.',
      'Add 50 ml vodka.',
      'Fill the shaker with ice and shake hard for 12 to 15 seconds, until the tin is frosted.',
      'Double strain through a fine sieve into the sugar-rimmed glass.',
      'Express a lemon twist over the top, skin-side down, and drop it in.',
    ], garnish: 'Sugar rim and lemon twist',
    story: 'Created in the 1970s by Norman Jay Hobday at Henry Africa’s in San Francisco, often called the first “fern bar”, with lots of plants and Tiffany lamps. It became one of the defining vodka drinks of the 1980s and ’90s. It’s named after the sugar-coated lemon sweets, and in the ’80s it was often served as a shot with a sugared lemon wedge.',
    tips: [
      'Citrus vodka (Absolut Citron, Ketel One Citroen) gives an extra layer of lemon; plain vodka works fine.',
      'Rim only the outside of the glass so the sugar doesn’t dissolve into the drink.',
      'For a lemon-sugar rim, mix finely grated lemon zest into the caster sugar.',
      'Balance to your lemons: very sharp ones need 15 ml syrup.',
      'Too sweet: add 5 ml lemon. Too sour: add 5 ml syrup.',
    ],
    twists: [
      'Raspberry Lemon Drop: muddle 4 raspberries in the shaker first.',
      'Limoncello Drop: swap the Cointreau for limoncello.',
      'Lemon Drop Shot: halve everything, serve in a shot glass with a sugared lemon wedge.',
      'Lavender Lemon Drop: use lavender syrup instead of sugar syrup.',
    ],
    pairing: 'A fun party or pre-dinner drink. Lovely with lemon tart, prawn salads, fried calamari or goat’s cheese.',
    prep: [
      'Sugar syrup (1:1): stir equal weights of white sugar and hot water until clear. Keeps a month in the fridge.',
      'Mix caster sugar with finely grated lemon zest on a saucer for the rims.',
      'Chill the glasses and cut lemon twists with a Y-peeler.',
    ],
    batch: 'For 8: mix 400 ml vodka, 120 ml Cointreau and 80 ml sugar syrup in a bottle and chill. Squeeze 200 ml lemon juice on the day. Per drink, shake 75 ml of the mix with 25 ml lemon over ice and strain into sugar-rimmed glasses. For a no-shake version, add the lemon and 120 ml cold water to the batch and freeze for an hour.' },
  { key: 'mimosa', name: 'Mimosa', taste: 'Juicy · Bubbly', description: 'Chilled champagne or prosecco topped up with fresh orange juice in a flute, with an optional splash of Grand Marnier. Juicy, sparkling and celebratory: the brunch drink.',
    shape: 'wine', glass: 'Flute', liquid: '#F2B25C', difficulty: 1, minutes: 2, strength: 'Light', flavour: { sweet: 3, sour: 2, bitter: 0, boozy: 1, fresh: 4 },
    ingredients: [{ key: 'prosecco', alt: ['champagne'], name: 'Brut champagne, cava or prosecco, chilled', amount: '75 ml' }, { key: 'orange-juice', name: 'Freshly squeezed orange juice, chilled and strained', amount: '75 ml' }, { key: 'triple-sec', name: 'Grand Marnier or Cointreau', amount: '5 ml', optional: true }, { key: 'orange', name: 'Orange twist, to garnish', amount: '1', optional: true }],
    method: [
      'Chill the sparkling wine and orange juice for at least 3 hours, and put a flute in the freezer for 10 minutes. There’s no ice in a Mimosa, so cold is everything.',
      'Squeeze the oranges and strain out the pulp through a fine sieve, so the juice doesn’t foam over when it meets the bubbles.',
      'Add 5 ml Grand Marnier to the flute if you’re using it: it deepens the orange flavour.',
      'Tilt the flute and pour 75 ml sparkling wine slowly down the side.',
      'Top slowly with 75 ml cold orange juice. Pouring the juice second mixes it without stirring.',
      'Don’t stir. Garnish with a thin orange twist on the rim if you like.',
    ], garnish: 'Orange twist (optional)',
    story: 'Frank Meier at the Ritz in Paris is often credited with the Mimosa around 1925, named after the yellow mimosa flower. Its close cousin, the Buck’s Fizz (two parts champagne to one of orange), was made in 1921 by Malachy “Pat” McGarry at Buck’s Club in London. Alfred Hitchcock is also sometimes credited, without much evidence. The bottomless brunch Mimosa became an American weekend institution from the 1980s.',
    tips: [
      'Cava or a dry crémant is the best value: crisp, bubbly and cheaper than champagne. Avoid sweet sparkling wine.',
      'Fresh orange juice is essential. Valencia or blood oranges make the brightest Mimosas.',
      'Strain the juice: pulp makes it foam over and look cloudy.',
      'Equal parts is classic; for a drier, more celebratory drink, go two parts wine to one of juice (a Buck’s Fizz).',
      'Too sweet: use more wine and a squeeze of lemon. Too sharp: a splash of Grand Marnier rounds it out.',
    ],
    twists: [
      'Buck’s Fizz: two parts champagne to one of orange juice.',
      'Grand Mimosa: add 15 ml Grand Marnier.',
      'Poinsettia: swap the orange juice for cranberry juice and add Cointreau.',
      'Blood Orange Mimosa: use blood orange juice for a ruby-red version.',
    ],
    pairing: 'The brunch drink. Perfect with eggs Benedict, smoked salmon, pancakes, waffles or fruit salad.',
    prep: [
      'Chill the wine and the orange juice for at least 3 hours, ideally overnight.',
      'Squeeze about 2 oranges per drink and strain the juice through a fine sieve.',
      'Chill the flutes in the freezer for 10 minutes before serving.',
    ],
    batch: 'Don’t premix the wine and juice: the bubbles die. For 8, chill one 750 ml bottle of sparkling wine and 600 ml strained fresh orange juice (about 16 oranges). Set up a brunch bar: pour 75 ml wine into each flute, then top with 75 ml juice. Keep the wine in an ice bucket between pours.' },
  { key: 'bloody-mary', name: 'Bloody Mary', taste: 'Savoury · Spicy', description: 'Vodka and tomato juice seasoned with lemon, Worcestershire, hot sauce, horseradish, celery salt and pepper, rolled gently over ice. Savoury, spicy and tangy: the ultimate brunch drink and the great hangover cure.',
    shape: 'highball', glass: 'Highball', liquid: '#B7482A', difficulty: 2, minutes: 5, strength: 'Light', flavour: { sweet: 1, sour: 2, bitter: 0, boozy: 2, fresh: 2 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '45 ml' }, { key: 'tomato-juice', name: 'Good tomato juice, chilled', amount: '120 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '15 ml' }, { key: null, name: 'Worcestershire sauce', amount: '4 dashes' }, { key: null, name: 'Tabasco or hot sauce', amount: '2–3 dashes', optional: true }, { key: null, name: 'Freshly grated or creamed horseradish', amount: '½ tsp', optional: true }, { key: null, name: 'Celery salt and black pepper', amount: 'A pinch each', optional: true }, { key: 'celery', name: 'Celery stick, to garnish', amount: '1', optional: true }, { key: 'lemon', name: 'Lemon wedge, to garnish', amount: '1', optional: true }, ice()],
    method: [
      'Put a highball glass in the freezer for a few minutes. If you like, rim it with celery salt: wet the rim with lemon and dip it in.',
      'Add 15 ml fresh lemon juice, 4 dashes Worcestershire, 2 or 3 dashes Tabasco and ½ tsp horseradish to the tin of a shaker.',
      'Add a pinch of celery salt and a few grinds of black pepper.',
      'Add 45 ml vodka and 120 ml cold tomato juice, then fill the shaker with ice.',
      'Roll the drink: pour it gently back and forth between two tins (or a tin and a jug) 4 or 5 times. Shaking makes tomato juice frothy and thin.',
      'Fill the chilled glass with fresh ice and strain the drink over it.',
      'Garnish with a celery stick and a lemon wedge. Taste: add more hot sauce, lemon or pepper to suit.',
    ], garnish: 'Celery stick and lemon wedge',
    story: 'Fernand “Pete” Petiot claimed to have created it at Harry’s New York Bar in Paris in the early 1920s, then made it famous at the King Cole Bar in New York’s St. Regis Hotel from 1934, where it was renamed the Red Snapper for a while. Comedian George Jessel also claimed it. The celery stick garnish is said to come from a guest at Chicago’s Ambassador East hotel in the 1960s who stirred his drink with one. Today brunch bars compete with ever more outrageous garnishes, from bacon to whole burgers.',
    tips: [
      'Tomato juice matters most: choose a thick, savoury one (Big Tom, Sacla’ or Campbell’s), or use passata thinned with a little water.',
      'Roll it, don’t shake it: shaking makes tomato juice frothy and watery.',
      'Fresh horseradish gives a clean, sinus-clearing heat; creamed horseradish works but is milder.',
      'Season like a soup: taste and adjust. More lemon for brightness, more Worcestershire for depth, more pepper for heat.',
      'Any clean vodka works; a pepper or chilli vodka adds extra kick.',
      'Too thick: add a splash of water or more lemon. Too thin: add more tomato juice and a pinch of salt.',
    ],
    twists: [
      'Bloody Caesar: swap the tomato juice for Clamato (Walter Chell, Calgary, 1969). Canada’s national cocktail.',
      'Red Snapper: swap the vodka for gin.',
      'Bloody Maria: swap the vodka for tequila and add a pinch of chilli.',
      'Virgin Mary: leave out the vodka and add a little more seasoning.',
    ],
    pairing: 'Brunch and lazy weekend mornings. Brilliant with eggs Benedict, a full breakfast, oysters, bacon sandwiches or a burger.',
    prep: [
      'Bloody Mary mix: stir together the tomato juice, lemon, Worcestershire, hot sauce, horseradish, celery salt and pepper the night before. The flavours deepen overnight; keeps 3 days in the fridge.',
      'Mix celery salt with a little black pepper on a saucer for the rims.',
      'Cut celery sticks and lemon wedges, and keep them in cold water.',
    ],
    batch: 'Bloody Marys batch brilliantly. For 8: the night before, mix 960 ml tomato juice, 120 ml lemon juice, 2 tbsp Worcestershire, 2 tsp hot sauce, 4 tsp horseradish, 1 tsp celery salt and 1 tsp pepper. Chill. To serve, add 360 ml vodka, stir, taste, and pour over ice-filled glasses. Let guests add their own extra hot sauce.' },
  { key: 'sex-on-the-beach', name: 'Sex on the Beach', taste: 'Fruity · Sweet', description: 'Vodka and peach schnapps with orange and cranberry juice, poured over ice in a sunset of red and orange. Sweet, fruity and easy-going: the ultimate holiday cocktail.',
    shape: 'highball', glass: 'Highball', liquid: '#E8825C', difficulty: 1, minutes: 3, strength: 'Medium', flavour: { sweet: 5, sour: 2, bitter: 0, boozy: 2, fresh: 3 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '40 ml' }, { key: 'peach-schnapps', name: 'Peach schnapps', amount: '20 ml' }, { key: 'orange-juice', name: 'Fresh orange juice', amount: '40 ml' }, { key: 'cranberry-juice', name: 'Cranberry juice', amount: '40 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '5 ml', optional: true }, { key: 'orange', name: 'Orange slice, to garnish', amount: '1', optional: true }, { key: null, name: 'Cocktail cherry, to garnish', amount: '1', optional: true }, ice()],
    method: [
      'Put a highball glass in the freezer for a few minutes.',
      'Add 40 ml vodka, 20 ml peach schnapps, 40 ml orange juice and 5 ml lime juice to a shaker.',
      'Fill the shaker with ice and shake for 8 to 10 seconds, until the tin is frosted.',
      'Fill the chilled glass with fresh ice and strain the drink over it.',
      'Pour 40 ml cranberry juice slowly over the top, so it drifts down through the orange to make a sunset.',
      'Garnish with an orange slice and a cherry on a pick, and serve with a straw.',
    ], garnish: 'Orange slice and cherry',
    story: 'The most repeated story credits Ted Pizio, a bartender at Confetti’s in Fort Lauderdale, Florida, who made it in 1987 for a contest to sell the most peach schnapps during spring break. Similar vodka-peach-juice drinks were around earlier, including the Fuzzy Navel. It’s now on the IBA official list of cocktails, and it’s still one of the most ordered holiday drinks in the world.',
    tips: [
      'Fresh orange juice and a splash of lime keep it from tasting like sweet squash.',
      'Peach schnapps varies: Archers is sweet; De Kuyper or a crème de pêche are more natural.',
      'Shaking the vodka, schnapps and orange gives a lighter, frothier texture than just pouring.',
      'Pour the cranberry last and slowly for the sunset effect.',
      'Too sweet: add 10 ml more lime. Too weak: cut the orange juice to 30 ml.',
    ],
    twists: [
      'Woo Woo: vodka, peach schnapps and cranberry only.',
      'Fuzzy Navel: peach schnapps and orange juice, no vodka.',
      'Sex on the Beach Shot: halve everything and serve in a shot glass.',
      'Sex on the Beach Mocktail: peach juice, orange and cranberry.',
    ],
    pairing: 'A beach or pool drink. Great with nachos, chicken wings, fish tacos or a fruit platter.',
    prep: [
      'Chill the juices and the vodka well ahead.',
      'Squeeze orange and lime juice on the day.',
      'Cut orange slices and set out cherries on picks.',
    ],
    batch: 'For 8: mix 320 ml vodka, 160 ml peach schnapps, 320 ml orange juice and 40 ml lime juice in a jug and chill (use within 6 hours). Keep 320 ml cranberry juice separate. Pour 105 ml of the mix over each ice-filled glass, then float 40 ml cranberry on top for the sunset.' },
  { key: 'spiced-rum-ginger', name: 'Spiced Rum & Ginger', taste: 'Spiced · Easy', description: 'Spiced rum and ginger ale over ice with a squeeze of lime and a couple of dashes of Angostura. Warm vanilla, cinnamon and ginger, lifted by bright lime: an easy, crowd-pleasing highball.',
    shape: 'highball', glass: 'Highball', liquid: '#C99554', difficulty: 1, minutes: 2, strength: 'Light', flavour: { sweet: 3, sour: 1, bitter: 0, boozy: 2, fresh: 3 },
    ingredients: [{ key: 'spiced-rum', alt: ['dark-rum'], name: 'Spiced rum', amount: '50 ml' }, { key: 'ginger-ale', alt: ['ginger-beer'], name: 'Ginger ale, chilled', amount: '120 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '10 ml', optional: true }, { key: 'bitters', name: 'Angostura bitters', amount: '2 dashes', optional: true }, { key: 'lime', name: 'Lime wedge, to garnish', amount: '1 wedge', optional: true }, ice()],
    method: [
      'Put a highball glass in the freezer for a few minutes, and keep the ginger ale in the fridge.',
      'Fill the glass to the top with cubed ice.',
      'Squeeze in 10 ml fresh lime juice.',
      'Add 50 ml spiced rum and stir for 5 seconds to chill.',
      'Top with 120 ml cold ginger ale, pouring slowly so it keeps its fizz.',
      'Add 2 dashes of Angostura on top, lift gently once, and garnish with a lime wedge.',
    ], garnish: 'Lime wedge',
    story: 'Rum and ginger have been drunk together across the Caribbean since the 1800s, when ginger beer was brewed everywhere the British Navy went. Spiced rum as a mass-market style took off after Seagram launched Captain Morgan Original Spiced Rum in 1984, and this simple highball quickly became its signature serve. Craft spiced rums such as Chairman’s Reserve Spiced and Bumbu have since brought the style a new respect.',
    tips: [
      'Spiced rum: Captain Morgan is the classic; Chairman’s Reserve Spiced or Kraken are richer and less sweet.',
      'Ginger ale makes it softer and sweeter; ginger beer makes it spicier and punchier.',
      'Lime and Angostura turn a simple mixer drink into a balanced cocktail. Don’t skip them.',
      'Keep the ratio at about 1:2½; more mixer and the spice gets lost.',
      'Too sweet: add more lime. Too strong: add 30 ml more ginger ale.',
    ],
    twists: [
      'Dark ’n’ Stormy: use dark rum and ginger beer, rum floated on top.',
      'Spiced Rum Mule: use ginger beer and serve in a copper mug.',
      'Apple Spiced Rum: swap half the ginger ale for cloudy apple juice.',
    ],
    pairing: 'A relaxed barbecue or party drink. Great with jerk chicken, pulled pork, ribs or spicy wings.',
    prep: [
      'Chill the ginger ale and freeze plenty of ice.',
      'Cut lime wedges and squeeze some juice.',
    ],
    batch: 'For 8: mix 400 ml spiced rum, 80 ml lime juice and 16 dashes Angostura in a jug and chill. Keep 1 litre of ginger ale cold and add it only when serving: pour 60 ml of the mix over each ice-filled glass and top with 120 ml ginger ale.' },
  { key: 'whisky-highball', name: 'Whisky Highball', taste: 'Crisp · Dry', description: 'Scotch or Japanese whisky lengthened with very cold, very fizzy soda over a glass packed with ice, with a lemon twist. Crisp, dry and endlessly refreshing, it lets the whisky’s flavour shine without the burn.',
    shape: 'highball', glass: 'Highball', liquid: '#E6C58A', difficulty: 1, minutes: 3, strength: 'Light', flavour: { sweet: 0, sour: 0, bitter: 1, boozy: 2, fresh: 5 },
    ingredients: [{ key: 'scotch', alt: ['whiskey', 'bourbon'], name: 'Scotch or Japanese whisky', amount: '50 ml' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water, very cold and very fizzy', amount: '150 ml' }, { key: 'lemon', name: 'Lemon peel, to express', amount: '1 strip', optional: true }, ice('Plenty, ideally long clear spears')],
    method: [
      'Put a tall highball glass and the whisky in the freezer for at least 30 minutes, and keep the soda in the coldest part of the fridge.',
      'Fill the glass right to the top with large, dry ice cubes or a long ice spear.',
      'Pour in 50 ml whisky and stir for about 10 seconds to chill it and the glass. Top up the ice if it settles.',
      'Open a fresh bottle of soda and pour 150 ml slowly down a bar spoon or the inside of the glass, avoiding the ice, to keep every bubble.',
      'Stir once, gently, from the bottom: just enough to mix without knocking out the fizz.',
      'Express a strip of lemon peel over the top, skin-side down, and drop it in or discard it.',
    ], garnish: 'Lemon peel',
    story: 'Scotch and soda became a favourite in Victorian Britain and America in the late 1800s, after soda siphons made fizzy water easy to serve; New York bartender Patrick Duffy claimed to have introduced the highball in the 1890s. In Japan, Suntory’s Torys bars made the highball a post-war staple, and its 2008 Kakubin highball campaign set off a revival. Japanese bartenders famously stir it exactly 13 and a half times. Today highball machines pour them on tap all over Japan.',
    tips: [
      'Whisky: Suntory Toki or Kakubin for the Japanese style; Johnnie Walker Black, Monkey Shoulder or Chivas 12 for a classic Scotch highball.',
      'Everything ice-cold: frozen whisky, chilled glass and soda from the fridge keep the ice from melting and the bubbles from fading.',
      'Fizz is everything: use a freshly opened small bottle or can of soda, ideally a strong one such as Fever-Tree or Topo Chico.',
      'Pour the soda gently down the side of the glass, not onto the ice, which knocks out bubbles.',
      'The ratio is about 1:3. Go 1:4 for a long, light drink at lunch.',
      'Smoky whisky (Laphroaig, Talisker) makes a great, savoury highball.',
    ],
    twists: [
      'Japanese Highball: Suntory Toki, a long ice spear and a grapefruit or lemon twist.',
      'Bourbon Highball: use bourbon with a dash of Angostura and an orange peel.',
      'Horse’s Neck: brandy or bourbon with ginger ale and a long lemon peel spiral.',
      'Smoky Highball: use an Islay Scotch for a savoury, smoky drink.',
    ],
    pairing: 'A great food drink, light enough to have with a meal. Brilliant with Japanese food: karaage chicken, yakitori, gyoza or sushi.',
    prep: [
      'Freeze the whisky and the glasses for at least 30 minutes.',
      'Freeze long ice spears (or big clear cubes) in a silicone mould.',
      'Chill small bottles or cans of soda in the coldest part of the fridge.',
    ],
    batch: 'Build to order: the soda can’t be premixed. For 8, keep 400 ml whisky in the freezer, 1.2 litres of soda (small bottles) in the fridge and 8 glasses in the freezer. Line up ice-filled glasses, pour 50 ml whisky into each, stir, then top each with fresh soda and a lemon twist.' },
  { key: 'mudslide', name: 'Mudslide', taste: 'Dessert · Creamy', description: 'Vodka, coffee liqueur, Irish cream and a splash of cream, shaken and poured into a chocolate-swirled glass. Rich, creamy and chocolatey, like a boozy iced mocha.',
    shape: 'rocks', glass: 'Rocks', liquid: '#B08463', difficulty: 2, minutes: 3, strength: 'Medium', flavour: { sweet: 5, sour: 0, bitter: 1, boozy: 3, fresh: 0 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '30 ml' }, { key: 'coffee-liqueur', name: 'Coffee liqueur (Kahlúa)', amount: '30 ml' }, { key: 'irish-cream', name: 'Irish cream (Baileys)', amount: '30 ml' }, { key: 'cream', alt: ['milk'], name: 'Single cream', amount: '30 ml', optional: true }, { key: 'chocolate-sauce', name: 'Chocolate sauce', amount: 'For the glass', optional: true }, { key: null, name: 'Grated dark chocolate, to garnish', amount: 'A little', optional: true }, ice()],
    method: [
      'Drizzle a spiral of chocolate sauce around the inside of a rocks glass, then put it in the freezer for 5 minutes to set.',
      'Add 30 ml vodka, 30 ml coffee liqueur and 30 ml Irish cream to a shaker.',
      'Add 30 ml single cream for a richer, smoother drink.',
      'Fill the shaker with ice and shake hard for 10 seconds, until the tin is frosted.',
      'Fill the chocolate-swirled glass with fresh ice and strain the drink over it.',
      'Grate a little dark chocolate over the top and serve.',
    ], garnish: 'Grated chocolate',
    story: 'The usual story places its birth at the Wreck Bar at Rum Point on Grand Cayman in the 1970s, when a customer ordered a White Russian and the bartender, out of cream, used Irish cream instead. Baileys reached the market in 1974, which fits; the bartender’s name and exact date are disputed. The frozen, ice-cream version spread through American chain restaurants in the 1980s, and it’s still a favourite dessert drink.',
    tips: [
      'Baileys and Kahlúa are the classics; Mr Black makes it less sweet and more coffee-forward.',
      'Shake it hard: it should be frothy, cold and creamy.',
      'Chill the chocolate-swirled glass so the sauce sets in stripes rather than sliding down.',
      'Cut the cream for a lighter drink, or swap it for oat milk.',
      'Too sweet: add 10 ml more vodka or a shot of espresso.',
    ],
    twists: [
      'Frozen Mudslide: blend with 2 scoops vanilla ice cream and a handful of ice.',
      'Espresso Mudslide: add a shot of fresh espresso.',
      'Mint Mudslide: add 10 ml crème de menthe.',
      'White Russian: leave out the Irish cream and use more cream.',
    ],
    pairing: 'A dessert in a glass. Great with brownies, chocolate cake, cookies or vanilla ice cream.',
    prep: [
      'Chill the glasses with a chocolate sauce spiral inside for at least 5 minutes.',
      'Keep the Irish cream and the cream in the fridge.',
      'Grate dark chocolate onto a plate for the garnish.',
    ],
    batch: 'For 8: mix 240 ml vodka, 240 ml coffee liqueur, 240 ml Irish cream and 240 ml cream in a jug and chill (keeps 1 day in the fridge). Per drink, shake 120 ml over ice and strain into a chocolate-swirled glass. Or blend the whole batch with 8 scoops of vanilla ice cream and a tray of ice for frozen Mudslides.' },
  { key: 'rum-punch', name: 'Rum Punch', taste: 'Tropical · Juicy', description: 'Aged rum with pineapple, orange and fresh lime, sweetened with grenadine and finished with Angostura and nutmeg. Juicy, tropical and warmly spiced: a Caribbean holiday in a glass.',
    shape: 'highball', glass: 'Highball', liquid: '#E8825C', difficulty: 2, minutes: 4, strength: 'Medium', flavour: { sweet: 4, sour: 2, bitter: 0, boozy: 2, fresh: 4 },
    ingredients: [{ key: 'dark-rum', alt: ['spiced-rum', 'white-rum'], name: 'Dark or aged rum (Jamaican or Barbadian)', amount: '50 ml' }, { key: 'pineapple-juice', name: 'Pineapple juice', amount: '60 ml' }, { key: 'orange-juice', name: 'Fresh orange juice', amount: '60 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '15 ml' }, { key: 'grenadine', name: 'Grenadine (ideally homemade)', amount: '10 ml' }, { key: 'bitters', name: 'Angostura bitters', amount: '2 dashes', optional: true }, { key: null, name: 'Freshly grated nutmeg', amount: 'A grating', optional: true }, { key: 'pineapple', name: 'Pineapple wedge, to garnish', amount: '1', optional: true }, ice()],
    method: [
      'Put a highball glass in the freezer for a few minutes.',
      'Add 15 ml fresh lime juice, 10 ml grenadine, 60 ml pineapple juice and 60 ml orange juice to a shaker.',
      'Add 50 ml dark rum and 2 dashes of Angostura.',
      'Fill the shaker with ice and shake for 10 seconds, until the tin is frosted and the pineapple foams.',
      'Fill the chilled glass with fresh ice (crushed is great) and strain the drink over it.',
      'Grate a little fresh nutmeg over the top: the aroma is half the drink in Barbados.',
      'Garnish with a pineapple wedge and serve with a straw. Taste: if it’s too sweet, add a squeeze of lime.',
    ], garnish: 'Pineapple wedge and nutmeg',
    story: 'Punch came to Britain in the 1600s with East India Company sailors; the name is often traced to the Hindi panch, meaning five, for its five ingredients. In the Caribbean it was made with rum and remembered by the rhyme “one of sour, two of sweet, three of strong, four of weak”. Every island has its own version: Barbados adds Angostura and nutmeg, Jamaica uses its own rich rum. Planter’s Punch, its most famous named cousin, was printed in the New York Times in 1908.',
    tips: [
      'Rum: Appleton Estate Signature (Jamaica) or Mount Gay Eclipse (Barbados) are perfect; add 10 ml overproof Wray & Nephew for a proper island kick.',
      'Use fresh lime and orange; carton juice makes it flat and sugary.',
      'Homemade grenadine tastes of pomegranate rather than just sugar.',
      'Nutmeg is essential, not decoration: grate it fresh just before serving.',
      'Follow the rhyme for a classic punch: 1 sour (lime), 2 sweet (syrup), 3 strong (rum), 4 weak (juice or water).',
      'Too sweet: more lime. Too strong: more pineapple juice.',
    ],
    twists: [
      'Planter’s Punch: dark Jamaican rum, lime, sugar syrup, grenadine and Angostura, topped with soda.',
      'Bajan Rum Punch: rum, lime, sugar syrup, water, Angostura and nutmeg, following the rhyme exactly.',
      'Hurricane: rum with passion fruit, orange and lime (Pat O’Brien’s, New Orleans).',
      'Spiced Rum Punch: use spiced rum and a pinch of cinnamon.',
    ],
    pairing: 'A summer party or barbecue drink. Great with jerk chicken, grilled fish, Caribbean curry or fried plantain.',
    prep: [
      'Homemade grenadine: warm 250 ml pomegranate juice with 250 g sugar until dissolved, cool and add a few drops of orange flower water. Keeps 2 weeks in the fridge.',
      'Squeeze orange and lime juice on the day.',
      'Cut pineapple wedges and have a whole nutmeg and a fine grater ready.',
    ],
    batch: 'Punch was made for crowds. For 8: mix 400 ml rum, 480 ml pineapple juice, 480 ml orange juice, 120 ml lime juice, 80 ml grenadine and 16 dashes Angostura in a punch bowl or jug and chill for an hour. Add a big block of ice just before serving, ladle over ice-filled glasses and grate nutmeg over each one.' },
  { key: 'mint-julep', name: 'Mint Julep', taste: 'Minty · Smooth', description: 'Bourbon, sugar and fresh mint, packed with crushed ice until the cup frosts over, and crowned with a big bouquet of mint. Cold, smooth and fragrant: you smell the mint with every sip.',
    shape: 'rocks', glass: 'Julep cup', liquid: '#D6DDA6', difficulty: 2, minutes: 5, strength: 'Strong', flavour: { sweet: 2, sour: 0, bitter: 0, boozy: 4, fresh: 4 },
    ingredients: [{ key: 'bourbon', alt: ['rye', 'brandy'], name: 'Bourbon (high-proof)', amount: '60 ml' }, { key: 'simple-syrup', name: 'Rich sugar syrup (2:1)', amount: '10 ml' }, { key: 'mint', name: 'Fresh mint', amount: '8 leaves, plus a big bunch to garnish' }, { key: null, name: 'Icing sugar, to dust', amount: 'A pinch', optional: true }, ice('Crushed')],
    method: [
      'Put a julep cup (or a rocks glass) in the freezer for 10 minutes.',
      'Put 8 mint leaves and 10 ml rich syrup in the cup and press gently with a muddler 3 or 4 times, just to release the oils.',
      'Add 60 ml bourbon and stir briefly.',
      'Fill the cup halfway with crushed ice and churn with a bar spoon for 10 seconds.',
      'Pack the cup with more crushed ice, mounding it high above the rim, until the outside of the cup frosts over. Hold it by the base so your hand doesn’t melt the frost.',
      'Slap a big bunch of mint between your palms and plant it next to a short straw, so your nose is in the mint as you sip.',
      'Dust the mint and ice with a pinch of icing sugar if you like, for a snowy look.',
    ], garnish: 'Big mint bouquet',
    story: 'The word comes from the Persian gulab, rosewater. Juleps were drunk in Virginia in the 1700s, often in the morning, and Kentucky senator Henry Clay is said to have introduced the bourbon version at the Willard Hotel in Washington. It became the official drink of the Kentucky Derby in 1938, and around 120,000 are served at Churchill Downs over Derby weekend. Silver julep cups, still given as trophies, keep it colder than glass.',
    tips: [
      'A high-proof bourbon holds up to all that ice: Old Forester 100, Wild Turkey 101 or Woodford Reserve.',
      'Bruise, don’t shred, the mint: you want the sweet oils, not bitter, grassy chlorophyll.',
      'Finely crushed ice is essential: it chills fast and dilutes the strong drink properly. Bash it in a tea towel.',
      'Use a short straw, so your nose is buried in the mint bouquet: the aroma is a big part of the drink.',
      'Rich syrup sweetens without adding too much water.',
      'Too strong: churn for longer. Too sweet: cut the syrup to 7.5 ml.',
    ],
    twists: [
      'Brandy Julep: use cognac, as many 19th-century juleps did.',
      'Prescription Julep: cognac and rye with a little sugar and mint, a 19th-century recipe.',
      'Georgia Julep: brandy and peach liqueur.',
      'Rum Julep: use an aged rum.',
    ],
    pairing: 'A sunny afternoon or Derby Day drink. Great with fried chicken, country ham, pimento cheese or cheese straws.',
    prep: [
      'Rich sugar syrup (2:1): stir 200 g sugar into 100 ml hot water until clear. Keeps 2 months in the fridge.',
      'Crush a big bowl of ice in a tea towel with a rolling pin and keep it in the freezer.',
      'Keep big mint sprigs fresh standing in a glass of cold water.',
    ],
    batch: 'For 8: make a mint syrup a day ahead by steeping a big handful of mint leaves in 80 ml rich syrup for an hour, then strain. Mix with 480 ml bourbon and chill. Per drink, pour 70 ml into a frozen julep cup, add crushed ice, churn, mound more ice on top and add a mint bouquet.' },
  { key: 'hot-toddy', name: 'Hot Toddy', taste: 'Warm · Soothing', description: 'Whisky, honey and lemon topped with hot water, studded with cloves and a cinnamon stick. Warm, sweet and soothing, it’s a cosy hug in a glass on a cold night.',
    shape: 'mug', glass: 'Glass mug', liquid: '#D9A55A', difficulty: 1, minutes: 5, strength: 'Medium', flavour: { sweet: 3, sour: 2, bitter: 0, boozy: 2, fresh: 1 },
    ingredients: [{ key: 'whiskey', alt: ['bourbon', 'scotch', 'brandy'], name: 'Whisky (blended Scotch, Irish or bourbon)', amount: '50 ml' }, { key: 'honey', alt: ['simple-syrup'], name: 'Honey syrup (2:1)', amount: '20 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '15 ml' }, { key: null, name: 'Hot water (just off the boil)', amount: '120 ml' }, { key: 'lemon', name: 'Lemon wheel, to garnish', amount: '1', optional: true }, { key: null, name: 'Cloves and a cinnamon stick', amount: '3 cloves, 1 stick', optional: true }],
    method: [
      'Fill a heatproof glass mug with hot water, leave it for a minute to warm, then tip the water out.',
      'Push 3 cloves into the rind of a lemon wheel and drop it into the warm mug.',
      'Add 20 ml honey syrup and 15 ml fresh lemon juice.',
      'Add 50 ml whisky.',
      'Pour in 120 ml water that has cooled for a minute after boiling (boiling water burns off the aroma), and stir until the honey dissolves.',
      'Add a cinnamon stick to stir with, and taste: add more honey or lemon to suit.',
    ], garnish: 'Lemon wheel with cloves and a cinnamon stick',
    story: 'The name comes from the Hindi tārī, a drink made from fermented palm sap, which the British met in colonial India in the 1600s. By the 1700s a toddy in Scotland meant whisky, hot water and sugar, and it has been a winter cure-all ever since. Jerry Thomas included toddies in his 1862 bar guide. It’s still the drink many people reach for when they feel a cold coming on.',
    tips: [
      'Whisky: a blended Scotch (Monkey Shoulder, Johnnie Walker Black) or Irish whiskey (Jameson) is classic; bourbon makes it sweeter, a peaty Scotch makes it smoky.',
      'Honey syrup (2:1) mixes in instantly; raw honey can sink and clump.',
      'Don’t use boiling water: it scorches the whisky and kills the aroma. Let it cool for a minute.',
      'Warm the glass first so the drink stays hot longer.',
      'Swap the water for black or chamomile tea for a deeper flavour.',
      'Too sweet: add more lemon. Too strong: add more hot water.',
    ],
    twists: [
      'Tea Toddy: use hot black, Earl Grey or chamomile tea instead of water.',
      'Apple Toddy: use hot apple cider instead of water.',
      'Brandy Toddy: use brandy or cognac.',
      'Rum Toddy: use dark rum and a pinch of nutmeg.',
    ],
    pairing: 'A winter evening, after a walk or before bed. Lovely with fruitcake, gingerbread, shortbread or mince pies.',
    prep: [
      'Honey syrup (2:1): stir 2 parts honey into 1 part warm water until loose. Keeps 2 weeks in the fridge.',
      'Stud lemon wheels with 3 cloves each.',
      'Boil the kettle and let it rest a minute before pouring.',
    ],
    batch: 'For 8: warm 960 ml water with 8 cloves and 2 cinnamon sticks in a saucepan until steaming (don’t boil). Take it off the heat, stir in 160 ml honey syrup, 120 ml lemon juice and 400 ml whisky. Keep it warm in a slow cooker or flask, and ladle into warm mugs with a clove-studded lemon wheel.' },
  { key: 'limoncello-spritz', name: 'Limoncello Spritz', taste: 'Lemony · Bubbly', description: 'Limoncello, prosecco and soda over ice with fresh mint and a slice of lemon. Sunny, sweet and zesty, like a lemon sorbet that sparkles.',
    shape: 'wine', glass: 'Wine glass', liquid: '#F3E39A', difficulty: 1, minutes: 2, strength: 'Light', flavour: { sweet: 4, sour: 2, bitter: 0, boozy: 1, fresh: 5 },
    ingredients: [{ key: 'limoncello', name: 'Limoncello, chilled', amount: '50 ml' }, { key: 'prosecco', alt: ['champagne'], name: 'Dry prosecco, chilled', amount: '75 ml' }, { key: 'soda-water', alt: ['sparkling-water'], name: 'Soda water, chilled', amount: '25 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '5 ml', optional: true }, { key: 'mint', name: 'Mint sprig, to garnish', amount: '1 sprig', optional: true }, { key: 'lemon', name: 'Lemon slice, to garnish', amount: '1 slice', optional: true }, ice()],
    method: [
      'Keep the limoncello in the freezer and the prosecco and soda in the fridge for at least an hour.',
      'Fill a large wine glass to the top with cubed ice.',
      'Add 50 ml limoncello, plus 5 ml fresh lemon juice to keep it from tasting too sweet.',
      'Pour in 75 ml cold prosecco slowly, tilting the glass to keep the bubbles.',
      'Top with 25 ml cold soda water.',
      'Lift gently once from the bottom with a bar spoon, then tuck in a lemon slice and a slapped mint sprig.',
    ], garnish: 'Lemon slice and mint sprig',
    story: 'Limoncello, the lemon-peel liqueur, comes from the Sorrento Peninsula, the Amalfi Coast and Capri, which all claim it; it was a homemade digestivo long before Massimo Canale registered the name in Capri in 1988. Traditionally it’s made with the thick-skinned Sfusato Amalfitano or Sorrento lemons. The spritz is a modern serve, inspired by the Aperol Spritz craze, with no known creator.',
    tips: [
      'Limoncello: Pallini or Villa Massa are great; homemade is even better.',
      'A dry (brut) prosecco balances the sweetness of the limoncello.',
      'A splash of fresh lemon makes it taste brighter and less sugary.',
      'Keep the limoncello in the freezer: it won’t freeze and keeps the drink ice-cold.',
      'Too sweet: add more soda and lemon. Too weak: cut the soda.',
    ],
    twists: [
      'Limoncello Royale: use champagne instead of prosecco and skip the soda.',
      'Basil Limoncello Spritz: swap the mint for a few basil leaves.',
      'Limoncello Collins: shake limoncello with gin and lemon, top with soda.',
      'Berry Limoncello Spritz: drop in a few raspberries.',
    ],
    pairing: 'A summer aperitivo or after-dinner drink. Lovely with seafood pasta, burrata, grilled prawns or lemon tart.',
    prep: [
      'Freeze the limoncello and chill the prosecco and soda for at least an hour.',
      'Cut lemon slices and keep mint sprigs fresh in cold water.',
    ],
    batch: 'For 8: chill 400 ml limoncello, one 750 ml bottle of prosecco and 200 ml soda. In a big jug, add the limoncello and 40 ml lemon juice, then the prosecco and soda just before serving, and lift once. Pour over ice-filled glasses within 15 minutes and garnish each with lemon and mint.' },
  { key: 'blue-lagoon', name: 'Blue Lagoon', taste: 'Sweet · Citrus', description: 'Vodka and blue curaçao topped with lemonade and a squeeze of fresh lemon, glowing electric blue over ice. Sweet, citrusy and fizzy, and the most eye-catching drink on any table.',
    shape: 'highball', glass: 'Highball', liquid: '#3E8FD0', difficulty: 1, minutes: 2, strength: 'Medium', flavour: { sweet: 4, sour: 2, bitter: 0, boozy: 2, fresh: 3 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '40 ml' }, { key: 'blue-curacao', name: 'Blue curaçao', amount: '20 ml' }, { key: 'lemonade', alt: ['lemon-lime-soda'], name: 'Lemonade (cloudy or clear)', amount: '120 ml' }, { key: 'lemon', name: 'Fresh lemon juice', amount: '10 ml', optional: true }, { key: 'lemon', name: 'Lemon wheel, to garnish', amount: '1', optional: true }, { key: null, name: 'Cocktail cherry, to garnish', amount: '1', optional: true }, ice()],
    method: [
      'Put a highball glass in the freezer for a few minutes, and keep the lemonade in the fridge.',
      'Fill the glass to the top with cubed ice.',
      'Add 40 ml vodka and 20 ml blue curaçao.',
      'Add 10 ml fresh lemon juice: it sharpens the drink and keeps it from tasting like sweets.',
      'Top with 120 ml cold lemonade, pouring slowly to keep the fizz.',
      'Stir gently once to spread the colour, then garnish with a lemon wheel and a cherry on a pick.',
    ], garnish: 'Lemon wheel and cherry',
    story: 'Usually credited to Andy MacElhone, son of Harry, at Harry’s New York Bar in Paris, around 1960 (some sources say 1972). The story goes that he made it when blue curaçao reached the market, as a nod to his father’s White Lady. Its glowing blue colour made it a star of the cocktail menus of the 1980s. Blue curaçao itself is an orange liqueur made from the dried peel of the laraha orange of Curaçao, coloured blue.',
    tips: [
      'A splash of fresh lemon makes it much less sugary and more refreshing.',
      'Use cloudy lemonade for a softer, fruitier drink, or a lemon-lime soda (Sprite, 7UP) for a crisper one.',
      'Bols and Giffard make good blue curaçao; cheaper brands can taste of nothing but sugar.',
      'Fill the glass with ice so it stays cold and the colour stays bright.',
      'Too sweet: add more lemon or swap half the lemonade for soda water.',
    ],
    twists: [
      'Blue Hawaiian: add rum, pineapple and cream of coconut.',
      'Blue Lagoon Mocktail: use blue curaçao syrup instead of the liqueur and leave out the vodka.',
      'Electric Lemonade: shake the vodka, curaçao and fresh lemon with syrup and top with soda.',
      'Shaken Blue Lagoon: shake vodka, curaçao and lemon, strain into a coupe and top with a splash of lemonade.',
    ],
    pairing: 'A fun party drink. Great with fish tacos, nachos, popcorn or fried calamari.',
    prep: [
      'Chill the lemonade and the vodka well ahead.',
      'Cut lemon wheels and squeeze some fresh juice.',
    ],
    batch: 'For 8: mix 320 ml vodka, 160 ml blue curaçao and 80 ml lemon juice in a jug and chill. Add 960 ml cold lemonade just before serving, stir gently and pour over ice-filled glasses.' },
  { key: 'vodka-cranberry', name: 'Cape Codder', taste: 'Tart · Clean', description: 'Vodka and cranberry juice over ice with a good squeeze of fresh lime. Crisp, tart and clean, it’s a reliable favourite at any bar.',
    shape: 'highball', glass: 'Highball', liquid: '#B9435B', difficulty: 1, minutes: 2, strength: 'Light', flavour: { sweet: 2, sour: 3, bitter: 0, boozy: 2, fresh: 4 },
    ingredients: [{ key: 'vodka', name: 'Vodka', amount: '50 ml' }, { key: 'cranberry-juice', name: 'Cranberry juice, chilled', amount: '120 ml' }, { key: 'lime', name: 'Fresh lime juice', amount: '10 ml', optional: true }, { key: 'lime', name: 'Lime wedge, to garnish', amount: '1 wedge', optional: true }, ice()],
    method: [
      'Put a highball glass in the freezer for a few minutes.',
      'Fill the glass to the top with cubed ice.',
      'Squeeze in 10 ml fresh lime juice.',
      'Add 50 ml vodka.',
      'Top with 120 ml cold cranberry juice.',
      'Stir gently for 5 seconds and garnish with a lime wedge.',
    ], garnish: 'Lime wedge',
    story: 'Named after Cape Cod in Massachusetts, home to many cranberry bogs. Ocean Spray, the cranberry growers’ cooperative, promoted a vodka and cranberry drink called the Red Devil in 1945, and the Cape Codder name took over in the 1960s. It became the parent of a family of breezy drinks, from the Sea Breeze to the Bay Breeze and the Cosmopolitan.',
    tips: [
      'Use cranberry juice cocktail; pure cranberry juice is very tart, so add 10 ml sugar syrup if you use it.',
      'A good squeeze of fresh lime makes all the difference.',
      'Chill the vodka and the juice so the ice lasts longer.',
      'Any clean vodka works: Smirnoff, Absolut or Tito’s.',
      'Too sweet: add more lime. Too tart: add 10 ml sugar syrup.',
    ],
    twists: [
      'Sea Breeze: add 30 ml grapefruit juice.',
      'Bay Breeze: add 30 ml pineapple juice.',
      'Cranberry Mule: top with ginger beer.',
      'Cape Cod Spritz: top with 50 ml soda water for a lighter drink.',
    ],
    pairing: 'An easy, any-time drink. Great with roast turkey, cheese boards, salted pretzels or a sandwich.',
    prep: [
      'Chill the vodka and cranberry juice well ahead.',
      'Cut lime wedges and squeeze some fresh juice.',
    ],
    batch: 'For 8: mix 400 ml vodka, 960 ml cranberry juice and 80 ml lime juice in a jug and chill (use within 6 hours). Pour 180 ml over each ice-filled glass and add a lime wedge.' },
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
