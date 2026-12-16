<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { RecipeCategoryRepository } from '../services/recipe-category-repository';
import {
  RECIPE_CATEGORY_COLORS,
  RECIPE_CATEGORY_ICONS,
  type RecipeCategoryColorKey,
  type RecipeCategoryIconKey,
  type RecipeCategoryRecord,
  type RecipeCategoryUsageStats,
} from '../services/recipe-category-types';
import CategoryBadge from './CategoryBadge.vue';
import CategoryIcon from './CategoryIcon.vue';

const props = defineProps<{
  visible: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'changed'): void;
}>();

const repository = new RecipeCategoryRepository();

const loading = ref(false);
const busyKey = ref<string | null>(null);
const errorMessage = ref('');
const statusMessage = ref('');

const allCategories = ref<RecipeCategoryRecord[]>([]);
const usageStats = ref<Record<string, RecipeCategoryUsageStats>>({});
const showArchived = ref(false);

const newName = ref('');
const newColor = ref<RecipeCategoryColorKey>('sage');
const newIcon = ref<RecipeCategoryIconKey>('');

const editingId = ref<string | null>(null);
const editName = ref('');
const editColor = ref<RecipeCategoryColorKey>('sage');
const editIcon = ref<RecipeCategoryIconKey>('');

const mergeSource = ref<RecipeCategoryRecord | null>(null);
const mergeTargetId = ref('');

const deleteTarget = ref<RecipeCategoryRecord | null>(null);
const deleteMode = ref<'reassign' | 'unlink'>('reassign');
const deleteReassignId = ref('');

const activeCategories = computed(() =>
  allCategories.value.filter(cat => cat.archived_at === null),
);

const archivedCategories = computed(() =>
  allCategories.value.filter(cat => cat.archived_at !== null),
);

const previewDraftCategory = computed<RecipeCategoryRecord>(() => ({
  id: 'preview',
  name: newName.value.trim() || 'Vorschau',
  normalized_name: 'vorschau',
  color: newColor.value,
  icon: newIcon.value,
  sort_order: 999,
  is_system: false,
  system_key: null,
  archived_at: null,
  created_at: '',
  updated_at: '',
}));

const mergeTargetCandidates = computed(() => {
  if (!mergeSource.value) return [];
  return allCategories.value.filter(cat => cat.id !== mergeSource.value?.id);
});

const deleteReassignCandidates = computed(() => {
  if (!deleteTarget.value) return [];
  return allCategories.value.filter(cat => cat.id !== deleteTarget.value?.id);
});

function getUsage(categoryId: string): RecipeCategoryUsageStats {
  return (
    usageStats.value[categoryId] ?? {
      categoryId,
      recipeCount: 0,
      mealSlotCount: 0,
    }
  );
}

function formatUsageLabel(categoryId: string): string {
  const usage = getUsage(categoryId);
  const parts: string[] = [];
  parts.push(`${usage.recipeCount} ${usage.recipeCount === 1 ? 'Rezept' : 'Rezepte'}`);
  if (usage.mealSlotCount > 0) {
    parts.push(
      `${usage.mealSlotCount} ${usage.mealSlotCount === 1 ? 'Gerichtsfeld' : 'Gerichtsfelder'}`,
    );
  }
  return parts.join(' · ');
}

async function loadCategories(): Promise<void> {
  loading.value = true;
  errorMessage.value = '';
  try {
    const [categories, stats] = await Promise.all([
      repository.listCategories({ includeArchived: true }),
      repository.countAllUsage(),
    ]);
    allCategories.value = categories;
    usageStats.value = stats;
  } catch (err) {
    errorMessage.value =
      err instanceof Error
        ? err.message
        : 'Die Kategorien konnten nicht geladen werden.';
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  if (props.visible) {
    void loadCategories();
  }
});

watch(
  () => props.visible,
  open => {
    if (open) {
      errorMessage.value = '';
      statusMessage.value = '';
      editingId.value = null;
      mergeSource.value = null;
      deleteTarget.value = null;
      void loadCategories();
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
    await loadCategories();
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

async function handleCreateCategory(): Promise<void> {
  const name = newName.value.trim();
  if (!name) {
    errorMessage.value = 'Bitte einen Namen für die neue Kategorie eingeben.';
    return;
  }
  await runMutation(
    'create-cat',
    `Kategorie „${name}“ wurde angelegt.`,
    async () => {
      await repository.createCategory({
        name,
        color: newColor.value,
        icon: newIcon.value,
      });
      newName.value = '';
      newColor.value = 'sage';
      newIcon.value = '';
    },
  );
}

function startEdit(cat: RecipeCategoryRecord): void {
  editingId.value = cat.id;
  editName.value = cat.name;
  editColor.value = cat.color;
  editIcon.value = cat.icon;
}

function cancelEdit(): void {
  editingId.value = null;
  editName.value = '';
}

async function saveEdit(cat: RecipeCategoryRecord): Promise<void> {
  const trimmed = editName.value.trim();
  if (!trimmed) {
    errorMessage.value = 'Der Kategoriename darf nicht leer sein.';
    return;
  }
  await runMutation(
    `edit-${cat.id}`,
    `Kategorie „${trimmed}“ wurde gespeichert.`,
    async () => {
      await repository.updateCategory(cat.id, {
        name: trimmed,
        color: editColor.value,
        icon: editIcon.value,
      });
      cancelEdit();
    },
  );
}

async function moveActiveCategory(index: number, direction: -1 | 1): Promise<void> {
  const targetIndex = index + direction;
  if (targetIndex < 0 || targetIndex >= activeCategories.value.length) return;
  const reordered = [...activeCategories.value];
  const [moved] = reordered.splice(index, 1);
  reordered.splice(targetIndex, 0, moved);
  const fullOrder = [...reordered, ...archivedCategories.value].map(c => c.id);

  await runMutation('reorder-cats', '', async () => {
    await repository.reorderCategories(fullOrder);
  });
}

async function handleArchive(cat: RecipeCategoryRecord): Promise<void> {
  await runMutation(
    `archive-${cat.id}`,
    `Kategorie „${cat.name}“ wurde archiviert. Vorhandene Zuordnungen bleiben erhalten.`,
    async () => {
      await repository.archiveCategory(cat.id);
    },
  );
}

async function handleRestore(cat: RecipeCategoryRecord): Promise<void> {
  await runMutation(
    `restore-${cat.id}`,
    `Kategorie „${cat.name}“ wurde wieder aktiviert.`,
    async () => {
      await repository.restoreCategory(cat.id);
    },
  );
}

function openMergeDialog(cat: RecipeCategoryRecord): void {
  mergeSource.value = cat;
  const firstCandidate =
    activeCategories.value.find(c => c.id !== cat.id) ??
    allCategories.value.find(c => c.id !== cat.id);
  mergeTargetId.value = firstCandidate?.id ?? '';
}

async function confirmMerge(): Promise<void> {
  if (!mergeSource.value || !mergeTargetId.value) return;
  const source = mergeSource.value;
  const target = allCategories.value.find(c => c.id === mergeTargetId.value);
  await runMutation(
    `merge-${source.id}`,
    `„${source.name}“ wurde mit „${target?.name ?? 'Zielkategorie'}“ zusammengeführt.`,
    async () => {
      await repository.mergeCategories(source.id, mergeTargetId.value);
      mergeSource.value = null;
      mergeTargetId.value = '';
    },
  );
}

function openDeleteDialog(cat: RecipeCategoryRecord): void {
  deleteTarget.value = cat;
  const usage = getUsage(cat.id);
  const firstCandidate =
    activeCategories.value.find(c => c.id !== cat.id) ??
    allCategories.value.find(c => c.id !== cat.id);
  deleteReassignId.value = firstCandidate?.id ?? '';
  deleteMode.value =
    (usage.recipeCount > 0 || usage.mealSlotCount > 0) && firstCandidate
      ? 'reassign'
      : 'unlink';
}

async function confirmDelete(): Promise<void> {
  if (!deleteTarget.value) return;
  const cat = deleteTarget.value;
  const usage = getUsage(cat.id);
  const needsHandling = usage.recipeCount > 0 || usage.mealSlotCount > 0;

  if (needsHandling && deleteMode.value === 'reassign' && deleteReassignId.value) {
    const targetName =
      allCategories.value.find(c => c.id === deleteReassignId.value)?.name ??
      'Zielkategorie';
    await runMutation(
      `delete-reassign-${cat.id}`,
      `Verknüpfungen von „${cat.name}“ wurden auf „${targetName}“ übertragen und die Kategorie entfernt.`,
      async () => {
        await repository.deleteCategory(cat.id, {
          reassignToCategoryId: deleteReassignId.value,
        });
        deleteTarget.value = null;
      },
    );
    return;
  }

  await runMutation(
    `delete-${cat.id}`,
    `Kategorie „${cat.name}“ wurde gelöscht.`,
    async () => {
      await repository.deleteCategory(cat.id, {
        removeFromRecipes: true,
      });
      deleteTarget.value = null;
    },
  );
}
</script>

<template>
  <div
    v-if="visible"
    class="modal-overlay full-screen-page-overlay"
    @click.self="emit('close')"
  >
    <div class="modal-content full-screen-page cat-manage-page">
      <div class="fullscreen-topbar">
        <button
          type="button"
          class="history-back-button"
          @click="emit('close')"
        >
          &larr; Zurück
        </button>
        <div class="cat-manage-summary">
          {{ activeCategories.length }} aktiv
          <template v-if="archivedCategories.length > 0">
            &middot; {{ archivedCategories.length }} archiviert
          </template>
        </div>
      </div>

      <div class="detail-inner cat-manage-inner">
        <h2>Kategorien verwalten</h2>
        <p class="cat-manage-lead">
          Lege eigene Rezeptkategorien und Gerichtstypen an, ordne Farben und
          Symbole zu, passe die Reihenfolge an oder führe Kategorien ohne
          Rezeptverlust zusammen.
        </p>

        <div v-if="errorMessage" class="weekly-message weekly-error" role="alert">
          {{ errorMessage }}
        </div>
        <div v-if="statusMessage" class="weekly-message weekly-success" role="status">
          {{ statusMessage }}
        </div>

        <section class="cat-create-card" aria-label="Neue Kategorie erstellen">
          <div class="cat-create-header">
            <h3>Neue Kategorie hinzufügen</h3>
            <CategoryBadge :category="previewDraftCategory" />
          </div>

          <div class="cat-create-grid">
            <label class="cat-field">
              <span>Name *</span>
              <input
                v-model="newName"
                type="text"
                maxlength="50"
                placeholder="z. B. Italienisch, Schnell, Kindergerichte"
                @keyup.enter="handleCreateCategory"
              />
            </label>

            <div class="cat-field">
              <span>Farbe</span>
              <div class="cat-swatch-row" role="radiogroup" aria-label="Farbe wählen">
                <button
                  v-for="colorOpt in RECIPE_CATEGORY_COLORS"
                  :key="colorOpt.key"
                  type="button"
                  class="cat-swatch-btn"
                  :class="[`tone-${colorOpt.key}`, { 'is-selected': newColor === colorOpt.key }]"
                  :aria-label="colorOpt.label"
                  :title="colorOpt.label"
                  @click="newColor = colorOpt.key"
                />
              </div>
            </div>

            <div class="cat-field">
              <span>Symbol (optional)</span>
              <div class="cat-icon-row" role="radiogroup" aria-label="Symbol wählen">
                <button
                  v-for="iconOpt in RECIPE_CATEGORY_ICONS"
                  :key="iconOpt.key || 'none'"
                  type="button"
                  class="cat-icon-btn"
                  :class="{ 'is-selected': newIcon === iconOpt.key }"
                  :aria-label="iconOpt.label"
                  :title="iconOpt.label"
                  @click="newIcon = iconOpt.key"
                >
                  <CategoryIcon v-if="iconOpt.key" :icon="iconOpt.key" :size="16" />
                  <span v-else class="cat-icon-none-label">Ohne</span>
                </button>
              </div>
            </div>
          </div>

          <div class="cat-create-actions">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busyKey !== null"
              @click="handleCreateCategory"
            >
              Kategorie hinzufügen
            </button>
          </div>
        </section>

        <div v-if="loading && allCategories.length === 0" class="today-loading">
          Lade Kategorien …
        </div>

        <section class="cat-list-section" aria-label="Aktive Kategorien">
          <h3>Aktive Kategorien</h3>
          <ul class="cat-manage-list">
            <li
              v-for="(cat, idx) in activeCategories"
              :key="cat.id"
              class="cat-manage-row"
            >
              <template v-if="editingId === cat.id">
                <div class="cat-edit-form">
                  <div class="cat-edit-top">
                    <input
                      v-model="editName"
                      type="text"
                      maxlength="50"
                      aria-label="Kategoriename"
                      @keyup.enter="saveEdit(cat)"
                    />
                    <div class="cat-edit-btns">
                      <button
                        type="button"
                        class="btn btn-primary btn-sm"
                        :disabled="busyKey !== null"
                        @click="saveEdit(cat)"
                      >
                        Speichern
                      </button>
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        @click="cancelEdit"
                      >
                        Abbrechen
                      </button>
                    </div>
                  </div>

                  <div class="cat-swatch-row">
                    <button
                      v-for="colorOpt in RECIPE_CATEGORY_COLORS"
                      :key="colorOpt.key"
                      type="button"
                      class="cat-swatch-btn"
                      :class="[
                        `tone-${colorOpt.key}`,
                        { 'is-selected': editColor === colorOpt.key },
                      ]"
                      :aria-label="colorOpt.label"
                      :title="colorOpt.label"
                      @click="editColor = colorOpt.key"
                    />
                  </div>

                  <div class="cat-icon-row">
                    <button
                      v-for="iconOpt in RECIPE_CATEGORY_ICONS"
                      :key="iconOpt.key || 'none'"
                      type="button"
                      class="cat-icon-btn"
                      :class="{ 'is-selected': editIcon === iconOpt.key }"
                      :aria-label="iconOpt.label"
                      :title="iconOpt.label"
                      @click="editIcon = iconOpt.key"
                    >
                      <CategoryIcon v-if="iconOpt.key" :icon="iconOpt.key" :size="15" />
                      <span v-else class="cat-icon-none-label">Ohne</span>
                    </button>
                  </div>
                </div>
              </template>

              <template v-else>
                <div class="cat-row-main">
                  <div class="cat-row-title">
                    <CategoryBadge :category="cat" :show-archived-note="false" />
                    <span v-if="cat.is_system" class="cat-system-tag">Standard</span>
                  </div>
                  <p class="cat-row-usage">{{ formatUsageLabel(cat.id) }}</p>
                </div>

                <div class="cat-row-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    :disabled="busyKey !== null || idx === 0"
                    title="Nach oben"
                    aria-label="Nach oben"
                    @click="moveActiveCategory(idx, -1)"
                  >
                    &uarr;
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    :disabled="busyKey !== null || idx === activeCategories.length - 1"
                    title="Nach unten"
                    aria-label="Nach unten"
                    @click="moveActiveCategory(idx, 1)"
                  >
                    &darr;
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    :disabled="busyKey !== null"
                    @click="startEdit(cat)"
                  >
                    Bearbeiten
                  </button>
                  <template v-if="!cat.is_system">
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      :disabled="busyKey !== null || allCategories.length < 2"
                      @click="openMergeDialog(cat)"
                    >
                      Zusammenführen
                    </button>
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      :disabled="busyKey !== null"
                      @click="handleArchive(cat)"
                    >
                      Archivieren
                    </button>
                    <button
                      type="button"
                      class="btn btn-danger btn-sm"
                      :disabled="busyKey !== null"
                      @click="openDeleteDialog(cat)"
                    >
                      Löschen
                    </button>
                  </template>
                </div>
              </template>
            </li>
          </ul>
        </section>

        <section v-if="archivedCategories.length > 0" class="cat-archived-section">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="showArchived = !showArchived"
          >
            {{
              showArchived
                ? 'Archivierte Kategorien ausblenden'
                : `Archivierte Kategorien (${archivedCategories.length})`
            }}
          </button>

          <ul v-if="showArchived" class="cat-manage-list cat-archived-list">
            <li
              v-for="cat in archivedCategories"
              :key="cat.id"
              class="cat-manage-row is-archived"
            >
              <div class="cat-row-main">
                <div class="cat-row-title">
                  <CategoryBadge :category="cat" />
                </div>
                <p class="cat-row-usage">{{ formatUsageLabel(cat.id) }}</p>
              </div>
              <div class="cat-row-actions">
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  :disabled="busyKey !== null"
                  @click="handleRestore(cat)"
                >
                  Wieder aktivieren
                </button>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="busyKey !== null || allCategories.length < 2"
                  @click="openMergeDialog(cat)"
                >
                  Zusammenführen
                </button>
                <button
                  type="button"
                  class="btn btn-danger btn-sm"
                  :disabled="busyKey !== null"
                  @click="openDeleteDialog(cat)"
                >
                  Löschen
                </button>
              </div>
            </li>
          </ul>
        </section>
      </div>
    </div>

    <!-- Kategorien zusammenführen -->
    <div
      v-if="mergeSource"
      class="modal-overlay delete-confirm-overlay"
      @click.self="mergeSource = null"
    >
      <div class="modal-content delete-modal">
        <h2>Kategorie zusammenführen</h2>
        <p>
          Alle Rezepte und Gerichtsfelder von
          <strong>„{{ mergeSource.name }}“</strong>
          ({{ formatUsageLabel(mergeSource.id) }}) werden dauerhaft auf die
          ausgewählte Zielkategorie übertragen. Danach wird „{{ mergeSource.name }}“
          entfernt.
        </p>

        <label class="cat-dialog-field">
          <span>Zielkategorie *</span>
          <select v-model="mergeTargetId">
            <option
              v-for="cand in mergeTargetCandidates"
              :key="cand.id"
              :value="cand.id"
            >
              {{ cand.name }}{{ cand.archived_at ? ' (archiviert)' : '' }}
            </option>
          </select>
        </label>

        <div class="confirm-buttons">
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="busyKey !== null"
            @click="mergeSource = null"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="busyKey !== null || !mergeTargetId"
            @click="confirmMerge"
          >
            Jetzt zusammenführen
          </button>
        </div>
      </div>
    </div>

    <!-- Kategorie sicher löschen -->
    <div
      v-if="deleteTarget"
      class="modal-overlay delete-confirm-overlay"
      @click.self="deleteTarget = null"
    >
      <div class="modal-content delete-modal">
        <h2>Kategorie „{{ deleteTarget.name }}“ löschen?</h2>
        <template
          v-if="
            getUsage(deleteTarget.id).recipeCount > 0 ||
            getUsage(deleteTarget.id).mealSlotCount > 0
          "
        >
          <p>
            Diese Kategorie ist aktuell noch verknüpft ({{
              formatUsageLabel(deleteTarget.id)
            }}). Damit keine Zuordnung verloren geht, kannst du sie direkt auf
            eine andere Kategorie übertragen.
          </p>

          <div class="cat-delete-choices">
            <label v-if="deleteReassignCandidates.length > 0" class="cat-radio-row">
              <input v-model="deleteMode" type="radio" value="reassign" />
              <span>Auf andere Kategorie übertragen (empfohlen)</span>
            </label>

            <select
              v-if="deleteMode === 'reassign' && deleteReassignCandidates.length > 0"
              v-model="deleteReassignId"
              aria-label="Zielkategorie auswählen"
            >
              <option
                v-for="cand in deleteReassignCandidates"
                :key="cand.id"
                :value="cand.id"
              >
                {{ cand.name }}{{ cand.archived_at ? ' (archiviert)' : '' }}
              </option>
            </select>

            <label class="cat-radio-row">
              <input v-model="deleteMode" type="radio" value="unlink" />
              <span>Verknüpfung von diesen Rezepten lösen und löschen</span>
            </label>
          </div>
        </template>
        <p v-else>
          Diese Kategorie wird aktuell von keinem Rezept und keinem Gerichtsfeld
          verwendet und kann gefahrlos gelöscht werden.
        </p>

        <div class="confirm-buttons">
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="busyKey !== null"
            @click="deleteTarget = null"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-danger-solid"
            :disabled="busyKey !== null || (deleteMode === 'reassign' && !deleteReassignId)"
            @click="confirmDelete"
          >
            {{
              deleteMode === 'reassign' &&
              (getUsage(deleteTarget.id).recipeCount > 0 ||
                getUsage(deleteTarget.id).mealSlotCount > 0)
                ? 'Übertragen & löschen'
                : 'Endgültig löschen'
            }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.cat-manage-summary {
  padding: 5px 11px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  color: var(--color-text-secondary);
  font-size: 0.84rem;
  font-weight: 600;
}

.cat-manage-lead {
  margin-bottom: var(--space-4);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: var(--leading-normal);
}

.cat-create-card {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4);
  margin-bottom: var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.cat-create-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
}

.cat-create-header h3 {
  font-size: var(--text-base);
}

.cat-create-grid {
  display: grid;
  gap: var(--space-3);
}

.cat-field {
  display: grid;
  gap: 6px;
}

.cat-field > span,
.cat-dialog-field > span {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-secondary);
}

.cat-dialog-field {
  display: grid;
  gap: 6px;
  margin-bottom: var(--space-4);
}

.cat-swatch-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.cat-swatch-btn {
  width: 34px;
  height: 34px;
  border-radius: 50%;
  border: 2px solid transparent;
  cursor: pointer;
  padding: 0;
  transition: transform var(--transition-fast), border-color var(--transition-fast);
}

.cat-swatch-btn.is-selected {
  border-color: var(--color-text-primary);
  transform: scale(1.08);
  box-shadow: 0 0 0 2px var(--color-bg-surface) inset;
}

.tone-sage { background: var(--cat-sage-dot); }
.tone-terracotta { background: var(--cat-terracotta-dot); }
.tone-amber { background: var(--cat-amber-dot); }
.tone-olive { background: var(--cat-olive-dot); }
.tone-ocean { background: var(--cat-ocean-dot); }
.tone-plum { background: var(--cat-plum-dot); }
.tone-berry { background: var(--cat-berry-dot); }
.tone-cocoa { background: var(--cat-cocoa-dot); }
.tone-rose { background: var(--cat-rose-dot); }
.tone-slate { background: var(--cat-slate-dot); }

.cat-icon-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cat-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 38px;
  min-height: 38px;
  padding: 4px 9px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  cursor: pointer;
}

.cat-icon-btn.is-selected {
  border-color: var(--color-primary);
  background: var(--color-primary-tint);
  color: var(--color-primary);
  font-weight: 600;
}

.cat-icon-none-label {
  font-size: var(--text-xs);
}

.cat-create-actions {
  display: flex;
  justify-content: flex-end;
}

.cat-list-section {
  display: grid;
  gap: var(--space-3);
  margin-bottom: var(--space-5);
}

.cat-list-section h3 {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  text-transform: uppercase;
  letter-spacing: 0.05em;
}

.cat-manage-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-2);
}

.cat-manage-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.cat-manage-row.is-archived {
  background: var(--color-bg-elevated);
  border-style: dashed;
}

.cat-row-main {
  display: grid;
  gap: 4px;
  min-width: 0;
  flex: 1 1 200px;
}

.cat-row-title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.cat-system-tag {
  padding: 2px 7px;
  border-radius: var(--radius-sm);
  background: var(--color-bg-secondary);
  color: var(--color-text-secondary);
  font-size: 0.74rem;
  font-weight: 600;
}

.cat-row-usage {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

.cat-row-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cat-edit-form {
  display: grid;
  gap: var(--space-2);
  width: 100%;
}

.cat-edit-top {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.cat-edit-top input {
  flex: 1 1 200px;
  min-height: 40px;
  padding: 6px 10px;
}

.cat-edit-btns {
  display: flex;
  gap: var(--space-2);
}

.cat-archived-section {
  display: grid;
  gap: var(--space-3);
}

.cat-delete-choices {
  display: grid;
  gap: var(--space-2);
  margin: var(--space-3) 0 var(--space-4);
}

.cat-radio-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  cursor: pointer;
}

.cat-radio-row input {
  width: 18px;
  height: 18px;
}
</style>
