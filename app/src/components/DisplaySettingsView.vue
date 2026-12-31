<template>
  <section class="settings-view" aria-label="Darstellungs- und Erinnerungseinstellungen">
    <div class="settings-card">
      <div class="settings-intro">
        <h2>Persönliche Darstellung</h2>
        <p>
          Diese Einstellungen verändern nur die Anzeige auf diesem Gerät. Gespeicherte Rezepte, Mengen und Pläne bleiben unverändert.
        </p>
      </div>

      <div class="settings-group">
        <h3>Erscheinungsbild</h3>
        <div class="settings-options-grid">
          <button
            v-for="opt in themeOptions"
            :key="opt.value"
            type="button"
            class="settings-option-btn"
            :class="{ 'is-selected': settings.theme === opt.value }"
            :aria-pressed="settings.theme === opt.value"
            @click="updateField('theme', opt.value)"
          >
            <strong>{{ opt.label }}</strong>
            <span>{{ opt.hint }}</span>
          </button>
        </div>
      </div>

      <div class="settings-group">
        <h3>Schriftgröße</h3>
        <div class="settings-options-grid is-three">
          <button
            v-for="opt in fontSizeOptions"
            :key="opt.value"
            type="button"
            class="settings-option-btn"
            :class="{ 'is-selected': settings.fontSize === opt.value }"
            :aria-pressed="settings.fontSize === opt.value"
            @click="updateField('fontSize', opt.value)"
          >
            <strong>{{ opt.label }}</strong>
            <span>{{ opt.hint }}</span>
          </button>
        </div>
      </div>

      <div class="settings-group">
        <h3>Bildgröße in Karten</h3>
        <div class="settings-options-grid is-three">
          <button
            v-for="opt in imageSizeOptions"
            :key="opt.value"
            type="button"
            class="settings-option-btn"
            :class="{ 'is-selected': settings.imageSize === opt.value }"
            :aria-pressed="settings.imageSize === opt.value"
            @click="updateField('imageSize', opt.value)"
          >
            <strong>{{ opt.label }}</strong>
            <span>{{ opt.hint }}</span>
          </button>
        </div>
      </div>

      <div class="settings-group">
        <h3>Kartenabstand &amp; Dichte</h3>
        <div class="settings-options-grid">
          <button
            v-for="opt in densityOptions"
            :key="opt.value"
            type="button"
            class="settings-option-btn"
            :class="{ 'is-selected': settings.cardDensity === opt.value }"
            :aria-pressed="settings.cardDensity === opt.value"
            @click="updateField('cardDensity', opt.value)"
          >
            <strong>{{ opt.label }}</strong>
            <span>{{ opt.hint }}</span>
          </button>
        </div>
      </div>

      <div class="settings-footer">
        <span v-if="savedNotice" class="status-badge status-badge-success">
          Darstellung gespeichert
        </span>
        <button
          type="button"
          class="btn btn-secondary"
          @click="resetDefaults"
        >
          Auf Standard zurücksetzen
        </button>
      </div>
    </div>

    <div class="settings-card">
      <div class="settings-intro">
        <h2>Lokale Essensplan-Erinnerungen (Offline)</h2>
        <p>
          Erinnert dich lokal auf diesem Gerät an geplante Gerichte (z. B. „Heute ist Linsensuppe geplant.“). An leeren Tagen ohne Planung wird keine Benachrichtigung gesendet.
        </p>
      </div>

      <div class="reminder-toggle-row">
        <div class="reminder-toggle-copy">
          <strong>Tägliche Erinnerung aktivieren</strong>
          <span>Standardmäßig ausgeschaltet · funktioniert komplett ohne Internet.</span>
        </div>

        <button
          type="button"
          role="switch"
          class="reminder-switch-btn"
          :class="{ 'is-on': reminderSettings.enabled }"
          :aria-checked="reminderSettings.enabled"
          :disabled="reminderBusy"
          @click="toggleReminders"
        >
          {{ reminderSettings.enabled ? 'Aktiv' : 'Aus' }}
        </button>
      </div>

      <div class="reminder-time-row">
        <label for="meal-reminder-time">Uhrzeit der Erinnerung</label>
        <input
          id="meal-reminder-time"
          type="time"
          class="reminder-time-input tabular-nums"
          :value="reminderTimeValue"
          :disabled="reminderBusy"
          @change="handleReminderTimeChange"
        />
      </div>

      <div
        v-if="reminderPermission !== 'unsupported' && reminderSettings.enabled && reminderPermission !== 'granted'"
        class="reminder-permission-box"
      >
        <p v-if="reminderPermission === 'denied'">
          Benachrichtigungen sind auf diesem Gerät blockiert. Bitte erlaube sie in den Android-App-Einstellungen, damit Erinnerungen erscheinen können.
        </p>
        <p v-else>
          Für Erinnerungen ab Android 13 wird einmalig die Benachrichtigungs-Berechtigung benötigt.
        </p>

        <button
          type="button"
          class="btn btn-secondary btn-sm"
          :disabled="reminderBusy"
          @click="requestPermissionNow"
        >
          Berechtigung prüfen / anfragen
        </button>
      </div>

      <p v-if="reminderStatusMessage" class="status-badge status-badge-success" role="status">
        {{ reminderStatusMessage }}
      </p>
    </div>

    <div class="settings-card">
      <div class="settings-intro">
        <h2>Vorrats-Benachrichtigungen (Offline)</h2>
        <p>
          Informiert dich lokal auf diesem Gerät, wenn für heute oder diese Woche Zutaten fehlen. Keine doppelten Meldungen, solange sich der Fehlbestand nicht wesentlich ändert.
        </p>
      </div>

      <div class="reminder-toggle-row">
        <div class="reminder-toggle-copy">
          <strong>Vorrats-Benachrichtigungen aktivieren</strong>
          <span>Standardmäßig ausgeschaltet · rein lokal ohne Server.</span>
        </div>

        <button
          type="button"
          role="switch"
          class="reminder-switch-btn"
          :class="{ 'is-on': pantryAlertSettings.enabled }"
          :aria-checked="pantryAlertSettings.enabled"
          :disabled="pantryAlertBusy"
          @click="togglePantryAlerts"
        >
          {{ pantryAlertSettings.enabled ? 'Aktiv' : 'Aus' }}
        </button>
      </div>

      <div class="settings-group">
        <h3>Bereich</h3>
        <div class="settings-options">
          <button
            v-for="opt in pantryAlertScopeOptions"
            :key="opt.value"
            type="button"
            class="settings-option-btn"
            :class="{ 'is-active': pantryAlertSettings.scope === opt.value }"
            :aria-pressed="pantryAlertSettings.scope === opt.value"
            :disabled="pantryAlertBusy"
            @click="updatePantryAlertScope(opt.value)"
          >
            <strong>{{ opt.label }}</strong>
            <span>{{ opt.hint }}</span>
          </button>
        </div>
      </div>

      <div class="reminder-time-row">
        <label for="pantry-alert-time">Erinnerungszeit</label>
        <input
          id="pantry-alert-time"
          type="time"
          class="reminder-time-input tabular-nums"
          :value="pantryAlertTimeValue"
          :disabled="pantryAlertBusy"
          @change="handlePantryAlertTimeChange"
        />
      </div>

      <p v-if="pantryAlertStatusMessage" class="status-badge status-badge-success" role="status">
        {{ pantryAlertStatusMessage }}
      </p>
    </div>

    <div class="settings-card">
      <div class="settings-intro">
        <h2>Vorratsverbrauch beim Kochen</h2>
        <p>
          Zutaten werden ausschließlich dann vom Vorrat abgebucht, wenn du ein Gericht ausdrücklich als „Gekocht“ markierst. Beim Planen oder Ansehen erfolgt kein Abzug.
        </p>
      </div>

      <div class="reminder-toggle-row">
        <div class="reminder-toggle-copy">
          <strong>Zutaten beim Kochen automatisch abbuchen</strong>
          <span>
            {{
              pantryCookingSettings.confirmedAt
                ? 'Skaliert Mengen nach gekochten Portionen und prüft Einheiten (z. B. g/kg, l/ml).'
                : 'Vor der ersten Nutzung auf diesem Gerät einmalig bestätigen.'
            }}
          </span>
        </div>

        <button
          type="button"
          role="switch"
          class="reminder-switch-btn"
          :class="{ 'is-on': pantryCookingSettings.enabled }"
          :aria-checked="pantryCookingSettings.enabled"
          @click="handleTogglePantryCooking"
        >
          {{ pantryCookingSettings.enabled ? 'Aktiv' : 'Aus' }}
        </button>
      </div>

      <div
        v-if="pendingPantryEnableConfirm"
        class="reminder-permission-box"
        role="region"
        aria-label="Automatischen Vorratsabzug bestätigen"
      >
        <p>
          <strong>Erstmalige Bestätigung:</strong>
          Wenn du diese Funktion aktivierst, schlägt dir die App beim Markieren als „Gekocht“ passende Vorratsartikel vor und zieht bestätigte Mengen automatisch ab. Fehlende Artikel werden niemals automatisch angelegt.
        </p>
        <div class="pantry-confirm-actions">
          <button
            type="button"
            class="btn btn-primary btn-sm"
            @click="confirmEnablePantryCooking"
          >
            Bestätigen &amp; aktivieren
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="pendingPantryEnableConfirm = false"
          >
            Abbrechen
          </button>
        </div>
      </div>

      <template v-if="pantryCookingSettings.enabled">
        <div class="reminder-toggle-row">
          <div class="reminder-toggle-copy">
            <strong>Negativen Vorratsbestand erlauben</strong>
            <span>
              Aus = Bestand sinkt höchstens auf 0 und fehlende Mengen werden vermerkt.
            </span>
          </div>

          <button
            type="button"
            role="switch"
            class="reminder-switch-btn"
            :class="{ 'is-on': pantryCookingSettings.allowNegativeStock }"
            :aria-checked="pantryCookingSettings.allowNegativeStock"
            @click="togglePantrySubOption('allowNegativeStock')"
          >
            {{ pantryCookingSettings.allowNegativeStock ? 'Aktiv' : 'Aus' }}
          </button>
        </div>

        <div class="reminder-toggle-row">
          <div class="reminder-toggle-copy">
            <strong>Kompakte Abzugsmeldung anzeigen</strong>
            <span>
              Zeigt direkt nach dem Kochen kurz an, welche Vorräte reduziert wurden.
            </span>
          </div>

          <button
            type="button"
            role="switch"
            class="reminder-switch-btn"
            :class="{ 'is-on': pantryCookingSettings.showCompactSummary }"
            :aria-checked="pantryCookingSettings.showCompactSummary"
            @click="togglePantrySubOption('showCompactSummary')"
          >
            {{ pantryCookingSettings.showCompactSummary ? 'Aktiv' : 'Aus' }}
          </button>
        </div>
      </template>
    </div>

    <div class="settings-card">
      <div class="settings-intro">
        <h2>Mahlzeiten &amp; Gerichtsfelder</h2>
        <p>
          Aktiviere oder deaktiviere ganze Mahlzeiten (z. B. Frühstück, Mittagessen, Abendessen, Snack) und passe ihre Gerichtsfelder flexibel an euren Familienalltag an.
        </p>
      </div>

      <div class="settings-footer">
        <button
          type="button"
          class="btn btn-primary"
          @click="emit('open-meal-config')"
        >
          Mahlzeiten konfigurieren
        </button>
      </div>
    </div>

    <div class="settings-card">
      <div class="settings-intro">
        <h2>Produkterkennung &amp; Datenquellen</h2>
        <p>
          Barcode-Scanner (EAN-13, EAN-8, UPC-A, UPC-E, Produkt-QR) und Verpackungs-Texterkennung arbeiten mit gebündelten Modellen vollständig offline auf diesem Gerät – getrennt vom QR-Code für die Familien-Synchronisierung.
        </p>
      </div>

      <div class="reminder-permission-box">
        <p>
          <strong>Freiwilliger Online-Abruf (Open Food Facts API v3):</strong>
          Produktinformationen werden ausschließlich nach bewusstem Antippen abgerufen. Dabei wird nur die gescannte Produktnummer übermittelt – niemals eigene Fotos oder Familiendaten.
        </p>
        <p>
          <strong>Quellen- &amp; Lizenzhinweis:</strong>
          Produktdaten stammen – sofern abgerufen – von Open Food Facts (Open Database License ODbL / Database Contents License DbCL 1.0); Produktfotos stehen unter Creative Commons Attribution-ShareAlike (CC BY-SA).
        </p>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import {
  DEFAULT_UPGRADED_PANTRY_COOKING_SETTINGS,
  type PantryCookingDeductionSettings,
} from '../services/cooking-consumption-types';
import {
  DEFAULT_DISPLAY_SETTINGS,
  loadDisplaySettings,
  saveDisplaySettings,
  type CardDensitySetting,
  type DisplaySettings,
  type FontSizeSetting,
  type ImageSizeSetting,
  type ThemeSetting,
} from '../services/display-settings';
import {
  checkMealReminderPermission,
  formatMealReminderTime,
  loadMealReminderSettings,
  parseMealReminderTimeInput,
  requestMealReminderPermission,
  saveMealReminderSettings,
  syncMealRemindersFromDatabase,
  type MealReminderSettings,
  type NotificationPermissionState,
} from '../services/meal-reminder-service';
import {
  formatPantryAlertTime,
  loadPantryAlertSettings,
  parsePantryAlertTimeInput,
  savePantryAlertSettings,
  type PantryAlertScope,
  type PantryAlertSettings,
} from '../services/pantry-alert-service';

const props = withDefaults(
  defineProps<{
    pantryCookingSettings?: PantryCookingDeductionSettings;
  }>(),
  {
    pantryCookingSettings: () => ({ ...DEFAULT_UPGRADED_PANTRY_COOKING_SETTINGS }),
  },
);

const emit = defineEmits<{
  (e: 'open-meal-config'): void;
  (e: 'update-pantry-cooking-settings', next: PantryCookingDeductionSettings): void;
  (e: 'confirm-enable-pantry-cooking'): void;
  (e: 'pantry-alerts-changed', next: PantryAlertSettings): void;
}>();

const settings = ref<DisplaySettings>(loadDisplaySettings());
const savedNotice = ref(false);
const pendingPantryEnableConfirm = ref(false);

const reminderSettings = ref<MealReminderSettings>(loadMealReminderSettings());
const reminderPermission = ref<NotificationPermissionState>('unsupported');
const reminderBusy = ref(false);
const reminderStatusMessage = ref<string | null>(null);

const reminderTimeValue = computed(() =>
  formatMealReminderTime(reminderSettings.value),
);

const pantryAlertSettings = ref<PantryAlertSettings>(loadPantryAlertSettings());
const pantryAlertBusy = ref(false);
const pantryAlertStatusMessage = ref<string | null>(null);
const pantryAlertTimeValue = computed(() =>
  formatPantryAlertTime(pantryAlertSettings.value),
);
const pantryAlertScopeOptions: Array<{ value: PantryAlertScope; label: string; hint: string }> = [
  { value: 'today', label: 'Nur heute', hint: 'Heutige Mahlzeiten prüfen' },
  { value: 'week', label: 'Nur Woche', hint: 'Wochenplan gesamt prüfen' },
  { value: 'both', label: 'Beide Bereiche', hint: 'Heute & Woche kombiniert' },
];

const themeOptions: Array<{ value: ThemeSetting; label: string; hint: string }> = [
  { value: 'warm', label: 'Warmes Kochbuch', hint: 'Helles Creme mit Salbeigrün' },
  { value: 'dark', label: 'Dunkles Design', hint: 'Augenschonend bei wenig Licht' },
];

const fontSizeOptions: Array<{ value: FontSizeSetting; label: string; hint: string }> = [
  { value: 'normal', label: 'Normal', hint: '100 % Standardschrift' },
  { value: 'large', label: 'Groß', hint: '112 % – besser lesbar' },
  { value: 'xlarge', label: 'Sehr groß', hint: '125 % – maximale Lesbarkeit' },
];

const imageSizeOptions: Array<{ value: ImageSizeSetting; label: string; hint: string }> = [
  { value: 'compact', label: 'Kompakt', hint: 'Breitbild 16:9, spart Platz' },
  { value: 'normal', label: 'Standard', hint: 'Ausgewogenes 4:3-Format' },
  { value: 'large', label: 'Groß', hint: 'Quadratisch 1:1 mit Fokus aufs Foto' },
];

const densityOptions: Array<{ value: CardDensitySetting; label: string; hint: string }> = [
  { value: 'comfortable', label: 'Komfortabel', hint: 'Luftige Abstände in Listen' },
  { value: 'compact', label: 'Kompakt', hint: 'Mehr Einträge auf einen Blick' },
];

function updateField<K extends keyof DisplaySettings>(
  key: K,
  value: DisplaySettings[K],
): void {
  settings.value = saveDisplaySettings({
    ...settings.value,
    [key]: value,
  });
  savedNotice.value = true;
}

function resetDefaults(): void {
  settings.value = saveDisplaySettings({ ...DEFAULT_DISPLAY_SETTINGS });
  savedNotice.value = true;
}

async function applyAndSyncReminders(next: MealReminderSettings): Promise<void> {
  reminderBusy.value = true;
  reminderStatusMessage.value = null;

  try {
    reminderSettings.value = saveMealReminderSettings(next);

    if (next.enabled && reminderPermission.value === 'prompt') {
      reminderPermission.value = await requestMealReminderPermission();
    } else {
      reminderPermission.value = await checkMealReminderPermission();
    }

    const syncResult = await syncMealRemindersFromDatabase(reminderSettings.value);
    if (!reminderSettings.value.enabled) {
      reminderStatusMessage.value = 'Erinnerungen deaktiviert.';
    } else if (reminderPermission.value === 'unsupported') {
      reminderStatusMessage.value =
        `Einstellung gespeichert (${formatMealReminderTime(reminderSettings.value)} Uhr) – Benachrichtigungen werden auf Android geplant.`;
    } else if (reminderPermission.value === 'denied') {
      reminderStatusMessage.value =
        'Einstellung gespeichert, aber Android-Benachrichtigungen sind noch blockiert.';
    } else {
      reminderStatusMessage.value = syncResult.scheduledCount > 0
        ? `${syncResult.scheduledCount} bevorstehende Erinnerung(en) für ${formatMealReminderTime(reminderSettings.value)} Uhr geplant.`
        : `Aktiv für ${formatMealReminderTime(reminderSettings.value)} Uhr (derzeit keine offenen Mahlzeiten in den nächsten 14 Tagen).`;
    }
  } finally {
    reminderBusy.value = false;
  }
}

async function toggleReminders(): Promise<void> {
  await applyAndSyncReminders({
    ...reminderSettings.value,
    enabled: !reminderSettings.value.enabled,
  });
}

async function applyPantryAlertSettings(next: PantryAlertSettings): Promise<void> {
  pantryAlertBusy.value = true;
  pantryAlertStatusMessage.value = null;
  try {
    pantryAlertSettings.value = savePantryAlertSettings(next);
    if (next.enabled && reminderPermission.value === 'prompt') {
      reminderPermission.value = await requestMealReminderPermission();
    } else {
      reminderPermission.value = await checkMealReminderPermission();
    }
    emit('pantry-alerts-changed', pantryAlertSettings.value);
    if (!pantryAlertSettings.value.enabled) {
      pantryAlertStatusMessage.value = 'Vorrats-Benachrichtigungen deaktiviert.';
    } else if (reminderPermission.value === 'unsupported') {
      pantryAlertStatusMessage.value =
        `Einstellung gespeichert (${formatPantryAlertTime(pantryAlertSettings.value)} Uhr) – Benachrichtigungen werden auf Android geplant.`;
    } else if (reminderPermission.value === 'denied') {
      pantryAlertStatusMessage.value =
        'Einstellung gespeichert, aber Android-Benachrichtigungen sind noch blockiert.';
    } else {
      pantryAlertStatusMessage.value =
        `Aktiv für ${formatPantryAlertTime(pantryAlertSettings.value)} Uhr.`;
    }
  } finally {
    pantryAlertBusy.value = false;
  }
}

async function togglePantryAlerts(): Promise<void> {
  await applyPantryAlertSettings({
    ...pantryAlertSettings.value,
    enabled: !pantryAlertSettings.value.enabled,
  });
}

async function updatePantryAlertScope(scope: PantryAlertScope): Promise<void> {
  await applyPantryAlertSettings({
    ...pantryAlertSettings.value,
    scope,
  });
}

async function handlePantryAlertTimeChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const parsed = parsePantryAlertTimeInput(input.value, pantryAlertSettings.value);
  await applyPantryAlertSettings({
    ...pantryAlertSettings.value,
    hour: parsed.hour,
    minute: parsed.minute,
  });
}

async function handleReminderTimeChange(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const parsed = parseMealReminderTimeInput(input.value, reminderSettings.value);
  await applyAndSyncReminders({
    ...reminderSettings.value,
    hour: parsed.hour,
    minute: parsed.minute,
  });
}

async function requestPermissionNow(): Promise<void> {
  reminderBusy.value = true;
  try {
    reminderPermission.value = await requestMealReminderPermission();
    if (reminderSettings.value.enabled && reminderPermission.value === 'granted') {
      await applyAndSyncReminders(reminderSettings.value);
    }
  } finally {
    reminderBusy.value = false;
  }
}

function handleTogglePantryCooking(): void {
  if (!props.pantryCookingSettings.enabled && props.pantryCookingSettings.confirmedAt === null) {
    pendingPantryEnableConfirm.value = !pendingPantryEnableConfirm.value;
    return;
  }
  pendingPantryEnableConfirm.value = false;
  emit('update-pantry-cooking-settings', {
    ...props.pantryCookingSettings,
    enabled: !props.pantryCookingSettings.enabled,
  });
}

function confirmEnablePantryCooking(): void {
  pendingPantryEnableConfirm.value = false;
  emit('confirm-enable-pantry-cooking');
}

function togglePantrySubOption(
  field: 'allowNegativeStock' | 'showCompactSummary',
): void {
  emit('update-pantry-cooking-settings', {
    ...props.pantryCookingSettings,
    [field]: !props.pantryCookingSettings[field],
  });
}

onMounted(async () => {
  reminderPermission.value = await checkMealReminderPermission();
});
</script>

<style scoped>
.settings-view {
  max-width: 780px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.settings-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-5);
  padding: var(--space-5);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.settings-intro h2 {
  font-size: var(--text-lg);
  margin-bottom: 4px;
}

.settings-intro p {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.settings-group {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.settings-group h3 {
  font-size: var(--text-base);
  color: var(--color-text-primary);
}

.settings-options-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
  gap: var(--space-2);
}

.settings-options-grid.is-three {
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
}

.settings-option-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 3px;
  min-height: var(--touch-min);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-elevated);
  text-align: left;
}

.settings-option-btn:hover {
  border-color: var(--color-primary-border);
}

.settings-option-btn.is-selected {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
}

.settings-option-btn strong {
  font-size: var(--text-base);
}

.settings-option-btn span {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.settings-option-btn.is-selected span {
  color: var(--color-primary-text);
}

.settings-footer {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-border-subtle);
}

.reminder-toggle-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.reminder-toggle-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.reminder-toggle-copy span {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.reminder-switch-btn {
  min-width: 84px;
  min-height: var(--touch-min);
  padding: 8px 16px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  font-weight: 700;
}

.reminder-switch-btn.is-on {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
}

.reminder-time-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.reminder-time-row label {
  font-weight: 600;
}

.reminder-time-input {
  min-height: var(--touch-min);
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  font-size: var(--text-base);
}

.reminder-permission-box {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-accent-border);
  background: var(--color-accent-soft);
  font-size: var(--text-sm);
}

.pantry-confirm-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
