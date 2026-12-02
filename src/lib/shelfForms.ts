/** How a non-bottle shelf item is drawn: a carton, a tub, a jar, a box of tea, or the fruit or vegetable itself. */
export type ShelfForm = 'carton' | 'tub' | 'jar' | 'box' | 'bag' | 'tin' | 'round' | 'banana' | 'berries' | 'leafy' | 'carrot' | 'beet' | 'celery' | 'dates' | 'pineapple';

export const SHELF_FORMS: Record<string, ShelfForm> = {
  'skim-milk': 'carton', 'oat-milk': 'carton', 'almond-milk': 'carton', 'soy-milk': 'carton', 'macadamia-milk': 'carton', 'lactose-free-milk': 'carton',
  'coconut-milk': 'carton', 'coconut-water': 'carton',
  'condensed-milk': 'tin', 'drinking-chocolate': 'tin', matcha: 'tin', 'malt-powder': 'tin',
  'protein-powder': 'tub', yoghurt: 'tub', 'ice-cream': 'tub',
  'instant-coffee': 'jar', turmeric: 'jar', 'chia-seeds': 'jar', 'peanut-butter': 'jar', 'hazelnut-spread': 'jar',
  'black-tea': 'box', 'earl-grey': 'box', 'green-tea': 'box', 'jasmine-tea': 'box', 'peppermint-tea': 'box', 'chamomile-tea': 'box', rooibos: 'box', 'hibiscus-tea': 'box', chai: 'box', oats: 'box',
  'tapioca-pearls': 'bag', marshmallows: 'bag', cookies: 'bag',
  banana: 'banana', blueberries: 'berries', 'mixed-berries': 'berries', pineapple: 'pineapple',
  mango: 'round', peach: 'round', kiwi: 'round', apple: 'round', pear: 'round', avocado: 'round',
  spinach: 'leafy', kale: 'leafy', carrot: 'carrot', beetroot: 'beet', celery: 'celery', dates: 'dates',
};
