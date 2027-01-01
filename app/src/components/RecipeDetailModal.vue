<template>
  <div v-if="recipe" class="modal-overlay full-screen-page-overlay" @click="emit('close')">
    <div class="modal-content full-screen-page" @click.stop>
      <div class="fullscreen-topbar">
        <button
          type="button"
          class="btn btn-secondary btn-sm fullscreen-back-btn"
          aria-label="Zurück"
          @click="emit('close')"
        >
          ← Zurück
        </button>

        <button
          type="button"
          class="btn btn-secondary btn-sm detail-topbar-fav-btn"
          :class="{ 'is-favorite': recipe.is_favorite }"
          :disabled="favoriteBusyId === recipe.id"
          :aria-pressed="recipe.is_favorite"
          @click="emit('toggle-favorite', recipe.id)"
        >
          {{ recipe.is_favorite ? '★ Favorit' : '☆ Favorit' }}
        </button>
      </div>

      <div class="detail-inner">
        <div class="detail-header">
          <div
            v-if="resolvedCategoryRecords.length > 0"
            class="detail-category-badges"
          >
            <CategoryBadge
              v-for="cat in resolvedCategoryRecords"
              :key="cat.id"
              :category="cat"
            />
          </div>
          <span
            v-else-if="recipe.category && recipe.category.trim()"
            class="detail-category-eyebrow"
          >
            {{ getRecipeCategoryDisplayLabel(recipe.category) }}
          </span>
          <span v-if="recipe.is_demo" class="detail-demo-badge">
            Beispielrezept · jederzeit unter „Mehr“ entfernbar
          </span>
          <h2>{{ recipe.name }}</h2>
        </div>

        <div v-if="recipe.main_photo_id" class="detail-photo">
          <img
            v-if="photoPreview"
            :src="photoPreview"
            :alt="'Foto für ' + recipe.name"
          />
          <p v-else class="photo-placeholder">
            Das gespeicherte Foto kann gerade nicht angezeigt werden.
          </p>
        </div>

        <p v-if="photoError" class="photo-error" role="alert">
          {{ photoError }}
        </p>

        <p v-if="recipe.description" class="description">{{ recipe.description }}</p>

        <div class="detail-meta tabular-nums">
          <span v-if="recipe.default_servings">🍽 {{ effectiveTargetServings }} Portionen</span>
          <span v-if="recipe.preparation_minutes">⏱ {{ recipe.preparation_minutes }} Min. Vorbereiten</span>
          <span v-if="recipe.cooking_minutes">🔥 {{ recipe.cooking_minutes }} Min. Kochen</span>
          <span
            class="last-cooked-date"
            :class="{ 'last-cooked-date-empty': !lastCookedAt }"
          >
            {{
              lastCookedAt
                ? '✓ Zuletzt gekocht: ' + formatLastCookedDate(lastCookedAt)
                : 'Noch nicht gekocht'
            }}
          </span>
          <span v-if="suitableMealLabels.length > 0" class="detail-meal-suitability">
            🕒 Geeignet für: {{ suitableMealLabels.join(', ') }}
          </span>
        </div>

        <section
          class="detail-cook-mode-cta"
          aria-label="Schritt-für-Schritt-Kochmodus"
        >
          <template v-if="hasMatchingCookingSession">
            <div class="detail-cook-mode-copy">
              <strong>Kochmodus läuft gerade</strong>
              <span>{{ matchingSessionSummary }}</span>
            </div>
            <div class="detail-cook-mode-buttons">
              <button
                type="button"
                class="btn btn-primary detail-cook-now-btn"
                @click="emit('resume-cooking')"
              >
                ▶ Kochen fortsetzen
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                @click="emit('restart-cooking', recipe)"
              >
                Neu starten
              </button>
            </div>
          </template>
          <template v-else>
            <div class="detail-cook-mode-copy">
              <strong>Bereit zum Kochen?</strong>
              <span>
                {{
                  recipe.steps && recipe.steps.length > 0
                    ? `Schritt für Schritt durch alle ${recipe.steps.length} Arbeitsschritte mit Zutaten & Timern.`
                    : 'Interaktive Kochansicht mit skalierten Zutaten & Timern starten.'
                }}
              </span>
            </div>
            <button
              type="button"
              class="btn btn-primary detail-cook-now-btn"
              @click="emit('start-cooking', recipe)"
            >
              🍳 Jetzt kochen
            </button>
          </template>
        </section>

        <section class="servings-adjuster">
          <div class="servings-adjuster-heading">
            <strong>Zutaten für</strong>
            <span class="tabular-nums">Original: {{ originalServings }} Portionen</span>
          </div>

          <div class="servings-adjuster-controls">
            <button
              type="button"
              aria-label="Eine Portion weniger"
              :disabled="effectiveTargetServings <= 1 || servingsSaveBusy"
              @click="emit('step-target-servings', -1)"
            >
              −
            </button>
            <input
              id="target-servings"
              type="number"
              min="1"
              max="100"
              step="1"
              :value="effectiveTargetServings"
              :disabled="servingsSaveBusy"
              aria-label="Gewünschte Personenzahl"
              @input="onServingsInput"
            />
            <button
              type="button"
              aria-label="Eine Portion mehr"
              :disabled="effectiveTargetServings >= 100 || servingsSaveBusy"
              @click="emit('step-target-servings', 1)"
            >
              +
            </button>
            <span class="servings-unit-label">Personen</span>
          </div>

          <p
            v-if="effectiveTargetServings !== originalServings"
            class="servings-save-note"
          >
            Die Mengen werden zunächst nur für die Anzeige berechnet. Mit „Als neuen Rezeptstandard speichern“ kannst du die neue Portionszahl und die angepassten Mengen dauerhaft übernehmen.
          </p>

          <button
            v-if="effectiveTargetServings !== originalServings"
            type="button"
            class="servings-save-button"
            :disabled="servingsSaveBusy"
            @click="emit('save-scaled-servings')"
          >
            {{ servingsSaveBusy
              ? 'Wird gespeichert ...'
              : 'Als neuen Rezeptstandard speichern' }}
          </button>

          <p
            v-if="servingsSaveError"
            class="servings-save-error"
            role="alert"
          >
            {{ servingsSaveError }}
          </p>

          <button
            v-if="effectiveTargetServings !== originalServings"
            type="button"
            class="servings-reset"
            :disabled="servingsSaveBusy"
            @click="emit('reset-target-servings')"
          >
            Originalportionen wiederherstellen
          </button>
        </section>

        <!-- Zutaten -->
        <section class="detail-section">
          <h3>Zutaten</h3>
          <ul v-if="recipe.ingredients && recipe.ingredients.length > 0" class="detail-ingredients-list">
            <li v-for="(ingredient, index) in scaledIngredients" :key="index">
              <span v-if="ingredient.displayQuantity !== null || ingredient.unit" class="ingredient-amount tabular-nums">
                <strong v-if="ingredient.displayQuantity !== null">{{ ingredient.displayQuantity }}</strong>
                <span v-if="ingredient.unit"> {{ ingredient.unit }}</span>
              </span>
              <span class="ingredient-label">{{ ingredient.name }}</span>
            </li>
          </ul>
          <p v-else class="empty-list">Keine Zutaten angegeben</p>
        </section>

        <!-- Arbeitsschritte -->
        <section class="detail-section">
          <h3>Ablauf</h3>
          <ol v-if="recipe.steps && recipe.steps.length > 0" class="detail-steps-list">
            <li v-for="(step, index) in recipe.steps" :key="index">
              <span class="detail-step-number tabular-nums" aria-hidden="true">{{ index + 1 }}</span>
              <span class="detail-step-text">{{ step }}</span>
            </li>
          </ol>
          <p v-else class="empty-list">Keine Schritte angegeben</p>
        </section>

        <!-- Persönliche & gemeinsame „Beim nächsten Mal“-Notizen (getrennt von offiziellen Rezeptdaten) -->
        <RecipeNextTimeNotesSection
          :recipe-id="recipe.id"
          :family-members="familyMembers"
        />

        <!-- Familienvorlieben direkt in der Detailansicht -->
        <section class="detail-section detail-preferences-section">
          <h3>Familienvorlieben</h3>
          <p
            v-if="preferencesError"
            class="servings-save-error"
            role="alert"
          >
            {{ preferencesError }}
          </p>
          <div v-if="familyMembers.length">
            <div
              v-for="member in familyMembers"
              :key="member.id"
              class="recipe-preference-person"
            >
              <strong>{{ member.name }}</strong>

              <div class="recipe-preference-choices">
                <button
                  type="button"
                  :class="{
                    'preference-active preference-likes':
                      preferences[member.id] === 'likes'
                  }"
                  :aria-pressed="preferences[member.id] === 'likes'"
                  :disabled="preferencesBusy"
                  @click="emit('set-preference', member.id, 'likes')"
                >
                  ♥ Mag ich
                </button>

                <button
                  type="button"
                  :class="{
                    'preference-active preference-neutral':
                      !preferences[member.id]
                  }"
                  :aria-pressed="!preferences[member.id]"
                  :disabled="preferencesBusy"
                  @click="emit('set-preference', member.id, null)"
                >
                  Neutral
                </button>

                <button
                  type="button"
                  :class="{
                    'preference-active preference-dislikes':
                      preferences[member.id] === 'dislikes'
                  }"
                  :aria-pressed="preferences[member.id] === 'dislikes'"
                  :disabled="preferencesBusy"
                  @click="emit('set-preference', member.id, 'dislikes')"
                >
                  ✕ Mag ich nicht
                </button>
              </div>
            </div>
          </div>
          <p v-else class="empty-list">
            Noch keine Familienmitglieder angelegt.
          </p>
        </section>

        <p v-if="exportNotice" class="detail-export-notice" role="status">
          {{ exportNotice }}
        </p>
        <p v-if="exportError" class="delete-error-message" role="alert">
          {{ exportError }}
        </p>

        <div class="detail-actions-bar">
          <button
            type="button"
            class="btn btn-primary"
            @click="hasMatchingCookingSession ? emit('resume-cooking') : emit('start-cooking', recipe)"
          >
            {{ hasMatchingCookingSession ? '▶ Kochen fortsetzen' : '🍳 Jetzt kochen' }}
          </button>

          <button
            type="button"
            class="btn btn-secondary"
            @click="emit('mark-cooked-now', recipe)"
          >
            ✓ Direkt als gekocht erfassen
          </button>

          <button
            type="button"
            class="btn btn-secondary"
            @click="emit('start-timer', recipe)"
          >
            Timer starten
          </button>

          <button
            type="button"
            class="btn btn-secondary"
            @click="emit('add-to-shopping', recipe)"
          >
            Zutaten zur Einkaufsliste hinzufügen
          </button>

          <button
            type="button"
            class="btn btn-secondary"
            @click="emit('edit', recipe)"
          >
            Rezept bearbeiten
          </button>

          <button
            type="button"
            class="btn btn-secondary"
            :disabled="favoriteBusyId === recipe.id"
            @click="emit('toggle-favorite', recipe.id)"
          >
            {{ recipe.is_favorite ? 'Aus Favoriten entfernen' : 'Als Favorit markieren' }}
          </button>

          <button
            type="button"
            class="btn btn-secondary"
            @click="emit('open-large-print')"
          >
            Großdruck / Einfachansicht
          </button>

          <button
            type="button"
            class="btn btn-secondary"
            :disabled="pdfExportBusy"
            @click="emit('export-pdf')"
          >
            {{ pdfExportBusy ? 'PDF wird erstellt ...' : 'Als A4-PDF speichern' }}
          </button>

          <button
            type="button"
            class="btn btn-secondary"
            @click="emit('open-share')"
          >
            Rezept teilen
          </button>

          <button
            v-if="recipe.archived_at"
            type="button"
            class="btn btn-primary"
            :disabled="archiveRestoreBusyId === recipe.id"
            @click="emit('restore-archived', recipe)"
          >
            {{ archiveRestoreBusyId === recipe.id ? 'Wird wiederhergestellt ...' : 'Rezept wiederherstellen' }}
          </button>
          <button
            v-else
            type="button"
            class="btn btn-danger"
            @click="emit('confirm-delete', recipe.id)"
          >
            Rezept archivieren
          </button>
        </div>
      </div>
    </div>
  </div>

  <!-- Löschbestätigung über der Rezeptdetailansicht -->
  <div
    v-if="showDeleteConfirm"
    class="modal-overlay delete-confirm-overlay"
    @click.self="emit('cancel-delete')"
  >
    <div
      class="modal-content delete-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-recipe-title"
      @click.stop
    >
      <h2 id="delete-recipe-title">Rezept archivieren?</h2>

      <p>
        Das Rezept wird aus der aktiven Sammlung ausgeblendet.
        Frühere Wochenplaneinträge, Kochhistorie, Fotos, Zutaten
        und Zubereitungsschritte bleiben erhalten.
      </p>

      <p v-if="deleteError" class="delete-error-message" role="alert">
        {{ deleteError }}
      </p>

      <div class="confirm-buttons">
        <button
          type="button"
          class="btn btn-secondary cancel-btn"
          :disabled="deleteBusy"
          @click="emit('cancel-delete')"
        >
          Abbrechen
        </button>

        <button
          type="button"
          class="btn btn-danger-solid confirm-btn"
          :disabled="deleteBusy"
          @click="emit('delete-recipe')"
        >
          {{ deleteBusy ? 'Wird archiviert ...' : 'Archivieren' }}
        </button>
      </div>
    </div>
  </div>

  <!-- Rezept lokal teilen (Text, A4-PDF, Bildkarte oder verschlüsselte .kochbuch-Datei) -->
  <div
    v-if="showShareDialog && recipe"
    class="modal-overlay delete-confirm-overlay"
    @click.self="emit('close-share')"
  >
    <div
      class="modal-content delete-modal recipe-share-modal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="recipe-share-dialog-title"
      @click.stop
    >
      <h2 id="recipe-share-dialog-title">Rezept teilen</h2>
      <p>
        Alle Formate werden vollständig lokal auf deinem Gerät erzeugt – ohne Upload-Server.
      </p>

      <div class="recipe-share-quick-actions">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="shareBusy || pdfExportBusy"
          @click="emit('share-text')"
        >
          Als formatierten Text teilen
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="shareBusy || pdfExportBusy"
          @click="emit('share-pdf')"
        >
          Als A4-PDF teilen
        </button>
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="shareBusy || pdfExportBusy"
          @click="emit('share-card')"
        >
          Als Bild-/Textkarte teilen
        </button>
      </div>

      <hr class="recipe-share-divider" />

      <h3 class="recipe-share-subtitle">Oder verschlüsselt als .kochbuch-Datei</h3>
      <form class="recipe-share-form" @submit.prevent="emit('export-kochbuch')">
        <label for="recipe-share-password">Export-Passwort (mind. 6 Zeichen)</label>
        <input
          id="recipe-share-password"
          :value="sharePassword"
          type="password"
          autocomplete="new-password"
          minlength="6"
          required
          placeholder="Passwort vergeben"
          :disabled="shareBusy"
          @input="emit('update:sharePassword', ($event.target as HTMLInputElement).value)"
        />

        <label class="recipe-share-checkbox">
          <input
            :checked="shareIncludePreferences"
            type="checkbox"
            :disabled="shareBusy"
            @change="emit('update:shareIncludePreferences', ($event.target as HTMLInputElement).checked)"
          />
          <span>Familienvorlieben für dieses Rezept mitsichern</span>
        </label>

        <p v-if="shareError" class="delete-error-message" role="alert">
          {{ shareError }}
        </p>

        <div class="confirm-buttons">
          <button
            type="button"
            class="btn btn-secondary cancel-btn"
            :disabled="shareBusy"
            @click="emit('close-share')"
          >
            Schließen
          </button>
          <button
            type="submit"
            class="btn btn-primary confirm-btn"
            :disabled="shareBusy"
          >
            {{ shareBusy ? 'Wird verschlüsselt ...' : '.kochbuch speichern' }}
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import CategoryBadge from './CategoryBadge.vue';
import RecipeNextTimeNotesSection from './RecipeNextTimeNotesSection.vue';
import type { Recipe } from '../services/recipe-repository';
import type { FamilyMember } from '../services/family-repository';
import type { MealTypeWithSlots } from '../services/meal-config-types';
import type { RecipeCategoryRecord } from '../services/recipe-category-types';
import type { CookingModeSession } from '../services/cooking-mode-service';
import {
  buildCategoryLookupMap,
  getRecipeCategoryRecords,
} from '../services/recipe-categories';

type RecipePreferenceChoice = 'likes' | 'dislikes' | null;

export interface ScaledIngredientDisplay {
  id?: string;
  recipe_id?: string;
  name: string;
  quantity: number | null;
  unit: string;
  position?: number;
  displayQuantity: string | null;
}

const props = defineProps<{
  recipe: Recipe | null;
  photoPreview: string | null;
  photoError: string | null;
  favoriteBusyId: string | null;
  archiveRestoreBusyId: string | null;
  lastCookedAt: string | null;
  originalServings: number;
  effectiveTargetServings: number;
  servingsSaveBusy: boolean;
  servingsSaveError: string | null;
  scaledIngredients: ReadonlyArray<ScaledIngredientDisplay>;
  familyMembers: ReadonlyArray<FamilyMember>;
  mealTypes?: ReadonlyArray<MealTypeWithSlots>;
  categoryRecords?: ReadonlyArray<RecipeCategoryRecord>;
  preferences: Record<string, RecipePreferenceChoice>;
  preferencesBusy: boolean;
  preferencesError: string | null;
  pdfExportBusy: boolean;
  exportNotice: string | null;
  exportError: string | null;
  showDeleteConfirm: boolean;
  deleteBusy: boolean;
  deleteError: string | null;
  showShareDialog: boolean;
  sharePassword: string;
  shareIncludePreferences: boolean;
  shareBusy: boolean;
  shareError: string | null;
  activeCookingSession?: CookingModeSession | null;
  getRecipeCategoryDisplayLabel: (category: string | null | undefined) => string;
  formatLastCookedDate: (value: string) => string;
}>();

const hasMatchingCookingSession = computed(
  () =>
    Boolean(props.recipe) &&
    Boolean(props.activeCookingSession) &&
    props.activeCookingSession?.recipeId === props.recipe?.id,
);

const matchingSessionSummary = computed(() => {
  const session = props.activeCookingSession;
  if (!session || !props.recipe) return '';
  if (session.stage === 'completion') {
    return 'Abschluss „Rezept fertig gekocht!“ wartet noch auf Speicherung.';
  }
  const total = props.recipe.steps.filter(s => s.trim()).length;
  if (total > 0) {
    const step = Math.min(session.currentStepIndex + 1, total);
    return `Gespeichert bei Schritt ${step} von ${total} (${session.servings} Portionen).`;
  }
  return `Gespeichert (${session.servings} Portionen).`;
});

const resolvedCategoryRecords = computed(() => {
  if (!props.recipe || !props.categoryRecords || props.categoryRecords.length === 0) {
    return [];
  }
  return getRecipeCategoryRecords(
    props.recipe,
    buildCategoryLookupMap(props.categoryRecords),
  );
});

const suitableMealLabels = computed(() => {
  const ids = props.recipe?.suitable_meal_type_ids ?? [];
  if (ids.length === 0) return [];
  const byId = new Map((props.mealTypes ?? []).map(m => [m.id, m]));
  return ids
    .map(id => {
      const meal = byId.get(id);
      if (!meal) return null;
      return meal.is_active && meal.archived_at === null
        ? meal.name
        : `${meal.name} (inaktiv)`;
    })
    .filter((label): label is string => Boolean(label));
});

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'toggle-favorite', id: string): void;
  (e: 'step-target-servings', delta: number): void;
  (e: 'input-target-servings', value: string): void;
  (e: 'save-scaled-servings'): void;
  (e: 'reset-target-servings'): void;
  (e: 'set-preference', memberId: string, preference: RecipePreferenceChoice): void;
  (e: 'edit', recipe: Recipe): void;
  (e: 'start-cooking', recipe: Recipe): void;
  (e: 'resume-cooking'): void;
  (e: 'restart-cooking', recipe: Recipe): void;
  (e: 'mark-cooked-now', recipe: Recipe): void;
  (e: 'start-timer', recipe: Recipe): void;
  (e: 'add-to-shopping', recipe: Recipe): void;
  (e: 'open-large-print'): void;
  (e: 'export-pdf'): void;
  (e: 'open-share'): void;
  (e: 'share-text'): void;
  (e: 'share-pdf'): void;
  (e: 'share-card'): void;
  (e: 'close-share'): void;
  (e: 'export-kochbuch'): void;
  (e: 'update:sharePassword', value: string): void;
  (e: 'update:shareIncludePreferences', value: boolean): void;
  (e: 'restore-archived', recipe: Recipe): void;
  (e: 'confirm-delete', id: string): void;
  (e: 'cancel-delete'): void;
  (e: 'delete-recipe'): void;
}>();

function onServingsInput(event: Event): void {
  emit('input-target-servings', (event.target as HTMLInputElement).value);
}
</script>

<style scoped>
.detail-topbar-fav-btn.is-favorite {
  background: var(--color-favorite-soft);
  border-color: var(--color-favorite-border);
  color: var(--color-warning-text);
}

.detail-header {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  margin-bottom: var(--space-4);
}

.detail-category-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.detail-category-eyebrow {
  color: var(--color-accent-text);
  font-size: var(--text-xs);
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.detail-demo-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 10px;
  border-radius: var(--radius-full);
  border: 1px solid var(--color-accent-border);
  background: var(--color-accent-soft);
  color: var(--color-accent-text);
  font-size: var(--text-xs);
  font-weight: 600;
}

.detail-header h2 {
  margin: 0;
  color: var(--color-text-primary);
  font-size: var(--text-2xl);
  overflow-wrap: anywhere;
}

.detail-photo {
  margin: 0 0 var(--space-4);
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-secondary);
}

.detail-photo img {
  display: block;
  width: 100%;
  max-height: 380px;
  object-fit: cover;
}

.photo-placeholder {
  padding: var(--space-4);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.photo-error {
  color: var(--color-danger);
  font-size: var(--text-sm);
  margin-bottom: var(--space-3);
}

.description {
  margin-bottom: var(--space-4);
  color: var(--color-text-secondary);
  font-size: var(--text-md);
  line-height: var(--leading-normal);
}

.detail-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2) var(--space-4);
  margin-bottom: var(--space-5);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.last-cooked-date {
  color: var(--color-primary-text);
  font-weight: 600;
}

.last-cooked-date-empty {
  color: var(--color-text-muted);
  font-weight: 400;
}

.servings-adjuster {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin: 0 0 var(--space-5);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-secondary);
}

.servings-adjuster-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.servings-adjuster-heading strong {
  color: var(--color-text-primary);
}

.servings-adjuster-heading span {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.servings-save-note {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--leading-snug);
}

.servings-save-button {
  width: 100%;
  min-height: var(--touch-min);
  padding: 10px 14px;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-sm);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
  font-weight: 600;
}

.servings-save-button:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

.servings-save-button:disabled {
  opacity: 0.6;
  cursor: wait;
}

.servings-save-error {
  color: var(--color-danger);
  font-size: var(--text-sm);
}

.servings-reset {
  align-self: flex-start;
  min-height: 36px;
  padding: 4px 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  text-decoration: underline;
}

.detail-section {
  margin-bottom: var(--space-5);
  padding: var(--space-4) var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.detail-section h3 {
  margin-bottom: var(--space-3);
  padding-bottom: var(--space-2);
  border-bottom: 1px solid var(--color-border-subtle);
  color: var(--color-text-primary);
  font-size: 1.15rem;
}

.detail-ingredients-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 8px;
}

.detail-ingredients-list li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  padding: 7px 0;
  border-bottom: 1px solid var(--color-border-subtle);
  color: var(--color-text-primary);
  line-height: var(--leading-snug);
}

.detail-ingredients-list li:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.ingredient-amount {
  display: inline-block;
  min-width: 72px;
  color: var(--color-primary-text);
  font-weight: 600;
}

.ingredient-label {
  flex: 1;
  min-width: 140px;
}

.detail-steps-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: var(--space-3);
}

.detail-steps-list li {
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr);
  align-items: start;
  gap: var(--space-3);
  color: var(--color-text-primary);
  line-height: var(--leading-normal);
}

.detail-step-number {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  margin-top: 2px;
  border-radius: var(--radius-full);
  background: var(--color-primary-soft);
  border: 1px solid var(--color-primary-border);
  color: var(--color-primary-text);
  font-size: var(--text-sm);
  font-weight: 700;
}

.detail-step-text {
  overflow-wrap: anywhere;
}

.empty-list {
  color: var(--color-text-muted);
  font-style: italic;
}

.detail-preferences-section {
  background: var(--color-bg-elevated);
}

.detail-export-notice {
  margin-top: var(--space-4);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-success-border);
  border-radius: var(--radius-sm);
  background: var(--color-success-soft);
  color: var(--color-primary-text);
  font-size: var(--text-sm);
}

.detail-actions-bar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-top: var(--space-5);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-border);
}

.detail-actions-bar .btn {
  flex: 1 1 180px;
}

.detail-cook-mode-cta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin: 0 0 var(--space-5);
  padding: var(--space-4);
  border: 2px solid var(--color-primary-border);
  border-radius: var(--radius-lg);
  background: var(--color-primary-soft);
}

.detail-cook-mode-copy {
  display: grid;
  gap: 3px;
  flex: 1 1 210px;
}

.detail-cook-mode-copy strong {
  color: var(--color-primary-text);
  font-size: var(--text-md);
}

.detail-cook-mode-copy span {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.detail-cook-mode-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.detail-cook-now-btn {
  min-height: 48px;
  padding: 10px 20px;
  font-size: var(--text-base);
}

@media (max-width: 600px) {
  .detail-section {
    padding: var(--space-4);
  }
}
.recipe-share-quick-actions {
  display: grid;
  gap: 8px;
  margin-bottom: 12px;
}

.recipe-share-divider {
  border: 0;
  border-top: 1px solid var(--color-border);
  margin: 12px 0;
}

.recipe-share-subtitle {
  margin: 0 0 8px;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}
</style>
