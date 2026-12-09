<template>
  <section class="pantry-view" aria-label="Vorrat und Lagerorte">
    <div class="pantry-header-card">
      <div class="pantry-header-top">
        <div>
          <h2>Vorrat &amp; Lagerorte</h2>
          <p class="pantry-subtitle">
            {{ items.length }} Vorräte · {{ locations.length }} Lagerorte
            <template v-if="expiredCount > 0"> · {{ expiredCount }} abgelaufen</template>
            <template v-if="soonCount > 0"> · {{ soonCount }} bald fällig</template>
          </p>
        </div>

        <div class="pantry-mode-switch" role="tablist" aria-label="Vorratsbereich wählen">
          <button
            type="button"
            class="btn btn-sm"
            :class="activeTab === 'items' ? 'btn-primary' : 'btn-secondary'"
            role="tab"
            :aria-selected="activeTab === 'items'"
            @click="activeTab = 'items'"
          >
            Vorräte ({{ items.length }})
          </button>
          <button
            type="button"
            class="btn btn-sm"
            :class="activeTab === 'locations' ? 'btn-primary' : 'btn-secondary'"
            role="tab"
            :aria-selected="activeTab === 'locations'"
            @click="activeTab = 'locations'"
          >
            Lagerorte ({{ locations.length }})
          </button>
        </div>
      </div>

      <div v-if="statusMessage" class="status-badge status-badge-success">
        {{ statusMessage }}
      </div>
      <div v-if="errorMessage" class="pantry-error-banner" role="alert">
        {{ errorMessage }}
      </div>
    </div>

    <!-- Bereich 1: Vorräte -->
    <div v-if="activeTab === 'items'" class="pantry-section">
      <div class="pantry-toolbar">
        <input
          v-model="searchQuery"
          type="search"
          class="pantry-search-input"
          placeholder="Vorrat suchen (z. B. Mehl, Tomaten)..."
          aria-label="Vorrat durchsuchen"
        />

        <select
          v-model="locationFilterId"
          class="pantry-filter-select"
          aria-label="Nach Lagerort filtern"
        >
          <option value="all">Alle Lagerorte</option>
          <option value="unassigned">Ohne Lagerort</option>
          <option
            v-for="loc in sortedLocationOptions"
            :key="loc.id"
            :value="loc.id"
          >
            {{ loc.path }}
          </option>
        </select>

        <select
          v-model="expiryFilter"
          class="pantry-filter-select"
          aria-label="Nach Haltbarkeit filtern"
        >
          <option value="all">Alle Haltbarkeiten</option>
          <option value="attention">Abgelaufen &amp; Bald fällig</option>
          <option value="expired">Nur Abgelaufen</option>
        </select>

        <button
          type="button"
          class="btn btn-primary"
          @click="openItemCreate"
        >
          + Vorrat anlegen
        </button>
      </div>

      <div v-if="loading" class="pantry-empty-card">
        Vorräte werden geladen...
      </div>

      <div v-else-if="filteredItems.length === 0" class="pantry-empty-card">
        <h3>Keine passenden Vorräte gefunden</h3>
        <p>
          {{ items.length === 0
            ? 'Lege deinen ersten Vorrat an und ordne ihn optional einem Lagerort zu.'
            : 'Passe Suche oder Filter an, um weitere Vorräte anzuzeigen.' }}
        </p>
      </div>

      <div v-else class="pantry-items-grid">
        <article
          v-for="item in filteredItems"
          :key="item.id"
          class="pantry-item-card"
        >
          <div class="pantry-item-media">
            <img
              v-if="item.product_photo_id && photoPreviews[item.product_photo_id]"
              :src="photoPreviews[item.product_photo_id]"
              :alt="`Produktfoto von ${item.name}`"
            />
            <div v-else class="pantry-item-media-placeholder" aria-hidden="true">
              🥫
            </div>
          </div>

          <div class="pantry-item-body">
            <div class="pantry-item-head">
              <h3>{{ item.name }}</h3>
              <span
                v-if="item.quantity !== null || item.unit"
                class="pantry-qty-chip tabular-nums"
              >
                {{ formatQuantity(item.quantity) }} {{ item.unit }}
              </span>
            </div>

            <p v-if="item.storage_location_id" class="pantry-location-line">
              📍 {{ getLocationPathLabel(item.storage_location_id) || 'Unbekannter Ort' }}
            </p>
            <p v-else class="pantry-location-line is-muted">
              Ohne Lagerort
            </p>

            <div class="pantry-expiry-row">
              <span
                v-if="getItemExpiryStatus(item.best_before_date) === 'expired'"
                class="status-badge pantry-badge-expired"
              >
                ⚠ Abgelaufen ({{ formatDateDe(item.best_before_date!) }})
              </span>
              <span
                v-else-if="getItemExpiryStatus(item.best_before_date) === 'soon'"
                class="status-badge pantry-badge-soon"
              >
                ⏳ Bald fällig ({{ formatDateDe(item.best_before_date!) }})
              </span>
              <span
                v-else-if="item.best_before_date"
                class="status-badge status-badge-muted"
              >
                MHD: {{ formatDateDe(item.best_before_date) }}
              </span>
            </div>

            <div class="pantry-card-actions">
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                @click="openItemEdit(item)"
              >
                Bearbeiten
              </button>
              <button
                type="button"
                class="btn btn-danger btn-sm"
                @click="askDeleteItem(item)"
              >
                Löschen
              </button>
            </div>
          </div>
        </article>
      </div>
    </div>

    <!-- Bereich 2: Lagerorte -->
    <div v-else class="pantry-section">
      <div class="pantry-toolbar">
        <p class="pantry-locations-hint">
          Hierarchie z. B.: Küche › Schrank 2 › Regal › Fach. Produktfotos und Ortsfotos bleiben getrennt.
        </p>
        <button
          type="button"
          class="btn btn-primary"
          @click="openLocationCreate(null)"
        >
          + Lagerort anlegen
        </button>
      </div>

      <div v-if="hierarchicalLocations.length === 0" class="pantry-empty-card">
        <h3>Noch keine Lagerorte angelegt</h3>
        <p>Lege z. B. „Küche“, „Vorratskammer“ oder „Kühlschrank“ als oberste Ebene an.</p>
      </div>

      <div v-else class="pantry-locations-list">
        <article
          v-for="entry in hierarchicalLocations"
          :key="entry.location.id"
          class="pantry-location-card"
          :style="{ marginLeft: `${Math.min(entry.depth, 4) * 16}px` }"
        >
          <div class="pantry-location-thumb">
            <img
              v-if="entry.location.photo_id && photoPreviews[entry.location.photo_id]"
              :src="photoPreviews[entry.location.photo_id]"
              :alt="`Ortsfoto von ${entry.location.name}`"
            />
            <span v-else aria-hidden="true">🗄️</span>
          </div>

          <div class="pantry-location-info">
            <h3>{{ entry.location.name }}</h3>
            <p class="pantry-location-path">{{ entry.path }}</p>
            <p class="pantry-location-counts">
              {{ directItemCountMap[entry.location.id] ?? 0 }} direkte Vorräte
            </p>
          </div>

          <div class="pantry-card-actions">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              @click="openLocationCreate(entry.location.id)"
            >
              + Unterort
            </button>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              @click="openLocationEdit(entry.location)"
            >
              Bearbeiten
            </button>
            <button
              type="button"
              class="btn btn-danger btn-sm"
              @click="startDeleteLocation(entry.location)"
            >
              Löschen
            </button>
          </div>
        </article>
      </div>
    </div>

    <!-- Modal: Vorrat anlegen / bearbeiten -->
    <div
      v-if="showItemModal"
      class="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pantry-item-modal-title"
      @click.self="closeItemModal"
    >
      <div class="modal-card pantry-modal">
        <h3 id="pantry-item-modal-title">
          {{ editingItemId ? 'Vorrat bearbeiten' : 'Neuen Vorrat anlegen' }}
        </h3>

        <div class="pantry-form-grid">
          <label class="pantry-field">
            <span>Produktname *</span>
            <input
              v-model="itemDraft.name"
              type="text"
              placeholder="z. B. Dinkelmehl Typ 630"
              required
            />
          </label>

          <div class="pantry-field-row">
            <label class="pantry-field">
              <span>Menge (optional)</span>
              <input
                v-model="itemDraft.quantityText"
                type="number"
                min="0"
                step="any"
                placeholder="z. B. 500"
              />
            </label>

            <label class="pantry-field">
              <span>Einheit (optional)</span>
              <input
                v-model="itemDraft.unit"
                type="text"
                placeholder="z. B. g, ml, Stück"
              />
            </label>
          </div>

          <label class="pantry-field">
            <span>Lagerort (optional)</span>
            <select v-model="itemDraft.storage_location_id">
              <option value="">Ohne Lagerort</option>
              <option
                v-for="loc in sortedLocationOptions"
                :key="loc.id"
                :value="loc.id"
              >
                {{ loc.path }}
              </option>
            </select>
          </label>

          <label class="pantry-field">
            <span>Mindesthaltbarkeitsdatum (optional)</span>
            <input
              v-model="itemDraft.best_before_date"
              type="date"
            />
          </label>

          <div class="pantry-field">
            <span>Produktfoto (optional, getrennt vom Ortsfoto)</span>
            <div class="pantry-photo-box">
              <img
                v-if="itemPhotoPreviewUrl"
                :src="itemPhotoPreviewUrl"
                alt="Produktfoto-Vorschau"
                class="pantry-photo-preview"
              />
              <div class="pantry-photo-actions">
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="photoBusy"
                  @click="pickPhotoForItem('camera')"
                >
                  Foto aufnehmen
                </button>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="photoBusy"
                  @click="pickPhotoForItem('gallery')"
                >
                  Aus Galerie
                </button>
                <button
                  v-if="itemPhotoPreviewUrl"
                  type="button"
                  class="btn btn-danger btn-sm"
                  :disabled="photoBusy"
                  @click="clearItemPhoto"
                >
                  Foto entfernen
                </button>
              </div>
            </div>
          </div>
        </div>

        <p v-if="modalError" class="pantry-error-banner" role="alert">
          {{ modalError }}
        </p>

        <div class="pantry-modal-actions">
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="savingBusy"
            @click="closeItemModal"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="savingBusy || photoBusy"
            @click="saveItem"
          >
            {{ savingBusy ? 'Speichert...' : 'Speichern' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Modal: Lagerort anlegen / bearbeiten -->
    <div
      v-if="showLocationModal"
      class="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pantry-location-modal-title"
      @click.self="closeLocationModal"
    >
      <div class="modal-card pantry-modal">
        <h3 id="pantry-location-modal-title">
          {{ editingLocationId ? 'Lagerort bearbeiten' : 'Neuen Lagerort anlegen' }}
        </h3>

        <div class="pantry-form-grid">
          <label class="pantry-field">
            <span>Name des Lagerorts *</span>
            <input
              v-model="locationDraft.name"
              type="text"
              placeholder="z. B. Küche, Schrank 2, Fach 3"
              required
            />
          </label>

          <label class="pantry-field">
            <span>Übergeordneter Lagerort</span>
            <select v-model="locationDraft.parent_id">
              <option value="">Oberste Ebene (kein übergeordneter Ort)</option>
              <option
                v-for="loc in allowedParentLocationOptions"
                :key="loc.id"
                :value="loc.id"
              >
                {{ loc.path }}
              </option>
            </select>
          </label>

          <div class="pantry-field">
            <span>Ortsfoto (optional, getrennt von Produktfotos)</span>
            <div class="pantry-photo-box">
              <img
                v-if="locationPhotoPreviewUrl"
                :src="locationPhotoPreviewUrl"
                alt="Ortsfoto-Vorschau"
                class="pantry-photo-preview"
              />
              <div class="pantry-photo-actions">
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="photoBusy"
                  @click="pickPhotoForLocation('camera')"
                >
                  Ortsfoto aufnehmen
                </button>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="photoBusy"
                  @click="pickPhotoForLocation('gallery')"
                >
                  Aus Galerie
                </button>
                <button
                  v-if="locationPhotoPreviewUrl"
                  type="button"
                  class="btn btn-danger btn-sm"
                  :disabled="photoBusy"
                  @click="clearLocationPhoto"
                >
                  Foto entfernen
                </button>
              </div>
            </div>
          </div>
        </div>

        <p v-if="modalError" class="pantry-error-banner" role="alert">
          {{ modalError }}
        </p>

        <div class="pantry-modal-actions">
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="savingBusy"
            @click="closeLocationModal"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="savingBusy || photoBusy"
            @click="saveLocation"
          >
            {{ savingBusy ? 'Speichert...' : 'Speichern' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Modal: Vorrat löschen -->
    <div
      v-if="itemToDelete"
      class="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pantry-delete-item-title"
      @click.self="itemToDelete = null"
    >
      <div class="modal-card pantry-modal">
        <h3 id="pantry-delete-item-title">Vorrat löschen?</h3>
        <p>
          Möchtest du „{{ itemToDelete.name }}“ wirklich aus dem Vorrat entfernen?
        </p>
        <div class="pantry-modal-actions">
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="savingBusy"
            @click="itemToDelete = null"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-danger-solid"
            :disabled="savingBusy"
            @click="confirmDeleteItem"
          >
            Endgültig löschen
          </button>
        </div>
      </div>
    </div>

    <!-- Modal: Lagerort geschützt löschen -->
    <div
      v-if="locationDeleteState"
      class="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pantry-delete-loc-title"
      @click.self="locationDeleteState = null"
    >
      <div class="modal-card pantry-modal">
        <h3 id="pantry-delete-loc-title">
          Lagerort „{{ locationDeleteState.location.name }}“ löschen
        </h3>

        <p v-if="locationDeleteState.impact.childLocations.length === 0 && locationDeleteState.impact.directItemCount === 0">
          Dieser Lagerort ist leer und kann sicher gelöscht werden.
        </p>

        <div v-else class="pantry-delete-guard-box">
          <p>
            Dieser Lagerort ist nicht leer:
            <strong>{{ locationDeleteState.impact.directItemCount }} direkte Vorräte</strong>
            und
            <strong>{{ locationDeleteState.impact.childLocations.length }} direkte Unterorte</strong>
            würden betroffen sein.
          </p>

          <label class="pantry-radio-row">
            <input
              v-model="locationDeleteState.mode"
              type="radio"
              value="move"
            />
            <span>Inhalte in anderen Lagerort verschieben und diesen Ort löschen</span>
          </label>

          <select
            v-if="locationDeleteState.mode === 'move'"
            v-model="locationDeleteState.targetLocationId"
            class="pantry-filter-select"
            aria-label="Ziel-Lagerort"
          >
            <option value="">Oberste Ebene / Ohne Lagerort</option>
            <option
              v-for="target in locationDeleteState.moveTargets"
              :key="target.id"
              :value="target.id"
            >
              {{ target.path }}
            </option>
          </select>

          <label class="pantry-radio-row">
            <input
              v-model="locationDeleteState.mode"
              type="radio"
              value="unassign"
            />
            <span>Vorräte ohne Lagerort behalten und Unterorte hochstufen</span>
          </label>
        </div>

        <div class="pantry-modal-actions">
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="savingBusy"
            @click="locationDeleteState = null"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-danger-solid"
            :disabled="savingBusy"
            @click="confirmDeleteLocation"
          >
            Lagerort löschen
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { StoredMediaAsset } from '../services/media-vault';
import {
  PantryRepository,
  buildLocationPath,
  getDescendantLocationIds,
  getExpiryStatus,
  getLocalTodayIso,
  normalizePantryName,
  type ExpiryStatus,
  type LocationDeleteImpact,
  type PantryItem,
  type StorageLocation,
} from '../services/pantry-repository';

const props = defineProps<{
  capturePhoto: () => Promise<StoredMediaAsset | null>;
  selectPhoto: () => Promise<StoredMediaAsset | null>;
  loadPhotoAsDataUrl: (mediaId: string) => Promise<string>;
  cleanupDetachedPhoto: (mediaId: string | null) => Promise<void>;
}>();

const pantryRepository = new PantryRepository();

const loading = ref(true);
const savingBusy = ref(false);
const photoBusy = ref(false);
const activeTab = ref<'items' | 'locations'>('items');
const statusMessage = ref<string | null>(null);
const errorMessage = ref<string | null>(null);
const modalError = ref<string | null>(null);

const items = ref<PantryItem[]>([]);
const locations = ref<StorageLocation[]>([]);
const photoPreviews = ref<Record<string, string>>({});

const searchQuery = ref('');
const locationFilterId = ref('all');
const expiryFilter = ref<'all' | 'attention' | 'expired'>('all');

// Item Modal state
const showItemModal = ref(false);
const editingItemId = ref<string | null>(null);
const itemDraft = ref({
  name: '',
  quantityText: '',
  unit: '',
  storage_location_id: '',
  best_before_date: '',
});
const stagedItemPhoto = ref<StoredMediaAsset | null | undefined>(undefined);
const itemPhotoPreviewUrl = ref<string | null>(null);

// Location Modal state
const showLocationModal = ref(false);
const editingLocationId = ref<string | null>(null);
const locationDraft = ref({
  name: '',
  parent_id: '',
});
const stagedLocationPhoto = ref<StoredMediaAsset | null | undefined>(undefined);
const locationPhotoPreviewUrl = ref<string | null>(null);

// Delete Modals
const itemToDelete = ref<PantryItem | null>(null);
const locationDeleteState = ref<{
  location: StorageLocation;
  impact: LocationDeleteImpact;
  mode: 'move' | 'unassign';
  targetLocationId: string;
  moveTargets: Array<{ id: string; path: string }>;
} | null>(null);

const todayIso = computed(() => getLocalTodayIso());

const sortedLocationOptions = computed(() =>
  locations.value
    .map(loc => ({
      id: loc.id,
      path: buildLocationPath(loc.id, locations.value),
    }))
    .sort((a, b) => a.path.localeCompare(b.path, 'de-DE')),
);

const hierarchicalLocations = computed(() => {
  const byParent = new Map<string | null, StorageLocation[]>();
  for (const loc of locations.value) {
    const key = loc.parent_id ?? null;
    const list = byParent.get(key) ?? [];
    list.push(loc);
    byParent.set(key, list);
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.sort_order - b.sort_order || a.name.localeCompare(b.name, 'de-DE'));
  }

  const flat: Array<{ location: StorageLocation; depth: number; path: string }> = [];
  const visited = new Set<string>();

  const walk = (parentId: string | null, depth: number) => {
    const children = byParent.get(parentId) ?? [];
    for (const child of children) {
      if (visited.has(child.id)) continue;
      visited.add(child.id);
      flat.push({
        location: child,
        depth,
        path: buildLocationPath(child.id, locations.value),
      });
      walk(child.id, depth + 1);
    }
  };

  walk(null, 0);
  // Verwaiste Orte als Fallback anhängen
  for (const loc of locations.value) {
    if (!visited.has(loc.id)) {
      flat.push({
        location: loc,
        depth: 0,
        path: buildLocationPath(loc.id, locations.value),
      });
    }
  }

  return flat;
});

const allowedParentLocationOptions = computed(() => {
  if (!editingLocationId.value) {
    return sortedLocationOptions.value;
  }
  const blockedIds = getDescendantLocationIds(editingLocationId.value, locations.value);
  return sortedLocationOptions.value.filter(loc => !blockedIds.has(loc.id));
});

const directItemCountMap = computed(() => {
  const counts: Record<string, number> = {};
  for (const item of items.value) {
    if (item.storage_location_id) {
      counts[item.storage_location_id] = (counts[item.storage_location_id] ?? 0) + 1;
    }
  }
  return counts;
});

const expiredCount = computed(
  () =>
    items.value.filter(
      item => getExpiryStatus(item.best_before_date, todayIso.value) === 'expired',
    ).length,
);

const soonCount = computed(
  () =>
    items.value.filter(
      item => getExpiryStatus(item.best_before_date, todayIso.value) === 'soon',
    ).length,
);

const filteredItems = computed(() => {
  const query = normalizePantryName(searchQuery.value);
  const allowedLocations =
    locationFilterId.value !== 'all' && locationFilterId.value !== 'unassigned'
      ? getDescendantLocationIds(locationFilterId.value, locations.value)
      : null;

  return items.value.filter(item => {
    if (query) {
      const pathNorm = normalizePantryName(
        getLocationPathLabel(item.storage_location_id),
      );
      if (!item.normalized_name.includes(query) && !pathNorm.includes(query)) {
        return false;
      }
    }

    if (locationFilterId.value === 'unassigned') {
      if (item.storage_location_id !== null) return false;
    } else if (allowedLocations) {
      if (!item.storage_location_id || !allowedLocations.has(item.storage_location_id)) {
        return false;
      }
    }

    const exp = getItemExpiryStatus(item.best_before_date);
    if (expiryFilter.value === 'expired' && exp !== 'expired') return false;
    if (expiryFilter.value === 'attention' && exp !== 'expired' && exp !== 'soon') {
      return false;
    }

    return true;
  });
});

function getItemExpiryStatus(bestBeforeDate: string | null): ExpiryStatus {
  return getExpiryStatus(bestBeforeDate, todayIso.value);
}

function getLocationPathLabel(locationId: string | null): string {
  return buildLocationPath(locationId, locations.value);
}

function formatQuantity(qty: number | null): string {
  if (qty === null) return '';
  return Number.isInteger(qty) ? String(qty) : qty.toLocaleString('de-DE');
}

function formatDateDe(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}.${m}.${y}`;
}

async function loadPhotoPreviewsForCurrentData(): Promise<void> {
  const mediaIds = new Set<string>();
  for (const item of items.value) {
    if (item.product_photo_id) mediaIds.add(item.product_photo_id);
  }
  for (const loc of locations.value) {
    if (loc.photo_id) mediaIds.add(loc.photo_id);
  }

  const next = { ...photoPreviews.value };
  for (const mediaId of mediaIds) {
    if (next[mediaId]) continue;
    try {
      next[mediaId] = await props.loadPhotoAsDataUrl(mediaId);
    } catch {
      // Fehlendes Bild ignorieren
    }
  }
  photoPreviews.value = next;
}

async function refreshData(): Promise<void> {
  loading.value = true;
  errorMessage.value = null;
  try {
    const [loadedLocations, loadedItems] = await Promise.all([
      pantryRepository.getAllLocations(),
      pantryRepository.getAllItems(),
    ]);
    locations.value = loadedLocations;
    items.value = loadedItems;
    await loadPhotoPreviewsForCurrentData();
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    loading.value = false;
  }
}

onMounted(() => {
  void refreshData();
});

defineExpose({ refreshData });

function openItemCreate(): void {
  editingItemId.value = null;
  itemDraft.value = {
    name: '',
    quantityText: '',
    unit: '',
    storage_location_id:
      locationFilterId.value !== 'all' && locationFilterId.value !== 'unassigned'
        ? locationFilterId.value
        : '',
    best_before_date: '',
  };
  stagedItemPhoto.value = undefined;
  itemPhotoPreviewUrl.value = null;
  modalError.value = null;
  showItemModal.value = true;
}

function openItemEdit(item: PantryItem): void {
  editingItemId.value = item.id;
  itemDraft.value = {
    name: item.name,
    quantityText: item.quantity === null ? '' : String(item.quantity),
    unit: item.unit,
    storage_location_id: item.storage_location_id ?? '',
    best_before_date: item.best_before_date ?? '',
  };
  stagedItemPhoto.value = undefined;
  itemPhotoPreviewUrl.value =
    item.product_photo_id ? photoPreviews.value[item.product_photo_id] ?? null : null;
  modalError.value = null;
  showItemModal.value = true;
}

async function closeItemModal(): Promise<void> {
  if (stagedItemPhoto.value) {
    await props.cleanupDetachedPhoto(stagedItemPhoto.value.mediaId).catch(() => {});
  }
  stagedItemPhoto.value = undefined;
  itemPhotoPreviewUrl.value = null;
  showItemModal.value = false;
}

async function pickPhotoForItem(source: 'camera' | 'gallery'): Promise<void> {
  if (photoBusy.value) return;
  photoBusy.value = true;
  modalError.value = null;
  try {
    const asset =
      source === 'camera' ? await props.capturePhoto() : await props.selectPhoto();
    if (!asset) return;
    if (stagedItemPhoto.value) {
      await props.cleanupDetachedPhoto(stagedItemPhoto.value.mediaId).catch(() => {});
    }
    stagedItemPhoto.value = asset;
    itemPhotoPreviewUrl.value = await props.loadPhotoAsDataUrl(asset.mediaId);
  } catch (err) {
    modalError.value = err instanceof Error ? err.message : String(err);
  } finally {
    photoBusy.value = false;
  }
}

async function clearItemPhoto(): Promise<void> {
  if (stagedItemPhoto.value) {
    await props.cleanupDetachedPhoto(stagedItemPhoto.value.mediaId).catch(() => {});
  }
  stagedItemPhoto.value = null;
  itemPhotoPreviewUrl.value = null;
}

async function saveItem(): Promise<void> {
  if (savingBusy.value) return;
  modalError.value = null;
  statusMessage.value = null;

  const trimmedName = itemDraft.value.name.trim();
  if (!trimmedName) {
    modalError.value = 'Bitte gib einen Produktnamen ein.';
    return;
  }

  let parsedQty: number | null = null;
  if (itemDraft.value.quantityText.trim() !== '') {
    const num = Number(itemDraft.value.quantityText.replace(',', '.'));
    if (!Number.isFinite(num) || num < 0) {
      modalError.value = 'Bitte gib eine gültige Menge (0 oder größer) ein.';
      return;
    }
    parsedQty = num;
  }

  savingBusy.value = true;
  try {
    const payload = {
      name: trimmedName,
      quantity: parsedQty,
      unit: itemDraft.value.unit.trim(),
      storage_location_id: itemDraft.value.storage_location_id || null,
      best_before_date: itemDraft.value.best_before_date || null,
    };

    if (editingItemId.value) {
      const oldPhotoId = await pantryRepository.updateItem(
        editingItemId.value,
        payload,
        stagedItemPhoto.value,
      );
      if (oldPhotoId) {
        await props.cleanupDetachedPhoto(oldPhotoId).catch(() => {});
      }
      statusMessage.value = `Vorrat „${trimmedName}“ wurde aktualisiert.`;
    } else {
      await pantryRepository.createItem(payload, stagedItemPhoto.value ?? null);
      statusMessage.value = `Vorrat „${trimmedName}“ wurde angelegt.`;
    }

    stagedItemPhoto.value = undefined;
    showItemModal.value = false;
    await refreshData();
  } catch (err) {
    modalError.value = err instanceof Error ? err.message : String(err);
  } finally {
    savingBusy.value = false;
  }
}

function askDeleteItem(item: PantryItem): void {
  itemToDelete.value = item;
}

async function confirmDeleteItem(): Promise<void> {
  if (!itemToDelete.value || savingBusy.value) return;
  savingBusy.value = true;
  errorMessage.value = null;
  try {
    const target = itemToDelete.value;
    const oldPhotoId = await pantryRepository.deleteItem(target.id);
    if (oldPhotoId) {
      await props.cleanupDetachedPhoto(oldPhotoId).catch(() => {});
    }
    itemToDelete.value = null;
    statusMessage.value = `Vorrat „${target.name}“ wurde gelöscht.`;
    await refreshData();
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    savingBusy.value = false;
  }
}

function openLocationCreate(parentId: string | null): void {
  editingLocationId.value = null;
  locationDraft.value = {
    name: '',
    parent_id: parentId ?? '',
  };
  stagedLocationPhoto.value = undefined;
  locationPhotoPreviewUrl.value = null;
  modalError.value = null;
  showLocationModal.value = true;
}

function openLocationEdit(location: StorageLocation): void {
  editingLocationId.value = location.id;
  locationDraft.value = {
    name: location.name,
    parent_id: location.parent_id ?? '',
  };
  stagedLocationPhoto.value = undefined;
  locationPhotoPreviewUrl.value =
    location.photo_id ? photoPreviews.value[location.photo_id] ?? null : null;
  modalError.value = null;
  showLocationModal.value = true;
}

async function closeLocationModal(): Promise<void> {
  if (stagedLocationPhoto.value) {
    await props.cleanupDetachedPhoto(stagedLocationPhoto.value.mediaId).catch(() => {});
  }
  stagedLocationPhoto.value = undefined;
  locationPhotoPreviewUrl.value = null;
  showLocationModal.value = false;
}

async function pickPhotoForLocation(source: 'camera' | 'gallery'): Promise<void> {
  if (photoBusy.value) return;
  photoBusy.value = true;
  modalError.value = null;
  try {
    const asset =
      source === 'camera' ? await props.capturePhoto() : await props.selectPhoto();
    if (!asset) return;
    if (stagedLocationPhoto.value) {
      await props.cleanupDetachedPhoto(stagedLocationPhoto.value.mediaId).catch(() => {});
    }
    stagedLocationPhoto.value = asset;
    locationPhotoPreviewUrl.value = await props.loadPhotoAsDataUrl(asset.mediaId);
  } catch (err) {
    modalError.value = err instanceof Error ? err.message : String(err);
  } finally {
    photoBusy.value = false;
  }
}

async function clearLocationPhoto(): Promise<void> {
  if (stagedLocationPhoto.value) {
    await props.cleanupDetachedPhoto(stagedLocationPhoto.value.mediaId).catch(() => {});
  }
  stagedLocationPhoto.value = null;
  locationPhotoPreviewUrl.value = null;
}

async function saveLocation(): Promise<void> {
  if (savingBusy.value) return;
  modalError.value = null;
  statusMessage.value = null;

  const trimmedName = locationDraft.value.name.trim();
  if (!trimmedName) {
    modalError.value = 'Bitte gib einen Namen für den Lagerort ein.';
    return;
  }

  savingBusy.value = true;
  try {
    const payload = {
      name: trimmedName,
      parent_id: locationDraft.value.parent_id || null,
    };

    if (editingLocationId.value) {
      const oldPhotoId = await pantryRepository.updateLocation(
        editingLocationId.value,
        payload,
        stagedLocationPhoto.value,
      );
      if (oldPhotoId) {
        await props.cleanupDetachedPhoto(oldPhotoId).catch(() => {});
      }
      statusMessage.value = `Lagerort „${trimmedName}“ wurde aktualisiert.`;
    } else {
      await pantryRepository.createLocation(payload, stagedLocationPhoto.value ?? null);
      statusMessage.value = `Lagerort „${trimmedName}“ wurde angelegt.`;
    }

    stagedLocationPhoto.value = undefined;
    showLocationModal.value = false;
    await refreshData();
  } catch (err) {
    modalError.value = err instanceof Error ? err.message : String(err);
  } finally {
    savingBusy.value = false;
  }
}

async function startDeleteLocation(location: StorageLocation): Promise<void> {
  errorMessage.value = null;
  try {
    const impact = await pantryRepository.getLocationDeleteImpact(location.id);
    const blocked = getDescendantLocationIds(location.id, locations.value);
    const moveTargets = sortedLocationOptions.value.filter(
      opt => !blocked.has(opt.id),
    );
    locationDeleteState.value = {
      location,
      impact,
      mode: moveTargets.length > 0 ? 'move' : 'unassign',
      targetLocationId: location.parent_id ?? moveTargets[0]?.id ?? '',
      moveTargets,
    };
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  }
}

async function confirmDeleteLocation(): Promise<void> {
  if (!locationDeleteState.value || savingBusy.value) return;
  savingBusy.value = true;
  errorMessage.value = null;

  try {
    const state = locationDeleteState.value;
    const isEmpty =
      state.impact.childLocations.length === 0 &&
      state.impact.directItemCount === 0;

    const strategy = isEmpty
      ? ({ mode: 'abort' } as const)
      : state.mode === 'move'
        ? ({
            mode: 'move',
            targetLocationId: state.targetLocationId || null,
          } as const)
        : ({ mode: 'unassign' } as const);

    const oldPhotoId = await pantryRepository.deleteLocation(state.location.id, strategy);
    if (oldPhotoId) {
      await props.cleanupDetachedPhoto(oldPhotoId).catch(() => {});
    }
    if (locationFilterId.value === state.location.id) {
      locationFilterId.value = 'all';
    }
    locationDeleteState.value = null;
    statusMessage.value = `Lagerort „${state.location.name}“ wurde gelöscht.`;
    await refreshData();
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    savingBusy.value = false;
  }
}
</script>

<style scoped>
.pantry-view {
  max-width: var(--container-max);
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.pantry-header-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.pantry-header-top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.pantry-header-top h2 {
  font-size: var(--text-xl);
}

.pantry-subtitle {
  margin-top: 2px;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.pantry-mode-switch {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.pantry-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.pantry-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.pantry-search-input {
  flex: 1 1 220px;
  min-height: var(--touch-min);
  padding: 8px 12px;
}

.pantry-filter-select {
  flex: 0 1 220px;
  min-height: var(--touch-min);
  padding: 8px 10px;
}

.pantry-locations-hint {
  flex: 1 1 260px;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.pantry-empty-card {
  padding: var(--space-6);
  border-radius: var(--radius-lg);
  border: 1px dashed var(--color-border-strong);
  background: var(--color-bg-elevated);
  text-align: center;
}

.pantry-empty-card h3 {
  margin-bottom: var(--space-2);
}

.pantry-empty-card p {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.pantry-items-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
  gap: var(--space-4);
}

.pantry-item-card {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.pantry-item-media {
  width: 100%;
  aspect-ratio: var(--aspect-recipe-card);
  background: var(--color-bg-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.pantry-item-media img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.pantry-item-media-placeholder {
  font-size: 2.5rem;
  opacity: 0.7;
}

.pantry-item-body {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-4);
}

.pantry-item-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
}

.pantry-item-head h3 {
  font-size: var(--text-md);
  overflow-wrap: anywhere;
}

.pantry-qty-chip {
  flex: 0 0 auto;
  padding: 3px 9px;
  border-radius: var(--radius-xs);
  background: var(--color-bg-secondary);
  border: 1px solid var(--color-border);
  font-size: var(--text-sm);
  font-weight: 600;
}

.pantry-location-line {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
}

.pantry-location-line.is-muted {
  color: var(--color-text-muted);
}

.pantry-expiry-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.pantry-badge-expired {
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger);
}

.pantry-badge-soon {
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
}

.pantry-card-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: auto;
  padding-top: var(--space-2);
}

.pantry-locations-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.pantry-location-card {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.pantry-location-thumb {
  width: 56px;
  height: 56px;
  flex: 0 0 56px;
  border-radius: var(--radius-sm);
  background: var(--color-bg-secondary);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  font-size: 1.5rem;
}

.pantry-location-thumb img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.pantry-location-info {
  flex: 1 1 200px;
  min-width: 0;
}

.pantry-location-info h3 {
  font-size: var(--text-base);
}

.pantry-location-path {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
}

.pantry-location-counts {
  font-size: var(--text-xs);
  color: var(--color-text-muted);
  margin-top: 2px;
}

.pantry-modal {
  width: min(100%, 540px);
  max-height: 90vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.pantry-form-grid {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.pantry-field-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}

.pantry-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.pantry-field > span {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-secondary);
}

.pantry-field input,
.pantry-field select {
  min-height: var(--touch-min);
  padding: 8px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.pantry-photo-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px dashed var(--color-border-strong);
  background: var(--color-bg-elevated);
}

.pantry-photo-preview {
  width: 100%;
  max-height: 180px;
  object-fit: cover;
  border-radius: var(--radius-xs);
}

.pantry-photo-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.pantry-delete-guard-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.pantry-radio-row {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  font-size: var(--text-sm);
  cursor: pointer;
}

.pantry-modal-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}

.pantry-error-banner {
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-size: var(--text-sm);
}
</style>
