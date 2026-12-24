<template>
  <section class="backup-view" aria-label="Backup, Export und Import">
    <div v-if="statusMessage" class="status-badge status-badge-success">
      {{ statusMessage }}
    </div>
    <div v-if="errorMessage" class="backup-error-banner" role="alert">
      {{ errorMessage }}
    </div>

    <!-- Sektion 1: Vollständiges Backup -->
    <article class="backup-card">
      <div class="backup-card-header">
        <div>
          <h2>Vollständiges Backup (.kochbuch)</h2>
          <p>
            Sichert alle Rezepte, Zutaten, Familienmitglieder, Vorlieben, Wochenpläne, Kochhistorie, Vorräte, Lagerorte, Einkaufsliste und Fotos verschlüsselt für Gerätewechsel oder Wiederherstellung.
          </p>
        </div>
        <span class="status-badge status-badge-muted">AES-256-GCM</span>
      </div>

      <p class="backup-hint">
        Gerätegebundene Android-Keystore-Schlüssel werden niemals exportiert. Fotos werden beim Import auf dem Zielgerät automatisch neu verschlüsselt.
      </p>

      <p v-if="lastBackupInfo" class="backup-last-meta">
        Letztes Backup: {{ formatDateTimeDe(lastBackupInfo.createdAt) }} ·
        {{ lastBackupInfo.recipeCount }} Rezepte · {{ formatBytes(lastBackupInfo.sizeBytes) }}
      </p>

      <div class="backup-form-row">
        <label class="backup-field">
          <span>Backup-Passwort (mind. 6 Zeichen)</span>
          <input
            v-model="fullBackupPassword"
            type="password"
            autocomplete="new-password"
            placeholder="Sicheres Passwort vergeben"
          />
        </label>
        <label class="backup-field">
          <span>Passwort bestätigen</span>
          <input
            v-model="fullBackupPasswordConfirm"
            type="password"
            autocomplete="new-password"
            placeholder="Passwort wiederholen"
          />
        </label>
      </div>

      <div class="backup-actions">
        <button
          type="button"
          class="btn btn-primary"
          :disabled="busy"
          @click="runFullBackup"
        >
          {{ busyAction === 'full-export' ? 'Backup wird verschlüsselt...' : 'Vollständiges Backup erstellen' }}
        </button>
      </div>
    </article>

    <!-- Sektion 2: Einzelne Rezepte exportieren und teilen -->
    <article class="backup-card">
      <div class="backup-card-header">
        <div>
          <h2>Einzelne Rezepte exportieren &amp; teilen</h2>
          <p>
            Erstellt eine passwortgeschützte .kochbuch-Datei mit einem oder mehreren ausgewählten Rezepten inkl. Rezeptfoto.
          </p>
        </div>
      </div>

      <div class="backup-select-toolbar">
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          @click="selectAllRecipes"
        >
          Alle auswählen ({{ recipes.length }})
        </button>
        <button
          type="button"
          class="btn btn-secondary btn-sm"
          @click="selectedShareRecipeIds = []"
        >
          Auswahl leeren
        </button>
        <span class="backup-selection-count">
          {{ selectedShareRecipeIds.length }} ausgewählt
        </span>
      </div>

      <div v-if="recipes.length === 0" class="backup-empty-note">
        Noch keine Rezepte zum Teilen vorhanden.
      </div>

      <div v-else class="backup-recipe-checklist">
        <label
          v-for="recipe in recipes"
          :key="recipe.id"
          class="backup-check-item"
        >
          <input
            v-model="selectedShareRecipeIds"
            type="checkbox"
            :value="recipe.id"
          />
          <span>{{ recipe.name }}</span>
          <small v-if="recipe.archived_at">(Archiv)</small>
        </label>
      </div>

      <label class="backup-toggle-row">
        <input v-model="shareIncludePreferences" type="checkbox" />
        <span>Familienvorlieben für ausgewählte Rezepte mitsichern</span>
      </label>

      <div class="backup-form-row">
        <label class="backup-field">
          <span>Export-Passwort (mind. 6 Zeichen)</span>
          <input
            v-model="sharePassword"
            type="password"
            autocomplete="new-password"
            placeholder="Passwort zum Teilen"
          />
        </label>
      </div>

      <div class="backup-actions">
        <button
          type="button"
          class="btn btn-primary"
          :disabled="busy || selectedShareRecipeIds.length === 0"
          @click="runRecipeShareExport"
        >
          {{ busyAction === 'share-export' ? 'Exportiere...' : 'Ausgewählte Rezepte als .kochbuch speichern' }}
        </button>
      </div>
    </article>

    <!-- Sektion 3: Backup oder geteilte Rezepte importieren -->
    <article class="backup-card">
      <div class="backup-card-header">
        <div>
          <h2>Import &amp; Wiederherstellung</h2>
          <p>
            Jede .kochbuch-Datei wird zuerst entschlüsselt, auf Integrität geprüft und in einer Vorschau angezeigt. Ohne deine Bestätigung wird nichts überschrieben.
          </p>
        </div>
      </div>

      <div class="backup-form-row">
        <label class="backup-field">
          <span>.kochbuch-Datei auswählen</span>
          <input
            ref="fileInputRef"
            type="file"
            accept=".kochbuch,application/json"
            @change="handleFileSelected"
          />
        </label>

        <label class="backup-field">
          <span>Passwort der Datei</span>
          <input
            v-model="importPassword"
            type="password"
            autocomplete="current-password"
            placeholder="Passwort eingeben"
          />
        </label>
      </div>

      <div class="backup-actions">
        <button
          type="button"
          class="btn btn-secondary"
          :disabled="busy || !selectedFileBytes"
          @click="runAnalyzeImport"
        >
          {{ busyAction === 'analyze' ? 'Prüfe Datei...' : 'Datei prüfen & Vorschau laden' }}
        </button>
      </div>

      <!-- Vorschau nach erfolgreicher Analyse -->
      <div v-if="analyzed" class="backup-preview-box">
        <div class="backup-preview-header">
          <div>
            <h3>
              Vorschau:
              {{ analyzed.manifest.exportType === 'full-backup' ? 'Vollständiges Backup' : 'Geteilte Rezepte' }}
            </h3>
            <p>
              Erstellt am {{ formatDateTimeDe(analyzed.manifest.createdAt) }} ·
              Integritätsprüfung (SHA-256 &amp; AES-GCM) bestanden
            </p>
          </div>
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            @click="clearPreview"
          >
            Vorschau schließen
          </button>
        </div>

        <div class="backup-counts-grid">
          <span class="status-badge status-badge-muted">
            {{ analyzed.manifest.counts.recipes }} Rezepte
          </span>
          <span class="status-badge status-badge-muted">
            {{ analyzed.manifest.counts.familyMembers }} Personen
          </span>
          <span class="status-badge status-badge-muted">
            {{ analyzed.manifest.counts.weeklyPlans }} Wochenpläne
          </span>
          <span class="status-badge status-badge-muted">
            {{ analyzed.manifest.counts.cookingEvents }} Historie
          </span>
          <span class="status-badge status-badge-muted">
            {{ analyzed.manifest.counts.pantryItems }} Vorräte
          </span>
          <span class="status-badge status-badge-muted">
            {{ analyzed.manifest.counts.shoppingItems ?? 0 }} Einkaufsartikel
          </span>
          <span class="status-badge status-badge-muted">
            {{ analyzed.manifest.counts.mediaFiles }} Fotos
          </span>
        </div>

        <div v-if="analyzed.recipeAnalyses.length > 0" class="backup-recipe-preview-list">
          <h4>Rezepte im Archiv</h4>
          <div
            v-for="entry in analyzed.recipeAnalyses"
            :key="entry.importedRecipe.id"
            class="backup-preview-item"
          >
            <div class="backup-preview-item-info">
              <strong>{{ entry.importedRecipe.name }}</strong>
              <span v-if="entry.status === 'new'" class="status-badge status-badge-success">
                Neu
              </span>
              <span v-else-if="entry.status === 'unchanged'" class="status-badge status-badge-muted">
                Unverändert (wird übersprungen)
              </span>
              <span v-else-if="entry.status === 'conflict'" class="status-badge status-badge-accent">
                Konflikt mit vorhandenem Rezept
              </span>
              <span v-else class="status-badge backup-badge-warning">
                Mögliches Duplikat: {{ entry.similarMatches.map(m => m.name).join(', ') }}
              </span>
            </div>

            <div v-if="entry.status === 'conflict'" class="backup-conflict-select">
              <label>
                <span>Verhalten:</span>
                <select v-model="conflictChoices[entry.importedRecipe.id]">
                  <option value="keep">Vorhandenes Rezept behalten</option>
                  <option value="overwrite">Durch Import überschreiben</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        <!-- Selektiver Merge -->
        <div class="backup-import-mode-card">
          <h4>Option 1: Ausgewählte Daten hinzufügen / aktualisieren</h4>
          <p>Bestehende Daten bleiben erhalten; Konflikte folgen deiner Auswahl oben.</p>

          <div class="backup-section-toggles">
            <label v-if="analyzed.manifest.includedSections.recipes">
              <input v-model="mergeSections.recipes" type="checkbox" />
              Rezepte
            </label>
            <label v-if="analyzed.manifest.includedSections.family">
              <input v-model="mergeSections.family" type="checkbox" />
              Familie &amp; Vorlieben
            </label>
            <label v-if="analyzed.manifest.includedSections.weeklyPlans">
              <input v-model="mergeSections.weeklyPlans" type="checkbox" />
              Wochenpläne
            </label>
            <label v-if="analyzed.manifest.includedSections.cookingHistory">
              <input v-model="mergeSections.cookingHistory" type="checkbox" />
              Kochhistorie
            </label>
            <label v-if="analyzed.manifest.includedSections.pantry">
              <input v-model="mergeSections.pantry" type="checkbox" />
              Vorräte &amp; Lagerorte
            </label>
            <label v-if="analyzed.manifest.includedSections.shoppingList">
              <input v-model="mergeSections.shoppingList" type="checkbox" />
              Einkaufsliste
            </label>
          </div>

          <button
            type="button"
            class="btn btn-primary"
            :disabled="busy"
            @click="runSelectiveMerge"
          >
            {{ busyAction === 'merge' ? 'Importiere...' : 'Geprüften Import übernehmen' }}
          </button>
        </div>

        <!-- Vollständige Wiederherstellung -->
        <div
          v-if="analyzed.manifest.exportType === 'full-backup'"
          class="backup-import-mode-card is-danger"
        >
          <h4>Option 2: Vollständige Wiederherstellung (Gerätewechsel / Reset auf Backup)</h4>
          <p>
            Ersetzt alle aktuellen Kochbuchdaten auf diesem Gerät durch dieses Backup. Zuvor wird automatisch eine Sicherheitskopie deines jetzigen Bestands erstellt.
          </p>

          <div v-if="!confirmFullRestoreStep" class="backup-actions">
            <button
              type="button"
              class="btn btn-danger"
              :disabled="busy"
              @click="confirmFullRestoreStep = true"
            >
              Vollständige Wiederherstellung vorbereiten...
            </button>
          </div>

          <div v-else class="backup-confirm-box">
            <label class="backup-field">
              <span>Passwort für automatische Sicherheitskopie vor dem Überschreiben</span>
              <input
                v-model="safetySnapshotPassword"
                type="password"
                autocomplete="new-password"
                placeholder="Mind. 6 Zeichen"
              />
            </label>

            <div class="backup-actions">
              <button
                type="button"
                class="btn btn-secondary"
                :disabled="busy"
                @click="confirmFullRestoreStep = false"
              >
                Abbrechen
              </button>
              <button
                type="button"
                class="btn btn-danger-solid"
                :disabled="busy"
                @click="runFullRestore"
              >
                {{ busyAction === 'full-restore' ? 'Stelle wieder her...' : 'Sicherheitskopie erstellen & vollständig wiederherstellen' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </article>

    <!-- Sektion 4: Universal Recipe Converter (Offline) -->
    <UniversalConverterPanel
      :recipes="recipes"
      @imported="emit('restored')"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  BackupService,
  type AnalyzedBackup,
  type ConflictResolutionChoice,
} from '../services/backup-service';
import {
  exportBinaryFileOffline,
  sanitizeExportFilename,
} from '../services/file-transfer';
import type { Recipe } from '../services/recipe-repository';
import UniversalConverterPanel from './UniversalConverterPanel.vue';

interface LastBackupMeta {
  createdAt: string;
  recipeCount: number;
  sizeBytes: number;
}

const LAST_BACKUP_STORAGE_KEY = 'familienkochbuch.last-backup.v1';

const props = defineProps<{
  recipes: Recipe[];
}>();

const emit = defineEmits<{
  (e: 'restored'): void;
}>();

const backupService = new BackupService();

const busyAction = ref<'full-export' | 'share-export' | 'analyze' | 'merge' | 'full-restore' | null>(null);
const busy = computed(() => busyAction.value !== null);
const statusMessage = ref<string | null>(null);
const errorMessage = ref<string | null>(null);

// Full backup state
const fullBackupPassword = ref('');
const fullBackupPasswordConfirm = ref('');
const lastBackupInfo = ref<LastBackupMeta | null>(loadLastBackupMeta());

// Recipe share state
const selectedShareRecipeIds = ref<string[]>([]);
const shareIncludePreferences = ref(false);
const sharePassword = ref('');

// Import / Restore state
const fileInputRef = ref<HTMLInputElement | null>(null);
const selectedFileBytes = ref<Uint8Array | null>(null);
const selectedFileName = ref('');
const importPassword = ref('');
const analyzed = ref<AnalyzedBackup | null>(null);
const conflictChoices = ref<Record<string, ConflictResolutionChoice>>({});
const mergeSections = ref({
  recipes: true,
  family: true,
  weeklyPlans: true,
  cookingHistory: true,
  pantry: true,
  shoppingList: true,
});
const confirmFullRestoreStep = ref(false);
const safetySnapshotPassword = ref('');

function loadLastBackupMeta(): LastBackupMeta | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_BACKUP_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as LastBackupMeta) : null;
  } catch {
    return null;
  }
}

function saveLastBackupMeta(meta: LastBackupMeta): void {
  lastBackupInfo.value = meta;
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_BACKUP_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignorieren
  }
}

function formatDateTimeDe(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('de-DE', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(d);
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function selectAllRecipes(): void {
  selectedShareRecipeIds.value = props.recipes.map(r => r.id);
}

async function runFullBackup(): Promise<void> {
  errorMessage.value = null;
  statusMessage.value = null;

  if (fullBackupPassword.value.length < 6) {
    errorMessage.value = 'Bitte vergib ein Backup-Passwort mit mindestens 6 Zeichen.';
    return;
  }
  if (fullBackupPassword.value !== fullBackupPasswordConfirm.value) {
    errorMessage.value = 'Die beiden Passwörter stimmen nicht überein.';
    return;
  }

  busyAction.value = 'full-export';
  try {
    const { bytes, payload } = await backupService.exportFullBackup(
      fullBackupPassword.value,
    );
    const stamp = new Date().toISOString().slice(0, 10);
    const result = await exportBinaryFileOffline(
      bytes,
      `familienkochbuch-backup-${stamp}.kochbuch`,
      'application/octet-stream',
    );

    saveLastBackupMeta({
      createdAt: payload.manifest.createdAt,
      recipeCount: payload.manifest.counts.recipes,
      sizeBytes: bytes.byteLength,
    });

    fullBackupPassword.value = '';
    fullBackupPasswordConfirm.value = '';
    statusMessage.value = `Vollständiges Backup gespeichert (${result.locationLabel}, ${payload.manifest.counts.recipes} Rezepte, ${payload.manifest.counts.mediaFiles} Fotos).`;
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    busyAction.value = null;
  }
}

async function runRecipeShareExport(): Promise<void> {
  errorMessage.value = null;
  statusMessage.value = null;

  if (selectedShareRecipeIds.value.length === 0) {
    errorMessage.value = 'Bitte wähle mindestens ein Rezept zum Teilen aus.';
    return;
  }
  if (sharePassword.value.length < 6) {
    errorMessage.value = 'Bitte vergib ein Export-Passwort mit mindestens 6 Zeichen.';
    return;
  }

  busyAction.value = 'share-export';
  try {
    const { bytes, payload } = await backupService.exportRecipes(
      selectedShareRecipeIds.value,
      sharePassword.value,
      { includePreferences: shareIncludePreferences.value },
    );
    const baseName =
      payload.data.recipes.length === 1
        ? payload.data.recipes[0].name
        : `rezepte-${payload.data.recipes.length}`;
    const result = await exportBinaryFileOffline(
      bytes,
      sanitizeExportFilename(baseName, '.kochbuch'),
      'application/octet-stream',
    );

    sharePassword.value = '';
    statusMessage.value = `${payload.manifest.counts.recipes} Rezept(e) verschlüsselt gespeichert (${result.locationLabel}).`;
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    busyAction.value = null;
  }
}

async function handleFileSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  analyzed.value = null;
  confirmFullRestoreStep.value = false;
  errorMessage.value = null;

  if (!file) {
    selectedFileBytes.value = null;
    selectedFileName.value = '';
    return;
  }

  selectedFileName.value = file.name;
  selectedFileBytes.value = new Uint8Array(await file.arrayBuffer());
}

function clearPreview(): void {
  analyzed.value = null;
  confirmFullRestoreStep.value = false;
}

async function runAnalyzeImport(): Promise<void> {
  if (!selectedFileBytes.value) return;
  errorMessage.value = null;
  statusMessage.value = null;
  confirmFullRestoreStep.value = false;

  if (!importPassword.value) {
    errorMessage.value = 'Bitte gib das Passwort für die ausgewählte Datei ein.';
    return;
  }

  busyAction.value = 'analyze';
  try {
    const result = await backupService.analyzeBackup(
      selectedFileBytes.value,
      importPassword.value,
    );
    analyzed.value = result;

    const initialChoices: Record<string, ConflictResolutionChoice> = {};
    for (const entry of result.recipeAnalyses) {
      if (entry.status === 'conflict') {
        initialChoices[entry.importedRecipe.id] = 'keep';
      }
    }
    conflictChoices.value = initialChoices;

    mergeSections.value = {
      recipes: result.manifest.includedSections.recipes,
      family: result.manifest.includedSections.family,
      weeklyPlans: result.manifest.includedSections.weeklyPlans,
      cookingHistory: result.manifest.includedSections.cookingHistory,
      pantry: result.manifest.includedSections.pantry,
      shoppingList: Boolean(result.manifest.includedSections.shoppingList),
    };

    if (!safetySnapshotPassword.value) {
      safetySnapshotPassword.value = importPassword.value;
    }
  } catch (err) {
    analyzed.value = null;
    errorMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    busyAction.value = null;
  }
}

async function runSelectiveMerge(): Promise<void> {
  if (!analyzed.value) return;
  errorMessage.value = null;
  statusMessage.value = null;

  busyAction.value = 'merge';
  try {
    const report = await backupService.applyBackupImport(analyzed.value, {
      mode: 'merge',
      conflictResolutions: conflictChoices.value,
      includeSections: mergeSections.value,
    });

    statusMessage.value =
      `Import abgeschlossen: ${report.importedRecipes} neu, ` +
      `${report.updatedRecipes} aktualisiert, ${report.skippedRecipes} übersprungen, ` +
      `${report.restoredMedia} Foto(s) übernommen.`;
    analyzed.value = null;
    importPassword.value = '';
    if (fileInputRef.value) fileInputRef.value.value = '';
    selectedFileBytes.value = null;
    emit('restored');
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    busyAction.value = null;
  }
}

async function runFullRestore(): Promise<void> {
  if (!analyzed.value) return;
  errorMessage.value = null;
  statusMessage.value = null;

  if (safetySnapshotPassword.value.length < 6) {
    errorMessage.value =
      'Bitte gib für die automatische Sicherheitskopie vor dem Überschreiben ein Passwort mit mindestens 6 Zeichen ein.';
    return;
  }

  busyAction.value = 'full-restore';
  try {
    const report = await backupService.applyBackupImport(analyzed.value, {
      mode: 'full-restore',
      safetyBackupPassword: safetySnapshotPassword.value,
    });

    if (report.preRestoreSnapshotBytes) {
      const stamp = new Date().toISOString().slice(0, 10);
      await exportBinaryFileOffline(
        report.preRestoreSnapshotBytes,
        `sicherheitskopie-vor-wiederherstellung-${stamp}.kochbuch`,
        'application/octet-stream',
      );
    }

    statusMessage.value =
      `Vollständige Wiederherstellung erfolgreich: ${report.importedRecipes} Rezepte, ` +
      `${report.importedPantryItems} Vorräte und ${report.restoredMedia} Foto(s) wiederhergestellt. ` +
      `Eine Sicherheitskopie wurde vorab gespeichert.`;
    analyzed.value = null;
    confirmFullRestoreStep.value = false;
    importPassword.value = '';
    safetySnapshotPassword.value = '';
    if (fileInputRef.value) fileInputRef.value.value = '';
    selectedFileBytes.value = null;
    emit('restored');
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    busyAction.value = null;
  }
}
</script>

<style scoped>
.backup-view {
  max-width: 820px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.backup-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-5);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.backup-card-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
}

.backup-card-header h2 {
  font-size: var(--text-lg);
  margin-bottom: 4px;
}

.backup-card-header p,
.backup-hint,
.backup-last-meta {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.backup-last-meta {
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border-subtle);
}

.backup-form-row {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: var(--space-3);
}

.backup-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.backup-field > span {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-secondary);
}

.backup-field input {
  min-height: var(--touch-min);
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
}

.backup-select-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.backup-selection-count {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  margin-left: auto;
}

.backup-recipe-checklist {
  max-height: 220px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: var(--space-2);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.backup-check-item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  cursor: pointer;
}

.backup-toggle-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  cursor: pointer;
}

.backup-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.backup-preview-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin-top: var(--space-2);
  padding: var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-primary-border);
  background: var(--color-bg-elevated);
}

.backup-preview-header {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
}

.backup-preview-header p {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.backup-counts-grid {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.backup-recipe-preview-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.backup-preview-item {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
}

.backup-preview-item-info {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.backup-conflict-select label {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
}

.backup-conflict-select select {
  min-height: 38px;
  padding: 4px 8px;
}

.backup-badge-warning {
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
}

.backup-import-mode-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
}

.backup-import-mode-card.is-danger {
  border-color: var(--color-danger-border);
  background: var(--color-danger-soft);
}

.backup-import-mode-card p {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.backup-section-toggles {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  font-size: var(--text-sm);
}

.backup-section-toggles label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.backup-confirm-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.backup-error-banner {
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-size: var(--text-sm);
}

.backup-empty-note {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}
</style>
