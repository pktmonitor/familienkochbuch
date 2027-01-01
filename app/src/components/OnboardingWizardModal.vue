<template>
  <div
    class="onboarding-overlay"
    role="dialog"
    aria-modal="true"
    aria-labelledby="onboarding-title"
  >
    <div class="onboarding-shell">
      <header class="onboarding-header">
        <div class="onboarding-progress-meta">
          <span class="onboarding-kicker">Einrichtungsassistent</span>
          <span class="onboarding-step-label tabular-nums">
            Schritt {{ stepIndex + 1 }} von {{ totalSteps }}
          </span>
        </div>
        <div class="onboarding-progress-track" aria-hidden="true">
          <div
            class="onboarding-progress-fill"
            :style="{ width: progressPercent + '%' }"
          />
        </div>
      </header>

      <div class="onboarding-body">
        <p v-if="errorMessage" class="onboarding-alert is-error" role="alert">
          {{ errorMessage }}
        </p>

        <!-- Schritt 1: Willkommen & Startwahl -->
        <section v-if="currentStep === 'welcome'" class="onboarding-step">
          <h2 id="onboarding-title">Willkommen im Familienkochbuch</h2>
          <p class="onboarding-lead">
            Eure Rezepte, Wochenpläne, Vorräte und Einkaufslisten bleiben privat und offline auf
            euren Geräten — ohne Cloud, ohne Konto und jederzeit später anpassbar.
          </p>

          <div class="onboarding-choice-grid">
            <button
              type="button"
              class="onboarding-choice-btn is-primary"
              :disabled="busy"
              data-testid="onboarding-choice-demo"
              @click="selectStartMode('demo')"
            >
              <strong>Mit 6 Beispielrezepten ausprobieren</strong>
              <span>Türkisch, Italienisch, Deutsch, Griechisch, Mexikanisch &amp; Spanisch — lokal &amp; jederzeit entfernbar.</span>
            </button>

            <button
              type="button"
              class="onboarding-choice-btn"
              :disabled="busy"
              data-testid="onboarding-choice-own"
              @click="selectStartMode('own')"
            >
              <strong>Direkt mit eigenen Rezepten starten</strong>
              <span>Haushalt kurz einrichten und anschließend das erste eigene Rezept anlegen.</span>
            </button>

            <button
              type="button"
              class="onboarding-choice-btn"
              :disabled="busy"
              data-testid="onboarding-choice-import"
              @click="selectStartMode('import')"
            >
              <strong>Vorhandene Rezeptsammlung importieren</strong>
              <span>Backup (.kochbuch) oder andere Formate wie Mealie, Tandoor, Paprika &amp; JSON-LD öffnen.</span>
            </button>

            <button
              type="button"
              class="onboarding-choice-btn is-subtle"
              :disabled="busy"
              data-testid="onboarding-choice-later"
              @click="skipAll"
            >
              <strong>Erst später einrichten</strong>
              <span>Sofort in die App starten und den Assistenten bei Bedarf unter „Mehr“ öffnen.</span>
            </button>
          </div>
        </section>

        <!-- Schritt 2: Haushalt / Familiengruppe -->
        <section v-else-if="currentStep === 'household'" class="onboarding-step">
          <h2 id="onboarding-title">Wie heißt euer Haushalt?</h2>
          <p class="onboarding-lead">
            Optionaler Name für eure Familiengruppe (z. B. „Familie Meyer“ oder „WG Küche“).
            Es wird dabei keine Internetverbindung aufgebaut.
          </p>

          <label class="onboarding-field">
            <span>Haushalts- oder Gruppenname</span>
            <input
              v-model="householdName"
              type="text"
              maxlength="80"
              placeholder="z. B. Familie Schmidt"
              autocomplete="off"
              @keydown.enter.prevent="saveHouseholdAndNext"
            />
          </label>
        </section>

        <!-- Schritt 3: Familienmitglieder -->
        <section v-else-if="currentStep === 'family'" class="onboarding-step">
          <h2 id="onboarding-title">Familienmitglieder anlegen</h2>
          <p class="onboarding-lead">
            So kann der Wochenplan-Shuffle persönliche Vorlieben berücksichtigen.
            Du kannst Personen jederzeit ergänzen oder ändern.
          </p>

          <div class="onboarding-inline-form">
            <input
              v-model="newMemberName"
              type="text"
              maxlength="60"
              placeholder="Name hinzufügen (z. B. Anna)"
              aria-label="Name des Familienmitglieds"
              @keydown.enter.prevent="addMember"
            />
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busy || !newMemberName.trim()"
              @click="addMember"
            >
              Hinzufügen
            </button>
          </div>

          <ul v-if="members.length > 0" class="onboarding-chip-list">
            <li v-for="member in members" :key="member.id" class="onboarding-chip">
              <span>{{ member.name }}</span>
              <button
                type="button"
                class="onboarding-chip-remove"
                :aria-label="member.name + ' entfernen'"
                :disabled="busy"
                @click="removeMember(member.id)"
              >
                ×
              </button>
            </li>
          </ul>
          <p v-else class="onboarding-hint">Noch keine Personen angelegt — du kannst diesen Schritt überspringen.</p>
        </section>

        <!-- Schritt 4: Mahlzeiten -->
        <section v-else-if="currentStep === 'meals'" class="onboarding-step">
          <h2 id="onboarding-title">Welche Mahlzeiten plant ihr?</h2>
          <p class="onboarding-lead">
            Wähle aus, welche Mahlzeiten in eurer Wochenplanung standardmäßig erscheinen sollen.
          </p>

          <div v-if="mealTypes.length > 0" class="onboarding-toggle-list">
            <button
              v-for="meal in mealTypes"
              :key="meal.id"
              type="button"
              class="onboarding-toggle-card"
              :class="{ 'is-active': meal.is_active }"
              :aria-pressed="meal.is_active"
              :disabled="busy"
              @click="toggleMealType(meal)"
            >
              <span>{{ meal.name }}</span>
              <span class="onboarding-toggle-state">{{ meal.is_active ? 'Aktiv' : 'Aus' }}</span>
            </button>
          </div>
          <p v-else class="onboarding-hint">Standard-Mahlzeiten werden automatisch beim Start bereitgestellt.</p>
        </section>

        <!-- Schritt 5: Kategorien -->
        <section v-else-if="currentStep === 'categories'" class="onboarding-step">
          <h2 id="onboarding-title">Eigene Kategorien prüfen</h2>
          <p class="onboarding-lead">
            Die Standard-Kategorien sind bereits bereit. Auf Wunsch kannst du direkt eigene
            Kategorien ergänzen (z. B. „Türkisch“, „Schnell“ oder „Backen“).
          </p>

          <div class="onboarding-inline-form">
            <input
              v-model="newCategoryName"
              type="text"
              maxlength="40"
              placeholder="Eigene Kategorie (z. B. Türkisch)"
              aria-label="Name der neuen Kategorie"
              @keydown.enter.prevent="addCategory"
            />
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busy || !newCategoryName.trim()"
              @click="addCategory"
            >
              Anlegen
            </button>
          </div>

          <div class="onboarding-tag-wrap">
            <span
              v-for="cat in categories"
              :key="cat.id"
              class="onboarding-tag"
            >
              {{ cat.name }}
            </span>
          </div>
        </section>

        <!-- Schritt 6: Optionale 6 Beispielrezepte -->
        <section v-else-if="currentStep === 'demo'" class="onboarding-step">
          <h2 id="onboarding-title">Mit 6 Beispielrezepten starten?</h2>
          <p class="onboarding-lead">
            Alle 6 Gerichte sind selbst verfasst, komplett offline verfügbar und intern als
            Beispieldaten markiert. Du kannst sie später mit einem Klick wieder entfernen —
            eigene Rezepte bleiben dabei immer geschützt.
          </p>

          <ul class="onboarding-demo-list">
            <li v-for="recipe in demoRecipes" :key="recipe.id" class="onboarding-demo-item">
              <div>
                <strong>{{ recipe.name }}</strong>
                <span class="onboarding-demo-meta">
                  {{ recipe.cuisine }} · {{ recipe.category }} · {{ recipe.default_servings }} Port. ·
                  {{ recipe.preparation_minutes + recipe.cooking_minutes }} Min.
                </span>
              </div>
            </li>
          </ul>

          <div class="onboarding-demo-action">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busy || demoAlreadyLoaded"
              data-testid="onboarding-load-demo-btn"
              @click="handleLoadDemoRecipes"
            >
              {{
                demoAlreadyLoaded
                  ? '6 Beispielrezepte sind geladen ✓'
                  : busy
                    ? 'Lade Beispielrezepte …'
                    : 'Mit 6 Beispielrezepten ausprobieren'
              }}
            </button>
          </div>
        </section>

        <!-- Schritt 7: Individuelle Vorlieben -->
        <section v-else-if="currentStep === 'preferences'" class="onboarding-step">
          <h2 id="onboarding-title">Vorlieben festlegen</h2>
          <p class="onboarding-lead">
            Optional: Markiere für eure Familienmitglieder, was besonders gut ankommt oder beim
            Shuffle übersprungen werden soll.
          </p>

          <div v-if="members.length > 0 && preferenceRecipes.length > 0" class="onboarding-pref-list">
            <div class="onboarding-member-tabs" role="tablist" aria-label="Familienmitglied wählen">
              <button
                v-for="member in members"
                :key="member.id"
                type="button"
                role="tab"
                class="onboarding-member-tab"
                :class="{ 'is-active': selectedMemberId === member.id }"
                :aria-selected="selectedMemberId === member.id"
                @click="selectedMemberId = member.id"
              >
                {{ member.name }}
              </button>
            </div>

            <div
              v-for="recipe in preferenceRecipes"
              :key="recipe.id"
              class="onboarding-pref-row"
            >
              <span class="onboarding-pref-recipe">{{ recipe.name }}</span>
              <div class="onboarding-pref-buttons">
                <button
                  type="button"
                  class="onboarding-pref-btn"
                  :class="{ 'is-like': getPref(selectedMemberId, recipe.id) === 'likes' }"
                  @click="setPref(selectedMemberId, recipe.id, 'likes')"
                >
                  Mag ich
                </button>
                <button
                  type="button"
                  class="onboarding-pref-btn"
                  :class="{ 'is-neutral': getPref(selectedMemberId, recipe.id) === null }"
                  @click="setPref(selectedMemberId, recipe.id, null)"
                >
                  Neutral
                </button>
                <button
                  type="button"
                  class="onboarding-pref-btn"
                  :class="{ 'is-dislike': getPref(selectedMemberId, recipe.id) === 'dislikes' }"
                  @click="setPref(selectedMemberId, recipe.id, 'dislikes')"
                >
                  Nicht
                </button>
              </div>
            </div>
          </div>
          <p v-else class="onboarding-hint">
            Vorlieben lassen sich später jederzeit in „Familie &amp; Vorlieben“ oder direkt am Rezept festlegen.
          </p>
        </section>
      </div>

      <footer class="onboarding-footer">
        <button
          v-if="stepIndex > 0"
          type="button"
          class="btn btn-secondary"
          :disabled="busy"
          @click="goBack"
        >
          Zurück
        </button>
        <button
          v-else
          type="button"
          class="btn btn-secondary"
          :disabled="busy"
          @click="skipAll"
        >
          Überspringen
        </button>

        <div class="onboarding-footer-right">
          <button
            v-if="currentStep !== 'welcome' && stepIndex < totalSteps - 1"
            type="button"
            class="btn btn-ghost"
            :disabled="busy"
            @click="goNext"
          >
            Überspringen
          </button>

          <button
            v-if="currentStep === 'household'"
            type="button"
            class="btn btn-primary"
            :disabled="busy"
            @click="saveHouseholdAndNext"
          >
            Weiter
          </button>
          <button
            v-else-if="currentStep !== 'welcome' && stepIndex < totalSteps - 1"
            type="button"
            class="btn btn-primary"
            :disabled="busy"
            @click="goNext"
          >
            Weiter
          </button>
          <button
            v-else-if="stepIndex === totalSteps - 1"
            type="button"
            class="btn btn-primary"
            :disabled="busy"
            data-testid="onboarding-finish-btn"
            @click="finishWizard"
          >
            Fertig &amp; starten
          </button>
        </div>
      </footer>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  DEMO_RECIPES,
  DemoOnboardingService,
  type OnboardingStartMode,
} from '../services/demo-onboarding-service';
import {
  FamilyRepository,
  type FamilyMember,
  type RecipePreference,
} from '../services/family-repository';
import { MealConfigRepository } from '../services/meal-config-repository';
import type { MealTypeWithSlots } from '../services/meal-config-types';
import { RecipeCategoryRepository } from '../services/recipe-category-repository';
import type { RecipeCategoryRecord } from '../services/recipe-category-types';
import { RecipeRepository, type Recipe } from '../services/recipe-repository';

type WizardStep =
  | 'welcome'
  | 'household'
  | 'family'
  | 'meals'
  | 'categories'
  | 'demo'
  | 'preferences';

const emit = defineEmits<{
  (e: 'completed', payload: { mode: OnboardingStartMode; demoLoaded: boolean }): void;
  (e: 'skipped'): void;
  (e: 'open-import'): void;
  (e: 'open-new-recipe'): void;
}>();

const onboardingService = new DemoOnboardingService();
const familyRepo = new FamilyRepository();
const mealConfigRepo = new MealConfigRepository();
const categoryRepo = new RecipeCategoryRepository();
const recipeRepo = new RecipeRepository();

const steps = computed<WizardStep[]>(() => {
  const list: WizardStep[] = ['welcome', 'household', 'family', 'meals', 'categories', 'demo'];
  if (members.value.length > 0 && preferenceRecipes.value.length > 0) {
    list.push('preferences');
  }
  return list;
});

const stepIndex = ref(0);
const totalSteps = computed(() => steps.value.length);
const currentStep = computed<WizardStep>(() => steps.value[stepIndex.value] ?? 'welcome');
const progressPercent = computed(() =>
  Math.round(((stepIndex.value + 1) / Math.max(totalSteps.value, 1)) * 100),
);

const busy = ref(false);
const errorMessage = ref('');
const selectedMode = ref<OnboardingStartMode>('own');
const householdName = ref('');
const newMemberName = ref('');
const newCategoryName = ref('');
const members = ref<FamilyMember[]>([]);
const mealTypes = ref<MealTypeWithSlots[]>([]);
const categories = ref<RecipeCategoryRecord[]>([]);
const preferenceRecipes = ref<Recipe[]>([]);
const demoAlreadyLoaded = ref(false);
const demoRecipes = DEMO_RECIPES;
const selectedMemberId = ref('');
const preferenceMap = ref<Record<string, RecipePreference | null>>({});

function prefKey(memberId: string, recipeId: string): string {
  return `${memberId}::${recipeId}`;
}

function getPref(memberId: string, recipeId: string): RecipePreference | null {
  return preferenceMap.value[prefKey(memberId, recipeId)] ?? null;
}

async function refreshContext(): Promise<void> {
  const [state, memberList, mealList, catList, recipeList, demoCount] = await Promise.all([
    onboardingService.getOnboardingState(),
    familyRepo.getAll(),
    mealConfigRepo.listMealTypesWithSlots({ includeArchived: false, activeOnly: false }),
    categoryRepo.listCategories({ includeArchived: false }),
    recipeRepo.getAll(),
    onboardingService.countDemoRecipes(),
  ]);
  householdName.value = state.householdName;
  members.value = memberList;
  mealTypes.value = mealList;
  categories.value = catList;
  preferenceRecipes.value = recipeList.slice(0, 6);
  demoAlreadyLoaded.value = demoCount > 0;
  if (!selectedMemberId.value && memberList.length > 0) {
    selectedMemberId.value = memberList[0].id;
  }

  const nextMap: Record<string, RecipePreference | null> = {};
  for (const member of memberList) {
    const prefs = await familyRepo.getPreferencesForMember(member.id);
    for (const pref of prefs) {
      nextMap[prefKey(pref.member_id, pref.recipe_id)] = pref.preference;
    }
  }
  preferenceMap.value = nextMap;
}

onMounted(() => {
  void refreshContext().catch(() => {
    errorMessage.value = 'Die vorhandenen Einstellungen konnten nicht geladen werden.';
  });
});

async function selectStartMode(mode: OnboardingStartMode): Promise<void> {
  errorMessage.value = '';
  selectedMode.value = mode;
  if (mode === 'import') {
    await onboardingService.saveOnboardingState({
      completed: true,
      skipped: false,
      mode: 'import',
    });
    emit('open-import');
    return;
  }
  if (mode === 'demo') {
    await handleLoadDemoRecipes();
  }
  goNext();
}

async function saveHouseholdAndNext(): Promise<void> {
  errorMessage.value = '';
  busy.value = true;
  try {
    await onboardingService.updateHouseholdName(householdName.value);
    goNext();
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : 'Name konnte nicht gespeichert werden.';
  } finally {
    busy.value = false;
  }
}

async function addMember(): Promise<void> {
  const name = newMemberName.value.trim();
  if (!name) return;
  errorMessage.value = '';
  busy.value = true;
  try {
    const id = await familyRepo.create(name);
    newMemberName.value = '';
    members.value = await familyRepo.getAll();
    if (!selectedMemberId.value) {
      selectedMemberId.value = id;
    }
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : 'Mitglied konnte nicht angelegt werden.';
  } finally {
    busy.value = false;
  }
}

async function removeMember(id: string): Promise<void> {
  errorMessage.value = '';
  busy.value = true;
  try {
    await familyRepo.delete(id);
    members.value = await familyRepo.getAll();
    if (selectedMemberId.value === id) {
      selectedMemberId.value = members.value[0]?.id ?? '';
    }
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : 'Mitglied konnte nicht entfernt werden.';
  } finally {
    busy.value = false;
  }
}

async function toggleMealType(meal: MealTypeWithSlots): Promise<void> {
  errorMessage.value = '';
  busy.value = true;
  try {
    await mealConfigRepo.setMealTypeActive(meal.id, !meal.is_active);
    mealTypes.value = await mealConfigRepo.listMealTypesWithSlots({
      includeArchived: false,
      activeOnly: false,
    });
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : 'Mahlzeit konnte nicht geändert werden.';
  } finally {
    busy.value = false;
  }
}

async function addCategory(): Promise<void> {
  const name = newCategoryName.value.trim();
  if (!name) return;
  errorMessage.value = '';
  busy.value = true;
  try {
    await categoryRepo.createCategory({ name, color: 'sage', icon: 'utensils' });
    newCategoryName.value = '';
    categories.value = await categoryRepo.listCategories({ includeArchived: false });
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : 'Kategorie konnte nicht angelegt werden.';
  } finally {
    busy.value = false;
  }
}

async function handleLoadDemoRecipes(): Promise<void> {
  errorMessage.value = '';
  busy.value = true;
  try {
    await onboardingService.loadDemoRecipes();
    demoAlreadyLoaded.value = true;
    selectedMode.value = 'demo';
    preferenceRecipes.value = (await recipeRepo.getAll()).slice(0, 6);
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Beispielrezepte konnten nicht geladen werden.';
  } finally {
    busy.value = false;
  }
}

async function setPref(
  memberId: string,
  recipeId: string,
  pref: RecipePreference | null,
): Promise<void> {
  if (!memberId) return;
  errorMessage.value = '';
  try {
    await familyRepo.setPreference(memberId, recipeId, pref);
    preferenceMap.value = {
      ...preferenceMap.value,
      [prefKey(memberId, recipeId)]: pref,
    };
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : 'Vorliebe konnte nicht gespeichert werden.';
  }
}

function goNext(): void {
  errorMessage.value = '';
  if (stepIndex.value < totalSteps.value - 1) {
    stepIndex.value += 1;
  }
}

function goBack(): void {
  errorMessage.value = '';
  if (stepIndex.value > 0) {
    stepIndex.value -= 1;
  }
}

async function skipAll(): Promise<void> {
  errorMessage.value = '';
  busy.value = true;
  try {
    await onboardingService.saveOnboardingState({
      completed: false,
      skipped: true,
      mode: 'later',
    });
    emit('skipped');
  } finally {
    busy.value = false;
  }
}

async function finishWizard(): Promise<void> {
  errorMessage.value = '';
  busy.value = true;
  try {
    await onboardingService.saveOnboardingState({
      completed: true,
      skipped: false,
      mode: selectedMode.value,
      householdName: householdName.value,
      demoLoaded: demoAlreadyLoaded.value,
    });
    if (selectedMode.value === 'own' && !demoAlreadyLoaded.value) {
      emit('open-new-recipe');
    } else {
      emit('completed', {
        mode: selectedMode.value,
        demoLoaded: demoAlreadyLoaded.value,
      });
    }
  } finally {
    busy.value = false;
  }
}
</script>

<style scoped>
.onboarding-overlay {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-4);
  background: rgba(20, 26, 22, 0.56);
  backdrop-filter: blur(4px);
}

.onboarding-shell {
  display: flex;
  flex-direction: column;
  width: min(100%, 640px);
  max-height: min(92vh, 780px);
  border-radius: var(--radius-xl, 20px);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  color: var(--color-text);
  box-shadow: var(--shadow-elevated);
  overflow: hidden;
}

.onboarding-header {
  padding: var(--space-4) var(--space-5) var(--space-3);
  border-bottom: 1px solid var(--color-border);
}

.onboarding-progress-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
  font-size: 0.85rem;
  color: var(--color-text-muted);
}

.onboarding-kicker {
  font-weight: 600;
  color: var(--color-primary);
}

.onboarding-progress-track {
  height: 6px;
  border-radius: 999px;
  background: var(--color-bg-subtle, rgba(0, 0, 0, 0.08));
  overflow: hidden;
}

.onboarding-progress-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--color-primary);
  transition: width 220ms ease;
}

.onboarding-body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: var(--space-5);
}

.onboarding-step h2 {
  margin: 0 0 var(--space-2);
  font-size: clamp(1.35rem, 2.8vw, 1.7rem);
  line-height: 1.25;
}

.onboarding-lead {
  margin: 0 0 var(--space-4);
  color: var(--color-text-muted);
  line-height: 1.5;
}

.onboarding-alert {
  margin: 0 0 var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  font-size: 0.92rem;
}

.onboarding-alert.is-error {
  border: 1px solid var(--color-danger, #b42318);
  color: var(--color-danger, #b42318);
  background: rgba(180, 35, 24, 0.08);
}

.onboarding-choice-grid {
  display: grid;
  gap: var(--space-3);
}

.onboarding-choice-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
  width: 100%;
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  color: var(--color-text);
  text-align: left;
  cursor: pointer;
  transition: border-color 140ms ease, transform 120ms ease;
}

.onboarding-choice-btn:hover:not(:disabled) {
  border-color: var(--color-primary);
}

.onboarding-choice-btn.is-primary {
  border-color: var(--color-primary);
  background: var(--color-primary-soft, rgba(45, 92, 68, 0.08));
}

.onboarding-choice-btn.is-subtle {
  background: transparent;
}

.onboarding-choice-btn strong {
  font-size: 1rem;
}

.onboarding-choice-btn span {
  font-size: 0.88rem;
  color: var(--color-text-muted);
  line-height: 1.4;
}

.onboarding-field {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.onboarding-field span {
  font-weight: 600;
  font-size: 0.95rem;
}

.onboarding-field input,
.onboarding-inline-form input {
  width: 100%;
  min-height: 44px;
  padding: 10px 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  color: var(--color-text);
  font-size: 1rem;
}

.onboarding-inline-form {
  display: flex;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}

.onboarding-chip-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding: 0;
  margin: 0;
  list-style: none;
}

.onboarding-chip {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  background: var(--color-bg-subtle, rgba(0, 0, 0, 0.04));
  font-weight: 500;
}

.onboarding-chip-remove {
  border: 0;
  background: transparent;
  color: var(--color-text-muted);
  font-size: 1.1rem;
  line-height: 1;
  cursor: pointer;
}

.onboarding-toggle-list {
  display: grid;
  gap: var(--space-2);
}

.onboarding-toggle-card {
  display: flex;
  justify-content: space-between;
  align-items: center;
  min-height: 48px;
  padding: 12px 16px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  color: var(--color-text);
  font-size: 1rem;
  cursor: pointer;
}

.onboarding-toggle-card.is-active {
  border-color: var(--color-primary);
  background: var(--color-primary-soft, rgba(45, 92, 68, 0.08));
}

.onboarding-toggle-state {
  font-size: 0.85rem;
  font-weight: 600;
  color: var(--color-text-muted);
}

.onboarding-toggle-card.is-active .onboarding-toggle-state {
  color: var(--color-primary);
}

.onboarding-tag-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.onboarding-tag {
  padding: 6px 12px;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  font-size: 0.9rem;
}

.onboarding-demo-list {
  display: grid;
  gap: 8px;
  padding: 0;
  margin: 0 0 var(--space-4);
  list-style: none;
}

.onboarding-demo-item {
  padding: 10px 14px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-subtle, rgba(0, 0, 0, 0.02));
}

.onboarding-demo-item strong {
  display: block;
  font-size: 0.96rem;
}

.onboarding-demo-meta {
  font-size: 0.84rem;
  color: var(--color-text-muted);
}

.onboarding-demo-action {
  display: flex;
  justify-content: flex-start;
}

.onboarding-member-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: var(--space-3);
}

.onboarding-member-tab {
  min-height: 36px;
  padding: 6px 14px;
  border-radius: 999px;
  border: 1px solid var(--color-border);
  background: transparent;
  color: var(--color-text);
  cursor: pointer;
}

.onboarding-member-tab.is-active {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: #ffffff;
}

.onboarding-pref-list {
  display: grid;
  gap: 10px;
}

.onboarding-pref-row {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
}

.onboarding-pref-recipe {
  font-weight: 500;
  font-size: 0.94rem;
}

.onboarding-pref-buttons {
  display: flex;
  gap: 6px;
}

.onboarding-pref-btn {
  min-height: 34px;
  padding: 4px 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: transparent;
  color: var(--color-text);
  font-size: 0.82rem;
  cursor: pointer;
}

.onboarding-pref-btn.is-like {
  border-color: var(--color-primary);
  background: var(--color-primary-soft, rgba(45, 92, 68, 0.14));
  color: var(--color-primary);
  font-weight: 600;
}

.onboarding-pref-btn.is-neutral {
  background: var(--color-bg-subtle, rgba(0, 0, 0, 0.06));
  font-weight: 600;
}

.onboarding-pref-btn.is-dislike {
  border-color: var(--color-danger, #b42318);
  background: rgba(180, 35, 24, 0.1);
  color: var(--color-danger, #b42318);
  font-weight: 600;
}

.onboarding-hint {
  margin: var(--space-2) 0 0;
  font-size: 0.9rem;
  color: var(--color-text-muted);
}

.onboarding-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-5);
  border-top: 1px solid var(--color-border);
  background: var(--color-bg-surface);
}

.onboarding-footer-right {
  display: flex;
  gap: var(--space-2);
}

@media (max-width: 520px) {
  .onboarding-overlay {
    padding: var(--space-2);
  }
  .onboarding-body {
    padding: var(--space-4);
  }
  .onboarding-inline-form {
    flex-direction: column;
  }
  .onboarding-footer {
    flex-wrap: wrap;
    padding: var(--space-3) var(--space-4);
  }
}
</style>
