import { Tent, Moon, Shirt, CookingPot, Sandwich, Compass, Droplets, Armchair, Backpack, Package } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

// Cartoon-style line icon shown beside each category heading.
const CATEGORY_ICON: Record<string, LucideIcon> = {
  'Shelter': Tent,
  'Sleep': Moon,
  'Clothing': Shirt,
  'Kitchen': CookingPot,
  'Food': Sandwich,
  'Safety & Navigation': Compass,
  'Hygiene': Droplets,
  'Camp Comfort': Armchair,
  'Extras': Backpack,
}

export function categoryIcon(category: string): LucideIcon {
  return CATEGORY_ICON[category] ?? Package
}
