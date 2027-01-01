<template>
  <div
    class="modal-overlay full-screen-page-overlay"
    role="dialog"
    aria-modal="true"
    aria-labelledby="url-import-title"
    @click="handleCancel"
  >
    <div class="modal-content full-screen-page url-import-modal" @click.stop>
      <div class="fullscreen-topbar">
        <button
          type="button"
          class="btn btn-secondary btn-sm fullscreen-back-btn"
          :disabled="saving"
          @click="handleCancel"
        >
          ← Zurück
        </button>
      </div>

      <div class="detail-inner url-import-inner">
        <header class="url-import-header">
          <h2 id="url-import-title">Rezept importieren?</h2>
          <p class="url-import-subtitle">
            Rezeptseiten werden ausschließlich nach deinem Klick direkt vom Smartphone abgerufen – ohne Cloud, ohne Hintergrundabfrage und ohne KI-Dienste.
          </p>
        </header>

        <!-- Eingabeart wählen -->
        <div class="url-import-tabs" role="tablist" aria-label="Importquelle wählen">
          <button
            type="button"
            role="tab"
            class="url-import-tab"
            :class="{ 'is-active': inputMode === 'url' }"
            :aria-selected="inputMode === 'url'"
            @click="inputMode = 'url'"
          >
            Rezept-URL
          </button>
          <button
            type="button"
            role="tab"
            class="url-import-tab"
            :class="{ 'is-active': inputMode === 'text' }"
            :aria-selected="inputMode === 'text'"
            @click="inputMode = 'text'"
          >
            Rezepttext einfügen
          </button>
        </div>

        <!-- URL-Eingabe -->
        <section v-if="inputMode === 'url'" class="url-import-card">
          <label for="recipe-import-url-input" class="url-import-label">
            {{ fromAndroidShare ? 'Übernommene Rezept-URL' : 'Rezept-URL (HTTP / HTTPS)' }}
          </label>
          <div class="url-import-url-row">
            <input
              id="recipe-import-url-input"
              v-model="urlInput"
              type="url"
              inputmode="url"
              autocomplete="off"
              spellcheck="false"
              placeholder="https://beispiel.de/mein-rezept"
              class="url-import-input"
              :disabled="loading || saving"
              @keyup.enter="handleFetchUrl"
            />
            <button
              v-if="loading"
              type="button"
              class="btn btn-secondary"
              @click="handleAbortFetch"
            >
              Abbrechen
            </button>
            <button
              v-else
              type="button"
              class="btn btn-primary"
              :disabled="!urlInput.trim() || saving"
              @click="handleFetchUrl"
            >
              Rezept laden
            </button>
          </div>

          <p v-if="recognizedHost" class="url-import-meta-line">
            <strong>Erkannte Webseite:</strong> {{ recognizedHost }}
          </p>
          <p v-if="urlValidationError" class="url-import-error" role="alert">
            {{ urlValidationError }}
          </p>

          <p v-if="rawSharedSnippet" class="url-import-hint">
            Hinweis aus der Android-Freigabe: „{{ rawSharedSnippet }}“
          </p>

          <p class="url-import-hint">
            Tipp für Android: Öffne ein Rezept im Browser, tippe auf <strong>Teilen → Familienkochbuch</strong>.
            Vor dem Laden und Speichern entscheidest immer du.
          </p>
        </section>

        <!-- Manuelle Texteingabe -->
        <section v-else class="url-import-card">
          <label for="recipe-import-text-input" class="url-import-label">
            Kopierten Rezepttext oder JSON-LD einfügen
          </label>
          <textarea
            id="recipe-import-text-input"
            v-model="manualTextInput"
            rows="7"
            class="url-import-textarea"
            placeholder="Titel des Rezepts&#10;&#10;Zutaten:&#10;400 g Mehl&#10;2 Eier&#10;&#10;Zubereitung:&#10;1. Zutaten mischen..."
            :disabled="loading || saving"
          />
          <div class="url-import-actions-inline">
            <button
              type="button"
              class="btn btn-primary"
              :disabled="!manualTextInput.trim() || loading || saving"
              @click="handleParseManualText"
            >
              Vorschau erstellen
            </button>
          </div>
        </section>

        <!-- Ladezustand -->
        <div v-if="loading" class="url-import-status-box" role="status">
          <span>Rezeptseite wird sicher geladen und ausgewertet ...</span>
          <button type="button" class="btn btn-secondary btn-sm" @click="handleAbortFetch">
            Download abbrechen
          </button>
        </div>

        <!-- Fehlermeldung -->
        <div v-if="errorMessage" class="url-import-error-box" role="alert">
          <p>{{ errorMessage }}</p>
          <div class="url-import-actions-inline">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              @click="inputMode = 'text'"
            >
              Rezepttext einfügen
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              @click="openInFullForm"
            >
              Manuell bearbeiten
            </button>
          </div>
        </div>

        <!-- Bearbeitbare Importvorschau -->
        <section v-if="draft" class="url-import-preview" aria-label="Importvorschau">
          <div class="url-import-preview-header">
            <div>
              <h3>Vorschau prüfen &amp; anpassen</h3>
              <p v-if="draft.siteName" class="url-import-meta-line">
                <strong>Webseite:</strong> {{ draft.siteName }}
              </p>
              <p v-if="draft.finalUrl" class="url-import-meta-line url-import-break">
                <strong>Übernommene URL:</strong> {{ draft.finalUrl }}
              </p>
            </div>
            <span
              class="url-import-badge"
              :class="draft.hasStructuredData ? 'is-ok' : 'is-warn'"
            >
              {{
                draft.parseSource === 'json-ld'
                  ? 'Schema.org JSON-LD'
                  : draft.parseSource === 'html-metadata'
                    ? 'Nur Metadaten'
                    : draft.parseSource === 'manual-text'
                      ? 'Manueller Text'
                      : 'Keine Strukturdaten'
              }}
            </span>
          </div>

          <ul v-if="draft.warnings.length > 0" class="url-import-warnings" role="status">
            <li v-for="(warning, idx) in draft.warnings" :key="idx">
              {{ warning }}
            </li>
          </ul>

          <div class="url-import-grid">
            <label class="url-import-field url-import-field-wide">
              <span>Titel *</span>
              <input v-model="draft.title" type="text" class="url-import-input" placeholder="Rezeptname" />
            </label>

            <label class="url-import-field url-import-field-wide">
              <span>Beschreibung</span>
              <textarea v-model="draft.description" rows="2" class="url-import-textarea" />
            </label>

            <label class="url-import-field">
              <span>Kategorie</span>
              <input v-model="draft.category" type="text" class="url-import-input" placeholder="z. B. Hauptgericht" />
            </label>

            <label class="url-import-field">
              <span>Portionen</span>
              <input v-model.number="draft.servings" type="number" min="1" max="99" class="url-import-input" />
            </label>

            <label class="url-import-field">
              <span>Vorbereitung (Min.)</span>
              <input v-model.number="draft.prepMinutes" type="number" min="0" max="1440" class="url-import-input" />
            </label>

            <label class="url-import-field">
              <span>Kochzeit (Min.)</span>
              <input v-model.number="draft.cookMinutes" type="number" min="0" max="1440" class="url-import-input" />
            </label>
          </div>

          <!-- Optionales Rezeptbild (kein automatisches Nachladen wegen Datenschutz!) -->
          <div v-if="draft.imageUrl" class="url-import-image-box">
            <div class="url-import-image-meta">
              <strong>Erkanntes Rezeptbild</strong>
              <p class="url-import-hint url-import-break">{{ draft.imageUrl }}</p>
              <label class="url-import-checkbox">
                <input v-model="saveImageLocally" type="checkbox" />
                <span>Beim Import einmalig herunterladen und lokal verschlüsselt speichern</span>
              </label>
            </div>
          </div>

          <!-- Zutaten -->
          <div class="url-import-list-block">
            <div class="url-import-list-head">
              <h4>Erkannte Zutaten ({{ draft.ingredients.length }})</h4>
              <button type="button" class="btn btn-secondary btn-sm" @click="addIngredientRow">
                + Zutat
              </button>
            </div>
            <p v-if="draft.ingredients.length === 0" class="url-import-hint">
              Keine Zutaten erkannt. Du kannst sie hier hinzufügen oder im Vollformular ergänzen.
            </p>
            <div v-for="(ing, idx) in draft.ingredients" :key="ing.id" class="url-import-ing-row">
              <input
                v-model.number="ing.quantity"
                type="number"
                step="any"
                min="0"
                class="url-import-input url-import-qty"
                placeholder="Menge"
                aria-label="Menge"
              />
              <input
                v-model="ing.unit"
                type="text"
                class="url-import-input url-import-unit"
                placeholder="Einheit"
                aria-label="Einheit"
              />
              <input
                v-model="ing.name"
                type="text"
                class="url-import-input url-import-name"
                placeholder="Zutat"
                aria-label="Zutatenname"
              />
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                aria-label="Zutat entfernen"
                @click="removeIngredientRow(idx)"
              >
                ×
              </button>
            </div>
          </div>

          <!-- Zubereitungsschritte -->
          <div class="url-import-list-block">
            <div class="url-import-list-head">
              <h4>Erkannte Zubereitungsschritte ({{ draft.steps.length }})</h4>
              <button type="button" class="btn btn-secondary btn-sm" @click="addStepRow">
                + Schritt
              </button>
            </div>
            <p v-if="draft.steps.length === 0" class="url-import-hint">
              Keine Zubereitungsschritte erkannt. Du kannst sie hier hinzufügen oder manuell bearbeiten.
            </p>
            <div v-for="(_step, idx) in draft.steps" :key="idx" class="url-import-step-row">
              <span class="url-import-step-num">{{ idx + 1 }}.</span>
              <textarea
                v-model="draft.steps[idx]"
                rows="2"
                class="url-import-textarea"
                :aria-label="`Zubereitungsschritt ${idx + 1}`"
              />
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                aria-label="Schritt entfernen"
                @click="removeStepRow(idx)"
              >
                ×
              </button>
            </div>
          </div>

          <div class="url-import-footer-actions">
            <button
              type="button"
              class="btn btn-secondary"
              :disabled="saving"
              @click="handleCancel"
            >
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-secondary"
              :disabled="saving"
              @click="openInFullForm"
            >
              Manuell bearbeiten
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="saving || !draft.title.trim()"
              @click="handleConfirmSave"
            >
              {{ saving ? 'Speichere...' : 'Rezept importieren' }}
            </button>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {
  cancelRecipeFetch,
  extractFirstHttpUrl,
  validateExternalRecipeUrl,
} from '../services/share-target-plugin';
import {
  fetchAndAnalyzeRecipeUrl,
  parseManualRecipeTextToDraft,
  parseRecipeContentToDraft,
  saveUrlRecipeDraft,
  type SaveUrlDraftResult,
  type UrlRecipeImportDraft,
} from '../services/url-recipe-import-service';
import { makeUuid } from '../services/uuid';

const props = defineProps<{
  initialUrl?: string;
  initialSharedText?: string;
  fromAndroidShare?: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'imported', result: SaveUrlDraftResult): void;
  (e: 'edit-manual', draft: UrlRecipeImportDraft): void;
}>();

const inputMode = ref<'url' | 'text'>('url');
const urlInput = ref('');
const manualTextInput = ref('');
const loading = ref(false);
const saving = ref(false);
const errorMessage = ref('');
const draft = ref<UrlRecipeImportDraft | null>(null);
const saveImageLocally = ref(false);

let activeAbortController: AbortController | null = null;
let activeRequestId = '';

const rawSharedSnippet = computed(() => {
  const txt = props.initialSharedText?.trim() || '';
  if (!txt) return '';
  if (txt === urlInput.value.trim()) return '';
  return txt.length > 140 ? `${txt.slice(0, 140)}…` : txt;
});

const urlValidation = computed(() => {
  if (!urlInput.value.trim()) return null;
  return validateExternalRecipeUrl(urlInput.value);
});

const urlValidationError = computed(() => {
  if (!urlValidation.value || urlValidation.value.valid) return '';
  return urlValidation.value.reason || 'Ungültige URL.';
});

const recognizedHost = computed(() => {
  if (urlValidation.value?.valid && urlValidation.value.hostname) {
    return urlValidation.value.hostname.replace(/^www\./, '');
  }
  return '';
});

function applyInitialInput(): void {
  const sharedUrl = props.initialUrl?.trim() || '';
  const sharedText = props.initialSharedText?.trim() || '';
  if (sharedUrl) {
    urlInput.value = sharedUrl;
    inputMode.value = 'url';
  } else if (sharedText) {
    const extracted = extractFirstHttpUrl(sharedText);
    if (extracted) {
      urlInput.value = extracted;
      inputMode.value = 'url';
    } else {
      manualTextInput.value = sharedText;
      inputMode.value = 'text';
    }
  }
}

watch(
  () => [props.initialUrl, props.initialSharedText],
  () => {
    draft.value = null;
    errorMessage.value = '';
    applyInitialInput();
  },
  { immediate: true },
);

async function handleAbortFetch(): Promise<void> {
  if (activeAbortController) {
    activeAbortController.abort();
    activeAbortController = null;
  }
  if (activeRequestId) {
    const reqId = activeRequestId;
    activeRequestId = '';
    await cancelRecipeFetch(reqId);
  }
  loading.value = false;
}

async function handleFetchUrl(): Promise<void> {
  errorMessage.value = '';
  const check = validateExternalRecipeUrl(urlInput.value);
  if (!check.valid || !check.normalizedUrl) {
    errorMessage.value = check.reason || 'Bitte gib eine gültige HTTP-/HTTPS-Rezept-URL ein.';
    return;
  }

  await handleAbortFetch();
  const controller = new AbortController();
  const requestId = makeUuid();
  activeAbortController = controller;
  activeRequestId = requestId;
  loading.value = true;
  draft.value = null;
  saveImageLocally.value = false;

  try {
    const analyzed = await fetchAndAnalyzeRecipeUrl(check.normalizedUrl, {
      requestId,
      signal: controller.signal,
    });
    if (activeRequestId !== requestId) return;
    draft.value = analyzed;
  } catch (err) {
    if (activeRequestId !== requestId && !controller.signal.aborted) return;
    errorMessage.value =
      err instanceof Error ? err.message : 'Die Rezeptseite konnte nicht geladen werden.';
  } finally {
    if (activeRequestId === requestId) {
      activeRequestId = '';
      activeAbortController = null;
      loading.value = false;
    }
  }
}

async function handleParseManualText(): Promise<void> {
  errorMessage.value = '';
  const text = manualTextInput.value.trim();
  if (!text) return;

  const looksLikeMarkup =
    text.includes('<script') ||
    text.includes('application/ld+json') ||
    text.startsWith('{') ||
    text.startsWith('[');

  if (looksLikeMarkup) {
    draft.value = await parseRecipeContentToDraft(text, {
      sourceUrl: urlValidation.value?.valid ? urlValidation.value.normalizedUrl || '' : '',
    });
  } else {
    draft.value = parseManualRecipeTextToDraft(
      text,
      urlValidation.value?.valid ? urlValidation.value.normalizedUrl || '' : '',
    );
  }
  saveImageLocally.value = false;
}

function addIngredientRow(): void {
  if (!draft.value) return;
  draft.value.ingredients.push({
    id: makeUuid(),
    quantity: null,
    unit: '',
    name: '',
  });
}

function removeIngredientRow(idx: number): void {
  draft.value?.ingredients.splice(idx, 1);
}

function addStepRow(): void {
  draft.value?.steps.push('');
}

function removeStepRow(idx: number): void {
  draft.value?.steps.splice(idx, 1);
}

function openInFullForm(): void {
  const payload: UrlRecipeImportDraft = draft.value ?? {
    sourceUrl: urlInput.value.trim(),
    finalUrl: urlValidation.value?.valid ? urlValidation.value.normalizedUrl || '' : '',
    siteName: recognizedHost.value,
    hasStructuredData: false,
    parseSource: 'none',
    title: '',
    description: manualTextInput.value.trim(),
    category: '',
    author: '',
    imageUrl: '',
    servings: 4,
    prepMinutes: 0,
    cookMinutes: 0,
    ingredients: [],
    steps: [],
    warnings: [],
  };
  emit('edit-manual', payload);
}

async function handleConfirmSave(): Promise<void> {
  if (!draft.value || saving.value) return;
  errorMessage.value = '';
  saving.value = true;
  try {
    const result = await saveUrlRecipeDraft(draft.value, {
      downloadImage: saveImageLocally.value,
    });
    emit('imported', result);
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Das Rezept konnte nicht gespeichert werden.';
  } finally {
    saving.value = false;
  }
}

async function handleCancel(): Promise<void> {
  await handleAbortFetch();
  emit('close');
}

onBeforeUnmount(() => {
  void handleAbortFetch();
});
</script>

<style scoped>
.url-import-inner {
  display: grid;
  gap: var(--space-4);
  padding-bottom: var(--space-6);
}

.url-import-header h2 {
  margin: 0;
  font-size: var(--text-xl);
}

.url-import-subtitle {
  margin: var(--space-1) 0 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  line-height: 1.45;
}

.url-import-tabs {
  display: flex;
  gap: var(--space-2);
  flex-wrap: wrap;
}

.url-import-tab {
  min-height: 40px;
  padding: 0 var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  font-weight: 600;
  cursor: pointer;
}

.url-import-tab.is-active {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: var(--color-text-on-primary, #fff);
}

.url-import-card,
.url-import-preview {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.url-import-label {
  font-weight: 600;
  font-size: var(--text-sm);
}

.url-import-url-row {
  display: flex;
  gap: var(--space-2);
  flex-wrap: wrap;
}

.url-import-url-row .url-import-input {
  flex: 1 1 240px;
}

.url-import-input,
.url-import-textarea {
  width: 100%;
  min-height: 42px;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface, var(--color-bg-base));
  color: var(--color-text-primary);
  font: inherit;
}

.url-import-textarea {
  resize: vertical;
  line-height: 1.4;
}

.url-import-hint,
.url-import-meta-line {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  line-height: 1.4;
}

.url-import-break {
  overflow-wrap: anywhere;
}

.url-import-error,
.url-import-error-box p {
  margin: 0;
  color: var(--color-danger-text, #b42318);
  font-size: var(--text-sm);
}

.url-import-error-box,
.url-import-status-box {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  font-size: var(--text-sm);
}

.url-import-status-box {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  flex-wrap: wrap;
}

.url-import-preview-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--space-3);
  flex-wrap: wrap;
}

.url-import-preview-header h3 {
  margin: 0 0 var(--space-1);
}

.url-import-badge {
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  font-weight: 600;
  border: 1px solid var(--color-border);
}

.url-import-badge.is-ok {
  background: var(--color-success-bg, rgba(22, 163, 74, 0.12));
  color: var(--color-success-text, #166534);
}

.url-import-badge.is-warn {
  background: var(--color-warning-bg, rgba(217, 119, 6, 0.14));
  color: var(--color-warning-text, #92400e);
}

.url-import-warnings {
  margin: 0;
  padding: var(--space-2) var(--space-4);
  border-radius: var(--radius-sm);
  background: var(--color-warning-bg, rgba(217, 119, 6, 0.12));
  color: var(--color-warning-text, #92400e);
  font-size: var(--text-xs);
  line-height: 1.45;
}

.url-import-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: var(--space-3);
}

.url-import-field {
  display: grid;
  gap: 4px;
  font-size: var(--text-xs);
  font-weight: 600;
}

.url-import-field-wide {
  grid-column: 1 / -1;
}

.url-import-image-box {
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface, var(--color-bg-base));
}

.url-import-checkbox {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-2);
  font-size: var(--text-sm);
  cursor: pointer;
}

.url-import-list-block {
  display: grid;
  gap: var(--space-2);
}

.url-import-list-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
}

.url-import-list-head h4 {
  margin: 0;
  font-size: var(--text-sm);
}

.url-import-ing-row {
  display: grid;
  grid-template-columns: 76px 86px minmax(0, 1fr) auto;
  gap: var(--space-2);
  align-items: center;
}

.url-import-step-row {
  display: grid;
  grid-template-columns: 24px minmax(0, 1fr) auto;
  gap: var(--space-2);
  align-items: start;
}

.url-import-step-num {
  padding-top: 10px;
  font-weight: 600;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.url-import-actions-inline,
.url-import-footer-actions {
  display: flex;
  gap: var(--space-2);
  flex-wrap: wrap;
}

.url-import-footer-actions {
  justify-content: flex-end;
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border);
}

@media (max-width: 520px) {
  .url-import-ing-row {
    grid-template-columns: 72px 80px minmax(0, 1fr);
  }
}
</style>
