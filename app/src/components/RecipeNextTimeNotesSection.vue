<template>
  <section class="detail-section next-time-notes-section" aria-labelledby="next-time-notes-heading">
    <div class="ntn-header">
      <div>
        <h3 id="next-time-notes-heading">Beim nächsten Mal beachten</h3>
        <p class="ntn-subtitle">
          Eigene Erinnerungen – getrennt von der offiziellen Rezeptbeschreibung und den Schritten.
        </p>
      </div>
      <button
        v-if="!showCreateForm"
        type="button"
        class="btn btn-secondary btn-sm"
        @click="openCreate"
      >
        + Notiz
      </button>
    </div>

    <p v-if="errorMessage" class="ntn-error" role="alert">{{ errorMessage }}</p>

    <!-- Neue Notiz anlegen -->
    <form v-if="showCreateForm" class="ntn-form" @submit.prevent="submitCreate">
      <div class="ntn-scope-row" role="radiogroup" aria-label="Notizart">
        <button
          type="button"
          class="ntn-scope-btn"
          :class="{ 'is-active': draftScope === 'family' }"
          :aria-pressed="draftScope === 'family'"
          @click="draftScope = 'family'"
        >
          Familiennotiz
        </button>
        <button
          type="button"
          class="ntn-scope-btn"
          :class="{ 'is-active': draftScope === 'personal' }"
          :aria-pressed="draftScope === 'personal'"
          :disabled="familyMembers.length === 0"
          @click="selectPersonalScope"
        >
          Persönliche Notiz
        </button>
      </div>

      <label v-if="draftScope === 'personal' && familyMembers.length > 0" class="ntn-field">
        <span>Familienmitglied</span>
        <select v-model="draftMemberId" required>
          <option
            v-for="member in familyMembers"
            :key="member.id"
            :value="member.id"
          >
            {{ member.name }}
          </option>
        </select>
      </label>

      <p v-if="draftScope === 'personal' && familyMembers.length === 0" class="ntn-hint">
        Lege zuerst ein Familienmitglied an, um persönliche Notizen zuzuordnen.
      </p>

      <label class="ntn-field">
        <span>Hinweis für das nächste Mal</span>
        <textarea
          v-model="draftText"
          rows="2"
          maxlength="600"
          required
          placeholder="z. B. Nur 80 g Zucker verwenden oder 5 Min. kürzer backen"
        />
      </label>

      <div class="ntn-form-actions">
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          :disabled="busy"
          @click="showCreateForm = false"
        >
          Abbrechen
        </button>
        <button
          type="submit"
          class="btn btn-primary btn-sm"
          :disabled="busy || !draftText.trim() || (draftScope === 'personal' && !draftMemberId)"
        >
          {{ busy ? 'Speichert ...' : 'Notiz speichern' }}
        </button>
      </div>
    </form>

    <!-- Getrennte Ansicht: Familiennotizen -->
    <div class="ntn-group">
      <h4 class="ntn-group-title">
        Familiennotizen
        <span class="ntn-count tabular-nums">({{ activeFamilyNotes.length }})</span>
      </h4>
      <p v-if="activeFamilyNotes.length === 0" class="ntn-empty">
        Noch keine gemeinsamen Hinweise für alle Familienmitglieder.
      </p>
      <ul v-else class="ntn-list">
        <li v-for="note in activeFamilyNotes" :key="note.id" class="ntn-item">
          <template v-if="editingNoteId === note.id">
            <textarea
              v-model="editingText"
              rows="2"
              maxlength="600"
              class="ntn-edit-textarea"
            />
            <div class="ntn-item-actions">
              <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="cancelEdit">
                Abbrechen
              </button>
              <button type="button" class="btn btn-primary btn-sm" :disabled="busy || !editingText.trim()" @click="saveEdit(note.id)">
                Speichern
              </button>
            </div>
          </template>
          <template v-else>
            <p class="ntn-text">{{ note.note_text }}</p>
            <div class="ntn-meta-row">
              <span class="ntn-meta">
                Für alle · {{ formatShortDate(note.updated_at) }}
                <template v-if="note.cooking_event_id"> · Aus Kochhistorie</template>
              </span>
              <div class="ntn-item-actions">
                <button type="button" class="ntn-link-btn" :disabled="busy" @click="startEdit(note)">
                  Bearbeiten
                </button>
                <button type="button" class="ntn-link-btn" :disabled="busy" @click="archiveNote(note.id)">
                  Archivieren
                </button>
              </div>
            </div>
          </template>
        </li>
      </ul>
    </div>

    <!-- Getrennte Ansicht: Persönliche Notizen -->
    <div class="ntn-group">
      <div class="ntn-group-header">
        <h4 class="ntn-group-title">
          Persönliche Notizen
          <span class="ntn-count tabular-nums">({{ filteredActivePersonalNotes.length }})</span>
        </h4>
        <select
          v-if="familyMembers.length > 0"
          v-model="personalFilterMemberId"
          class="ntn-filter-select"
          aria-label="Persönliche Notizen nach Familienmitglied filtern"
        >
          <option value="all">Alle Personen</option>
          <option
            v-for="member in familyMembers"
            :key="member.id"
            :value="member.id"
          >
            {{ member.name }}
          </option>
        </select>
      </div>

      <p v-if="filteredActivePersonalNotes.length === 0" class="ntn-empty">
        Noch keine persönlichen Hinweise gespeichert.
      </p>
      <ul v-else class="ntn-list">
        <li v-for="note in filteredActivePersonalNotes" :key="note.id" class="ntn-item is-personal">
          <template v-if="editingNoteId === note.id">
            <textarea
              v-model="editingText"
              rows="2"
              maxlength="600"
              class="ntn-edit-textarea"
            />
            <div class="ntn-item-actions">
              <button type="button" class="btn btn-secondary btn-sm" :disabled="busy" @click="cancelEdit">
                Abbrechen
              </button>
              <button type="button" class="btn btn-primary btn-sm" :disabled="busy || !editingText.trim()" @click="saveEdit(note.id)">
                Speichern
              </button>
            </div>
          </template>
          <template v-else>
            <p class="ntn-text">{{ note.note_text }}</p>
            <div class="ntn-meta-row">
              <span class="ntn-meta">
                {{ memberName(note.member_id) }} · {{ formatShortDate(note.updated_at) }}
                <template v-if="note.cooking_event_id"> · Aus Kochhistorie</template>
              </span>
              <div class="ntn-item-actions">
                <button type="button" class="ntn-link-btn" :disabled="busy" @click="startEdit(note)">
                  Bearbeiten
                </button>
                <button type="button" class="ntn-link-btn" :disabled="busy" @click="archiveNote(note.id)">
                  Archivieren
                </button>
              </div>
            </div>
          </template>
        </li>
      </ul>
    </div>

    <!-- Archivierte Notizen -->
    <div v-if="archivedNotes.length > 0" class="ntn-archived-section">
      <button
        type="button"
        class="ntn-link-btn"
        @click="showArchived = !showArchived"
      >
        {{
          showArchived
            ? 'Archivierte Notizen ausblenden'
            : `Archivierte Notizen anzeigen (${archivedNotes.length})`
        }}
      </button>

      <ul v-if="showArchived" class="ntn-list ntn-archived-list">
        <li v-for="note in archivedNotes" :key="note.id" class="ntn-item is-archived">
          <p class="ntn-text">{{ note.note_text }}</p>
          <div class="ntn-meta-row">
            <span class="ntn-meta">
              {{ note.scope === 'personal' ? memberName(note.member_id) : 'Familiennotiz' }}
              · Archiviert
            </span>
            <button type="button" class="ntn-link-btn" :disabled="busy" @click="restoreNote(note.id)">
              Wiederherstellen
            </button>
          </div>
        </li>
      </ul>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { FamilyMember } from '../services/family-repository';
import {
  RecipeNextTimeNotesRepository,
  type RecipeNextTimeNote,
  type RecipeNextTimeNoteScope,
} from '../services/recipe-next-time-notes-repository';

const props = defineProps<{
  recipeId: string;
  familyMembers: ReadonlyArray<FamilyMember>;
}>();

const emit = defineEmits<{
  (e: 'changed'): void;
}>();

const repo = new RecipeNextTimeNotesRepository();

const notes = ref<RecipeNextTimeNote[]>([]);
const busy = ref(false);
const errorMessage = ref<string | null>(null);
const showCreateForm = ref(false);
const draftScope = ref<RecipeNextTimeNoteScope>('family');
const draftMemberId = ref<string>('');
const draftText = ref('');
const personalFilterMemberId = ref<string>('all');
const showArchived = ref(false);

const editingNoteId = ref<string | null>(null);
const editingText = ref('');

const activeFamilyNotes = computed(() =>
  notes.value.filter(n => n.status === 'active' && n.scope === 'family'),
);
const activePersonalNotes = computed(() =>
  notes.value.filter(n => n.status === 'active' && n.scope === 'personal'),
);
const filteredActivePersonalNotes = computed(() => {
  if (personalFilterMemberId.value === 'all') {
    return activePersonalNotes.value;
  }
  return activePersonalNotes.value.filter(
    n => n.member_id === personalFilterMemberId.value,
  );
});
const archivedNotes = computed(() =>
  notes.value.filter(n => n.status === 'archived'),
);

async function loadNotes(): Promise<void> {
  if (!props.recipeId) {
    notes.value = [];
    return;
  }
  try {
    errorMessage.value = null;
    notes.value = await repo.listByRecipe(props.recipeId, { includeArchived: true });
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  }
}

watch(
  () => props.recipeId,
  () => {
    showCreateForm.value = false;
    editingNoteId.value = null;
    void loadNotes();
  },
  { immediate: true },
);

function memberName(memberId: string | null): string {
  if (!memberId) return 'Persönlich';
  return props.familyMembers.find(m => m.id === memberId)?.name ?? 'Familienmitglied';
}

function formatShortDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10);
  return dt.toLocaleDateString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function openCreate(): void {
  draftScope.value = 'family';
  draftMemberId.value = props.familyMembers[0]?.id ?? '';
  draftText.value = '';
  showCreateForm.value = true;
}

function selectPersonalScope(): void {
  draftScope.value = 'personal';
  if (!draftMemberId.value && props.familyMembers.length > 0) {
    draftMemberId.value = props.familyMembers[0].id;
  }
}

async function submitCreate(): Promise<void> {
  if (!draftText.value.trim()) return;
  busy.value = true;
  errorMessage.value = null;
  try {
    await repo.create({
      recipe_id: props.recipeId,
      scope: draftScope.value,
      member_id: draftScope.value === 'personal' ? draftMemberId.value : null,
      note_text: draftText.value,
    });
    draftText.value = '';
    showCreateForm.value = false;
    await loadNotes();
    emit('changed');
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    busy.value = false;
  }
}

function startEdit(note: RecipeNextTimeNote): void {
  editingNoteId.value = note.id;
  editingText.value = note.note_text;
}

function cancelEdit(): void {
  editingNoteId.value = null;
  editingText.value = '';
}

async function saveEdit(id: string): Promise<void> {
  if (!editingText.value.trim()) return;
  busy.value = true;
  errorMessage.value = null;
  try {
    await repo.update(id, { note_text: editingText.value });
    editingNoteId.value = null;
    editingText.value = '';
    await loadNotes();
    emit('changed');
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    busy.value = false;
  }
}

async function archiveNote(id: string): Promise<void> {
  busy.value = true;
  errorMessage.value = null;
  try {
    await repo.archive(id);
    await loadNotes();
    emit('changed');
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    busy.value = false;
  }
}

async function restoreNote(id: string): Promise<void> {
  busy.value = true;
  errorMessage.value = null;
  try {
    await repo.restore(id);
    await loadNotes();
    emit('changed');
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.next-time-notes-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.ntn-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
}

.ntn-header h3 {
  margin: 0;
}

.ntn-subtitle {
  margin: 2px 0 0;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.ntn-error {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-danger, #b42318);
}

.ntn-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-elevated);
}

.ntn-scope-row {
  display: flex;
  gap: 6px;
}

.ntn-scope-btn {
  min-height: 36px;
  padding: 6px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
}

.ntn-scope-btn.is-active {
  border-color: var(--color-accent-primary);
  background: var(--color-accent-primary);
  color: var(--color-accent-on, #fff);
}

.ntn-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.ntn-field select,
.ntn-field textarea,
.ntn-edit-textarea {
  padding: 8px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font: inherit;
  font-size: var(--text-sm);
}

.ntn-hint,
.ntn-empty {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.ntn-form-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
}

.ntn-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ntn-group-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.ntn-group-title {
  margin: 0;
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--color-text-primary);
}

.ntn-count {
  font-weight: 500;
  color: var(--color-text-secondary);
}

.ntn-filter-select {
  min-height: 32px;
  padding: 4px 8px;
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: var(--text-xs);
}

.ntn-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.ntn-item {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.ntn-item.is-personal {
  border-left: 3px solid var(--color-accent-primary);
}

.ntn-item.is-archived {
  opacity: 0.72;
}

.ntn-text {
  margin: 0;
  font-size: var(--text-sm);
  line-height: 1.4;
  color: var(--color-text-primary);
  white-space: pre-wrap;
}

.ntn-meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.ntn-meta {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.ntn-item-actions {
  display: flex;
  gap: 10px;
}

.ntn-link-btn {
  padding: 2px 0;
  border: none;
  background: transparent;
  color: var(--color-accent-primary);
  font-size: var(--text-xs);
  font-weight: 600;
  cursor: pointer;
}

.ntn-archived-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-top: 4px;
}

.ntn-archived-list {
  margin-top: 2px;
}
</style>
