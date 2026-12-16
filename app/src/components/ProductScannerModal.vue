<template>
  <div
    class="modal-overlay scanner-overlay"
    role="dialog"
    aria-modal="true"
    aria-labelledby="product-scanner-modal-title"
    @click.self="handleClose"
  >
    <div class="modal-content scanner-modal">
      <div class="scanner-modal-header">
        <div>
          <h2 id="product-scanner-modal-title">Produkt erfassen &amp; scannen</h2>
          <p class="scanner-modal-subtitle">
            Barcode, QR-Code, Verpackungsfoto (OCR) oder bekannte Produkte · funktioniert komplett offline.
          </p>
        </div>
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          aria-label="Produkterfassung schließen"
          @click="handleClose"
        >
          ✕
        </button>
      </div>

      <!-- Modus-Tabs -->
      <div class="scanner-tabs" role="tablist" aria-label="Erfassungsart wählen">
        <button
          type="button"
          role="tab"
          class="btn btn-sm"
          :class="activeMode === 'barcode' ? 'btn-primary' : 'btn-secondary'"
          :aria-selected="activeMode === 'barcode'"
          @click="switchMode('barcode')"
        >
          Barcode / QR
        </button>
        <button
          type="button"
          role="tab"
          class="btn btn-sm"
          :class="activeMode === 'ocr' ? 'btn-primary' : 'btn-secondary'"
          :aria-selected="activeMode === 'ocr'"
          @click="switchMode('ocr')"
        >
          Foto &amp; Text (OCR)
        </button>
        <button
          type="button"
          role="tab"
          class="btn btn-sm"
          :class="activeMode === 'history' ? 'btn-primary' : 'btn-secondary'"
          :aria-selected="activeMode === 'history'"
          @click="switchMode('history')"
        >
          Bekannte Produkte ({{ historyEntries.length }})
        </button>
      </div>

      <!-- Tab 1: Barcode / QR -->
      <section v-if="activeMode === 'barcode'" class="scanner-panel" aria-label="Barcode und QR-Code scannen">
        <div class="scanner-actions-row">
          <button
            type="button"
            class="btn btn-primary"
            :disabled="scanBusy || savingBusy"
            @click="startCameraBarcodeScan"
          >
            {{ webStreamActive ? 'Live-Kamera aktiv' : 'Kamera-Scanner starten' }}
          </button>
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="scanBusy || savingBusy"
            @click="scanBarcodeFromPhoto('camera')"
          >
            Barcode abfotografieren
          </button>
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="scanBusy || savingBusy"
            @click="scanBarcodeFromPhoto('gallery')"
          >
            Aus Galerie wählen
          </button>
        </div>

        <!-- Browser-Fallback Live-Kamera -->
        <div v-if="webStreamActive" class="scanner-web-camera-box">
          <video
            ref="webVideoRef"
            class="scanner-web-video"
            autoplay
            playsinline
            muted
          ></video>
          <div class="scanner-web-camera-bar">
            <span>Halte Barcode (EAN/UPC) oder Produkt-QR ruhig vor die Kamera…</span>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              @click="stopWebCamera"
            >
              Kamera stoppen
            </button>
          </div>
        </div>

        <div class="scanner-barcode-input-row">
          <label class="scanner-field scanner-field-grow">
            <span>Produktnummer / Barcode (EAN-13, EAN-8, UPC-A, UPC-E, QR)</span>
            <input
              v-model="draft.barcode"
              type="text"
              maxlength="240"
              placeholder="z. B. 4001234567890"
              class="tabular-nums"
              @keyup.enter="applyManualBarcodeLookup"
            />
          </label>
          <button
            type="button"
            class="btn btn-secondary scanner-check-btn"
            :disabled="scanBusy || !draft.barcode.trim()"
            @click="applyManualBarcodeLookup"
          >
            Prüfen &amp; lokal suchen
          </button>
        </div>

        <!-- Barcode-Validierung & Warnungen -->
        <div
          v-if="barcodeValidation && barcodeValidation.rawValue"
          class="scanner-validation-box"
          :class="{
            'is-danger': barcodeValidation.isPairingQrCode,
            'is-warning': !barcodeValidation.isPairingQrCode && Boolean(barcodeValidation.warning),
            'is-ok': !barcodeValidation.isPairingQrCode && !barcodeValidation.warning,
          }"
          role="status"
        >
          <strong>{{ barcodeValidation.displayLabel }}</strong>
          <span v-if="barcodeValidation.extractedGtin && barcodeValidation.extractedGtin !== barcodeValidation.rawValue">
            · Erkannte GTIN: <span class="tabular-nums">{{ barcodeValidation.extractedGtin }}</span>
          </span>
          <p v-if="barcodeValidation.warning">{{ barcodeValidation.warning }}</p>
        </div>

        <p v-if="offlineLookupBadge" class="status-badge status-badge-success">
          {{ offlineLookupBadge }}
        </p>

        <!-- Bewusster Online-Abruf (Opt-in per Klick) -->
        <div
          v-if="canFetchOnline && !barcodeValidation?.isPairingQrCode"
          class="scanner-online-box"
        >
          <div class="scanner-online-head">
            <div>
              <strong>Optionaler Online-Abruf (Open Food Facts API v3)</strong>
              <p class="scanner-hint">
                Wird nur durch diesen Klick ausgelöst. Es wird ausschließlich die Barcode-Nummer
                <span class="tabular-nums">{{ effectiveLookupGtin }}</span> übertragen – keine Fotos und keine Familiendaten.
              </p>
            </div>
            <button
              type="button"
              class="btn btn-secondary"
              :disabled="onlineBusy || savingBusy"
              @click="fetchFromOpenFoodFacts"
            >
              {{ onlineBusy ? 'Ruft ab…' : 'Produktdaten online abrufen' }}
            </button>
          </div>

          <label class="scanner-checkbox-row">
            <input
              v-model="downloadRemotePhotoOnLookup"
              type="checkbox"
              :disabled="onlineBusy"
            />
            <span>Falls verfügbar, Produktfoto einmalig verschlüsselt lokal speichern (CC BY-SA)</span>
          </label>

          <p v-if="onlineStatusMessage" class="scanner-online-status">{{ onlineStatusMessage }}</p>
          <p v-if="onlineErrorMessage" class="scanner-error-inline" role="alert">{{ onlineErrorMessage }}</p>
        </div>
      </section>

      <!-- Tab 2: Foto & Verpackungstext (OCR) -->
      <section v-if="activeMode === 'ocr'" class="scanner-panel" aria-label="Verpackungstext mit Kamera erkennen">
        <div class="scanner-actions-row">
          <button
            type="button"
            class="btn btn-primary"
            :disabled="scanBusy || savingBusy"
            @click="runPackagingOcrFromPhoto('camera')"
          >
            Verpackung fotografieren
          </button>
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="scanBusy || savingBusy"
            @click="runPackagingOcrFromPhoto('gallery')"
          >
            Verpackungsfoto aus Galerie
          </button>
        </div>

        <p class="scanner-hint">
          Die Texterkennung läuft auf Android komplett offline auf dem Gerät (ML Kit). Alle erkannten Felder bleiben frei bearbeitbar.
        </p>

        <div v-if="ocrResult" class="scanner-ocr-warnings">
          <div class="scanner-ocr-confidence-row">
            <span class="status-badge status-badge-muted">
              Name: {{ confidenceLabel(ocrResult.nameConfidence) }}
            </span>
            <span v-if="ocrResult.brand" class="status-badge status-badge-muted">
              Hersteller: {{ confidenceLabel(ocrResult.brandConfidence) }}
            </span>
            <span v-if="ocrResult.bestBeforeDate" class="status-badge status-badge-muted">
              MHD: {{ confidenceLabel(ocrResult.bestBeforeConfidence) }}
            </span>
          </div>
          <ul v-if="ocrResult.warnings.length > 0" class="scanner-warning-list">
            <li v-for="(warn, idx) in ocrResult.warnings" :key="idx">{{ warn }}</li>
          </ul>
        </div>

        <div class="scanner-ocr-raw-box">
          <label class="scanner-field">
            <span>Erkannter Verpackungstext (bei Bedarf korrigieren oder einfügen)</span>
            <textarea
              v-model="ocrRawText"
              rows="4"
              placeholder="Nach dem Fotografieren erscheint hier der erkannte Text. Du kannst ihn auch manuell einfügen und neu auslesen."
            ></textarea>
          </label>
          <div class="scanner-ocr-raw-actions">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="!ocrRawText.trim()"
              @click="reparseOcrTextarea"
            >
              Text neu auslesen &amp; übernehmen
            </button>
          </div>
        </div>
      </section>

      <!-- Tab 3: Bekannte Produkte (Verlauf / Cache) -->
      <section v-if="activeMode === 'history'" class="scanner-panel" aria-label="Bekannte Produkte">
        <div class="scanner-history-search">
          <input
            v-model="historySearch"
            type="search"
            placeholder="Bekannte Produkte durchsuchen (Name, Marke, Barcode)…"
            aria-label="Bekannte Produkte durchsuchen"
            @input="loadProductHistory"
          />
        </div>

        <div v-if="historyLoading" class="scanner-empty-hint">
          Produktverlauf wird geladen…
        </div>
        <div v-else-if="historyEntries.length === 0" class="scanner-empty-hint">
          Noch keine passenden bekannten Produkte gespeichert. Nach dem ersten Scan oder Anlegen erscheinen Produkte hier für schnelle Nachbuchungen.
        </div>
        <ul v-else class="scanner-history-list">
          <li
            v-for="entry in historyEntries"
            :key="entry.catalogItem.id"
            class="scanner-history-row"
          >
            <div class="scanner-history-thumb">
              <img
                v-if="entry.catalogItem.product_photo_id && historyPhotoPreviews[entry.catalogItem.product_photo_id]"
                :src="historyPhotoPreviews[entry.catalogItem.product_photo_id]"
                :alt="entry.catalogItem.name"
              />
              <span v-else aria-hidden="true">📦</span>
            </div>

            <div class="scanner-history-info">
              <strong>{{ entry.catalogItem.name }}</strong>
              <p class="scanner-history-meta">
                <template v-if="entry.catalogItem.brand">{{ entry.catalogItem.brand }}</template>
                <template v-if="entry.catalogItem.default_quantity !== null || entry.catalogItem.default_unit">
                  <span v-if="entry.catalogItem.brand"> · </span>
                  Packung: {{ formatQty(entry.catalogItem.default_quantity) }} {{ entry.catalogItem.default_unit }}
                </template>
                <template v-if="entry.catalogItem.barcode">
                  <span> · EAN {{ entry.catalogItem.barcode }}</span>
                </template>
              </p>
              <p class="scanner-history-stock">
                <template v-if="entry.pantryEntryCount > 0">
                  Aktuell im Vorrat:
                  <strong class="tabular-nums">
                    {{ formatQty(entry.totalPantryQuantity) }} {{ entry.pantryUnit }}
                  </strong>
                  <span v-if="entry.pantryEntryCount > 1"> ({{ entry.pantryEntryCount }} Einträge)</span>
                </template>
                <template v-else>
                  Aktuell nicht im Vorrat
                </template>
              </p>
            </div>

            <button
              type="button"
              class="btn btn-primary btn-sm"
              @click="selectHistoryEntry(entry)"
            >
              Nachbuchen
            </button>
          </li>
        </ul>
      </section>

      <!-- Geteilter Bestätigungs- & Dublettenbereich -->
      <div class="scanner-confirm-section">
        <div class="scanner-section-head">
          <h3>Produktdaten prüfen &amp; in den Vorrat übernehmen</h3>
          <span v-if="draft.source === 'openfoodfacts'" class="status-badge status-badge-accent">
            Open Food Facts
          </span>
          <span v-else-if="draft.source === 'ocr'" class="status-badge status-badge-muted">
            Foto-Texterkennung
          </span>
        </div>

        <!-- Dubletten-Erkennung -->
        <div v-if="duplicateCandidates.length > 0" class="scanner-duplicate-box" role="region" aria-label="Vorhandener Vorrat gefunden">
          <p class="scanner-duplicate-title">
            Vorhandener Vorrat gefunden ({{ duplicateCandidates.length }})
          </p>
          <p class="scanner-hint">
            Wähle, ob du den bestehenden Bestand aufstocken oder einen separaten Eintrag (z. B. anderes MHD) anlegen möchtest:
          </p>

          <label class="scanner-radio-row">
            <input
              v-model="saveMode"
              type="radio"
              value="restock"
            />
            <span><strong>Vorhandenen Vorrat aufstocken (Empfohlen)</strong></span>
          </label>

          <div v-if="saveMode === 'restock'" class="scanner-candidate-list">
            <label
              v-for="cand in duplicateCandidates"
              :key="cand.item.id"
              class="scanner-candidate-row"
            >
              <input
                v-model="selectedTargetPantryId"
                type="radio"
                :value="cand.item.id"
              />
              <div class="scanner-candidate-copy">
                <strong>
                  {{ cand.item.name }}
                  <span class="tabular-nums">
                    ({{ formatQty(cand.item.quantity) }} {{ cand.item.unit || 'ohne Einheit' }})
                  </span>
                </strong>
                <span>
                  {{ duplicateReasonLabel(cand.matchReason) }}
                  · {{ locationLabel(cand.item.storage_location_id) }}
                  <template v-if="cand.item.best_before_date">
                    · MHD {{ formatDateDe(cand.item.best_before_date) }}
                  </template>
                </span>
              </div>
            </label>
          </div>

          <label class="scanner-radio-row">
            <input
              v-model="saveMode"
              type="radio"
              value="create_new"
            />
            <span>Als separaten Vorratseintrag anlegen</span>
          </label>
        </div>

        <!-- Hauptfelder -->
        <div class="scanner-form-grid">
          <label class="scanner-field scanner-field-full">
            <span>Produktname *</span>
            <input
              v-model="draft.name"
              type="text"
              maxlength="120"
              placeholder="z. B. Bio Haferdrink Natur"
              required
              @input="scheduleDuplicateCheck"
            />
          </label>

          <!-- Packungszähler + Menge -->
          <div class="scanner-quantity-card scanner-field-full">
            <div class="scanner-pack-row">
              <div class="scanner-pack-stepper">
                <span>Packungen / Stück</span>
                <div class="scanner-stepper-controls">
                  <button
                    type="button"
                    aria-label="Packungsanzahl verringern"
                    :disabled="packCount <= 1"
                    @click="stepPackCount(-1)"
                  >
                    −
                  </button>
                  <input
                    v-model.number="packCount"
                    type="number"
                    min="1"
                    step="1"
                    aria-label="Anzahl Packungen"
                    class="tabular-nums"
                  />
                  <button
                    type="button"
                    aria-label="Packungsanzahl erhöhen"
                    @click="stepPackCount(1)"
                  >
                    +
                  </button>
                </div>
              </div>

              <label class="scanner-field">
                <span>Inhalt pro Packung (optional)</span>
                <input
                  v-model="unitQuantityText"
                  type="number"
                  min="0"
                  step="any"
                  placeholder="z. B. 500"
                  class="tabular-nums"
                />
              </label>

              <label class="scanner-field">
                <span>Einheit</span>
                <input
                  v-model="draft.unit"
                  type="text"
                  maxlength="24"
                  placeholder="g, ml, l, Stück"
                />
              </label>
            </div>

            <p v-if="computedTotalPreview" class="scanner-total-preview tabular-nums">
              Übernahme in den Vorrat: <strong>{{ computedTotalPreview }}</strong>
            </p>
          </div>

          <label class="scanner-field">
            <span>Marke / Hersteller (optional)</span>
            <input
              v-model="draft.brand"
              type="text"
              maxlength="80"
              placeholder="z. B. Alnatura"
            />
          </label>

          <label class="scanner-field">
            <span>Kategorie (optional)</span>
            <input
              v-model="draft.category"
              type="text"
              maxlength="80"
              placeholder="z. B. Milchalternativen"
            />
          </label>

          <label class="scanner-field">
            <span>Lagerort (optional)</span>
            <select v-model="draft.storageLocationId">
              <option value="">{{ UNASSIGNED_STORAGE_LOCATION_LABEL }}</option>
              <option
                v-for="loc in sortedLocationOptions"
                :key="loc.id"
                :value="loc.id"
              >
                {{ loc.path }}
              </option>
            </select>
          </label>

          <label class="scanner-field">
            <span>Mindesthaltbarkeitsdatum (optional)</span>
            <input
              v-model="draft.bestBeforeDate"
              type="date"
            />
          </label>

          <label class="scanner-field">
            <span>Kaufpreis in € (optional)</span>
            <input
              v-model="purchasePriceText"
              type="number"
              min="0"
              step="0.01"
              inputmode="decimal"
              placeholder="z. B. 1,79"
            />
          </label>

          <!-- Produktfoto -->
          <div class="scanner-field scanner-field-full">
            <span>Produktfoto (optional, verschlüsselt im lokalen Speicher)</span>
            <div class="scanner-photo-box">
              <img
                v-if="photoPreviewUrl"
                :src="photoPreviewUrl"
                alt="Produktfoto-Vorschau"
                class="scanner-photo-preview"
              />
              <div class="scanner-photo-actions">
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="scanBusy"
                  @click="pickProductPhoto('camera')"
                >
                  Foto aufnehmen
                </button>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="scanBusy"
                  @click="pickProductPhoto('gallery')"
                >
                  Aus Galerie
                </button>
                <button
                  v-if="remoteImageUrl && !photoPreviewUrl"
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="onlineBusy"
                  @click="downloadRemoteImageNow"
                >
                  {{ onlineBusy ? 'Lädt Foto…' : 'Open Food Facts Foto laden' }}
                </button>
                <button
                  v-if="photoPreviewUrl"
                  type="button"
                  class="btn btn-danger btn-sm"
                  :disabled="scanBusy"
                  @click="clearProductPhoto"
                >
                  Foto entfernen
                </button>
              </div>
            </div>
          </div>

          <!-- Erweiterte Daten: Zutaten, Allergene, Nährwerte -->
          <details class="scanner-details scanner-field-full">
            <summary>
              Zutaten, Allergene &amp; Nährwerte
              <template v-if="hasExtendedNutritionData"> (ausgefüllt)</template>
            </summary>
            <div class="scanner-details-body">
              <label class="scanner-field">
                <span>Zutaten</span>
                <textarea
                  v-model="draft.ingredientsText"
                  rows="3"
                  placeholder="Zutatenliste..."
                ></textarea>
              </label>

              <label class="scanner-field">
                <span>Allergene (kommagetrennt)</span>
                <input
                  v-model="allergensText"
                  type="text"
                  placeholder="z. B. Glutenhaltiges Getreide, Milch / Laktose"
                />
              </label>

              <div v-if="hasAnyNutriments" class="scanner-nutriments-grid">
                <span v-if="draft.nutriments.nutrition_grade" class="status-badge status-badge-muted">
                  Nutri-Score: {{ draft.nutriments.nutrition_grade }}
                </span>
                <span v-if="draft.nutriments.energy_kcal_100g !== null && draft.nutriments.energy_kcal_100g !== undefined" class="tabular-nums">
                  Energie: {{ draft.nutriments.energy_kcal_100g }} kcal / 100g
                </span>
                <span v-if="draft.nutriments.fat_100g !== null && draft.nutriments.fat_100g !== undefined" class="tabular-nums">
                  Fett: {{ draft.nutriments.fat_100g }} g
                </span>
                <span v-if="draft.nutriments.carbohydrates_100g !== null && draft.nutriments.carbohydrates_100g !== undefined" class="tabular-nums">
                  Kohlenhydrate: {{ draft.nutriments.carbohydrates_100g }} g
                </span>
                <span v-if="draft.nutriments.proteins_100g !== null && draft.nutriments.proteins_100g !== undefined" class="tabular-nums">
                  Eiweiß: {{ draft.nutriments.proteins_100g }} g
                </span>
                <span v-if="draft.nutriments.salt_100g !== null && draft.nutriments.salt_100g !== undefined" class="tabular-nums">
                  Salz: {{ draft.nutriments.salt_100g }} g
                </span>
              </div>
            </div>
          </details>
        </div>

        <!-- Quellen- & Lizenzhinweis -->
        <div v-if="draft.sourceAttribution || draft.source === 'openfoodfacts'" class="scanner-attribution-box">
          <p>{{ draft.sourceLicense || OPEN_FOOD_FACTS_LICENSE_NOTE }}</p>
          <p v-if="draft.externalProductUrl" class="scanner-attribution-url">
            Quelle: {{ draft.externalProductUrl }}
          </p>
        </div>

        <p v-if="errorMessage" class="scanner-error-inline" role="alert">
          {{ errorMessage }}
        </p>

        <div class="scanner-modal-footer">
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="savingBusy"
            @click="handleClose"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="savingBusy || scanBusy || onlineBusy || Boolean(barcodeValidation?.isPairingQrCode)"
            @click="confirmAndSave"
          >
            {{
              savingBusy
                ? 'Speichert…'
                : saveMode === 'restock' && duplicateCandidates.length > 0
                  ? 'Vorrat aufstocken'
                  : 'In Vorrat übernehmen'
            }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { StoredMediaAsset } from '../services/media-vault';
import {
  buildLocationPath,
  UNASSIGNED_STORAGE_LOCATION_LABEL,
  type StorageLocation,
} from '../services/pantry-repository';
import {
  ProductCatalogRepository,
  type ConfirmScannedProductResult,
  type DuplicateMatchReason,
  type PantryDuplicateCandidate,
  type ProductHistoryEntry,
} from '../services/product-catalog-repository';
import {
  OPEN_FOOD_FACTS_ATTRIBUTION,
  OPEN_FOOD_FACTS_LICENSE_NOTE,
  parseAndValidateBarcode,
  parsePackagingOcrText,
} from '../services/product-recognition-parser';
import type {
  OcrFieldConfidence,
  ParsedPackagingOcrResult,
  ProductNutriments,
  ProductSource,
  SupportedBarcodeFormat,
} from '../services/product-recognition-types';
import {
  detectBarcodeFromImageData,
  downloadAndEncryptOpenFoodFactsPhoto,
  fetchOpenFoodFactsProductOnline,
  recognizeTextFromImage,
  scanBarcodeFromImage,
  scanLiveBarcode,
} from '../services/product-scanner-plugin';

const props = withDefaults(
  defineProps<{
    locations: StorageLocation[];
    initialMode?: 'barcode' | 'ocr' | 'history';
    initialBarcode?: string;
    capturePhoto: () => Promise<StoredMediaAsset | null>;
    selectPhoto: () => Promise<StoredMediaAsset | null>;
    loadPhotoAsDataUrl: (mediaId: string) => Promise<string>;
    cleanupDetachedPhoto: (mediaId: string | null) => Promise<void>;
  }>(),
  {
    initialMode: 'barcode',
    initialBarcode: '',
  },
);

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'confirmed', result: ConfirmScannedProductResult): void;
}>();

const catalogRepository = new ProductCatalogRepository();

const activeMode = ref<'barcode' | 'ocr' | 'history'>(props.initialMode);
const scanBusy = ref(false);
const onlineBusy = ref(false);
const savingBusy = ref(false);
const errorMessage = ref<string | null>(null);
const offlineLookupBadge = ref<string | null>(null);
const onlineStatusMessage = ref<string | null>(null);
const onlineErrorMessage = ref<string | null>(null);
const downloadRemotePhotoOnLookup = ref(true);
const remoteImageUrl = ref('');

// Web-Kamera Fallback
const webStreamActive = ref(false);
const webVideoRef = ref<HTMLVideoElement | null>(null);
let activeMediaStream: MediaStream | null = null;
let webScanTimer: ReturnType<typeof setTimeout> | null = null;
let webScanCanvas: HTMLCanvasElement | null = null;

// OCR Status
const ocrResult = ref<ParsedPackagingOcrResult | null>(null);
const ocrRawText = ref('');

// Bekannte Produkte (Historie)
const historyLoading = ref(false);
const historySearch = ref('');
const historyEntries = ref<ProductHistoryEntry[]>([]);
const historyPhotoPreviews = ref<Record<string, string>>({});

// Dubletten & Auswahl
const duplicateCandidates = ref<PantryDuplicateCandidate[]>([]);
const saveMode = ref<'restock' | 'create_new'>('restock');
const selectedTargetPantryId = ref('');
let duplicateTimer: ReturnType<typeof setTimeout> | null = null;

// Entwurf für Übernahme
const draft = ref({
  productId: null as string | null,
  barcode: props.initialBarcode,
  barcodeFormat: 'UNKNOWN' as SupportedBarcodeFormat,
  name: '',
  brand: '',
  category: '',
  unit: '',
  packageLabel: '',
  storageLocationId: '',
  bestBeforeDate: '',
  ingredientsText: '',
  nutriments: {} as ProductNutriments,
  source: 'manual' as ProductSource,
  sourceAttribution: '',
  sourceLicense: '',
  externalProductUrl: '',
  cachedAt: null as string | null,
});

const packCount = ref(1);
const unitQuantityText = ref('');
const purchasePriceText = ref('');
const allergensText = ref('');

// Foto-State
const stagedPhoto = ref<StoredMediaAsset | null>(null);
const stagedPhotoIsCatalogBound = ref(false);
const existingPhotoId = ref<string | null>(null);
const photoPreviewUrl = ref<string | null>(null);

const sortedLocationOptions = computed(() =>
  props.locations
    .map(loc => ({
      id: loc.id,
      path: buildLocationPath(loc.id, props.locations),
    }))
    .sort((a, b) => a.path.localeCompare(b.path, 'de-DE')),
);

const barcodeValidation = computed(() => {
  if (!draft.value.barcode.trim()) return null;
  return parseAndValidateBarcode(draft.value.barcode, draft.value.barcodeFormat);
});

const effectiveLookupGtin = computed(() => {
  if (!barcodeValidation.value) return '';
  if (barcodeValidation.value.extractedGtin) return barcodeValidation.value.extractedGtin;
  return /^\d{8,14}$/.test(barcodeValidation.value.normalizedBarcode)
    ? barcodeValidation.value.normalizedBarcode
    : '';
});

const canFetchOnline = computed(() => /^\d{8,14}$/.test(effectiveLookupGtin.value));

const computedTotalPreview = computed(() => {
  const count = Number.isFinite(packCount.value) && packCount.value > 0 ? Math.round(packCount.value) : 1;
  const rawUnitQty = unitQuantityText.value.trim().replace(',', '.');
  const parsedUnitQty = rawUnitQty ? Number(rawUnitQty) : null;
  const cleanUnit = draft.value.unit.trim();

  if (parsedUnitQty !== null && Number.isFinite(parsedUnitQty) && parsedUnitQty > 0) {
    const total = Math.round(count * parsedUnitQty * 1000) / 1000;
    const totalStr = Number.isInteger(total) ? String(total) : total.toLocaleString('de-DE');
    if (count > 1) {
      return `${count} × ${formatQty(parsedUnitQty)} ${cleanUnit} = ${totalStr} ${cleanUnit}`.trim();
    }
    return `${totalStr} ${cleanUnit}`.trim();
  }
  if (cleanUnit) {
    return `${count} ${cleanUnit}`;
  }
  return count > 0 ? `${count} Stück` : '';
});

const hasAnyNutriments = computed(() => {
  const n = draft.value.nutriments;
  return Boolean(
    n.nutrition_grade ||
      n.energy_kcal_100g !== undefined && n.energy_kcal_100g !== null ||
      n.fat_100g !== undefined && n.fat_100g !== null ||
      n.carbohydrates_100g !== undefined && n.carbohydrates_100g !== null ||
      n.proteins_100g !== undefined && n.proteins_100g !== null ||
      n.salt_100g !== undefined && n.salt_100g !== null,
  );
});

const hasExtendedNutritionData = computed(() =>
  Boolean(draft.value.ingredientsText.trim() || allergensText.value.trim() || hasAnyNutriments.value),
);

function formatQty(val: number | null): string {
  if (val === null || val === undefined) return '';
  return Number.isInteger(val) ? String(val) : val.toLocaleString('de-DE');
}

function formatDateDe(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}.${m}.${y}`;
}

function locationLabel(locationId: string | null): string {
  if (!locationId) return UNASSIGNED_STORAGE_LOCATION_LABEL;
  return buildLocationPath(locationId, props.locations) || UNASSIGNED_STORAGE_LOCATION_LABEL;
}

function duplicateReasonLabel(reason: DuplicateMatchReason): string {
  if (reason === 'product_id') return 'Bekanntes Produkt';
  if (reason === 'barcode') return 'Gleicher Barcode';
  return 'Gleicher Name';
}

function confidenceLabel(conf: OcrFieldConfidence): string {
  if (conf === 'high') return 'sicher erkannt';
  if (conf === 'medium') return 'mittel';
  return 'unsicher – bitte prüfen';
}

function stepPackCount(delta: number): void {
  const current = Number.isFinite(packCount.value) ? Math.round(packCount.value) : 1;
  packCount.value = Math.max(1, current + delta);
}

function switchMode(mode: 'barcode' | 'ocr' | 'history'): void {
  if (mode !== 'barcode') {
    stopWebCamera();
  }
  activeMode.value = mode;
  if (mode === 'history') {
    void loadProductHistory();
  }
}

async function cleanupUnboundStagedPhoto(): Promise<void> {
  if (stagedPhoto.value && !stagedPhotoIsCatalogBound.value) {
    await props.cleanupDetachedPhoto(stagedPhoto.value.mediaId).catch(() => {});
  }
  stagedPhoto.value = null;
  stagedPhotoIsCatalogBound.value = false;
}

async function handleClose(): Promise<void> {
  stopWebCamera();
  if (duplicateTimer) {
    clearTimeout(duplicateTimer);
    duplicateTimer = null;
  }
  await cleanupUnboundStagedPhoto();
  emit('close');
}

function stopWebCamera(): void {
  if (webScanTimer) {
    clearTimeout(webScanTimer);
    webScanTimer = null;
  }
  if (activeMediaStream) {
    for (const track of activeMediaStream.getTracks()) {
      track.stop();
    }
    activeMediaStream = null;
  }
  webStreamActive.value = false;
}

async function runDuplicateCheck(): Promise<void> {
  try {
    const candidates = await catalogRepository.findDuplicatePantryCandidates({
      productId: draft.value.productId,
      barcode: effectiveLookupGtin.value || draft.value.barcode,
      name: draft.value.name,
    });
    duplicateCandidates.value = candidates;
    if (candidates.length > 0) {
      if (!candidates.some(c => c.item.id === selectedTargetPantryId.value)) {
        selectedTargetPantryId.value = candidates[0].item.id;
      }
      saveMode.value = 'restock';
    } else {
      selectedTargetPantryId.value = '';
      saveMode.value = 'create_new';
    }
  } catch {
    duplicateCandidates.value = [];
  }
}

function scheduleDuplicateCheck(): void {
  if (duplicateTimer) clearTimeout(duplicateTimer);
  duplicateTimer = setTimeout(() => {
    void runDuplicateCheck();
  }, 150);
}

async function loadExistingPhotoPreview(mediaId: string | null): Promise<void> {
  if (!mediaId) {
    if (!stagedPhoto.value) {
      photoPreviewUrl.value = null;
    }
    return;
  }
  try {
    photoPreviewUrl.value = await props.loadPhotoAsDataUrl(mediaId);
  } catch {
    photoPreviewUrl.value = null;
  }
}

async function applyDetectedBarcode(
  rawValue: string,
  formatHint: SupportedBarcodeFormat = 'UNKNOWN',
): Promise<void> {
  errorMessage.value = null;
  onlineErrorMessage.value = null;
  onlineStatusMessage.value = null;
  offlineLookupBadge.value = null;

  const validated = parseAndValidateBarcode(rawValue, formatHint);
  draft.value.barcode = validated.rawValue;
  draft.value.barcodeFormat = validated.format;

  if (validated.isPairingQrCode) {
    return;
  }

  const lookupCode = validated.extractedGtin || validated.normalizedBarcode;
  if (!lookupCode) return;

  draft.value.barcode = lookupCode;

  const lookup = await catalogRepository.lookupOfflineByBarcodeOrId({
    barcode: lookupCode,
    productId: draft.value.productId,
  });

  if (lookup.catalogItem) {
    const item = lookup.catalogItem;
    draft.value.productId = item.id;
    draft.value.name = item.name;
    draft.value.brand = item.brand;
    draft.value.category = item.category;
    draft.value.unit = item.default_unit;
    draft.value.packageLabel = item.package_label;
    draft.value.ingredientsText = item.ingredients_text;
    draft.value.nutriments = item.nutriments;
    draft.value.source = item.source;
    draft.value.sourceAttribution = item.source_attribution;
    draft.value.sourceLicense = item.source_license;
    draft.value.externalProductUrl = item.external_product_url;
    draft.value.cachedAt = item.cached_at;
    if (!draft.value.storageLocationId && lookup.suggestedLocationId) {
      draft.value.storageLocationId = lookup.suggestedLocationId;
    }
    if (item.default_quantity !== null) {
      unitQuantityText.value = String(item.default_quantity);
    }
    allergensText.value = item.allergens.join(', ');
    if (lookup.suggestedPurchasePrice !== null && !purchasePriceText.value) {
      purchasePriceText.value = String(lookup.suggestedPurchasePrice);
    }
    if (item.product_photo_id && !stagedPhoto.value) {
      existingPhotoId.value = item.product_photo_id;
      await loadExistingPhotoPreview(item.product_photo_id);
    }
    offlineLookupBadge.value =
      item.source === 'openfoodfacts'
        ? 'Aus lokalem Offline-Produktcache geladen.'
        : 'Aus lokalem Produktkatalog erkannt (Offline).';
  } else if (lookup.exactBarcodePantryMatch) {
    const p = lookup.exactBarcodePantryMatch;
    draft.value.name = p.name;
    draft.value.brand = p.brand;
    draft.value.category = p.category ?? '';
    draft.value.unit = p.unit;
    draft.value.ingredientsText = p.ingredients_text ?? '';
    draft.value.nutriments = p.nutriments ?? {};
    draft.value.source = 'pantry';
    draft.value.sourceAttribution = p.source_attribution ?? '';
    if (!draft.value.storageLocationId && p.storage_location_id) {
      draft.value.storageLocationId = p.storage_location_id;
    }
    if (p.quantity !== null) {
      unitQuantityText.value = String(p.quantity);
    }
    allergensText.value = (p.allergens ?? []).join(', ');
    if (p.purchase_price !== null && !purchasePriceText.value) {
      purchasePriceText.value = String(p.purchase_price);
    }
    if (p.product_photo_id && !stagedPhoto.value) {
      existingPhotoId.value = p.product_photo_id;
      await loadExistingPhotoPreview(p.product_photo_id);
    }
    offlineLookupBadge.value = 'Aus bestehendem lokalem Vorratsbestand übernommen (Offline).';
  } else {
    offlineLookupBadge.value =
      'Barcode lokal erkannt (noch nicht im Offline-Bestand). Du kannst das Produkt direkt eingeben oder optional online abrufen.';
  }

  await runDuplicateCheck();
}

async function applyManualBarcodeLookup(): Promise<void> {
  await applyDetectedBarcode(draft.value.barcode, 'UNKNOWN');
}

async function startCameraBarcodeScan(): Promise<void> {
  if (scanBusy.value) return;
  if (webStreamActive.value) {
    stopWebCamera();
    return;
  }

  errorMessage.value = null;
  scanBusy.value = true;
  try {
    const res = await scanLiveBarcode();
    if (res.unsupportedInWeb) {
      await startBrowserLiveCamera();
      return;
    }
    if (!res.cancelled && res.rawValue) {
      await applyDetectedBarcode(res.rawValue, res.format ?? 'UNKNOWN');
    }
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Kamera-Scanner konnte nicht gestartet werden.';
  } finally {
    scanBusy.value = false;
  }
}

async function startBrowserLiveCamera(): Promise<void> {
  if (
    typeof navigator === 'undefined' ||
    !navigator.mediaDevices ||
    typeof navigator.mediaDevices.getUserMedia !== 'function'
  ) {
    errorMessage.value =
      'Live-Kamera wird in diesem Browser nicht unterstützt. Nutze alternativ „Barcode abfotografieren“, „Aus Galerie wählen“ oder gib die Nummer manuell ein.';
    return;
  }

  try {
    activeMediaStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'environment' },
      audio: false,
    });
    webStreamActive.value = true;
    await nextTick();
    if (webVideoRef.value) {
      webVideoRef.value.srcObject = activeMediaStream;
      await webVideoRef.value.play().catch(() => {});
    }
    scheduleNextWebScanFrame();
  } catch (err) {
    stopWebCamera();
    errorMessage.value =
      err instanceof Error
        ? `Kamera-Zugriff nicht verfügbar: ${err.message}`
        : 'Kamera-Zugriff nicht verfügbar.';
  }
}

function scheduleNextWebScanFrame(): void {
  if (!webStreamActive.value) return;
  webScanTimer = setTimeout(async () => {
    if (!webStreamActive.value || !webVideoRef.value) return;
    const video = webVideoRef.value;
    if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
      if (!webScanCanvas) {
        webScanCanvas = document.createElement('canvas');
      }
      webScanCanvas.width = video.videoWidth;
      webScanCanvas.height = video.videoHeight;
      const ctx = webScanCanvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, webScanCanvas.width, webScanCanvas.height);
        const found = await detectBarcodeFromImageData(webScanCanvas, ctx);
        if (found.length > 0) {
          stopWebCamera();
          await applyDetectedBarcode(found[0].rawValue, found[0].format);
          return;
        }
      }
    }
    scheduleNextWebScanFrame();
  }, 260);
}

async function scanBarcodeFromPhoto(source: 'camera' | 'gallery'): Promise<void> {
  if (scanBusy.value) return;
  stopWebCamera();
  errorMessage.value = null;
  scanBusy.value = true;
  try {
    const asset =
      source === 'camera' ? await props.capturePhoto() : await props.selectPhoto();
    if (!asset) return;

    const dataUrl = await props.loadPhotoAsDataUrl(asset.mediaId);
    const detected = await scanBarcodeFromImage(dataUrl);

    if (detected.length === 0) {
      await props.cleanupDetachedPhoto(asset.mediaId).catch(() => {});
      errorMessage.value =
        'Auf diesem Foto wurde kein Barcode oder QR-Code erkannt. Bitte näher/schärfer fotografieren oder die Nummer manuell eingeben.';
      return;
    }

    await props.cleanupDetachedPhoto(asset.mediaId).catch(() => {});
    await applyDetectedBarcode(detected[0].rawValue, detected[0].format);
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Barcode konnte nicht aus dem Foto gelesen werden.';
  } finally {
    scanBusy.value = false;
  }
}

async function fetchFromOpenFoodFacts(): Promise<void> {
  const gtin = effectiveLookupGtin.value;
  if (!gtin || onlineBusy.value) return;

  onlineBusy.value = true;
  onlineErrorMessage.value = null;
  onlineStatusMessage.value = null;

  try {
    const res = await fetchOpenFoodFactsProductOnline(gtin);
    if (!res.found) {
      onlineStatusMessage.value =
        `Kein Eintrag bei Open Food Facts für ${gtin} gefunden. Du kannst das Produkt einfach manuell erfassen.`;
      return;
    }

    if (res.name) draft.value.name = res.name;
    if (res.brand) draft.value.brand = res.brand;
    if (res.category) draft.value.category = res.category;
    if (res.quantity !== null) {
      unitQuantityText.value = String(res.quantity);
    }
    if (res.unit) draft.value.unit = res.unit;
    if (res.netQuantityText) draft.value.packageLabel = res.netQuantityText;
    if (res.ingredientsText) draft.value.ingredientsText = res.ingredientsText;
    if (res.allergens.length > 0) {
      allergensText.value = res.allergens.join(', ');
    }
    draft.value.nutriments = res.nutriments;
    draft.value.source = 'openfoodfacts';
    draft.value.sourceAttribution = res.sourceAttribution || OPEN_FOOD_FACTS_ATTRIBUTION;
    draft.value.sourceLicense = res.sourceLicense || OPEN_FOOD_FACTS_LICENSE_NOTE;
    draft.value.externalProductUrl = res.externalProductUrl;
    draft.value.cachedAt = new Date().toISOString();
    remoteImageUrl.value = res.imageUrl;

    if (res.imageUrl && downloadRemotePhotoOnLookup.value && !stagedPhoto.value) {
      try {
        const downloadedAsset = await downloadAndEncryptOpenFoodFactsPhoto(res.imageUrl);
        if (downloadedAsset) {
          stagedPhoto.value = downloadedAsset;
          stagedPhotoIsCatalogBound.value = false;
          photoPreviewUrl.value = await props.loadPhotoAsDataUrl(downloadedAsset.mediaId);
        }
      } catch {
        // Fehlendes Remote-Foto blockiert nicht die Produktdatenübernahme
      }
    }

    if (draft.value.name.trim()) {
      const cached = await catalogRepository.upsertCatalogProduct(
        {
          id: draft.value.productId ?? undefined,
          barcode: res.barcode || gtin,
          name: draft.value.name.trim(),
          brand: draft.value.brand,
          category: draft.value.category,
          default_quantity: unitQuantityText.value ? Number(unitQuantityText.value) || null : null,
          default_unit: draft.value.unit,
          package_label: draft.value.packageLabel,
          ingredients_text: draft.value.ingredientsText,
          allergens: allergensText.value
            .split(',')
            .map(s => s.trim())
            .filter(Boolean),
          nutriments: draft.value.nutriments,
          product_photo_id: stagedPhoto.value?.mediaId ?? existingPhotoId.value ?? null,
          source: 'openfoodfacts',
          source_attribution: draft.value.sourceAttribution,
          source_license: draft.value.sourceLicense,
          external_product_url: draft.value.externalProductUrl,
          cached_at: draft.value.cachedAt,
        },
        stagedPhoto.value,
      );
      draft.value.productId = cached.id;
      if (stagedPhoto.value && cached.product_photo_id === stagedPhoto.value.mediaId) {
        stagedPhotoIsCatalogBound.value = true;
      }
    }

    onlineStatusMessage.value =
      'Produktdaten von Open Food Facts übernommen und lokal zwischengespeichert.';
    await runDuplicateCheck();
  } catch (err) {
    onlineErrorMessage.value =
      err instanceof Error
        ? `Online-Abruf fehlgeschlagen (${err.message}). Du kannst das Produkt weiterhin offline eingeben.`
        : 'Online-Abruf fehlgeschlagen. Produktdaten können offline eingegeben werden.';
  } finally {
    onlineBusy.value = false;
  }
}

async function downloadRemoteImageNow(): Promise<void> {
  if (!remoteImageUrl.value || onlineBusy.value) return;
  onlineBusy.value = true;
  onlineErrorMessage.value = null;
  try {
    const asset = await downloadAndEncryptOpenFoodFactsPhoto(remoteImageUrl.value);
    if (!asset) {
      onlineErrorMessage.value = 'Produktfoto konnte nicht heruntergeladen werden.';
      return;
    }
    await cleanupUnboundStagedPhoto();
    stagedPhoto.value = asset;
    stagedPhotoIsCatalogBound.value = false;
    photoPreviewUrl.value = await props.loadPhotoAsDataUrl(asset.mediaId);
  } catch (err) {
    onlineErrorMessage.value =
      err instanceof Error ? err.message : 'Produktfoto konnte nicht geladen werden.';
  } finally {
    onlineBusy.value = false;
  }
}

function applyParsedOcrToDraft(parsed: ParsedPackagingOcrResult): void {
  ocrResult.value = parsed;
  if (parsed.name && (!draft.value.name.trim() || draft.value.source === 'ocr')) {
    draft.value.name = parsed.name;
  }
  if (parsed.brand && (!draft.value.brand.trim() || draft.value.source === 'ocr')) {
    draft.value.brand = parsed.brand;
  }
  if (parsed.packCount !== null && parsed.packCount > 1 && parsed.unitQuantity !== null) {
    packCount.value = parsed.packCount;
    unitQuantityText.value = String(parsed.unitQuantity);
    draft.value.unit = parsed.unit;
    draft.value.packageLabel = parsed.netQuantityText;
  } else if (parsed.quantity !== null && parsed.unit) {
    unitQuantityText.value = String(parsed.quantity);
    draft.value.unit = parsed.unit;
    draft.value.packageLabel = parsed.netQuantityText;
  }
  if (parsed.bestBeforeDate) {
    draft.value.bestBeforeDate = parsed.bestBeforeDate;
  }
  if (parsed.ingredientsText && !draft.value.ingredientsText.trim()) {
    draft.value.ingredientsText = parsed.ingredientsText;
  }
  if (draft.value.source === 'manual') {
    draft.value.source = 'ocr';
  }
}

async function runPackagingOcrFromPhoto(source: 'camera' | 'gallery'): Promise<void> {
  if (scanBusy.value) return;
  errorMessage.value = null;
  scanBusy.value = true;
  try {
    const asset =
      source === 'camera' ? await props.capturePhoto() : await props.selectPhoto();
    if (!asset) return;

    await cleanupUnboundStagedPhoto();
    stagedPhoto.value = asset;
    stagedPhotoIsCatalogBound.value = false;
    const dataUrl = await props.loadPhotoAsDataUrl(asset.mediaId);
    photoPreviewUrl.value = dataUrl;

    // 1. Falls auf dem Foto auch ein Barcode sichtbar ist, direkt prüfen
    const barcodes = await scanBarcodeFromImage(dataUrl).catch(() => []);
    if (barcodes.length > 0 && !draft.value.barcode.trim()) {
      await applyDetectedBarcode(barcodes[0].rawValue, barcodes[0].format);
    }

    // 2. ML Kit Texterkennung auf Gerät ausführen
    const ocr = await recognizeTextFromImage(dataUrl);
    if (ocr.unsupportedInWeb && !ocr.text) {
      errorMessage.value =
        'Die automatische Kamera-Texterkennung (ML Kit OCR) steht nativ auf Android zur Verfügung. Du kannst Text unten direkt einfügen und auslesen.';
      return;
    }

    ocrRawText.value = ocr.text;
    const parsed = parsePackagingOcrText(ocr.text, ocr.lines);
    applyParsedOcrToDraft(parsed);
    await runDuplicateCheck();
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Verpackungsfoto konnte nicht ausgewertet werden.';
  } finally {
    scanBusy.value = false;
  }
}

async function reparseOcrTextarea(): Promise<void> {
  const raw = ocrRawText.value.trim();
  if (!raw) return;
  const parsed = parsePackagingOcrText(raw);
  applyParsedOcrToDraft(parsed);
  await runDuplicateCheck();
}

async function loadProductHistory(): Promise<void> {
  historyLoading.value = true;
  try {
    const list = await catalogRepository.getProductHistory({
      search: historySearch.value,
      limit: 80,
    });
    historyEntries.value = list;

    const nextPreviews = { ...historyPhotoPreviews.value };
    for (const entry of list) {
      const pid = entry.catalogItem.product_photo_id;
      if (pid && !nextPreviews[pid]) {
        try {
          nextPreviews[pid] = await props.loadPhotoAsDataUrl(pid);
        } catch {
          // Fehlendes Bild ignorieren
        }
      }
    }
    historyPhotoPreviews.value = nextPreviews;
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Produktverlauf konnte nicht geladen werden.';
  } finally {
    historyLoading.value = false;
  }
}

async function selectHistoryEntry(entry: ProductHistoryEntry): Promise<void> {
  const c = entry.catalogItem;
  await cleanupUnboundStagedPhoto();

  draft.value = {
    productId: entry.isSyntheticFromPantry ? null : c.id,
    barcode: c.barcode,
    barcodeFormat: 'UNKNOWN',
    name: c.name,
    brand: c.brand,
    category: c.category,
    unit: c.default_unit || entry.pantryUnit || '',
    packageLabel: c.package_label,
    storageLocationId:
      c.default_storage_location_id ?? entry.matchedPantryItem?.storage_location_id ?? '',
    bestBeforeDate: '',
    ingredientsText: c.ingredients_text,
    nutriments: c.nutriments,
    source: c.source,
    sourceAttribution: c.source_attribution,
    sourceLicense: c.source_license,
    externalProductUrl: c.external_product_url,
    cachedAt: c.cached_at,
  };

  packCount.value = 1;
  unitQuantityText.value =
    c.default_quantity !== null && c.default_quantity !== undefined
      ? String(c.default_quantity)
      : '';
  purchasePriceText.value =
    entry.matchedPantryItem?.purchase_price !== null &&
    entry.matchedPantryItem?.purchase_price !== undefined
      ? String(entry.matchedPantryItem.purchase_price)
      : '';
  allergensText.value = c.allergens.join(', ');

  existingPhotoId.value = c.product_photo_id;
  await loadExistingPhotoPreview(c.product_photo_id);

  offlineLookupBadge.value = `Aus Verlauf gewählt („${c.name}“). Menge prüfen und nachbuchen.`;
  await runDuplicateCheck();
}

async function pickProductPhoto(source: 'camera' | 'gallery'): Promise<void> {
  if (scanBusy.value) return;
  scanBusy.value = true;
  errorMessage.value = null;
  try {
    const asset =
      source === 'camera' ? await props.capturePhoto() : await props.selectPhoto();
    if (!asset) return;
    await cleanupUnboundStagedPhoto();
    stagedPhoto.value = asset;
    stagedPhotoIsCatalogBound.value = false;
    photoPreviewUrl.value = await props.loadPhotoAsDataUrl(asset.mediaId);
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Produktfoto konnte nicht aufgenommen werden.';
  } finally {
    scanBusy.value = false;
  }
}

async function clearProductPhoto(): Promise<void> {
  await cleanupUnboundStagedPhoto();
  existingPhotoId.value = null;
  photoPreviewUrl.value = null;
}

async function confirmAndSave(): Promise<void> {
  if (savingBusy.value) return;
  errorMessage.value = null;

  const cleanName = draft.value.name.trim();
  if (!cleanName) {
    errorMessage.value = 'Bitte gib einen Produktnamen ein.';
    return;
  }

  if (barcodeValidation.value?.isPairingQrCode) {
    errorMessage.value =
      'Ein Gerätekopplungs-QR-Code kann nicht als Lebensmittelprodukt gespeichert werden.';
    return;
  }

  let unitQty: number | null = null;
  if (unitQuantityText.value.trim() !== '') {
    const parsed = Number(unitQuantityText.value.trim().replace(',', '.'));
    if (!Number.isFinite(parsed) || parsed < 0) {
      errorMessage.value = 'Bitte gib eine gültige Menge pro Packung ein.';
      return;
    }
    unitQty = parsed;
  }

  let purchasePrice: number | null = null;
  if (purchasePriceText.value.trim() !== '') {
    const parsedPrice = Number(purchasePriceText.value.trim().replace(',', '.'));
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      errorMessage.value = 'Bitte gib einen gültigen Kaufpreis (0 oder größer) ein.';
      return;
    }
    purchasePrice = parsedPrice;
  }

  const normalizedCount =
    Number.isFinite(packCount.value) && packCount.value > 0
      ? Math.round(packCount.value)
      : 1;

  const isRestocking =
    saveMode.value === 'restock' &&
    duplicateCandidates.value.length > 0 &&
    Boolean(selectedTargetPantryId.value);

  savingBusy.value = true;
  try {
    const result = await catalogRepository.confirmProductIntoPantry({
      productId: draft.value.productId,
      barcode: effectiveLookupGtin.value || draft.value.barcode.trim(),
      name: cleanName,
      brand: draft.value.brand.trim(),
      category: draft.value.category.trim(),
      packCount: normalizedCount,
      unitQuantity: unitQty,
      unit: draft.value.unit.trim(),
      packageLabel: draft.value.packageLabel.trim(),
      storageLocationId: draft.value.storageLocationId || null,
      bestBeforeDate: draft.value.bestBeforeDate || null,
      purchasePrice,
      ingredientsText: draft.value.ingredientsText.trim(),
      allergens: allergensText.value
        .split(',')
        .map(s => s.trim())
        .filter(Boolean),
      nutriments: draft.value.nutriments,
      source: draft.value.source,
      sourceAttribution: draft.value.sourceAttribution,
      sourceLicense: draft.value.sourceLicense,
      externalProductUrl: draft.value.externalProductUrl,
      cachedAt: draft.value.cachedAt,
      photo: stagedPhoto.value,
      existingPhotoId: existingPhotoId.value,
      mode: isRestocking ? 'restock' : 'create_new',
      targetPantryItemId: isRestocking ? selectedTargetPantryId.value : null,
    });

    stagedPhotoIsCatalogBound.value = true;
    stopWebCamera();
    emit('confirmed', result);
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Produkt konnte nicht gespeichert werden.';
  } finally {
    savingBusy.value = false;
  }
}

watch(
  () => activeMode.value,
  next => {
    if (next === 'history' && historyEntries.value.length === 0) {
      void loadProductHistory();
    }
  },
);

onMounted(async () => {
  void loadProductHistory();
  if (props.initialBarcode.trim()) {
    await applyDetectedBarcode(props.initialBarcode, 'UNKNOWN');
  }
});

onBeforeUnmount(() => {
  stopWebCamera();
  if (duplicateTimer) {
    clearTimeout(duplicateTimer);
    duplicateTimer = null;
  }
});
</script>

<style scoped>
.scanner-overlay {
  align-items: flex-start;
  overflow-y: auto;
}

.scanner-modal {
  max-width: 680px;
  max-height: none;
  margin: auto 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.scanner-modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.scanner-modal-header h2 {
  font-size: var(--text-lg);
}

.scanner-modal-subtitle {
  margin-top: 2px;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.scanner-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.scanner-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.scanner-actions-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.scanner-web-camera-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-2);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-primary-border);
  background: var(--color-bg-surface);
}

.scanner-web-video {
  width: 100%;
  max-height: 240px;
  border-radius: var(--radius-xs);
  background: #111111;
  object-fit: cover;
}

.scanner-web-camera-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.scanner-barcode-input-row {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--space-2);
}

.scanner-field-grow {
  flex: 1 1 220px;
}

.scanner-check-btn {
  min-height: var(--touch-min);
}

.scanner-validation-box {
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
}

.scanner-validation-box.is-danger {
  border-color: var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger);
}

.scanner-validation-box.is-warning {
  border-color: var(--color-warning-border);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.scanner-validation-box.is-ok {
  border-color: var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-primary-text);
}

.scanner-online-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-accent-border);
  background: var(--color-bg-surface);
}

.scanner-online-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.scanner-online-head > div {
  flex: 1 1 240px;
}

.scanner-checkbox-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  cursor: pointer;
}

.scanner-checkbox-row input[type='checkbox'] {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
}

.scanner-online-status {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-primary-text);
}

.scanner-hint {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.scanner-ocr-warnings {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-warning-border);
  background: var(--color-warning-soft);
}

.scanner-ocr-confidence-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.scanner-warning-list {
  margin: 0;
  padding-left: 18px;
  font-size: var(--text-xs);
  color: var(--color-warning-text);
}

.scanner-ocr-raw-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.scanner-ocr-raw-actions {
  display: flex;
  justify-content: flex-end;
}

.scanner-history-search input {
  width: 100%;
  min-height: var(--touch-min);
  padding: 8px 12px;
}

.scanner-empty-hint {
  padding: var(--space-3);
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  text-align: center;
}

.scanner-history-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  max-height: 260px;
  overflow-y: auto;
}

.scanner-history-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
}

.scanner-history-thumb {
  width: 48px;
  height: 48px;
  flex: 0 0 48px;
  border-radius: var(--radius-xs);
  background: var(--color-bg-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  font-size: 1.35rem;
}

.scanner-history-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.scanner-history-info {
  flex: 1 1 200px;
  min-width: 0;
}

.scanner-history-info strong {
  display: block;
  overflow-wrap: anywhere;
}

.scanner-history-meta,
.scanner-history-stock {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.scanner-confirm-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding-top: var(--space-3);
  border-top: 1px solid var(--color-border);
}

.scanner-section-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.scanner-section-head h3 {
  font-size: var(--text-md);
}

.scanner-duplicate-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-primary-border);
  background: var(--color-primary-soft);
}

.scanner-duplicate-title {
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--color-primary-text);
}

.scanner-radio-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 36px;
  font-size: var(--text-sm);
  cursor: pointer;
}

.scanner-radio-row input[type='radio'] {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
}

.scanner-candidate-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-left: var(--space-4);
}

.scanner-candidate-row {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  cursor: pointer;
}

.scanner-candidate-row input[type='radio'] {
  margin-top: 3px;
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
}

.scanner-candidate-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.scanner-candidate-copy strong {
  font-size: var(--text-sm);
  color: var(--color-text-primary);
}

.scanner-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}

.scanner-field-full {
  grid-column: 1 / -1;
}

.scanner-field {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.scanner-field > span {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-secondary);
}

.scanner-field input,
.scanner-field select,
.scanner-field textarea {
  min-height: var(--touch-min);
  padding: 8px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.scanner-quantity-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.scanner-pack-row {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) minmax(0, 1fr);
  gap: var(--space-3);
  align-items: end;
}

.scanner-pack-stepper {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.scanner-pack-stepper > span {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-secondary);
}

.scanner-stepper-controls {
  display: flex;
  align-items: center;
  gap: 6px;
}

.scanner-stepper-controls button {
  width: var(--touch-min);
  height: var(--touch-min);
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  font-size: 1.25rem;
  font-weight: 700;
}

.scanner-stepper-controls input {
  width: 64px;
  min-height: var(--touch-min);
  padding: 6px;
  text-align: center;
  font-weight: 700;
}

.scanner-total-preview {
  font-size: var(--text-sm);
  color: var(--color-primary-text);
}

.scanner-photo-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px dashed var(--color-border-strong);
  background: var(--color-bg-elevated);
}

.scanner-photo-preview {
  width: 100%;
  max-height: 180px;
  object-fit: cover;
  border-radius: var(--radius-xs);
}

.scanner-photo-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.scanner-details {
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  padding: var(--space-2) var(--space-3);
  background: var(--color-bg-elevated);
}

.scanner-details summary {
  cursor: pointer;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.scanner-details-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin-top: var(--space-3);
}

.scanner-nutriments-grid {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-3);
  align-items: center;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.scanner-attribution-box {
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-secondary);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.scanner-attribution-url {
  margin-top: 2px;
  overflow-wrap: anywhere;
}

.scanner-error-inline {
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-size: var(--text-xs);
}

.scanner-modal-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}

@media (max-width: 600px) {
  .scanner-form-grid,
  .scanner-pack-row {
    grid-template-columns: 1fr;
  }
}
</style>
