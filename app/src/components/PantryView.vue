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
          <option value="unassigned">{{ UNASSIGNED_STORAGE_LOCATION_LABEL }}</option>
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
          @click="openScannerModal('barcode')"
        >
          📷 Produkt scannen
        </button>

        <button
          type="button"
          class="btn btn-secondary"
          @click="openScannerModal('history')"
        >
          📦 Bekannte Produkte
        </button>

        <button
          type="button"
          class="btn btn-secondary"
          @click="openItemCreate"
        >
          + Vorrat anlegen
        </button>
      </div>

      <div v-if="loading" class="pantry-empty-card">
        Vorräte werden geladen...
      </div>

      <!-- Bereich: Noch einzuräumen (ohne Lagerort) -->
      <section
        v-if="!loading && unassignedItems.length > 0"
        class="pantry-unassigned-panel"
        aria-label="Noch einzuräumen"
      >
        <div class="pantry-unassigned-head">
          <div>
            <h3>Noch einzuräumen ({{ unassignedItems.length }})</h3>
            <p class="pantry-unassigned-sub">
              {{ UNASSIGNED_STORAGE_LOCATION_LABEL }} – weise direkt einen Lagerort zu oder belasse Artikel ohne Lagerort.
            </p>
          </div>
          <button
            v-if="locations.length > 0"
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="savingBusy"
            @click="toggleSelectAllUnassigned"
          >
            {{ allUnassignedSelected ? 'Auswahl aufheben' : 'Alle auswählen' }}
          </button>
        </div>

        <div
          v-if="locations.length > 0 && selectedUnassignedIds.length > 0"
          class="pantry-bulk-assign-bar"
        >
          <span class="tabular-nums">{{ selectedUnassignedIds.length }} ausgewählt:</span>
          <select
            v-model="bulkAssignLocationId"
            class="pantry-filter-select"
            aria-label="Ziel-Lagerort für Auswahl"
            :disabled="savingBusy"
          >
            <option value="">Lagerort wählen ...</option>
            <option
              v-for="loc in sortedLocationOptions"
              :key="loc.id"
              :value="loc.id"
            >
              {{ loc.path }}
            </option>
          </select>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            :disabled="savingBusy || !bulkAssignLocationId"
            @click="assignSelectedUnassignedLocation"
          >
            Lagerort zuweisen
          </button>
        </div>

        <p v-else-if="locations.length === 0" class="pantry-unassigned-hint">
          Noch keine Lagerorte vorhanden. Du kannst im Tab „Lagerorte“ Orte anlegen – Vorräte funktionieren aber auch ohne Lagerort.
        </p>

        <ul class="pantry-unassigned-list">
          <li
            v-for="item in unassignedItems"
            :key="item.id"
            class="pantry-unassigned-row"
          >
            <label
              v-if="locations.length > 0"
              class="pantry-unassigned-check"
              :aria-label="`${item.name} für Sammelzuweisung auswählen`"
            >
              <input
                type="checkbox"
                :checked="selectedUnassignedIds.includes(item.id)"
                :disabled="savingBusy"
                @change="toggleUnassignedSelection(item.id)"
              />
            </label>

            <div class="pantry-unassigned-info">
              <div class="pantry-unassigned-title-line">
                <strong>{{ item.name }}</strong>
                <span v-if="item.quantity !== null || item.unit" class="tabular-nums">
                  – {{ formatQuantity(item.quantity) }} {{ item.unit }}
                </span>
              </div>
              <p class="pantry-unassigned-meta">
                <span>{{ UNASSIGNED_STORAGE_LOCATION_LABEL }}</span>
                <template v-if="item.last_purchased_at">
                  <span aria-hidden="true"> · </span>
                  <span>Gekauft {{ formatIsoTimestampDe(item.last_purchased_at) }}</span>
                </template>
                <template v-if="item.brand">
                  <span aria-hidden="true"> · </span>
                  <span>{{ item.brand }}</span>
                </template>
                <template v-if="item.purchase_price !== null">
                  <span aria-hidden="true"> · </span>
                  <span class="tabular-nums">{{ formatPriceEuro(item.purchase_price) }}</span>
                </template>
              </p>
            </div>

            <div v-if="locations.length > 0" class="pantry-unassigned-action">
              <select
                class="pantry-inline-location-select"
                :aria-label="`Lagerort für ${item.name} zuweisen`"
                :disabled="savingBusy"
                value=""
                @change="onSingleUnassignedLocationSelect(item.id, $event)"
              >
                <option value="">Lagerort zuweisen ...</option>
                <option
                  v-for="loc in sortedLocationOptions"
                  :key="loc.id"
                  :value="loc.id"
                >
                  {{ loc.path }}
                </option>
              </select>
            </div>
          </li>
        </ul>
      </section>

      <div v-if="!loading && filteredItems.length === 0" class="pantry-empty-card">
        <h3>Keine passenden Vorräte gefunden</h3>
        <p>
          {{ items.length === 0
            ? 'Lege deinen ersten Vorrat an und ordne ihn optional einem Lagerort zu.'
            : 'Passe Suche oder Filter an, um weitere Vorräte anzuzeigen.' }}
        </p>
      </div>

      <div v-else-if="!loading" class="pantry-items-grid">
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
              {{ getLocationPathLabel(item.storage_location_id) || 'Unbekannter Ort' }}
            </p>
            <p v-else class="pantry-location-line is-muted">
              {{ UNASSIGNED_STORAGE_LOCATION_LABEL }}
            </p>

            <p
              v-if="item.brand || item.category || item.last_purchased_at || item.purchase_price !== null || item.barcode"
              class="pantry-item-purchase-meta"
            >
              <template v-if="item.brand">
                <span>{{ item.brand }}</span>
              </template>
              <template v-if="item.category">
                <span v-if="item.brand" aria-hidden="true"> · </span>
                <span>{{ item.category }}</span>
              </template>
              <template v-if="item.last_purchased_at">
                <span v-if="item.brand || item.category" aria-hidden="true"> · </span>
                <span>Gekauft {{ formatIsoTimestampDe(item.last_purchased_at) }}</span>
              </template>
              <template v-if="item.purchase_price !== null">
                <span v-if="item.brand || item.category || item.last_purchased_at" aria-hidden="true"> · </span>
                <span class="tabular-nums">{{ formatPriceEuro(item.purchase_price) }}</span>
              </template>
              <template v-if="item.barcode">
                <span v-if="item.brand || item.category || item.last_purchased_at || item.purchase_price !== null" aria-hidden="true"> · </span>
                <span class="tabular-nums">EAN {{ item.barcode }}</span>
              </template>
            </p>

            <p
              v-if="(item.allergens && item.allergens.length > 0) || item.nutriments?.nutrition_grade || item.source_attribution"
              class="pantry-item-purchase-meta"
            >
              <template v-if="item.nutriments?.nutrition_grade">
                <span>Nutri-Score {{ item.nutriments.nutrition_grade }}</span>
              </template>
              <template v-if="item.allergens && item.allergens.length > 0">
                <span v-if="item.nutriments?.nutrition_grade" aria-hidden="true"> · </span>
                <span>Allergene: {{ item.allergens.join(', ') }}</span>
              </template>
              <template v-if="item.source_attribution">
                <span v-if="item.nutriments?.nutrition_grade || (item.allergens && item.allergens.length > 0)" aria-hidden="true"> · </span>
                <span>{{ item.source_attribution }}</span>
              </template>
            </p>

            <div class="pantry-expiry-row">
              <span
                v-if="getItemExpiryStatus(item.best_before_date) === 'expired'"
                class="status-badge pantry-badge-expired"
              >
                <template v-if="item.expiry_type === 'use_by'">
                  ⚠ Verbrauchsdatum überschritten ({{ formatDateDe(item.best_before_date!) }}) · nicht verzehren
                </template>
                <template v-else>
                  ⚠ MHD erreicht ({{ formatDateDe(item.best_before_date!) }}) · bitte prüfen
                </template>
              </span>
              <span
                v-else-if="getItemExpiryStatus(item.best_before_date) === 'soon'"
                class="status-badge pantry-badge-soon"
              >
                <template v-if="item.expiry_type === 'use_by'">
                  ⏳ Verbrauchsdatum bald ({{ formatDateDe(item.best_before_date!) }})
                </template>
                <template v-else>
                  ⏳ MHD bald erreicht ({{ formatDateDe(item.best_before_date!) }})
                </template>
              </span>
              <span
                v-else-if="item.best_before_date"
                class="status-badge status-badge-muted"
              >
                {{ item.expiry_type === 'use_by' ? 'Verbrauchen bis' : 'MHD' }}: {{ formatDateDe(item.best_before_date) }}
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
        <div class="pantry-modal-header-row">
          <h3 id="pantry-item-modal-title">
            {{ editingItemId ? 'Vorrat bearbeiten' : 'Neuen Vorrat anlegen' }}
          </h3>
          <button
            v-if="!editingItemId"
            type="button"
            class="btn btn-secondary btn-sm"
            @click="switchCreateModalToScanner"
          >
            📷 Scanner / OCR
          </button>
        </div>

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

          <div class="pantry-field-row">
            <label class="pantry-field">
              <span>{{ itemDraft.expiry_type === 'use_by' ? 'Verbrauchsdatum (optional)' : 'Mindesthaltbarkeitsdatum (optional)' }}</span>
              <input
                v-model="itemDraft.best_before_date"
                type="date"
              />
            </label>

            <label class="pantry-field">
              <span>Art des Datums</span>
              <select v-model="itemDraft.expiry_type">
                <option value="mhd">MHD (Mindestens haltbar bis)</option>
                <option value="use_by">Verbrauchsdatum (Zu verbrauchen bis)</option>
              </select>
            </label>
          </div>

          <div class="pantry-field-row">
            <label class="pantry-field">
              <span>Marke (optional)</span>
              <input
                v-model="itemDraft.brand"
                type="text"
                maxlength="80"
                placeholder="z. B. Alnatura"
              />
            </label>

            <label class="pantry-field">
              <span>Kaufpreis in € (optional)</span>
              <input
                v-model="itemDraft.purchasePriceText"
                type="number"
                min="0"
                step="0.01"
                inputmode="decimal"
                placeholder="z. B. 2,49"
              />
            </label>
          </div>

          <div class="pantry-field-row">
            <label class="pantry-field">
              <span>Barcode (optional)</span>
              <input
                v-model="itemDraft.barcode"
                type="text"
                maxlength="64"
                placeholder="z. B. 4001234567890"
              />
            </label>

            <label class="pantry-field">
              <span>Kategorie (optional)</span>
              <input
                v-model="itemDraft.category"
                type="text"
                maxlength="80"
                placeholder="z. B. Getreide &amp; Mehl"
              />
            </label>
          </div>

          <p v-if="itemDraft.last_purchased_at" class="pantry-modal-meta-note">
            Letzter Kauf: {{ formatIsoTimestampDe(itemDraft.last_purchased_at) }}
          </p>
          <p v-if="itemDraft.source_attribution" class="pantry-modal-meta-note">
            Quelle: {{ itemDraft.source_attribution }}
          </p>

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

    <ProductScannerModal
      v-if="showScannerModal"
      :locations="locations"
      :initial-mode="scannerInitialMode"
      :capture-photo="capturePhoto"
      :select-photo="selectPhoto"
      :load-photo-as-data-url="loadPhotoAsDataUrl"
      :cleanup-detached-photo="cleanupDetachedPhoto"
      @close="showScannerModal = false"
      @confirmed="onProductScannerConfirmed"
    />
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { StoredMediaAsset } from '../services/media-vault';
import {
  PantryRepository,
  UNASSIGNED_STORAGE_LOCATION_LABEL,
  buildLocationPath,
  getDescendantLocationIds,
  getExpiryStatus,
  getLocalTodayIso,
  normalizePantryName,
  type ExpiryStatus,
  type LocationDeleteImpact,
  type PantryExpiryType,
  type PantryItem,
  type StorageLocation,
} from '../services/pantry-repository';
import type { ConfirmScannedProductResult } from '../services/product-catalog-repository';
import type { ProductNutriments } from '../services/product-recognition-types';
import ProductScannerModal from './ProductScannerModal.vue';

const props = defineProps<{
  capturePhoto: () => Promise<StoredMediaAsset | null>;
  selectPhoto: () => Promise<StoredMediaAsset | null>;
  loadPhotoAsDataUrl: (mediaId: string) => Promise<string>;
  cleanupDetachedPhoto: (mediaId: string | null) => Promise<void>;
}>();

const emit = defineEmits<{
  (e: 'changed'): void;
}>();

const pantryRepository = new PantryRepository();

const loading = ref(true);
const savingBusy = ref(false);
const photoBusy = ref(false);
const activeTab = ref<'items' | 'locations'>('items');
const statusMessage = ref<string | null>(null);
const errorMessage = ref<string | null>(null);
const modalError = ref<string | null>(null);
const showScannerModal = ref(false);
const scannerInitialMode = ref<'barcode' | 'ocr' | 'history'>('barcode');

const items = ref<PantryItem[]>([]);
const locations = ref<StorageLocation[]>([]);
const photoPreviews = ref<Record<string, string>>({});

const searchQuery = ref('');
const locationFilterId = ref('all');
const expiryFilter = ref<'all' | 'attention' | 'expired'>('all');
const selectedUnassignedIds = ref<string[]>([]);
const bulkAssignLocationId = ref('');

// Item Modal state
const showItemModal = ref(false);
const editingItemId = ref<string | null>(null);
const itemDraft = ref({
  name: '',
  quantityText: '',
  unit: '',
  storage_location_id: '',
  best_before_date: '',
  expiry_type: 'mhd' as PantryExpiryType,
  brand: '',
  barcode: '',
  purchasePriceText: '',
  last_purchased_at: null as string | null,
  product_id: null as string | null,
  category: '',
  ingredients_text: '',
  allergens: [] as string[],
  nutriments: {} as ProductNutriments,
  source_attribution: '',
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

const unassignedItems = computed(() =>
  items.value.filter(item => item.storage_location_id === null),
);

const allUnassignedSelected = computed(() =>
  unassignedItems.value.length > 0 &&
  unassignedItems.value.every(item => selectedUnassignedIds.value.includes(item.id)),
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
      const brandNorm = normalizePantryName(item.brand ?? '');
      const barcodeLower = (item.barcode ?? '').toLowerCase();
      if (
        !item.normalized_name.includes(query) &&
        !pathNorm.includes(query) &&
        !brandNorm.includes(query) &&
        !barcodeLower.includes(query)
      ) {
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

function formatIsoTimestampDe(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('de-DE', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function formatPriceEuro(price: number | null): string {
  if (price === null || !Number.isFinite(price)) return '';
  return `${price.toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;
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
    const unassignedIdSet = new Set(
      loadedItems.filter(i => i.storage_location_id === null).map(i => i.id),
    );
    selectedUnassignedIds.value = selectedUnassignedIds.value.filter(id =>
      unassignedIdSet.has(id),
    );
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

function toggleUnassignedSelection(itemId: string): void {
  if (selectedUnassignedIds.value.includes(itemId)) {
    selectedUnassignedIds.value = selectedUnassignedIds.value.filter(id => id !== itemId);
  } else {
    selectedUnassignedIds.value = [...selectedUnassignedIds.value, itemId];
  }
}

function toggleSelectAllUnassigned(): void {
  if (allUnassignedSelected.value) {
    selectedUnassignedIds.value = [];
  } else {
    selectedUnassignedIds.value = unassignedItems.value.map(i => i.id);
  }
}

async function onSingleUnassignedLocationSelect(
  itemId: string,
  event: Event,
): Promise<void> {
  const select = event.target as HTMLSelectElement;
  const targetLocationId = select.value;
  if (!targetLocationId || savingBusy.value) return;
  savingBusy.value = true;
  errorMessage.value = null;
  statusMessage.value = null;
  try {
    await pantryRepository.assignStorageLocation([itemId], targetLocationId);
    const label = getLocationPathLabel(targetLocationId) || 'Lagerort';
    statusMessage.value = `Artikel wurde „${label}“ zugeordnet.`;
    await refreshData();
    emit('changed');
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
    select.value = '';
  } finally {
    savingBusy.value = false;
  }
}

async function assignSelectedUnassignedLocation(): Promise<void> {
  if (
    savingBusy.value ||
    selectedUnassignedIds.value.length === 0 ||
    !bulkAssignLocationId.value
  ) {
    return;
  }
  savingBusy.value = true;
  errorMessage.value = null;
  statusMessage.value = null;
  try {
    const count = await pantryRepository.assignStorageLocation(
      selectedUnassignedIds.value,
      bulkAssignLocationId.value,
    );
    const label = getLocationPathLabel(bulkAssignLocationId.value) || 'Lagerort';
    selectedUnassignedIds.value = [];
    bulkAssignLocationId.value = '';
    statusMessage.value =
      count === 1
        ? `1 Vorrat wurde „${label}“ zugeordnet.`
        : `${count} Vorräte wurden „${label}“ zugeordnet.`;
    await refreshData();
    emit('changed');
  } catch (err) {
    errorMessage.value = err instanceof Error ? err.message : String(err);
  } finally {
    savingBusy.value = false;
  }
}

function openScannerModal(mode: 'barcode' | 'ocr' | 'history' = 'barcode'): void {
  scannerInitialMode.value = mode;
  statusMessage.value = null;
  errorMessage.value = null;
  showScannerModal.value = true;
}

async function switchCreateModalToScanner(): Promise<void> {
  await closeItemModal();
  openScannerModal('barcode');
}

async function onProductScannerConfirmed(
  result: ConfirmScannedProductResult,
): Promise<void> {
  showScannerModal.value = false;
  const qtyText =
    result.finalQuantity !== null
      ? `${formatQuantity(result.finalQuantity)} ${result.finalUnit}`.trim()
      : result.finalUnit;
  statusMessage.value =
    result.action === 'restocked'
      ? `Vorrat „${result.catalogItem.name}“ aufgestockt${qtyText ? ` (neu: ${qtyText})` : ''}.`
      : `Vorrat „${result.catalogItem.name}“ wurde übernommen${qtyText ? ` (${qtyText})` : ''}.`;
  await refreshData();
}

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
    expiry_type: 'mhd',
    brand: '',
    barcode: '',
    purchasePriceText: '',
    last_purchased_at: null,
    product_id: null,
    category: '',
    ingredients_text: '',
    allergens: [],
    nutriments: {},
    source_attribution: '',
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
    expiry_type: item.expiry_type === 'use_by' ? 'use_by' : 'mhd',
    brand: item.brand ?? '',
    barcode: item.barcode ?? '',
    purchasePriceText:
      item.purchase_price === null || item.purchase_price === undefined
        ? ''
        : String(item.purchase_price),
    last_purchased_at: item.last_purchased_at ?? null,
    product_id: item.product_id ?? null,
    category: item.category ?? '',
    ingredients_text: item.ingredients_text ?? '',
    allergens: item.allergens ? [...item.allergens] : [],
    nutriments: item.nutriments ? { ...item.nutriments } : {},
    source_attribution: item.source_attribution ?? '',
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

  let parsedPrice: number | null = null;
  if (itemDraft.value.purchasePriceText.trim() !== '') {
    const priceNum = Number(itemDraft.value.purchasePriceText.replace(',', '.'));
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      modalError.value = 'Bitte gib einen gültigen Kaufpreis (0 oder größer) ein.';
      return;
    }
    parsedPrice = priceNum;
  }

  savingBusy.value = true;
  try {
    const payload = {
      name: trimmedName,
      quantity: parsedQty,
      unit: itemDraft.value.unit.trim(),
      storage_location_id: itemDraft.value.storage_location_id || null,
      best_before_date: itemDraft.value.best_before_date || null,
      expiry_type: itemDraft.value.expiry_type,
      brand: itemDraft.value.brand.trim(),
      barcode: itemDraft.value.barcode.trim(),
      purchase_price: parsedPrice,
      last_purchased_at: itemDraft.value.last_purchased_at,
      product_id: itemDraft.value.product_id,
      category: itemDraft.value.category.trim(),
      ingredients_text: itemDraft.value.ingredients_text,
      allergens: itemDraft.value.allergens,
      nutriments: itemDraft.value.nutriments,
      source_attribution: itemDraft.value.source_attribution,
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
    emit('changed');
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
    emit('changed');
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

.pantry-unassigned-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-warning-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.pantry-unassigned-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
}

.pantry-unassigned-head h3 {
  font-size: var(--text-md);
}

.pantry-unassigned-sub,
.pantry-unassigned-hint {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.pantry-bulk-assign-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  border: 1px solid var(--color-border);
  font-size: var(--text-sm);
}

.pantry-unassigned-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.pantry-unassigned-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  padding: 10px 0;
  border-top: 1px solid var(--color-border-subtle);
}

.pantry-unassigned-row:first-child {
  border-top: 0;
}

.pantry-unassigned-check {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  cursor: pointer;
}

.pantry-unassigned-check input[type='checkbox'] {
  width: 20px;
  height: 20px;
  accent-color: var(--color-primary);
}

.pantry-unassigned-info {
  flex: 1 1 200px;
  min-width: 0;
}

.pantry-unassigned-title-line {
  font-size: var(--text-base);
  overflow-wrap: anywhere;
}

.pantry-unassigned-meta,
.pantry-item-purchase-meta,
.pantry-modal-meta-note {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
}

.pantry-unassigned-action {
  flex: 0 1 240px;
}

.pantry-inline-location-select {
  width: 100%;
  min-height: var(--touch-min);
  padding: 8px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.pantry-modal-header-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}
</style>
