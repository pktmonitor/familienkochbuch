<template>
  <div
    class="oma-overlay"
    role="dialog"
    aria-modal="true"
    :aria-label="`Großdruck / Einfachansicht: ${recipe.name}`"
  >
    <div class="oma-page" :class="`oma-scale-${fontScale}`">
      <!-- Ruhige, große Bedienleiste -->
      <header class="oma-topbar no-print">
        <button
          type="button"
          class="oma-btn oma-btn-secondary"
          @click="emit('close')"
        >
          ← Zurück
        </button>

        <div class="oma-scale-controls" role="group" aria-label="Schriftgröße wählen">
          <button
            type="button"
            class="oma-scale-btn"
            :class="{ 'is-active': fontScale === 'normal' }"
            :aria-pressed="fontScale === 'normal'"
            @click="fontScale = 'normal'"
          >
            A
          </button>
          <button
            type="button"
            class="oma-scale-btn oma-scale-btn-lg"
            :class="{ 'is-active': fontScale === 'large' }"
            :aria-pressed="fontScale === 'large'"
            @click="fontScale = 'large'"
          >
            A+
          </button>
          <button
            type="button"
            class="oma-scale-btn oma-scale-btn-xl"
            :class="{ 'is-active': fontScale === 'xlarge' }"
            :aria-pressed="fontScale === 'xlarge'"
            @click="fontScale = 'xlarge'"
          >
            A++
          </button>
        </div>
      </header>

      <main class="oma-content">
        <div class="oma-heading">
          <p v-if="categoryLabel" class="oma-category">{{ categoryLabel }}</p>
          <h1>{{ recipe.name }}</h1>
          <div class="oma-meta">
            <span>{{ targetServings }} Portionen</span>
            <span v-if="recipe.preparation_minutes > 0">
              Vorbereitung: {{ recipe.preparation_minutes }} Min.
            </span>
            <span v-if="recipe.cooking_minutes > 0">
              Kochzeit: {{ recipe.cooking_minutes }} Min.
            </span>
          </div>
        </div>

        <img
          v-if="photoPreview"
          :src="photoPreview"
          :alt="`Foto für ${recipe.name}`"
          class="oma-photo"
        />

        <p v-if="recipe.description?.trim()" class="oma-description">
          {{ recipe.description }}
        </p>

        <section class="oma-section" aria-labelledby="oma-ingredients-title">
          <h2 id="oma-ingredients-title">Zutaten</h2>
          <p v-if="scaledIngredients.length === 0" class="oma-empty">
            Keine Zutaten eingetragen.
          </p>
          <ul v-else class="oma-ingredients">
            <li
              v-for="(item, idx) in scaledIngredients"
              :key="item.key"
              :class="{ 'is-done': checkedIngredients.has(idx) }"
            >
              <label class="oma-check-row">
                <input
                  type="checkbox"
                  class="oma-checkbox no-print"
                  :checked="checkedIngredients.has(idx)"
                  @change="toggleIngredient(idx)"
                />
                <span>
                  <strong v-if="item.amountText">{{ item.amountText }}</strong>
                  {{ item.name }}
                </span>
              </label>
            </li>
          </ul>
        </section>

        <section class="oma-section" aria-labelledby="oma-steps-title">
          <h2 id="oma-steps-title">Zubereitung</h2>
          <p v-if="recipe.steps.length === 0" class="oma-empty">
            Keine Zubereitungsschritte eingetragen.
          </p>
          <ol v-else class="oma-steps">
            <li
              v-for="(step, idx) in recipe.steps"
              :key="idx"
              :class="{ 'is-done': checkedSteps.has(idx) }"
            >
              <label class="oma-step-row">
                <input
                  type="checkbox"
                  class="oma-checkbox no-print"
                  :checked="checkedSteps.has(idx)"
                  @change="toggleStep(idx)"
                />
                <span class="oma-step-num">{{ idx + 1 }}.</span>
                <span class="oma-step-text">{{ step }}</span>
              </label>
            </li>
          </ol>
        </section>

        <section
          v-if="nextTimeNotes && nextTimeNotes.length > 0"
          class="oma-section oma-notes-box"
          aria-labelledby="oma-notes-title"
        >
          <h2 id="oma-notes-title">Beim nächsten Mal beachten</h2>
          <ul class="oma-notes-list">
            <li v-for="(note, idx) in nextTimeNotes" :key="idx">
              <strong v-if="note.label">{{ note.label }}:</strong>
              {{ note.text }}
            </li>
          </ul>
        </section>
      </main>

      <footer class="oma-footer no-print">
        <button
          type="button"
          class="oma-btn oma-btn-primary"
          :disabled="pdfBusy"
          @click="emit('export-large-pdf')"
        >
          {{ pdfBusy ? 'PDF wird erstellt ...' : 'Großdruck-PDF (A4) speichern' }}
        </button>
        <button
          type="button"
          class="oma-btn oma-btn-secondary"
          @click="emit('open-share')"
        >
          Rezept teilen
        </button>
        <button
          type="button"
          class="oma-btn oma-btn-secondary"
          @click="triggerPrint"
        >
          Direkt drucken
        </button>
      </footer>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import type { Recipe } from '../services/recipe-repository';
import type { PdfNextTimeNoteItem } from '../services/pdf-export-service';

export interface LargePrintIngredientItem {
  key: string;
  amountText: string;
  name: string;
}

defineProps<{
  recipe: Recipe;
  targetServings: number;
  categoryLabel?: string | null;
  photoPreview?: string | null;
  scaledIngredients: ReadonlyArray<LargePrintIngredientItem>;
  nextTimeNotes?: ReadonlyArray<PdfNextTimeNoteItem>;
  pdfBusy?: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'export-large-pdf'): void;
  (e: 'open-share'): void;
}>();

const fontScale = ref<'normal' | 'large' | 'xlarge'>('large');
const checkedIngredients = ref<Set<number>>(new Set());
const checkedSteps = ref<Set<number>>(new Set());

function toggleIngredient(idx: number): void {
  const next = new Set(checkedIngredients.value);
  if (next.has(idx)) next.delete(idx);
  else next.add(idx);
  checkedIngredients.value = next;
}

function toggleStep(idx: number): void {
  const next = new Set(checkedSteps.value);
  if (next.has(idx)) next.delete(idx);
  else next.add(idx);
  checkedSteps.value = next;
}

function triggerPrint(): void {
  if (typeof window !== 'undefined' && typeof window.print === 'function') {
    window.print();
  }
}
</script>

<style scoped>
.oma-overlay {
  position: fixed;
  inset: 0;
  z-index: 1200;
  background: #ffffff;
  color: #111111;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.oma-page {
  max-width: 820px;
  margin: 0 auto;
  padding: 16px 20px 40px;
  background: #ffffff;
  color: #111111;
  --oma-title: 2rem;
  --oma-h2: 1.5rem;
  --oma-body: 1.25rem;
  --oma-step: 1.3rem;
}

.oma-scale-normal {
  --oma-title: 1.75rem;
  --oma-h2: 1.3rem;
  --oma-body: 1.1rem;
  --oma-step: 1.12rem;
}

.oma-scale-large {
  --oma-title: 2.15rem;
  --oma-h2: 1.55rem;
  --oma-body: 1.3rem;
  --oma-step: 1.35rem;
}

.oma-scale-xlarge {
  --oma-title: 2.55rem;
  --oma-h2: 1.8rem;
  --oma-body: 1.52rem;
  --oma-step: 1.6rem;
}

.oma-topbar {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
  padding: 12px 0;
  margin-bottom: 16px;
  background: #ffffff;
  border-bottom: 2px solid #111111;
}

.oma-scale-controls {
  display: flex;
  gap: 8px;
}

.oma-scale-btn {
  min-width: 52px;
  min-height: 52px;
  border-radius: 10px;
  border: 2px solid #111111;
  background: #ffffff;
  color: #111111;
  font-weight: 800;
  font-size: 1rem;
  cursor: pointer;
}

.oma-scale-btn-lg {
  font-size: 1.2rem;
}

.oma-scale-btn-xl {
  font-size: 1.35rem;
}

.oma-scale-btn.is-active {
  background: #1b4332;
  border-color: #1b4332;
  color: #ffffff;
}

.oma-content {
  display: grid;
  gap: 24px;
}

.oma-category {
  margin: 0 0 4px;
  font-size: 1rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  color: #1b4332;
}

.oma-heading h1 {
  margin: 0 0 10px;
  font-size: var(--oma-title);
  line-height: 1.2;
  color: #000000;
}

.oma-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 20px;
  font-size: var(--oma-body);
  font-weight: 600;
  color: #222222;
}

.oma-photo {
  width: 100%;
  max-height: 360px;
  object-fit: cover;
  border-radius: 12px;
  border: 2px solid #222222;
}

.oma-description {
  margin: 0;
  font-size: var(--oma-body);
  line-height: 1.55;
  color: #111111;
}

.oma-section {
  border-top: 3px solid #1b4332;
  padding-top: 14px;
}

.oma-section h2 {
  margin: 0 0 14px;
  font-size: var(--oma-h2);
  color: #1b4332;
}

.oma-ingredients {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 12px;
}

.oma-check-row {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  font-size: var(--oma-body);
  line-height: 1.45;
  cursor: pointer;
}

.oma-checkbox {
  width: 28px;
  height: 28px;
  margin-top: 4px;
  flex: 0 0 auto;
  accent-color: #1b4332;
}

.oma-steps {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 18px;
}

.oma-step-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  font-size: var(--oma-step);
  line-height: 1.6;
  cursor: pointer;
}

.oma-step-num {
  font-weight: 800;
  color: #1b4332;
  min-width: 1.8em;
}

.oma-step-text {
  flex: 1 1 auto;
}

.is-done {
  opacity: 0.55;
  text-decoration: line-through;
}

.oma-notes-box {
  background: #f4f7f5;
  padding: 16px;
  border: 2px solid #1b4332;
  border-radius: 12px;
}

.oma-notes-list {
  margin: 0;
  padding-left: 22px;
  display: grid;
  gap: 8px;
  font-size: var(--oma-body);
  line-height: 1.5;
}

.oma-empty {
  margin: 0;
  font-size: var(--oma-body);
  color: #333333;
}

.oma-footer {
  margin-top: 28px;
  padding-top: 16px;
  border-top: 2px solid #111111;
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.oma-btn {
  min-height: 56px;
  padding: 0 22px;
  border-radius: 12px;
  border: 2px solid #111111;
  font-size: 1.1rem;
  font-weight: 700;
  cursor: pointer;
}

.oma-btn-primary {
  background: #1b4332;
  border-color: #1b4332;
  color: #ffffff;
}

.oma-btn-secondary {
  background: #ffffff;
  color: #111111;
}

.oma-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

@media print {
  .no-print {
    display: none !important;
  }

  .oma-overlay {
    position: static;
    overflow: visible;
  }

  .oma-page {
    max-width: none;
    padding: 0;
  }

  .oma-section {
    break-inside: auto;
  }

  .oma-ingredients li,
  .oma-steps li,
  .oma-photo {
    break-inside: avoid;
  }
}
</style>
