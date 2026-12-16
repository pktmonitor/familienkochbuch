<template>
  <section class="shopping-list-view" aria-label="Einkaufsliste">
    <div class="shopping-header-card">
      <div class="shopping-header-top">
        <div>
          <h2>Einkaufsliste</h2>
          <p class="shopping-subtitle tabular-nums">
            <template v-if="viewMode === 'active'">
              <template v-if="totalActiveCount === 0">
                Keine offenen, gekauften oder erledigten Artikel
              </template>
              <template v-else>
                {{ openCount }} offen
                <template v-if="boughtCount > 0"> · {{ boughtCount }} gekauft</template>
                <template v-if="doneCount > 0"> · {{ doneCount }} erledigt</template>
              </template>
            </template>
            <template v-else>
              {{ archivedItems.length }} archivierte Artikel
            </template>
          </p>
        </div>

        <div class="shopping-header-actions">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="openCategoryOrderModal"
          >
            Kategorien
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="openShareModal"
          >
            Teilen / Export
          </button>
        </div>
      </div>

      <div
        v-if="viewMode === 'active' && totalActiveCount > 0"
        class="shopping-progress-wrap"
        aria-label="Einkaufsfortschritt"
      >
        <div class="shopping-progress-track" role="progressbar" :aria-valuenow="progressPercent" aria-valuemin="0" aria-valuemax="100">
          <div
            class="shopping-progress-fill"
            :style="{ width: `${progressPercent}%` }"
          ></div>
        </div>
      </div>

      <div class="shopping-controls-row">
        <div class="shopping-view-tabs" role="tablist" aria-label="Listenansicht">
          <button
            type="button"
            class="btn btn-sm"
            :class="viewMode === 'active' ? 'btn-primary' : 'btn-secondary'"
            role="tab"
            :aria-selected="viewMode === 'active'"
            @click="viewMode = 'active'"
          >
            Liste ({{ openCount }})
          </button>
          <button
            type="button"
            class="btn btn-sm"
            :class="viewMode === 'archived' ? 'btn-primary' : 'btn-secondary'"
            role="tab"
            :aria-selected="viewMode === 'archived'"
            @click="viewMode = 'archived'"
          >
            Archiv ({{ archivedItems.length }})
          </button>
        </div>

        <label v-if="viewMode === 'active'" class="shopping-filter-toggle">
          <input
            v-model="onlyOpenFilter"
            type="checkbox"
          />
          <span>Nur offene Artikel</span>
        </label>
      </div>

      <div class="shopping-search-row">
        <input
          v-model="searchQuery"
          type="search"
          class="shopping-search-input"
          placeholder="Artikel, Laden, Kategorie oder Rezept suchen..."
          aria-label="Einkaufsliste durchsuchen"
        />
      </div>

      <p v-if="statusNotice" class="shopping-notice is-success" role="status">
        {{ statusNotice }}
      </p>
      <p v-if="errorMessage" class="shopping-notice is-error" role="alert">
        {{ errorMessage }}
      </p>
    </div>

    <!-- Rückgängig-Banner nach Löschen -->
    <div
      v-if="lastDeletedItem"
      class="shopping-undo-banner"
      role="status"
    >
      <span>„{{ lastDeletedItem.name }}“ wurde entfernt.</span>
      <div class="shopping-undo-actions">
        <button
          type="button"
          class="btn btn-primary btn-sm"
          :disabled="busy"
          @click="undoLastDelete"
        >
          Rückgängig
        </button>
        <button
          type="button"
          class="btn btn-ghost btn-sm"
          aria-label="Hinweis schließen"
          @click="lastDeletedItem = null"
        >
          Schließen
        </button>
      </div>
    </div>

    <!-- Schnelle Artikel-Eingabe -->
    <form
      v-if="viewMode === 'active'"
      class="shopping-quick-add-card"
      @submit.prevent="submitQuickAdd"
    >
      <div class="shopping-quick-add-main">
        <input
          ref="quickAddInputRef"
          v-model="quickName"
          type="text"
          class="shopping-quick-name-input"
          placeholder="Artikel hinzufügen (z. B. Milch, Eier, Brot)..."
          aria-label="Produktname für neuen Einkaufsartikel"
          maxlength="120"
          :disabled="busy"
          @input="onQuickNameInput"
        />
        <button
          type="button"
          class="btn btn-secondary shopping-details-toggle"
          :aria-expanded="showQuickDetails"
          @click="showQuickDetails = !showQuickDetails"
        >
          {{ showQuickDetails ? 'Weniger' : '+ Details' }}
        </button>
        <button
          type="submit"
          class="btn btn-primary shopping-quick-submit"
          :disabled="busy || !quickName.trim()"
        >
          Hinzufügen
        </button>
      </div>

      <div v-if="showQuickDetails" class="shopping-quick-details-grid">
        <div class="shopping-field">
          <label for="quick-qty">Menge</label>
          <input
            id="quick-qty"
            v-model="quickQuantityText"
            type="number"
            min="0"
            step="any"
            inputmode="decimal"
            placeholder="z. B. 2"
            :disabled="busy"
          />
        </div>

        <div class="shopping-field">
          <label for="quick-unit">Einheit</label>
          <input
            id="quick-unit"
            v-model="quickUnit"
            type="text"
            list="shopping-unit-suggestions"
            placeholder="z. B. Liter, Stück, kg"
            maxlength="40"
            :disabled="busy"
          />
        </div>

        <div class="shopping-field">
          <label for="quick-category">Kategorie</label>
          <select
            id="quick-category"
            v-model="quickCategory"
            :disabled="busy"
            @change="quickCategoryManual = true"
          >
            <option
              v-for="cat in categoryOrder"
              :key="cat"
              :value="cat"
            >
              {{ cat }}
            </option>
          </select>
        </div>

        <div class="shopping-field">
          <label for="quick-store">Bevorzugter Laden (optional)</label>
          <input
            id="quick-store"
            v-model="quickStore"
            type="text"
            placeholder="z. B. Wochenmarkt, REWE"
            maxlength="80"
            :disabled="busy"
          />
        </div>

        <div class="shopping-field shopping-field-wide">
          <label for="quick-note">Notiz (optional)</label>
          <input
            id="quick-note"
            v-model="quickNote"
            type="text"
            placeholder="z. B. Bio, laktosefrei, reife Früchte"
            maxlength="200"
            :disabled="busy"
          />
        </div>
      </div>

      <datalist id="shopping-unit-suggestions">
        <option value="Stück" />
        <option value="g" />
        <option value="kg" />
        <option value="ml" />
        <option value="l" />
        <option value="Packung" />
        <option value="Päckchen" />
        <option value="Dose" />
        <option value="Becher" />
        <option value="Glas" />
        <option value="Bund" />
        <option value="Flasche" />
        <option value="EL" />
        <option value="TL" />
      </datalist>
    </form>

    <div v-if="loading" class="shopping-empty-card">
      Einkaufsliste wird geladen ...
    </div>

    <!-- Aktive Ansicht: Offene & erledigte Artikel -->
    <template v-else-if="viewMode === 'active'">
      <div
        v-if="openCategoryGroups.length === 0 && (onlyOpenFilter || (filteredDoneItems.length === 0 && filteredBoughtItems.length === 0))"
        class="shopping-empty-card"
      >
        <h3>
          {{ searchQuery.trim()
            ? 'Keine passenden Artikel gefunden'
            : onlyOpenFilter && (doneCount > 0 || boughtCount > 0)
              ? 'Alle offenen Artikel abgeschlossen'
              : 'Einkaufsliste ist noch leer' }}
        </h3>
        <p>
          <template v-if="searchQuery.trim()">
            Passe den Suchbegriff an, um weitere Artikel zu sehen.
          </template>
          <template v-else-if="onlyOpenFilter && (doneCount > 0 || boughtCount > 0)">
            Es gibt {{ boughtCount }} gekaufte und {{ doneCount }} erledigte Artikel. Deaktiviere „Nur offene Artikel“, um sie zu prüfen, rückgängig zu machen oder zu archivieren.
          </template>
          <template v-else>
            Füge oben schnell einen Artikel hinzu oder übernimm Zutaten aus einem Rezept oder dem Wochenplan.
          </template>
        </p>
        <button
          v-if="onlyOpenFilter && (doneCount > 0 || boughtCount > 0) && !searchQuery.trim()"
          type="button"
          class="btn btn-secondary btn-sm"
          @click="onlyOpenFilter = false"
        >
          Gekaufte &amp; Erledigte anzeigen ({{ boughtCount + doneCount }})
        </button>
      </div>

      <!-- Nach Supermarkt-Kategorien gruppierte offene Artikel -->
      <div v-if="openCategoryGroups.length > 0" class="shopping-groups">
        <section
          v-for="group in openCategoryGroups"
          :key="group.category"
          class="shopping-category-group"
        >
          <header class="shopping-category-header">
            <h3>{{ group.category }}</h3>
            <span class="shopping-category-count tabular-nums">{{ group.items.length }}</span>
          </header>

          <ul class="shopping-items-list">
            <li
              v-for="item in group.items"
              :key="item.id"
              class="shopping-item-row"
            >
              <button
                type="button"
                class="shopping-check-btn"
                :aria-label="`${item.name} als erledigt abhaken`"
                :disabled="busy"
                @click="toggleItemDone(item)"
              >
                <span class="shopping-checkbox-box" aria-hidden="true"></span>
              </button>

              <div class="shopping-item-body">
                <div class="shopping-item-title-line">
                  <strong class="shopping-item-name">{{ item.name }}</strong>
                  <span
                    v-if="formatAmount(item)"
                    class="shopping-item-amount tabular-nums"
                  >
                    – {{ formatAmount(item) }}
                  </span>
                </div>

                <div
                  v-if="item.preferred_store || item.recipe_name || item.note"
                  class="shopping-item-meta"
                >
                  <template v-if="item.preferred_store">
                    <span>{{ item.preferred_store }}</span>
                  </template>
                  <template v-if="item.recipe_name">
                    <span v-if="item.preferred_store" aria-hidden="true"> · </span>
                    <button
                      v-if="item.recipe_id"
                      type="button"
                      class="shopping-recipe-link"
                      @click="emit('open-recipe', item.recipe_id)"
                    >
                      Rezept: {{ item.recipe_name }}
                    </button>
                    <span v-else>Rezept: {{ item.recipe_name }}</span>
                  </template>
                  <template v-if="item.note">
                    <span v-if="item.preferred_store || item.recipe_name" aria-hidden="true"> · </span>
                    <span>{{ item.note }}</span>
                  </template>
                </div>
              </div>

              <div class="shopping-item-actions">
                <div class="shopping-qty-stepper" aria-label="Menge schnell anpassen">
                  <button
                    type="button"
                    class="shopping-step-btn"
                    :aria-label="`Menge von ${item.name} verringern`"
                    :disabled="busy || (item.quantity !== null && item.quantity <= 0)"
                    @click="stepQuantity(item, -1)"
                  >
                    −
                  </button>
                  <button
                    type="button"
                    class="shopping-step-btn"
                    :aria-label="`Menge von ${item.name} erhöhen`"
                    :disabled="busy"
                    @click="stepQuantity(item, 1)"
                  >
                    +
                  </button>
                </div>

                <button
                  type="button"
                  class="btn btn-primary btn-sm shopping-bought-btn"
                  :disabled="busy"
                  @click="openPurchaseModal(item)"
                >
                  Gekauft
                </button>

                <button
                  type="button"
                  class="btn-icon shopping-row-icon-btn"
                  :aria-label="`${item.name} bearbeiten`"
                  title="Bearbeiten"
                  :disabled="busy"
                  @click="openEditModal(item)"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M12 20h9" />
                    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
                  </svg>
                </button>

                <button
                  type="button"
                  class="btn-icon shopping-row-icon-btn is-delete"
                  :aria-label="`${item.name} löschen`"
                  title="Löschen"
                  :disabled="busy"
                  @click="removeItem(item)"
                >
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M3 6h18" />
                    <path d="M8 6V4h8v2" />
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                  </svg>
                </button>
              </div>
            </li>
          </ul>
        </section>
      </div>

      <!-- Gekaufte Artikel (bereits in den Vorrat übernommen) -->
      <section
        v-if="!onlyOpenFilter && filteredBoughtItems.length > 0"
        class="shopping-done-section shopping-bought-section"
        aria-label="Gekaufte Artikel im Vorrat"
      >
        <header class="shopping-done-header">
          <div>
            <h3>Gekauft – im Vorrat ({{ filteredBoughtItems.length }})</h3>
            <p>Diese Artikel wurden automatisch in den Vorrat übernommen.</p>
          </div>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="busy"
            @click="archiveAllBought"
          >
            Gekaufte archivieren
          </button>
        </header>

        <ul class="shopping-items-list">
          <li
            v-for="item in filteredBoughtItems"
            :key="item.id"
            class="shopping-item-row is-bought"
          >
            <span class="shopping-bought-indicator" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
                <path d="M5 13l4 4L19 7" />
              </svg>
            </span>

            <div class="shopping-item-body">
              <div class="shopping-item-title-line">
                <strong class="shopping-item-name">{{ item.name }}</strong>
                <span
                  v-if="formatBoughtAmount(item)"
                  class="shopping-item-amount tabular-nums"
                >
                  – {{ formatBoughtAmount(item) }}
                </span>
              </div>

              <div class="shopping-item-meta">
                <span>{{ item.category }}</span>
                <template v-if="item.bought_at">
                  <span aria-hidden="true"> · </span>
                  <span>Gekauft {{ formatTimestamp(item.bought_at) }}</span>
                </template>
                <span aria-hidden="true"> · </span>
                <span>{{ getStorageLocationLabel(item.storage_location_id) }}</span>
                <template v-if="item.brand">
                  <span aria-hidden="true"> · </span>
                  <span>{{ item.brand }}</span>
                </template>
                <template v-if="item.purchase_price !== null">
                  <span aria-hidden="true"> · </span>
                  <span class="tabular-nums">{{ formatPriceEuro(item.purchase_price) }}</span>
                </template>
              </div>
            </div>

            <div class="shopping-item-actions">
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="busy"
                @click="undoBoughtItem(item)"
              >
                Kauf rückgängig
              </button>

              <button
                type="button"
                class="btn btn-ghost btn-sm"
                :disabled="busy"
                @click="archiveSingleItem(item)"
              >
                Archiv
              </button>
            </div>
          </li>
        </ul>
      </section>

      <!-- Erledigte Artikel (abgehakt, aber nicht gekauft) -->
      <section
        v-if="!onlyOpenFilter && filteredDoneItems.length > 0"
        class="shopping-done-section"
        aria-label="Erledigte, nicht gekaufte Einkaufsartikel"
      >
        <header class="shopping-done-header">
          <div>
            <h3>Erledigt, nicht gekauft ({{ filteredDoneItems.length }})</h3>
            <p>Abgehakte Artikel werden nicht in den Vorrat übernommen.</p>
          </div>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            :disabled="busy"
            @click="archiveAllDone"
          >
            Erledigte archivieren
          </button>
        </header>

        <ul class="shopping-items-list is-done-list">
          <li
            v-for="item in filteredDoneItems"
            :key="item.id"
            class="shopping-item-row is-done"
          >
            <button
              type="button"
              class="shopping-check-btn is-checked"
              :aria-label="`${item.name} wieder auf offene Liste setzen`"
              :disabled="busy"
              @click="reactivate(item)"
            >
              <span class="shopping-checkbox-box is-checked" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round">
                  <path d="M5 13l4 4L19 7" />
                </svg>
              </span>
            </button>

            <div class="shopping-item-body">
              <div class="shopping-item-title-line">
                <strong class="shopping-item-name">{{ item.name }}</strong>
                <span
                  v-if="formatAmount(item)"
                  class="shopping-item-amount tabular-nums"
                >
                  – {{ formatAmount(item) }}
                </span>
              </div>

              <div class="shopping-item-meta">
                <span>{{ item.category }}</span>
                <template v-if="item.preferred_store">
                  <span aria-hidden="true"> · </span>
                  <span>{{ item.preferred_store }}</span>
                </template>
                <template v-if="item.checked_at">
                  <span aria-hidden="true"> · </span>
                  <span>Abgehakt {{ formatTimestamp(item.checked_at) }}</span>
                </template>
              </div>
            </div>

            <div class="shopping-item-actions">
              <button
                type="button"
                class="btn btn-primary btn-sm shopping-bought-btn"
                :disabled="busy"
                @click="openPurchaseModal(item)"
              >
                Doch gekauft
              </button>

              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="busy"
                @click="reactivate(item)"
              >
                Wieder offen
              </button>

              <button
                type="button"
                class="btn-icon shopping-row-icon-btn is-delete"
                :aria-label="`${item.name} löschen`"
                title="Löschen"
                :disabled="busy"
                @click="removeItem(item)"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 6h18" />
                  <path d="M8 6V4h8v2" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                </svg>
              </button>
            </div>
          </li>
        </ul>
      </section>
    </template>

    <!-- Archivierte Artikel -->
    <template v-else>
      <div v-if="filteredArchivedItems.length === 0" class="shopping-empty-card">
        <h3>Keine archivierten Artikel</h3>
        <p>Sobald du erledigte Einkäufe archivierst, kannst du sie hier jederzeit nachschlagen oder wieder aktivieren.</p>
      </div>

      <section v-else class="shopping-archived-section" aria-label="Archivierte Artikel">
        <ul class="shopping-items-list">
          <li
            v-for="item in filteredArchivedItems"
            :key="item.id"
            class="shopping-item-row is-archived"
          >
            <div class="shopping-item-body">
              <div class="shopping-item-title-line">
                <strong class="shopping-item-name">{{ item.name }}</strong>
                <span v-if="formatAmount(item)" class="shopping-item-amount tabular-nums">
                  – {{ formatAmount(item) }}
                </span>
              </div>
              <div class="shopping-item-meta">
                <span>{{ item.category }}</span>
                <template v-if="item.preferred_store">
                  <span aria-hidden="true"> · </span>
                  <span>{{ item.preferred_store }}</span>
                </template>
                <template v-if="item.archived_at">
                  <span aria-hidden="true"> · </span>
                  <span>Archiviert {{ formatTimestamp(item.archived_at) }}</span>
                </template>
              </div>
            </div>

            <div class="shopping-item-actions">
              <button
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="busy"
                @click="reactivate(item)"
              >
                Wieder auf Liste
              </button>
              <button
                type="button"
                class="btn-icon shopping-row-icon-btn is-delete"
                :aria-label="`${item.name} löschen`"
                title="Löschen"
                :disabled="busy"
                @click="removeItem(item)"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <path d="M3 6h18" />
                  <path d="M8 6V4h8v2" />
                  <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                </svg>
              </button>
            </div>
          </li>
        </ul>
      </section>
    </template>

    <!-- Artikel bearbeiten Modal -->
    <div
      v-if="editingItem"
      class="modal-overlay"
      @click.self="closeEditModal"
    >
      <section
        class="modal-content shopping-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shopping-edit-title"
        @click.stop
      >
        <div class="shopping-modal-header">
          <h3 id="shopping-edit-title">Artikel bearbeiten</h3>
          <button
            type="button"
            class="btn-icon btn-ghost"
            aria-label="Schließen"
            @click="closeEditModal"
          >
            ×
          </button>
        </div>

        <form class="shopping-edit-form" @submit.prevent="saveEditModal">
          <div class="shopping-field">
            <label for="edit-item-name">Produktname *</label>
            <input
              id="edit-item-name"
              v-model="editDraft.name"
              type="text"
              required
              maxlength="120"
              :disabled="busy"
            />
          </div>

          <div class="shopping-edit-two-col">
            <div class="shopping-field">
              <label for="edit-item-qty">Menge</label>
              <input
                id="edit-item-qty"
                v-model="editDraft.quantityText"
                type="number"
                min="0"
                step="any"
                inputmode="decimal"
                placeholder="Leer = ohne Menge"
                :disabled="busy"
              />
            </div>

            <div class="shopping-field">
              <label for="edit-item-unit">Einheit</label>
              <input
                id="edit-item-unit"
                v-model="editDraft.unit"
                type="text"
                list="shopping-unit-suggestions"
                maxlength="40"
                :disabled="busy"
              />
            </div>
          </div>

          <div class="shopping-field">
            <label for="edit-item-category">Kategorie</label>
            <select
              id="edit-item-category"
              v-model="editDraft.category"
              :disabled="busy"
            >
              <option
                v-for="cat in categoryOrder"
                :key="cat"
                :value="cat"
              >
                {{ cat }}
              </option>
            </select>
          </div>

          <div class="shopping-field">
            <label for="edit-item-store">Bevorzugter Laden</label>
            <input
              id="edit-item-store"
              v-model="editDraft.preferred_store"
              type="text"
              maxlength="80"
              placeholder="Optional"
              :disabled="busy"
            />
          </div>

          <div class="shopping-field">
            <label for="edit-item-note">Notiz</label>
            <textarea
              id="edit-item-note"
              v-model="editDraft.note"
              rows="2"
              maxlength="200"
              placeholder="Optional"
              :disabled="busy"
            ></textarea>
          </div>

          <div class="shopping-modal-footer">
            <button
              type="button"
              class="btn btn-secondary"
              :disabled="busy"
              @click="closeEditModal"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              class="btn btn-primary"
              :disabled="busy || !editDraft.name.trim()"
            >
              Speichern
            </button>
          </div>
        </form>
      </section>
    </div>

    <!-- Kategorie-Reihenfolge anpassen Modal -->
    <div
      v-if="showCategoryModal"
      class="modal-overlay"
      @click.self="showCategoryModal = false"
    >
      <section
        class="modal-content shopping-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shopping-category-order-title"
        @click.stop
      >
        <div class="shopping-modal-header">
          <h3 id="shopping-category-order-title">Kategorien-Reihenfolge</h3>
          <button
            type="button"
            class="btn-icon btn-ghost"
            aria-label="Schließen"
            @click="showCategoryModal = false"
          >
            ×
          </button>
        </div>

        <p class="shopping-modal-intro">
          Passe die Reihenfolge an deinen Supermarkt-Rundgang an. Die Sortierung wird innerhalb der Familiengruppe synchronisiert.
        </p>

        <ul class="shopping-order-list">
          <li
            v-for="(cat, index) in editableCategoryOrder"
            :key="cat"
            class="shopping-order-row"
          >
            <span class="shopping-order-num tabular-nums">{{ index + 1 }}.</span>
            <span class="shopping-order-name">{{ cat }}</span>
            <div class="shopping-order-btns">
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :aria-label="`${cat} nach oben verschieben`"
                :disabled="busy || index === 0"
                @click="moveCategoryOrder(index, -1)"
              >
                ↑
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :aria-label="`${cat} nach unten verschieben`"
                :disabled="busy || index === editableCategoryOrder.length - 1"
                @click="moveCategoryOrder(index, 1)"
              >
                ↓
              </button>
            </div>
          </li>
        </ul>

        <div class="shopping-modal-footer is-split">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            :disabled="busy"
            @click="resetEditableCategoryOrder"
          >
            Standard
          </button>
          <div class="shopping-modal-footer-right">
            <button
              type="button"
              class="btn btn-secondary"
              :disabled="busy"
              @click="showCategoryModal = false"
            >
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busy"
              @click="saveEditableCategoryOrder"
            >
              Reihenfolge speichern
            </button>
          </div>
        </div>
      </section>
    </div>

    <!-- Teilen & Offline-Export / Import-Vorbereitung Modal -->
    <div
      v-if="showShareModal"
      class="modal-overlay"
      @click.self="closeShareModal"
    >
      <section
        class="modal-content shopping-modal shopping-share-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shopping-share-title"
        @click.stop
      >
        <div class="shopping-modal-header">
          <h3 id="shopping-share-title">Einkaufsliste teilen &amp; exportieren</h3>
          <button
            type="button"
            class="btn-icon btn-ghost"
            aria-label="Schließen"
            @click="closeShareModal"
          >
            ×
          </button>
        </div>

        <p class="shopping-modal-intro">
          Erstellt manuell eine übersichtliche Textliste für Nachrichten (z. B. WhatsApp oder E-Mail) oder eine strukturierte JSON-Datei mit Artikel-IDs und Versionen für spätere Änderungen. Es gibt keine automatische Übertragung an externe Dienste.
        </p>

        <label class="shopping-filter-toggle">
          <input v-model="shareIncludeDone" type="checkbox" />
          <span>Erledigte Artikel im Text mit aufführen</span>
        </label>

        <textarea
          class="shopping-share-preview"
          readonly
          rows="9"
          :value="shareTextPreview"
          aria-label="Formatierte Textvorschau der Einkaufsliste"
        ></textarea>

        <div class="shopping-share-buttons">
          <button
            type="button"
            class="btn btn-primary"
            @click="copyShareText"
          >
            Text kopieren
          </button>
          <button
            type="button"
            class="btn btn-secondary"
            @click="exportShareTextFile"
          >
            Als Textdatei (.txt) speichern
          </button>
          <button
            type="button"
            class="btn btn-secondary"
            @click="exportShareJsonFile"
          >
            Strukturierte Liste (.json) exportieren
          </button>
        </div>

        <hr class="shopping-modal-divider" />

        <div class="shopping-import-prep">
          <h4>Bearbeitete Export-Datei (.json) prüfen &amp; zusammenführen</h4>
          <p class="shopping-modal-intro">
            Lies eine zuvor exportierte .json-Datei ein. Vor jeder Übernahme siehst du alle Änderungen zur Bestätigung.
          </p>

          <input
            ref="importFileInputRef"
            type="file"
            accept=".json,application/json"
            class="shopping-file-input"
            aria-label="Einkaufslisten-JSON-Datei auswählen"
            @change="handleImportFileSelected"
          />

          <p v-if="shareNotice" class="shopping-notice is-success" role="status">
            {{ shareNotice }}
          </p>
          <p v-if="shareError" class="shopping-notice is-error" role="alert">
            {{ shareError }}
          </p>

          <div v-if="importPreviewRows" class="shopping-import-preview-box">
            <p class="shopping-import-summary">
              <strong>Vorschau:</strong>
              {{ importSummaryCounts.changed }} Änderungen / neue Artikel ·
              {{ importSummaryCounts.unchanged }} unverändert
            </p>
            <ul class="shopping-import-diff-list">
              <li
                v-for="entry in importPreviewRows"
                :key="entry.item.id"
                class="shopping-import-diff-row"
              >
                <span class="shopping-import-diff-kind">
                  {{
                    entry.changeType === 'new'
                      ? 'Neu'
                      : entry.changeType === 'updated'
                        ? 'Geändert'
                        : entry.changeType === 'status-changed'
                          ? 'Status'
                          : 'Unverändert'
                  }}
                </span>
                <span>
                  {{ entry.item.name }}
                  <template v-if="formatShoppingItemQuantity(entry.item.quantity, entry.item.unit)">
                    – {{ formatShoppingItemQuantity(entry.item.quantity, entry.item.unit) }}
                  </template>
                </span>
              </li>
            </ul>

            <div class="shopping-modal-footer">
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="busy"
                @click="clearImportPreview"
              >
                Verwerfen
              </button>
              <button
                type="button"
                class="btn btn-primary btn-sm"
                :disabled="busy || importSummaryCounts.changed === 0"
                @click="applyImportMerge"
              >
                Änderungen übernehmen
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>

    <!-- Modal: Einkauf bestätigen & in den Vorrat übernehmen -->
    <div
      v-if="purchaseTarget"
      class="modal-overlay"
      @click.self="closePurchaseModal"
    >
      <section
        class="modal-content shopping-modal shopping-purchase-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shopping-purchase-title"
        @click.stop
      >
        <div class="shopping-modal-header">
          <div>
            <h3 id="shopping-purchase-title">Als gekauft in den Vorrat übernehmen</h3>
            <p class="shopping-modal-intro">
              {{ purchaseTarget.name }}
              <template v-if="formatAmount(purchaseTarget)">
                · Geplant: {{ formatAmount(purchaseTarget) }}
              </template>
            </p>
          </div>
          <button
            type="button"
            class="btn-icon btn-ghost"
            aria-label="Schließen"
            @click="closePurchaseModal"
          >
            ×
          </button>
        </div>

        <form class="shopping-edit-form" @submit.prevent="submitPurchaseModal">
          <div class="shopping-edit-two-col">
            <div class="shopping-field">
              <label for="purchase-qty">Gekaufte Menge *</label>
              <input
                id="purchase-qty"
                v-model="purchaseDraft.boughtQuantityText"
                type="number"
                min="0.001"
                step="any"
                inputmode="decimal"
                required
                :disabled="busy"
                @input="schedulePurchaseAnalysis"
              />
            </div>

            <div class="shopping-field">
              <label for="purchase-unit">Einheit</label>
              <input
                id="purchase-unit"
                v-model="purchaseDraft.unit"
                type="text"
                list="shopping-unit-suggestions"
                maxlength="40"
                :disabled="busy"
                @input="schedulePurchaseAnalysis"
              />
            </div>
          </div>

          <!-- Teilkauf-Auswahl -->
          <div
            v-if="partialPurchaseRemainder"
            class="shopping-purchase-box"
            role="group"
            aria-label="Umgang mit Teilkauf-Restmenge"
          >
            <p class="shopping-purchase-box-title">
              Teilkauf erkannt (offener Rest: {{ partialPurchaseRemainder }})
            </p>
            <label class="shopping-radio-option">
              <input
                v-model="purchaseDraft.remainingMode"
                type="radio"
                value="keep-remaining-open"
                :disabled="busy"
              />
              <span>Restmenge ({{ partialPurchaseRemainder }}) auf der Einkaufsliste offen lassen</span>
            </label>
            <label class="shopping-radio-option">
              <input
                v-model="purchaseDraft.remainingMode"
                type="radio"
                value="complete"
                :disabled="busy"
              />
              <span>Artikel trotzdem vollständig als gekauft abschließen</span>
            </label>
          </div>

          <!-- Vorrats-Abgleich -->
          <div class="shopping-purchase-box">
            <p class="shopping-purchase-box-title">Vorrats-Abgleich</p>

            <p v-if="purchaseAnalysisLoading" class="shopping-modal-intro">
              Vorhandene Vorräte werden geprüft ...
            </p>
            <template v-else-if="purchaseAnalysis">
              <p
                v-if="purchaseAnalysis.incompatibilityWarning"
                class="shopping-notice is-warning"
                role="status"
              >
                {{ purchaseAnalysis.incompatibilityWarning }}
              </p>
              <p v-else class="shopping-modal-intro">
                {{ purchaseAnalysis.explanation }}
              </p>

              <div
                v-if="purchaseAnalysis.candidates.length > 0"
                class="shopping-candidate-list"
                role="radiogroup"
                aria-label="Ziel im Vorrat auswählen"
              >
                <label
                  v-for="cand in purchaseAnalysis.candidates"
                  :key="cand.pantryItem.id"
                  class="shopping-candidate-option"
                  :class="{ 'is-disabled': !cand.unitCompatible }"
                >
                  <input
                    v-model="purchaseResolutionKey"
                    type="radio"
                    :value="`merge:${cand.pantryItem.id}`"
                    :disabled="busy || !cand.unitCompatible"
                  />
                  <div class="shopping-candidate-copy">
                    <div class="shopping-candidate-head">
                      <strong>{{ cand.pantryItem.name }}</strong>
                      <span class="tabular-nums">
                        {{ cand.pantryItem.quantity !== null ? formatShoppingItemQuantity(cand.pantryItem.quantity, cand.pantryItem.unit) : (cand.pantryItem.unit || 'ohne Menge') }}
                        <template v-if="cand.unitCompatible && cand.previewAfterQuantity !== null">
                          → {{ formatShoppingItemQuantity(cand.previewAfterQuantity, cand.previewAfterUnit) }}
                        </template>
                      </span>
                    </div>
                    <p class="shopping-candidate-meta">
                      {{ cand.locationLabel }}
                      <span aria-hidden="true"> · </span>
                      {{ cand.reason }}
                      <template v-if="cand.pantryItem.brand">
                        <span aria-hidden="true"> · </span>
                        <span>{{ cand.pantryItem.brand }}</span>
                      </template>
                      <template v-if="cand.pantryItem.best_before_date">
                        <span aria-hidden="true"> · </span>
                        <span>MHD {{ formatIsoDateDe(cand.pantryItem.best_before_date) }}</span>
                      </template>
                    </p>
                  </div>
                </label>

                <label class="shopping-candidate-option">
                  <input
                    v-model="purchaseResolutionKey"
                    type="radio"
                    value="create-new"
                    :disabled="busy"
                  />
                  <div class="shopping-candidate-copy">
                    <strong>Als neuen Vorratsartikel anlegen</strong>
                    <p class="shopping-candidate-meta">
                      Legt einen eigenen Eintrag im Vorrat an, ohne bestehende Bestände zu verändern.
                    </p>
                  </div>
                </label>
              </div>
            </template>
          </div>

          <!-- Optionaler Lagerort -->
          <div class="shopping-field">
            <label for="purchase-location">Lagerort (optional)</label>
            <select
              id="purchase-location"
              v-model="purchaseDraft.storageLocationId"
              :disabled="busy"
            >
              <option value="">{{ UNASSIGNED_STORAGE_LOCATION_LABEL }} (später einräumen)</option>
              <option
                v-for="loc in sortedLocationOptions"
                :key="loc.id"
                :value="loc.id"
              >
                {{ loc.path }}
              </option>
            </select>
          </div>

          <div>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              :aria-expanded="showPurchaseOptionalDetails"
              @click="showPurchaseOptionalDetails = !showPurchaseOptionalDetails"
            >
              {{ showPurchaseOptionalDetails ? 'Weitere Angaben ausblenden' : '+ Weitere Angaben (MHD, Marke, Preis, Foto)' }}
            </button>
          </div>

          <div v-if="showPurchaseOptionalDetails" class="shopping-quick-details-grid">
            <div class="shopping-field">
              <label for="purchase-mhd">Mindesthaltbarkeitsdatum (optional)</label>
              <input
                id="purchase-mhd"
                v-model="purchaseDraft.bestBeforeDate"
                type="date"
                :disabled="busy"
                @change="schedulePurchaseAnalysis"
              />
            </div>

            <div class="shopping-field">
              <label for="purchase-price">Kaufpreis in € (optional)</label>
              <input
                id="purchase-price"
                v-model="purchaseDraft.purchasePriceText"
                type="number"
                min="0"
                step="0.01"
                inputmode="decimal"
                placeholder="z. B. 1,49"
                :disabled="busy"
              />
            </div>

            <div class="shopping-field">
              <label for="purchase-brand">Marke (optional)</label>
              <input
                id="purchase-brand"
                v-model="purchaseDraft.brand"
                type="text"
                maxlength="80"
                placeholder="z. B. Biohof"
                :disabled="busy"
                @input="schedulePurchaseAnalysis"
              />
            </div>

            <div class="shopping-field">
              <label for="purchase-barcode">Barcode (optional)</label>
              <div class="shopping-barcode-scan-row">
                <input
                  id="purchase-barcode"
                  v-model="purchaseDraft.barcode"
                  type="text"
                  maxlength="64"
                  placeholder="z. B. 4001234567890"
                  :disabled="busy || purchaseBarcodeScanning"
                  @input="schedulePurchaseAnalysis"
                />
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="busy || purchaseBarcodeScanning"
                  @click="scanPurchaseBarcode"
                >
                  {{ purchaseBarcodeScanning ? 'Scannt…' : '📷 Scannen' }}
                </button>
              </div>
            </div>

            <div v-if="hasPhotoBridge" class="shopping-field shopping-field-wide">
              <label>Produktfoto (optional)</label>
              <div class="shopping-purchase-photo-row">
                <img
                  v-if="purchasePhotoPreviewUrl"
                  :src="purchasePhotoPreviewUrl"
                  alt="Produktfoto-Vorschau"
                  class="shopping-purchase-photo-preview"
                />
                <div class="shopping-purchase-photo-actions">
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    :disabled="busy || purchasePhotoBusy"
                    @click="pickPurchasePhoto('camera')"
                  >
                    Foto aufnehmen
                  </button>
                  <button
                    type="button"
                    class="btn btn-secondary btn-sm"
                    :disabled="busy || purchasePhotoBusy"
                    @click="pickPurchasePhoto('gallery')"
                  >
                    Aus Galerie
                  </button>
                  <button
                    v-if="purchasePhotoPreviewUrl"
                    type="button"
                    class="btn btn-danger btn-sm"
                    :disabled="busy || purchasePhotoBusy"
                    @click="clearPurchasePhoto"
                  >
                    Foto entfernen
                  </button>
                </div>
              </div>
            </div>
          </div>

          <p v-if="purchaseError" class="shopping-notice is-error" role="alert">
            {{ purchaseError }}
          </p>

          <div class="shopping-modal-footer">
            <button
              type="button"
              class="btn btn-secondary"
              :disabled="busy"
              @click="closePurchaseModal"
            >
              Abbrechen
            </button>
            <button
              type="submit"
              class="btn btn-primary"
              :disabled="busy || purchasePhotoBusy || purchaseAnalysisLoading || needsPurchaseResolutionSelection"
            >
              {{ busy ? 'Wird übernommen ...' : 'In den Vorrat übernehmen' }}
            </button>
          </div>
        </form>
      </section>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { exportBinaryFileOffline, sanitizeExportFilename } from '../services/file-transfer';
import type { StoredMediaAsset } from '../services/media-vault';
import {
  buildLocationPath,
  PantryRepository,
  UNASSIGNED_STORAGE_LOCATION_LABEL,
  type StorageLocation,
} from '../services/pantry-repository';
import {
  buildShoppingImportMergePreview,
  createShoppingListExportPayload,
  formatShoppingItemQuantity,
  formatShoppingListAsText,
  parseShoppingListExportPayload,
  subtractQuantities,
  suggestShoppingCategory,
  type ShoppingImportMergeDiff,
} from '../services/shopping-planner-service';
import {
  ShoppingPurchaseService,
  type CompletePurchaseRemainingMode,
} from '../services/shopping-purchase-service';
import { ProductCatalogRepository } from '../services/product-catalog-repository';
import { parseAndValidateBarcode } from '../services/product-recognition-parser';
import { scanBarcodeFromImage, scanLiveBarcode } from '../services/product-scanner-plugin';
import {
  normalizeShoppingItemName,
  sanitizeShoppingCategoryOrder,
  ShoppingRepository,
} from '../services/shopping-repository';
import {
  DEFAULT_SHOPPING_CATEGORIES,
  type PurchaseCandidateAnalysis,
  type ShoppingItem,
  type ShoppingListExportPayload,
} from '../services/shopping-types';

const props = defineProps<{
  capturePhoto?: () => Promise<StoredMediaAsset | null>;
  selectPhoto?: () => Promise<StoredMediaAsset | null>;
  loadPhotoAsDataUrl?: (mediaId: string) => Promise<string>;
  cleanupDetachedPhoto?: (mediaId: string | null) => Promise<void>;
}>();

const emit = defineEmits<{
  (e: 'changed'): void;
  (e: 'open-recipe', recipeId: string): void;
}>();

const shoppingRepository = new ShoppingRepository();
const pantryRepository = new PantryRepository();
const purchaseService = new ShoppingPurchaseService();
const productCatalogRepository = new ProductCatalogRepository();

const hasPhotoBridge = computed(() =>
  Boolean(props.capturePhoto && props.selectPhoto && props.loadPhotoAsDataUrl),
);

const loading = ref(true);
const busy = ref(false);
const errorMessage = ref<string | null>(null);
const statusNotice = ref<string | null>(null);

const items = ref<ShoppingItem[]>([]);
const storageLocations = ref<StorageLocation[]>([]);
const categoryOrder = ref<string[]>([...DEFAULT_SHOPPING_CATEGORIES]);

const viewMode = ref<'active' | 'archived'>('active');
const onlyOpenFilter = ref(false);
const searchQuery = ref('');

// Schnelle Eingabe
const quickAddInputRef = ref<HTMLInputElement | null>(null);
const quickName = ref('');
const quickQuantityText = ref('');
const quickUnit = ref('');
const quickCategory = ref<string>('Sonstiges');
const quickCategoryManual = ref(false);
const quickStore = ref('');
const quickNote = ref('');
const showQuickDetails = ref(false);

// Undo bei Löschung
const lastDeletedItem = ref<ShoppingItem | null>(null);

// Kauf-Modal („Gekauft“ -> Vorrat)
const purchaseTarget = ref<ShoppingItem | null>(null);
const purchaseDraft = ref<{
  boughtQuantityText: string;
  unit: string;
  remainingMode: CompletePurchaseRemainingMode;
  storageLocationId: string;
  bestBeforeDate: string;
  brand: string;
  barcode: string;
  purchasePriceText: string;
}>({
  boughtQuantityText: '1',
  unit: '',
  remainingMode: 'keep-remaining-open',
  storageLocationId: '',
  bestBeforeDate: '',
  brand: '',
  barcode: '',
  purchasePriceText: '',
});
const showPurchaseOptionalDetails = ref(false);
const purchaseAnalysis = ref<PurchaseCandidateAnalysis | null>(null);
const purchaseAnalysisLoading = ref(false);
const purchaseResolutionKey = ref<string>('');
const purchaseError = ref<string | null>(null);
const purchasePhotoBusy = ref(false);
const purchaseBarcodeScanning = ref(false);
const stagedPurchasePhoto = ref<StoredMediaAsset | null>(null);
const purchasePhotoPreviewUrl = ref<string | null>(null);
let purchaseAnalysisToken = 0;
let purchaseAnalysisTimer: ReturnType<typeof setTimeout> | null = null;

// Bearbeiten-Modal
const editingItem = ref<ShoppingItem | null>(null);
const editDraft = ref({
  name: '',
  quantityText: '',
  unit: '',
  category: 'Sonstiges',
  preferred_store: '',
  note: '',
});

// Kategorien-Reihenfolge-Modal
const showCategoryModal = ref(false);
const editableCategoryOrder = ref<string[]>([...DEFAULT_SHOPPING_CATEGORIES]);

// Teilen / Export / Import-Vorbereitung Modal
const showShareModal = ref(false);
const shareIncludeDone = ref(false);
const shareNotice = ref<string | null>(null);
const shareError = ref<string | null>(null);
const importFileInputRef = ref<HTMLInputElement | null>(null);
const parsedImportPayload = ref<ShoppingListExportPayload | null>(null);
const importPreviewRows = ref<ShoppingImportMergeDiff[] | null>(null);

const openItems = computed(() =>
  items.value.filter(i => i.status === 'open'),
);
const boughtItems = computed(() =>
  items.value.filter(i => i.status === 'bought'),
);
const doneItems = computed(() =>
  items.value.filter(i => i.status === 'done'),
);
const archivedItems = computed(() =>
  items.value.filter(i => i.status === 'archived'),
);

const openCount = computed(() => openItems.value.length);
const boughtCount = computed(() => boughtItems.value.length);
const doneCount = computed(() => doneItems.value.length);
const totalActiveCount = computed(
  () => openCount.value + boughtCount.value + doneCount.value,
);
const progressPercent = computed(() => {
  if (totalActiveCount.value === 0) return 0;
  return Math.round(((boughtCount.value + doneCount.value) / totalActiveCount.value) * 100);
});

const sortedLocationOptions = computed(() =>
  storageLocations.value
    .map(loc => ({
      id: loc.id,
      path: buildLocationPath(loc.id, storageLocations.value),
    }))
    .sort((a, b) => a.path.localeCompare(b.path, 'de-DE')),
);

function matchesSearch(item: ShoppingItem, q: string): boolean {
  if (!q) return true;
  const fields = [
    item.name,
    item.category,
    item.preferred_store,
    item.note,
    item.recipe_name,
    item.brand,
  ];
  return fields.some(f => normalizeShoppingItemName(f).includes(q));
}

const normalizedQuery = computed(() => normalizeShoppingItemName(searchQuery.value));

const filteredOpenItems = computed(() =>
  openItems.value.filter(i => matchesSearch(i, normalizedQuery.value)),
);
const filteredBoughtItems = computed(() =>
  boughtItems.value.filter(i => matchesSearch(i, normalizedQuery.value)),
);
const filteredDoneItems = computed(() =>
  doneItems.value.filter(i => matchesSearch(i, normalizedQuery.value)),
);
const filteredArchivedItems = computed(() =>
  archivedItems.value.filter(i => matchesSearch(i, normalizedQuery.value)),
);

const openCategoryGroups = computed(() => {
  const rankMap = new Map(categoryOrder.value.map((c, idx) => [c, idx]));
  const grouped = new Map<string, ShoppingItem[]>();

  for (const item of filteredOpenItems.value) {
    const cat = item.category || 'Sonstiges';
    const list = grouped.get(cat) ?? [];
    list.push(item);
    grouped.set(cat, list);
  }

  return Array.from(grouped.entries())
    .sort(([catA], [catB]) => {
      const rA = rankMap.get(catA) ?? 999;
      const rB = rankMap.get(catB) ?? 999;
      if (rA !== rB) return rA - rB;
      return catA.localeCompare(catB, 'de');
    })
    .map(([category, groupItems]) => ({
      category,
      items: [...groupItems].sort((a, b) => a.name.localeCompare(b.name, 'de')),
    }));
});

const partialPurchaseRemainder = computed(() => {
  const target = purchaseTarget.value;
  if (!target || target.quantity === null) return '';
  const raw = purchaseDraft.value.boughtQuantityText.trim().replace(',', '.');
  if (!raw) return '';
  const qty = Number(raw);
  if (!Number.isFinite(qty) || qty <= 0) return '';
  const sub = subtractQuantities(target.quantity, target.unit, qty, purchaseDraft.value.unit);
  if (!sub.compatible || sub.remainingQuantity === null || sub.remainingQuantity <= 0) {
    return '';
  }
  return formatShoppingItemQuantity(sub.remainingQuantity, sub.remainingUnit || target.unit);
});

const needsPurchaseResolutionSelection = computed(() => {
  if (!purchaseAnalysis.value) return false;
  if (purchaseAnalysis.value.candidates.length === 0) return false;
  return !purchaseResolutionKey.value;
});

const shareTextPreview = computed(() =>
  formatShoppingListAsText(items.value, categoryOrder.value, {
    includeDone: shareIncludeDone.value,
    title: 'Einkaufsliste',
  }),
);

const importSummaryCounts = computed(() => {
  const rows = importPreviewRows.value ?? [];
  const changed = rows.filter(r => r.changeType !== 'unchanged').length;
  const unchanged = rows.length - changed;
  return { changed, unchanged };
});

function formatAmount(item: ShoppingItem): string {
  return formatShoppingItemQuantity(item.quantity, item.unit);
}

function formatBoughtAmount(item: ShoppingItem): string {
  return formatShoppingItemQuantity(
    item.bought_quantity ?? item.quantity,
    item.unit,
  );
}

function formatPriceEuro(price: number | null): string {
  if (price === null || !Number.isFinite(price)) return '';
  return `${price.toLocaleString('de-DE', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} €`;
}

function getStorageLocationLabel(locationId: string | null): string {
  if (!locationId) return UNASSIGNED_STORAGE_LOCATION_LABEL;
  return buildLocationPath(locationId, storageLocations.value) || UNASSIGNED_STORAGE_LOCATION_LABEL;
}

function formatIsoDateDe(isoDate: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-');
  return `${d}.${m}.${y}`;
}

function formatTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('de-DE', {
    day: '2-digit',
    month: '2-digit',
  });
}

function parseOptionalQuantity(raw: string): number | null {
  const trimmed = raw.trim().replace(',', '.');
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 0) {
    throw new Error('Bitte gib eine gültige positive Menge ein.');
  }
  return parsed;
}

async function refreshData(): Promise<void> {
  try {
    errorMessage.value = null;
    const [loadedItems, loadedOrder, loadedLocations] = await Promise.all([
      shoppingRepository.listItems({ includeArchived: true }),
      shoppingRepository.getCategoryOrder(),
      pantryRepository.getAllLocations().catch(() => [] as StorageLocation[]),
    ]);
    items.value = loadedItems;
    categoryOrder.value = loadedOrder;
    storageLocations.value = loadedLocations;
  } catch (err) {
    errorMessage.value =
      err instanceof Error
        ? err.message
        : 'Einkaufsliste konnte nicht geladen werden.';
  } finally {
    loading.value = false;
  }
}

function onQuickNameInput(): void {
  if (!quickCategoryManual.value) {
    quickCategory.value = suggestShoppingCategory(quickName.value);
  }
}

async function submitQuickAdd(): Promise<void> {
  const cleanName = quickName.value.trim();
  if (!cleanName || busy.value) return;

  busy.value = true;
  errorMessage.value = null;
  statusNotice.value = null;

  try {
    const qty = parseOptionalQuantity(quickQuantityText.value);
    const chosenCategory = quickCategoryManual.value
      ? quickCategory.value
      : suggestShoppingCategory(cleanName);

    await shoppingRepository.createItem({
      name: cleanName,
      quantity: qty,
      unit: quickUnit.value,
      category: chosenCategory,
      preferred_store: quickStore.value,
      note: quickNote.value,
    });

    quickName.value = '';
    quickQuantityText.value = '';
    quickUnit.value = '';
    quickStore.value = '';
    quickNote.value = '';
    quickCategoryManual.value = false;
    quickCategory.value = 'Sonstiges';

    await refreshData();
    emit('changed');
    quickAddInputRef.value?.focus();
  } catch (err) {
    errorMessage.value =
      err instanceof Error
        ? err.message
        : 'Artikel konnte nicht hinzugefügt werden.';
  } finally {
    busy.value = false;
  }
}

async function toggleItemDone(item: ShoppingItem): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  errorMessage.value = null;
  try {
    await shoppingRepository.markDone(item.id);
    await refreshData();
    emit('changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Artikel konnte nicht abgehakt werden.';
  } finally {
    busy.value = false;
  }
}

async function reactivate(item: ShoppingItem): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  errorMessage.value = null;
  try {
    await shoppingRepository.reactivateItem(item.id);
    await refreshData();
    emit('changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error
        ? err.message
        : 'Artikel konnte nicht reaktiviert werden.';
  } finally {
    busy.value = false;
  }
}

async function stepQuantity(item: ShoppingItem, delta: number): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  errorMessage.value = null;
  try {
    if (item.quantity === null && delta > 0) {
      await shoppingRepository.updateItem(item.id, { quantity: 1 });
    } else {
      await shoppingRepository.adjustQuantity(item.id, delta);
    }
    await refreshData();
    emit('changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Menge konnte nicht geändert werden.';
  } finally {
    busy.value = false;
  }
}

async function removeItem(item: ShoppingItem): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  errorMessage.value = null;
  statusNotice.value = null;
  try {
    const snapshot = await shoppingRepository.deleteItem(item.id);
    if (snapshot) {
      lastDeletedItem.value = snapshot;
    }
    await refreshData();
    emit('changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Artikel konnte nicht gelöscht werden.';
  } finally {
    busy.value = false;
  }
}

async function undoLastDelete(): Promise<void> {
  const snapshot = lastDeletedItem.value;
  if (!snapshot || busy.value) return;
  busy.value = true;
  errorMessage.value = null;
  try {
    await shoppingRepository.restoreDeletedItem(snapshot);
    lastDeletedItem.value = null;
    await refreshData();
    emit('changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error
        ? err.message
        : 'Artikel konnte nicht wiederhergestellt werden.';
  } finally {
    busy.value = false;
  }
}

async function archiveAllDone(): Promise<void> {
  if (busy.value || doneItems.value.length === 0) return;
  busy.value = true;
  errorMessage.value = null;
  try {
    const archivedCount = await shoppingRepository.archiveCompletedItems({ includeBought: false });
    statusNotice.value =
      archivedCount === 1
        ? '1 erledigter Artikel archiviert.'
        : `${archivedCount} erledigte Artikel archiviert.`;
    await refreshData();
    emit('changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error
        ? err.message
        : 'Erledigte Artikel konnten nicht archiviert werden.';
  } finally {
    busy.value = false;
  }
}

async function archiveAllBought(): Promise<void> {
  if (busy.value || boughtItems.value.length === 0) return;
  busy.value = true;
  errorMessage.value = null;
  try {
    let archivedCount = 0;
    for (const item of boughtItems.value) {
      await shoppingRepository.setStatus(item.id, 'archived');
      archivedCount += 1;
    }
    statusNotice.value =
      archivedCount === 1
        ? '1 gekaufter Artikel archiviert.'
        : `${archivedCount} gekaufte Artikel archiviert.`;
    await refreshData();
    emit('changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error
        ? err.message
        : 'Gekaufte Artikel konnten nicht archiviert werden.';
  } finally {
    busy.value = false;
  }
}

async function archiveSingleItem(item: ShoppingItem): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  errorMessage.value = null;
  try {
    await shoppingRepository.setStatus(item.id, 'archived');
    statusNotice.value = `„${item.name}“ wurde archiviert.`;
    await refreshData();
    emit('changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Artikel konnte nicht archiviert werden.';
  } finally {
    busy.value = false;
  }
}

async function runPurchaseAnalysis(): Promise<void> {
  const target = purchaseTarget.value;
  if (!target) return;
  const token = ++purchaseAnalysisToken;
  purchaseAnalysisLoading.value = true;
  try {
    const rawQty = purchaseDraft.value.boughtQuantityText.trim().replace(',', '.');
    const parsedQty = Number(rawQty);
    const analysis = await purchaseService.analyzePurchaseCandidates(target.id, {
      quantity: Number.isFinite(parsedQty) && parsedQty > 0 ? parsedQty : 1,
      unit: purchaseDraft.value.unit.trim(),
      brand: purchaseDraft.value.brand.trim(),
      barcode: purchaseDraft.value.barcode.trim(),
      bestBeforeDate: purchaseDraft.value.bestBeforeDate.trim() || null,
    });
    if (token !== purchaseAnalysisToken) return;
    purchaseAnalysis.value = analysis;

    const currentKey = purchaseResolutionKey.value;
    const stillValid =
      currentKey === 'create-new' ||
      (currentKey.startsWith('merge:') &&
        analysis.candidates.some(
          c => c.unitCompatible && `merge:${c.pantryItem.id}` === currentKey,
        ));

    if (!stillValid) {
      if (analysis.status === 'unique-match' && analysis.recommendedPantryItemId) {
        purchaseResolutionKey.value = `merge:${analysis.recommendedPantryItemId}`;
      } else if (analysis.status === 'new-product') {
        purchaseResolutionKey.value = 'create-new';
      } else if (analysis.candidates.every(c => !c.unitCompatible)) {
        purchaseResolutionKey.value = 'create-new';
      } else {
        purchaseResolutionKey.value = '';
      }
    }
  } catch (err) {
    if (token !== purchaseAnalysisToken) return;
    purchaseError.value =
      err instanceof Error ? err.message : 'Vorrats-Abgleich fehlgeschlagen.';
  } finally {
    if (token === purchaseAnalysisToken) {
      purchaseAnalysisLoading.value = false;
    }
  }
}

function schedulePurchaseAnalysis(): void {
  if (purchaseAnalysisTimer) {
    clearTimeout(purchaseAnalysisTimer);
  }
  purchaseAnalysisTimer = setTimeout(() => {
    void runPurchaseAnalysis();
  }, 150);
}

async function openPurchaseModal(item: ShoppingItem): Promise<void> {
  purchaseTarget.value = item;
  purchaseError.value = null;
  purchaseAnalysis.value = null;
  purchaseResolutionKey.value = '';
  stagedPurchasePhoto.value = null;
  purchasePhotoPreviewUrl.value = null;
  purchaseDraft.value = {
    boughtQuantityText:
      item.quantity !== null && item.quantity > 0 ? String(item.quantity) : '1',
    unit: item.unit ?? '',
    remainingMode: 'keep-remaining-open',
    storageLocationId: item.storage_location_id ?? '',
    bestBeforeDate: item.best_before_date ?? '',
    brand: item.brand ?? '',
    barcode: item.barcode ?? '',
    purchasePriceText:
      item.purchase_price !== null && item.purchase_price !== undefined
        ? String(item.purchase_price)
        : '',
  };
  showPurchaseOptionalDetails.value = Boolean(
    item.brand || item.barcode || item.purchase_price !== null || item.best_before_date,
  );
  if (item.product_photo_id && props.loadPhotoAsDataUrl) {
    try {
      purchasePhotoPreviewUrl.value = await props.loadPhotoAsDataUrl(item.product_photo_id);
    } catch {
      purchasePhotoPreviewUrl.value = null;
    }
  }
  await runPurchaseAnalysis();
}

async function closePurchaseModal(): Promise<void> {
  if (purchaseAnalysisTimer) {
    clearTimeout(purchaseAnalysisTimer);
    purchaseAnalysisTimer = null;
  }
  if (stagedPurchasePhoto.value && props.cleanupDetachedPhoto) {
    await props.cleanupDetachedPhoto(stagedPurchasePhoto.value.mediaId).catch(() => {});
  }
  stagedPurchasePhoto.value = null;
  purchasePhotoPreviewUrl.value = null;
  purchaseTarget.value = null;
  purchaseAnalysis.value = null;
  purchaseError.value = null;
}

async function pickPurchasePhoto(source: 'camera' | 'gallery'): Promise<void> {
  if (purchasePhotoBusy.value || !props.capturePhoto || !props.selectPhoto || !props.loadPhotoAsDataUrl) {
    return;
  }
  purchasePhotoBusy.value = true;
  purchaseError.value = null;
  try {
    const asset =
      source === 'camera' ? await props.capturePhoto() : await props.selectPhoto();
    if (!asset) return;
    if (stagedPurchasePhoto.value && props.cleanupDetachedPhoto) {
      await props.cleanupDetachedPhoto(stagedPurchasePhoto.value.mediaId).catch(() => {});
    }
    stagedPurchasePhoto.value = asset;
    purchasePhotoPreviewUrl.value = await props.loadPhotoAsDataUrl(asset.mediaId);
  } catch (err) {
    purchaseError.value =
      err instanceof Error ? err.message : 'Foto konnte nicht geladen werden.';
  } finally {
    purchasePhotoBusy.value = false;
  }
}

async function clearPurchasePhoto(): Promise<void> {
  if (stagedPurchasePhoto.value && props.cleanupDetachedPhoto) {
    await props.cleanupDetachedPhoto(stagedPurchasePhoto.value.mediaId).catch(() => {});
  }
  stagedPurchasePhoto.value = null;
  purchasePhotoPreviewUrl.value = null;
}

async function scanPurchaseBarcode(): Promise<void> {
  if (purchaseBarcodeScanning.value || busy.value) return;
  purchaseBarcodeScanning.value = true;
  purchaseError.value = null;
  try {
    let rawValue = '';
    let formatHint: 'EAN_13' | 'EAN_8' | 'UPC_A' | 'UPC_E' | 'QR_CODE' | 'UNKNOWN' = 'UNKNOWN';

    const live = await scanLiveBarcode();
    if (!live.unsupportedInWeb) {
      if (live.cancelled || !live.rawValue) return;
      rawValue = live.rawValue;
      formatHint = live.format ?? 'UNKNOWN';
    } else if (props.capturePhoto && props.loadPhotoAsDataUrl) {
      const asset = await props.capturePhoto();
      if (!asset) return;
      try {
        const dataUrl = await props.loadPhotoAsDataUrl(asset.mediaId);
        const found = await scanBarcodeFromImage(dataUrl);
        if (found.length === 0) {
          purchaseError.value =
            'Auf dem Foto wurde kein Barcode erkannt. Bitte Nummer manuell eingeben.';
          return;
        }
        rawValue = found[0].rawValue;
        formatHint = found[0].format;
      } finally {
        if (props.cleanupDetachedPhoto) {
          await props.cleanupDetachedPhoto(asset.mediaId).catch(() => {});
        }
      }
    } else {
      purchaseError.value =
        'Der Live-Kamera-Barcode-Scanner steht nativ auf Android zur Verfügung. Du kannst den Barcode direkt eintippen.';
      return;
    }

    const validated = parseAndValidateBarcode(rawValue, formatHint);
    if (validated.isPairingQrCode) {
      purchaseError.value =
        validated.warning ??
        'Dies ist ein Gerätekopplungs-QR-Code für den Familien-Sync und kein Lebensmittel-Barcode.';
      return;
    }

    const code = validated.extractedGtin || validated.normalizedBarcode || validated.rawValue;
    purchaseDraft.value.barcode = code;
    showPurchaseOptionalDetails.value = true;

    const offlineMatch = await productCatalogRepository.lookupOfflineByBarcodeOrId({
      barcode: code,
    });
    if (offlineMatch.catalogItem) {
      if (!purchaseDraft.value.brand && offlineMatch.catalogItem.brand) {
        purchaseDraft.value.brand = offlineMatch.catalogItem.brand;
      }
      if (!purchaseDraft.value.storageLocationId && offlineMatch.suggestedLocationId) {
        purchaseDraft.value.storageLocationId = offlineMatch.suggestedLocationId;
      }
    }

    await runPurchaseAnalysis();
  } catch (err) {
    purchaseError.value =
      err instanceof Error ? err.message : 'Barcode konnte nicht gescannt werden.';
  } finally {
    purchaseBarcodeScanning.value = false;
  }
}

async function submitPurchaseModal(): Promise<void> {
  const target = purchaseTarget.value;
  if (!target || busy.value) return;
  purchaseError.value = null;
  statusNotice.value = null;

  const qtyNum = Number(purchaseDraft.value.boughtQuantityText.trim().replace(',', '.'));
  if (!Number.isFinite(qtyNum) || qtyNum <= 0) {
    purchaseError.value = 'Bitte gib eine gekaufte Menge größer als 0 ein.';
    return;
  }

  let parsedPrice: number | null = null;
  const priceText = purchaseDraft.value.purchasePriceText.trim().replace(',', '.');
  if (priceText !== '') {
    const priceNum = Number(priceText);
    if (!Number.isFinite(priceNum) || priceNum < 0) {
      purchaseError.value = 'Bitte gib einen gültigen Kaufpreis (0 oder größer) ein.';
      return;
    }
    parsedPrice = priceNum;
  }

  let resolution: 'auto' | 'merge-pantry' | 'create-new' = 'auto';
  let targetPantryItemId: string | null = null;
  if (purchaseResolutionKey.value === 'create-new') {
    resolution = 'create-new';
  } else if (purchaseResolutionKey.value.startsWith('merge:')) {
    resolution = 'merge-pantry';
    targetPantryItemId = purchaseResolutionKey.value.slice('merge:'.length);
  }

  busy.value = true;
  try {
    const result = await purchaseService.completePurchase({
      shoppingItemId: target.id,
      boughtQuantity: qtyNum,
      unit: purchaseDraft.value.unit.trim(),
      resolution,
      targetPantryItemId,
      remainingMode: purchaseDraft.value.remainingMode,
      storageLocationId: purchaseDraft.value.storageLocationId || null,
      bestBeforeDate: purchaseDraft.value.bestBeforeDate.trim() || null,
      brand: purchaseDraft.value.brand.trim(),
      barcode: purchaseDraft.value.barcode.trim(),
      purchasePrice: parsedPrice,
      photo: stagedPurchasePhoto.value,
    });

    stagedPurchasePhoto.value = null;
    purchasePhotoPreviewUrl.value = null;
    purchaseTarget.value = null;
    purchaseAnalysis.value = null;

    const newAmountLabel = formatShoppingItemQuantity(result.newQuantity, result.newUnit);
    const locationText = result.purchase.storage_location_id
      ? getStorageLocationLabel(result.purchase.storage_location_id)
      : UNASSIGNED_STORAGE_LOCATION_LABEL;
    statusNotice.value = result.pantryCreated
      ? `„${target.name}“ (${newAmountLabel}) neu im Vorrat gespeichert (${locationText}).`
      : `Vorrat für „${target.name}“ auf ${newAmountLabel} erhöht.`;
    if (result.remainingOpenItem) {
      const remLabel = formatShoppingItemQuantity(
        result.remainingOpenItem.quantity,
        result.remainingOpenItem.unit,
      );
      statusNotice.value += ` Restmenge (${remLabel}) bleibt offen.`;
    }

    await refreshData();
    emit('changed');
  } catch (err) {
    purchaseError.value =
      err instanceof Error ? err.message : 'Kauf konnte nicht in den Vorrat übernommen werden.';
  } finally {
    busy.value = false;
  }
}

async function undoBoughtItem(item: ShoppingItem): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  errorMessage.value = null;
  statusNotice.value = null;
  try {
    if (!item.purchase_id) {
      await shoppingRepository.reactivateItem(item.id);
      statusNotice.value = `„${item.name}“ wurde wieder auf die offene Einkaufsliste gesetzt.`;
    } else {
      const result = await purchaseService.undoPurchase({
        purchaseId: item.purchase_id,
        shoppingItemId: item.id,
      });
      if (result.correctionNote) {
        statusNotice.value = result.correctionNote;
      } else if (result.pantryRemoved) {
        statusNotice.value = `Kauf von „${item.name}“ rückgängig gemacht und angelegten Vorratseintrag entfernt.`;
      } else {
        statusNotice.value = `Kauf von „${item.name}“ rückgängig gemacht und Vorratsbestand angepasst.`;
      }
    }
    await refreshData();
    emit('changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Kauf konnte nicht rückgängig gemacht werden.';
  } finally {
    busy.value = false;
  }
}

function openEditModal(item: ShoppingItem): void {
  editingItem.value = item;
  editDraft.value = {
    name: item.name,
    quantityText: item.quantity === null ? '' : String(item.quantity),
    unit: item.unit,
    category: item.category || 'Sonstiges',
    preferred_store: item.preferred_store,
    note: item.note,
  };
}

function closeEditModal(): void {
  editingItem.value = null;
}

async function saveEditModal(): Promise<void> {
  const target = editingItem.value;
  if (!target || busy.value) return;
  busy.value = true;
  errorMessage.value = null;
  try {
    const quantity = parseOptionalQuantity(editDraft.value.quantityText);
    await shoppingRepository.updateItem(target.id, {
      name: editDraft.value.name,
      quantity,
      unit: editDraft.value.unit,
      category: editDraft.value.category,
      preferred_store: editDraft.value.preferred_store,
      note: editDraft.value.note,
    });
    editingItem.value = null;
    await refreshData();
    emit('changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Änderungen konnten nicht gespeichert werden.';
  } finally {
    busy.value = false;
  }
}

function openCategoryOrderModal(): void {
  editableCategoryOrder.value = sanitizeShoppingCategoryOrder(categoryOrder.value);
  showCategoryModal.value = true;
}

function moveCategoryOrder(index: number, delta: number): void {
  const target = index + delta;
  if (target < 0 || target >= editableCategoryOrder.value.length) return;
  const copy = [...editableCategoryOrder.value];
  const [moved] = copy.splice(index, 1);
  copy.splice(target, 0, moved);
  editableCategoryOrder.value = copy;
}

function resetEditableCategoryOrder(): void {
  editableCategoryOrder.value = [...DEFAULT_SHOPPING_CATEGORIES];
}

async function saveEditableCategoryOrder(): Promise<void> {
  if (busy.value) return;
  busy.value = true;
  errorMessage.value = null;
  try {
    categoryOrder.value = await shoppingRepository.saveCategoryOrder(
      editableCategoryOrder.value,
    );
    showCategoryModal.value = false;
    statusNotice.value = 'Kategorien-Reihenfolge gespeichert.';
    emit('changed');
  } catch (err) {
    errorMessage.value =
      err instanceof Error
        ? err.message
        : 'Kategorien-Reihenfolge konnte nicht gespeichert werden.';
  } finally {
    busy.value = false;
  }
}

function openShareModal(): void {
  shareNotice.value = null;
  shareError.value = null;
  parsedImportPayload.value = null;
  importPreviewRows.value = null;
  showShareModal.value = true;
}

function closeShareModal(): void {
  showShareModal.value = false;
  clearImportPreview();
}

async function copyShareText(): Promise<void> {
  shareNotice.value = null;
  shareError.value = null;
  try {
    if (!navigator.clipboard?.writeText) {
      throw new Error('Zwischenablage wird auf diesem Gerät nicht direkt unterstützt.');
    }
    await navigator.clipboard.writeText(shareTextPreview.value);
    shareNotice.value = 'Einkaufsliste als Text in die Zwischenablage kopiert.';
  } catch (err) {
    shareError.value =
      err instanceof Error
        ? err.message
        : 'Text konnte nicht in die Zwischenablage kopiert werden.';
  }
}

async function exportShareTextFile(): Promise<void> {
  shareNotice.value = null;
  shareError.value = null;
  try {
    const bytes = new TextEncoder().encode(shareTextPreview.value);
    const dateSlug = new Date().toISOString().slice(0, 10);
    const filename = sanitizeExportFilename(`einkaufsliste-${dateSlug}`, '.txt');
    const res = await exportBinaryFileOffline(bytes, filename, 'text/plain;charset=utf-8');
    shareNotice.value = `Textdatei gespeichert: ${res.locationLabel}`;
  } catch (err) {
    shareError.value =
      err instanceof Error ? err.message : 'Textdatei konnte nicht exportiert werden.';
  }
}

async function exportShareJsonFile(): Promise<void> {
  shareNotice.value = null;
  shareError.value = null;
  try {
    const payload = createShoppingListExportPayload(
      items.value,
      categoryOrder.value,
    );
    const json = JSON.stringify(payload, null, 2);
    const bytes = new TextEncoder().encode(json);
    const dateSlug = new Date().toISOString().slice(0, 10);
    const filename = sanitizeExportFilename(`einkaufsliste-${dateSlug}`, '.json');
    const res = await exportBinaryFileOffline(
      bytes,
      filename,
      'application/json;charset=utf-8',
    );
    shareNotice.value = `Strukturierte Liste gespeichert: ${res.locationLabel}`;
  } catch (err) {
    shareError.value =
      err instanceof Error ? err.message : 'JSON-Export fehlgeschlagen.';
  }
}

function clearImportPreview(): void {
  parsedImportPayload.value = null;
  importPreviewRows.value = null;
  if (importFileInputRef.value) {
    importFileInputRef.value.value = '';
  }
}

async function handleImportFileSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  shareNotice.value = null;
  shareError.value = null;
  try {
    const text = await file.text();
    const payload = parseShoppingListExportPayload(text);
    parsedImportPayload.value = payload;
    importPreviewRows.value = buildShoppingImportMergePreview(payload, items.value);
  } catch (err) {
    parsedImportPayload.value = null;
    importPreviewRows.value = null;
    shareError.value =
      err instanceof Error ? err.message : 'Import-Datei konnte nicht gelesen werden.';
  }
}

async function applyImportMerge(): Promise<void> {
  const diffs = importPreviewRows.value;
  if (!diffs || busy.value) return;
  busy.value = true;
  shareNotice.value = null;
  shareError.value = null;
  try {
    let applied = 0;
    for (const diff of diffs) {
      if (diff.changeType === 'unchanged') continue;
      if (diff.changeType === 'new') {
        const created = await shoppingRepository.createItem({
          name: diff.item.name,
          quantity: diff.item.quantity,
          unit: diff.item.unit,
          category: diff.item.category,
          note: diff.item.note,
          preferred_store: diff.item.preferred_store,
          recipe_id: diff.item.recipe_id,
          recipe_name: diff.item.recipe_name,
        });
        if (diff.item.status === 'done') {
          await shoppingRepository.markDone(created.id);
        }
        applied += 1;
      } else if (diff.existingItem) {
        await shoppingRepository.updateItem(diff.existingItem.id, {
          name: diff.item.name,
          quantity: diff.item.quantity,
          unit: diff.item.unit,
          category: diff.item.category,
          note: diff.item.note,
          preferred_store: diff.item.preferred_store,
        });
        if (diff.item.status !== diff.existingItem.status) {
          await shoppingRepository.setStatus(diff.existingItem.id, diff.item.status);
        }
        applied += 1;
      }
    }

    clearImportPreview();
    await refreshData();
    emit('changed');
    shareNotice.value = `${applied} Änderungen aus der Import-Datei übernommen.`;
  } catch (err) {
    shareError.value =
      err instanceof Error ? err.message : 'Import konnte nicht übernommen werden.';
  } finally {
    busy.value = false;
  }
}

onMounted(() => {
  void refreshData();
});

defineExpose({
  refreshData,
});
</script>

<style scoped>
.shopping-list-view {
  max-width: 840px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.shopping-header-card,
.shopping-quick-add-card,
.shopping-category-group,
.shopping-done-section,
.shopping-archived-section,
.shopping-empty-card {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
  padding: var(--space-4);
}

.shopping-header-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.shopping-header-top {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.shopping-header-top h2 {
  font-size: var(--text-xl);
}

.shopping-subtitle {
  margin-top: 2px;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.shopping-header-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.shopping-progress-wrap {
  width: 100%;
}

.shopping-progress-track {
  width: 100%;
  height: 8px;
  border-radius: var(--radius-full);
  background: var(--color-bg-secondary);
  overflow: hidden;
}

.shopping-progress-fill {
  height: 100%;
  background: var(--color-primary);
  border-radius: var(--radius-full);
  transition: width var(--transition-normal);
}

.shopping-controls-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.shopping-view-tabs {
  display: flex;
  gap: var(--space-2);
}

.shopping-filter-toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  color: var(--color-text-primary);
  min-height: 36px;
  cursor: pointer;
}

.shopping-filter-toggle input[type='checkbox'] {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
}

.shopping-search-input {
  width: 100%;
  min-height: var(--touch-min);
  padding: 10px 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
}

.shopping-notice {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  font-size: var(--text-sm);
}

.shopping-notice.is-success {
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  color: var(--color-primary-text);
}

.shopping-notice.is-error {
  background: var(--color-danger-soft);
  border: 1px solid var(--color-danger-border);
  color: var(--color-danger);
}

.shopping-undo-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  border-radius: var(--radius-md);
  color: var(--color-warning-text);
  font-size: var(--text-sm);
}

.shopping-undo-actions {
  display: flex;
  gap: var(--space-2);
}

.shopping-quick-add-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.shopping-quick-add-main {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.shopping-quick-name-input {
  flex: 1 1 200px;
  min-width: 0;
  min-height: var(--touch-min);
  padding: 10px 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
}

.shopping-quick-details-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: var(--space-3);
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border-subtle);
}

.shopping-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.shopping-field-wide {
  grid-column: 1 / -1;
}

.shopping-field label {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-secondary);
}

.shopping-field input,
.shopping-field select,
.shopping-field textarea {
  min-height: var(--touch-min);
  padding: 9px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
}

.shopping-field textarea {
  min-height: 70px;
  resize: vertical;
}

.shopping-groups {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.shopping-category-header,
.shopping-done-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-2);
}

.shopping-category-header h3,
.shopping-done-header h3 {
  font-size: var(--text-md);
}

.shopping-done-header p {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  margin-top: 2px;
}

.shopping-category-count {
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--color-text-secondary);
}

.shopping-items-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.shopping-item-row {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: 10px 4px;
  border-top: 1px solid var(--color-border-subtle);
}

.shopping-item-row:first-child {
  border-top: 0;
}

.shopping-item-row.is-done {
  opacity: 0.78;
}

.shopping-check-btn {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0;
  border-radius: var(--radius-sm);
}

.shopping-checkbox-box {
  width: 24px;
  height: 24px;
  border-radius: 7px;
  border: 2px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: background-color var(--transition-fast), border-color var(--transition-fast);
}

.shopping-check-btn:hover .shopping-checkbox-box {
  border-color: var(--color-primary);
}

.shopping-checkbox-box.is-checked {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: var(--color-text-on-primary);
}

.shopping-checkbox-box.is-checked svg {
  width: 16px;
  height: 16px;
}

.shopping-item-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.shopping-item-title-line {
  font-size: var(--text-base);
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.shopping-item-row.is-done .shopping-item-name,
.shopping-item-row.is-done .shopping-item-amount {
  text-decoration: line-through;
  color: var(--color-text-secondary);
}

.shopping-item-amount {
  color: var(--color-primary-text);
  font-weight: 600;
}

.shopping-item-meta {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  overflow-wrap: anywhere;
}

.shopping-recipe-link {
  padding: 0;
  border: 0;
  font-size: inherit;
  color: var(--color-primary);
  text-decoration: underline;
}

.shopping-item-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.shopping-qty-stepper {
  display: inline-flex;
  align-items: center;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  overflow: hidden;
  background: var(--color-bg-elevated);
}

.shopping-step-btn {
  min-width: 38px;
  min-height: 38px;
  padding: 0;
  font-size: 1.05rem;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.shopping-step-btn:first-child {
  border-right: 1px solid var(--color-border-subtle);
}

.shopping-step-btn:not(:disabled):hover {
  background: var(--color-bg-secondary);
}

.shopping-row-icon-btn {
  color: var(--color-text-secondary);
}

.shopping-row-icon-btn svg {
  width: 18px;
  height: 18px;
}

.shopping-row-icon-btn:hover {
  background: var(--color-bg-secondary);
  color: var(--color-text-primary);
}

.shopping-row-icon-btn.is-delete:hover {
  background: var(--color-danger-soft);
  color: var(--color-danger);
}

.shopping-empty-card {
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-6) var(--space-4);
}

.shopping-empty-card p {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  max-width: 48ch;
}

.shopping-modal {
  max-width: 540px;
  width: 100%;
  max-height: 90dvh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.shopping-share-modal {
  max-width: 620px;
}

.shopping-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.shopping-modal-intro {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.shopping-edit-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.shopping-edit-two-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-3);
}

.shopping-modal-footer {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  padding-top: var(--space-2);
}

.shopping-modal-footer.is-split {
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
}

.shopping-modal-footer-right {
  display: flex;
  gap: var(--space-2);
}

.shopping-order-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.shopping-order-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: 8px 10px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
}

.shopping-order-num {
  color: var(--color-text-muted);
  min-width: 24px;
}

.shopping-order-name {
  flex: 1;
  font-weight: 500;
}

.shopping-order-btns {
  display: flex;
  gap: 6px;
}

.shopping-share-preview {
  width: 100%;
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-elevated);
  font-family: var(--font-sans);
  font-size: var(--text-sm);
  resize: vertical;
}

.shopping-share-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.shopping-modal-divider {
  border: 0;
  border-top: 1px solid var(--color-border);
  margin: var(--space-1) 0;
}

.shopping-import-prep {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.shopping-import-prep h4 {
  font-size: var(--text-base);
}

.shopping-file-input {
  max-width: 100%;
  font-size: var(--text-sm);
}

.shopping-import-preview-box {
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.shopping-import-summary {
  font-size: var(--text-sm);
}

.shopping-import-diff-list {
  list-style: none;
  margin: 0;
  padding: 0;
  max-height: 180px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.shopping-import-diff-row {
  display: flex;
  gap: var(--space-2);
  font-size: var(--text-xs);
}

.shopping-import-diff-kind {
  font-weight: 700;
  min-width: 78px;
  color: var(--color-primary-text);
}

.shopping-bought-btn {
  white-space: nowrap;
  flex-shrink: 0;
  min-height: 40px;
}

.shopping-bought-section {
  border-color: var(--color-success-border);
}

.shopping-bought-indicator {
  flex: 0 0 36px;
  width: 36px;
  height: 36px;
  border-radius: var(--radius-sm);
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  color: var(--color-primary-text);
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.shopping-bought-indicator svg {
  width: 18px;
  height: 18px;
}

.shopping-purchase-modal {
  max-width: 580px;
}

.shopping-purchase-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.shopping-purchase-box-title {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.shopping-radio-option {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 44px;
  font-size: var(--text-sm);
  cursor: pointer;
}

.shopping-radio-option input[type='radio'] {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
  flex-shrink: 0;
}

.shopping-candidate-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.shopping-candidate-option {
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  padding: 10px 12px;
  min-height: 44px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  cursor: pointer;
}

.shopping-candidate-option.is-disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

.shopping-candidate-option input[type='radio'] {
  margin-top: 3px;
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
  flex-shrink: 0;
}

.shopping-candidate-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.shopping-candidate-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--space-2);
  font-size: var(--text-sm);
}

.shopping-candidate-meta {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.shopping-notice.is-warning {
  background: var(--color-warning-soft);
  border: 1px solid var(--color-warning-border);
  color: var(--color-warning-text);
}

.shopping-purchase-photo-row {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.shopping-purchase-photo-preview {
  width: 100%;
  max-height: 160px;
  object-fit: cover;
  border-radius: var(--radius-sm);
}

.shopping-purchase-photo-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.shopping-barcode-scan-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.shopping-barcode-scan-row input {
  flex: 1 1 150px;
}

@media (max-width: 560px) {
  .shopping-item-row {
    flex-wrap: wrap;
  }

  .shopping-item-actions {
    margin-left: 56px;
  }

  .shopping-edit-two-col {
    grid-template-columns: 1fr;
  }
}
</style>
