<template>
  <div class="family-view">
    <div class="family-view-heading">
      <div>
        <h2>Familienmitglieder</h2>
        <p>Verwalte die Personen deiner Familie und ihre Rezeptvorlieben.</p>
      </div>
      <div v-if="!familyLoading && familyMembers.length > 0" class="family-overview-summary">
        <span class="tabular-nums">
          {{ familyMembers.length }}
          {{ familyMembers.length === 1 ? 'Person' : 'Personen' }}
        </span>
        <span v-if="loadedPreferenceSummary.totalMarked > 0" class="tabular-nums">
          · ♥ {{ loadedPreferenceSummary.likes }} · ✕ {{ loadedPreferenceSummary.dislikes }}
        </span>
      </div>
    </div>

    <p v-if="familyError" class="family-message family-error" role="alert">
      {{ familyError }}
    </p>
    <p v-if="familySuccess" class="family-message family-success" role="status">
      {{ familySuccess }}
    </p>

    <form class="family-add-form" @submit.prevent="emit('add-member')">
      <label for="new-family-member-name">Neues Familienmitglied</label>
      <div class="family-form-row">
        <input
          id="new-family-member-name"
          :value="newFamilyMemberName"
          type="text"
          autocomplete="off"
          required
          placeholder="Name eingeben"
          :disabled="familyBusy"
          @input="onNewNameInput"
        />
        <button type="submit" :disabled="familyBusy || !newFamilyMemberName.trim()">
          Hinzufügen
        </button>
      </div>
    </form>

    <div v-if="familyLoading" class="family-empty-state">
      Familienmitglieder werden geladen ...
    </div>

    <div
      v-else-if="familyMembers.length === 0"
      class="family-empty-state"
    >
      <p>Noch keine Familienmitglieder angelegt.</p>
      <p>Füge oben die erste Person hinzu.</p>
    </div>

    <div v-else class="family-member-list">
      <article
        v-for="member in familyMembers"
        :key="member.id"
        class="family-member-card"
      >
        <form
          v-if="editingFamilyMemberId === member.id"
          class="family-edit-form"
          @submit.prevent="emit('save-edit')"
        >
          <label :for="'family-member-edit-' + member.id">Name bearbeiten</label>
          <input
            :id="'family-member-edit-' + member.id"
            :value="editingFamilyMemberName"
            type="text"
            required
            :disabled="familyBusy"
            @input="onEditNameInput"
          />
          <div class="family-member-actions">
            <button type="submit" :disabled="familyBusy || !editingFamilyMemberName.trim()">
              Speichern
            </button>
            <button
              type="button"
              class="family-secondary-btn"
              :disabled="familyBusy"
              @click="emit('cancel-edit')"
            >
              Abbrechen
            </button>
          </div>
        </form>

        <template v-else>
          <div class="family-member-info">
            <h3>{{ member.name }}</h3>
            <p
              v-if="preferenceCounts(member.id)"
              class="family-member-pref-summary"
            >
              ♥ {{ preferenceCounts(member.id)?.likes ?? 0 }}
              · ✕ {{ preferenceCounts(member.id)?.dislikes ?? 0 }}
            </p>
          </div>
          <div class="family-member-actions">
            <button
              type="button"
              class="family-secondary-btn"
              :aria-expanded="expandedPreferencesMemberId === member.id"
              :disabled="familyBusy"
              @click="emit('toggle-preferences', member.id)"
            >
              {{ expandedPreferencesMemberId === member.id ? 'Vorlieben schließen' : 'Vorlieben verwalten' }}
            </button>
            <button
              type="button"
              class="family-secondary-btn"
              :disabled="familyBusy"
              @click="emit('start-edit', member)"
            >
              Umbenennen
            </button>
            <button
              type="button"
              class="family-delete-btn"
              :disabled="familyBusy"
              @click="emit('request-delete', member.id)"
            >
              Löschen
            </button>
          </div>
        </template>

        <div
          v-if="expandedPreferencesMemberId === member.id"
          class="family-preferences-panel"
        >
          <div class="family-preferences-toolbar">
            <input
              :value="preferencesSearch"
              type="text"
              class="family-preferences-search"
              placeholder="Rezepte filtern..."
              :aria-label="'Vorlieben für ' + member.name + ' filtern'"
              @input="onPreferencesSearchInput"
            />
          </div>

          <p
            v-if="preferencesLoadingId === member.id"
            class="family-preferences-status"
          >
            Vorlieben werden geladen ...
          </p>

          <p
            v-else-if="recipes.length === 0"
            class="family-preferences-status"
          >
            Noch keine Rezepte vorhanden.
          </p>

          <p
            v-else-if="preferenceRecipes.length === 0"
            class="family-preferences-status"
          >
            Keine Rezepte passen zum Suchbegriff.
          </p>

          <div v-else class="family-preferences-list">
            <div
              v-for="recipe in preferenceRecipes"
              :key="recipe.id"
              class="recipe-preference-person"
            >
              <div class="family-pref-recipe-title">
                <strong>{{ recipe.name }}</strong>
                <small v-if="categoryLabelForCard(recipe.category)">
                  {{ categoryLabelForCard(recipe.category) }}
                </small>
              </div>

              <div class="recipe-preference-choices">
                <button
                  type="button"
                  :class="{
                    'preference-active preference-likes':
                      preferencesByMember[member.id]?.[recipe.id] === 'likes'
                  }"
                  :aria-pressed="
                    preferencesByMember[member.id]?.[recipe.id] === 'likes'
                  "
                  :disabled="preferencesBusyKey !== null"
                  @click="emit('set-preference', member.id, recipe.id, 'likes')"
                >
                  ♥ Mag ich
                </button>

                <button
                  type="button"
                  :class="{
                    'preference-active preference-neutral':
                      !preferencesByMember[member.id]?.[recipe.id]
                  }"
                  :aria-pressed="
                    !preferencesByMember[member.id]?.[recipe.id]
                  "
                  :disabled="preferencesBusyKey !== null"
                  @click="emit('set-preference', member.id, recipe.id, null)"
                >
                  Neutral
                </button>

                <button
                  type="button"
                  :class="{
                    'preference-active preference-dislikes':
                      preferencesByMember[member.id]?.[recipe.id] === 'dislikes'
                  }"
                  :aria-pressed="
                    preferencesByMember[member.id]?.[recipe.id] === 'dislikes'
                  "
                  :disabled="preferencesBusyKey !== null"
                  @click="emit('set-preference', member.id, recipe.id, 'dislikes')"
                >
                  ✕ Mag ich nicht
                </button>
              </div>
            </div>
          </div>
        </div>

        <div
          v-if="familyMemberToDelete === member.id"
          class="family-delete-confirm"
        >
          <p>
            Familienmitglied „{{ member.name }}“ wirklich löschen?
            Die gespeicherten Rezeptvorlieben dieser Person werden ebenfalls entfernt.
          </p>
          <div class="family-member-actions">
            <button
              type="button"
              class="family-delete-btn"
              :disabled="familyBusy"
              @click="emit('confirm-delete', member)"
            >
              Ja, löschen
            </button>
            <button
              type="button"
              class="family-secondary-btn"
              :disabled="familyBusy"
              @click="emit('cancel-delete')"
            >
              Abbrechen
            </button>
          </div>
        </div>
      </article>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { FamilyMember } from '../services/family-repository';
import type { Recipe } from '../services/recipe-repository';

type RecipePreferenceChoice = 'likes' | 'dislikes' | null;

const props = defineProps<{
  familyMembers: ReadonlyArray<FamilyMember>;
  recipes: ReadonlyArray<Recipe>;
  preferenceRecipes: ReadonlyArray<Recipe>;
  familyLoading: boolean;
  familyBusy: boolean;
  familyError: string | null;
  familySuccess: string | null;
  newFamilyMemberName: string;
  editingFamilyMemberId: string | null;
  editingFamilyMemberName: string;
  familyMemberToDelete: string | null;
  expandedPreferencesMemberId: string | null;
  preferencesSearch: string;
  preferencesByMember: Record<string, Record<string, RecipePreferenceChoice>>;
  preferencesLoadingId: string | null;
  preferencesBusyKey: string | null;
  preferenceCounts: (memberId: string) => { likes: number; dislikes: number } | null;
  categoryLabelForCard: (category: string | null | undefined) => string | null;
}>();

const emit = defineEmits<{
  (e: 'update:newFamilyMemberName', value: string): void;
  (e: 'update:editingFamilyMemberName', value: string): void;
  (e: 'update:preferencesSearch', value: string): void;
  (e: 'add-member'): void;
  (e: 'start-edit', member: FamilyMember): void;
  (e: 'cancel-edit'): void;
  (e: 'save-edit'): void;
  (e: 'request-delete', memberId: string): void;
  (e: 'cancel-delete'): void;
  (e: 'confirm-delete', member: FamilyMember): void;
  (e: 'toggle-preferences', memberId: string): void;
  (e: 'set-preference', memberId: string, recipeId: string, preference: RecipePreferenceChoice): void;
}>();

const loadedPreferenceSummary = computed(() => {
  let likes = 0;
  let dislikes = 0;
  for (const member of props.familyMembers) {
    const counts = props.preferenceCounts(member.id);
    if (!counts) continue;
    likes += counts.likes;
    dislikes += counts.dislikes;
  }
  return {
    likes,
    dislikes,
    totalMarked: likes + dislikes,
  };
});

function onNewNameInput(event: Event): void {
  emit('update:newFamilyMemberName', (event.target as HTMLInputElement).value);
}

function onEditNameInput(event: Event): void {
  emit('update:editingFamilyMemberName', (event.target as HTMLInputElement).value);
}

function onPreferencesSearchInput(event: Event): void {
  emit('update:preferencesSearch', (event.target as HTMLInputElement).value);
}
</script>

<style scoped>
.family-view {
  max-width: 860px;
  margin: 0 auto;
  padding: var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.family-view-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
  margin-bottom: var(--space-5);
}

.family-view-heading h2 {
  margin: 0 0 6px;
  font-size: var(--text-xl);
}

.family-view-heading p {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.family-overview-summary {
  padding: 5px 12px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 700;
}

.family-add-form,
.family-edit-form {
  display: grid;
  gap: var(--space-2);
}

.family-add-form {
  margin-bottom: var(--space-5);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-secondary);
}

.family-add-form label,
.family-edit-form label {
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.family-form-row {
  display: flex;
  gap: var(--space-2);
}

.family-form-row input,
.family-edit-form input {
  width: 100%;
  min-width: 0;
  min-height: var(--touch-min);
  padding: 10px 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.family-form-row button,
.family-member-actions button {
  min-height: var(--touch-min);
  padding: 10px 16px;
  border-radius: var(--radius-sm);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
  font-size: 0.92rem;
  font-weight: 600;
}

.family-member-actions .family-secondary-btn {
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.family-member-actions .family-secondary-btn:hover:not(:disabled) {
  background: var(--color-bg-secondary);
}

.family-member-actions .family-delete-btn {
  border: 1px solid var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger);
}

.family-member-list {
  display: grid;
  gap: var(--space-3);
}

.family-member-card {
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.family-member-info {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.family-member-info h3 {
  font-size: 1.15rem;
}

.family-member-pref-summary {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.family-member-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-3);
}

.family-preferences-panel {
  margin-top: var(--space-4);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-border-subtle);
  display: grid;
  gap: var(--space-3);
}

.family-preferences-search {
  width: 100%;
  min-height: var(--touch-min);
  padding: 9px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.family-preferences-status {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.family-preferences-list {
  display: grid;
  max-height: 360px;
  overflow-y: auto;
  padding-right: 4px;
}

.family-pref-recipe-title {
  display: grid;
  gap: 2px;
}

.family-pref-recipe-title small {
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

.family-delete-confirm {
  margin-top: var(--space-4);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-sm);
  background: var(--color-danger-soft);
  color: var(--color-danger);
}

.family-delete-confirm p {
  line-height: var(--leading-normal);
}

.family-message {
  margin: 0 0 var(--space-4);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
}

.family-error {
  border: 1px solid var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger);
}

.family-success {
  border: 1px solid var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-primary-text);
}

@media (max-width: 600px) {
  .family-view {
    padding: var(--space-4);
  }

  .family-form-row {
    flex-direction: column;
  }

  .family-form-row button {
    width: 100%;
  }
}
</style>
