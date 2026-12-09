export type FontSizeSetting = 'normal' | 'large' | 'xlarge';
export type ImageSizeSetting = 'compact' | 'normal' | 'large';
export type CardDensitySetting = 'comfortable' | 'compact';
export type ThemeSetting = 'warm' | 'dark';

export interface DisplaySettings {
  fontSize: FontSizeSetting;
  imageSize: ImageSizeSetting;
  cardDensity: CardDensitySetting;
  theme: ThemeSetting;
}

export const DISPLAY_SETTINGS_STORAGE_KEY =
  'familienkochbuch.display-settings.v1';

export const DEFAULT_DISPLAY_SETTINGS: DisplaySettings = {
  fontSize: 'normal',
  imageSize: 'normal',
  cardDensity: 'comfortable',
  theme: 'warm',
};

const VALID_FONT_SIZES = new Set<FontSizeSetting>([
  'normal',
  'large',
  'xlarge',
]);
const VALID_IMAGE_SIZES = new Set<ImageSizeSetting>([
  'compact',
  'normal',
  'large',
]);
const VALID_CARD_DENSITIES = new Set<CardDensitySetting>([
  'comfortable',
  'compact',
]);
const VALID_THEMES = new Set<ThemeSetting>(['warm', 'dark']);

export function normalizeDisplaySettings(
  input: Partial<DisplaySettings> | null | undefined,
): DisplaySettings {
  return {
    fontSize:
      input?.fontSize && VALID_FONT_SIZES.has(input.fontSize)
        ? input.fontSize
        : DEFAULT_DISPLAY_SETTINGS.fontSize,
    imageSize:
      input?.imageSize && VALID_IMAGE_SIZES.has(input.imageSize)
        ? input.imageSize
        : DEFAULT_DISPLAY_SETTINGS.imageSize,
    cardDensity:
      input?.cardDensity && VALID_CARD_DENSITIES.has(input.cardDensity)
        ? input.cardDensity
        : DEFAULT_DISPLAY_SETTINGS.cardDensity,
    theme:
      input?.theme && VALID_THEMES.has(input.theme)
        ? input.theme
        : DEFAULT_DISPLAY_SETTINGS.theme,
  };
}

export function loadDisplaySettings(): DisplaySettings {
  if (typeof window === 'undefined') {
    return { ...DEFAULT_DISPLAY_SETTINGS };
  }

  try {
    const raw = window.localStorage.getItem(DISPLAY_SETTINGS_STORAGE_KEY);
    if (!raw) {
      return { ...DEFAULT_DISPLAY_SETTINGS };
    }
    return normalizeDisplaySettings(
      JSON.parse(raw) as Partial<DisplaySettings>,
    );
  } catch {
    return { ...DEFAULT_DISPLAY_SETTINGS };
  }
}

export function saveDisplaySettings(
  settings: Partial<DisplaySettings>,
): DisplaySettings {
  const normalized = normalizeDisplaySettings(settings);

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(
        DISPLAY_SETTINGS_STORAGE_KEY,
        JSON.stringify(normalized),
      );
    } catch {
      // Ignorieren, falls localStorage nicht verfügbar ist.
    }
  }

  applyDisplaySettings(normalized);
  return normalized;
}

export function applyDisplaySettings(settings: DisplaySettings): void {
  if (typeof document === 'undefined') {
    return;
  }

  const root = document.documentElement;
  const normalized = normalizeDisplaySettings(settings);
  root.dataset.theme = normalized.theme;
  root.dataset.fontSize = normalized.fontSize;
  root.dataset.imageSize = normalized.imageSize;
  root.dataset.cardDensity = normalized.cardDensity;
}
