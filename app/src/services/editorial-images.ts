/**
 * Lokal gebündelte Editorial-Kochbuchfotos für Offline-Darstellung.
 *
 * Datenschutz-/Projektregel (AGENTS.md): Es werden niemals Bilder zur Laufzeit
 * aus dem Internet geladen. Alle Motive liegen lokal unter `src/assets/images/`
 * und dienen ausschließlich als ruhige Fallback-Bilder, solange ein Rezept noch
 * kein eigenes Nutzerfoto besitzt, sowie für den leeren Tagesplan-Hintergrund.
 */

import heroKitchenLinen from '../assets/images/hero-kitchen-linen.jpg';
import fallbackMainDish from '../assets/images/fallback-main-dish.jpg';
import fallbackSoupBowl from '../assets/images/fallback-soup-bowl.jpg';
import fallbackSideSalad from '../assets/images/fallback-side-salad.jpg';
import fallbackBreakfast from '../assets/images/fallback-breakfast.jpg';
import fallbackDessert from '../assets/images/fallback-dessert.jpg';
import type { MealSlotRecord } from './meal-config-types';

export const HERO_KITCHEN_IMAGE: string = heroKitchenLinen;

export const EDITORIAL_FOOD_IMAGES = {
  hero: heroKitchenLinen,
  main: fallbackMainDish,
  soup: fallbackSoupBowl,
  side: fallbackSideSalad,
  breakfast: fallbackBreakfast,
  dessert: fallbackDessert,
} as const;

function pickImageByText(text: string): string | null {
  const value = text.toLowerCase();
  if (
    value.includes('suppe') ||
    value.includes('eintopf') ||
    value.includes('vorspeise') ||
    value.includes('brühe') ||
    value.includes('soup')
  ) {
    return fallbackSoupBowl;
  }
  if (
    value.includes('dessert') ||
    value.includes('nachtisch') ||
    value.includes('kuchen') ||
    value.includes('torte') ||
    value.includes('galette') ||
    value.includes('gebäck') ||
    value.includes('backen') ||
    value.includes('süß') ||
    value.includes('suess') ||
    value.includes('muffin') ||
    value.includes('waffel')
  ) {
    return fallbackDessert;
  }
  if (
    value.includes('früh') ||
    value.includes('frueh') ||
    value.includes('brunch') ||
    value.includes('müsli') ||
    value.includes('muesli') ||
    value.includes('brot') ||
    value.includes('brötchen') ||
    value.includes('breakfast')
  ) {
    return fallbackBreakfast;
  }
  if (
    value.includes('salat') ||
    value.includes('beilage') ||
    value.includes('side') ||
    value.includes('gemüse') ||
    value.includes('dip')
  ) {
    return fallbackSideSalad;
  }
  if (value.includes('haupt') || value.includes('main') || value.includes('pasta') || value.includes('auflauf')) {
    return fallbackMainDish;
  }
  return null;
}

/**
 * Liefert ein stimmiges lokales Fallback-Foto für einen Mahlzeitenslot.
 */
export function editorialImageForSlot(
  slot: Pick<MealSlotRecord, 'slot_key' | 'name' | 'preferred_category_key'>,
  recipeName?: string | null,
): string {
  if (slot.preferred_category_key === 'soup') return fallbackSoupBowl;
  if (slot.preferred_category_key === 'side') return fallbackSideSalad;

  const bySlot = pickImageByText(`${slot.slot_key} ${slot.name}`);
  if (bySlot) return bySlot;

  if (recipeName) {
    const byRecipe = pickImageByText(recipeName);
    if (byRecipe) return byRecipe;
  }

  return fallbackMainDish;
}

/**
 * Liefert ein stimmiges lokales Fallback-Foto für eine Rezeptkarte ohne eigenes Foto.
 */
export function editorialImageForRecipe(
  categoryHint?: string | null,
  recipeName?: string | null,
): string {
  if (categoryHint) {
    const byCategory = pickImageByText(categoryHint);
    if (byCategory) return byCategory;
  }
  if (recipeName) {
    const byName = pickImageByText(recipeName);
    if (byName) return byName;
  }
  return fallbackMainDish;
}
