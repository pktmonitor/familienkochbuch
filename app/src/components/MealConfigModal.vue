<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { MealConfigRepository } from '../services/meal-config-repository';
import { RecipeCategoryRepository } from '../services/recipe-category-repository';
import {
  RECIPE_CATEGORY_IDS,
  type RecipeCategoryRecord,
} from '../services/recipe-category-types';
import type {
  MealSlotCategoryKey,
  MealSlotRecord,
  MealTypeWithSlots,
} from '../services/meal-config-types';

const props = defineProps<{
  visible: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'changed'): void;
}>();

const repository = new MealConfigRepository();
const categoryRepository = new RecipeCategoryRepository();

const loading = ref(false);
const busyKey = ref<string | null>(null);
const errorMessage = ref('');
const statusMessage = ref('');
const mealTypes = ref<MealTypeWithSlots[]>([]);
const archivedMealTypes = ref<MealTypeWithSlots[]>([]);
const showArchivedMeals = ref(false);
const recipeCategories = ref<RecipeCategoryRecord[]>([]);

const newMealName = ref('');
const newMealInitialSlots = ref('Hauptgericht');

const editingMealId = ref<string | null>(null);
const editingMealName = ref('');

const newSlotDraftByMeal = ref<
  Record<string, { name: string; categorySelect: string }>
>({});

const editingSlotId = ref<string | null>(null);
const editingSlotName = ref('');
const editingSlotCategorySelect = ref<string>('any');

const confirmAction = ref<{
  kind: 'archive-meal' | 'delete-meal' | 'delete-slot';
  mealId: string;
  slotId?: string;
  label: string;
} | null>(null);

const categoryMap = computed(() => {
  const map = new Map<string, RecipeCategoryRecord>();
  for (const cat of recipeCategories.value) {
    map.set(cat.id, cat);
  }
  return map;
});

const categoryOptions = computed(() => {
  const active = recipeCategories.value
    .filter(cat => cat.archived_at === null)
    .map(cat => ({
      value: cat.id,
      label: cat.name,
    }));

  if (active.length === 0) {
    return [
      { value: 'any', label: 'Alle Kategorien' },
      { value: RECIPE_CATEGORY_IDS.main, label: 'Hauptgericht' },
      { value: RECIPE_CATEGORY_IDS.soup, label: 'Suppe / Vorspeise' },
      { value: RECIPE_CATEGORY_IDS.side, label: 'Beilage' },
    ];
  }

  return [{ value: 'any', label: 'Alle Kategorien' }, ...active];
});

const activeMealsCount = computed(
  () => mealTypes.value.filter(meal => meal.is_active).length,
);

const activeSlotsTotalCount = computed(() =>
  mealTypes.value
    .filter(meal => meal.is_active)
    .reduce(
      (sum, meal) => sum + meal.slots.filter(slot => slot.is_active).length,
      0,
    ),
);

function getNewSlotDraft(mealId: string): {
  name: string;
  categorySelect: string;
} {
  if (!newSlotDraftByMeal.value[mealId]) {
    newSlotDraftByMeal.value[mealId] = {
      name: '',
      categorySelect: 'any',
    };
  }
  return newSlotDraftByMeal.value[mealId];
}

function getSlotCategorySelectValue(slot: MealSlotRecord): string {
  if (slot.preferred_category_id) {
    return slot.preferred_category_id;
  }
  if (slot.preferred_category_key === 'main') return RECIPE_CATEGORY_IDS.main;
  if (slot.preferred_category_key === 'soup') return RECIPE_CATEGORY_IDS.soup;
  if (slot.preferred_category_key === 'side') return RECIPE_CATEGORY_IDS.side;
  return 'any';
}

function resolveSelectionToSlotCategory(selection: string): {
  preferredCategoryKey: MealSlotCategoryKey;
  preferredCategoryId: string | null;
} {
  if (!selection || selection === 'any') {
    return { preferredCategoryKey: 'any', preferredCategoryId: null };
  }
  const cat = categoryMap.value.get(selection);
  if (cat?.system_key === 'main' || selection === RECIPE_CATEGORY_IDS.main) {
    return { preferredCategoryKey: 'main', preferredCategoryId: selection };
  }
  if (cat?.system_key === 'soup' || selection === RECIPE_CATEGORY_IDS.soup) {
    return { preferredCategoryKey: 'soup', preferredCategoryId: selection };
  }
  if (cat?.system_key === 'side' || selection === RECIPE_CATEGORY_IDS.side) {
    return { preferredCategoryKey: 'side', preferredCategoryId: selection };
  }
  return { preferredCategoryKey: 'any', preferredCategoryId: selection };
}

function categoryHintLabel(slot: MealSlotRecord): string {
  if (slot.preferred_category_id) {
    const cat = categoryMap.value.get(slot.preferred_category_id);
    if (cat) {
      return cat.archived_at ? `${cat.name} (archiviert)` : cat.name;
    }
  }
  if (slot.preferred_category_key === 'main') {
    return categoryMap.value.get(RECIPE_CATEGORY_IDS.main)?.name ?? 'Hauptgericht';
  }
  if (slot.preferred_category_key === 'soup') {
    return categoryMap.value.get(RECIPE_CATEGORY_IDS.soup)?.name ?? 'Suppe / Vorspeise';
  }
  if (slot.preferred_category_key === 'side') {
    return categoryMap.value.get(RECIPE_CATEGORY_IDS.side)?.name ?? 'Beilage';
  }
  return 'Alle Kategorien';
}

async function loadConfig(): Promise<void> {
  loading.value = true;
  errorMessage.value = '';
  try {
    const [activeAndInactive, withArchived, categories] = await Promise.all([
      repository.listMealTypesWithSlots({ includeArchived: false }),
      repository.listMealTypesWithSlots({ includeArchived: true }),
      categoryRepository.listCategories({ includeArchived: true }).catch(() => []),
    ]);
    mealTypes.value = activeAndInactive;
    archivedMealTypes.value = withArchived.filter(m => m.archived_at !== null);
    recipeCategories.value = categories;
  } catch (err) {
    errorMessage.value =
      err instanceof Error
        ? err.message
        : 'Die Mahlzeitenstruktur konnte nicht geladen werden.';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  if (props.visible) {
    void loadConfig();
  }
});

watch(
  () => props.visible,
  open => {
    if (open) {
      errorMessage.value = '';
      statusMessage.value = '';
      confirmAction.value = null;
      void loadConfig();
    }
  },
);

async function runMutation(
  key: string,
  successText: string,
  action: () => Promise<void>,
): Promise<void> {
  if (busyKey.value) return;
  busyKey.value = key;
  errorMessage.value = '';
  statusMessage.value = '';
  try {
    await action();
    await loadConfig();
    if (successText) {
      statusMessage.value = successText;
    }
    emit('changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error
        ? err.message
        : 'Die Änderung konnte nicht gespeichert werden.';
  } finally {
    busyKey.value = null;
  }
}

async function handleToggleMealActive(meal: MealTypeWithSlots): Promise<void> {
  const nextActive = !meal.is_active;
  await runMutation(
    `toggle-meal-${meal.id}`,
    nextActive
      ? `Mahlzeit „${meal.name}“ wurde aktiviert.`
      : `Mahlzeit „${meal.name}“ wurde deaktiviert. Vorhandene Einträge bleiben gespeichert.`,
    async () => {
      await repository.setMealTypeActive(meal.id, nextActive);
    },
  );
}

async function handleCreateMeal(): Promise<void> {
  const name = newMealName.value.trim();
  if (!name) {
    errorMessage.value = 'Bitte gib einen Namen für die neue Mahlzeit ein.';
    return;
  }
  const slotNames = newMealInitialSlots.value
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  await runMutation(
    'create-meal',
    `Mahlzeit „${name}“ wurde angelegt.`,
    async () => {
      await repository.createMealType({
        name,
        isActive: true,
        initialSlots:
          slotNames.length > 0
            ? slotNames.map(slotName => ({ name: slotName }))
            : [{ name: 'Hauptgericht' }],
      });
      newMealName.value = '';
      newMealInitialSlots.value = 'Hauptgericht';
    },
  );
}

function startEditMeal(meal: MealTypeWithSlots): void {
  editingMealId.value = meal.id;
  editingMealName.value = meal.name;
}

function cancelEditMeal(): void {
  editingMealId.value = null;
  editingMealName.value = '';
}

async function saveEditMeal(mealId: string): Promise<void> {
  const trimmed = editingMealName.value.trim();
  if (!trimmed) {
    errorMessage.value = 'Der Name der Mahlzeit darf nicht leer sein.';
    return;
  }
  await runMutation(
    `rename-meal-${mealId}`,
    'Mahlzeit wurde umbenannt.',
    async () => {
      await repository.renameMealType(mealId, trimmed);
      cancelEditMeal();
    },
  );
}

async function moveMeal(index: number, direction: -1 | 1): Promise<void> {
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= mealTypes.value.length) return;
  const reordered = [...mealTypes.value];
  const [moved] = reordered.splice(index, 1);
  reordered.splice(targetIndex, 0, moved);

  await runMutation('reorder-meals', '', async () => {
    await repository.reorderMealTypes(reordered.map(m => m.id));
  });
}

async function handleRestoreMeal(meal: MealTypeWithSlots): Promise<void> {
  await runMutation(
    `restore-meal-${meal.id}`,
    `Mahlzeit „${meal.name}“ wurde wiederhergestellt.`,
    async () => {
      await repository.restoreMealType(meal.id);
    },
  );
}

async function handleToggleSlotActive(
  meal: MealTypeWithSlots,
  slotId: string,
  currentActive: boolean,
): Promise<void> {
  const nextActive = !currentActive;
  await runMutation(
    `toggle-slot-${slotId}`,
    nextActive
      ? `Gerichtsfeld unter „${meal.name}“ wurde aktiviert.`
      : `Gerichtsfeld unter „${meal.name}“ wurde deaktiviert.`,
    async () => {
      await repository.setMealSlotActive(slotId, nextActive);
    },
  );
}

async function handleAddSlot(meal: MealTypeWithSlots): Promise<void> {
  const draft = getNewSlotDraft(meal.id);
  const name = draft.name.trim();
  if (!name) {
    errorMessage.value = 'Bitte gib einen Namen für das neue Gerichtsfeld ein.';
    return;
  }
  const resolved = resolveSelectionToSlotCategory(draft.categorySelect);
  await runMutation(
    `add-slot-${meal.id}`,
    `Gerichtsfeld „${name}“ wurde zu „${meal.name}“ hinzugefügt.`,
    async () => {
      await repository.createMealSlot({
        mealTypeId: meal.id,
        name,
        preferredCategoryKey: resolved.preferredCategoryKey,
        preferredCategoryId: resolved.preferredCategoryId,
        isActive: true,
      });
      newSlotDraftByMeal.value[meal.id] = {
        name: '',
        categorySelect: 'any',
      };
    },
  );
}

function startEditSlot(slot: MealSlotRecord): void {
  editingSlotId.value = slot.id;
  editingSlotName.value = slot.name;
  editingSlotCategorySelect.value = getSlotCategorySelectValue(slot);
}

function cancelEditSlot(): void {
  editingSlotId.value = null;
  editingSlotName.value = '';
  editingSlotCategorySelect.value = 'any';
}

async function saveEditSlot(slotId: string): Promise<void> {
  const trimmed = editingSlotName.value.trim();
  if (!trimmed) {
    errorMessage.value = 'Der Name des Gerichtsfeldes darf nicht leer sein.';
    return;
  }
  const resolved = resolveSelectionToSlotCategory(editingSlotCategorySelect.value);
  await runMutation(
    `rename-slot-${slotId}`,
    'Gerichtsfeld wurde aktualisiert.',
    async () => {
      await repository.renameMealSlot(
        slotId,
        trimmed,
        resolved.preferredCategoryKey,
        resolved.preferredCategoryId,
      );
      cancelEditSlot();
    },
  );
}

async function moveSlot(
  meal: MealTypeWithSlots,
  index: number,
  direction: -1 | 1,
): Promise<void> {
  const activeList = meal.slots.filter(s => s.archived_at === null);
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= activeList.length) return;
  const reordered = [...activeList];
  const [moved] = reordered.splice(index, 1);
  reordered.splice(targetIndex, 0, moved);

  await runMutation(`reorder-slots-${meal.id}`, '', async () => {
    await repository.reorderMealSlots(
      meal.id,
      reordered.map(s => s.id),
    );
  });
}

async function executeConfirmedAction(): Promise<void> {
  const pending = confirmAction.value;
  if (!pending) return;

  if (pending.kind === 'archive-meal') {
    await runMutation(
      `archive-meal-${pending.mealId}`,
      `Mahlzeit „${pending.label}“ wurde archiviert.`,
      async () => {
        await repository.archiveMealType(pending.mealId);
        confirmAction.value = null;
      },
    );
    return;
  }

  if (pending.kind === 'delete-meal') {
    await runMutation(
      `delete-meal-${pending.mealId}`,
      `Mahlzeit „${pending.label}“ wurde gelöscht.`,
      async () => {
        await repository.deleteMealType(pending.mealId);
        confirmAction.value = null;
      },
    );
    return;
  }

  if (pending.kind === 'delete-slot' && pending.slotId) {
    const slotId = pending.slotId;
    await runMutation(
      `delete-slot-${slotId}`,
      `Gerichtsfeld „${pending.label}“ wurde gelöscht.`,
      async () => {
        await repository.deleteMealSlot(slotId);
        confirmAction.value = null;
      },
    );
  }
}
</script>

<template>
  <div
    v-if="visible"
    class="modal-overlay full-screen-page-overlay"
    @click.self="emit('close')"
  >
    <div class="modal-content full-screen-page meal-config-page">
      <div class="fullscreen-topbar">
        <button
          type="button"
          class="history-back-button"
          @click="emit('close')"
        >
          &larr; Zurück
        </button>
        <div class="meal-config-summary-pill">
          {{ activeMealsCount }} aktiv &middot; {{ activeSlotsTotalCount }} Felder
        </div>
      </div>

      <div class="detail-inner meal-config-inner">
        <h2>Mahlzeiten &amp; Gerichtsfelder</h2>
        <p class="meal-config-lead">
          Lege fest, welche Mahlzeiten und Gänge in „Heute“, Wochenplan, Shuffle
          und Wochen-Einkauf erscheinen. Deaktivierte Mahlzeiten werden in der
          aktiven Ansicht ausgeblendet, bestehende Einträge und die Kochhistorie
          bleiben vollständig erhalten.
        </p>

        <div v-if="errorMessage" class="weekly-message weekly-error">
          {{ errorMessage }}
        </div>
        <div v-if="statusMessage" class="weekly-message weekly-success">
          {{ statusMessage }}
        </div>

        <div v-if="loading && mealTypes.length === 0" class="today-loading">
          Lade Mahlzeitenstruktur …
        </div>

        <section class="meal-config-list" aria-label="Mahlzeiten">
          <article
            v-for="(meal, mealIndex) in mealTypes"
            :key="meal.id"
            class="meal-config-card"
            :class="{ 'is-inactive': !meal.is_active }"
          >
            <header class="meal-config-card-header">
              <div class="meal-config-title-group">
                <template v-if="editingMealId === meal.id">
                  <div class="meal-inline-edit-row">
                    <input
                      v-model="editingMealName"
                      type="text"
                      maxlength="50"
                      aria-label="Name der Mahlzeit"
                      @keyup.enter="saveEditMeal(meal.id)"
                    />
                    <button
                      type="button"
                      class="btn btn-primary btn-sm"
                      :disabled="busyKey !== null"
                      @click="saveEditMeal(meal.id)"
                    >
                      Speichern
                    </button>
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      @click="cancelEditMeal"
                    >
                      Abbrechen
                    </button>
                  </div>
                </template>
                <template v-else>
                  <div class="meal-config-title-row">
                    <h3>{{ meal.name }}</h3>
                    <span
                      class="status-badge"
                      :class="
                        meal.is_active
                          ? 'status-badge-success'
                          : 'status-badge-muted'
                      "
                    >
                      {{ meal.is_active ? 'Aktiv' : 'Deaktiviert' }}
                    </span>
                    <span v-if="meal.is_system" class="meal-system-tag">
                      Standard
                    </span>
                  </div>
                  <p class="meal-config-meta">
                    {{
                      meal.slots.filter(s => s.is_active && s.archived_at === null)
                        .length
                    }}
                    von
                    {{ meal.slots.filter(s => s.archived_at === null).length }}
                    Gerichtsfeldern aktiv
                  </p>
                </template>
              </div>

              <div class="meal-config-card-actions">
                <button
                  type="button"
                  class="btn btn-sm"
                  :class="meal.is_active ? 'btn-secondary' : 'btn-primary'"
                  :disabled="busyKey !== null"
                  @click="handleToggleMealActive(meal)"
                >
                  {{ meal.is_active ? 'Deaktivieren' : 'Aktivieren' }}
                </button>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="busyKey !== null || mealIndex === 0"
                  title="Nach oben"
                  @click="moveMeal(mealIndex, -1)"
                >
                  &uarr;
                </button>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="
                    busyKey !== null || mealIndex === mealTypes.length - 1
                  "
                  title="Nach unten"
                  @click="moveMeal(mealIndex, 1)"
                >
                  &darr;
                </button>
                <button
                  v-if="editingMealId !== meal.id"
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="busyKey !== null"
                  @click="startEditMeal(meal)"
                >
                  Umbenennen
                </button>
                <template v-if="!meal.is_system">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    :disabled="busyKey !== null"
                    @click="
                      confirmAction = {
                        kind: 'archive-meal',
                        mealId: meal.id,
                        label: meal.name,
                      }
                    "
                  >
                    Archivieren
                  </button>
                  <button
                    type="button"
                    class="btn btn-danger btn-sm"
                    :disabled="busyKey !== null"
                    @click="
                      confirmAction = {
                        kind: 'delete-meal',
                        mealId: meal.id,
                        label: meal.name,
                      }
                    "
                  >
                    Löschen
                  </button>
                </template>
              </div>
            </header>

            <div class="meal-slots-section">
              <h4>Gerichtsfelder</h4>
              <ul class="meal-slot-list">
                <li
                  v-for="(slot, slotIndex) in meal.slots.filter(
                    s => s.archived_at === null,
                  )"
                  :key="slot.id"
                  class="meal-slot-row"
                  :class="{ 'is-inactive': !slot.is_active }"
                >
                  <template v-if="editingSlotId === slot.id">
                    <div class="meal-slot-edit-form">
                      <input
                        v-model="editingSlotName"
                        type="text"
                        maxlength="50"
                        aria-label="Name des Gerichtsfeldes"
                        @keyup.enter="saveEditSlot(slot.id)"
                      />
                      <select
                        v-model="editingSlotCategorySelect"
                        aria-label="Kategoriehinweis für Shuffle"
                      >
                        <option
                          v-for="opt in categoryOptions"
                          :key="opt.value"
                          :value="opt.value"
                        >
                          {{ opt.label }}
                        </option>
                        <option
                          v-if="editingSlotCategorySelect !== 'any' && !categoryOptions.some(o => o.value === editingSlotCategorySelect)"
                          :value="editingSlotCategorySelect"
                        >
                          {{ categoryMap.get(editingSlotCategorySelect)?.name ?? 'Archivierte Kategorie' }} (archiviert)
                        </option>
                      </select>
                      <button
                        type="button"
                        class="btn btn-primary btn-sm"
                        :disabled="busyKey !== null"
                        @click="saveEditSlot(slot.id)"
                      >
                        Speichern
                      </button>
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        @click="cancelEditSlot"
                      >
                        Abbrechen
                      </button>
                    </div>
                  </template>
                  <template v-else>
                    <div class="meal-slot-info">
                      <strong>{{ slot.name }}</strong>
                      <span class="meal-slot-hint">
                        {{ categoryHintLabel(slot) }}
                      </span>
                      <span
                        v-if="!slot.is_active"
                        class="meal-slot-inactive-tag"
                      >
                        Inaktiv
                      </span>
                    </div>
                    <div class="meal-slot-actions">
                      <button
                        type="button"
                        class="btn btn-sm"
                        :class="
                          slot.is_active ? 'btn-secondary' : 'btn-primary'
                        "
                        :disabled="busyKey !== null"
                        @click="
                          handleToggleSlotActive(meal, slot.id, slot.is_active)
                        "
                      >
                        {{ slot.is_active ? 'Ausblenden' : 'Aktivieren' }}
                      </button>
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        :disabled="busyKey !== null || slotIndex === 0"
                        title="Feld nach oben"
                        @click="moveSlot(meal, slotIndex, -1)"
                      >
                        &uarr;
                      </button>
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        :disabled="
                          busyKey !== null ||
                          slotIndex ===
                            meal.slots.filter(s => s.archived_at === null)
                              .length -
                              1
                        "
                        title="Feld nach unten"
                        @click="moveSlot(meal, slotIndex, 1)"
                      >
                        &darr;
                      </button>
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        :disabled="busyKey !== null"
                        @click="startEditSlot(slot)"
                      >
                        Bearbeiten
                      </button>
                      <button
                        v-if="!slot.is_system"
                        type="button"
                        class="btn btn-danger btn-sm"
                        :disabled="busyKey !== null"
                        @click="
                          confirmAction = {
                            kind: 'delete-slot',
                            mealId: meal.id,
                            slotId: slot.id,
                            label: slot.name,
                          }
                        "
                      >
                        Löschen
                      </button>
                    </div>
                  </template>
                </li>
              </ul>

              <div class="meal-add-slot-row">
                <input
                  v-model="getNewSlotDraft(meal.id).name"
                  type="text"
                  maxlength="50"
                  placeholder="Neues Gerichtsfeld (z. B. Dessert, Obst)"
                  aria-label="Neues Gerichtsfeld"
                  @keyup.enter="handleAddSlot(meal)"
                />
                <select
                  v-model="getNewSlotDraft(meal.id).categorySelect"
                  aria-label="Kategoriehinweis für neues Gerichtsfeld"
                >
                  <option
                    v-for="opt in categoryOptions"
                    :key="opt.value"
                    :value="opt.value"
                  >
                    {{ opt.label }}
                  </option>
                </select>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="busyKey !== null"
                  @click="handleAddSlot(meal)"
                >
                  + Feld hinzufügen
                </button>
              </div>
            </div>
          </article>
        </section>

        <section class="meal-create-section">
          <h3>Eigene Mahlzeit hinzufügen</h3>
          <p>
            Erstelle zusätzliche Mahlzeiten wie Kaffee &amp; Kuchen, Brunch oder
            Pausenbrot. Mehrere Start-Gerichtsfelder kannst du mit Komma trennen.
          </p>
          <div class="meal-create-grid">
            <label>
              <span>Name der Mahlzeit</span>
              <input
                v-model="newMealName"
                type="text"
                maxlength="50"
                placeholder="z. B. Nachmittagssnack"
              />
            </label>
            <label>
              <span>Erste Gerichtsfelder (kommagetrennt)</span>
              <input
                v-model="newMealInitialSlots"
                type="text"
                maxlength="120"
                placeholder="z. B. Snack, Getränk"
              />
            </label>
          </div>
          <div class="meal-create-actions">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busyKey !== null"
              @click="handleCreateMeal"
            >
              Mahlzeit anlegen
            </button>
          </div>
        </section>

        <section
          v-if="archivedMealTypes.length > 0"
          class="meal-archived-section"
        >
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="showArchivedMeals = !showArchivedMeals"
          >
            {{
              showArchivedMeals
                ? 'Archivierte Mahlzeiten ausblenden'
                : `Archivierte Mahlzeiten (${archivedMealTypes.length})`
            }}
          </button>

          <ul v-if="showArchivedMeals" class="meal-archived-list">
            <li v-for="meal in archivedMealTypes" :key="meal.id">
              <span>{{ meal.name }}</span>
              <div class="meal-archived-actions">
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="busyKey !== null"
                  @click="handleRestoreMeal(meal)"
                >
                  Wiederherstellen
                </button>
                <button
                  type="button"
                  class="btn btn-danger btn-sm"
                  :disabled="busyKey !== null"
                  @click="
                    confirmAction = {
                      kind: 'delete-meal',
                      mealId: meal.id,
                      label: meal.name,
                    }
                  "
                >
                  Löschen
                </button>
              </div>
            </li>
          </ul>
        </section>
      </div>
    </div>

    <div
      v-if="confirmAction"
      class="modal-overlay delete-confirm-overlay"
      @click.self="confirmAction = null"
    >
      <div class="modal-content delete-modal">
        <h2>
          {{
            confirmAction.kind === 'archive-meal'
              ? 'Mahlzeit archivieren?'
              : confirmAction.kind === 'delete-meal'
                ? 'Mahlzeit endgültig löschen?'
                : 'Gerichtsfeld endgültig löschen?'
          }}
        </h2>
        <p v-if="confirmAction.kind === 'archive-meal'">
          Möchtest du „{{ confirmAction.label }}“ archivieren? Vorhandene
          Planungen und die Kochhistorie bleiben erhalten.
        </p>
        <p v-else>
          Möchtest du „{{ confirmAction.label }}“ dauerhaft löschen? Bereits
          in Wochenplänen, Vorlagen oder der Historie verwendete Einträge
          verhindern ein versehentliches Löschen automatisch.
        </p>
        <div class="confirm-buttons">
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="busyKey !== null"
            @click="confirmAction = null"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-danger-solid"
            :disabled="busyKey !== null"
            @click="executeConfirmedAction"
          >
            {{
              confirmAction.kind === 'archive-meal'
                ? 'Archivieren'
                : 'Endgültig löschen'
            }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.meal-config-lead {
  margin-bottom: var(--space-4);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
}

.meal-config-summary-pill {
  padding: 5px 11px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  color: var(--color-text-secondary);
  font-size: 0.84rem;
  font-weight: 600;
}

.meal-config-list {
  display: grid;
  gap: var(--space-4);
  margin-bottom: var(--space-6);
}

.meal-config-card {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.meal-config-card.is-inactive {
  background: var(--color-bg-elevated);
  border-style: dashed;
}

.meal-config-card-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--space-3);
}

.meal-config-title-group {
  display: grid;
  gap: 4px;
  min-width: 0;
  flex: 1 1 220px;
}

.meal-config-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.meal-config-title-row h3 {
  font-size: var(--text-lg);
}

.meal-system-tag {
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  background: var(--color-bg-secondary);
  color: var(--color-text-secondary);
  font-size: 0.78rem;
  font-weight: 600;
}

.meal-config-meta {
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

.meal-config-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.meal-inline-edit-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.meal-inline-edit-row input {
  flex: 1 1 180px;
  min-height: 38px;
  padding: 6px 10px;
}

.meal-slots-section {
  display: grid;
  gap: var(--space-2);
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-border-subtle);
}

.meal-slots-section h4 {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.meal-slot-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-2);
}

.meal-slot-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
}

.meal-slot-row.is-inactive {
  opacity: 0.75;
  border-style: dashed;
}

.meal-slot-info {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.meal-slot-hint {
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

.meal-slot-inactive-tag {
  padding: 2px 7px;
  border-radius: var(--radius-sm);
  background: var(--color-bg-secondary);
  color: var(--color-text-secondary);
  font-size: 0.76rem;
  font-weight: 600;
}

.meal-slot-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.meal-slot-edit-form {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  width: 100%;
  align-items: center;
}

.meal-slot-edit-form input,
.meal-slot-edit-form select {
  min-height: 38px;
  padding: 6px 10px;
}

.meal-slot-edit-form input {
  flex: 1 1 160px;
}

.meal-add-slot-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-2);
}

.meal-add-slot-row input,
.meal-add-slot-row select {
  min-height: 38px;
  padding: 6px 10px;
}

.meal-add-slot-row input {
  flex: 1 1 180px;
}

.meal-create-section {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  margin-bottom: var(--space-5);
}

.meal-create-section p {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.meal-create-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--space-3);
}

.meal-create-grid label {
  display: grid;
  gap: 6px;
}

.meal-create-grid span {
  font-size: var(--text-sm);
  font-weight: 600;
}

.meal-create-grid input {
  min-height: var(--touch-min);
  padding: 8px 12px;
}

.meal-create-actions {
  display: flex;
  justify-content: flex-end;
}

.meal-archived-section {
  display: grid;
  gap: var(--space-3);
}

.meal-archived-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-2);
}

.meal-archived-list li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.meal-archived-actions {
  display: flex;
  gap: var(--space-2);
}

@media (max-width: 600px) {
  .meal-create-actions .btn {
    width: 100%;
  }
}
</style>
