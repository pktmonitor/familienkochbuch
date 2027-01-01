<template>
  <section class="reste-retter-card" aria-labelledby="reste-retter-heading">
    <div class="reste-retter-header">
      <div class="reste-retter-title-group">
        <span class="reste-retter-kicker">Reste-Retter</span>
        <h3 id="reste-retter-heading" class="reste-retter-title">
          {{ headlineText }}
        </h3>
      </div>

      <div class="reste-retter-window-controls" role="group" aria-label="Warnzeitraum">
        <button
          v-for="days in warningPresets"
          :key="days"
          type="button"
          class="reste-window-btn"
          :class="{ 'is-active': !customMode && warningDays === days }"
          :aria-pressed="!customMode && warningDays === days"
          @click="selectPreset(days)"
        >
          {{ days }} {{ days === 1 ? 'Tag' : 'Tage' }}
        </button>
        <button
          type="button"
          class="reste-window-btn"
          :class="{ 'is-active': customMode }"
          :aria-pressed="customMode"
          @click="enableCustomMode"
        >
          Eigener
        </button>
      </div>
    </div>

    <div v-if="customMode" class="reste-custom-row">
      <label class="reste-custom-label" for="reste-custom-days-input">
        Eigener Zeitraum (Tage):
      </label>
      <input
        id="reste-custom-days-input"
        v-model.number="customDaysInput"
        type="number"
        min="1"
        max="90"
        inputmode="numeric"
        class="reste-custom-input tabular-nums"
        @keydown.enter.prevent="applyCustomDays"
      />
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        @click="applyCustomDays"
      >
        Übernehmen
      </button>
    </div>

    <!-- Sicherheitswarnung: Überschrittenes Verbrauchsdatum (NIEMALS als Rezeptvorschlag) -->
    <div
      v-if="result.unsafeExpiredUseByItems.length > 0"
      class="reste-unsafe-warning"
      role="alert"
    >
      <p class="reste-unsafe-title">
        Verbrauchsdatum überschritten – keine Verzehrempfehlung
      </p>
      <p class="reste-unsafe-sub">
        Folgende Produkte haben ihr Verbrauchsdatum überschritten und werden nicht für Rezepte vorgeschlagen:
      </p>
      <ul class="reste-unsafe-list">
        <li
          v-for="entry in result.unsafeExpiredUseByItems"
          :key="entry.item.id"
          class="reste-unsafe-item"
        >
          <strong>{{ entry.item.name }}</strong>
          <span v-if="entry.quantityDisplay && entry.quantityDisplay !== '–'">
            · {{ entry.quantityDisplay }}
          </span>
          · Verbrauchen bis {{ formatGermanDateShort(entry.bestBeforeDate) }}
          ({{ entry.daysLabel }})
          <span v-if="entry.locationPath"> · {{ entry.locationPath }}</span>
        </li>
      </ul>
    </div>

    <!-- Keine bald ablaufenden Produkte -->
    <div v-if="result.expiringItems.length === 0" class="reste-empty">
      <p class="reste-empty-text">
        Im Zeitraum von {{ warningDays }} {{ warningDays === 1 ? 'Tag' : 'Tagen' }}
        erreicht aktuell kein Vorrat sein MHD oder Verbrauchsdatum.
      </p>
    </div>

    <!-- Bald fällige Lebensmittel + Rezeptvorschläge -->
    <template v-else>
      <ul class="reste-items-list" aria-label="Bald fällige Vorräte">
        <li
          v-for="entry in visibleExpiringItems"
          :key="entry.item.id"
          class="reste-item-row"
          :class="{ 'is-mhd-check': entry.status === 'mhd_reached_check' }"
        >
          <div class="reste-item-main">
            <span class="reste-item-name">{{ entry.item.name }}</span>
            <span class="reste-item-meta">
              <span v-if="entry.quantityDisplay && entry.quantityDisplay !== '–'">
                {{ entry.quantityDisplay }}
              </span>
              <span v-if="entry.locationPath">
                <template v-if="entry.quantityDisplay && entry.quantityDisplay !== '–'"> · </template>
                {{ entry.locationPath }}
              </span>
            </span>
          </div>
          <div class="reste-item-date">
            <span class="reste-item-days">{{ entry.daysLabel }}</span>
            <span class="reste-item-mhd tabular-nums">
              {{ entry.expiryType === 'use_by' ? 'Verbr. bis' : 'MHD' }}
              {{ formatGermanDateShort(entry.bestBeforeDate) }}
            </span>
            <span
              v-if="entry.status === 'mhd_reached_check'"
              class="reste-item-check-note"
            >
              Bitte Produkt prüfen
            </span>
          </div>
        </li>
      </ul>

      <button
        v-if="result.expiringItems.length > initialItemsLimit"
        type="button"
        class="reste-expand-btn"
        @click="showAllItems = !showAllItems"
      >
        {{
          showAllItems
            ? 'Weniger anzeigen'
            : `Alle ${result.expiringItems.length} Lebensmittel anzeigen`
        }}
      </button>

      <!-- Rezeptvorschläge -->
      <div class="reste-suggestions-block">
        <h4 class="reste-suggestions-title">Passende Rezeptvorschläge</h4>

        <p v-if="result.suggestions.length === 0" class="reste-no-matches">
          Für diese Vorräte wurde in deinen gespeicherten Rezepten aktuell kein passendes Gericht gefunden.
        </p>

        <ul v-else class="reste-suggestions-list">
          <li
            v-for="suggestion in visibleSuggestions"
            :key="suggestion.recipe.id"
          >
            <button
              type="button"
              class="reste-suggestion-card"
              @click="emit('open-suggestion', suggestion)"
            >
              <div class="reste-suggestion-copy">
                <span class="reste-suggestion-name">{{ suggestion.recipe.name }}</span>
                <span class="reste-suggestion-summary">
                  Nutzt:
                  {{ suggestion.usedExpiringItems.map(m => m.ingredientName).join(', ') }}
                </span>
                <span class="reste-suggestion-hints">
                  <template v-if="suggestion.missingCount === 0 && suggestion.needsCheckItems.length === 0">
                    Alle weiteren Zutaten vorhanden
                  </template>
                  <template v-else-if="suggestion.missingCount > 0">
                    {{
                      suggestion.missingCount === 1
                        ? '1 weitere Zutat fehlt'
                        : `${suggestion.missingCount} weitere Zutaten fehlen`
                    }}
                  </template>
                  <template v-else>
                    Mengen/Einheiten bitte prüfen
                  </template>
                  <template v-if="suggestion.hasMhdReachedItem">
                    · MHD erreicht (bitte prüfen)
                  </template>
                  <template v-if="suggestion.familyLikesCount > 0">
                    · Familienfavorit
                  </template>
                  <template v-if="suggestion.recentlyCookedDaysAgo !== null && suggestion.recentlyCookedDaysAgo <= 5">
                    · Vor {{ suggestion.recentlyCookedDaysAgo }} {{ suggestion.recentlyCookedDaysAgo === 1 ? 'Tag' : 'Tagen' }} gekocht
                  </template>
                </span>
              </div>
              <span class="reste-suggestion-arrow" aria-hidden="true">›</span>
            </button>
          </li>
        </ul>

        <button
          v-if="result.suggestions.length > initialSuggestionsLimit"
          type="button"
          class="reste-expand-btn"
          @click="showAllSuggestions = !showAllSuggestions"
        >
          {{
            showAllSuggestions
              ? 'Weniger Vorschläge'
              : `Weitere ${result.suggestions.length - initialSuggestionsLimit} Vorschläge anzeigen`
          }}
        </button>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import {
  LEFTOVER_WARNING_PRESETS,
  clampLeftoverWarningDays,
  formatGermanDateShort,
  type LeftoverRescueResult,
  type RecipeRescueSuggestion,
} from '../services/leftover-rescue-service';

const props = defineProps<{
  result: LeftoverRescueResult;
  warningDays: number;
}>();

const emit = defineEmits<{
  (e: 'update-warning-days', days: number): void;
  (e: 'open-suggestion', suggestion: RecipeRescueSuggestion): void;
}>();

const warningPresets = LEFTOVER_WARNING_PRESETS;
const initialItemsLimit = 5;
const initialSuggestionsLimit = 4;

const showAllItems = ref(false);
const showAllSuggestions = ref(false);
const customMode = ref(
  !(LEFTOVER_WARNING_PRESETS as readonly number[]).includes(props.warningDays),
);
const customDaysInput = ref<number>(props.warningDays);

watch(
  () => props.warningDays,
  next => {
    customDaysInput.value = next;
    if ((LEFTOVER_WARNING_PRESETS as readonly number[]).includes(next)) {
      customMode.value = false;
    }
  },
);

const headlineText = computed(() => {
  const count = props.result.expiringItems.length;
  if (count === 0) {
    return 'Vorräte gut im Blick';
  }
  if (count === 1) {
    return 'Dieses Lebensmittel solltest du bald verwenden.';
  }
  return `Diese ${count} Lebensmittel solltest du bald verwenden.`;
});

const visibleExpiringItems = computed(() =>
  showAllItems.value
    ? props.result.expiringItems
    : props.result.expiringItems.slice(0, initialItemsLimit),
);

const visibleSuggestions = computed(() =>
  showAllSuggestions.value
    ? props.result.suggestions
    : props.result.suggestions.slice(0, initialSuggestionsLimit),
);

function selectPreset(days: number): void {
  customMode.value = false;
  customDaysInput.value = days;
  emit('update-warning-days', days);
}

function enableCustomMode(): void {
  customMode.value = true;
  customDaysInput.value = props.warningDays;
}

function applyCustomDays(): void {
  const clamped = clampLeftoverWarningDays(customDaysInput.value);
  customDaysInput.value = clamped;
  emit('update-warning-days', clamped);
}
</script>

<style scoped>
.reste-retter-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border-subtle);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-sm);
}

.reste-retter-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.reste-retter-title-group {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.reste-retter-kicker {
  font-size: var(--text-xs);
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
  color: var(--color-accent-primary);
}

.reste-retter-title {
  margin: 0;
  font-family: var(--font-display, Georgia, serif);
  font-size: clamp(1.1rem, 2vw, 1.3rem);
  font-weight: 600;
  line-height: 1.25;
  color: var(--color-text-primary);
}

.reste-retter-window-controls {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.reste-window-btn {
  min-height: 36px;
  padding: 6px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
}

.reste-window-btn.is-active {
  border-color: var(--color-accent-primary);
  background: var(--color-accent-primary);
  color: var(--color-accent-on, #fff);
}

.reste-custom-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.reste-custom-label {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.reste-custom-input {
  width: 84px;
  min-height: 38px;
  padding: 6px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.reste-unsafe-warning {
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-danger, #b42318);
  background: rgba(180, 35, 24, 0.08);
  color: var(--color-text-primary);
}

.reste-unsafe-title {
  margin: 0 0 4px;
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--color-danger, #b42318);
}

.reste-unsafe-sub {
  margin: 0 0 6px;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.reste-unsafe-list {
  margin: 0;
  padding-left: 18px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--text-sm);
}

.reste-empty {
  padding: var(--space-2) 0;
}

.reste-empty-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.reste-items-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.reste-item-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
}

.reste-item-row.is-mhd-check {
  border-color: var(--color-warning, #b54708);
  background: rgba(181, 71, 8, 0.06);
}

.reste-item-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.reste-item-name {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.reste-item-meta {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.reste-item-date {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  text-align: right;
  flex-shrink: 0;
}

.reste-item-days {
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--color-text-primary);
}

.reste-item-mhd {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.reste-item-check-note {
  font-size: 0.72rem;
  font-weight: 600;
  color: var(--color-warning, #b54708);
}

.reste-suggestions-block {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border-subtle);
}

.reste-suggestions-title {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--color-text-primary);
}

.reste-no-matches {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.reste-suggestions-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.reste-suggestion-card {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 12px 14px;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  text-align: left;
  cursor: pointer;
  transition: border-color 140ms ease, background 140ms ease;
}

.reste-suggestion-card:hover {
  border-color: var(--color-accent-primary);
  background: var(--color-bg-elevated);
}

.reste-suggestion-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.reste-suggestion-name {
  font-size: var(--text-base);
  font-weight: 600;
  color: var(--color-text-primary);
}

.reste-suggestion-summary {
  font-size: var(--text-sm);
  color: var(--color-accent-primary);
  font-weight: 500;
}

.reste-suggestion-hints {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.reste-suggestion-arrow {
  font-size: 1.4rem;
  color: var(--color-text-muted);
  flex-shrink: 0;
}

.reste-expand-btn {
  align-self: flex-start;
  padding: 4px 2px;
  border: none;
  background: transparent;
  color: var(--color-accent-primary);
  font-size: var(--text-sm);
  font-weight: 600;
  cursor: pointer;
}
</style>
