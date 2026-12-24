<template>
  <article class="backup-card" aria-label="Universal Recipe Converter">
    <div class="backup-card-header">
      <div>
        <h2>Universal Recipe Converter (Offline)</h2>
        <p>
          Importiert und exportiert vollständige Rezeptsammlungen lokal zwischen Familienkochbuch, Schema.org JSON-LD, Cooklang, Mealie, Tandoor, Paprika, Nextcloud Cookbook und RecipeSage – ohne Server oder Cloud.
        </p>
      </div>
      <span class="status-badge status-badge-muted">100 % lokal</span>
    </div>

    <div v-if="statusMsg" class="status-badge status-badge-success">
      {{ statusMsg }}
    </div>
    <div v-if="errorMsg" class="backup-error-banner" role="alert">
      {{ errorMsg }}
    </div>

    <!-- Import-Bereich -->
    <div class="conv-subsection">
      <h3>Rezeptsammlung importieren</h3>
      <div class="backup-form-row">
        <label class="backup-field">
          <span>Dateien, ZIP-Archiv oder Bilder auswählen</span>
          <input
            ref="fileInputRef"
            type="file"
            multiple
            accept=".json,.jsonld,.zip,.paprikarecipes,.paprikarecipe,.cook,.html,.htm,.jpg,.jpeg,.png,.webp"
            @change="handleFilesSelected"
          />
        </label>
        <label class="backup-field">
          <span>Quellformat</span>
          <select v-model="selectedSourceFormat">
            <option value="auto">Automatisch erkennen</option>
            <option
              v-for="fmt in importFormats"
              :key="fmt.id"
              :value="fmt.id"
            >
              {{ fmt.label }}
            </option>
          </select>
        </label>
      </div>

      <p v-if="selectedFiles.length > 0" class="backup-hint">
        {{ selectedFiles.length }} Datei(en) ausgewählt.
      </p>

      <div class="backup-actions">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="busy || selectedFiles.length === 0"
          @click="runAnalyze"
        >
          {{ busyMode === 'analyze' ? 'Analysiere...' : 'Prüfbericht & Vorschau erstellen' }}
        </button>
      </div>

      <!-- Vorschau / Prüfbericht -->
      <div v-if="importPreview" class="backup-preview-box">
        <div class="backup-preview-header">
          <div>
            <h3>
              Prüfbericht: {{ formatLabel(importPreview.preview.sourceFormat) }}
            </h3>
            <p>
              Keine Änderungen durchgeführt. Prüfe erkannte Daten und Konflikte vor der Übernahme.
            </p>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            @click="clearPreview"
          >
            Schließen
          </button>
        </div>

        <div class="backup-counts-grid">
          <span class="status-badge status-badge-muted">
            {{ importPreview.preview.detectedRecipeCount }} Rezepte
          </span>
          <span class="status-badge status-badge-muted">
            {{ importPreview.preview.embeddedImageCount }} Bilder lokal
          </span>
          <span
            v-if="importPreview.preview.externalImageCount > 0"
            class="status-badge backup-badge-warning"
          >
            {{ importPreview.preview.externalImageCount }} externe Bild-URL(s)
          </span>
          <span
            v-if="importPreview.preview.missingImageCount > 0"
            class="status-badge backup-badge-warning"
          >
            {{ importPreview.preview.missingImageCount }} fehlende(s) Bild(er)
          </span>
          <span class="status-badge status-badge-muted">
            {{ importPreview.preview.categories.length }} Kategorien
          </span>
          <span
            v-if="importPreview.preview.duplicates.length > 0"
            class="status-badge backup-badge-warning"
          >
            {{ importPreview.preview.duplicates.length }} Duplikat-Hinweis(e)
          </span>
        </div>

        <div class="conv-meta-grid">
          <div v-if="importPreview.preview.categories.length > 0">
            <strong>Erkannte Kategorien:</strong>
            {{ importPreview.preview.categories.join(', ') }}
          </div>
          <div v-if="importPreview.preview.transferableFields.length > 0">
            <strong>Übertragbare Felder:</strong>
            {{ importPreview.preview.transferableFields.join(', ') }}
          </div>
          <div v-if="importPreview.preview.missingFields.length > 0">
            <strong>Fehlende Felder:</strong>
            {{ importPreview.preview.missingFields.join(', ') }}
          </div>
          <div v-if="importPreview.preview.unsupportedFields.length > 0">
            <strong>Nicht nativ unterstützt:</strong>
            {{ importPreview.preview.unsupportedFields.join(', ') }}
          </div>
          <div v-if="importPreview.preview.unknownMetadataFields.length > 0">
            <strong>Erhaltene Zusatz-Metadaten:</strong>
            {{ importPreview.preview.unknownMetadataFields.join(', ') }}
          </div>
        </div>

        <label class="backup-toggle-row">
          <input v-model="appendUnsupportedMeta" type="checkbox" />
          <span>Nicht nativ unterstützte Angaben (Notizen, Quelle, Küche, Tags, Nährwerte) an Beschreibung anhängen</span>
        </label>

        <div v-if="importPreview.bundle.recipes.length > 0" class="backup-recipe-preview-list">
          <h4>Erkannte Rezepte</h4>
          <div
            v-for="recipe in importPreview.bundle.recipes"
            :key="recipe.id"
            class="backup-preview-item"
          >
            <div class="backup-preview-item-info">
              <strong>{{ recipe.title }}</strong>
              <span class="status-badge status-badge-muted">
                {{ recipe.ingredients.length }} Zutaten · {{ recipe.steps.length }} Schritte
              </span>
              <span
                v-if="duplicateFor(recipe.id)"
                class="status-badge backup-badge-warning"
              >
                Mögliches Duplikat: {{ duplicateFor(recipe.id)?.duplicateOfTitle }}
              </span>
            </div>
            <div v-if="duplicateFor(recipe.id)?.scope === 'existing-library'" class="backup-conflict-select">
              <label>
                <span>Aktion:</span>
                <select v-model="duplicateChoices[recipe.id]">
                  <option value="skip">Überspringen</option>
                  <option value="import-as-new">Als neues Rezept importieren</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        <div v-if="importPreview.preview.issues.length > 0" class="conv-issues-list">
          <h4>Prüfhinweise ({{ importPreview.preview.issues.length }})</h4>
          <ul>
            <li
              v-for="(issue, idx) in importPreview.preview.issues.slice(0, 20)"
              :key="idx"
              :class="`conv-issue-${issue.severity}`"
            >
              {{ issue.message }}
            </li>
          </ul>
          <p v-if="importPreview.preview.issues.length > 20" class="backup-hint">
            … sowie {{ importPreview.preview.issues.length - 20 }} weitere Hinweise.
          </p>
        </div>

        <div class="backup-actions">
          <button
            type="button"
            class="btn btn-primary"
            :disabled="busy || importPreview.bundle.recipes.length === 0"
            @click="runApplyImport"
          >
            {{ busyMode === 'apply' ? 'Importiere...' : 'Geprüfte Rezepte übernehmen' }}
          </button>
        </div>
      </div>
    </div>

    <hr class="conv-divider" />

    <!-- Export-Bereich -->
    <div class="conv-subsection">
      <h3>Bestehende Rezepte in anderes Format exportieren</h3>
      <div class="backup-form-row">
        <label class="backup-field">
          <span>Zielformat</span>
          <select v-model="selectedTargetFormat">
            <option
              v-for="fmt in exportFormats"
              :key="fmt.id"
              :value="fmt.id"
            >
              {{ fmt.label }}
            </option>
          </select>
        </label>
      </div>
      <div class="backup-actions">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="busy || recipes.length === 0"
          @click="runExport"
        >
          {{ busyMode === 'export' ? 'Exportiere...' : `Alle ${recipes.length} Rezepte exportieren` }}
        </button>
      </div>
    </div>
  </article>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { ConverterFormatId, ConverterInputFile, DuplicatePair } from '../converter';
import { exportBinaryFileOffline } from '../services/file-transfer';
import {
  RecipeConverterAppService,
  type UniversalDuplicateChoice,
  type UniversalImportPreview,
} from '../services/recipe-converter-integration';
import type { Recipe } from '../services/recipe-repository';

const props = defineProps<{
  recipes: Recipe[];
}>();

const emit = defineEmits<{
  (e: 'imported'): void;
}>();

const service = new RecipeConverterAppService();
const allFormats = service.getSupportedFormats();
const importFormats = computed(() => allFormats.filter(f => f.canImport));
const exportFormats = computed(() => allFormats.filter(f => f.canExport));

const busyMode = ref<'analyze' | 'apply' | 'export' | null>(null);
const busy = computed(() => busyMode.value !== null);
const statusMsg = ref<string | null>(null);
const errorMsg = ref<string | null>(null);

const fileInputRef = ref<HTMLInputElement | null>(null);
const selectedFiles = ref<ConverterInputFile[]>([]);
const selectedSourceFormat = ref<'auto' | ConverterFormatId>('auto');
const selectedTargetFormat = ref<ConverterFormatId>('nextcloud');
const appendUnsupportedMeta = ref(true);

const importPreview = ref<UniversalImportPreview | null>(null);
const duplicateChoices = ref<Record<string, UniversalDuplicateChoice>>({});

function formatLabel(id: ConverterFormatId): string {
  return allFormats.find(f => f.id === id)?.label ?? id;
}

function duplicateFor(recipeId: string): DuplicatePair | undefined {
  return importPreview.value?.preview.duplicates.find(d => d.recipeId === recipeId);
}

async function handleFilesSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  importPreview.value = null;
  errorMsg.value = null;
  statusMsg.value = null;

  const loaded: ConverterInputFile[] = [];
  for (const file of files) {
    const relPath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    loaded.push({
      path: relPath,
      name: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
      mimeType: file.type,
    });
  }
  selectedFiles.value = loaded;
}

function clearPreview(): void {
  importPreview.value = null;
}

async function runAnalyze(): Promise<void> {
  if (selectedFiles.value.length === 0) return;
  busyMode.value = 'analyze';
  errorMsg.value = null;
  statusMsg.value = null;

  try {
    const result = await service.analyzeFiles(
      selectedFiles.value,
      selectedSourceFormat.value === 'auto' ? undefined : selectedSourceFormat.value,
    );
    importPreview.value = result;
    duplicateChoices.value = { ...result.duplicateChoices };
  } catch (err) {
    importPreview.value = null;
    errorMsg.value = err instanceof Error ? err.message : String(err);
  } finally {
    busyMode.value = null;
  }
}

async function runApplyImport(): Promise<void> {
  if (!importPreview.value) return;
  busyMode.value = 'apply';
  errorMsg.value = null;
  statusMsg.value = null;

  try {
    const res = await service.applyImport(importPreview.value, {
      duplicateChoices: duplicateChoices.value,
      appendUnsupportedMetaToDescription: appendUnsupportedMeta.value,
    });
    statusMsg.value =
      `Import abgeschlossen: ${res.importedCount} übernommen, ` +
      `${res.skippedCount} übersprungen, ${res.importedPhotosCount} Bild(er) gespeichert.`;
    importPreview.value = null;
    selectedFiles.value = [];
    if (fileInputRef.value) fileInputRef.value.value = '';
    emit('imported');
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : String(err);
  } finally {
    busyMode.value = null;
  }
}

async function runExport(): Promise<void> {
  if (props.recipes.length === 0) return;
  busyMode.value = 'export';
  errorMsg.value = null;
  statusMsg.value = null;

  try {
    const { output, preview } = await service.exportFromApp(
      props.recipes.map(r => r.id),
      selectedTargetFormat.value,
    );
    const saved = await exportBinaryFileOffline(output.bytes, output.filename, output.mimeType);
    statusMsg.value =
      `${preview.detectedRecipeCount} Rezept(e) als ${formatLabel(selectedTargetFormat.value)} gespeichert (${saved.locationLabel}).`;
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : String(err);
  } finally {
    busyMode.value = null;
  }
}
</script>

<style scoped>
.conv-subsection {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.conv-divider {
  border: none;
  border-top: 1px solid var(--color-border);
  margin: var(--space-2) 0;
}

.conv-meta-grid {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.conv-issues-list ul {
  margin: var(--space-1) 0 0 var(--space-4);
  font-size: var(--text-sm);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.conv-issue-error {
  color: var(--color-danger);
}

.conv-issue-warning {
  color: var(--color-warning-text);
}

.conv-issue-info {
  color: var(--color-text-secondary);
}
</style>
