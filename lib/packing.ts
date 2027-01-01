import type { Forecast } from './weather'
import type { WeatherHighlight, ItemType, ScaledMultiplier } from '@/types/database'

export interface PackingItemTemplate {
  /** Stable template identity; do not change when display text changes. */
  key: string
  category: string
  name: string
  quantity: number
  itemType: ItemType
  scaledMultiplier?: ScaledMultiplier
  highlight: (forecast: Forecast) => { level: WeatherHighlight; reason: string | null }
}

function highlight(level: WeatherHighlight, reason: string | null = null) {
  return { level, reason }
}

const ITEMS: PackingItemTemplate[] = [
  // SHELTER
  { key: '7340dff593874fbb', category: 'Shelter', name: 'Tent', quantity: 1, itemType: 'personal', highlight: () => highlight('grey') },
  { key: '591d3233f3f65ddd', category: 'Shelter', name: 'Tarp', quantity: 1, itemType: 'group', highlight: (f) => f.maxPrecipProbability > 40 ? highlight('red', 'Rain expected — tarp provides extra protection') : highlight('yellow') },
  { key: '4b4ab2f5d631f6d9', category: 'Shelter', name: 'Tent stakes', quantity: 8, itemType: 'personal', highlight: () => highlight('grey') },
  { key: 'e6a5c5d093fa9c85', category: 'Shelter', name: 'Mallet', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },
  { key: '6cc974ebcbed478b', category: 'Shelter', name: 'Guy lines', quantity: 4, itemType: 'personal', highlight: (f) => f.maxWindspeed > 40 ? highlight('red', `High winds expected (${Math.round(f.maxWindspeed)} km/h)`) : highlight('grey') },
  { key: '4c184044a29c7efe', category: 'Shelter', name: 'Tent footprint', quantity: 1, itemType: 'personal', highlight: () => highlight('grey') },

  // SLEEP
  { key: 'e0caf894f1c176e8', category: 'Sleep', name: 'Sleeping bag', quantity: 1, itemType: 'personal', highlight: (f) => f.tempMinOverall < 5 ? highlight('red', `Cold nights expected (${Math.round(f.tempMinOverall)}°C)`) : f.tempMinOverall < 15 ? highlight('yellow', `Cool nights — use appropriate rating`) : highlight('grey') },
  { key: '43e11b980ed5b63e', category: 'Sleep', name: 'Sleeping pad', quantity: 1, itemType: 'personal', highlight: (f) => f.tempMinOverall < 10 ? highlight('yellow', 'Insulation from cold ground') : highlight('grey') },
  { key: '9693c812a7228934', category: 'Sleep', name: 'Pillow', quantity: 1, itemType: 'personal', highlight: () => highlight('grey') },
  { key: '683a2acacef358fa', category: 'Sleep', name: 'Eye mask', quantity: 1, itemType: 'personal', highlight: () => highlight('grey') },
  { key: '90931706414b6422', category: 'Sleep', name: 'Earplugs', quantity: 1, itemType: 'personal', highlight: () => highlight('grey') },

  // CLOTHING
  { key: '8e0c52c67af226e0', category: 'Clothing', name: 'Base layers (thermal)', quantity: 2, itemType: 'personal', highlight: (f) => f.tempMinOverall < 5 ? highlight('red', `Below-freezing nights — base layers essential`) : f.tempMinOverall < 12 ? highlight('yellow', `Cool nights expected`) : highlight('grey') },
  { key: 'e03fde683b1fda8e', category: 'Clothing', name: 'Insulating layer / fleece', quantity: 1, itemType: 'personal', highlight: (f) => f.tempMinOverall < 10 ? highlight('red', `Cold conditions expected`) : highlight('yellow') },
  { key: '49721978b0cd6d11', category: 'Clothing', name: 'Rain jacket', quantity: 1, itemType: 'personal', highlight: (f) => f.maxPrecipProbability > 40 ? highlight('red', `${Math.round(f.maxPrecipProbability)}% rain chance`) : f.maxPrecipProbability > 20 ? highlight('yellow', 'Some rain possible') : highlight('grey') },
  { key: 'fa2cd537582a22bd', category: 'Clothing', name: 'Warm hat / beanie', quantity: 1, itemType: 'personal', highlight: (f) => f.tempMinOverall < 8 ? highlight('red', 'Cold nights — hat essential') : f.tempMinOverall < 15 ? highlight('yellow') : highlight('grey') },
  { key: 'e03386592d5ad14b', category: 'Clothing', name: 'Gloves', quantity: 1, itemType: 'personal', highlight: (f) => f.tempMinOverall < 5 ? highlight('red', 'Near-freezing temps') : f.tempMinOverall < 10 ? highlight('yellow') : highlight('grey') },
  { key: 'b23101d97aaa3c35', category: 'Clothing', name: 'Hiking boots', quantity: 1, itemType: 'personal', highlight: () => highlight('yellow') },
  { key: '8477badfb38ad1ce', category: 'Clothing', name: 'Camp shoes / sandals', quantity: 1, itemType: 'personal', highlight: () => highlight('grey') },
  { key: '81934c27d3a73401', category: 'Clothing', name: 'Socks (x5)', quantity: 5, itemType: 'personal', highlight: () => highlight('yellow') },
  { key: '5156cd66b6a85b67', category: 'Clothing', name: 'Underwear (x5)', quantity: 5, itemType: 'personal', highlight: () => highlight('grey') },
  { key: '701c8215dde5a46a', category: 'Clothing', name: 'Sun hat / cap', quantity: 1, itemType: 'personal', highlight: (f) => f.tempMaxOverall > 25 ? highlight('red', `Hot days expected (${Math.round(f.tempMaxOverall)}°C)`) : highlight('grey') },
  { key: 'aaf89823877f95d8', category: 'Clothing', name: 'T-shirts (x3)', quantity: 3, itemType: 'personal', highlight: () => highlight('grey') },
  { key: '1913e6d2063105f1', category: 'Clothing', name: 'Shorts / lightweight trousers', quantity: 2, itemType: 'personal', highlight: () => highlight('grey') },

  // KITCHEN
  { key: '12103a028af14817', category: 'Kitchen', name: 'Camp stove', quantity: 1, itemType: 'group', highlight: () => highlight('yellow') },
  { key: 'c8cc13706624f70b', category: 'Kitchen', name: 'Fuel canisters', quantity: 2, itemType: 'scaled', scaledMultiplier: 'per_night', highlight: () => highlight('yellow') },
  { key: '633382475bd98b5f', category: 'Kitchen', name: 'Lighter / matches', quantity: 2, itemType: 'group', highlight: () => highlight('red', 'Fire-starting is safety-critical') },
  { key: '6c20d09d81edc0b8', category: 'Kitchen', name: 'Cook pot', quantity: 1, itemType: 'group', highlight: () => highlight('yellow') },
  { key: '3772384dd3cac399', category: 'Kitchen', name: 'Frying pan', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },
  { key: '6c5fea52db234735', category: 'Kitchen', name: 'Utensils set', quantity: 1, itemType: 'scaled', scaledMultiplier: 'per_person', highlight: () => highlight('grey') },
  { key: 'ecc62bb47ac889df', category: 'Kitchen', name: 'Plates / bowls', quantity: 1, itemType: 'scaled', scaledMultiplier: 'per_person', highlight: () => highlight('grey') },
  { key: '07e9e54001afd158', category: 'Kitchen', name: 'Mugs', quantity: 1, itemType: 'scaled', scaledMultiplier: 'per_person', highlight: () => highlight('grey') },
  { key: 'eaf93a08df87d159', category: 'Kitchen', name: 'Camp knife', quantity: 1, itemType: 'group', highlight: () => highlight('yellow') },
  { key: '07df59e796892beb', category: 'Kitchen', name: 'Cutting board', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },
  { key: 'b37742ac4e0dca8a', category: 'Kitchen', name: 'Washing basin', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },
  { key: '9330ba7f6a01943d', category: 'Kitchen', name: 'Biodegradable dish soap', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },
  { key: '37e34c2c605d3981', category: 'Kitchen', name: 'Food storage bags / containers', quantity: 4, itemType: 'group', highlight: () => highlight('grey') },
  { key: '77dc6a2ab3e0fcc1', category: 'Kitchen', name: 'Bear canister', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },
  { key: 'ddf21979ae266e77', category: 'Kitchen', name: 'Cooler / ice box', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },
  { key: 'aabcf9fc13a6746d', category: 'Kitchen', name: 'Water bottles (x2)', quantity: 2, itemType: 'personal', highlight: () => highlight('red', 'Hydration is always critical') },
  { key: 'e8509e4fc0e12886', category: 'Kitchen', name: 'Water filter / purifier', quantity: 1, itemType: 'group', highlight: () => highlight('yellow') },

  // FOOD
  { key: 'd7fe4f68fd5c3c8c', category: 'Food', name: 'Breakfast supplies', quantity: 1, itemType: 'scaled', scaledMultiplier: 'per_person_per_night', highlight: () => highlight('red', 'Essential — plan all meals before leaving') },
  { key: 'e475f18e649b04a1', category: 'Food', name: 'Lunch supplies', quantity: 1, itemType: 'scaled', scaledMultiplier: 'per_person_per_night', highlight: () => highlight('red') },
  { key: 'f63ab393bb142e08', category: 'Food', name: 'Dinner supplies', quantity: 1, itemType: 'scaled', scaledMultiplier: 'per_person_per_night', highlight: () => highlight('red') },
  { key: '53373b38fa06b808', category: 'Food', name: 'Snacks', quantity: 1, itemType: 'scaled', scaledMultiplier: 'per_person', highlight: () => highlight('yellow') },
  { key: 'd3b399c5a2bdede6', category: 'Food', name: 'Coffee / tea', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },
  { key: 'f27cf805d58c85e9', category: 'Food', name: 'Cooking oil', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },
  { key: 'e1a948b54df9f4f0', category: 'Food', name: 'Spices & condiments', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },

  // SAFETY
  { key: '3acc5d700eb6bb7f', category: 'Safety & Navigation', name: 'First aid kit', quantity: 1, itemType: 'group', highlight: () => highlight('red', 'Always required') },
  { key: 'eb4ea6af3a936453', category: 'Safety & Navigation', name: 'Map & compass', quantity: 1, itemType: 'group', highlight: () => highlight('yellow') },
  { key: 'b29d785867d6df18', category: 'Safety & Navigation', name: 'Headlamp + spare batteries', quantity: 1, itemType: 'personal', highlight: () => highlight('red', 'Essential for camp at night') },
  { key: '844d944492886e91', category: 'Safety & Navigation', name: 'Emergency blanket', quantity: 1, itemType: 'personal', highlight: () => highlight('yellow') },
  { key: '04308e432392ef79', category: 'Safety & Navigation', name: 'Whistle', quantity: 1, itemType: 'personal', highlight: () => highlight('yellow') },
  { key: '02df0494901c3f45', category: 'Safety & Navigation', name: 'Backup lighter', quantity: 1, itemType: 'group', highlight: () => highlight('yellow') },
  { key: '061352062ddb6602', category: 'Safety & Navigation', name: 'Multi-tool', quantity: 1, itemType: 'group', highlight: () => highlight('yellow') },
  { key: '2bd11f3cb020a869', category: 'Safety & Navigation', name: 'Repair kit (duct tape, patches)', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },

  // HYGIENE
  { key: '655b04996ce04159', category: 'Hygiene', name: 'Toothbrush & toothpaste', quantity: 1, itemType: 'personal', highlight: () => highlight('red') },
  { key: 'eb6d8d621910aeed', category: 'Hygiene', name: 'Biodegradable soap', quantity: 1, itemType: 'personal', highlight: () => highlight('yellow') },
  { key: 'f1a80746b918514a', category: 'Hygiene', name: 'Hand sanitiser', quantity: 1, itemType: 'group', highlight: () => highlight('red', 'Food prep hygiene essential') },
  { key: '541ff5168695af22', category: 'Hygiene', name: 'Toilet paper', quantity: 2, itemType: 'scaled', scaledMultiplier: 'per_person', highlight: () => highlight('red') },
  { key: '3adcfc42b4cdb267', category: 'Hygiene', name: 'Trowel (cat-hole digging)', quantity: 1, itemType: 'group', highlight: () => highlight('yellow') },
  { key: '5a647b08cd98a1e8', category: 'Hygiene', name: 'Sunscreen SPF 50+', quantity: 1, itemType: 'personal', highlight: (f) => f.tempMaxOverall > 22 ? highlight('red', `Sunny/warm conditions expected (${Math.round(f.tempMaxOverall)}°C)`) : highlight('yellow') },
  { key: '96be2df22796fb2f', category: 'Hygiene', name: 'Insect repellent', quantity: 1, itemType: 'personal', highlight: (f) => f.tempMaxOverall > 18 ? highlight('yellow', 'Warm weather — insects likely active') : highlight('grey') },
  { key: '918af04b54c5ec06', category: 'Hygiene', name: 'Lip balm with SPF', quantity: 1, itemType: 'personal', highlight: (f) => f.tempMaxOverall > 22 ? highlight('yellow') : highlight('grey') },
  { key: '96cb73c15ee9b44d', category: 'Hygiene', name: 'Towel (quick-dry)', quantity: 1, itemType: 'personal', highlight: () => highlight('grey') },

  // CAMP COMFORT
  { key: '60092198931156eb', category: 'Camp Comfort', name: 'Camp chairs', quantity: 1, itemType: 'personal', highlight: () => highlight('grey') },
  { key: 'abbe98386bb98dbb', category: 'Camp Comfort', name: 'Camp table', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },
  { key: 'cede636656ffff39', category: 'Camp Comfort', name: 'Lantern', quantity: 1, itemType: 'group', highlight: () => highlight('yellow') },
  { key: 'b3967333f60759e6', category: 'Camp Comfort', name: 'Firewood or firestarter', quantity: 1, itemType: 'scaled', scaledMultiplier: 'per_night', highlight: () => highlight('yellow') },
  { key: '8b656e0a983e9809', category: 'Camp Comfort', name: 'Axe / hatchet', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },
  { key: 'a61bc202270972b0', category: 'Camp Comfort', name: 'Shade shelter / extra tarp', quantity: 1, itemType: 'group', highlight: (f) => f.tempMaxOverall > 28 ? highlight('yellow', `Hot days expected — shade useful`) : highlight('grey') },
  { key: '8053c845046367be', category: 'Camp Comfort', name: 'Hammock', quantity: 1, itemType: 'personal', highlight: () => highlight('grey') },

  // EXTRAS
  { key: '20f88e20df7b78d9', category: 'Extras', name: 'Camera', quantity: 1, itemType: 'personal', highlight: () => highlight('grey') },
  { key: '70a69195d6900ad4', category: 'Extras', name: 'Binoculars', quantity: 1, itemType: 'personal', highlight: () => highlight('grey') },
  { key: '73e4bee93e59f3d7', category: 'Extras', name: 'Field guides / books', quantity: 1, itemType: 'group', highlight: () => highlight('grey') },
  { key: '8bdf45940916156b', category: 'Extras', name: 'Power bank', quantity: 1, itemType: 'personal', highlight: () => highlight('yellow') },
  { key: '96a6b9307c171e3c', category: 'Extras', name: 'Solar charger', quantity: 1, itemType: 'group', highlight: (f) => f.tempMaxOverall > 18 ? highlight('yellow') : highlight('grey') },
]

export interface GeneratedItem {
  base_quantity: number
  generated_key: string
  category: string
  name: string
  quantity: number
  item_type: ItemType
  scaled_multiplier: ScaledMultiplier | null
  weather_highlight: WeatherHighlight
  highlight_reason: string | null
}

export function scaleQuantity(
  baseQty: number,
  multiplier: ScaledMultiplier | null | undefined,
  memberCount: number,
  nightCount: number
): number {
  if (!multiplier) return baseQty
  const m = Math.max(1, memberCount)
  const n = Math.max(1, nightCount)
  switch (multiplier) {
    case 'per_person': return baseQty * m
    case 'per_night': return baseQty * n
    case 'per_person_per_night': return baseQty * m * n
  }
}

export function generatePackingList(
  forecast: Forecast,
  memberCount = 1,
  nightCount = 1
): GeneratedItem[] {
  return ITEMS.map(item => {
    const { level, reason } = item.highlight(forecast)
    const quantity = item.itemType === 'scaled'
      ? scaleQuantity(item.quantity, item.scaledMultiplier, memberCount, nightCount)
      : item.quantity
    return {
      generated_key: item.key,
      base_quantity: item.quantity,
      category: item.category,
      name: item.name,
      quantity,
      item_type: item.itemType,
      scaled_multiplier: item.scaledMultiplier ?? null,
      weather_highlight: level,
      highlight_reason: reason,
    }
  })
}

export const CATEGORIES = [
  'Shelter', 'Sleep', 'Clothing', 'Kitchen', 'Food',
  'Safety & Navigation', 'Hygiene', 'Camp Comfort', 'Extras',
]
