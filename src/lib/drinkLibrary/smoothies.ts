import type { Cocktail, Ingredient } from '../cocktails';
import { ice, staple, x } from '../cocktailLibrary/build';
import { BLEND_MILKS, describe, make, milkIngredient, milkVariant, slug, type Milk } from './common';

/**
 * Smoothies: about thirty classics, each blended for real, in every milk (where it's a milk smoothie) and with a
 * protein, chia or oat boost. Steps always say how much of everything goes in.
 */
type Smoothie = {
  name: string; liquid: string; taste: string; about: string; fruit: Ingredient[]; fruitStep: string; flavour: [number, number, number, number, number];
  milk?: string; base?: { item: Ingredient; step: string }; garnish?: string; oats?: boolean;
};
const STRAWS = ['#E94B5B', '#3F8F5A', '#F2C14E', '#4FB3D9', '#B072C9'];
const banana = x('banana', '1');
const BASES: Smoothie[] = [
  { name: 'Banana', liquid: '#F1E3B0', taste: 'Creamy · Sweet', about: 'Ripe banana, milk and a little honey blended until thick. Simple and filling.', milk: '250 ml',
    fruit: [banana, x('honey', '10 ml')], fruitStep: 'Add 1 banana and 10 ml honey to a blender.', flavour: [3, 0, 0, 0, 1], garnish: 'Banana slice' },
  { name: 'Strawberry Banana', liquid: '#F2A6A6', taste: 'Fruity · Creamy', about: 'The classic: sweet strawberries and banana blended with milk.', milk: '200 ml',
    fruit: [x('strawberries', '6'), banana], fruitStep: 'Add 6 hulled strawberries and 1 banana to a blender.', flavour: [3, 1, 0, 0, 2], garnish: 'Strawberry' },
  { name: 'Berry Blast', liquid: '#A8385A', taste: 'Berry · Tangy', about: 'Frozen mixed berries, banana and yoghurt blended thick and purple.', milk: '150 ml',
    fruit: [x('mixed-berries', '150 g'), banana, x('yoghurt', '100 g')], fruitStep: 'Add 150 g frozen mixed berries, 1 banana and 100 g Greek yoghurt to a blender.', flavour: [3, 2, 0, 0, 2], garnish: 'Blueberries' },
  { name: 'Blueberry Oat', liquid: '#7A6AA8', taste: 'Hearty · Fruity', about: 'Blueberries, banana and oats: a breakfast you can drink on the way out.', milk: '250 ml', oats: true,
    fruit: [x('blueberries', '100 g'), banana, x('oats', '30 g'), x('honey', '10 ml')], fruitStep: 'Add 100 g blueberries, 1 banana, 30 g rolled oats and 10 ml honey to a blender.', flavour: [3, 1, 0, 0, 1], garnish: 'Blueberries' },
  { name: 'Mango Lassi', liquid: '#F4C25A', taste: 'Tropical · Creamy', about: 'Ripe mango blended with yoghurt, milk and a pinch of cardamom, Indian style.', milk: '100 ml',
    fruit: [x('mango', '1'), x('yoghurt', '150 g'), x('honey', '10 ml'), staple('Ground cardamom', '1 pinch')], fruitStep: 'Add the flesh of 1 mango, 150 g Greek yoghurt, 10 ml honey and 1 pinch of cardamom to a blender.', flavour: [4, 1, 0, 0, 2] },
  { name: 'Peanut Butter Banana', liquid: '#D9B98A', taste: 'Nutty · Rich', about: 'Banana and peanut butter blended with milk. Tastes like dessert, keeps you full.', milk: '250 ml',
    fruit: [banana, x('peanut-butter', '1 tbsp'), x('honey', '10 ml')], fruitStep: 'Add 1 banana, 1 tbsp peanut butter and 10 ml honey to a blender.', flavour: [3, 0, 0, 0, 0], garnish: 'Banana slice' },
  { name: 'Chocolate Peanut Butter', liquid: '#8A5A3A', taste: 'Chocolatey · Nutty', about: 'Banana, peanut butter and chocolate blended with milk. Peanut butter cup in a glass.', milk: '250 ml',
    fruit: [banana, x('peanut-butter', '1 tbsp'), x('drinking-chocolate', '1 tbsp')], fruitStep: 'Add 1 banana, 1 tbsp peanut butter and 1 tbsp drinking chocolate to a blender.', flavour: [4, 0, 1, 0, 0], garnish: 'Cocoa dust' },
  { name: 'Breakfast Oat', liquid: '#E3D2B0', taste: 'Hearty · Warming', about: 'Oats, banana, honey and cinnamon blended with milk. Porridge, but quicker.', milk: '250 ml', oats: true,
    fruit: [x('oats', '40 g'), banana, x('honey', '10 ml'), staple('Ground cinnamon', '1 pinch')], fruitStep: 'Add 40 g rolled oats, 1 banana, 10 ml honey and 1 pinch of cinnamon to a blender.', flavour: [3, 0, 0, 0, 0], garnish: 'Grated cinnamon' },
  { name: 'Coffee Banana', liquid: '#B99470', taste: 'Coffee · Creamy', about: 'A shot of espresso blended with banana, oats and milk. Breakfast and coffee in one.', milk: '200 ml', oats: true,
    fruit: [x('espresso', '30 ml', 'Espresso, cooled'), banana, x('oats', '20 g')], fruitStep: 'Add 30 ml cooled espresso, 1 banana and 20 g rolled oats to a blender.', flavour: [2, 0, 2, 0, 0], garnish: 'Three coffee beans' },
  { name: 'Matcha Banana', liquid: '#C9D99A', taste: 'Grassy · Creamy', about: 'Matcha and banana blended with milk and honey. Green, gentle energy.', milk: '250 ml',
    fruit: [x('matcha', '1 tsp'), banana, x('honey', '10 ml')], fruitStep: 'Add 1 tsp matcha, 1 banana and 10 ml honey to a blender.', flavour: [3, 0, 1, 0, 2] },
  { name: 'Avocado', liquid: '#C9D88A', taste: 'Silky · Rich', about: 'Avocado and banana blended with milk and honey into something impossibly smooth.', milk: '250 ml',
    fruit: [x('avocado', '1/2'), banana, x('honey', '15 ml')], fruitStep: 'Add 1/2 avocado, 1 banana and 15 ml honey to a blender.', flavour: [3, 0, 0, 0, 1] },
  { name: 'Date & Cinnamon', liquid: '#C9A27E', taste: 'Caramelly · Warming', about: 'Dates, banana and cinnamon blended with milk. Naturally sweet, like caramel.', milk: '250 ml',
    fruit: [x('dates', '4'), banana, staple('Ground cinnamon', '1 pinch')], fruitStep: 'Add 4 pitted dates, 1 banana and 1 pinch of cinnamon to a blender.', flavour: [4, 0, 0, 0, 0], garnish: 'Grated cinnamon' },
  { name: 'Raspberry Vanilla', liquid: '#E58AA0', taste: 'Tangy · Creamy', about: 'Raspberries, yoghurt and vanilla blended with milk. Like raspberry ripple.', milk: '150 ml',
    fruit: [x('raspberries', '100 g'), x('yoghurt', '100 g'), x('vanilla-syrup', '10 ml', 'Vanilla syrup')], fruitStep: 'Add 100 g raspberries, 100 g Greek yoghurt and 10 ml vanilla syrup to a blender.', flavour: [3, 2, 0, 0, 2], garnish: 'Raspberries' },
  { name: 'Carrot Cake', liquid: '#EBA868', taste: 'Spiced · Sweet', about: 'Carrot, banana, dates and warm spices blended with milk. Carrot cake, drinkable.', milk: '200 ml',
    fruit: [x('carrot', '1'), banana, x('dates', '2'), staple('Ground cinnamon', '1 pinch'), staple('Ground nutmeg', '1 pinch')], fruitStep: 'Add 1 grated carrot, 1 banana, 2 pitted dates and 1 pinch each of cinnamon and nutmeg to a blender.', flavour: [3, 0, 0, 0, 1], garnish: 'Grated nutmeg' },
  { name: 'Peach & Ginger', liquid: '#F4B98A', taste: 'Fruity · Spicy', about: 'Ripe peach, a slice of ginger, yoghurt and honey blended with milk.', milk: '150 ml',
    fruit: [x('peach', '1'), x('ginger', '1 slice', 'Fresh ginger'), x('yoghurt', '100 g'), x('honey', '10 ml')], fruitStep: 'Add 1 stoned peach, 1 slice of fresh ginger, 100 g Greek yoghurt and 10 ml honey to a blender.', flavour: [3, 1, 0, 0, 2] },
  { name: 'Blueberry Banana', liquid: '#9A8AC2', taste: 'Fruity · Creamy', about: 'Blueberries and banana blended with milk. Purple, sweet and simple.', milk: '250 ml',
    fruit: [x('blueberries', '100 g'), banana], fruitStep: 'Add 100 g blueberries and 1 banana to a blender.', flavour: [3, 1, 0, 0, 2], garnish: 'Blueberries' },
  { name: 'Chocolate Banana', liquid: '#9A6A4A', taste: 'Chocolatey · Creamy', about: 'Banana and chocolate blended with milk. The one kids always ask for.', milk: '250 ml',
    fruit: [banana, x('drinking-chocolate', '1 tbsp')], fruitStep: 'Add 1 banana and 1 tbsp drinking chocolate to a blender.', flavour: [4, 0, 1, 0, 0], garnish: 'Cocoa dust' },
  // Fruit-and-juice smoothies (no milk)
  { name: 'Tropical', liquid: '#F6C24A', taste: 'Tropical · Sunny', about: 'Mango, pineapple and banana blended with coconut water. A holiday in a glass.',
    base: { item: x('coconut-water', '200 ml'), step: 'Pour in 200 ml coconut water.' }, fruit: [x('mango', '1'), x('pineapple', '100 g'), banana],
    fruitStep: 'Add the flesh of 1 mango, 100 g pineapple and 1 banana to a blender.', flavour: [4, 1, 0, 0, 3], garnish: 'Pineapple wedge' },
  { name: 'Green Goddess', liquid: '#9BC25A', taste: 'Green · Fresh', about: 'Spinach, pineapple, banana and lime with coconut water. Green, but it tastes like fruit.',
    base: { item: x('coconut-water', '200 ml'), step: 'Pour in 200 ml coconut water.' }, fruit: [x('spinach', '30 g'), x('pineapple', '100 g'), banana, x('lime', '10 ml')],
    fruitStep: 'Add 30 g baby spinach, 100 g pineapple, 1 banana and 10 ml fresh lime juice to a blender.', flavour: [3, 1, 0, 0, 4], garnish: 'Mint sprig' },
  { name: 'Kale & Apple', liquid: '#7FA84A', taste: 'Green · Zesty', about: 'Kale, apple, ginger and lemon blended with apple juice. Bright and clean.',
    base: { item: x('apple-juice', '200 ml'), step: 'Pour in 200 ml apple juice.' }, fruit: [x('kale', '30 g'), x('apple', '1'), x('ginger', '1 slice', 'Fresh ginger'), x('lemon', '10 ml')],
    fruitStep: 'Add 30 g kale, 1 cored apple, 1 slice of ginger and 10 ml fresh lemon juice to a blender.', flavour: [2, 2, 1, 0, 4], garnish: 'Mint sprig' },
  { name: 'Kiwi Green', liquid: '#A8C85A', taste: 'Tangy · Fresh', about: 'Kiwi, spinach and banana blended with apple juice. Zingy and very green.',
    base: { item: x('apple-juice', '200 ml'), step: 'Pour in 200 ml apple juice.' }, fruit: [x('kiwi', '2'), x('spinach', '30 g'), banana],
    fruitStep: 'Add 2 peeled kiwi fruit, 30 g baby spinach and 1 banana to a blender.', flavour: [3, 2, 0, 0, 4], garnish: 'Kiwi slice' },
  { name: 'Piña Colada', liquid: '#F3E3A8', taste: 'Tropical · Creamy', about: 'Pineapple, banana and coconut milk blended thick. All the holiday, none of the rum.',
    base: { item: x('coconut-milk', '200 ml'), step: 'Pour in 200 ml coconut milk.' }, fruit: [x('pineapple', '150 g'), banana],
    fruitStep: 'Add 150 g pineapple and 1 banana to a blender.', flavour: [4, 1, 0, 0, 2], garnish: 'Pineapple wedge' },
  { name: 'Watermelon Mint', liquid: '#F07A82', taste: 'Juicy · Minty', about: 'Watermelon, mint and lime blended with ice. The most refreshing thing on a hot day.',
    base: { item: x('lime', '15 ml'), step: 'Add 15 ml fresh lime juice.' }, fruit: [x('watermelon', '300 g'), x('mint', '6 leaves', 'Mint leaves')],
    fruitStep: 'Add 300 g seedless watermelon and 6 mint leaves to a blender.', flavour: [3, 1, 0, 0, 5], garnish: 'Watermelon wedge' },
  { name: 'Orange Sunrise', liquid: '#F49A4A', taste: 'Sunny · Fruity', about: 'Orange juice, mango and strawberries blended bright orange.',
    base: { item: x('orange-juice', '200 ml'), step: 'Pour in 200 ml orange juice.' }, fruit: [x('mango', '1'), x('strawberries', '4'), banana],
    fruitStep: 'Add the flesh of 1 mango, 4 hulled strawberries and 1 banana to a blender.', flavour: [4, 2, 0, 0, 3], garnish: 'Orange wheel' },
  { name: 'Strawberry Mango', liquid: '#F4905A', taste: 'Fruity · Tropical', about: 'Strawberries and mango blended with orange juice. Sweet, tangy and sunny.',
    base: { item: x('orange-juice', '200 ml'), step: 'Pour in 200 ml orange juice.' }, fruit: [x('strawberries', '6'), x('mango', '1')],
    fruitStep: 'Add 6 hulled strawberries and the flesh of 1 mango to a blender.', flavour: [4, 2, 0, 0, 3], garnish: 'Strawberry' },
  { name: 'Pineapple Ginger', liquid: '#F2D36A', taste: 'Tropical · Spicy', about: 'Pineapple and fresh ginger blended with coconut water and lime.',
    base: { item: x('coconut-water', '200 ml'), step: 'Pour in 200 ml coconut water.' }, fruit: [x('pineapple', '150 g'), x('ginger', '2 slices', 'Fresh ginger'), x('lime', '15 ml')],
    fruitStep: 'Add 150 g pineapple, 2 slices of fresh ginger and 15 ml fresh lime juice to a blender.', flavour: [3, 2, 0, 0, 4], garnish: 'Pineapple wedge' },
  { name: 'Berry Beet', liquid: '#8E2448', taste: 'Earthy · Berry', about: 'Beetroot, berries and banana blended with apple juice. Deep red and full of goodness.',
    base: { item: x('apple-juice', '200 ml'), step: 'Pour in 200 ml apple juice.' }, fruit: [x('beetroot', '1/2'), x('mixed-berries', '100 g'), banana],
    fruitStep: 'Add 1/2 cooked beetroot, 100 g frozen mixed berries and 1 banana to a blender.', flavour: [3, 1, 1, 0, 2], garnish: 'Blueberries' },
  { name: 'Passion Mango', liquid: '#F2B03A', taste: 'Tangy · Tropical', about: 'Passion fruit and mango blended with yoghurt and orange juice.',
    base: { item: x('orange-juice', '150 ml'), step: 'Pour in 150 ml orange juice.' }, fruit: [x('passion-fruit', '2'), x('mango', '1'), x('yoghurt', '100 g')],
    fruitStep: 'Add the pulp of 2 passion fruit, the flesh of 1 mango and 100 g Greek yoghurt to a blender.', flavour: [4, 2, 0, 0, 3] },
  { name: 'Cucumber Green', liquid: '#B8D88A', taste: 'Green · Fresh', about: 'Cucumber, spinach, apple, lemon and ginger blended with coconut water. Spa-day fresh.',
    base: { item: x('coconut-water', '200 ml'), step: 'Pour in 200 ml coconut water.' }, fruit: [x('cucumber', '1/2'), x('spinach', '20 g'), x('apple', '1'), x('lemon', '10 ml'), x('ginger', '1 slice', 'Fresh ginger')],
    fruitStep: 'Add 1/2 cucumber, 20 g baby spinach, 1 cored apple, 10 ml fresh lemon juice and 1 slice of ginger to a blender.', flavour: [2, 2, 0, 0, 5], garnish: 'Cucumber slice' },
];
const BOOSTS = [
  { label: 'Protein', item: x('protein-powder', '30 g'), step: 'Add 30 g protein powder.', note: 'With a scoop of protein.' },
  { label: 'Chia', item: x('chia-seeds', '1 tbsp'), step: 'Add 1 tbsp chia seeds.', note: 'With chia seeds for staying power.' },
  { label: 'Oat', item: x('oats', '30 g'), step: 'Add 30 g rolled oats.', note: 'With oats to keep you going.' },
];

export const SMOOTHIES: Cocktail[] = BASES.flatMap((base, index) => {
  const straw = STRAWS[index % STRAWS.length];
  const milks: (Milk | undefined)[] = base.milk ? BLEND_MILKS : [undefined];
  return milks.flatMap((milk) => [undefined, ...BOOSTS.filter((boost) => !(boost.label === 'Oat' && base.oats))].map((boost) => {
    const name = `${base.name}${boost ? ` ${boost.label}` : ''} Smoothie${milk?.label ? ` with ${milk.label} Milk` : ''}`;
    const [s, so, b, bo, f] = base.flavour;
    return make('smoothie', {
      name, taste: base.taste, glass: 'jar', liquid: base.liquid, level: [1, 4], flavour: [s, so, b, bo, f],
      ingredients: [...base.fruit, ...(milk && base.milk ? [milkIngredient(milk, base.milk)] : []), ...(base.base ? [base.base.item] : []), ...(boost ? [boost.item] : []), ice('Blended')],
      method: [base.fruitStep, milk && base.milk ? `Pour in ${base.milk} ${milk.name}.` : base.base!.step, ...(boost ? [boost.step] : []), 'Add 4 ice cubes and blend for 45 seconds until smooth.', 'Pour into a tall glass and add a straw.'],
      garnish: base.garnish, look: { foam: 'froth', straw, opaque: true },
      description: describe(base.about, boost?.note, milk?.label && `Made with ${milk.note}.`),
      variantOf: slug(`${base.name} Smoothie`), variant: [milk ? milkVariant(milk) : undefined, boost?.label].filter(Boolean).join(' · ') || 'Classic',
    });
  }));
});
