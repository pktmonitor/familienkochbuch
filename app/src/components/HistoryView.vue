<template>
  <div class="cooking-history-view">
    <div class="history-main-heading">
      <div>
        <h2>Kochhistorie</h2>
        <p>Tatsächlich gekochte Gerichte, Verlauf und langfristige Kochstatistiken.</p>
      </div>

      <button
        v-if="historySubTab === 'calendar'"
        type="button"
        class="history-add-button"
        @click="emit('open-manual-form')"
      >
        + Nachträglich eintragen
      </button>
    </div>

    <div
      class="history-subtabs"
      role="tablist"
      aria-label="Ansicht in der Kochhistorie wählen"
    >
      <button
        type="button"
        role="tab"
        class="history-subtab-btn"
        :class="{ 'is-active': historySubTab === 'calendar' }"
        :aria-selected="historySubTab === 'calendar'"
        @click="emit('update:historySubTab', 'calendar')"
      >
        Kalender &amp; Verlauf
      </button>
      <button
        type="button"
        role="tab"
        class="history-subtab-btn"
        :class="{ 'is-active': historySubTab === 'stats' }"
        :aria-selected="historySubTab === 'stats'"
        @click="emit('update:historySubTab', 'stats')"
      >
        Statistiken
      </button>
    </div>

    <p v-if="cookingHistoryError" class="weekly-message weekly-error" role="alert">
      {{ cookingHistoryError }}
    </p>

    <p v-if="cookingHistorySuccess" class="weekly-message weekly-success" role="status">
      {{ cookingHistorySuccess }}
    </p>

    <HistoryStatisticsSection
      v-if="historySubTab === 'stats'"
      :entries="cookingHistory"
      :all-recipes="allKnownRecipes"
      :active-meal-structure="activeMealStructure"
      :recipe-categories="recipeCategories"
      @open-recipe="emit('open-recipe-by-id', $event)"
    />

    <template v-else>
      <!-- Manuelles Formular: standardmäßig geschlossen -->
      <section
        v-if="showManualHistoryForm"
        class="cooking-history-form-section"
      >
        <div class="history-section-heading">
          <h3>Gericht nachträglich eintragen</h3>

          <button
            type="button"
            class="history-back-button"
            :disabled="cookingHistoryBusy"
            @click="emit('close-manual-form')"
          >
            Schließen
          </button>
        </div>

        <p>Erfasse hier ein Gericht, das nicht im Wochenplan stand.</p>

        <form
          class="cooking-history-form"
          @submit.prevent="emit('submit-manual-entry')"
        >
          <label for="history-recipe">Rezept</label>

          <select
            id="history-recipe"
            :value="manualHistoryRecipeId"
            required
            :disabled="cookingHistoryBusy || recipes.length === 0"
            @change="onManualRecipeChange"
          >
            <option value="" disabled>Rezept auswählen</option>

            <option
              v-for="recipe in recipes"
              :key="recipe.id"
              :value="recipe.id"
            >
              {{ recipe.name }}
            </option>
          </select>

          <label for="history-date">Kochdatum und Uhrzeit</label>

          <input
            id="history-date"
            :value="manualHistoryCookedAt"
            type="datetime-local"
            required
            :disabled="cookingHistoryBusy"
            @input="emit('update:manualHistoryCookedAt', ($event.target as HTMLInputElement).value)"
          />

          <label for="history-servings">Portionen (optional)</label>

          <input
            id="history-servings"
            :value="manualHistoryServings"
            type="number"
            min="1"
            max="100"
            step="1"
            placeholder="Nicht angegeben"
            :disabled="cookingHistoryBusy"
            @input="emit('update:manualHistoryServings', ($event.target as HTMLInputElement).value)"
          />

          <label for="history-cooked-by">
            Wer hat gekocht? (optional)
          </label>

          <select
            id="history-cooked-by"
            :value="manualHistoryCookedByMemberId"
            :disabled="cookingHistoryBusy"
            @change="emit('update:manualHistoryCookedByMemberId', ($event.target as HTMLSelectElement).value)"
          >
            <option value="">Keine Person zuordnen</option>

            <option
              v-for="member in familyMembers"
              :key="member.id"
              :value="member.id"
            >
              {{ member.name }}
            </option>
          </select>

          <label for="history-note">Bemerkung (optional)</label>

          <textarea
            id="history-note"
            :value="manualHistoryNote ?? ''"
            rows="2"
            maxlength="500"
            placeholder="z. B. Wie ist das Gericht gelungen?"
            :disabled="cookingHistoryBusy"
            @input="emit('update:manualHistoryNote', ($event.target as HTMLTextAreaElement).value)"
          />

          <label>Kochfoto (optional)</label>
          <div class="history-photo-editor">
            <img
              v-if="manualHistoryPhotoPreview"
              class="history-form-photo-preview"
              :src="manualHistoryPhotoPreview"
              alt="Vorschau des Kochfotos"
            />
            <div class="history-photo-actions">
              <button
                type="button"
                class="history-back-button"
                :disabled="cookingHistoryBusy || photoBusy"
                @click="emit('pick-manual-photo', 'camera')"
              >
                Foto aufnehmen
              </button>
              <button
                type="button"
                class="history-back-button"
                :disabled="cookingHistoryBusy || photoBusy"
                @click="emit('pick-manual-photo', 'gallery')"
              >
                Aus Galerie wählen
              </button>
              <button
                v-if="manualHistoryPhotoPreview"
                type="button"
                class="history-back-button"
                :disabled="cookingHistoryBusy || photoBusy"
                @click="emit('clear-manual-photo')"
              >
                Foto entfernen
              </button>
            </div>
          </div>

          <div
            v-if="manualSelectedRecipe"
            class="history-pantry-box"
          >
            <label class="history-pantry-toggle">
              <input
                type="checkbox"
                :checked="manualHistoryDeductPantry"
                :disabled="cookingHistoryBusy || photoBusy"
                @change="onManualDeductToggle(($event.target as HTMLInputElement).checked)"
              />
              <span>Verwendete Zutaten vom Vorrat abbuchen</span>
            </label>

            <div
              v-if="manualNeedsFirstConfirm"
              class="history-pantry-confirm"
            >
              <p>
                Automatischer Vorratsabzug ist noch nicht bestätigt. Bitte einmalig bestätigen, um Zutaten direkt abzubuchen:
              </p>
              <label class="history-pantry-toggle">
                <input
                  type="checkbox"
                  :checked="manualHistoryConfirmEnable"
                  :disabled="cookingHistoryBusy || photoBusy"
                  @change="emit('update:manualHistoryConfirmEnable', ($event.target as HTMLInputElement).checked)"
                />
                <span>Automatische Vorratsabbuchung bestätigen &amp; aktivieren</span>
              </label>
            </div>

            <div
              v-if="manualHistoryDeductPantry && manualPlanPreview && manualPlanPreview.items.length > 0"
              class="history-pantry-preview"
            >
              <div
                v-for="item in manualPlanPreview.items"
                :key="item.ingredientKey"
                class="history-pantry-preview-row"
              >
                <div class="history-pantry-preview-top">
                  <span>
                    <strong v-if="item.scaledQuantity !== null" class="tabular-nums">
                      {{ formatIngredientQuantity(item.scaledQuantity) }} {{ item.unit }}
                    </strong>
                    {{ item.ingredientName }}
                  </span>
                  <small>
                    {{
                      item.status === 'ready' && item.matchedPantryItemName
                        ? `−${formatIngredientQuantity(item.projectedDeductedQuantity)} (${item.matchedPantryItemName})`
                        : item.status === 'insufficient-stock'
                          ? `knapp (${item.matchedPantryItemName})`
                          : item.status === 'opted-out'
                            ? 'übersprungen'
                            : 'prüfen'
                    }}
                  </small>
                </div>

                <p v-if="item.warningMessage" class="history-pantry-warn">
                  {{ item.warningMessage }}
                </p>

                <select
                  v-if="item.status === 'needs-manual-mapping' || item.status === 'ambiguous' || item.status === 'missing-pantry-item' || item.status === 'incompatible-unit' || Boolean(manualHistoryMappings?.[item.ingredientKey])"
                  :aria-label="'Vorratsartikel für ' + item.ingredientName"
                  :value="getManualMappingValue(item)"
                  :disabled="cookingHistoryBusy || photoBusy"
                  @change="setManualMapping(item, ($event.target as HTMLSelectElement).value)"
                >
                  <option value="auto">Automatisch (exakter Name)</option>
                  <option value="none">Nicht im Vorrat / überspringen</option>
                  <option
                    v-for="pantry in sortedPantryItems"
                    :key="pantry.id"
                    :value="'item:' + pantry.id"
                  >
                    {{ pantry.name }}{{ pantry.quantity !== null ? ` (${formatIngredientQuantity(pantry.quantity)} ${pantry.unit})` : '' }}{{ areCookingUnitsCompatible(pantry.unit, item.unit) ? '' : ' ⚠ Einheit' }}
                  </option>
                </select>
              </div>
            </div>
          </div>

          <div class="cooking-history-entry-actions">
            <button
              type="submit"
              class="submit-btn"
              :disabled="cookingHistoryBusy || photoBusy || !manualHistoryRecipeId"
            >
              Kochereignis speichern
            </button>

            <button
              type="button"
              class="history-back-button"
              :disabled="cookingHistoryBusy || photoBusy"
              @click="emit('close-manual-form')"
            >
              Abbrechen
            </button>
          </div>
        </form>
      </section>

      <div class="history-search-bar">
        <input
          :value="historySearchQuery"
          type="search"
          class="history-search-input"
          placeholder="Gesamte Kochhistorie durchsuchen (Rezept oder Person)..."
          aria-label="Kochhistorie durchsuchen"
          @input="emit('update:historySearchQuery', ($event.target as HTMLInputElement).value)"
        />
        <button
          v-if="historySearchQuery.trim()"
          type="button"
          class="history-back-button"
          @click="emit('update:historySearchQuery', '')"
        >
          Zurücksetzen
        </button>
      </div>

      <p v-if="cookingHistoryLoading" class="family-empty-state">
        Kochhistorie wird geladen ...
      </p>

      <section
        v-else-if="historySearchQuery.trim()"
        class="history-calendar-section"
        aria-label="Suchergebnisse der Kochhistorie"
      >
        <div class="history-section-heading">
          <h3>Suchergebnisse ({{ historySearchResults.length }})</h3>
        </div>

        <div
          v-if="historySearchResults.length === 0"
          class="family-empty-state"
        >
          Keine passenden Einträge in der vollständigen Kochhistorie gefunden.
        </div>

        <div v-else class="cooking-history-list history-day-list">
          <article
            v-for="entry in historySearchResults"
            :key="entry.id"
            class="cooking-history-card history-day-entry"
          >
            <div class="history-entry-photo">
              <img
                v-if="getHistoryEntryPhoto(entry)"
                :src="getHistoryEntryPhoto(entry) ?? undefined"
                :alt="'Foto von ' + entry.recipe_name"
                loading="lazy"
              />
              <span v-else class="history-entry-photo-placeholder">🍽</span>
            </div>

            <div class="cooking-history-card-main">
              <button
                type="button"
                class="history-recipe-link"
                @click="emit('open-recipe-by-id', entry.recipe_id)"
              >
                {{ entry.recipe_name }}
              </button>

              <span
                class="history-entry-status"
                :class="entry.completion_type === 'auto_archived' ? 'is-auto' : 'is-cooked'"
              >
                {{
                  entry.completion_type === 'auto_archived'
                    ? 'Automatisch abgeschlossen – nicht bestätigt'
                    : '✓ Tatsächlich gekocht'
                }}
              </span>

              <span
                v-if="formatEntryMealLabel(entry)"
                class="history-entry-meal-tag"
              >
                {{ formatEntryMealLabel(entry) }}
              </span>

              <span
                v-if="entryCategoryLabel(entry)"
                class="history-entry-meal-tag"
              >
                {{ entryCategoryLabel(entry) }}
              </span>

              <time :datetime="entry.cooked_at" class="tabular-nums">
                {{ formatCookingHistoryDate(entry.cooked_at) }}
              </time>

              <span class="tabular-nums">
                {{
                  entry.servings === null
                    ? 'Portionszahl nicht angegeben'
                    : entry.servings + ' Portionen'
                }}
              </span>

              <span v-if="entry.cooked_by_member_name">
                Gekocht von: {{ entry.cooked_by_member_name }}
              </span>

              <p v-if="entry.note && entry.note.trim()" class="history-entry-note">
                📝 {{ entry.note.trim() }}
              </p>

              <ul
                v-if="entryNextTimeNotes(entry.id).length > 0"
                class="history-ntn-list"
              >
                <li
                  v-for="ntn in entryNextTimeNotes(entry.id)"
                  :key="ntn.id"
                  class="history-ntn-item"
                >
                  Fürs nächste Mal ({{ ntn.scope === 'personal' ? 'persönlich' : 'Familie' }}): {{ ntn.note_text }}
                </li>
              </ul>

              <div
                v-if="entryConsumptions(entry.id).length > 0"
                class="history-consumption-summary"
              >
                <span v-if="entryAppliedSummary(entry.id)">
                  🧺 {{ entryAppliedSummary(entry.id) }}
                </span>
                <span v-if="entryRevertedCount(entry.id) > 0" class="history-consumption-reverted">
                  ↺ Vorratsabzug rückgängig gemacht
                </span>
              </div>
            </div>

            <button
              type="button"
              class="history-back-button"
              @click="emit('open-history-date-from-search', entry.cooked_at)"
            >
              Im Tag öffnen
            </button>
          </article>
        </div>
      </section>

      <div v-else class="history-calendar">
        <!-- MONATSANSICHT -->
        <section
          v-if="historyViewLevel === 'month'"
          class="history-calendar-section"
        >
          <div class="history-calendar-toolbar">
            <button
              type="button"
              class="weekly-nav-button"
              aria-label="Vorheriger Monat"
              @click="emit('change-month', -1)"
            >
              ‹
            </button>

            <h3>{{ historyMonthTitle }}</h3>

            <button
              type="button"
              class="weekly-nav-button"
              aria-label="Nächster Monat"
              @click="emit('change-month', 1)"
            >
              ›
            </button>

            <button
              type="button"
              class="history-back-button"
              @click="emit('go-today')"
            >
              Heute
            </button>
          </div>

          <div class="history-month-weekdays">
            <span
              v-for="weekday in ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']"
              :key="weekday"
            >
              {{ weekday }}
            </span>
          </div>

          <div class="history-month-weeks">
            <section
              v-for="week in historyCalendarWeeks"
              :key="week.start"
              class="history-month-week"
            >
              <button
                type="button"
                class="history-week-open-button"
                @click="emit('open-week', week.start)"
              >
                <span>KW {{ week.weekNumber }}</span>
                <span>Woche ansehen →</span>
              </button>

              <div class="history-month-days">
                <button
                  v-for="day in week.days"
                  :key="day.date"
                  type="button"
                  class="history-month-day"
                  :class="{
                    'history-day-outside-month': !day.inCurrentMonth,
                    'history-day-has-meals': day.entries.length > 0
                  }"
                  :aria-label="'Tag öffnen: ' + day.date"
                  @click="emit('open-day', day.date)"
                >
                  <strong>{{ day.dayNumber }}</strong>

                  <div
                    v-if="day.entries.length"
                    class="history-month-thumbnails"
                  >
                    <template
                      v-for="entry in day.entries.slice(0, 2)"
                      :key="entry.id"
                    >
                      <img
                        v-if="recipePhotoPreviews[entry.recipe_id]"
                        :src="recipePhotoPreviews[entry.recipe_id]"
                        :alt="entry.recipe_name"
                        loading="lazy"
                      />

                      <span
                        v-else
                        class="history-thumbnail-placeholder"
                      >
                        🍽
                      </span>
                    </template>
                  </div>

                  <small v-if="day.entries.length">
                    {{ day.entries.length }}
                  </small>
                </button>
              </div>
            </section>
          </div>

          <p
            v-if="cookingHistory.length === 0"
            class="family-empty-state"
          >
            Noch keine Kochereignisse vorhanden.
            Trage ein Gericht nachträglich ein oder markiere es
            im Wochenplan als gekocht.
          </p>
        </section>

        <!-- WOCHENANSICHT -->
        <section
          v-else-if="historyViewLevel === 'week'"
          class="history-calendar-section"
        >
          <div class="history-calendar-toolbar">
            <button
              type="button"
              class="history-back-button"
              @click="emit('back-to-month')"
            >
              ← Monat
            </button>

            <button
              type="button"
              class="weekly-nav-button"
              aria-label="Vorherige Woche"
              @click="emit('change-week', -1)"
            >
              ‹
            </button>

            <h3>{{ historyWeekTitle }}</h3>

            <button
              type="button"
              class="weekly-nav-button"
              aria-label="Nächste Woche"
              @click="emit('change-week', 1)"
            >
              ›
            </button>

            <button
              type="button"
              class="history-back-button"
              @click="emit('go-today')"
            >
              Heute
            </button>
          </div>

          <div class="history-week-days">
            <button
              v-for="day in historySelectedWeekDays"
              :key="day.date"
              type="button"
              class="history-week-day-card"
              :class="{
                'history-week-day-has-meals': day.entries.length > 0
              }"
              @click="emit('open-day', day.date)"
            >
              <span class="history-week-day-name">
                {{ day.weekday }}
              </span>

              <strong>{{ day.dayNumber }}.</strong>

              <div
                v-if="day.entries.length"
                class="history-week-thumbnails"
              >
                <template
                  v-for="entry in day.entries.slice(0, 3)"
                  :key="entry.id"
                >
                  <img
                    v-if="recipePhotoPreviews[entry.recipe_id]"
                    :src="recipePhotoPreviews[entry.recipe_id]"
                    :alt="entry.recipe_name"
                    loading="lazy"
                  />

                  <span
                    v-else
                    class="history-thumbnail-placeholder"
                  >
                    🍽
                  </span>
                </template>
              </div>

              <span v-else class="history-week-empty">
                Keine Gerichte
              </span>

              <small v-if="day.entries.length">
                {{ day.entries.length }}
                {{ day.entries.length === 1 ? 'Gericht' : 'Gerichte' }}
              </small>
            </button>
          </div>
        </section>

        <!-- TAGESANSICHT -->
        <section
          v-else
          class="history-calendar-section"
        >
          <div class="history-day-toolbar" aria-label="Tagesnavigation">
            <button
              type="button"
              class="weekly-nav-button"
              aria-label="Vorheriger Tag"
              @click="emit('change-day', -1)"
            >
              ‹
            </button>

            <h3>{{ historyDayTitle }}</h3>

            <button
              type="button"
              class="weekly-nav-button"
              aria-label="Nächster Tag"
              @click="emit('change-day', 1)"
            >
              ›
            </button>
          </div>

          <nav class="history-quick-navigation" aria-label="Zeitraum auswählen">
            <button
              type="button"
              class="history-back-button"
              @click="emit('go-today')"
            >
              Heute
            </button>

            <button
              type="button"
              class="history-back-button"
              @click="emit('back-to-week')"
            >
              Woche
            </button>

            <button
              type="button"
              class="history-back-button"
              @click="emit('back-to-month')"
            >
              Monat
            </button>
          </nav>

          <template v-if="historySelectedDayEntries.length === 0">
            <div class="family-empty-state">
              An diesem Tag sind keine Kochereignisse gespeichert.
            </div>

            <div
              v-if="recentCookedHistoryEntries.length > 0"
              class="history-recent-fallback"
            >
              <h4>Zuletzt gekocht</h4>
              <div class="cooking-history-list history-day-list">
                <article
                  v-for="entry in recentCookedHistoryEntries"
                  :key="entry.id"
                  class="cooking-history-card history-day-entry"
                >
                  <div class="history-entry-photo">
                    <img
                      v-if="getHistoryEntryPhoto(entry)"
                      :src="getHistoryEntryPhoto(entry) ?? undefined"
                      :alt="'Foto von ' + entry.recipe_name"
                      loading="lazy"
                    />
                    <span v-else class="history-entry-photo-placeholder">🍽</span>
                  </div>

                  <div class="cooking-history-card-main">
                    <button
                      type="button"
                      class="history-recipe-link"
                      @click="emit('open-recipe-by-id', entry.recipe_id)"
                    >
                      {{ entry.recipe_name }}
                    </button>
                    <span
                      v-if="formatEntryMealLabel(entry)"
                      class="history-entry-meal-tag"
                    >
                      {{ formatEntryMealLabel(entry) }}
                    </span>
                    <time :datetime="entry.cooked_at" class="tabular-nums">
                      {{ formatCookingHistoryDate(entry.cooked_at) }}
                    </time>
                    <span v-if="entry.cooked_by_member_name">
                      Gekocht von: {{ entry.cooked_by_member_name }}
                    </span>
                  </div>

                  <button
                    type="button"
                    class="history-back-button"
                    @click="emit('open-history-date-from-search', entry.cooked_at)"
                  >
                    Tag ansehen
                  </button>
                </article>
              </div>
            </div>
          </template>

          <div
            v-else
            class="cooking-history-list history-day-list"
          >
            <article
              v-for="entry in historySelectedDayEntries"
              :key="entry.id"
              class="cooking-history-card history-day-entry"
            >
              <div class="history-entry-photo">
                <img
                  v-if="getHistoryEntryPhoto(entry)"
                  :src="getHistoryEntryPhoto(entry) ?? undefined"
                  :alt="'Foto von ' + entry.recipe_name"
                  loading="lazy"
                />

                <span
                  v-else
                  class="history-entry-photo-placeholder"
                >
                  🍽
                </span>
              </div>

              <div class="cooking-history-card-main">
                <button
                  type="button"
                  class="history-recipe-link"
                  @click="emit('open-recipe-by-id', entry.recipe_id)"
                >
                  {{ entry.recipe_name }}
                </button>

                <span
                  class="history-entry-status"
                  :class="entry.completion_type === 'auto_archived' ? 'is-auto' : 'is-cooked'"
                >
                  {{
                    entry.completion_type === 'auto_archived'
                      ? 'Automatisch abgeschlossen – nicht bestätigt'
                      : '✓ Tatsächlich gekocht'
                  }}
                </span>

                <span
                  v-if="formatEntryMealLabel(entry)"
                  class="history-entry-meal-tag"
                >
                  {{ formatEntryMealLabel(entry) }}
                </span>

                <span
                  v-if="entryCategoryLabel(entry)"
                  class="history-entry-meal-tag"
                >
                  {{ entryCategoryLabel(entry) }}
                </span>

                <time :datetime="entry.cooked_at" class="tabular-nums">
                  {{ formatCookingHistoryDate(entry.cooked_at) }}
                </time>

                <span class="tabular-nums">
                  {{
                    entry.servings === null
                      ? 'Portionszahl nicht angegeben'
                      : entry.servings + ' Portionen'
                  }}
                </span>

                <span v-if="entry.cooked_by_member_name">
                  Gekocht von: {{ entry.cooked_by_member_name }}
                </span>

                <p v-if="entry.note && entry.note.trim()" class="history-entry-note">
                  📝 {{ entry.note.trim() }}
                </p>

                <ul
                  v-if="entryNextTimeNotes(entry.id).length > 0"
                  class="history-ntn-list"
                >
                  <li
                    v-for="ntn in entryNextTimeNotes(entry.id)"
                    :key="ntn.id"
                    class="history-ntn-item"
                  >
                    Fürs nächste Mal ({{ ntn.scope === 'personal' ? 'persönlich' : 'Familie' }}): {{ ntn.note_text }}
                  </li>
                </ul>

                <div
                  v-if="entryConsumptions(entry.id).length > 0"
                  class="history-consumption-summary"
                >
                  <span v-if="entryAppliedSummary(entry.id)">
                    🧺 {{ entryAppliedSummary(entry.id) }}
                  </span>
                  <span v-if="entryShortfallCount(entry.id) > 0" class="history-consumption-warn">
                    ⚠ {{ entryShortfallCount(entry.id) }} Zutat(en) mit geringerem Bestand
                  </span>
                  <span v-if="entryRevertedCount(entry.id) > 0" class="history-consumption-reverted">
                    ↺ Vorratsabzug rückgängig gemacht
                  </span>
                </div>
              </div>

              <button
                v-if="historyEditTargetId !== entry.id"
                type="button"
                class="weekly-cooked-undo-button"
                :disabled="cookingHistoryBusy"
                @click="emit('start-edit-entry', entry)"
              >
                Eintrag bearbeiten
              </button>

              <form
                v-if="historyEditTargetId === entry.id"
                class="cooking-history-form cooking-history-edit-form"
                @submit.prevent="emit('save-edit-entry', entry)"
              >
                <label :for="'history-edit-date-' + entry.id">
                  Datum und Uhrzeit
                </label>

                <input
                  :id="'history-edit-date-' + entry.id"
                  :value="historyEditCookedAt"
                  type="datetime-local"
                  required
                  :disabled="cookingHistoryBusy"
                  @input="emit('update:historyEditCookedAt', ($event.target as HTMLInputElement).value)"
                />

                <label :for="'history-edit-servings-' + entry.id">
                  Portionen (optional)
                </label>

                <input
                  :id="'history-edit-servings-' + entry.id"
                  :value="historyEditServings"
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  :disabled="cookingHistoryBusy"
                  @input="emit('update:historyEditServings', ($event.target as HTMLInputElement).value)"
                />

                <label :for="'history-edit-person-' + entry.id">
                  Wer hat gekocht? (optional)
                </label>

                <select
                  :id="'history-edit-person-' + entry.id"
                  :value="historyEditCookedByMemberId"
                  :disabled="cookingHistoryBusy"
                  @change="emit('update:historyEditCookedByMemberId', ($event.target as HTMLSelectElement).value)"
                >
                  <option value="">Keine Person zuordnen</option>

                  <option
                    v-for="member in familyMembers"
                    :key="member.id"
                    :value="member.id"
                  >
                    {{ member.name }}
                  </option>
                </select>

                <label :for="'history-edit-note-' + entry.id">
                  Bemerkung (optional)
                </label>

                <textarea
                  :id="'history-edit-note-' + entry.id"
                  :value="historyEditNote ?? ''"
                  rows="2"
                  maxlength="500"
                  placeholder="z. B. Weniger Salz oder etwas länger im Ofen"
                  :disabled="cookingHistoryBusy"
                  @input="emit('update:historyEditNote', ($event.target as HTMLTextAreaElement).value)"
                />

                <label>Kochfoto (optional)</label>
                <div class="history-photo-editor">
                  <img
                    v-if="historyEditPhotoPreview"
                    class="history-form-photo-preview"
                    :src="historyEditPhotoPreview"
                    alt="Vorschau des Kochfotos"
                  />
                  <div class="history-photo-actions">
                    <button
                      type="button"
                      class="history-back-button"
                      :disabled="cookingHistoryBusy || photoBusy"
                      @click="emit('pick-edit-photo', 'camera')"
                    >
                      Foto aufnehmen
                    </button>
                    <button
                      type="button"
                      class="history-back-button"
                      :disabled="cookingHistoryBusy || photoBusy"
                      @click="emit('pick-edit-photo', 'gallery')"
                    >
                      Aus Galerie wählen
                    </button>
                    <button
                      v-if="historyEditPhotoPreview || (entry.photo_id && !historyEditPhotoChanged)"
                      type="button"
                      class="history-back-button"
                      :disabled="cookingHistoryBusy || photoBusy"
                      @click="emit('clear-edit-photo')"
                    >
                      Foto entfernen
                    </button>
                  </div>
                </div>

                <div class="cooking-history-entry-actions">
                  <button
                    type="submit"
                    class="submit-btn"
                    :disabled="cookingHistoryBusy || photoBusy"
                  >
                    Änderungen speichern
                  </button>

                  <button
                    type="button"
                    class="weekly-cooked-undo-button"
                    :disabled="cookingHistoryBusy || photoBusy"
                    @click="emit('cancel-edit-entry')"
                  >
                    Abbrechen
                  </button>
                </div>
              </form>

              <div
                v-if="entry.planned_item_id === null"
                class="cooking-history-entry-actions"
              >
                <template v-if="historyDeleteTargetId !== entry.id">
                  <button
                    type="button"
                    class="weekly-cooked-undo-button"
                    :disabled="cookingHistoryBusy"
                    @click="emit('update:historyDeleteTargetId', entry.id)"
                  >
                    Eintrag löschen
                  </button>
                </template>

                <div
                  v-else
                  class="cooking-history-delete-confirm"
                >
                  <p>
                    Diesen Historieneintrag wirklich löschen?
                    <template v-if="entryAppliedCount(entry.id) > 0">
                      Abgezogene Vorratsmengen werden automatisch wieder gutgeschrieben.
                    </template>
                  </p>

                  <button
                    type="button"
                    class="weekly-remove-button"
                    :disabled="cookingHistoryBusy"
                    @click="emit('delete-entry', entry)"
                  >
                    Endgültig löschen
                  </button>

                  <button
                    type="button"
                    class="weekly-cooked-undo-button"
                    :disabled="cookingHistoryBusy"
                    @click="emit('update:historyDeleteTargetId', null)"
                  >
                    Abbrechen
                  </button>
                </div>
              </div>

              <p
                v-else
                class="cooking-history-linked-note"
              >
                Mit dem Wochenplan verknüpft.
                Zum Rückgängigmachen bitte den Wochenplan verwenden.
              </p>
            </article>
          </div>
        </section>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import HistoryStatisticsSection from './HistoryStatisticsSection.vue';
import {
  analyzeRecipeCookingConsumption,
  areCookingUnitsCompatible,
} from '../services/cooking-consumption-service';
import {
  DEFAULT_UPGRADED_PANTRY_COOKING_SETTINGS,
  type CookingIngredientDeductionPreview,
  type CookingIngredientMappingOverride,
  type CookingPantryConsumptionRecord,
  type PantryCookingDeductionSettings,
} from '../services/cooking-consumption-types';
import type { CookingHistoryEntry } from '../services/cooking-history-repository';
import type { FamilyMember } from '../services/family-repository';
import type { MealTypeWithSlots } from '../services/meal-config-types';
import type { PantryItem, StorageLocation } from '../services/pantry-repository';
import type { RecipeCategoryRecord } from '../services/recipe-category-types';
import type { Recipe } from '../services/recipe-repository';
import type { RecipeNextTimeNote } from '../services/recipe-next-time-notes-repository';
import {
  buildCategoryLookupMap,
  getRecipeCategoryDisplayLabel,
  getRecipeCategoryDisplaySummary,
  getRecipeCategoryGroupKey,
} from '../services/recipe-categories';
import { formatIngredientQuantity } from '../services/recipe-scaling';

const props = defineProps<{
  historySubTab: 'calendar' | 'stats';
  cookingHistory: ReadonlyArray<CookingHistoryEntry>;
  allKnownRecipes: ReadonlyArray<Recipe>;
  activeMealStructure?: ReadonlyArray<MealTypeWithSlots>;
  recipeCategories?: ReadonlyArray<RecipeCategoryRecord>;
  recipes: ReadonlyArray<Recipe>;
  familyMembers: ReadonlyArray<FamilyMember>;
  consumptionsByEventId?: Record<string, CookingPantryConsumptionRecord[]>;
  nextTimeNotesByEventId?: Record<string, RecipeNextTimeNote[]>;
  pantryItems?: ReadonlyArray<PantryItem>;
  storageLocations?: ReadonlyArray<StorageLocation>;
  pantryCookingSettings?: PantryCookingDeductionSettings;
  manualHistoryDeductPantry?: boolean;
  manualHistoryConfirmEnable?: boolean;
  manualHistoryMappings?: Record<string, CookingIngredientMappingOverride>;
  cookingHistoryLoading: boolean;
  cookingHistoryBusy: boolean;
  cookingHistoryError: string | null;
  cookingHistorySuccess: string | null;
  showManualHistoryForm: boolean;
  manualHistoryRecipeId: string;
  manualHistoryCookedAt: string;
  manualHistoryServings: string;
  manualHistoryCookedByMemberId: string;
  manualHistoryNote?: string;
  manualHistoryPhotoPreview: string | null;
  photoBusy: boolean;
  historySearchQuery: string;
  historySearchResults: ReadonlyArray<CookingHistoryEntry>;
  historyViewLevel: 'month' | 'week' | 'day';
  historyMonthTitle: string;
  historyCalendarWeeks: ReadonlyArray<{
    start: string;
    weekNumber: number;
    days: ReadonlyArray<{
      date: string;
      dayNumber: number;
      inCurrentMonth: boolean;
      entries: ReadonlyArray<CookingHistoryEntry>;
    }>;
  }>;
  historyWeekTitle: string;
  historySelectedWeekDays: ReadonlyArray<{
    date: string;
    dayNumber: number;
    weekday: string;
    entries: ReadonlyArray<CookingHistoryEntry>;
  }>;
  historyDayTitle: string;
  historySelectedDayEntries: ReadonlyArray<CookingHistoryEntry>;
  recentCookedHistoryEntries: ReadonlyArray<CookingHistoryEntry>;
  recipePhotoPreviews: Record<string, string>;
  historyEditTargetId: string | null;
  historyEditCookedAt: string;
  historyEditServings: string;
  historyEditCookedByMemberId: string;
  historyEditNote?: string;
  historyEditPhotoPreview: string | null;
  historyEditPhotoChanged: boolean;
  historyDeleteTargetId: string | null;
  getHistoryEntryPhoto: (entry: CookingHistoryEntry) => string | null;
  formatCookingHistoryDate: (value: string) => string;
}>();

const emit = defineEmits<{
  (e: 'update:historySubTab', value: 'calendar' | 'stats'): void;
  (e: 'update:manualHistoryRecipeId', value: string): void;
  (e: 'update:manualHistoryCookedAt', value: string): void;
  (e: 'update:manualHistoryServings', value: string): void;
  (e: 'update:manualHistoryCookedByMemberId', value: string): void;
  (e: 'update:manualHistoryNote', value: string): void;
  (e: 'update:manualHistoryDeductPantry', value: boolean): void;
  (e: 'update:manualHistoryConfirmEnable', value: boolean): void;
  (e: 'update:manualHistoryMappings', value: Record<string, CookingIngredientMappingOverride>): void;
  (e: 'update:historySearchQuery', value: string): void;
  (e: 'update:historyEditCookedAt', value: string): void;
  (e: 'update:historyEditServings', value: string): void;
  (e: 'update:historyEditCookedByMemberId', value: string): void;
  (e: 'update:historyEditNote', value: string): void;
  (e: 'update:historyDeleteTargetId', value: string | null): void;
  (e: 'open-manual-form'): void;
  (e: 'close-manual-form'): void;
  (e: 'manual-recipe-change'): void;
  (e: 'submit-manual-entry'): void;
  (e: 'pick-manual-photo', source: 'camera' | 'gallery'): void;
  (e: 'clear-manual-photo'): void;
  (e: 'open-recipe-by-id', recipeId: string): void;
  (e: 'open-history-date-from-search', cookedAt: string): void;
  (e: 'change-month', amount: number): void;
  (e: 'change-week', amount: number): void;
  (e: 'change-day', amount: number): void;
  (e: 'open-week', weekStart: string): void;
  (e: 'open-day', date: string): void;
  (e: 'back-to-week'): void;
  (e: 'back-to-month'): void;
  (e: 'go-today'): void;
  (e: 'start-edit-entry', entry: CookingHistoryEntry): void;
  (e: 'save-edit-entry', entry: CookingHistoryEntry): void;
  (e: 'cancel-edit-entry'): void;
  (e: 'pick-edit-photo', source: 'camera' | 'gallery'): void;
  (e: 'clear-edit-photo'): void;
  (e: 'delete-entry', entry: CookingHistoryEntry): void;
}>();

const recipesById = computed(() => {
  const map = new Map<string, Recipe>();
  for (const r of props.allKnownRecipes) {
    map.set(r.id, r);
  }
  return map;
});

const categoriesById = computed(() =>
  buildCategoryLookupMap(props.recipeCategories ?? []),
);

const effectiveSettings = computed<PantryCookingDeductionSettings>(
  () => props.pantryCookingSettings ?? DEFAULT_UPGRADED_PANTRY_COOKING_SETTINGS,
);

const sortedPantryItems = computed(() =>
  [...(props.pantryItems ?? [])].sort((a, b) => a.name.localeCompare(b.name, 'de-DE')),
);

const manualSelectedRecipe = computed<Recipe | null>(
  () => recipesById.value.get(props.manualHistoryRecipeId) ?? null,
);

const manualNeedsFirstConfirm = computed(
  () =>
    Boolean(props.manualHistoryDeductPantry) &&
    !effectiveSettings.value.enabled &&
    effectiveSettings.value.confirmedAt === null,
);

const manualPlanPreview = computed(() => {
  if (!manualSelectedRecipe.value || !props.manualHistoryDeductPantry) return null;
  const parsedServings = Number(props.manualHistoryServings);
  const cookedServings =
    Number.isFinite(parsedServings) && parsedServings >= 1
      ? Math.round(parsedServings)
      : manualSelectedRecipe.value.default_servings || 4;
  const overrides = new Map<string, CookingIngredientMappingOverride>();
  for (const [k, v] of Object.entries(props.manualHistoryMappings ?? {})) {
    overrides.set(k, v);
  }
  return analyzeRecipeCookingConsumption({
    recipe: manualSelectedRecipe.value,
    cookedServings,
    pantryItems: props.pantryItems ?? [],
    locations: props.storageLocations ?? [],
    settings: effectiveSettings.value,
    overrides,
  });
});

function onManualDeductToggle(checked: boolean): void {
  emit('update:manualHistoryDeductPantry', checked);
  if (
    checked &&
    !effectiveSettings.value.enabled &&
    effectiveSettings.value.confirmedAt === null
  ) {
    emit('update:manualHistoryConfirmEnable', true);
  }
}

function getManualMappingValue(item: CookingIngredientDeductionPreview): string {
  const override = props.manualHistoryMappings?.[item.ingredientKey];
  const mode = override?.linkMode ?? item.linkMode;
  const pantryId = override ? override.pantryItemId : item.selectedPantryItemId;
  if (mode === 'none') return 'none';
  if (mode === 'linked' && pantryId) return `item:${pantryId}`;
  return 'auto';
}

function setManualMapping(
  item: CookingIngredientDeductionPreview,
  rawValue: string,
): void {
  const next = { ...(props.manualHistoryMappings ?? {}) };
  if (rawValue === 'auto') {
    delete next[item.ingredientKey];
    emit('update:manualHistoryMappings', next);
    return;
  }
  if (rawValue === 'none') {
    next[item.ingredientKey] = {
      recipeIngredientId: item.recipeIngredientId,
      ingredientName: item.ingredientName,
      pantryItemId: null,
      linkMode: 'none',
      persistToRecipe: false,
    };
    emit('update:manualHistoryMappings', next);
    return;
  }
  if (rawValue.startsWith('item:')) {
    next[item.ingredientKey] = {
      recipeIngredientId: item.recipeIngredientId,
      ingredientName: item.ingredientName,
      pantryItemId: rawValue.slice(5) || null,
      linkMode: 'linked',
      persistToRecipe: true,
    };
    emit('update:manualHistoryMappings', next);
  }
}

function entryNextTimeNotes(eventId: string): RecipeNextTimeNote[] {
  return props.nextTimeNotesByEventId?.[eventId] ?? [];
}

function entryConsumptions(eventId: string): CookingPantryConsumptionRecord[] {
  return props.consumptionsByEventId?.[eventId] ?? [];
}

function entryAppliedCount(eventId: string): number {
  return entryConsumptions(eventId).filter(c => c.status === 'applied').length;
}

function entryShortfallCount(eventId: string): number {
  return entryConsumptions(eventId).filter(
    c => c.status === 'applied' && c.shortfall_quantity > 0,
  ).length;
}

function entryRevertedCount(eventId: string): number {
  return entryConsumptions(eventId).filter(c => c.status === 'reverted').length;
}

function entryAppliedSummary(eventId: string): string {
  const applied = entryConsumptions(eventId).filter(c => c.status === 'applied');
  if (applied.length === 0) return '';
  const list = applied
    .slice(0, 3)
    .map(
      c =>
        `${formatIngredientQuantity(c.deducted_quantity)} ${c.deducted_unit} ${c.pantry_item_name || c.ingredient_name}`.trim(),
    )
    .join(', ');
  const extra = applied.length > 3 ? ` (+${applied.length - 3})` : '';
  return `Vom Vorrat abgezogen: ${list}${extra}`;
}

function entryCategoryLabel(entry: CookingHistoryEntry): string {
  const recipe = recipesById.value.get(entry.recipe_id);
  if (recipe) {
    const summary = getRecipeCategoryDisplaySummary(recipe, categoriesById.value);
    return summary === 'Ohne Kategorie' ? '' : summary;
  }
  if (getRecipeCategoryGroupKey(entry.recipe_category) === 'none') {
    return '';
  }
  return getRecipeCategoryDisplayLabel(entry.recipe_category);
}

function onManualRecipeChange(event: Event): void {
  emit('update:manualHistoryRecipeId', (event.target as HTMLSelectElement).value);
  emit('manual-recipe-change');
}

function formatEntryMealLabel(entry: CookingHistoryEntry): string {
  const mealName = (entry.meal_type_name ?? '').trim();
  const slotName = (entry.meal_slot_name ?? '').trim();
  if (mealName && slotName) return `${mealName} · ${slotName}`;
  return mealName || slotName;
}
</script>

<style scoped>
.cooking-history-view {
  display: grid;
  gap: var(--space-4);
}

.history-main-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.history-main-heading h2 {
  font-size: var(--text-xl);
}

.history-main-heading p {
  margin-top: 4px;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.history-add-button {
  min-height: var(--touch-min);
  padding: 10px 16px;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-sm);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
  font-size: 0.92rem;
  font-weight: 600;
}

.history-add-button:hover {
  background: var(--color-primary-hover);
}

.history-subtabs {
  display: inline-flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding: 4px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-secondary);
  justify-self: start;
}

.history-subtab-btn {
  min-height: 40px;
  padding: 8px 16px;
  border-radius: var(--radius-sm);
  border: 1px solid transparent;
  background: transparent;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.history-subtab-btn:hover {
  color: var(--color-text-primary);
}

.history-subtab-btn.is-active {
  background: var(--color-bg-surface);
  border-color: var(--color-border);
  color: var(--color-primary-text);
  box-shadow: var(--shadow-card);
}

.cooking-history-form-section,
.history-calendar-section {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.cooking-history-form-section > p {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.cooking-history-form {
  display: grid;
  gap: var(--space-2);
}

.cooking-history-form label {
  margin-top: var(--space-1);
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.cooking-history-form input,
.cooking-history-form select {
  width: 100%;
  min-height: var(--touch-min);
  padding: 9px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.history-section-heading,
.history-calendar-toolbar,
.history-day-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.history-day-toolbar {
  display: grid;
  grid-template-columns: var(--touch-min) minmax(0, 1fr) var(--touch-min);
}

.history-section-heading h3,
.history-calendar-toolbar h3,
.history-day-toolbar h3 {
  text-align: center;
  font-size: var(--text-lg);
}

.history-quick-navigation {
  position: static;
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  padding: var(--space-2);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-secondary);
}

.history-quick-navigation .history-back-button {
  min-width: 84px;
  flex: 1 1 auto;
}

.history-month-weekdays,
.history-month-days {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 5px;
}

.history-month-weekdays {
  color: var(--color-text-secondary);
  text-align: center;
  font-size: var(--text-xs);
  font-weight: 700;
}

.history-month-weeks {
  display: grid;
  gap: var(--space-2);
}

.history-month-week {
  min-width: 0;
  padding: var(--space-2);
  border: 1px solid var(--color-border-subtle);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.history-week-open-button {
  display: flex;
  justify-content: space-between;
  width: 100%;
  min-height: 36px;
  margin-bottom: 6px;
  padding: 6px 8px;
  border-radius: var(--radius-xs);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
  font-size: var(--text-xs);
  font-weight: 700;
}

.history-month-day {
  display: flex;
  min-width: 0;
  min-height: 70px;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 5px 2px;
  border-radius: var(--radius-xs);
  color: var(--color-text-primary);
  font-size: var(--text-sm);
}

.history-day-outside-month {
  opacity: 0.35;
}

.history-day-has-meals {
  background: var(--color-primary-soft);
}

.history-month-thumbnails {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 2px;
}

.history-month-thumbnails img,
.history-thumbnail-placeholder {
  width: 26px;
  height: 26px;
  border-radius: 5px;
  object-fit: cover;
}

.history-thumbnail-placeholder {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: var(--color-bg-secondary);
  font-size: 0.85rem;
}

.history-month-day small {
  color: var(--color-primary-text);
  font-size: 0.68rem;
  font-weight: 700;
}

.history-week-days {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: var(--space-2);
}

.history-week-day-card {
  display: flex;
  min-width: 0;
  min-height: 140px;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  padding: 8px 4px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.history-week-day-has-meals {
  border-color: var(--color-primary-border);
  background: var(--color-primary-soft);
}

.history-week-day-name {
  overflow: hidden;
  max-width: 100%;
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  text-overflow: ellipsis;
}

.history-week-thumbnails {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px;
  width: 100%;
}

.history-week-thumbnails img,
.history-week-thumbnails .history-thumbnail-placeholder {
  width: 100%;
  height: 40px;
  object-fit: cover;
}

.history-week-empty {
  color: var(--color-text-muted);
  font-size: 0.74rem;
}

.history-week-day-card small {
  color: var(--color-primary-text);
  font-size: 0.72rem;
  font-weight: 600;
}

.history-day-list {
  display: grid;
  gap: var(--space-3);
}

.cooking-history-card.history-day-entry {
  display: grid;
  grid-template-columns: 112px minmax(0, 1fr);
  align-items: start;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.history-entry-photo {
  width: 112px;
  height: 112px;
  overflow: hidden;
  border-radius: var(--radius-sm);
  background: var(--color-bg-secondary);
}

.history-entry-photo img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.history-entry-photo-placeholder {
  display: flex;
  width: 100%;
  height: 100%;
  align-items: center;
  justify-content: center;
  font-size: 2rem;
}

.cooking-history-card-main {
  display: grid;
  gap: 6px;
  min-width: 0;
}

.cooking-history-card-main time,
.cooking-history-card-main span,
.cooking-history-linked-note {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.history-entry-status {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  font-size: var(--text-xs);
  font-weight: 700;
}

.history-entry-status.is-cooked {
  border: 1px solid var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-primary-text);
}

.history-entry-status.is-auto {
  border: 1px solid var(--color-border);
  background: var(--color-bg-secondary);
  color: var(--color-text-secondary);
}

.history-entry-meal-tag {
  display: inline-flex;
  align-items: center;
  justify-self: start;
  padding: 2px 8px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-xs);
  background: var(--color-bg-elevated);
  color: var(--color-accent-text) !important;
  font-size: var(--text-xs) !important;
  font-weight: 600;
}

.history-day-entry > button,
.history-day-entry > form,
.history-day-entry > .cooking-history-entry-actions,
.history-day-entry > .cooking-history-linked-note {
  grid-column: 1 / -1;
}

.cooking-history-entry-actions,
.cooking-history-delete-confirm {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.cooking-history-delete-confirm p {
  flex-basis: 100%;
  color: var(--color-danger);
  font-size: var(--text-sm);
}

.cooking-history-edit-form {
  margin-top: var(--space-2);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.weekly-cooked-undo-button {
  min-height: 40px;
  padding: 8px 13px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: 0.88rem;
  font-weight: 600;
}

.weekly-remove-button {
  min-height: 40px;
  padding: 8px 13px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger);
  font-size: 0.88rem;
  font-weight: 600;
}

.submit-btn {
  flex: 1 1 200px;
  min-height: var(--touch-min);
  padding: 11px 18px;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-sm);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
  font-weight: 600;
}

.history-search-bar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}

.history-search-input {
  flex: 1 1 240px;
  min-width: 0;
  min-height: var(--touch-min);
  padding: 10px 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.history-recipe-link {
  justify-self: start;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--color-primary-text);
  font-size: 1.05rem;
  font-weight: 700;
  text-align: left;
  text-decoration: underline;
  text-underline-offset: 3px;
  overflow-wrap: anywhere;
}

.history-recipe-link:hover {
  color: var(--color-primary);
}

.history-recent-fallback {
  display: grid;
  gap: var(--space-3);
  margin-top: var(--space-2);
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-border-subtle);
}

.history-recent-fallback h4 {
  color: var(--color-text-primary);
  font-size: var(--text-md);
}

@media (max-width: 600px) {
  .history-calendar-section {
    padding: var(--space-3);
  }

  .history-main-heading {
    align-items: stretch;
  }

  .history-add-button {
    width: 100%;
  }

  .history-subtabs {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    width: 100%;
    justify-self: stretch;
  }

  .history-calendar-toolbar {
    flex-wrap: wrap;
    justify-content: center;
  }

  .history-calendar-toolbar h3 {
    flex: 1 1 140px;
  }

  .history-week-days {
    grid-template-columns: 1fr;
  }

  .history-week-day-card {
    display: grid;
    grid-template-columns: minmax(86px, auto) 28px minmax(0, 1fr) auto;
    gap: var(--space-2);
    min-height: 64px;
    padding: var(--space-2) var(--space-3);
    text-align: left;
  }

  .history-week-thumbnails {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .history-month-day {
    min-height: 58px;
  }

  .history-month-thumbnails img,
  .history-month-thumbnails .history-thumbnail-placeholder {
    width: 21px;
    height: 21px;
  }

  .cooking-history-card.history-day-entry {
    grid-template-columns: 84px minmax(0, 1fr);
    gap: var(--space-3);
    padding: var(--space-3);
  }

  .history-entry-photo {
    width: 84px;
    height: 84px;
  }
}

.history-pantry-box {
  display: grid;
  gap: var(--space-2);
  margin-top: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.history-pantry-toggle {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: 0 !important;
  cursor: pointer;
}

.history-pantry-toggle input {
  width: 18px !important;
  min-height: 18px !important;
  height: 18px;
  accent-color: var(--color-primary);
}

.history-pantry-confirm {
  display: grid;
  gap: 6px;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-accent-border);
  background: var(--color-accent-soft);
  font-size: var(--text-xs);
}

.history-pantry-preview {
  display: grid;
  gap: 6px;
}

.history-pantry-preview-row {
  display: grid;
  gap: 4px;
  padding: 6px 8px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  font-size: var(--text-xs);
}

.history-pantry-preview-top {
  display: flex;
  justify-content: space-between;
  gap: var(--space-2);
}

.history-pantry-warn {
  color: var(--color-warning-text);
  font-size: var(--text-xs);
}

.history-consumption-summary {
  display: grid;
  gap: 2px;
  padding: 6px 8px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  font-size: var(--text-xs);
}

.history-consumption-warn {
  color: var(--color-warning-text) !important;
}

.history-consumption-reverted {
  color: var(--color-text-muted) !important;
  font-style: italic;
}

.history-entry-note {
  margin: 2px 0 0;
  padding: 6px 10px;
  border-left: 3px solid var(--color-primary-border);
  border-radius: 0 var(--radius-xs) var(--radius-xs) 0;
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  line-height: 1.4;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.history-ntn-list {
  list-style: none;
  margin: 4px 0 0;
  padding: 0;
  display: grid;
  gap: 4px;
}

.history-ntn-item {
  padding: 5px 8px;
  border-left: 3px solid var(--color-primary-border);
  border-radius: 0 var(--radius-xs) var(--radius-xs) 0;
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  font-size: var(--text-xs);
  line-height: 1.4;
  overflow-wrap: anywhere;
}
</style>
