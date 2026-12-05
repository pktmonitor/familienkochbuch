<template>
  <div class="app-container">
    <header class="app-header">
      <template v-if="currentView === 'home'">
        <h1>Familienkochbuch</h1>
        <p>Deine Rezeptsammlung</p>
      </template>

      <div v-else class="app-subpage-header">
        <button
          type="button"
          class="app-home-button"
          aria-label="Zurück"
          @click="handleAppBack"
        >
          ←
        </button>
        <h1>
          {{ currentView === 'recipes' ? 'Rezepte' :
             currentView === 'family' ? 'Familie' :
             currentView === 'history' ? 'Kochhistorie' :
             currentView === 'today' ? 'Heute' : 'Wochenplanung' }}
        </h1>
      </div>
    </header>

    <main class="app-main">
      <!-- Ladezustand -->
      <div v-if="loading" class="loading-state">
        <p>Lade Rezepte...</p>
      </div>

      <!-- Fehlerzustand -->
      <div v-else-if="error" class="error-state">
        <p>{{ error }}</p>
        <button @click="retryLoad">Erneut laden</button>
      </div>

      <!-- Hauptmenü -->
      <div v-else-if="currentView === 'home'" class="home-menu">
        <button type="button" class="home-menu-card" @click="openTodayView">
          <span class="home-menu-icon" aria-hidden="true">☀️</span>
          <strong>Heute</strong>
          <small>Die drei Gerichte des heutigen Tages ansehen</small>
        </button>

        <button type="button" class="home-menu-card" @click="openRecipeView">
          <span class="home-menu-icon" aria-hidden="true">🍲</span>
          <strong>Rezepte</strong>
          <small>Deine Rezeptsammlung ansehen und bearbeiten</small>
        </button>

        <button type="button" class="home-menu-card" @click="openFamilyView">
          <span class="home-menu-icon" aria-hidden="true">👨‍👩‍👧‍👦</span>
          <strong>Familie</strong>
          <small>Familienmitglieder und Vorlieben verwalten</small>
        </button>

        <button type="button" class="home-menu-card" @click="openWeeklyPlanView">
          <span class="home-menu-icon" aria-hidden="true">📅</span>
          <strong>Wochenplanung</strong>
          <small>Wochen planen, Gerichte mischen und bearbeiten</small>
        </button>

        <button type="button" class="home-menu-card" @click="openCookingHistoryView">
          <span class="home-menu-icon" aria-hidden="true">📖</span>
          <strong>Kochhistorie</strong>
          <small>Bereits gekochte Gerichte ansehen und eintragen</small>
        </button>
      </div>

      <!-- Einfache Tagesansicht -->
      <div
        v-else-if="currentView === 'today'"
        class="today-view"
      >
        <header class="today-view-heading">
          <h2>{{ todayDateLabel }}</h2>
          <p>Deine Gerichte für heute</p>
        </header>

        <p
          v-if="weeklyLoading"
          class="today-loading"
          role="status"
        >
          Tagesplan wird geladen ...
        </p>

        <p
          v-else-if="weeklyError"
          class="weekly-message weekly-error"
          role="alert"
        >
          {{ weeklyError }}
        </p>

        <section
          v-else-if="todayWeeklyDay"
          class="today-meal-grid"
          aria-label="Die drei Gerichte des heutigen Tages"
        >
          <button
            v-for="slot in weeklySlots"
            :key="slot.value"
            type="button"
            class="today-meal-card"
            :disabled="!getTodayDisplayedPlanItem(slot.value)"
            @click="openTodayPlannedRecipe(slot.value)"
          >
            <div class="today-meal-card-image">
              <img
                v-if="
                  getTodayDisplayedPlanItem(slot.value)?.recipe_id &&
                  recipePhotoPreviews[
                    getTodayDisplayedPlanItem(slot.value)?.recipe_id ?? ''
                  ]
                "
                :src="
                  recipePhotoPreviews[
                    getTodayDisplayedPlanItem(slot.value)?.recipe_id ?? ''
                  ]
                "
                :alt="
                  'Foto von ' +
                  recipeNameForId(
                    getTodayDisplayedPlanItem(slot.value)?.recipe_id ?? ''
                  )
                "
                loading="lazy"
                decoding="async"
              />

              <span
                v-else
                class="today-meal-placeholder"
                aria-hidden="true"
              >
                {{ slot.value === 'soup' ? '🍲' : slot.value === 'main' ? '🍽️' : '🥗' }}
              </span>
            </div>

            <div class="today-meal-card-content">
              <span class="today-meal-category">
                {{ slot.label }}
              </span>

              <strong>
                {{
                  getTodayDisplayedPlanItem(slot.value)
                    ? recipeNameForId(
                        getTodayDisplayedPlanItem(slot.value)?.recipe_id ?? ''
                      )
                    : 'Noch nicht geplant'
                }}
              </strong>
            </div>

            <span
              v-if="getTodayDisplayedPlanItem(slot.value)"
              class="today-meal-arrow"
              aria-hidden="true"
            >
              ›
            </span>
          </button>
        </section>

        <p
          v-else-if="!weeklyLoading"
          class="family-empty-state"
        >
          Für heute ist noch kein Tagesplan vorhanden.
        </p>
      </div>

      <!-- Wochenplanung -->
      <div
        v-else-if="currentView === 'weekly'"
        class="weekly-plan-view"
        @touchstart.passive="handleWeekTouchStart"
        @touchend.passive="handleWeekTouchEnd"
      >
        <div class="weekly-view-heading">
          <div>
            <h2>Wochenplanung</h2>
            <p>
              {{ weeklyRangeLabel }}
              · Kalenderwoche {{ weeklyCalendarWeekNumber }}
            </p>
          </div>
        </div>

        <nav
          v-if="!weeklyLoading && weeklyPlan"
          class="weekly-week-strip"
          aria-label="Wochentage auswählen"
        >
          <button
            v-for="(day, index) in weeklyPlan.days"
            :key="day.id"
            type="button"
            class="weekly-week-day"
            :class="{ 'is-active': index === weeklyWindowOffset }"
            :aria-current="index === weeklyWindowOffset ? 'date' : undefined"
            :aria-label="formatWeeklyDay(day.plan_date)"
            @click="shiftWeeklyWindow(index - weeklyWindowOffset)"
          >
            <span>{{ formatWeeklyDayShort(day.plan_date) }}</span>
            <strong>{{ day.plan_date.slice(8, 10) }}</strong>
          </button>
        </nav>

        <section
          v-if="!weeklyLoading && weeklyPlan"
          class="weekly-shuffle-entry weekly-shuffle-primary-entry"
        >
          <div class="weekly-shuffle-primary-actions">
            <button
              type="button"
              class="weekly-shuffle-start-button"
              :disabled="weeklyBusy || weeklyShuffleBusy || !todayWeeklyDay"
              @click="startWeeklyShuffleForToday"
            >
              🎲 Heutigen Essensplan erstellen
            </button>

            <button
              v-if="weeklyShuffleEnabled"
              type="button"
              class="weekly-shuffle-start-button"
              :disabled="
                weeklyBusy ||
                weeklyShuffleBusy ||
                !hasUnconfirmedWeeklyShuffleDays
              "
              @click="startWeeklyShuffleForWeek"
            >
              🎲 Essenspläne für die Woche vorbereiten
            </button>

            <button
              type="button"
              class="weekly-shuffle-settings-button"
              :disabled="weeklyBusy || weeklyShuffleBusy"
              @click="openShuffleSettings"
            >
              ⚙ Einstellungen
            </button>
          </div>

          <p>
            Heute kannst du deinen Essensplan direkt erstellen.
            Für kommende Tage gibt es jeweils einen eigenen Shuffle-Button.
            Der Wochenmodus lässt sich in den Einstellungen aktivieren.
          </p>
        </section>

        <!-- Separates Fenster für Shuffle-Einstellungen -->
        <div
          v-if="showShuffleSettings"
          class="weekly-settings-overlay"
          @click.self="closeShuffleSettings"
        >
          <section
            class="weekly-settings-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="weekly-settings-title"
          >
            <header class="weekly-settings-heading">
              <h3 id="weekly-settings-title">
                Vorschlagseinstellungen
              </h3>

              <button
                type="button"
                class="history-back-button"
                @click="closeShuffleSettings"
              >
                Schließen
              </button>
            </header>

            <section class="weekly-settings-group">
              <h4>Wer soll berücksichtigt werden?</h4>
              <p>
                Standardmäßig sind alle Familienmitglieder ausgewählt.
              </p>

              <div
                v-if="familyMembers.length"
                class="weekly-settings-member-list"
              >
                <label
                  v-for="member in familyMembers"
                  :key="member.id"
                  class="weekly-settings-member"
                >
                  <input
                    type="checkbox"
                    :checked="
                      shuffleFamilyMemberIdsDraft.includes(member.id)
                    "
                    @change="toggleShuffleMemberDraft(member.id)"
                  />
                  <span>{{ member.name }}</span>
                </label>
              </div>

              <p v-else class="weekly-muted">
                Lege zuerst Familienmitglieder an.
              </p>
            </section>

            <section class="weekly-settings-group">
              <h4>Kürzlich gekochte Gerichte vermeiden</h4>

              <label class="weekly-settings-switch">
                <input
                  v-model="excludeRecentlyCookedDraft"
                  type="checkbox"
                />
                <span>Gerichte aus dem letzten Zeitraum ausschließen</span>
              </label>

              <div
                v-if="excludeRecentlyCookedDraft"
                class="weekly-shuffle-period"
              >
                <label for="weekly-recent-cooked-days-draft">
                  Zeitraum:
                </label>

                <select
                  id="weekly-recent-cooked-days-draft"
                  v-model.number="recentlyCookedDaysDraft"
                >
                  <option :value="3">Letzte 3 Tage</option>
                  <option :value="5">Letzte 5 Tage</option>
                  <option :value="7">Letzte 7 Tage</option>
                  <option :value="10">Letzte 10 Tage</option>
                  <option :value="14">Letzte 14 Tage</option>
                </select>
              </div>
            </section>

            <section class="weekly-settings-section">
              <h4>Shuffle-Modus</h4>

              <label class="weekly-attendee-option">
                <input
                  v-model="weeklyShuffleEnabledDraft"
                  type="checkbox"
                />
                <span>
                  <strong>Wochen-Shuffle aktivieren</strong>
                  <small>
                    Bereitet Vorschläge für heute und kommende Tage vor.
                    Du kannst die Gerichte anschließend Tag für Tag prüfen
                    und übernehmen.
                  </small>
                </span>
              </label>

              <label class="weekly-attendee-option">
                <input
                  v-model="shuffleIgnoreFamilyPreferencesDraft"
                  type="checkbox"
                />
                <span>
                  <strong>Ohne Familienvorlieben mischen</strong>
                  <small>
                    Likes und Dislikes werden ignoriert. Die passenden
                    Rezepte werden zufällig ausgewählt.
                  </small>
                </span>
              </label>
            </section>

            <p
              v-if="shuffleSettingsError"
              class="weekly-message weekly-error"
              role="alert"
            >
              {{ shuffleSettingsError }}
            </p>

            <div class="weekly-settings-actions">
              <button
                type="button"
                class="weekly-cancel-button"
                @click="closeShuffleSettings"
              >
                Abbrechen
              </button>

              <button
                type="button"
                class="weekly-save-button"
                :disabled="!shuffleIgnoreFamilyPreferencesDraft && (familyMembers.length === 0 || shuffleFamilyMemberIdsDraft.length === 0)"
                @click="applyShuffleSettings"
              >
                Einstellungen übernehmen
              </button>
            </div>
          </section>
        </div>

        <p v-if="weeklyLoading" class="weekly-message">
          Wochenplan wird geladen ...
        </p>

        <p v-if="weeklyError" class="weekly-message weekly-error" role="alert">
          {{ weeklyError }}
        </p>

        <p v-if="weeklySuccess" class="weekly-message weekly-success" role="status">
          {{ weeklySuccess }}
        </p>

        <div v-if="!weeklyLoading && weeklyPlan" class="weekly-days-grid">
          <article
            v-for="day in visibleWeeklyDays"
            :key="day.id"
            class="weekly-day-card"
          >
            <header class="weekly-day-heading">
              <h3>{{ formatWeeklyDay(day.plan_date) }}</h3>
              <span>{{ day.plan_date.split('-').reverse().join('.') }}</span>

              <button
                v-if="
                  canShufflePlanDate(day.plan_date) &&
                  day.plan_date !== todayWeeklyDay?.plan_date
                "
                type="button"
                class="weekly-day-shuffle-button"
                :disabled="weeklyBusy || weeklyShuffleBusy"
                @click="startWeeklyShuffle(day)"
              >
                🎲 Essensplan für diesen Tag
              </button>
            </header>

            <section class="weekly-attendees">
              <button
                type="button"
                class="weekly-attendees-toggle"
                :aria-expanded="Boolean(weeklyAttendeesExpanded[day.plan_date])"
                :disabled="weeklyBusy"
                @click="toggleWeeklyAttendees(day.plan_date)"
              >
                <span class="weekly-attendees-toggle-main">
                  <span class="weekly-attendees-icon" aria-hidden="true">👥</span>
                  <span>
                    <strong>Mitessende</strong>
                    <small>
                      {{ day.attendees.length }} von {{ familyMembers.length }} Personen
                    </small>
                  </span>
                </span>
                <span class="weekly-collapse-symbol" aria-hidden="true">
                  {{ weeklyAttendeesExpanded[day.plan_date] ? '−' : '+' }}
                </span>
              </button>

              <div
                v-if="weeklyAttendeesExpanded[day.plan_date]"
                class="weekly-attendee-list"
              >
                <label
                  v-for="member in familyMembers"
                  :key="member.id"
                  class="weekly-attendee-option"
                >
                  <input
                    type="checkbox"
                    :checked="day.attendees.includes(member.id)"
                    :disabled="weeklyBusy"
                    @change="toggleWeeklyAttendee(day, member.id, $event)"
                  />
                  <span>{{ member.name }}</span>
                </label>

                <p v-if="familyMembers.length === 0" class="weekly-muted">
                  Noch keine Familienmitglieder angelegt.
                </p>
              </div>
            </section>



            <p
              v-if="canShufflePlanDate(day.plan_date) && day.shuffleConfirmedProposalKey &&
                !weeklyShuffleSessions[day.plan_date]"
              class="weekly-shuffle-note"
              role="status"
            >
              Für diesen Tag wurde Vorschlag
              {{ day.shuffleConfirmedProposalKey }}
              bereits übernommen. Eine erneute Shuffle-Übernahme ist gesperrt.
            </p>

            <section
              v-if="canShufflePlanDate(day.plan_date) && weeklyShuffleSessions[day.plan_date]"
              class="weekly-shuffle-panel"
              aria-label="Zufallsvorschläge"
            >
              <p class="weekly-shuffle-note">
                Nicht verfügbare Kategorien bleiben beim Übernehmen unverändert.
                Die Portionenzahl entspricht zunächst der Tages-Teilnehmerzahl.
              </p>

              <p
                v-if="canShufflePlanDate(day.plan_date) && weeklyShuffleSessions[day.plan_date]?.confirmedKey"
                class="weekly-shuffle-confirmed-message"
                role="status"
              >
                Dieser Tag wurde bereits mit Vorschlag
                {{ weeklyShuffleSessions[day.plan_date]?.confirmedKey }}
                übernommen. Die Vorschläge bleiben für diesen Tag gesperrt.
              </p>

              <div class="weekly-shuffle-grid">
                <article
                  v-for="proposal in weeklyShuffleSessions[day.plan_date].proposals"
                  :key="proposal.key"
                  class="weekly-shuffle-card"
                  :class="{
                    'weekly-shuffle-card-confirmed':
                      weeklyShuffleSessions[day.plan_date]?.confirmedKey === proposal.key
                  }"
                >
                  <header class="weekly-shuffle-card-heading">
                    <h4>Vorschlag {{ proposal.key }}</h4>
                    <span
                      v-if="canShufflePlanDate(day.plan_date) && weeklyShuffleSessions[day.plan_date]?.confirmedKey === proposal.key"
                      class="weekly-shuffle-accepted-label"
                    >
                      Übernommen
                    </span>
                  </header>

                  <div class="weekly-shuffle-slots">
                    <section
                      v-for="slot in weeklySlots"
                      :key="slot.value"
                      class="weekly-shuffle-slot"
                    >
                      <div class="weekly-shuffle-slot-content">
                        <img
                          v-if="
                            getWeeklyShuffleSlotRecipe(proposal, slot.value) &&
                            recipePhotoPreviews[
                              getWeeklyShuffleSlotRecipe(proposal, slot.value)?.id ?? ''
                            ]
                          "
                          :src="recipePhotoPreviews[
                            getWeeklyShuffleSlotRecipe(proposal, slot.value)?.id ?? ''
                          ]"
                          :alt="'Foto von ' + (
                            getWeeklyShuffleSlotRecipe(proposal, slot.value)?.name ?? ''
                          )"
                          loading="lazy"
                          decoding="async"
                        />
                        <div
                          v-else
                          class="weekly-shuffle-photo-placeholder"
                          aria-hidden="true"
                        >
                          {{ slot.value === 'soup' ? '🍲' : slot.value === 'main' ? '🍽' : '🥗' }}
                        </div>

                        <div class="weekly-shuffle-slot-text">
                          <strong>{{ slot.label }}</strong>
                          <span
                            v-if="getWeeklyShuffleSlotRecipe(proposal, slot.value)"
                          >
                            {{ getWeeklyShuffleSlotRecipe(proposal, slot.value)?.name }}
                          </span>
                          <small
                            v-if="proposal.unavailableReasons[slot.value]"
                          >
                            {{
                              getWeeklyShuffleUnavailableMessage(
                                proposal.unavailableReasons[slot.value]
                              )
                            }}
                          </small>
                        </div>
                      </div>

                      <button
                        type="button"
                        class="weekly-shuffle-remix-button"
                        :disabled="weeklyBusy || weeklyShuffleBusy"
                        @click="
                          reshuffleWeeklyProposalCategory(
                            day.plan_date,
                            proposal.key,
                            slot.value
                          )
                        "
                      >
                        Neu mischen
                      </button>
                    </section>
                  </div>

                  <button
                    type="button"
                    class="weekly-shuffle-accept-button"
                    :disabled="weeklyBusy || weeklyShuffleBusy || !hasWeeklyShuffleCandidates(proposal)"
                    @click="acceptWeeklyShuffleProposal(day, proposal)"
                  >
                    {{
                      weeklyShuffleSessions[day.plan_date]?.confirmedKey === proposal.key
                        ? 'Übernommen'
                        : weeklyShuffleSessions[day.plan_date]?.confirmedKey
                          ? 'Tag bereits übernommen'
                          : 'Diesen Vorschlag übernehmen'
                    }}
                  </button>
                </article>
              </div>
            </section>

            <section class="weekly-meals">
              <article
                v-for="slot in weeklySlots"
                :key="slot.value"
                class="weekly-meal-slot"
              >
                <button
                  type="button"
                  class="weekly-slot-summary"
                  :disabled="weeklyBusy"
                  @click="openWeeklyRecipePicker(day, slot.value)"
                >
                  <template v-if="getWeeklyDisplayedPlanItem(day, slot.value)">
                    <img
                      v-if="recipePhotoPreviews[getWeeklyDisplayedPlanItem(day, slot.value)?.recipe_id ?? '']"
                      class="weekly-slot-photo"
                      :src="recipePhotoPreviews[getWeeklyDisplayedPlanItem(day, slot.value)?.recipe_id ?? '']"
                      :alt="'Foto von ' + recipeNameForId(getWeeklyDisplayedPlanItem(day, slot.value)?.recipe_id ?? '')"
                      loading="lazy"
                      decoding="async"
                    />
                    <div v-else class="weekly-slot-photo-placeholder" aria-hidden="true">
                      🍽
                    </div>

                    <span class="weekly-slot-summary-content">
                      <strong>
                        {{ recipeNameForId(getWeeklyDisplayedPlanItem(day, slot.value)?.recipe_id ?? '') }}
                      </strong>
                      <small>
                        {{ getWeeklyDisplayedPlanItem(day, slot.value)?.servings }} Portionen
                      </small>
                    </span>
                  </template>

                  <template v-else>
                    <span class="weekly-empty-slot-icon" aria-hidden="true">
                      {{ slot.value === 'soup' ? '🍲' : slot.value === 'main' ? '🍽️' : '🥗' }}
                    </span>
                    <span class="weekly-slot-summary-content">
                      <strong>{{ slot.label }}</strong>
                      <small>Antippen und Gericht auswählen</small>
                    </span>
                    <span class="weekly-slot-add-icon" aria-hidden="true">+</span>
                  </template>
                </button>

                <div
                  v-if="getWeeklyDisplayedPlanItem(day, slot.value)"
                  class="weekly-slot-actions weekly-cooked-actions"
                >
                  <template
                    v-if="getWeeklyDisplayedPlanItem(day, slot.value)?.status === 'cooked'"
                  >
                    <span class="weekly-cooked-status" role="status">
                      {{
                        getWeeklyDisplayedPlanItem(day, slot.value)?.completion_type === 'auto_archived'
                          ? 'Automatisch abgeschlossen'
                          : '✓ Gekocht'
                      }}
                    </span>

                    <small
                      v-if="getWeeklyDisplayedPlanItem(day, slot.value)?.completion_type === 'auto_archived'"
                    >
                      Nicht als tatsächlich gekocht bestätigt
                    </small>

                    <button
                      v-if="getWeeklyDisplayedPlanItem(day, slot.value)?.completion_type !== 'auto_archived'"
                      type="button"
                      class="weekly-cooked-undo-button"
                      :disabled="weeklyBusy"
                      @click="undoWeeklyPlanItemCooked(day, slot.value)"
                    >
                      Rückgängig
                    </button>
                  </template>

                  <button
                    v-else
                    type="button"
                    class="weekly-save-button"
                    :disabled="weeklyBusy"
                    @click="markWeeklyPlanItemCooked(day, slot.value)"
                  >
                    Als gekocht markieren
                  </button>
                </div>
              </article>
            </section>
          </article>
        </div>

        <!-- Tagesnavigation steht jetzt unter den Gerichten -->
        <div v-if="!weeklyLoading && weeklyPlan" class="weekly-navigation" role="navigation" aria-label="Tagesnavigation">
          <button
            type="button"
            class="weekly-nav-button"
            :disabled="weeklyWindowOffset === 0"
            aria-label="Vorheriger Tag"
            @click="shiftWeeklyWindow(-1)"
          >
            ‹
          </button>

          <span class="weekly-navigation-label">
            {{ weeklyWindowOffset + 1 }} von 7 Tagen
          </span>

          <button
            type="button"
            class="weekly-nav-button"
            :disabled="weeklyWindowOffset >= 6"
            aria-label="Nächster Tag"
            @click="shiftWeeklyWindow(1)"
          >
            ›
          </button>
        </div>

        <!-- Zweistufiges Auswahl- und Bearbeitungsfenster -->
        <div
          v-if="weeklyRecipePicker"
          class="weekly-picker-overlay"
          @click.self="closeWeeklyRecipePicker"
        >
          <section
            class="weekly-picker-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="weekly-picker-title"
          >
            <header class="weekly-picker-heading">
              <div>
                <h3 id="weekly-picker-title">
                  {{ weeklyPickerSlotLabel }}
                  {{ weeklyRecipePicker.recipeId ? 'einplanen' : 'auswählen' }}
                </h3>
                <p v-if="!weeklyRecipePicker.recipeId">
                  Wähle ein Rezept anhand seines Bildes.
                </p>
                <p v-else>
                  Wähle die Mitesser und passe die Portionszahl an.
                </p>
              </div>
              <button
                type="button"
                class="weekly-picker-close"
                aria-label="Fenster schließen"
                @click="closeWeeklyRecipePicker"
              >
                ×
              </button>
            </header>

            <div
              v-if="!weeklyRecipePicker.recipeId"
              class="weekly-recipe-picker-grid"
            >
              <button
                v-for="recipe in weeklyPickerRecipes"
                :key="recipe.id"
                type="button"
                class="weekly-recipe-choice"
                @click="chooseWeeklyRecipe(recipe)"
              >
                <img
                  v-if="recipePhotoPreviews[recipe.id]"
                  :src="recipePhotoPreviews[recipe.id]"
                  :alt="'Foto von ' + recipe.name"
                  loading="lazy"
                  decoding="async"
                />
                <span v-else class="weekly-picker-photo-placeholder" aria-hidden="true">
                  🍽
                </span>
                <strong>{{ recipe.name }}</strong>
              </button>
            </div>

            <p
              v-if="!weeklyRecipePicker.recipeId && weeklyPickerRecipes.length === 0"
              class="weekly-picker-empty"
            >
              In dieser Kategorie gibt es noch keine Rezepte.
              Lege zuerst passende Rezepte in deiner Rezeptsammlung an.
            </p>

            <div
              v-else-if="weeklyPickerDay && weeklyPickerSelectedRecipe"
              class="weekly-picker-edit"
            >
              <div class="weekly-picker-selected-recipe">
                <img
                  v-if="recipePhotoPreviews[weeklyPickerSelectedRecipe.id]"
                  :src="recipePhotoPreviews[weeklyPickerSelectedRecipe.id]"
                  :alt="'Foto von ' + weeklyPickerSelectedRecipe.name"
                  decoding="async"
                />
                <span v-else class="weekly-picker-photo-placeholder" aria-hidden="true">
                  🍽
                </span>
                <strong>{{ weeklyPickerSelectedRecipe.name }}</strong>
              </div>

              <button
                type="button"
                class="weekly-change-recipe-button"
                :disabled="weeklyBusy"
                @click="showWeeklyRecipeChoices"
              >
                Anderes Gericht auswählen
              </button>

              <h4>Wer isst dieses Gericht?</h4>

              <div
                v-if="familyMembers.length"
                class="weekly-item-attendees"
              >
                <label
                  v-for="member in familyMembers"
                  :key="member.id"
                  class="weekly-attendee-option"
                >
                  <input
                    type="checkbox"
                    :checked="weeklyItemAttendeeIds(weeklyPickerDay, weeklyRecipePicker.slot).includes(member.id)"
                    :disabled="weeklyBusy"
                    @change="toggleWeeklyItemAttendee(weeklyPickerDay, weeklyRecipePicker.slot, member.id, $event)"
                  />
                  <span>{{ member.name }}</span>
                </label>
              </div>

              <p v-else class="weekly-muted">
                Lege zuerst Familienmitglieder an.
              </p>

              <label
                class="weekly-field-label"
                :for="'weekly-servings-' + weeklyPickerDay.plan_date + '-' + weeklyRecipePicker.slot"
              >
                Portionen
              </label>

              <input
                :id="'weekly-servings-' + weeklyPickerDay.plan_date + '-' + weeklyRecipePicker.slot"
                type="number"
                min="1"
                max="100"
                step="1"
                :value="weeklyServingsValue(weeklyPickerDay, weeklyRecipePicker.slot)"
                :disabled="weeklyBusy"
                @input="setWeeklyServings(weeklyPickerDay.plan_date, weeklyRecipePicker.slot, $event)"
              />

              <p class="weekly-serving-hint">
                Anzahl der ausgewählten Personen als Vorschlag; manuell änderbar.
              </p>

              <p v-if="weeklyError" class="weekly-message weekly-error" role="alert">
                {{ weeklyError }}
              </p>

              <div class="weekly-slot-actions">
                <button
                  type="button"
                  class="weekly-save-button"
                  :disabled="weeklyBusy
                    || weeklyItemAttendeeIds(weeklyPickerDay, weeklyRecipePicker.slot).length === 0"
                  @click="saveWeeklyPlanItem(weeklyPickerDay, weeklyRecipePicker.slot)"
                >
                  Speichern
                </button>

                <button
                  v-if="getWeeklyPlanItem(weeklyPickerDay, weeklyRecipePicker.slot)"
                  type="button"
                  class="weekly-remove-button"
                  :disabled="weeklyBusy"
                  @click="removeWeeklyPlanItem(weeklyPickerDay, weeklyRecipePicker.slot)"
                >
                  Entfernen
                </button>

                <button
                  type="button"
                  class="weekly-cancel-button"
                  :disabled="weeklyBusy"
                  @click="closeWeeklyRecipePicker"
                >
                  Abbrechen
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>

      <!-- Kochhistorie: Monat -> Woche -> Tag -->
      <div v-else-if="currentView === 'history'" class="cooking-history-view">

        <div class="history-main-heading">
          <div>
            <h2>Kochhistorie</h2>
            <p>Tatsächlich gekochte und automatisch abgeschlossene Gerichte im Überblick.</p>
          </div>

          <button
            type="button"
            class="history-add-button"
            @click="openManualHistoryForm"
          >
            + Nachträglich eintragen
          </button>
        </div>

        <p v-if="cookingHistoryError" class="weekly-message weekly-error" role="alert">
          {{ cookingHistoryError }}
        </p>

        <p v-if="cookingHistorySuccess" class="weekly-message weekly-success" role="status">
          {{ cookingHistorySuccess }}
        </p>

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
              @click="closeManualHistoryForm"
            >
              Schließen
            </button>
          </div>

          <p>Erfasse hier ein Gericht, das nicht im Wochenplan stand.</p>

          <form
            class="cooking-history-form"
            @submit.prevent="addManualCookingHistoryEntry"
          >
            <label for="history-recipe">Rezept</label>

            <select
              id="history-recipe"
              v-model="manualHistoryRecipeId"
              required
              :disabled="cookingHistoryBusy || recipes.length === 0"
              @change="updateManualHistoryRecipe"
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
              v-model="manualHistoryCookedAt"
              type="datetime-local"
              required
              :disabled="cookingHistoryBusy"
            />

            <label for="history-servings">Portionen (optional)</label>

            <input
              id="history-servings"
              v-model="manualHistoryServings"
              type="number"
              min="1"
              max="100"
              step="1"
              placeholder="Nicht angegeben"
              :disabled="cookingHistoryBusy"
            />

            <label for="history-cooked-by">
              Wer hat gekocht? (optional)
            </label>

            <select
              id="history-cooked-by"
              v-model="manualHistoryCookedByMemberId"
              :disabled="cookingHistoryBusy"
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

            <div class="cooking-history-entry-actions">
              <button
                type="submit"
                class="submit-btn"
                :disabled="cookingHistoryBusy || !manualHistoryRecipeId"
              >
                Kochereignis speichern
              </button>

              <button
                type="button"
                class="history-back-button"
                :disabled="cookingHistoryBusy"
                @click="closeManualHistoryForm"
              >
                Abbrechen
              </button>
            </div>
          </form>
        </section>

        <p v-if="cookingHistoryLoading" class="family-empty-state">
          Kochhistorie wird geladen ...
        </p>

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
                @click="changeHistoryMonth(-1)"
              >
                ‹
              </button>

              <h3>{{ historyMonthTitle }}</h3>

              <button
                type="button"
                class="weekly-nav-button"
                aria-label="Nächster Monat"
                @click="changeHistoryMonth(1)"
              >
                ›
              </button>

              <button
                type="button"
                class="history-back-button"
                @click="goHistoryToday"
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
                  @click="openHistoryWeek(week.start)"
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
                    @click="openHistoryDay(day.date)"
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
                @click="backHistoryToMonth"
              >
                ← Monat
              </button>

              <button
                type="button"
                class="weekly-nav-button"
                aria-label="Vorherige Woche"
                @click="changeHistoryWeek(-1)"
              >
                ‹
              </button>

              <h3>{{ historyWeekTitle }}</h3>

              <button
                type="button"
                class="weekly-nav-button"
                aria-label="Nächste Woche"
                @click="changeHistoryWeek(1)"
              >
                ›
              </button>

              <button
                type="button"
                class="history-back-button"
                @click="goHistoryToday"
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
                @click="openHistoryDay(day.date)"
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
                @click="changeHistoryDay(-1)"
              >
                ‹
              </button>

              <h3>{{ historyDayTitle }}</h3>

              <button
                type="button"
                class="weekly-nav-button"
                aria-label="Nächster Tag"
                @click="changeHistoryDay(1)"
              >
                ›
              </button>
            </div>

            <nav class="history-quick-navigation" aria-label="Zeitraum auswählen">
              <button
                type="button"
                class="history-back-button"
                @click="goHistoryToday"
              >
                Heute
              </button>

              <button
                type="button"
                class="history-back-button"
                @click="backHistoryToWeek"
              >
                Woche
              </button>

              <button
                type="button"
                class="history-back-button"
                @click="backHistoryToMonth"
              >
                Monat
              </button>
            </nav>

            <div
              v-if="historySelectedDayEntries.length === 0"
              class="family-empty-state"
            >
              An diesem Tag sind keine Kochereignisse gespeichert.
            </div>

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
                    v-if="recipePhotoPreviews[entry.recipe_id]"
                    :src="recipePhotoPreviews[entry.recipe_id]"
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
                  <strong>{{ entry.recipe_name }}</strong>

                  <span v-if="entry.completion_type === 'auto_archived'">
                    Automatisch abgeschlossen – nicht als gekocht bestätigt
                  </span>
                  <span v-else>
                    Tatsächlich gekocht
                  </span>

                  <time :datetime="entry.cooked_at">
                    {{ formatCookingHistoryDate(entry.cooked_at) }}
                  </time>

                  <span>
                    {{
                      entry.servings === null
                        ? 'Portionszahl nicht angegeben'
                        : entry.servings + ' Portionen'
                    }}
                  </span>

                  <span v-if="entry.cooked_by_member_name">
                    Gekocht von: {{ entry.cooked_by_member_name }}
                  </span>
                </div>

                <button
                  v-if="historyEditTargetId !== entry.id"
                  type="button"
                  class="weekly-cooked-undo-button"
                  :disabled="cookingHistoryBusy"
                  @click="startEditCookingHistoryEntry(entry)"
                >
                  Eintrag bearbeiten
                </button>

                <form
                  v-if="historyEditTargetId === entry.id"
                  class="cooking-history-form cooking-history-edit-form"
                  @submit.prevent="saveCookingHistoryEntry(entry)"
                >
                  <label :for="'history-edit-date-' + entry.id">
                    Datum und Uhrzeit
                  </label>

                  <input
                    :id="'history-edit-date-' + entry.id"
                    v-model="historyEditCookedAt"
                    type="datetime-local"
                    required
                    :disabled="cookingHistoryBusy"
                  />

                  <label :for="'history-edit-servings-' + entry.id">
                    Portionen (optional)
                  </label>

                  <input
                    :id="'history-edit-servings-' + entry.id"
                    v-model="historyEditServings"
                    type="number"
                    min="1"
                    max="100"
                    step="1"
                    :disabled="cookingHistoryBusy"
                  />

                  <label :for="'history-edit-person-' + entry.id">
                    Wer hat gekocht? (optional)
                  </label>

                  <select
                    :id="'history-edit-person-' + entry.id"
                    v-model="historyEditCookedByMemberId"
                    :disabled="cookingHistoryBusy"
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

                  <div class="cooking-history-entry-actions">
                    <button
                      type="submit"
                      class="submit-btn"
                      :disabled="cookingHistoryBusy"
                    >
                      Änderungen speichern
                    </button>

                    <button
                      type="button"
                      class="weekly-cooked-undo-button"
                      :disabled="cookingHistoryBusy"
                      @click="cancelEditCookingHistoryEntry"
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
                      @click="historyDeleteTargetId = entry.id"
                    >
                      Eintrag löschen
                    </button>
                  </template>

                  <div
                    v-else
                    class="cooking-history-delete-confirm"
                  >
                    <p>Diesen Historieneintrag wirklich löschen?</p>

                    <button
                      type="button"
                      class="weekly-remove-button"
                      :disabled="cookingHistoryBusy"
                      @click="deleteCookingHistoryEntry(entry)"
                    >
                      Endgültig löschen
                    </button>

                    <button
                      type="button"
                      class="weekly-cooked-undo-button"
                      :disabled="cookingHistoryBusy"
                      @click="historyDeleteTargetId = null"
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
      </div>

      <!-- Familienverwaltung -->
      <div v-else-if="currentView === 'family'" class="family-view">
        <div class="family-view-heading">
          <h2>Familienmitglieder</h2>
          <p>Verwalte die Personen deiner Familie.</p>
        </div>

        <p v-if="familyError" class="family-message family-error" role="alert">
          {{ familyError }}
        </p>
        <p v-if="familySuccess" class="family-message family-success" role="status">
          {{ familySuccess }}
        </p>

        <form class="family-add-form" @submit.prevent="addFamilyMember">
          <label for="new-family-member-name">Neues Familienmitglied</label>
          <div class="family-form-row">
            <input
              id="new-family-member-name"
              v-model="newFamilyMemberName"
              type="text"
              autocomplete="off"
              required
              placeholder="Name eingeben"
              :disabled="familyBusy"
            />
            <button type="submit" :disabled="familyBusy || !newFamilyMemberName.trim()">
              Hinzufügen
            </button>
          </div>
        </form>

        <div v-if="familyLoading" class="family-empty-state">
          Familienmitglieder werden geladen ...
        </div>

        <div
          v-else-if="familyMembers.length === 0"
          class="family-empty-state"
        >
          <p>Noch keine Familienmitglieder angelegt.</p>
          <p>Füge oben die erste Person hinzu.</p>
        </div>

        <div v-else class="family-member-list">
          <article
            v-for="member in familyMembers"
            :key="member.id"
            class="family-member-card"
          >
            <form
              v-if="editingFamilyMemberId === member.id"
              class="family-edit-form"
              @submit.prevent="saveFamilyMemberEdit"
            >
              <label :for="'family-member-edit-' + member.id">Name bearbeiten</label>
              <input
                :id="'family-member-edit-' + member.id"
                v-model="editingFamilyMemberName"
                type="text"
                required
                :disabled="familyBusy"
              />
              <div class="family-member-actions">
                <button type="submit" :disabled="familyBusy || !editingFamilyMemberName.trim()">
                  Speichern
                </button>
                <button
                  type="button"
                  class="family-secondary-btn"
                  :disabled="familyBusy"
                  @click="cancelFamilyEdit"
                >
                  Abbrechen
                </button>
              </div>
            </form>

            <template v-else>
              <div class="family-member-info">
                <h3>{{ member.name }}</h3>
              </div>
              <div class="family-member-actions">
                <button
                  type="button"
                  class="family-secondary-btn"
                  :disabled="familyBusy"
                  @click="startFamilyEdit(member)"
                >
                  Umbenennen
                </button>
                <button
                  type="button"
                  class="family-delete-btn"
                  :disabled="familyBusy"
                  @click="requestFamilyMemberDelete(member.id)"
                >
                  Löschen
                </button>
              </div>
            </template>

            <div
              v-if="familyMemberToDelete === member.id"
              class="family-delete-confirm"
            >
              <p>
                Familienmitglied „{{ member.name }}“ wirklich löschen?
                Die gespeicherten Rezeptvorlieben dieser Person werden ebenfalls entfernt.
              </p>
              <div class="family-member-actions">
                <button
                  type="button"
                  class="family-delete-btn"
                  :disabled="familyBusy"
                  @click="confirmFamilyMemberDelete(member)"
                >
                  Ja, löschen
                </button>
                <button
                  type="button"
                  class="family-secondary-btn"
                  :disabled="familyBusy"
                  @click="cancelFamilyMemberDelete"
                >
                  Abbrechen
                </button>
              </div>
            </div>
          </article>
        </div>
      </div>

      <!-- Rezeptübersicht -->
      <div v-else class="recipe-list">
        <!-- Suchfeld und Filter -->
        <div class="controls recipe-filter-controls">
          <div class="recipe-search-row">
            <input
              type="text"
              v-model="searchQuery"
              placeholder="Rezepte suchen..."
              class="search-input"
            />

            <button
              type="button"
              class="filter-toggle-btn"
              :aria-expanded="showFilterPanel"
              @click="showFilterPanel = !showFilterPanel"
            >
              Filter
              <span v-if="activeFilterCount">({{ activeFilterCount }})</span>
              <span aria-hidden="true">{{ showFilterPanel ? '▴' : '▾' }}</span>
            </button>

            <button type="button" class="create-btn" @click="openCreateForm">
              + Rezept erstellen
            </button>
          </div>

          <!-- Aktive Filter können einzeln entfernt werden. -->
          <div v-if="hasActiveRecipeFilters" class="active-filter-chips">
            <button
              v-if="searchQuery.trim()"
              type="button"
              class="filter-chip"
              @click="searchQuery = ''"
            >
              Suche: {{ searchQuery }} <span aria-hidden="true">×</span>
            </button>

            <button
              v-if="selectedCategoryFilter"
              type="button"
              class="filter-chip"
              @click="selectedCategoryFilter = ''"
            >
              {{ categoryFilterLabel(selectedCategoryFilter) }}
              <span aria-hidden="true">×</span>
            </button>

            <button
              v-for="member in selectedFamilyMembers"
              :key="member.id"
              type="button"
              class="filter-chip"
              @click="removeSelectedFamilyMember(member.id)"
            >
              Familie: {{ member.name }} <span aria-hidden="true">×</span>
            </button>

            <button
              v-for="ingredient in selectedIngredientFilters"
              :key="ingredient"
              type="button"
              class="filter-chip"
              @click="removeSelectedIngredient(ingredient)"
            >
              {{ ingredient }} <span aria-hidden="true">×</span>
            </button>

            <button
              v-if="showFavoritesOnly"
              type="button"
              class="filter-chip"
              @click="showFavoritesOnly = false"
            >
              Favoriten <span aria-hidden="true">×</span>
            </button>

            <button
              type="button"
              class="filter-clear-all"
              @click="resetRecipeFilters"
            >
              Alle löschen
            </button>
          </div>

          <!-- Der Filterbereich klappt erst nach Klick auf Filter auf. -->
          <div v-if="showFilterPanel" class="filter-panel">
            <fieldset class="filter-family-fieldset">
              <legend>Familienmitglieder</legend>
              <p class="filter-help">
                Rezepte mit mindestens einer Ablehnung werden ausgeblendet.
                Die übrigen werden nach positiven Vorlieben sortiert.
              </p>

              <div v-if="familyMembers.length > 0" class="filter-family-options">
                <label
                  v-for="member in familyMembers"
                  :key="member.id"
                  class="filter-family-option"
                >
                  <input
                    type="checkbox"
                    :value="member.id"
                    v-model="selectedFamilyMemberIds"
                    @change="handleFamilyFilterChange"
                  />
                  <span>{{ member.name }}</span>
                </label>
              </div>

              <p v-else-if="familyLoading" class="filter-help">
                Familienmitglieder werden geladen ...
              </p>
              <p v-else class="filter-help">
                Noch keine Familienmitglieder angelegt.
              </p>

              <p v-if="familyFilterLoading" class="filter-help">
                Familienvorlieben werden aktualisiert ...
              </p>
              <p v-if="familyFilterError" class="family-filter-error" role="alert">
                {{ familyFilterError }}
              </p>
            </fieldset>

            <div class="filter-panel-section">
              <label for="recipe-category-filter">Kategorie</label>
              <select
                id="recipe-category-filter"
                v-model="selectedCategoryFilter"
                class="filter-select"
              >
                <option value="">Alle Kategorien</option>
                <option value="main">Ana Yemek</option>
                <option value="soups">Çorba / Başlangıç</option>
                <option value="sides">Yan Yemek</option>
                <option value="none">Kategorisiz</option>
                <option value="other">Diğer Tarifler</option>
              </select>
            </div>

            <div class="filter-panel-section">
              <button
                type="button"
                class="filter-favorites-btn"
                :aria-pressed="showFavoritesOnly"
                @click="showFavoritesOnly = !showFavoritesOnly"
              >
                {{ showFavoritesOnly ? '⭐ Favoriten aktiv' : '☆ Nur Favoriten anzeigen' }}
              </button>
            </div>

            <fieldset class="filter-ingredient-fieldset">
              <legend>Zutaten auswählen</legend>
              <p class="filter-help">
                Mehrere Zutaten möglich. Rezepte mit mehr Treffern stehen weiter oben.
              </p>

              <div
                v-if="ingredientFilterOptions.length > 0"
                class="filter-ingredient-options"
              >
                <label
                  v-for="ingredient in ingredientFilterOptions"
                  :key="ingredient"
                  class="filter-ingredient-option"
                >
                  <input
                    type="checkbox"
                    :value="ingredient"
                    v-model="selectedIngredientFilters"
                  />
                  <span>{{ ingredient }}</span>
                </label>
              </div>

              <p v-else class="filter-help">
                Noch keine Zutaten in den Rezepten vorhanden.
              </p>
            </fieldset>

            <div class="filter-panel-footer">
              <button
                type="button"
                class="filter-clear-all"
                @click="resetRecipeFilters"
              >
                Alle Filter zurücksetzen
              </button>
              <button
                type="button"
                class="filter-close-btn"
                @click="showFilterPanel = false"
              >
                Schließen
              </button>
            </div>
          </div>
        </div>

        <!-- Leere Ansicht -->
        <div v-if="filteredRecipes.length === 0" class="empty-state">
          <p>
            {{ selectedFamilyMemberIds.length > 0
              ? 'Keine Rezepte passen zu den ausgewählten Familienmitgliedern.'
              : 'Keine Rezepte vorhanden' }}
          </p>
          <button type="button" class="create-btn" @click="openCreateForm">
            Rezept erstellen
          </button>
        </div>

        <!-- Rezeptliste -->
        <div v-else class="recipe-category-sections">
          <section
            v-for="group in recipeCategoryGroups"
            :key="group.key"
            class="recipe-category-section"
          >
            <h2 class="recipe-category-heading">{{ group.title }}</h2>

            <div class="recipes-grid">
              <div
                v-for="recipe in group.recipes"
                :key="recipe.id"
                class="recipe-card"
                @click="openRecipe(recipe)"
              >
                <div class="recipe-card-photo">
                  <img
                    v-if="recipePhotoPreviews[recipe.id]"
                    :src="recipePhotoPreviews[recipe.id]"
                    :alt="'Foto von ' + recipe.name"
                    loading="lazy"
                    decoding="async"
                  />
                  <div
                    v-else
                    class="recipe-card-photo-placeholder"
                    aria-hidden="true"
                  >
                    🍽️
                  </div>
                </div>

                <div class="recipe-card-content">
                  <div class="recipe-header">
                    <h3>{{ recipe.name }}</h3>
                    <span v-if="recipe.is_favorite" class="favorite-badge">⭐</span>
                  </div>

                  <span
                    v-if="selectedFamilyMemberIds.length > 0"
                    class="recipe-family-match-count"
                    :aria-label="familyPreferenceCountForRecipe(recipe.id) + ' von ' + selectedFamilyMemberIds.length + ' ausgewählten Personen mögen dieses Rezept'"
                  >
                    {{ familyPreferenceCountForRecipe(recipe.id) }}/{{ selectedFamilyMemberIds.length }}
                  </span>

                  <span
                    v-if="selectedIngredientFilters.length > 0"
                    class="recipe-ingredient-match-count"
                    :aria-label="ingredientMatchCountForRecipe(recipe.id) + ' von ' + selectedIngredientFilters.length + ' ausgewählten Zutaten passen'"
                  >
                    {{ ingredientMatchCountForRecipe(recipe.id) }}/{{ selectedIngredientFilters.length }}
                  </span>

                  <div class="recipe-card-meta">
                    <span
                      v-if="categoryLabelForCard(recipe.category)"
                      class="recipe-card-category"
                    >
                      {{ categoryLabelForCard(recipe.category) }}
                    </span>

                    <span
                      v-if="(recipe.preparation_minutes || 0) + (recipe.cooking_minutes || 0) > 0"
                      class="recipe-card-time"
                    >
                      ⏱ {{ (recipe.preparation_minutes || 0) + (recipe.cooking_minutes || 0) }} Min.
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        </div>
      </div>
    </main>

    <!-- Detailansicht Modal -->
    <div v-if="selectedRecipe" class="modal-overlay full-screen-page-overlay" @click="closeDetail">
      <div class="modal-content full-screen-page" @click.stop>
        <button class="close-btn fullscreen-close-btn" aria-label="Schließen" @click="closeDetail">&times;</button>

        <div class="detail-header">
          <h2>{{ selectedRecipe.name }}</h2>
          <span v-if="selectedRecipe.is_favorite" class="favorite-badge">⭐ Favorit</span>
        </div>

        <div v-if="selectedRecipe.main_photo_id" class="detail-photo">
          <img
            v-if="selectedRecipePhotoPreview"
            :src="selectedRecipePhotoPreview"
            :alt="'Foto für ' + selectedRecipe.name"
          />
          <p v-else class="photo-placeholder">
            Das gespeicherte Foto kann gerade nicht angezeigt werden.
          </p>
        </div>

        <p v-if="photoError" class="photo-error" role="alert">
          {{ photoError }}
        </p>

        <p v-if="selectedRecipe.description" class="description">{{ selectedRecipe.description }}</p>

        <p
          class="last-cooked-date"
          :class="{ 'last-cooked-date-empty': !selectedRecipeLastCookedAt }"
        >
          {{
            selectedRecipeLastCookedAt
              ? 'Zuletzt gekocht: ' + formatLastCookedDate(selectedRecipeLastCookedAt)
              : 'Noch nicht gekocht'
          }}
        </p>

        <div class="detail-meta">
          <span v-if="selectedRecipe.default_servings">🍽️ {{ effectiveTargetServings }} Portionen</span>
          <span v-if="selectedRecipe.preparation_minutes">⏱️ {{ selectedRecipe.preparation_minutes }} min Vorbereiten</span>
          <span v-if="selectedRecipe.cooking_minutes">🔥 {{ selectedRecipe.cooking_minutes }} min Kochen</span>
        </div>

        <section class="servings-adjuster">
          <div class="servings-adjuster-heading">
            <strong>Zutaten für</strong>
            <span>Original: {{ originalServings }} Portionen</span>
          </div>

          <div class="servings-slider-row">
            <input
              id="target-servings"
              type="range"
              min="1"
              :max="servingsSliderMax"
              step="1"
              :value="effectiveTargetServings"
              aria-label="Gewünschte Personenzahl"
              @input="setTargetServingsFromSlider"
            />
            <output>{{ effectiveTargetServings }} Personen</output>
            <button
              type="button"
              class="servings-settings-btn"
              aria-label="Regler-Einstellungen"
              @click="toggleServingsLimitEditor"
            >⚙</button>
          </div>

          <div v-if="showServingsLimitEditor" class="servings-limit-editor">
            <label for="detail-servings-limit">
              Regler-Maximum (5 bis 20 Personen)
            </label>
            <input
              id="detail-servings-limit"
              type="number"
              min="5"
              max="20"
              step="1"
              v-model.number="servingsLimitInput"
            />
            <button type="button" @click="applyServingsSliderLimit">
              Übernehmen
            </button>
          </div>

          <p
            v-if="effectiveTargetServings !== originalServings"
            class="servings-save-note"
          >
            Die Mengen werden zunächst nur für die Anzeige berechnet. Mit „Als neuen Rezeptstandard speichern“ kannst du die neue Portionszahl und die angepassten Mengen dauerhaft übernehmen.
          </p>

          <button
            v-if="effectiveTargetServings !== originalServings"
            type="button"
            class="servings-save-button"
            :disabled="servingsSaveBusy"
            @click="saveScaledServingsAsDefault"
          >
            {{ servingsSaveBusy
              ? 'Wird gespeichert ...'
              : 'Als neuen Rezeptstandard speichern' }}
          </button>

          <p
            v-if="servingsSaveError"
            class="servings-save-error"
            role="alert"
          >
            {{ servingsSaveError }}
          </p>

          <button
            v-if="effectiveTargetServings !== originalServings"
            type="button"
            class="servings-reset"
            :disabled="servingsSaveBusy"
            @click="resetTargetServings"
          >
            Originalportionen wiederherstellen
          </button>
        </section>

        <!-- Zutaten -->
        <section class="detail-section">
          <h3>Zutaten</h3>
          <ul v-if="selectedRecipe.ingredients && selectedRecipe.ingredients.length > 0">
            <li v-for="(ingredient, index) in scaledIngredients" :key="index">
              <span v-if="ingredient.displayQuantity !== null">
                {{ ingredient.displayQuantity }}
              </span>
              {{ ingredient.name }}
              <span v-if="ingredient.unit">{{ ingredient.unit }}</span>
            </li>
          </ul>
          <p v-else class="empty-list">Keine Zutaten angegeben</p>
        </section>

        <!-- Arbeitsschritte -->
        <section class="detail-section">
          <h3>Ablauf</h3>
          <ol v-if="selectedRecipe.steps && selectedRecipe.steps.length > 0">
            <li v-for="(step, index) in selectedRecipe.steps" :key="index">{{ step }}</li>
          </ol>
          <p v-else class="empty-list">Keine Schritte angegeben</p>
        </section>

        <div class="favorite-toggle">
          <button type="button" @click="openEditForm(selectedRecipe)">
            Rezept bearbeiten
          </button>
        </div>

        <!-- Favoriten-Toggle -->
        <div class="favorite-toggle">
          <button @click="toggleFavorite(selectedRecipe.id)">
            {{ selectedRecipe.is_favorite ? 'Aus Favoriten entfernen' : 'Als Favorit markieren' }}
          </button>
        </div>

        <!-- Löschen -->
        <div class="delete-section">
          <button @click="confirmDelete(selectedRecipe.id)" class="delete-btn">
            Rezept archivieren
          </button>
        </div>
      </div>
    </div>

    <!-- Löschbestätigung über der Rezeptdetailansicht -->
    <div
      v-if="showDeleteConfirm"
      class="modal-overlay delete-confirm-overlay"
      @click.self="cancelDelete"
    >
      <div
        class="modal-content delete-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-recipe-title"
        @click.stop
      >
        <h2 id="delete-recipe-title">Rezept archivieren?</h2>

        <p>
          Das Rezept wird aus der aktiven Sammlung ausgeblendet.
          Frühere Wochenplaneinträge, Kochhistorie, Fotos, Zutaten
          und Zubereitungsschritte bleiben erhalten.
        </p>

        <p v-if="deleteError" class="delete-error-message" role="alert">
          {{ deleteError }}
        </p>

        <div class="confirm-buttons">
          <button
            type="button"
            class="cancel-btn"
            :disabled="deleteBusy"
            @click="cancelDelete"
          >
            Abbrechen
          </button>

          <button
            type="button"
            class="confirm-btn"
            :disabled="deleteBusy"
            @click="deleteRecipe"
          >
            {{ deleteBusy ? 'Wird archiviert ...' : 'Archivieren' }}
          </button>
        </div>
      </div>
    </div>

    <!-- Erstellen Modal -->
    <div v-if="showCreateForm" class="modal-overlay full-screen-page-overlay" @click="cancelCreate">
      <div class="modal-content create-modal full-screen-page" @click.stop>
        <button
          type="button"
          class="close-btn fullscreen-close-btn"
          aria-label="Schließen"
          @click="cancelCreate"
        >&times;</button>

        <h2>Neues Rezept erstellen</h2>

        <form @submit.prevent="createRecipe" class="create-form">

<div class="form-group">
            <label for="name">Name *</label>
            <input id="name" v-model="newRecipe.name" required placeholder="Rezeptname" />
          </div>

<!-- Rezeptfoto -->
          <section class="form-section photo-form-section">
            <h3>Rezeptfoto (optional)</h3>
            <div class="photo-actions">
              <button type="button" @click="captureNewPhoto" :disabled="photoBusy">
                Foto aufnehmen
              </button>
              <button type="button" @click="selectNewPhoto" :disabled="photoBusy">
                Aus Galerie wählen
              </button>
            </div>
            <img
              v-if="newRecipePhotoPreview"
              class="form-photo-preview"
              :src="newRecipePhotoPreview"
              alt="Vorschau des neuen Rezeptfotos"
            />
            <button
              v-if="newRecipePhotoPreview"
              type="button"
              class="remove-btn"
              @click="removeNewPhoto"
              :disabled="photoBusy"
            >
              Foto entfernen
            </button>
            <p v-if="photoBusy" class="photo-status">Foto wird verarbeitet ...</p>
            <p v-if="photoError" class="photo-error" role="alert">{{ photoError }}</p>
          </section>

          <div class="form-group">
            <label for="category">Kategorie</label>
            <select id="category" v-model="newRecipe.category">
              <option value="">Kategorisiz</option>
              <option
                v-for="category in recipeCategories"
                :key="category"
                :value="category"
              >
                {{ category }}
              </option>
            </select>
          </div>

          <div class="form-group servings-picker-group">
            <label for="new-servings-range">Rezeptstandard (Personen)</label>
            <div class="servings-slider-row">
              <input
                id="new-servings-range"
                type="range"
                min="1"
                :max="servingsSliderMax"
                step="1"
                v-model.number="newRecipe.default_servings"
              />
              <output>{{ newRecipe.default_servings }} Personen</output>
              <button
                type="button"
                class="servings-settings-btn"
                aria-label="Regler-Einstellungen"
                @click="toggleServingsLimitEditor"
              >⚙</button>
            </div>
            <div v-if="showServingsLimitEditor" class="servings-limit-editor">
              <label for="new-servings-limit">
                Regler-Maximum (5 bis 20 Personen)
              </label>
              <input
                id="new-servings-limit"
                type="number"
                min="5"
                max="20"
                step="1"
                v-model.number="servingsLimitInput"
              />
              <button type="button" @click="applyServingsSliderLimit">
                Übernehmen
              </button>
            </div>
          </div>

<div class="form-group">
            <label for="description">Beschreibung</label>
            <textarea id="description" v-model="newRecipe.description" rows="3" placeholder="Kurze Beschreibung (optional)"></textarea>
          </div>

<div class="form-row">
            <div class="form-group">
              <label for="prepTime">Vorbereitungszeit (min)</label>
              <input id="prepTime" type="number" v-model.number="newRecipe.preparation_minutes" min="0" placeholder="15" />
            </div>

            <div class="form-group">
              <label for="cookTime">Kochzeit (min)</label>
              <input id="cookTime" type="number" v-model.number="newRecipe.cooking_minutes" min="0" placeholder="30" />
            </div>
          </div>

                    <!-- Familienvorlieben -->
          <section class="recipe-preferences-editor">
            <h3>Familienvorlieben</h3>
            <p>Wie steht jedes Familienmitglied zu diesem Rezept?</p>

            <div v-if="familyMembers.length">
              <div
                v-for="member in familyMembers"
                :key="member.id"
                class="recipe-preference-person"
              >
                <strong>{{ member.name }}</strong>

                <div class="recipe-preference-choices">
                  <button
                    type="button"
                    :class="{
                      'preference-active preference-likes':
                        newRecipePreferenceValues[member.id] === 'likes'
                    }"
                    :aria-pressed="
                      newRecipePreferenceValues[member.id] === 'likes'
                    "
                    @click="setNewRecipePreference(member.id, 'likes')"
                  >
                    ♥ Mag ich
                  </button>

                  <button
                    type="button"
                    :class="{
                      'preference-active preference-neutral':
                        !newRecipePreferenceValues[member.id]
                    }"
                    :aria-pressed="!newRecipePreferenceValues[member.id]"
                    @click="setNewRecipePreference(member.id, null)"
                  >
                    Neutral
                  </button>

                  <button
                    type="button"
                    :class="{
                      'preference-active preference-dislikes':
                        newRecipePreferenceValues[member.id] === 'dislikes'
                    }"
                    :aria-pressed="
                      newRecipePreferenceValues[member.id] === 'dislikes'
                    "
                    @click="setNewRecipePreference(member.id, 'dislikes')"
                  >
                    ✕ Mag ich nicht
                  </button>
                </div>
              </div>
            </div>

            <p v-else class="recipe-preference-empty">
              Noch keine Familienmitglieder angelegt.
            </p>
          </section>

<!-- Zutaten -->
          <section class="form-section">
            <h3>Zutaten (optional)</h3>
            <div v-for="(ingredient, index) in newRecipe.ingredients" :key="index" class="ingredient-row">
              <input
                type="number"
                v-model.number="ingredient.quantity"
                placeholder="Menge (optional)"
                class="ingredient-quantity"
              />
              <input
                type="text"
                v-model="ingredient.name"
                placeholder="Zutat"

                class="ingredient-name"
              />
              <input
                type="text"
                v-model="ingredient.unit"
                placeholder="Einheit (z.B. g, ml)"
                class="ingredient-unit"
              />
              <button type="button" @click="removeIngredient(index)" class="remove-btn">×</button>
            </div>
            <button type="button" @click="addIngredient" class="add-ingredient-btn">+ Zutat hinzufügen</button>
          </section>

          <!-- Arbeitsschritte -->
          <section class="form-section">
            <h3>Ablauf (optional)</h3>
            <div v-for="(step, index) in newRecipe.steps" :key="index" class="step-row">
              <textarea
                v-model="step.instruction"
                rows="2"
                placeholder="Schrittbeschreibung"

                class="step-instruction"
              ></textarea>
              <button type="button" @click="removeStep(index)" class="remove-btn">×</button>
            </div>
            <button type="button" @click="addStep" class="add-step-btn">+ Schritt hinzufügen</button>
          </section>

          <div class="form-actions">
            <button type="button" @click="cancelCreate" class="cancel-btn">Abbrechen</button>
            <button type="submit" class="submit-btn">Rezept speichern</button>
          </div>
        </form>
      </div>
    </div>

    <!-- Bearbeiten Modal -->
    <div v-if="showEditForm && editingRecipe" class="modal-overlay full-screen-page-overlay" @click="cancelEdit">
      <div class="modal-content edit-modal full-screen-page" @click.stop>
        <button
          type="button"
          class="close-btn fullscreen-close-btn"
          aria-label="Schließen"
          @click="cancelEdit"
        >&times;</button>

        <h2>{{ editingRecipe?.name }} bearbeiten</h2>

        <form @submit.prevent="updateRecipe" class="edit-form">
          <div class="form-group">
            <label for="edit-name">Name *</label>
            <input id="edit-name" v-model="editingRecipe.name" required />
          </div>

          <div class="form-group">
            <label for="edit-description">Beschreibung</label>
            <textarea id="edit-description" v-model="editingRecipe.description" rows="3"></textarea>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label for="edit-category">Kategori</label>
              <select id="edit-category" v-model="editingRecipe.category">
              <option value="">Kategorisiz</option>
              <option
                v-if="editingRecipe.category && !isRecipeCategory(editingRecipe.category)"
                :value="editingRecipe.category"
              >
                {{ editingRecipe.category }} (eski kategori)
              </option>
              <option
                v-for="category in recipeCategories"
                :key="category"
                :value="category"
              >
                {{ category }}
              </option>
            </select>
            </div>

            <div class="form-group">
              <label for="edit-servings">Portionen</label>
              <input id="edit-servings" type="number" v-model.number="editingRecipe.default_servings" min="1" />
            </div>
          </div>

          <div class="form-row">
            <div class="form-group">
              <label for="edit-prepTime">Vorbereitungszeit (min)</label>
              <input id="edit-prepTime" type="number" v-model.number="editingRecipe.preparation_minutes" min="0" />
            </div>

            <div class="form-group">
              <label for="edit-cookTime">Kochzeit (min)</label>
              <input id="edit-cookTime" type="number" v-model.number="editingRecipe.cooking_minutes" min="0" />
            </div>
          </div>

          <!-- Rezeptfoto -->
          <section class="form-section photo-form-section">
            <h3>Rezeptfoto (optional)</h3>
            <div class="photo-actions">
              <button type="button" @click="captureEditPhoto" :disabled="photoBusy">
                Foto aufnehmen
              </button>
              <button type="button" @click="selectEditPhoto" :disabled="photoBusy">
                Aus Galerie wählen
              </button>
            </div>
            <img
              v-if="editingPhotoPreview"
              class="form-photo-preview"
              :src="editingPhotoPreview"
              alt="Vorschau des bearbeiteten Rezeptfotos"
            />
            <p
              v-else-if="editingRecipe.main_photo_id && !editingPhotoChanged"
              class="photo-placeholder"
            >
              Das gespeicherte Foto ist gerade nicht als Vorschau verfügbar.
            </p>
            <button
              v-if="editingPhotoPreview || editingRecipe.main_photo_id"
              type="button"
              class="remove-btn"
              @click="removeEditPhoto"
              :disabled="photoBusy"
            >
              Foto entfernen
            </button>
            <p v-if="photoBusy" class="photo-status">Foto wird verarbeitet ...</p>
            <p v-if="photoError" class="photo-error" role="alert">{{ photoError }}</p>
          </section>

                    <!-- Familienvorlieben -->
          <section class="recipe-preferences-editor">
            <h3>Familienvorlieben</h3>
            <p>Tippe auf eine Auswahl, um sie jederzeit zu ändern.</p>

            <div v-if="familyMembers.length">
              <div
                v-for="member in familyMembers"
                :key="member.id"
                class="recipe-preference-person"
              >
                <strong>{{ member.name }}</strong>

                <div class="recipe-preference-choices">
                  <button
                    type="button"
                    :class="{
                      'preference-active preference-likes':
                        editingRecipePreferenceValues[member.id] === 'likes'
                    }"
                    :aria-pressed="
                      editingRecipePreferenceValues[member.id] === 'likes'
                    "
                    @click="setEditingRecipePreference(member.id, 'likes')"
                  >
                    ♥ Mag ich
                  </button>

                  <button
                    type="button"
                    :class="{
                      'preference-active preference-neutral':
                        !editingRecipePreferenceValues[member.id]
                    }"
                    :aria-pressed="
                      !editingRecipePreferenceValues[member.id]
                    "
                    @click="setEditingRecipePreference(member.id, null)"
                  >
                    Neutral
                  </button>

                  <button
                    type="button"
                    :class="{
                      'preference-active preference-dislikes':
                        editingRecipePreferenceValues[member.id] === 'dislikes'
                    }"
                    :aria-pressed="
                      editingRecipePreferenceValues[member.id] === 'dislikes'
                    "
                    @click="setEditingRecipePreference(member.id, 'dislikes')"
                  >
                    ✕ Mag ich nicht
                  </button>
                </div>
              </div>
            </div>

            <p v-else class="recipe-preference-empty">
              Noch keine Familienmitglieder angelegt.
            </p>
          </section>

<!-- Zutaten -->
          <section class="form-section">
            <h3>Zutaten (optional)</h3>
            <div v-for="(ingredient, index) in editingRecipe.ingredients" :key="index" class="ingredient-row">
              <input
                type="number"
                v-model.number="ingredient.quantity"
                placeholder="Menge (optional)"
                class="ingredient-quantity"
              />
              <input
                type="text"
                v-model="ingredient.name"
                placeholder="Zutat"

                class="ingredient-name"
              />
              <input
                type="text"
                v-model="ingredient.unit"
                placeholder="Einheit (z.B. g, ml)"
                class="ingredient-unit"
              />
              <button type="button" @click="removeIngredient(index)" class="remove-btn">×</button>
            </div>
            <button type="button" @click="addIngredient" class="add-ingredient-btn">+ Zutat hinzufügen</button>
          </section>

          <!-- Arbeitsschritte -->
          <section class="form-section">
            <h3>Ablauf (optional)</h3>
            <div v-for="(step, index) in editingRecipe.steps" :key="index" class="step-row">
              <textarea
                v-model="step.instruction"
                rows="2"
                placeholder="Schrittbeschreibung"

                class="step-instruction"
              ></textarea>
              <button type="button" @click="removeStep(index)" class="remove-btn">×</button>
            </div>
            <button type="button" @click="addStep" class="add-step-btn">+ Schritt hinzufügen</button>
          </section>

          <div class="form-actions">
            <button type="button" @click="cancelEdit" class="cancel-btn">Abbrechen</button>
            <button type="submit" class="submit-btn">Änderungen speichern</button>
          </div>
        </form>
      </div>
    </div>

  </div>
</template>

<script lang="ts">
import {
  getRecipeCategoryGroupKey,
  RECIPE_CATEGORY_OPTIONS,
} from './services/recipe-categories';

import { defineComponent, ref, computed, onMounted, onUnmounted } from 'vue';
import { App, type RestoredListenerEvent } from '@capacitor/app';
import {
  RecipeRepository,
  type Recipe,
  type RecipeDraft as RepositoryRecipeDraft,
} from './services/recipe-repository';
import { RecipePhotoService } from './services/recipe-photo-service';
import {
  getIngredientMatchCounts,
  sortRecipesByIngredientMatches,
  getFamilyPreferenceMatchCounts,
  sortRecipesByFamilyPreferences
} from './services/recipe-filtering';
import { scaleIngredientQuantity, formatIngredientQuantity, createScaledRecipeDraft } from './services/recipe-scaling';
import { MediaRepository } from './services/media-repository';
import type { StoredMediaAsset } from './services/media-vault';
import {
  FamilyRepository,
  type FamilyMember,
  type MemberRecipePreference,
} from './services/family-repository';
import {
  WeeklyPlanRepository,
  type WeeklyPlan,
  type WeeklyPlanDay,
  type PlanSlot,
  type PlannedMenuItemInput,
} from './services/weekly-plan-repository';
import {
  CookingHistoryRepository,
  type CookingHistoryEntry,
} from './services/cooking-history-repository';
import {
  createShuffleProposals,
  reshuffleProposalCategory,
  getShuffleUnavailableMessage,
  type ShuffleProposal,
  type ShuffleCategory,
  type ShuffleProposalKey,
  type ShuffleUnavailableReason,
} from './services/shuffle-service';


interface WeeklyShuffleSession {
  proposals: ShuffleProposal<Recipe>[];
  familyMemberIds: string[];
  preferences: MemberRecipePreference[];
  recentlyCookedRecipeIds: string[];
  confirmedKey: ShuffleProposalKey | null;
}

export default defineComponent({
  name: 'App',

  setup() {
    const repository = new RecipeRepository();
    const photoService = new RecipePhotoService();
    const mediaRepository = new MediaRepository();
    const familyRepository = new FamilyRepository();

    const recipeCategories = RECIPE_CATEGORY_OPTIONS;

    // State
    const recipes = ref<Recipe[]>([]);
    const archivedRecipes = ref<Recipe[]>([]);
    const loading = ref(true);
    const error = ref<string | null>(null);
    const searchQuery = ref('');
    const selectedCategoryFilter = ref('');
    const selectedIngredientFilters = ref<string[]>([]);
    const showFilterPanel = ref(false);
    const recipeIngredientIndex = ref<
      { recipeId: string; name: string }[]
    >([]);
    const showFavoritesOnly = ref(false);

    // Familienfilter in der Rezeptübersicht
    const selectedFamilyMemberIds = ref<string[]>([]);
    const familyPreferenceRows = ref<
      { member_id: string; recipe_id: string; preference: 'likes' | 'dislikes' }[]
    >([]);
    const familyFilterLoading = ref(false);
    const familyFilterError = ref<string | null>(null);
    let familyFilterRequestId = 0;
    const selectedRecipe = ref<Recipe | null>(null);
    const latestCookedAtByRecipe = ref<Map<string, string>>(new Map());
    const showDeleteConfirm = ref(false);
    const recipeToDelete = ref<string | null>(null);
    const deleteBusy = ref(false);
    const deleteError = ref<string | null>(null);
    const showCreateForm = ref(false);
    const showEditForm = ref(false);
    const editingRecipe = ref<EditingRecipeDraft | null>(null);

    // Familienvorlieben direkt beim Erstellen und Bearbeiten.
    type RecipePreferenceChoice = 'likes' | 'dislikes' | null;

    const newRecipePreferenceValues = ref<
      Record<string, RecipePreferenceChoice>
    >({});

    const editingRecipePreferenceValues = ref<
      Record<string, RecipePreferenceChoice>
    >({});

    // Familienverwaltung
    const currentView = ref<'home' | 'recipes' | 'family' | 'weekly' | 'today' | 'history'>('home');
    const familyMembers = ref<FamilyMember[]>([]);
    const familyLoading = ref(false);
    const familyBusy = ref(false);
    const familyError = ref<string | null>(null);
    const familySuccess = ref<string | null>(null);
    const newFamilyMemberName = ref('');
    const editingFamilyMemberId = ref<string | null>(null);
    const editingFamilyMemberName = ref('');
    const familyMemberToDelete = ref<string | null>(null);

    // Wochenplan – die Daten werden ausschließlich über das Repository gespeichert.
    const weeklyRepository = new WeeklyPlanRepository();
    const cookingHistoryRepository = new CookingHistoryRepository();

    const getCurrentLocalDateIso = (): string => {
      const date = new Date();
      return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
      ].join('-');
    };

    const getCurrentMondayIso = (): string => {
      const date = new Date();
      date.setHours(12, 0, 0, 0);
      date.setDate(date.getDate() - ((date.getDay() + 6) % 7));

      return [
        date.getFullYear(),
        String(date.getMonth() + 1).padStart(2, '0'),
        String(date.getDate()).padStart(2, '0'),
      ].join('-');
    };

    const weeklyWeekStartDate = ref(getCurrentMondayIso());
    const weeklyWindowOffset = ref(0);
    const weeklyPlan = ref<WeeklyPlan | null>(null);
    const weeklyLoading = ref(false);
    const weeklyBusy = ref(false);
    const weeklyError = ref<string | null>(null);
    const weeklySuccess = ref<string | null>(null);

    // Kochhistorie und manuelle Erfassung.
    const cookingHistory = ref<CookingHistoryEntry[]>([]);
    const cookingHistoryLoading = ref(false);
    const cookingHistoryBusy = ref(false);
    const cookingHistoryError = ref<string | null>(null);
    const cookingHistorySuccess = ref<string | null>(null);
    const historyDeleteTargetId = ref<string | null>(null);
    const historyEditTargetId = ref<string | null>(null);
    const historyEditCookedAt = ref('');
    const historyEditServings = ref('');
    const historyEditCookedByMemberId = ref('');
    const manualHistoryRecipeId = ref('');
    const manualHistoryCookedAt = ref(`${getCurrentLocalDateIso()}T12:00`);
    const manualHistoryServings = ref('');
    const manualHistoryCookedByMemberId = ref('');

    // Kochhistorie: Monats-, Wochen- und Tagesansicht.
    const historyViewLevel = ref<'month' | 'week' | 'day'>('month');
    const historyCalendarMonth = ref(getCurrentLocalDateIso().slice(0, 7));
    const selectedHistoryWeekStart = ref<string | null>(null);
    const selectedHistoryDate = ref<string | null>(null);
    const showManualHistoryForm = ref(false);

    const parseHistoryDate = (value: string): Date => {
      const [year, month, day] = value.split('-').map(Number);
      return new Date(year, month - 1, day, 12, 0, 0);
    };

    const historyDateToIso = (date: Date): string => [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');

    const addHistoryDays = (dateIso: string, days: number): string => {
      const date = parseHistoryDate(dateIso);
      date.setDate(date.getDate() + days);
      return historyDateToIso(date);
    };

    const getHistoryWeekStart = (dateIso: string): string => {
      const date = parseHistoryDate(dateIso);
      date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
      return historyDateToIso(date);
    };

    const getHistoryIsoWeekNumber = (dateIso: string): number => {
      const date = parseHistoryDate(dateIso);
      date.setDate(date.getDate() + 3 - ((date.getDay() + 6) % 7));

      const firstThursday = new Date(date.getFullYear(), 0, 4, 12);
      firstThursday.setDate(
        firstThursday.getDate() +
        3 - ((firstThursday.getDay() + 6) % 7),
      );

      return 1 + Math.round(
        (date.getTime() - firstThursday.getTime()) / 604800000,
      );
    };

    const getHistoryDateKey = (value: string): string => {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return '';
      return historyDateToIso(date);
    };

    const historyEntriesByDate = computed(() => {
      const grouped = new Map<string, CookingHistoryEntry[]>();

      for (const entry of cookingHistory.value) {
        const dateKey = getHistoryDateKey(entry.cooked_at);
        if (!dateKey) continue;

        const entries = grouped.get(dateKey) ?? [];
        entries.push(entry);
        grouped.set(dateKey, entries);
      }

      return grouped;
    });

    const historyCalendarWeeks = computed(() => {
      const [year, month] = historyCalendarMonth.value.split('-').map(Number);
      const firstDay = new Date(year, month - 1, 1, 12);
      const cursor = new Date(firstDay);
      cursor.setDate(cursor.getDate() - ((cursor.getDay() + 6) % 7));

      const lastDay = new Date(year, month, 0, 12);

      const weeks: Array<{
        start: string;
        weekNumber: number;
        days: Array<{
          date: string;
          dayNumber: number;
          inCurrentMonth: boolean;
          entries: CookingHistoryEntry[];
        }>;
      }> = [];

      while (cursor <= lastDay) {
        const start = historyDateToIso(cursor);
        const days = [];

        for (let offset = 0; offset < 7; offset += 1) {
          const date = new Date(cursor);
          date.setDate(date.getDate() + offset);
          const dateIso = historyDateToIso(date);

          days.push({
            date: dateIso,
            dayNumber: date.getDate(),
            inCurrentMonth: date.getMonth() === month - 1,
            entries: historyEntriesByDate.value.get(dateIso) ?? [],
          });
        }

        weeks.push({
          start,
          weekNumber: getHistoryIsoWeekNumber(start),
          days,
        });

        cursor.setDate(cursor.getDate() + 7);
      }

      return weeks;
    });

    const historySelectedWeekDays = computed(() => {
      const start = selectedHistoryWeekStart.value;
      if (!start) return [];

      return Array.from({ length: 7 }, (_, offset) => {
        const date = addHistoryDays(start, offset);
        return {
          date,
          dayNumber: parseHistoryDate(date).getDate(),
          weekday: new Intl.DateTimeFormat('de-DE', {
            weekday: 'long',
          }).format(parseHistoryDate(date)),
          entries: historyEntriesByDate.value.get(date) ?? [],
        };
      });
    });

    const historySelectedDayEntries = computed(() => {
      const date = selectedHistoryDate.value;
      return date ? historyEntriesByDate.value.get(date) ?? [] : [];
    });

    const historyMonthTitle = computed(() =>
      new Intl.DateTimeFormat('de-DE', {
        month: 'long',
        year: 'numeric',
      }).format(parseHistoryDate(`${historyCalendarMonth.value}-01`))
    );

    const historyWeekTitle = computed(() => {
      const start = selectedHistoryWeekStart.value;
      if (!start) return '';

      const end = addHistoryDays(start, 6);
      const formatter = new Intl.DateTimeFormat('de-DE', {
        day: '2-digit',
        month: 'short',
      });

      return `${formatter.format(parseHistoryDate(start))} – ` +
        `${formatter.format(parseHistoryDate(end))}`;
    });

    const historyDayTitle = computed(() => {
      const date = selectedHistoryDate.value;
      if (!date) return '';

      return new Intl.DateTimeFormat('de-DE', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      }).format(parseHistoryDate(date));
    });

    // Shuffle-Vorschläge bleiben bis zur Bestätigung ausschließlich im UI.
    const weeklyShuffleSessions = ref<
      Record<string, WeeklyShuffleSession>
    >({});
    const weeklyShuffleBusy = ref(false);
    const excludeRecentlyCooked = ref(false);
    const recentlyCookedDays = ref(7);

    // Einstellungen werden zunächst im Fenster bearbeitet.
    const showShuffleSettings = ref(false);

    const readShuffleBooleanSetting = (key: string): boolean => {
      try {
        return window.localStorage.getItem(key) === 'true';
      } catch {
        return false;
      }
    };

    const weeklyShuffleEnabled = ref(
      readShuffleBooleanSetting('familienkochbuch.weekly-shuffle-enabled'),
    );
    const weeklyShuffleEnabledDraft = ref(false);

    const shuffleIgnoreFamilyPreferences = ref(
      readShuffleBooleanSetting('familienkochbuch.shuffle-ignore-preferences'),
    );
    const shuffleIgnoreFamilyPreferencesDraft = ref(false);
    const shuffleFamilyMemberIds = ref<string[]>([]);
    const shuffleFamilyMemberIdsDraft = ref<string[]>([]);
    const excludeRecentlyCookedDraft = ref(false);
    const recentlyCookedDaysDraft = ref(7);
    const shuffleSettingsError = ref<string | null>(null);

    const weeklyRecipeSelections = ref<Record<string, string>>({});
    const weeklyServingsDraft = ref<Record<string, number>>({});
    const weeklyExpandedSlots = ref<Record<string, boolean>>({});
    const weeklyAttendeesExpanded = ref<Record<string, boolean>>({});
    const weeklyItemAttendeesDraft = ref<Record<string, string[]>>({});
    const weeklyRecipePicker = ref<{
      planDate: string;
      slot: PlanSlot;
      recipeId: string | null;
    } | null>(null);

    const weeklySlots: { value: PlanSlot; label: string }[] = [
      { value: 'soup', label: 'Suppe' },
      { value: 'main', label: 'Hauptgericht' },
      { value: 'side', label: 'Beilage' },
    ];

    let weeklyTouchStartX: number | null = null;

    const selectedRecipePhotoPreview = ref<string | null>(null);

    // Temporärer UI-Zustand, keine Änderung an gespeicherten Rezeptdaten.
    const targetServingsInput = ref<string>('4');
    const servingsSaveBusy = ref(false);
    const servingsSaveError = ref<string | null>(null);

    const servingsSliderMax = ref<number>(5);
    const servingsLimitInput = ref<number>(5);
    const showServingsLimitEditor = ref(false);

    // Kleine Vorschaubilder für die Rezeptübersicht.
    const recipePhotoPreviews = ref<Record<string, string>>({});
    let recipePhotoPreviewLoadId = 0;

    const newRecipePhotoAsset = ref<StoredMediaAsset | null>(null);
    const newRecipePhotoPreview = ref<string | null>(null);

    const editingPhotoAsset = ref<StoredMediaAsset | null>(null);
    const editingPhotoPreview = ref<string | null>(null);
    const editingPhotoChanged = ref(false);

    const photoBusy = ref(false);
    const photoError = ref<string | null>(null);

    type PendingPhotoRestore =
      | { mode: 'create'; createdAt: number }
      | { mode: 'edit'; recipeId: string; createdAt: number };

    const PHOTO_RESTORE_CONTEXT_KEY =
      'familienkochbuch.pending-photo-restore.v1';

    const clearPendingPhotoRestore = (): void => {
      try {
        window.localStorage.removeItem(PHOTO_RESTORE_CONTEXT_KEY);
      } catch {
        // Ein fehlender Speichereintrag darf die Fotoverarbeitung nicht blockieren.
      }
    };

    const readPendingPhotoRestore = (): PendingPhotoRestore | null => {
      let raw: string | null;

      try {
        raw = window.localStorage.getItem(PHOTO_RESTORE_CONTEXT_KEY);
      } catch {
        return null;
      }

      if (!raw) return null;

      try {
        const value = JSON.parse(raw) as {
          mode?: unknown;
          recipeId?: unknown;
          createdAt?: unknown;
        };

        if (
          typeof value.createdAt !== 'number' ||
          !Number.isFinite(value.createdAt)
        ) {
          clearPendingPhotoRestore();
          return null;
        }

        const age = Date.now() - value.createdAt;
        if (age < 0 || age > 15 * 60 * 1000) {
          clearPendingPhotoRestore();
          return null;
        }

        if (value.mode === 'create') {
          return { mode: 'create', createdAt: value.createdAt };
        }

        if (
          value.mode === 'edit' &&
          typeof value.recipeId === 'string' &&
          value.recipeId.trim().length > 0
        ) {
          return {
            mode: 'edit',
            recipeId: value.recipeId,
            createdAt: value.createdAt
          };
        }
      } catch {
        // Ungültige gespeicherte Daten werden verworfen.
      }

      clearPendingPhotoRestore();
      return null;
    };

    // RecipeDraft Typ für Formular
    interface IngredientDraft {
      name: string;
      quantity: number | null;
      unit: string;
    }

    interface StepDraft {
      instruction: string;
    }

    interface RecipeDraft {
      name: string;
      description: string;
      category: string;
      default_servings: number;
      preparation_minutes: number;
      cooking_minutes: number;
      ingredients: IngredientDraft[];
      steps: StepDraft[];
    }

    interface EditingRecipeDraft extends RecipeDraft {
      id: string;
      main_photo_id: string | null;
    }

    const toRepositoryDraft = (form: RecipeDraft): RepositoryRecipeDraft => ({
      name: form.name.trim(),
      description: form.description,
      category: form.category,
      default_servings: form.default_servings,
      preparation_minutes: form.preparation_minutes,
      cooking_minutes: form.cooking_minutes,
      ingredients: form.ingredients
        .filter(item => item.name.trim())
        .map(item => ({
          name: item.name.trim(),
          quantity: item.quantity,
          unit: item.unit.trim()
        })),
      steps: form.steps
        .map(item => item.instruction.trim())
        .filter(Boolean)
    });

    const newRecipe = ref<RecipeDraft>({
      name: '',
      description: '',
      category: '',
      default_servings: 1,
      preparation_minutes: 0,
      cooking_minutes: 0,
      ingredients: [{ name: '', quantity: null, unit: '' }],
      steps: [{ instruction: '' }]
    });

    // Einheitliche Normalisierung für die Text- und Zutatensuche.
    const normalizeFilterText = (value: string): string =>
      value.trim().toLocaleLowerCase('tr-TR');

    // Zutatenliste ohne doppelte Einträge.
    const ingredientFilterOptions = computed(() => {
      const unique = new Map<string, string>();

      for (const row of recipeIngredientIndex.value) {
        const name = row.name.trim();
        const key = normalizeFilterText(name);

        if (key && !unique.has(key)) {
          unique.set(key, name);
        }
      }

      return [...unique.values()].sort(
        (left, right) => left.localeCompare(right, 'tr-TR')
      );
    });

    // Trefferzahlen für alle Rezepte, auch wenn sie null Treffer haben.
    const ingredientMatchCounts = computed(() =>
      getIngredientMatchCounts(
        recipes.value,
        selectedIngredientFilters.value,
        recipeIngredientIndex.value
      )
    );

    const ingredientMatchCountForRecipe = (recipeId: string): number =>
      ingredientMatchCounts.value.get(recipeId) ?? 0;

    const familyPreferenceMatchCounts = computed(() =>
      getFamilyPreferenceMatchCounts(
        recipes.value,
        selectedFamilyMemberIds.value,
        familyPreferenceRows.value
      )
    );

    const familyPreferenceCountForRecipe = (recipeId: string): number =>
      familyPreferenceMatchCounts.value.get(recipeId)?.likes ?? 0;

    const selectedFamilyMembers = computed(() => {
      const selected = new Set(selectedFamilyMemberIds.value);
      return familyMembers.value.filter(member => selected.has(member.id));
    });

    const isRecipeCategory = (
      value: string | null | undefined
    ): boolean => {
      return !!value &&
        (recipeCategories as readonly string[]).includes(value);
    };

    const categoryLabelForCard = (
      category: string | null | undefined
    ): string | null => {
      const value = (category ?? '').trim();
      return getRecipeCategoryGroupKey(value) === 'other' ? value : null;
    };

    const filteredRecipes = computed(() => {
      let result = recipes.value;

      // Favoriten bleiben ein echter Ein-/Ausschlussfilter.
      if (showFavoritesOnly.value) {
        result = result.filter(recipe => recipe.is_favorite);
      }

      // Die Kategorie bleibt ebenfalls ein echter Filter.
      if (selectedCategoryFilter.value) {
        result = result.filter(
          recipe =>
            getRecipeCategoryGroupKey(recipe.category) ===
            selectedCategoryFilter.value
        );
      }

      // Freitextsuche durchsucht Name, Beschreibung, Kategorie und Zutaten.
      const query = normalizeFilterText(searchQuery.value);

      if (query) {
        result = result.filter(recipe => {
          const recipeFields = [
            recipe.name,
            recipe.description ?? '',
            recipe.category ?? ''
          ];

          const matchesRecipeFields = recipeFields.some(
            value => normalizeFilterText(value).includes(query)
          );

          const matchesIngredients = recipeIngredientIndex.value.some(
            row =>
              row.recipeId === recipe.id &&
              normalizeFilterText(row.name).includes(query)
          );

          return matchesRecipeFields || matchesIngredients;
        });
      }

      // Zuerst Zutaten-Treffer sortieren.
      const ingredientSorted = sortRecipesByIngredientMatches(
        result,
        ingredientMatchCounts.value
      );

      // Familienablehnungen ausschließen und positive Vorlieben priorisieren.
      return sortRecipesByFamilyPreferences(
        ingredientSorted,
        selectedFamilyMemberIds.value,
        familyPreferenceRows.value
      );
    });

    const categoryFilterLabel = (key: string): string => {
      const labels: Record<string, string> = {
        main: 'Ana Yemek',
        soups: 'Çorba / Başlangıç',
        sides: 'Yan Yemek',
        none: 'Kategorisiz',
        other: 'Diğer Tarifler'
      };

      return labels[key] ?? key;
    };

    const removeSelectedIngredient = (ingredient: string): void => {
      selectedIngredientFilters.value =
        selectedIngredientFilters.value.filter(
          value => normalizeFilterText(value) !==
            normalizeFilterText(ingredient)
        );
    };

    const resetRecipeFilters = (): void => {
      searchQuery.value = '';
      selectedCategoryFilter.value = '';
      selectedIngredientFilters.value = [];
      showFavoritesOnly.value = false;
      selectedFamilyMemberIds.value = [];
      familyPreferenceRows.value = [];
      familyFilterRequestId += 1;
      familyFilterLoading.value = false;
      familyFilterError.value = null;
    };

    const activeFilterCount = computed(() =>
      Number(Boolean(searchQuery.value.trim())) +
      Number(Boolean(selectedCategoryFilter.value)) +
      selectedIngredientFilters.value.length +
      Number(showFavoritesOnly.value) +
      selectedFamilyMemberIds.value.length
    );

    const hasActiveRecipeFilters = computed(
      () => activeFilterCount.value > 0
    );

    // Bei Zutaten-Auswahl gibt es eine gemeinsame, nach Treffern sortierte Liste.
    // Ohne Zutaten-Auswahl bleibt die bisherige Kategorie-Gruppierung bestehen.
    const recipeCategoryGroups = computed((): {
      key: string;
      title: string;
      recipes: Recipe[];
    }[] => {
      if (
        selectedIngredientFilters.value.length > 0 ||
        selectedFamilyMemberIds.value.length > 0
      ) {
        return [{
          key: 'filtered-rank',
          title: selectedFamilyMemberIds.value.length > 0
            ? 'Nach Familienvorlieben'
            : 'Nach Zutaten-Treffern',
          recipes: filteredRecipes.value
        }];
      }

      const definitions = [
        { key: 'main', title: 'Ana Yemekler' },
        { key: 'soups', title: 'Çorbalar ve Başlangıçlar' },
        { key: 'sides', title: 'Yan Yemekler' },
        { key: 'none', title: 'Kategorisiz' },
        { key: 'other', title: 'Diğer Tarifler' }
      ];

      return definitions
        .map(group => ({
          ...group,
          recipes: filteredRecipes.value.filter(
            recipe =>
              getRecipeCategoryGroupKey(recipe.category) === group.key
          )
        }))
        .filter(group => group.recipes.length > 0);
    });

    const visibleWeeklyDays = computed(() =>
      (weeklyPlan.value?.days ?? []).slice(
        weeklyWindowOffset.value,
        weeklyWindowOffset.value + 1
      )
    );

    const todayWeeklyDay = computed(() => {
      const today = getCurrentLocalDateIso();

      return (weeklyPlan.value?.days ?? []).find(
        day => day.plan_date === today
      ) ?? null;
    });

    const canShufflePlanDate = (planDate: string): boolean =>
      planDate >= getCurrentLocalDateIso();

    const todayDateLabel = computed(() => {
      const value =
        todayWeeklyDay.value?.plan_date ?? getCurrentLocalDateIso();

      const [year, month, day] = value.split('-').map(Number);
      const date = new Date(year, month - 1, day, 12, 0, 0);

      return new Intl.DateTimeFormat('de-DE', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      }).format(date);
    });

    const getTodayDisplayedPlanItem = (slot: PlanSlot) => {
      const day = todayWeeklyDay.value;
      return day ? getWeeklyDisplayedPlanItem(day, slot) : null;
    };

    const weeklyRangeLabel = computed(() => {
      const start = new Date(`${weeklyWeekStartDate.value}T12:00:00`);
      const end = new Date(start);
      end.setDate(end.getDate() + 6);

      const formatter = new Intl.DateTimeFormat('de-DE', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      });

      return `${formatter.format(start)} – ${formatter.format(end)}`;
    });

    const formatWeeklyDay = (isoDate: string): string => {
      const [year, month, day] = isoDate.split('-').map(Number);
      const date = new Date(year, month - 1, day, 12, 0, 0);

      return new Intl.DateTimeFormat('de-DE', {
        weekday: 'long',
        day: '2-digit',
        month: '2-digit',
      }).format(date);
    };

    const weeklyCalendarWeekNumber = computed((): string => {
      const [year, month, day] = weeklyWeekStartDate.value
        .split('-')
        .map(Number);

      const date = new Date(Date.UTC(year, month - 1, day));
      date.setUTCDate(
        date.getUTCDate() + 4 - (date.getUTCDay() || 7)
      );

      const yearStart = new Date(
        Date.UTC(date.getUTCFullYear(), 0, 1)
      );

      const week = Math.ceil(
        (((date.getTime() - yearStart.getTime()) / 86400000) + 1) / 7
      );

      return String(week).padStart(2, '0');
    });

    const formatWeeklyDayShort = (isoDate: string): string => {
      const [year, month, day] = isoDate.split('-').map(Number);
      const date = new Date(year, month - 1, day, 12, 0, 0);

      return new Intl.DateTimeFormat('de-DE', {
        weekday: 'short',
      }).format(date).replace(/\.$/, '');
    };

    const weeklySlotKey = (date: string, slot: PlanSlot): string =>
      `${date}_${slot}`;

    const getWeeklyPlanItem = (day: WeeklyPlanDay, slot: PlanSlot) =>
      day.planned_items.find(
        item => item.slot === slot && item.status === 'planned'
      ) ?? null;

    // Für die Anzeige auch gekochte Einträge berücksichtigen.
    // Ein neuer geplanter Eintrag hat Vorrang vor älteren gekochten Einträgen.
    const getWeeklyDisplayedPlanItem = (
      day: WeeklyPlanDay,
      slot: PlanSlot,
    ) => {
      const plannedItem = getWeeklyPlanItem(day, slot);
      if (plannedItem) return plannedItem;

      return day.planned_items
        .filter(item => item.slot === slot && item.status === 'cooked')
        .sort((left, right) =>
          right.updated_at.localeCompare(left.updated_at)
        )[0] ?? null;
    };

    const weeklyRecipeSelectionValue = (
      day: WeeklyPlanDay,
      slot: PlanSlot
    ): string => {
      const key = weeklySlotKey(day.plan_date, slot);
      return weeklyRecipeSelections.value[key] ??
        getWeeklyPlanItem(day, slot)?.recipe_id ??
        '';
    };

    const weeklyServingsValue = (
      day: WeeklyPlanDay,
      slot: PlanSlot
    ): number => {
      const key = weeklySlotKey(day.plan_date, slot);

      if (weeklyServingsDraft.value[key] !== undefined) {
        return weeklyServingsDraft.value[key];
      }

      const existing = getWeeklyPlanItem(day, slot);
      if (existing) return existing.servings;

      const selectedAttendees =
        weeklyItemAttendeesDraft.value[key] ?? day.attendees;

      return selectedAttendees.length;
    };

    const recipeNameForId = (recipeId: string): string =>
      recipes.value.find(recipe => recipe.id === recipeId)?.name ??
      archivedRecipes.value.find(recipe => recipe.id === recipeId)?.name ??
      'Rezept nicht gefunden';

    const weeklyPickerSlotLabel = computed(() => {
      const slot = weeklyRecipePicker.value?.slot;
      return weeklySlots.find(item => item.value === slot)?.label ?? 'Gericht';
    });

    const weeklyPickerRecipes = computed(() => {
      const slot = weeklyRecipePicker.value?.slot;
      const category: 'main' | 'soups' | 'sides' | null =
        slot === 'soup' ? 'soups' :
        slot === 'main' ? 'main' :
        slot === 'side' ? 'sides' : null;

      if (!category) return [];

      return recipes.value
        .filter(recipe => getRecipeCategoryGroupKey(recipe.category) === category)
        .sort((a, b) => a.name.localeCompare(b.name, 'de'));
    });

    const weeklyPickerDay = computed(() => {
      if (!weeklyRecipePicker.value || !weeklyPlan.value) return null;
      return weeklyPlan.value.days.find(
        day => day.plan_date === weeklyRecipePicker.value?.planDate
      ) ?? null;
    });

    const weeklyPickerSelectedRecipe = computed(() => {
      const recipeId = weeklyRecipePicker.value?.recipeId;
      return recipes.value.find(recipe => recipe.id === recipeId) ?? null;
    });

    const selectedRecipeLastCookedAt = computed(() => {
      const recipeId = selectedRecipe.value?.id;
      return recipeId
        ? latestCookedAtByRecipe.value.get(recipeId) ?? null
        : null;
    });

    const originalServings = computed(() => {
      const value = Number(selectedRecipe.value?.default_servings ?? 1);

      if (!Number.isFinite(value) || value <= 0) return 1;

      return Math.min(999, Math.max(1, Math.round(value)));
    });

    const effectiveTargetServings = computed(() => {
      const raw = targetServingsInput.value.trim();
      const value = Number(raw);

      if (!raw || !Number.isFinite(value) || value < 1) {
        return originalServings.value;
      }

      return Math.min(
        servingsSliderMax.value,
        Math.max(1, Math.round(value))
      );
    });

    const scaledIngredients = computed(() => {
      const recipe = selectedRecipe.value;
      if (!recipe) return [];

      const sourceServings = Number(recipe.default_servings);
      const safeSourceServings =
        Number.isFinite(sourceServings) && sourceServings > 0
          ? sourceServings
          : 1;

      return recipe.ingredients.map(ingredient => {
        const quantity = scaleIngredientQuantity(
          ingredient.quantity,
          safeSourceServings,
          effectiveTargetServings.value
        );

        return {
          ...ingredient,
          displayQuantity: formatIngredientQuantity(quantity)
        };
      });
    });

    const setTargetServingsFromSlider = (event: Event): void => {
      const value = Number(
        (event.target as HTMLInputElement).value
      );
      if (!Number.isFinite(value)) return;

      targetServingsInput.value = String(
        Math.min(servingsSliderMax.value, Math.max(1, Math.round(value)))
      );
    };

    const toggleServingsLimitEditor = (): void => {
      if (!showServingsLimitEditor.value) {
        servingsLimitInput.value = servingsSliderMax.value;
      }
      showServingsLimitEditor.value = !showServingsLimitEditor.value;
    };

    const applyServingsSliderLimit = (): void => {
      const requested = Number(servingsLimitInput.value);
      if (!Number.isFinite(requested)) return;

      const nextLimit = Math.min(20, Math.max(5, Math.round(requested)));
      const currentRecipeMinimum = selectedRecipe.value
        ? Math.min(20, originalServings.value)
        : 5;
      const effectiveLimit = Math.max(nextLimit, currentRecipeMinimum);

      servingsSliderMax.value = effectiveLimit;

      if (showCreateForm.value) {
        const current = Number(newRecipe.value.default_servings);
        newRecipe.value.default_servings = Math.min(
          effectiveLimit,
          Math.max(1, Math.round(Number.isFinite(current) ? current : 1))
        );
      } else {
        const current = Number(targetServingsInput.value);
        if (Number.isFinite(current)) {
          targetServingsInput.value = String(
            Math.min(effectiveLimit, Math.max(1, Math.round(current)))
          );
        }
      }

      servingsLimitInput.value = effectiveLimit;
      showServingsLimitEditor.value = false;
    };

    const resetTargetServings = (): void => {
      servingsSliderMax.value = Math.max(
        servingsSliderMax.value,
        originalServings.value
      );
      targetServingsInput.value = String(originalServings.value);
      servingsSaveError.value = null;
    };

    // Übernimmt eine neu berechnete Portionsgröße erst nach ausdrücklichem Klick.
    const saveScaledServingsAsDefault = async (): Promise<void> => {
      const recipe = selectedRecipe.value;

      if (
        !recipe ||
        servingsSaveBusy.value ||
        effectiveTargetServings.value === originalServings.value
      ) {
        return;
      }

      servingsSaveBusy.value = true;
      servingsSaveError.value = null;

      try {
        const newDefaultServings = effectiveTargetServings.value;

        const scaledDraft = createScaledRecipeDraft({
          name: recipe.name,
          description: recipe.description,
          category: recipe.category,
          default_servings: originalServings.value,
          preparation_minutes: recipe.preparation_minutes,
          cooking_minutes: recipe.cooking_minutes,
          ingredients: recipe.ingredients.map(ingredient => ({
            name: ingredient.name,
            quantity: ingredient.quantity,
            unit: ingredient.unit
          })),
          steps: [...recipe.steps]
        }, newDefaultServings);

        // Kein Foto-Parameter: Das vorhandene Rezeptfoto bleibt unverändert.
        await repository.update(recipe.id, scaledDraft);

        // Die Datenbankänderung ist abgeschlossen. UI direkt aktualisieren.
        targetServingsInput.value = String(newDefaultServings);
        selectedRecipe.value = {
          ...recipe,
          ...scaledDraft,
          updated_at: new Date().toISOString()
        };

        // Nachladen, um die gespeicherten Daten und IDs zu übernehmen.
        try {
          const refreshed = await repository.getById(recipe.id);
          if (refreshed) {
            selectedRecipe.value = refreshed;
            targetServingsInput.value = String(refreshed.default_servings);
          }
        } catch {
          // Der erfolgreiche Datenbank-Commit bleibt bestehen.
        }

        // Rezeptübersicht aktualisieren, ohne die erfolgreiche Speicherung
        // durch einen reinen Listen-Lesefehler als fehlgeschlagen darzustellen.
        try {
          recipes.value = await repository.getAll();
        } catch {
          // Die geöffnete Rezeptansicht enthält bereits die neue Basis.
        }
      } catch (err) {
        servingsSaveError.value =
          'Der neue Rezeptstandard konnte nicht gespeichert werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        servingsSaveBusy.value = false;
      }
    };

    // Erzeugt ein kleines Vorschaubild.
    // Das Original bleibt unverändert verschlüsselt gespeichert.
    const createRecipeCardThumbnail = async (
      dataUrl: string
    ): Promise<string> => {
      const image = new Image();
      image.src = dataUrl;
      await image.decode();

      if (!image.naturalWidth || !image.naturalHeight) {
        throw new Error('Das Rezeptfoto besitzt keine gültigen Bildmaße.');
      }

      const maxDimension = 480;
      const scale = Math.min(
        1,
        maxDimension / Math.max(image.naturalWidth, image.naturalHeight)
      );

      const width = Math.max(1, Math.round(image.naturalWidth * scale));
      const height = Math.max(1, Math.round(image.naturalHeight * scale));

      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;

      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('Das Vorschaubild konnte nicht erzeugt werden.');
      }

      context.drawImage(image, 0, 0, width, height);
      const thumbnail = canvas.toDataURL('image/jpeg', 0.78);

      canvas.width = 0;
      canvas.height = 0;
      image.removeAttribute('src');

      return thumbnail;
    };

    // Lädt vorhandene Rezeptfotos nacheinander.
    const loadRecipeCardPhotos = async (
      recipeList: Recipe[]
    ): Promise<void> => {
      const requestId = ++recipePhotoPreviewLoadId;
      const previews: Record<string, string> = {};

      recipePhotoPreviews.value = {};

      for (const recipe of recipeList) {
        if (requestId !== recipePhotoPreviewLoadId) return;
        if (!recipe.main_photo_id) continue;

        try {
          const original = await photoService.loadPhotoAsDataUrl(
            recipe.main_photo_id
          );

          const thumbnail = await createRecipeCardThumbnail(original);

          if (requestId !== recipePhotoPreviewLoadId) return;

          previews[recipe.id] = thumbnail;
          recipePhotoPreviews.value = { ...previews };
        } catch {
          // Bei einem nicht ladbaren Foto bleibt der Platzhalter sichtbar.
        }
      }
    };

    // Load recipes
    const loadRecipes = async () => {
      loading.value = true;
      error.value = null;

      try {
        const [
          loadedRecipes,
          loadedArchivedRecipes,
          ingredientRows
        ] = await Promise.all([
          repository.getAll(),
          repository.getArchived(),
          repository.getIngredientFilterRows()
        ]);

        recipes.value = loadedRecipes;
        archivedRecipes.value = loadedArchivedRecipes;
        recipeIngredientIndex.value = ingredientRows;

        // Fotos archivierter Rezepte bleiben für ältere Wochenpläne verfügbar.
        void loadRecipeCardPhotos([
          ...recipes.value,
          ...archivedRecipes.value
        ]);
      } catch (err: any) {
        error.value = 'Fehler beim Laden der Rezepte: ' + err.message;
      } finally {
        loading.value = false;
      }
    };

    // Retry load
    const retryLoad = () => {
      loadRecipes();
    };

    // Open recipe detail
    const openRecipe = async (recipe: Recipe) => {
      error.value = null;
      try {
        const fullRecipe = await repository.getById(recipe.id);
        if (!fullRecipe) {
          error.value = 'Das Rezept wurde nicht gefunden.';
          return;
        }
        const baseServings = Math.max(
          1,
          Math.round(Number(fullRecipe.default_servings) || 1)
        );
        servingsSliderMax.value = Math.max(
          servingsSliderMax.value,
          Math.min(20, Math.max(5, baseServings))
        );
        targetServingsInput.value = String(baseServings);
        showServingsLimitEditor.value = false;
        try {
          const latestDates =
            await cookingHistoryRepository.getLatestCookedAtByRecipe([
              fullRecipe.id,
            ]);
          const latestDate = latestDates.get(fullRecipe.id);
          const nextDates = new Map(latestCookedAtByRecipe.value);

          if (latestDate) {
            nextDates.set(fullRecipe.id, latestDate);
          } else {
            nextDates.delete(fullRecipe.id);
          }

          latestCookedAtByRecipe.value = nextDates;
        } catch (historyError) {
          // Ein Fehler beim Laden des Kochdatums soll die Rezeptansicht
          // nicht blockieren.
          console.warn(
            "Letztes Kochdatum konnte nicht geladen werden:",
            historyError,
          );
        }

        selectedRecipe.value = fullRecipe;
        selectedRecipePhotoPreview.value = null;
        photoError.value = null;

        if (fullRecipe.main_photo_id) {
          try {
            selectedRecipePhotoPreview.value =
              await photoService.loadPhotoAsDataUrl(fullRecipe.main_photo_id);
          } catch (photoLoadError) {
            photoError.value =
              'Das Rezeptfoto konnte nicht geladen werden: ' +
              (photoLoadError instanceof Error
                ? photoLoadError.message
                : String(photoLoadError));
          }
        }
      } catch (err: any) {
        error.value = 'Fehler beim Öffnen: ' + err.message;
      }
    };

    // Close detail
    const closeDetail = () => {
      selectedRecipe.value = null;
      selectedRecipePhotoPreview.value = null;
      photoError.value = null;
    };

    // Toggle favorite
    const toggleFavorite = async (id: string) => {
      try {
        await repository.setFavorite(id, !recipes.value.find(r => r.id === id)?.is_favorite);
        await loadRecipes();
      } catch (err: any) {
        error.value = 'Fehler beim Ändern des Favoritenstatus: ' + err.message;
      }
    };

    const confirmDelete = (id: string) => {
      deleteError.value = null;
      recipeToDelete.value = id;
      showDeleteConfirm.value = true;
    };

    const cancelDelete = () => {
      if (deleteBusy.value) return;
      showDeleteConfirm.value = false;
      recipeToDelete.value = null;
      deleteError.value = null;
    };


    const getPhotoErrorMessage = (err: unknown): string =>
      err instanceof Error ? err.message : String(err);

    // Prüft vor dem Entfernen, ob ein anderes Rezept das Foto noch nutzt.
    const cleanupDetachedPhoto = async (
      mediaId: string | null
    ): Promise<void> => {
      if (!mediaId) return;

      const stillReferenced = await mediaRepository.isReferenced(mediaId);
      if (stillReferenced) return;

      // Erst Datei entfernen, danach den Metadatensatz.
      await photoService.deletePhoto(mediaId);
      await mediaRepository.deleteIfUnreferenced(mediaId);
    };

    const choosePhotoForForm = async (
      mode: 'create' | 'edit',
      source: () => Promise<StoredMediaAsset | null>
    ): Promise<void> => {
      if (photoBusy.value) return;

      photoBusy.value = true;
      photoError.value = null;

      let pendingAsset: StoredMediaAsset | null = null;

      try {
        let restoreContext: PendingPhotoRestore;

        if (mode === 'edit') {
          const recipeId = editingRecipe.value?.id;
          if (!recipeId) {
            throw new Error('Das zugehörige Rezept wurde nicht gefunden.');
          }

          restoreContext = {
            mode: 'edit',
            recipeId,
            createdAt: Date.now()
          };
        } else {
          restoreContext = {
            mode: 'create',
            createdAt: Date.now()
          };
        }

        window.localStorage.setItem(
          PHOTO_RESTORE_CONTEXT_KEY,
          JSON.stringify(restoreContext)
        );

        pendingAsset = await source();
        if (!pendingAsset) return;

        const preview = await photoService.loadPhotoAsDataUrl(
          pendingAsset.mediaId
        );

        const previousStagedAsset = mode === 'create'
          ? newRecipePhotoAsset.value
          : editingPhotoAsset.value;

        const acceptedAsset = pendingAsset;
        pendingAsset = null;

        if (mode === 'create') {
          newRecipePhotoAsset.value = acceptedAsset;
          newRecipePhotoPreview.value = preview;
        } else {
          editingPhotoAsset.value = acceptedAsset;
          editingPhotoPreview.value = preview;
          editingPhotoChanged.value = true;
        }

        // Ein vorher im Formular gewähltes, noch nicht zugeordnetes
        // Foto wird nicht mehr benötigt.
        if (
          previousStagedAsset &&
          previousStagedAsset.mediaId !== acceptedAsset.mediaId
        ) {
          try {
            await photoService.deletePhoto(previousStagedAsset.mediaId);
          } catch (cleanupError) {
            photoError.value =
              'Das vorherige temporäre Foto konnte nicht entfernt werden: ' +
              getPhotoErrorMessage(cleanupError);
          }
        }
      } catch (err) {
        if (pendingAsset) {
          try {
            await photoService.deletePhoto(pendingAsset.mediaId);
          } catch {
            // Der ursprüngliche Fehler bleibt maßgeblich.
          }
        }

        photoError.value =
          'Foto konnte nicht übernommen werden: ' +
          getPhotoErrorMessage(err);
      } finally {
        clearPendingPhotoRestore();
        photoBusy.value = false;
      }
    };

    const captureNewPhoto = () =>
      choosePhotoForForm('create', () => photoService.capturePhoto());

    const selectNewPhoto = () =>
      choosePhotoForForm('create', () => photoService.selectPhoto());

    const captureEditPhoto = () =>
      choosePhotoForForm('edit', () => photoService.capturePhoto());

    const selectEditPhoto = () =>
      choosePhotoForForm('edit', () => photoService.selectPhoto());

    const removeNewPhoto = async (): Promise<void> => {
      if (photoBusy.value) return;

      const staged = newRecipePhotoAsset.value;

      if (staged) {
        photoBusy.value = true;
        try {
          await photoService.deletePhoto(staged.mediaId);
        } catch (err) {
          photoError.value =
            'Das ausgewählte Foto konnte nicht entfernt werden: ' +
            getPhotoErrorMessage(err);
          return;
        } finally {
          photoBusy.value = false;
        }
      }

      newRecipePhotoAsset.value = null;
      newRecipePhotoPreview.value = null;
      photoError.value = null;
    };

    const removeEditPhoto = async (): Promise<void> => {
      if (photoBusy.value) return;

      const staged = editingPhotoAsset.value;

      if (staged) {
        photoBusy.value = true;
        try {
          await photoService.deletePhoto(staged.mediaId);
        } catch (err) {
          photoError.value =
            'Das ausgewählte Foto konnte nicht entfernt werden: ' +
            getPhotoErrorMessage(err);
          return;
        } finally {
          photoBusy.value = false;
        }
      }

      editingPhotoAsset.value = null;
      editingPhotoPreview.value = null;
      editingPhotoChanged.value = true;
      photoError.value = null;
    };

    const deleteRecipe = async (): Promise<void> => {
      const id = recipeToDelete.value;
      if (!id || deleteBusy.value) return;

      deleteBusy.value = true;
      deleteError.value = null;

      try {
        await repository.archive(id);

        if (selectedRecipe.value?.id === id) {
          closeDetail();
        }

        // Der Dialog wird geschlossen, ohne das Foto oder
        // zugehörige Wochenplan- und Historieneinträge zu löschen.
        deleteBusy.value = false;
        cancelDelete();
        await loadRecipes();
      } catch (err) {
        deleteError.value =
          'Das Rezept konnte nicht archiviert werden: ' +
          getPhotoErrorMessage(err);
      } finally {
        deleteBusy.value = false;
      }
    };

    // Erstellen-Formular öffnen
    const openCreateForm = () => {
      showServingsLimitEditor.value = false;

      newRecipePreferenceValues.value = {};

      if (familyMembers.value.length === 0) {
        void loadFamilyMembers();
      }

      newRecipe.value = {
        name: '',
        description: '',
        category: '',
        default_servings: 1,
        preparation_minutes: 0,
        cooking_minutes: 0,
        ingredients: [{ name: '', quantity: null, unit: '' }],
        steps: [{ instruction: '' }]
      };

      showCreateForm.value = true;
    };

    // Cancel create
    const cancelCreate = async () => {
      if (photoBusy.value) return;

      const staged = newRecipePhotoAsset.value;

      if (staged) {
        try {
          await photoService.deletePhoto(staged.mediaId);
        } catch (err) {
          photoError.value =
            'Das nicht gespeicherte Foto konnte nicht entfernt werden: ' +
            getPhotoErrorMessage(err);
          return;
        }
      }

      newRecipePhotoAsset.value = null;
      newRecipePhotoPreview.value = null;
      showCreateForm.value = false;

      newRecipe.value = {
        name: '',
        description: '',
        category: '',
        default_servings: 1,
        preparation_minutes: 0,
        cooking_minutes: 0,
        ingredients: [{ name: '', quantity: null, unit: '' }],
        steps: [{ instruction: '' }]
      };
    };

    // Das gerade aktive Formular auswählen.
    const activeForm = () =>
      showEditForm.value && editingRecipe.value
        ? editingRecipe.value
        : newRecipe.value;

    // Zutaten
    const addIngredient = () => {
      activeForm().ingredients.push({
        name: '',
        quantity: null,
        unit: ''
      });
    };

    const removeIngredient = (index: number) => {
      const items = activeForm().ingredients;
      if (items.length > 1) {
        items.splice(index, 1);
      }
    };

    // Arbeitsschritte
    const addStep = () => {
      activeForm().steps.push({ instruction: '' });
    };

    const removeStep = (index: number) => {
      const items = activeForm().steps;
      if (items.length > 1) {
        items.splice(index, 1);
      }
    };

    // Create recipe
    const setNewRecipePreference = (
      memberId: string,
      preference: RecipePreferenceChoice,
    ): void => {
      newRecipePreferenceValues.value = {
        ...newRecipePreferenceValues.value,
        [memberId]: preference,
      };
    };

    const setEditingRecipePreference = (
      memberId: string,
      preference: RecipePreferenceChoice,
    ): void => {
      editingRecipePreferenceValues.value = {
        ...editingRecipePreferenceValues.value,
        [memberId]: preference,
      };
    };

    const saveRecipePreferenceSelections = async (
      recipeId: string,
      selections: Record<string, RecipePreferenceChoice>,
    ): Promise<void> => {
      for (const member of familyMembers.value) {
        await familyRepository.setPreference(
          member.id,
          recipeId,
          selections[member.id] ?? null,
        );
      }

      const selectedIds = selectedFamilyMemberIds.value;

      familyPreferenceRows.value = selectedIds.length > 0
        ? await familyRepository.getPreferencesForMembers(selectedIds)
        : [];
    };

    const createRecipe = async () => {
      if (photoBusy.value) return;

      try {
        const photo = newRecipePhotoAsset.value;

        // Die eingegebenen Zutatenmengen bleiben unverändert.
        const createdRecipeId = await repository.create(
          toRepositoryDraft(newRecipe.value),
          photo
        );

        let preferenceWarning: string | null = null;

        try {
          if (familyMembers.value.length === 0) {
            await loadFamilyMembers();
          }

          await saveRecipePreferenceSelections(
            createdRecipeId,
            newRecipePreferenceValues.value,
          );
        } catch (preferenceError) {
          preferenceWarning =
            'Das Rezept wurde gespeichert, aber die Familienvorlieben ' +
            'konnten nicht vollständig gespeichert werden: ' +
            (preferenceError instanceof Error
              ? preferenceError.message
              : String(preferenceError));
        }

        newRecipePreferenceValues.value = {};

        // Nach erfolgreichem Commit ist das Foto nicht mehr temporär.
        newRecipePhotoAsset.value = null;
        newRecipePhotoPreview.value = null;

        await cancelCreate();
        await loadRecipes();

        if (preferenceWarning) {
          familyFilterError.value = preferenceWarning;
        }
      } catch (err) {
        error.value =
          'Fehler beim Erstellen: ' + getPhotoErrorMessage(err);
      }
    };

    // Cancel edit
    const cancelEdit = async () => {
      if (photoBusy.value) return;

      const staged = editingPhotoAsset.value;

      if (staged) {
        try {
          await photoService.deletePhoto(staged.mediaId);
        } catch (err) {
          photoError.value =
            'Das nicht gespeicherte Foto konnte nicht entfernt werden: ' +
            getPhotoErrorMessage(err);
          return;
        }
      }

      editingPhotoAsset.value = null;
      editingPhotoPreview.value = null;
      editingPhotoChanged.value = false;
      showEditForm.value = false;
      editingRecipe.value = null;
    };

    // Update recipe
    const updateRecipe = async () => {
      if (!editingRecipe.value || photoBusy.value) return;

      const id = editingRecipe.value.id;
      const photoChange = editingPhotoChanged.value
        ? editingPhotoAsset.value
        : undefined;

      try {
        const previousPhotoId = await repository.update(
          id,
          toRepositoryDraft(editingRecipe.value),
          photoChange
        );

        let preferenceWarning: string | null = null;

        try {
          await saveRecipePreferenceSelections(
            id,
            editingRecipePreferenceValues.value,
          );
        } catch (preferenceError) {
          preferenceWarning =
            'Das Rezept wurde aktualisiert, aber die Familienvorlieben ' +
            'konnten nicht vollständig gespeichert werden: ' +
            (preferenceError instanceof Error
              ? preferenceError.message
              : String(preferenceError));
        }

        // Das neue Foto ist nach erfolgreichem Commit zugeordnet.
        editingPhotoAsset.value = null;
        editingPhotoChanged.value = false;

        const refreshed = await repository.getById(id);

        if (refreshed && selectedRecipe.value?.id === id) {
          selectedRecipe.value = refreshed;
          targetServingsInput.value = String(
            Math.min(999, Math.max(1, Math.round(refreshed.default_servings || 1)))
          );
          selectedRecipePhotoPreview.value = null;

          if (refreshed.main_photo_id) {
            try {
              selectedRecipePhotoPreview.value =
                await photoService.loadPhotoAsDataUrl(
                  refreshed.main_photo_id
                );
            } catch (photoLoadError) {
              photoError.value =
                'Das gespeicherte Foto konnte nicht geladen werden: ' +
                getPhotoErrorMessage(photoLoadError);
            }
          }
        }

        await cancelEdit();
        await loadRecipes();

        if (preferenceWarning) {
          familyFilterError.value = preferenceWarning;
        }

        if (previousPhotoId) {
          try {
            await cleanupDetachedPhoto(previousPhotoId);
          } catch (cleanupError) {
            error.value =
              'Das Rezept wurde gespeichert, aber das alte Foto konnte ' +
              'nicht vollständig entfernt werden: ' +
              getPhotoErrorMessage(cleanupError);
          }
        }
      } catch (err) {
        error.value =
          'Fehler beim Aktualisieren: ' + getPhotoErrorMessage(err);
      }
    };

    // Open edit form
    const openEditForm = async (recipe: Recipe) => {
      editingPhotoAsset.value = null;
      editingPhotoPreview.value = null;
      editingPhotoChanged.value = false;
      photoError.value = null;

      editingRecipe.value = {
        ...recipe,
        ingredients: recipe.ingredients.map(i => ({
          name: i.name,
          quantity: i.quantity,
          unit: i.unit
        })),
        steps: recipe.steps.map(instruction => ({ instruction }))
      };

      try {
        if (familyMembers.value.length === 0) {
          await loadFamilyMembers();
        }

        const savedPreferences =
          await familyRepository.getPreferencesForRecipe(recipe.id);

        const values: Record<string, RecipePreferenceChoice> = {};

        for (const row of savedPreferences) {
          values[row.member_id] = row.preference;
        }

        editingRecipePreferenceValues.value = values;
      } catch (preferenceError) {
        familyFilterError.value =
          'Die gespeicherten Familienvorlieben konnten nicht geladen werden: ' +
          (preferenceError instanceof Error
            ? preferenceError.message
            : String(preferenceError));
        return;
      }

      showEditForm.value = true;

      if (recipe.main_photo_id) {
        try {
          editingPhotoPreview.value =
            await photoService.loadPhotoAsDataUrl(recipe.main_photo_id);
        } catch (err) {
          photoError.value =
            'Das vorhandene Foto konnte nicht geladen werden: ' +
            getPhotoErrorMessage(err);
        }
      }
    };

    // Verarbeitet ein Kamera- oder Galerieergebnis nach einem Android-Prozessabbruch.
    const handleRestoredPhotoResult = async (
      event: RestoredListenerEvent
    ): Promise<void> => {
      if (event.pluginId !== 'Camera') return;

      if (
        event.methodName !== 'takePhoto' &&
        event.methodName !== 'chooseFromGallery'
      ) {
        return;
      }

      const context = readPendingPhotoRestore();
      if (!context) return;

      photoError.value = null;

      try {
        // Formularmodus wiederherstellen. Nicht gespeicherte Texteingaben
        // werden bewusst nicht aus dem lokalen Speicher rekonstruiert.
        if (context.mode === 'create') {
          openCreateForm();
        } else {
          const recipe = await repository.getById(context.recipeId);
          if (!recipe) {
            throw new Error(
              'Das Rezept für die wiederhergestellte Fotoaufnahme existiert nicht mehr.'
            );
          }
          await openEditForm(recipe);
        }

        if (!event.success) {
          throw new Error(
            event.error?.message || 'Die Kameraaufnahme wurde nicht abgeschlossen.'
          );
        }

        const data = (event.data ?? {}) as {
          uri?: unknown;
          path?: unknown;
          results?: unknown;
        };

        let restoredUri: unknown;

        if (event.methodName === 'takePhoto') {
          restoredUri = data.uri ?? data.path;
        } else {
          const results = Array.isArray(data.results) ? data.results : [];
          const firstResult = results[0] as
            | { uri?: unknown; path?: unknown }
            | undefined;
          restoredUri = firstResult?.uri ?? firstResult?.path;
        }

        if (
          typeof restoredUri !== 'string' ||
          restoredUri.trim().length === 0
        ) {
          throw new Error(
            'Android hat kein gültiges wiederhergestelltes Foto geliefert.'
          );
        }

        await choosePhotoForForm(
          context.mode,
          () => photoService.storeRestoredPhoto(restoredUri)
        );
      } catch (err) {
        photoError.value =
          'Das wiederhergestellte Foto konnte nicht übernommen werden: ' +
          getPhotoErrorMessage(err);
      } finally {
        clearPendingPhotoRestore();
      }
    };


    const loadFamilyFilterPreferences = async (): Promise<void> => {
      const requestId = ++familyFilterRequestId;
      const memberIds = [...selectedFamilyMemberIds.value];

      familyFilterError.value = null;
      familyPreferenceRows.value = [];

      if (memberIds.length === 0) {
        familyFilterLoading.value = false;
        return;
      }

      familyFilterLoading.value = true;

      try {
        const rows = await familyRepository.getPreferencesForMembers(memberIds);

        if (requestId === familyFilterRequestId) {
          familyPreferenceRows.value = rows;
        }
      } catch (err) {
        if (requestId === familyFilterRequestId) {
          familyFilterError.value =
            'Familienfilter konnten nicht geladen werden: ' +
            (err instanceof Error ? err.message : String(err));
        }
      } finally {
        if (requestId === familyFilterRequestId) {
          familyFilterLoading.value = false;
        }
      }
    };

    const handleFamilyFilterChange = (): void => {
      void loadFamilyFilterPreferences();
    };

    const removeSelectedFamilyMember = (memberId: string): void => {
      selectedFamilyMemberIds.value =
        selectedFamilyMemberIds.value.filter(id => id !== memberId);
      void loadFamilyFilterPreferences();
    };

    // Familienmitglieder laden
    const loadFamilyMembers = async (): Promise<void> => {
      familyLoading.value = true;
      familyError.value = null;

      try {
        familyMembers.value = await familyRepository.getAll();

        const existingIds = new Set(familyMembers.value.map(member => member.id));
        selectedFamilyMemberIds.value =
          selectedFamilyMemberIds.value.filter(id => existingIds.has(id));

        await loadFamilyFilterPreferences();
      } catch (err) {
        familyError.value =
          'Familienmitglieder konnten nicht geladen werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        familyLoading.value = false;
      }
    };

    const openFamilyView = (): void => {
      currentView.value = 'family';
      familySuccess.value = null;
      void loadFamilyMembers();
    };

    const openRecipeView = (): void => {
      currentView.value = 'recipes';
      familyError.value = null;
      familySuccess.value = null;
      familyMemberToDelete.value = null;
      editingFamilyMemberId.value = null;
    };

    const goHome = (): void => {
      currentView.value = 'home';
      weeklyRecipePicker.value = null;
      weeklyError.value = null;
      weeklySuccess.value = null;
      familyError.value = null;
      familySuccess.value = null;
      familyMemberToDelete.value = null;
      editingFamilyMemberId.value = null;
    };

    const addFamilyMember = async (): Promise<void> => {
      const name = newFamilyMemberName.value.trim();
      if (!name || familyBusy.value) return;

      familyBusy.value = true;
      familyError.value = null;
      familySuccess.value = null;

      try {
        await familyRepository.create(name);
        newFamilyMemberName.value = '';
        familySuccess.value = `${name} wurde hinzugefügt.`;
        await loadFamilyMembers();
      } catch (err) {
        familyError.value =
          'Familienmitglied konnte nicht angelegt werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        familyBusy.value = false;
      }
    };

    const startFamilyEdit = (member: FamilyMember): void => {
      familyError.value = null;
      familySuccess.value = null;
      familyMemberToDelete.value = null;
      editingFamilyMemberId.value = member.id;
      editingFamilyMemberName.value = member.name;
    };

    const cancelFamilyEdit = (): void => {
      editingFamilyMemberId.value = null;
      editingFamilyMemberName.value = '';
    };

    const saveFamilyMemberEdit = async (): Promise<void> => {
      const id = editingFamilyMemberId.value;
      const name = editingFamilyMemberName.value.trim();

      if (!id || !name || familyBusy.value) return;

      familyBusy.value = true;
      familyError.value = null;
      familySuccess.value = null;

      try {
        await familyRepository.update(id, name);
        editingFamilyMemberId.value = null;
        editingFamilyMemberName.value = '';
        familySuccess.value = `${name} wurde gespeichert.`;
        await loadFamilyMembers();
      } catch (err) {
        familyError.value =
          'Familienmitglied konnte nicht umbenannt werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        familyBusy.value = false;
      }
    };

    const requestFamilyMemberDelete = (id: string): void => {
      familyError.value = null;
      familySuccess.value = null;
      editingFamilyMemberId.value = null;
      familyMemberToDelete.value = id;
    };

    const cancelFamilyMemberDelete = (): void => {
      familyMemberToDelete.value = null;
    };

    const confirmFamilyMemberDelete = async (
      member: FamilyMember,
    ): Promise<void> => {
      if (familyBusy.value) return;

      familyBusy.value = true;
      familyError.value = null;
      familySuccess.value = null;

      try {
        await familyRepository.delete(member.id);
        familyMemberToDelete.value = null;
        familySuccess.value = `${member.name} wurde gelöscht.`;
        await loadFamilyMembers();
      } catch (err) {
        familyError.value =
          'Familienmitglied konnte nicht gelöscht werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        familyBusy.value = false;
      }
    };

    const refreshWeeklyPlan = async (): Promise<void> => {
      const refreshed = await weeklyRepository.getWeek(
        weeklyWeekStartDate.value
      );

      if (!refreshed) {
        throw new Error('Der Wochenplan konnte nicht erneut geladen werden.');
      }

      weeklyPlan.value = refreshed;
    };

    const loadWeeklyPlan = async (): Promise<void> => {
      weeklyLoading.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;
      weeklyPlan.value = null;

      try {
        await loadFamilyMembers();

        if (familyError.value) {
          throw new Error(familyError.value);
        }

        const planId = await weeklyRepository.getOrCreateWeek(
          weeklyWeekStartDate.value
        );
        const plan = await weeklyRepository.getWeek(
          weeklyWeekStartDate.value
        );

        if (!plan || plan.id !== planId) {
          throw new Error('Der Wochenplan konnte nicht geladen werden.');
        }

        weeklyPlan.value = plan;
        weeklyRecipeSelections.value = {};
        weeklyServingsDraft.value = {};
        weeklyWindowOffset.value = 0;
      } catch (err) {
        weeklyError.value =
          'Wochenplan konnte nicht geladen werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyLoading.value = false;
      }
    };


    const getWeeklyShuffleSlotRecipe = (
      proposal: ShuffleProposal<Recipe>,
      slot: ShuffleCategory,
    ): Recipe | null => proposal.slots[slot];

    const getWeeklyShuffleUnavailableMessage = (
      reason?: ShuffleUnavailableReason,
    ): string => reason
      ? getShuffleUnavailableMessage(reason)
      : 'Für diesen Platz ist kein passendes Rezept vorhanden.';

    const hasWeeklyShuffleCandidates = (
      proposal: ShuffleProposal<Recipe>,
    ): boolean => Object.values(proposal.slots).some(Boolean);

    const getRecentlyCookedRecipeIds = async (): Promise<string[]> => {
      if (!excludeRecentlyCooked.value) return [];

      const latestDates =
        await cookingHistoryRepository.getLatestCookedAtByRecipe(
          recipes.value.map(recipe => recipe.id),
        );

      const periodDays = Math.max(1, Math.round(recentlyCookedDays.value));
      const cutoff = Date.now() - periodDays * 24 * 60 * 60 * 1000;

      return [...latestDates.entries()]
        .filter(([, cookedAt]) => {
          const timestamp = Date.parse(cookedAt);
          return Number.isFinite(timestamp) && timestamp >= cutoff;
        })
        .map(([recipeId]) => recipeId);
    };

    const getShuffleMemberIds = async (): Promise<string[]> => {
      if (familyMembers.value.length === 0) {
        await loadFamilyMembers();
      }

      const availableIds = new Set(
        familyMembers.value.map(member => member.id)
      );

      const selectedIds = shuffleFamilyMemberIds.value.filter(
        id => availableIds.has(id)
      );

      if (selectedIds.length > 0) {
        shuffleFamilyMemberIds.value = selectedIds;
        return [...selectedIds];
      }

      // Beim ersten Öffnen sind automatisch alle Familienmitglieder
      // ausgewählt.
      const allMemberIds = familyMembers.value.map(member => member.id);
      shuffleFamilyMemberIds.value = [...allMemberIds];

      return allMemberIds;
    };

    const openShuffleSettings = async (): Promise<void> => {
      shuffleSettingsError.value = null;

      const memberIds = await getShuffleMemberIds();

      shuffleFamilyMemberIdsDraft.value = [...memberIds];
      excludeRecentlyCookedDraft.value =
        excludeRecentlyCooked.value;
      recentlyCookedDaysDraft.value =
        recentlyCookedDays.value;
      weeklyShuffleEnabledDraft.value = weeklyShuffleEnabled.value;
      shuffleIgnoreFamilyPreferencesDraft.value =
        shuffleIgnoreFamilyPreferences.value;

      showShuffleSettings.value = true;
    };

    const closeShuffleSettings = (): void => {
      showShuffleSettings.value = false;
      shuffleSettingsError.value = null;
    };

    const toggleShuffleMemberDraft = (memberId: string): void => {
      const current = shuffleFamilyMemberIdsDraft.value;

      shuffleFamilyMemberIdsDraft.value = current.includes(memberId)
        ? current.filter(id => id !== memberId)
        : [...current, memberId];
    };

    const applyShuffleSettings = (): void => {
      const availableIds = new Set(
        familyMembers.value.map(member => member.id)
      );

      const selectedIds = [
        ...new Set(shuffleFamilyMemberIdsDraft.value),
      ].filter(id => availableIds.has(id));

      if (
        selectedIds.length === 0 &&
        !shuffleIgnoreFamilyPreferencesDraft.value
      ) {
        shuffleSettingsError.value =
          'Bitte wähle mindestens eine Person aus oder aktiviere den Zufallsmodus ohne Vorlieben.';
        return;
      }

      const allowedPeriods = [3, 5, 7, 10, 14];

      shuffleFamilyMemberIds.value = selectedIds;
      excludeRecentlyCooked.value =
        excludeRecentlyCookedDraft.value;

      recentlyCookedDays.value = allowedPeriods.includes(
        recentlyCookedDaysDraft.value
      )
        ? recentlyCookedDaysDraft.value
        : 7;

      weeklyShuffleEnabled.value = weeklyShuffleEnabledDraft.value;
      shuffleIgnoreFamilyPreferences.value =
        shuffleIgnoreFamilyPreferencesDraft.value;

      try {
        window.localStorage.setItem(
          'familienkochbuch.weekly-shuffle-enabled',
          String(weeklyShuffleEnabled.value),
        );
        window.localStorage.setItem(
          'familienkochbuch.shuffle-ignore-preferences',
          String(shuffleIgnoreFamilyPreferences.value),
        );
      } catch {
        // Einstellungen bleiben in der aktuellen Sitzung aktiv.
      }

      closeShuffleSettings();
    };

    const hasUnconfirmedWeeklyShuffleDays = computed(() =>
      (weeklyPlan.value?.days ?? []).some(day =>
        canShufflePlanDate(day.plan_date)
      )
    );

    const startWeeklyShuffleForWeek = async (): Promise<void> => {
      const plan = weeklyPlan.value;

      if (
        !weeklyShuffleEnabled.value ||
        !plan ||
        weeklyBusy.value ||
        weeklyShuffleBusy.value
      ) return;

      const daysToPrepare = plan.days.filter(day =>
        canShufflePlanDate(day.plan_date)
      );

      if (daysToPrepare.length === 0) {
        weeklySuccess.value =
          'Alle Tage dieser Woche wurden bereits bestätigt.';
        return;
      }

      weeklyShuffleBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        // Standardmäßig werden die Vorlieben aller Familienmitglieder
        // berücksichtigt.
        const ignoreFamilyPreferences =
          shuffleIgnoreFamilyPreferences.value;

        const memberIds = ignoreFamilyPreferences
          ? []
          : await getShuffleMemberIds();

        if (!ignoreFamilyPreferences && memberIds.length === 0) {
          weeklyError.value =
            'Bitte lege zuerst Familienmitglieder an.';
          return;
        }

        const preferences = ignoreFamilyPreferences
          ? []
          : await familyRepository.getPreferencesForMembers(memberIds);

        const recentlyCookedRecipeIds =
          await getRecentlyCookedRecipeIds();

        const nextSessions = { ...weeklyShuffleSessions.value };

        for (const day of daysToPrepare) {
          nextSessions[day.plan_date] = {
            proposals: createShuffleProposals(
              recipes.value,
              memberIds,
              preferences,
              {
                recentlyCookedRecipeIds,
                ignoreFamilyPreferences,
              },
            ),
            familyMemberIds: [...memberIds],
            preferences: [...preferences],
            recentlyCookedRecipeIds: [...recentlyCookedRecipeIds],
            confirmedKey: null,
          };
        }

        weeklyShuffleSessions.value = nextSessions;

        weeklySuccess.value =
          `Vorschläge für ${daysToPrepare.length} noch offene Tage erstellt. ` +
          'Du kannst jeden Tag einzeln prüfen und bestätigen.';
      } catch (err) {
        weeklyError.value =
          'Wochenvorschläge konnten nicht erstellt werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyShuffleBusy.value = false;
      }
    };

    const startWeeklyShuffle = async (
      day: WeeklyPlanDay,
    ): Promise<void> => {
      if (weeklyBusy.value || weeklyShuffleBusy.value) return;

      if (!canShufflePlanDate(day.plan_date)) {
        weeklyError.value =
          'Für vergangene Tage können keine neuen Shuffle-Vorschläge erstellt werden.';
        return;
      }

      weeklyShuffleBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        // Laut Fachregel werden standardmäßig alle Familienmitglieder
        // berücksichtigt, nicht nur die Mitesser des gewählten Tages.
        const ignoreFamilyPreferences =
          shuffleIgnoreFamilyPreferences.value;

        const memberIds = ignoreFamilyPreferences
          ? []
          : await getShuffleMemberIds();

        if (!ignoreFamilyPreferences && memberIds.length === 0) {
          weeklyError.value =
            'Bitte lege zuerst Familienmitglieder an.';
          return;
        }

        const preferences = ignoreFamilyPreferences
          ? []
          : await familyRepository.getPreferencesForMembers(memberIds);

        const recentlyCookedRecipeIds =
          await getRecentlyCookedRecipeIds();

        const proposals = createShuffleProposals(
          recipes.value,
          memberIds,
          preferences,
          {
            recentlyCookedRecipeIds,
            ignoreFamilyPreferences,
          },
        );

        weeklyShuffleSessions.value = {
          ...weeklyShuffleSessions.value,
          [day.plan_date]: {
            proposals,
            familyMemberIds: memberIds,
            preferences,
            recentlyCookedRecipeIds,
            confirmedKey: null,
          },
        };
      } catch (err) {
        weeklyError.value =
          'Zufallsvorschläge konnten nicht erstellt werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyShuffleBusy.value = false;
      }
    };

    const startWeeklyShuffleForToday = async (): Promise<void> => {
      const plan = weeklyPlan.value;

      if (!plan || weeklyBusy.value || weeklyShuffleBusy.value) {
        return;
      }

      const today = getCurrentLocalDateIso();
      const dayIndex = plan.days.findIndex(
        day => day.plan_date === today
      );

      if (dayIndex < 0) {
        weeklyError.value =
          'Der heutige Tag ist im aktuellen Wochenplan nicht vorhanden.';
        return;
      }

      weeklyWindowOffset.value = dayIndex;
      weeklyExpandedSlots.value = {};
      weeklyRecipePicker.value = null;

      await startWeeklyShuffle(plan.days[dayIndex]);
    };

    const reshuffleWeeklyProposalCategory = (
      planDate: string,
      proposalKey: ShuffleProposalKey,
      category: ShuffleCategory,
    ): void => {
      const session = weeklyShuffleSessions.value[planDate];

      if (
        !session ||
        !canShufflePlanDate(planDate) ||
        weeklyBusy.value ||
        weeklyShuffleBusy.value
      ) {
        return;
      }

      const proposal = session.proposals.find(
        item => item.key === proposalKey,
      );

      if (!proposal) return;

      const remixed = reshuffleProposalCategory(
        proposal,
        category,
        recipes.value,
        session.familyMemberIds,
        session.preferences,
        {
          recentlyCookedRecipeIds: session.recentlyCookedRecipeIds,
          ignoreFamilyPreferences: session.familyMemberIds.length === 0,
        },
      );

      weeklyShuffleSessions.value = {
        ...weeklyShuffleSessions.value,
        [planDate]: {
          ...session,
          proposals: session.proposals.map(item =>
            item.key === proposalKey ? remixed : item
          ),
        },
      };

      weeklyError.value = null;
    };

    const acceptWeeklyShuffleProposal = async (
      day: WeeklyPlanDay,
      proposal: ShuffleProposal<Recipe>,
    ): Promise<void> => {
      if (!weeklyPlan.value || weeklyBusy.value || weeklyShuffleBusy.value) {
        return;
      }

      const session = weeklyShuffleSessions.value[day.plan_date];

      if (!session || !canShufflePlanDate(day.plan_date)) return;

      if (day.attendees.length === 0) {
        weeklyError.value =
          'Bitte wähle zuerst mindestens eine mitessende Person für diesen Tag aus.';
        return;
      }

      if (day.attendees.length > 100) {
        weeklyError.value =
          'Die Teilnehmerzahl ist zu hoch für eine automatische Portionsvorgabe.';
        return;
      }

      const memberIds = [...new Set(day.attendees)];

      const items: PlannedMenuItemInput[] = [
        { slot: 'soup', recipe: proposal.slots.soup },
        { slot: 'main', recipe: proposal.slots.main },
        { slot: 'side', recipe: proposal.slots.side },
      ]
        .filter(
          (entry): entry is {
            slot: PlanSlot;
            recipe: Recipe;
          } => entry.recipe !== null,
        )
        .map(entry => ({
          slot: entry.slot,
          recipeId: entry.recipe.id,
          servings: memberIds.length,
          memberIds,
        }));

      if (items.length === 0) {
        weeklyError.value =
          'Dieser Vorschlag enthält kein passendes Gericht und kann nicht übernommen werden.';
        return;
      }

      weeklyBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        await weeklyRepository.saveDayMenu(
          weeklyPlan.value.id,
          day.plan_date,
          items,
          proposal.key,
        );

        // Direkt nach erfolgreichem Commit sperren. Ein Fehler beim
        // anschließenden Neuladen darf keine zweite Übernahme ermöglichen.
        // Die bestätigte Auswahl bleibt im Repository gespeichert.
        // Die drei offenen Vorschlagskarten werden aus der Ansicht entfernt.
        day.shuffleConfirmedProposalKey = proposal.key;

        const remainingSessions = {
          ...weeklyShuffleSessions.value,
        };

        delete remainingSessions[day.plan_date];
        weeklyShuffleSessions.value = remainingSessions;

        const unchangedSlots = items.length < 3
          ? ' Nicht verfügbare Kategorien wurden nicht verändert.'
          : '';

        weeklySuccess.value =
          `Vorschlag ${proposal.key} wurde für ` +
          `${formatWeeklyDay(day.plan_date)} übernommen.${unchangedSlots}`;

        try {
          await refreshWeeklyPlan();
        } catch (refreshError) {
          weeklyError.value =
            'Der Vorschlag wurde gespeichert, aber die Anzeige konnte nicht ' +
            'aktualisiert werden: ' +
            (refreshError instanceof Error
              ? refreshError.message
              : String(refreshError));
        }
      } catch (err) {
        weeklyError.value =
          'Der Vorschlag konnte nicht übernommen werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyBusy.value = false;
      }
    };

    const loadCookingHistory = async (): Promise<void> => {
      cookingHistoryLoading.value = true;
      cookingHistoryError.value = null;

      try {
        cookingHistory.value =
          await cookingHistoryRepository.getRecentHistory(500);
      } catch (err) {
        cookingHistoryError.value =
          'Kochhistorie konnte nicht geladen werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        cookingHistoryLoading.value = false;
      }
    };

    const openCookingHistoryView = (): void => {
      const today = getCurrentLocalDateIso();

      currentView.value = 'history';
      historyViewLevel.value = 'day';
      historyCalendarMonth.value = today.slice(0, 7);
      selectedHistoryWeekStart.value = getHistoryWeekStart(today);
      selectedHistoryDate.value = today;
      showManualHistoryForm.value = false;
      cookingHistorySuccess.value = null;
      cookingHistoryError.value = null;
      historyDeleteTargetId.value = null;
      cancelEditCookingHistoryEntry();
      void loadCookingHistory();
    };

    const changeHistoryMonth = (amount: number): void => {
      const [year, month] = historyCalendarMonth.value.split('-').map(Number);
      const next = new Date(year, month - 1 + amount, 1, 12);

      historyCalendarMonth.value = [
        next.getFullYear(),
        String(next.getMonth() + 1).padStart(2, '0'),
      ].join('-');
    };

    const openHistoryWeek = (weekStart: string): void => {
      selectedHistoryWeekStart.value = weekStart;
      selectedHistoryDate.value = null;
      historyViewLevel.value = 'week';
    };

    const changeHistoryWeek = (amount: number): void => {
      if (!selectedHistoryWeekStart.value) return;
      selectedHistoryWeekStart.value = addHistoryDays(
        selectedHistoryWeekStart.value,
        amount * 7,
      );
      historyCalendarMonth.value =
        selectedHistoryWeekStart.value.slice(0, 7);
    };

    const openHistoryDay = (date: string): void => {
      selectedHistoryDate.value = date;
      selectedHistoryWeekStart.value = getHistoryWeekStart(date);
      historyCalendarMonth.value = date.slice(0, 7);
      historyViewLevel.value = 'day';
    };

    const changeHistoryDay = (amount: number): void => {
      const current = selectedHistoryDate.value ?? getCurrentLocalDateIso();
      openHistoryDay(addHistoryDays(current, amount));
    };

    const goHistoryToday = (): void => {
      openHistoryDay(getCurrentLocalDateIso());
    };

    const backHistoryToWeek = (): void => {
      historyViewLevel.value = 'week';
      selectedHistoryDate.value = null;
    };

    const backHistoryToMonth = (): void => {
      historyViewLevel.value = 'month';
      selectedHistoryWeekStart.value = null;
      selectedHistoryDate.value = null;
    };

    const openManualHistoryForm = (): void => {
      cookingHistoryError.value = null;
      cookingHistorySuccess.value = null;
      showManualHistoryForm.value = true;
    };

    const closeManualHistoryForm = (): void => {
      showManualHistoryForm.value = false;
    };

    const formatCookingHistoryDate = (value: string): string => {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return 'Ungültiges Datum';

      return new Intl.DateTimeFormat('de-DE', {
        weekday: 'long',
        day: '2-digit',
        month: 'long',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(date);
    };

    const formatLastCookedDate = (value: string): string => {
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "Datum unbekannt";

      return new Intl.DateTimeFormat("de-DE", {
        day: "2-digit",
        month: "long",
        year: "numeric",
      }).format(date);
    };

    const updateManualHistoryRecipe = (): void => {
      const recipe = recipes.value.find(
        item => item.id === manualHistoryRecipeId.value
      );
      manualHistoryServings.value = recipe
        ? String(recipe.default_servings)
        : '';
    };

    const addManualCookingHistoryEntry = async (): Promise<void> => {
      if (cookingHistoryBusy.value) return;

      const recipe = recipes.value.find(
        item => item.id === manualHistoryRecipeId.value
      );

      if (!recipe) {
        cookingHistoryError.value = 'Bitte wähle ein Rezept aus.';
        return;
      }

      if (!manualHistoryCookedAt.value) {
        cookingHistoryError.value = 'Bitte gib das Kochdatum an.';
        return;
      }

      const dateValue = new Date(manualHistoryCookedAt.value);
      if (Number.isNaN(dateValue.getTime())) {
        cookingHistoryError.value = 'Das Kochdatum ist ungültig.';
        return;
      }

      const servingsInput = manualHistoryServings.value.trim();
      const servings = servingsInput ? Number(servingsInput) : null;

      if (
        servings !== null &&
        (!Number.isInteger(servings) || servings < 1 || servings > 100)
      ) {
        cookingHistoryError.value =
          'Die Portionszahl muss leer bleiben oder eine ganze Zahl zwischen 1 und 100 sein.';
        return;
      }

      cookingHistoryBusy.value = true;
      cookingHistoryError.value = null;
      cookingHistorySuccess.value = null;

      try {
        await cookingHistoryRepository.createManualEvent(recipe.id, {
          cookedAt: manualHistoryCookedAt.value,
          servings,
          cookedByMemberId: manualHistoryCookedByMemberId.value || null,
        });

        cookingHistory.value =
          await cookingHistoryRepository.getRecentHistory(500);

        cookingHistorySuccess.value =
          `${recipe.name} wurde in der Kochhistorie gespeichert.`;

        const savedDate = manualHistoryCookedAt.value.slice(0, 10);
        historyCalendarMonth.value = savedDate.slice(0, 7);
        selectedHistoryWeekStart.value = getHistoryWeekStart(savedDate);
        selectedHistoryDate.value = savedDate;
        historyViewLevel.value = 'day';
        showManualHistoryForm.value = false;

        manualHistoryRecipeId.value = '';
        manualHistoryCookedAt.value = `${getCurrentLocalDateIso()}T12:00`;
        manualHistoryServings.value = '';
        manualHistoryCookedByMemberId.value = '';
      } catch (err) {
        cookingHistoryError.value =
          'Der Historieneintrag konnte nicht gespeichert werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        cookingHistoryBusy.value = false;
      }
    };

    const startEditCookingHistoryEntry = (
      entry: CookingHistoryEntry,
    ): void => {
      const date = new Date(entry.cooked_at);

      if (Number.isNaN(date.getTime())) {
        cookingHistoryError.value =
          'Das gespeicherte Kochdatum ist ungültig und kann nicht bearbeitet werden.';
        return;
      }

      const pad = (value: number): string =>
        String(value).padStart(2, '0');

      historyEditTargetId.value = entry.id;
      historyDeleteTargetId.value = null;
      historyEditCookedAt.value =
        `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
        `T${pad(date.getHours())}:${pad(date.getMinutes())}`;
      historyEditServings.value =
        entry.servings === null ? '' : String(entry.servings);
      historyEditCookedByMemberId.value =
        entry.cooked_by_member_id ?? '';
      cookingHistoryError.value = null;
    };

    const cancelEditCookingHistoryEntry = (): void => {
      historyEditTargetId.value = null;
      historyEditCookedAt.value = '';
      historyEditServings.value = '';
      historyEditCookedByMemberId.value = '';
    };

    const saveCookingHistoryEntry = async (
      entry: CookingHistoryEntry,
    ): Promise<void> => {
      if (
        cookingHistoryBusy.value ||
        historyEditTargetId.value !== entry.id
      ) return;

      if (!historyEditCookedAt.value) {
        cookingHistoryError.value =
          'Bitte gib Datum und Uhrzeit an.';
        return;
      }

      const cookedAt = new Date(historyEditCookedAt.value);

      if (Number.isNaN(cookedAt.getTime())) {
        cookingHistoryError.value =
          'Datum oder Uhrzeit sind ungültig.';
        return;
      }

      const servingsInput = historyEditServings.value.trim();
      const servings = servingsInput ? Number(servingsInput) : null;

      if (
        servings !== null &&
        (!Number.isInteger(servings) || servings < 1 || servings > 100)
      ) {
        cookingHistoryError.value =
          'Die Portionszahl muss leer bleiben oder eine ganze Zahl zwischen 1 und 100 sein.';
        return;
      }

      cookingHistoryBusy.value = true;
      cookingHistoryError.value = null;
      cookingHistorySuccess.value = null;

      try {
        const updated = await cookingHistoryRepository.updateEvent(
          entry.id,
          {
            cookedAt: cookedAt.toISOString(),
            servings,
            cookedByMemberId:
              historyEditCookedByMemberId.value || null,
          },
        );

        if (!updated) {
          cookingHistoryError.value =
            'Der Historieneintrag wurde nicht mehr gefunden.';
          return;
        }

        cookingHistory.value =
          await cookingHistoryRepository.getRecentHistory(500);

        cancelEditCookingHistoryEntry();
        cookingHistorySuccess.value =
          `Der Eintrag für ${entry.recipe_name} wurde aktualisiert.`;
      } catch (err) {
        cookingHistoryError.value =
          'Der Historieneintrag konnte nicht bearbeitet werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        cookingHistoryBusy.value = false;
      }
    };

    const deleteCookingHistoryEntry = async (
      entry: CookingHistoryEntry,
    ): Promise<void> => {
      if (cookingHistoryBusy.value) return;

      if (entry.planned_item_id !== null) {
        cookingHistoryError.value =
          'Dieser Eintrag ist mit dem Wochenplan verknüpft. ' +
          'Bitte nutze dort die Rückgängig-Funktion.';
        return;
      }

      cookingHistoryBusy.value = true;
      cookingHistoryError.value = null;
      cookingHistorySuccess.value = null;

      try {
        const deleted =
          await cookingHistoryRepository.deleteUnlinkedEvent(entry.id);

        if (!deleted) {
          cookingHistorySuccess.value =
            'Der Eintrag war bereits nicht mehr vorhanden.';
        } else {
          cookingHistorySuccess.value = 'Historieneintrag wurde gelöscht.';
        }

        historyDeleteTargetId.value = null;
        cookingHistory.value =
          await cookingHistoryRepository.getRecentHistory(500);
      } catch (err) {
        cookingHistoryError.value =
          'Der Historieneintrag konnte nicht gelöscht werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        cookingHistoryBusy.value = false;
      }
    };

    const openTodayView = (): void => {
      error.value = null;
      currentView.value = 'today';

      // Immer die aktuelle Woche laden, nicht eine zuvor ausgewählte Woche.
      weeklyWeekStartDate.value = getCurrentMondayIso();
      weeklyWindowOffset.value = 0;

      void loadWeeklyPlan();
    };

    const openTodayPlannedRecipe = async (
      slot: PlanSlot,
    ): Promise<void> => {
      const item = getTodayDisplayedPlanItem(slot);
      if (!item) return;

      const recipe =
        recipes.value.find(candidate => candidate.id === item.recipe_id) ??
        archivedRecipes.value.find(candidate => candidate.id === item.recipe_id);

      if (!recipe) {
        weeklyError.value =
          'Das Rezept dieses Planeintrags konnte nicht gefunden werden.';
        return;
      }

      currentView.value = 'recipes';
      await openRecipe(recipe);
    };

    const openWeeklyPlanView = (): void => {
      currentView.value = 'weekly';

      // Beim Öffnen über das Hauptmenü mit der aktuellen Woche beginnen.
      weeklyWeekStartDate.value = getCurrentMondayIso();
      weeklyWindowOffset.value = 0;

      void loadWeeklyPlan();
    };

    const shiftWeeklyWindow = (amount: number): void => {
      weeklyWindowOffset.value = Math.min(
        6,
        Math.max(0, weeklyWindowOffset.value + amount)
      );
      weeklyExpandedSlots.value = {};
      weeklyRecipePicker.value = null;
      weeklySuccess.value = null;
    };

    const handleWeekTouchStart = (event: TouchEvent): void => {
      weeklyTouchStartX = event.changedTouches[0]?.clientX ?? null;
    };

    const handleWeekTouchEnd = (event: TouchEvent): void => {
      if (weeklyTouchStartX === null) return;

      const endX = event.changedTouches[0]?.clientX ?? weeklyTouchStartX;
      const difference = endX - weeklyTouchStartX;
      weeklyTouchStartX = null;

      if (Math.abs(difference) < 55) return;
      shiftWeeklyWindow(difference < 0 ? 1 : -1);
    };

    const weeklyItemAttendeeIds = (
      day: WeeklyPlanDay,
      slot: PlanSlot
    ): string[] => {
      const key = weeklySlotKey(day.plan_date, slot);
      return weeklyItemAttendeesDraft.value[key] ??
        getWeeklyPlanItem(day, slot)?.attendees ??
        day.attendees;
    };

    const toggleWeeklyItemAttendee = (
      day: WeeklyPlanDay,
      slot: PlanSlot,
      memberId: string,
      event: Event
    ): void => {
      const key = weeklySlotKey(day.plan_date, slot);
      const checked = (event.target as HTMLInputElement).checked;
      const current = weeklyItemAttendeeIds(day, slot);
      const next = checked
        ? [...new Set([...current, memberId])]
        : current.filter(id => id !== memberId);

      weeklyItemAttendeesDraft.value = {
        ...weeklyItemAttendeesDraft.value,
        [key]: next,
      };

      // Automatischer Portionsvorschlag. Das Zahlenfeld bleibt danach änderbar.
      weeklyServingsDraft.value = {
        ...weeklyServingsDraft.value,
        [key]: next.length,
      };
    };

    const openWeeklyRecipePicker = (
      day: WeeklyPlanDay,
      slot: PlanSlot
    ): void => {
      const key = weeklySlotKey(day.plan_date, slot);
      const existing = getWeeklyPlanItem(day, slot);
      const attendees = existing
        ? [...existing.attendees]
        : [...day.attendees];

      if (existing) {
        weeklyRecipeSelections.value = {
          ...weeklyRecipeSelections.value,
          [key]: existing.recipe_id,
        };
      } else {
        const selections = { ...weeklyRecipeSelections.value };
        delete selections[key];
        weeklyRecipeSelections.value = selections;
      }

      weeklyItemAttendeesDraft.value = {
        ...weeklyItemAttendeesDraft.value,
        [key]: attendees,
      };
      weeklyServingsDraft.value = {
        ...weeklyServingsDraft.value,
        [key]: existing?.servings ?? attendees.length,
      };

      weeklyRecipePicker.value = {
        planDate: day.plan_date,
        slot,
        recipeId: existing?.recipe_id ?? null,
      };
      weeklyError.value = null;
    };

    const closeWeeklyRecipePicker = (): void => {
      weeklyRecipePicker.value = null;
    };

    const chooseWeeklyRecipe = (recipe: Recipe): void => {
      const picker = weeklyRecipePicker.value;
      if (!picker || !weeklyPlan.value) return;

      const day = weeklyPlan.value.days.find(
        item => item.plan_date === picker.planDate
      );

      if (!day) {
        weeklyRecipePicker.value = null;
        return;
      }

      const key = weeklySlotKey(picker.planDate, picker.slot);
      const attendees = [...weeklyItemAttendeeIds(day, picker.slot)];

      weeklyRecipeSelections.value = {
        ...weeklyRecipeSelections.value,
        [key]: recipe.id,
      };
      weeklyItemAttendeesDraft.value = {
        ...weeklyItemAttendeesDraft.value,
        [key]: attendees,
      };
      weeklyServingsDraft.value = {
        ...weeklyServingsDraft.value,
        [key]: attendees.length,
      };
      weeklyExpandedSlots.value = { [key]: true };
      // Das Auswahlfenster bleibt geöffnet und wechselt zur Detailansicht.
      weeklyRecipePicker.value = {
        ...picker,
        recipeId: recipe.id,
      };
      weeklyError.value = null;
    };

    const showWeeklyRecipeChoices = (): void => {
      if (!weeklyRecipePicker.value) return;
      weeklyRecipePicker.value = {
        ...weeklyRecipePicker.value,
        recipeId: null,
      };
      weeklyError.value = null;
    };

    const toggleWeeklyAttendees = (date: string): void => {
      const isExpanded = Boolean(weeklyAttendeesExpanded.value[date]);
      weeklyAttendeesExpanded.value = {
        ...weeklyAttendeesExpanded.value,
        [date]: !isExpanded,
      };
    };

    const isWeeklySlotEditorOpen = (
      date: string,
      slot: PlanSlot
    ): boolean => Boolean(
      weeklyExpandedSlots.value[weeklySlotKey(date, slot)]
    );

    const toggleWeeklySlotEditor = (
      day: WeeklyPlanDay,
      slot: PlanSlot
    ): void => {
      const key = weeklySlotKey(day.plan_date, slot);
      const isExpanded = isWeeklySlotEditorOpen(day.plan_date, slot);

      if (!isExpanded) {
        const existing = getWeeklyPlanItem(day, slot);

        weeklyRecipeSelections.value = {
          ...weeklyRecipeSelections.value,
          [key]: existing?.recipe_id ?? '',
        };

        weeklyServingsDraft.value = {
          ...weeklyServingsDraft.value,
          [key]: existing?.servings ?? weeklyServingsValue(day, slot),
        };
        weeklyItemAttendeesDraft.value = {
          ...weeklyItemAttendeesDraft.value,
          [key]: existing?.attendees ?? [...day.attendees],
        };

        // Immer nur einen Bearbeitungsbereich gleichzeitig öffnen.
        weeklyExpandedSlots.value = { [key]: true };
      } else {
        weeklyExpandedSlots.value = {
          ...weeklyExpandedSlots.value,
          [key]: false,
        };
      }
    };

    const cancelWeeklySlotEdit = (
      date: string,
      slot: PlanSlot
    ): void => {
      const key = weeklySlotKey(date, slot);
      const selections = { ...weeklyRecipeSelections.value };
      const servings = { ...weeklyServingsDraft.value };
      const attendees = { ...weeklyItemAttendeesDraft.value };

      delete selections[key];
      delete servings[key];
      delete attendees[key];

      weeklyRecipeSelections.value = selections;
      weeklyServingsDraft.value = servings;
      weeklyItemAttendeesDraft.value = attendees;
      weeklyExpandedSlots.value = {
        ...weeklyExpandedSlots.value,
        [key]: false,
      };
    };

    const toggleWeeklyAttendee = async (
      day: WeeklyPlanDay,
      memberId: string,
      event: Event
    ): Promise<void> => {
      if (!weeklyPlan.value || weeklyBusy.value) return;

      const checked = (event.target as HTMLInputElement).checked;
      const nextAttendees = checked
        ? [...new Set([...day.attendees, memberId])]
        : day.attendees.filter(id => id !== memberId);

      weeklyBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        await weeklyRepository.setDayAttendees(
          weeklyPlan.value.id,
          day.plan_date,
          nextAttendees
        );
        day.attendees = nextAttendees;
      } catch (err) {
        weeklyError.value =
          'Teilnehmerauswahl konnte nicht gespeichert werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyBusy.value = false;
      }
    };

    const setWeeklyRecipeSelection = (
      date: string,
      slot: PlanSlot,
      event: Event
    ): void => {
      const key = weeklySlotKey(date, slot);
      const recipeId = (event.target as HTMLSelectElement).value;
      weeklyRecipeSelections.value[key] = recipeId;

      const recipe = recipes.value.find(item => item.id === recipeId);
      if (recipe) {
        const portions = Number(recipe.default_servings);
        weeklyServingsDraft.value[key] =
          Number.isFinite(portions) && portions > 0
            ? Math.round(portions)
            : 4;
      }
    };

    const setWeeklyServings = (
      date: string,
      slot: PlanSlot,
      event: Event
    ): void => {
      const key = weeklySlotKey(date, slot);
      const value = Number((event.target as HTMLInputElement).value);

      if (Number.isFinite(value)) {
        weeklyServingsDraft.value[key] = value;
      }
    };

    const saveWeeklyPlanItem = async (
      day: WeeklyPlanDay,
      slot: PlanSlot
    ): Promise<void> => {
      if (!weeklyPlan.value || weeklyBusy.value) return;

      const recipeId = weeklyRecipeSelectionValue(day, slot);
      if (!recipeId) {
        weeklyError.value = 'Bitte zuerst ein Rezept auswählen.';
        return;
      }

      const memberIds = weeklyItemAttendeeIds(day, slot);
      if (memberIds.length === 0) {
        weeklyError.value =
          'Bitte wähle mindestens eine Person für dieses Gericht aus.';
        return;
      }

      const servings = Number(weeklyServingsValue(day, slot));

      if (!Number.isInteger(servings) || servings < 1 || servings > 100) {
        weeklyError.value =
          'Die Portionszahl muss eine ganze Zahl zwischen 1 und 100 sein.';
        return;
      }

      weeklyBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        await weeklyRepository.savePlannedItem(
          weeklyPlan.value.id,
          day.plan_date,
          slot,
          recipeId,
          servings,
          memberIds
        );

        await refreshWeeklyPlan();

        const key = weeklySlotKey(day.plan_date, slot);
        const selections = { ...weeklyRecipeSelections.value };
        const servingsDraft = { ...weeklyServingsDraft.value };
        const attendeesDraft = { ...weeklyItemAttendeesDraft.value };

        delete selections[key];
        delete servingsDraft[key];
        delete attendeesDraft[key];

        weeklyRecipeSelections.value = selections;
        weeklyServingsDraft.value = servingsDraft;
        weeklyItemAttendeesDraft.value = attendeesDraft;
        weeklyExpandedSlots.value = {
          ...weeklyExpandedSlots.value,
          [key]: false,
        };
        weeklyRecipePicker.value = null;
        weeklySuccess.value =
          `${recipeNameForId(recipeId)} wurde für ${formatWeeklyDay(day.plan_date)} gespeichert.`;
      } catch (err) {
        weeklyError.value =
          'Planeintrag konnte nicht gespeichert werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyBusy.value = false;
      }
    };

    const removeWeeklyPlanItem = async (
      day: WeeklyPlanDay,
      slot: PlanSlot
    ): Promise<void> => {
      if (weeklyBusy.value) return;

      const existing = getWeeklyPlanItem(day, slot);
      if (!existing) return;

      weeklyBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        await weeklyRepository.removePlannedItem(existing.id);
        await refreshWeeklyPlan();
        weeklyRecipePicker.value = null;

        const key = weeklySlotKey(day.plan_date, slot);
        delete weeklyRecipeSelections.value[key];
        delete weeklyServingsDraft.value[key];
        delete weeklyItemAttendeesDraft.value[key];
        weeklyExpandedSlots.value = {
          ...weeklyExpandedSlots.value,
          [key]: false,
        };

        weeklySuccess.value = 'Planeintrag wurde entfernt.';
      } catch (err) {
        weeklyError.value =
          'Planeintrag konnte nicht entfernt werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyBusy.value = false;
      }
    };

    const markWeeklyPlanItemCooked = async (
      day: WeeklyPlanDay,
      slot: PlanSlot,
    ): Promise<void> => {
      if (weeklyBusy.value) return;

      const item = getWeeklyPlanItem(day, slot);
      if (!item) return;

      weeklyBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        await cookingHistoryRepository.markPlannedItemCooked(item.id, {
          servings: item.servings,
        });

        try {
          await refreshWeeklyPlan();
          weeklySuccess.value =
            `${recipeNameForId(item.recipe_id)} wurde als gekocht markiert.`;
        } catch (refreshError) {
          weeklyError.value =
            'Die Gekocht-Markierung wurde gespeichert, aber der Wochenplan ' +
            'konnte nicht aktualisiert werden: ' +
            (refreshError instanceof Error
              ? refreshError.message
              : String(refreshError));
        }
      } catch (err) {
        weeklyError.value =
          'Das Gericht konnte nicht als gekocht markiert werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyBusy.value = false;
      }
    };

    const undoWeeklyPlanItemCooked = async (
      day: WeeklyPlanDay,
      slot: PlanSlot,
    ): Promise<void> => {
      if (weeklyBusy.value) return;

      const item = getWeeklyDisplayedPlanItem(day, slot);
      if (!item || item.status !== 'cooked') return;

      weeklyBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        const result =
          await cookingHistoryRepository.undoPlannedItemCooked(item.id);

        if (result === 'plan-not-found') {
          weeklyError.value =
            'Der ursprüngliche Planeintrag wurde nicht gefunden. ' +
            'Der Historieneintrag bleibt erhalten und wurde nicht gelöscht.';
          return;
        }

        if (result === 'not-cooked') {
          await refreshWeeklyPlan();
          weeklySuccess.value =
            'Der Planeintrag war bereits nicht mehr als gekocht markiert.';
          return;
        }

        try {
          await refreshWeeklyPlan();
          weeklySuccess.value =
            'Die Gekocht-Markierung wurde rückgängig gemacht. ' +
            'Das Gericht ist wieder als geplant eingetragen.';
        } catch (refreshError) {
          weeklyError.value =
            'Die Rückgängigmachung wurde gespeichert, aber der Wochenplan ' +
            'konnte nicht aktualisiert werden: ' +
            (refreshError instanceof Error
              ? refreshError.message
              : String(refreshError));
        }
      } catch (err) {
        weeklyError.value =
          'Die Gekocht-Markierung konnte nicht rückgängig gemacht werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyBusy.value = false;
      }
    };

    const handleAppBack = (): void => {
      // Während laufender Speicher- und Fotooperationen nicht navigieren.
      if (
        photoBusy.value ||
        familyBusy.value ||
        weeklyBusy.value ||
        weeklyShuffleBusy.value ||
        cookingHistoryBusy.value ||
        servingsSaveBusy.value
      ) {
        return;
      }

      // Zuerst das jeweils oberste Fenster schließen.
      if (showShuffleSettings.value) {
        showShuffleSettings.value = false;
        shuffleSettingsError.value = null;
        return;
      }

      if (weeklyRecipePicker.value) {
        closeWeeklyRecipePicker();
        return;
      }

      if (showDeleteConfirm.value) {
        cancelDelete();
        return;
      }

      if (familyMemberToDelete.value) {
        cancelFamilyMemberDelete();
        return;
      }

      if (historyDeleteTargetId.value) {
        historyDeleteTargetId.value = null;
        return;
      }

      if (showManualHistoryForm.value) {
        closeManualHistoryForm();
        return;
      }

      if (historyEditTargetId.value) {
        cancelEditCookingHistoryEntry();
        return;
      }

      if (showCreateForm.value) {
        void cancelCreate();
        return;
      }

      if (showEditForm.value) {
        void cancelEdit();
        return;
      }

      if (editingFamilyMemberId.value) {
        cancelFamilyEdit();
        return;
      }

      if (showServingsLimitEditor.value) {
        showServingsLimitEditor.value = false;
        return;
      }

      if (selectedRecipe.value) {
        closeDetail();
        return;
      }

      if (showFilterPanel.value) {
        showFilterPanel.value = false;
        return;
      }

      // Aufgeklappte Bereiche zuerst einklappen.
      if (currentView.value === 'weekly') {
        const hasExpandedAttendees =
          Object.values(weeklyAttendeesExpanded.value).some(Boolean);
        const hasExpandedSlots =
          Object.values(weeklyExpandedSlots.value).some(Boolean);

        if (hasExpandedAttendees || hasExpandedSlots) {
          weeklyAttendeesExpanded.value = {};
          weeklyExpandedSlots.value = {};
          return;
        }
      }

      // In der Kochhistorie stufenweise zurückgehen.
      if (currentView.value === 'history') {
        if (historyViewLevel.value === 'day') {
          backHistoryToWeek();
          return;
        }

        if (historyViewLevel.value === 'week') {
          backHistoryToMonth();
          return;
        }
      }

      // Unteransicht verlassen und zum Hauptmenü zurückkehren.
      if (currentView.value !== 'home') {
        goHome();
        return;
      }

      // Erst auf dem Hauptmenü wird die Android-App beendet.
      void App.exitApp().catch(err => {
        console.warn(
          'Die App konnte nicht regulär beendet werden:',
          err
        );
      });
    };

    // Automatischer Tagesabschluss:
    // - beim App-Start,
    // - bei Rückkehr in den Vordergrund,
    // - am nächsten lokalen Tageswechsel.
    let automaticDayCloseTimer: number | null = null;
    let automaticDayCloseActive = true;
    let automaticDayCloseRunning = false;

    const runAutomaticDayClose = async (): Promise<void> => {
      if (automaticDayCloseRunning) return;

      automaticDayCloseRunning = true;

      try {
        const archivedCount =
          await cookingHistoryRepository.archivePastPlannedItems(
            getCurrentLocalDateIso(),
          );

        // Bei einem Tageswechsel auch die Heute-Ansicht aktualisieren.
        if (currentView.value === 'today') {
          weeklyWeekStartDate.value = getCurrentMondayIso();
          await loadWeeklyPlan();
        }

        if (archivedCount > 0) {
          if (currentView.value === 'history') {
            await loadCookingHistory();
          }

          if (currentView.value === 'weekly' && weeklyPlan.value) {
            await refreshWeeklyPlan();
          }
        }
      } catch (err) {
        console.error(
          'Der automatische Tagesabschluss ist fehlgeschlagen:',
          err,
        );
      } finally {
        automaticDayCloseRunning = false;
      }
    };

    const clearAutomaticDayCloseTimer = (): void => {
      if (automaticDayCloseTimer !== null) {
        window.clearTimeout(automaticDayCloseTimer);
        automaticDayCloseTimer = null;
      }
    };

    const scheduleAutomaticDayClose = (): void => {
      clearAutomaticDayCloseTimer();

      if (!automaticDayCloseActive) return;

      const now = new Date();
      const nextLocalMidnight = new Date(now);

      // Eine Sekunde nach dem lokalen Tageswechsel ausführen.
      // setHours berücksichtigt auch Sommer- und Winterzeit.
      nextLocalMidnight.setHours(24, 0, 1, 0);

      const delay = Math.max(
        1000,
        nextLocalMidnight.getTime() - now.getTime(),
      );

      automaticDayCloseTimer = window.setTimeout(() => {
        automaticDayCloseTimer = null;

        void runAutomaticDayClose().finally(() => {
          scheduleAutomaticDayClose();
        });
      }, delay);
    };

    // Listener bereits während der Komponenteninitialisierung registrieren.
    let restoredListenerDisposed = false;
    let restoredListenerHandle: { remove: () => Promise<void> } | null = null;

    void App.addListener(
      'appRestoredResult',
      handleRestoredPhotoResult
    )
      .then(handle => {
        if (restoredListenerDisposed) {
          void handle.remove();
        } else {
          restoredListenerHandle = handle;
        }
      })
      .catch(err => {
        console.warn(
          'Der Android-Wiederherstellungslistener konnte nicht registriert werden:',
          err
        );
      });

    // Android-Zurück-Taste und Zurück-Geste.
    let backButtonListenerDisposed = false;
    let backButtonListenerHandle: {
      remove: () => Promise<void>
    } | null = null;

    void App.addListener('backButton', () => {
      handleAppBack();
    })
      .then(handle => {
        if (backButtonListenerDisposed) {
          void handle.remove();
        } else {
          backButtonListenerHandle = handle;
        }
      })
      .catch(err => {
        console.warn(
          'Der Android-Zurück-Listener konnte nicht registriert werden:',
          err
        );
      });

    // Beim Wechsel in den Vordergrund verpasste Tagesabschlüsse nachholen.
    let appStateListenerDisposed = false;
    let appStateListenerHandle: {
      remove: () => Promise<void>
    } | null = null;

    void App.addListener('appStateChange', ({ isActive }) => {
      automaticDayCloseActive = isActive;

      if (isActive) {
        void runAutomaticDayClose();
        scheduleAutomaticDayClose();
      } else {
        clearAutomaticDayCloseTimer();
      }
    })
      .then(handle => {
        if (appStateListenerDisposed) {
          void handle.remove();
        } else {
          appStateListenerHandle = handle;
        }
      })
      .catch(err => {
        console.warn(
          'Der App-Status-Listener konnte nicht registriert werden:',
          err,
        );
      });

    onUnmounted(() => {
      restoredListenerDisposed = true;
      if (restoredListenerHandle) {
        void restoredListenerHandle.remove();
      }

      backButtonListenerDisposed = true;
      if (backButtonListenerHandle) {
        void backButtonListenerHandle.remove();
      }

      appStateListenerDisposed = true;
      if (appStateListenerHandle) {
        void appStateListenerHandle.remove();
      }

      automaticDayCloseActive = false;
      clearAutomaticDayCloseTimer();
    });

    // Rezepte nach dem Mounten der App laden.
    onMounted(() => {
      void loadRecipes();
      void loadFamilyMembers();

      // Verpasste Tagesabschlüsse beim Öffnen nachholen.
      void runAutomaticDayClose();

      // Den nächsten lokalen Tageswechsel überwachen.
      scheduleAutomaticDayClose();
    });

    return {
      currentView,
      goHome,
      handleAppBack,
      openFamilyView,
      openRecipeView,
      openTodayView,
      openTodayPlannedRecipe,
      openWeeklyPlanView,
      openCookingHistoryView,
      cookingHistory,
      cookingHistoryLoading,
      historyViewLevel,
      historyCalendarMonth,
      historyCalendarWeeks,
      historyMonthTitle,
      historySelectedWeekDays,
      historyWeekTitle,
      historyDayTitle,
      historySelectedDayEntries,
      selectedHistoryWeekStart,
      selectedHistoryDate,
      changeHistoryDay,
      goHistoryToday,
      showManualHistoryForm,
      changeHistoryMonth,
      openHistoryWeek,
      changeHistoryWeek,
      openHistoryDay,
      backHistoryToWeek,
      backHistoryToMonth,
      openManualHistoryForm,
      closeManualHistoryForm,
      cookingHistoryBusy,
      cookingHistoryError,
      cookingHistorySuccess,
      historyDeleteTargetId,
      historyEditTargetId,
      historyEditCookedAt,
      historyEditServings,
      historyEditCookedByMemberId,
      startEditCookingHistoryEntry,
      saveCookingHistoryEntry,
      cancelEditCookingHistoryEntry,
      manualHistoryRecipeId,
      manualHistoryCookedAt,
      manualHistoryServings,
      manualHistoryCookedByMemberId,
      formatCookingHistoryDate,
      updateManualHistoryRecipe,
      addManualCookingHistoryEntry,
      deleteCookingHistoryEntry,
      weeklyPlan,
      weeklyLoading,
      weeklyBusy,
      weeklyError,
      weeklySuccess,
      weeklyWindowOffset,
      weeklyRangeLabel,
      weeklyCalendarWeekNumber,
      weeklyRecipePicker,
      weeklyPickerSlotLabel,
      weeklyPickerRecipes,
      weeklyPickerDay,
      weeklyPickerSelectedRecipe,
      showWeeklyRecipeChoices,
      openWeeklyRecipePicker,
      closeWeeklyRecipePicker,
      chooseWeeklyRecipe,
      weeklyItemAttendeeIds,
      toggleWeeklyItemAttendee,
      weeklyExpandedSlots,
      weeklyAttendeesExpanded,
      toggleWeeklyAttendees,
      isWeeklySlotEditorOpen,
      toggleWeeklySlotEditor,
      cancelWeeklySlotEdit,
      visibleWeeklyDays,
      weeklySlots,
      formatWeeklyDay,
      formatWeeklyDayShort,
      shiftWeeklyWindow,
      handleWeekTouchStart,
      handleWeekTouchEnd,
      weeklyShuffleSessions,
      weeklyShuffleBusy,
      excludeRecentlyCooked,
      recentlyCookedDays,
      showShuffleSettings,
      shuffleIgnoreFamilyPreferencesDraft,
      weeklyShuffleEnabledDraft,
      weeklyShuffleEnabled,
      shuffleFamilyMemberIdsDraft,
      excludeRecentlyCookedDraft,
      recentlyCookedDaysDraft,
      shuffleSettingsError,
      openShuffleSettings,
      closeShuffleSettings,
      toggleShuffleMemberDraft,
      applyShuffleSettings,
      todayWeeklyDay,
      canShufflePlanDate,
      todayDateLabel,
      getTodayDisplayedPlanItem,
      startWeeklyShuffleForToday,
      startWeeklyShuffle,
      startWeeklyShuffleForWeek,
      hasUnconfirmedWeeklyShuffleDays,
      reshuffleWeeklyProposalCategory,
      acceptWeeklyShuffleProposal,
      getWeeklyShuffleSlotRecipe,
      getWeeklyShuffleUnavailableMessage,
      hasWeeklyShuffleCandidates,
      toggleWeeklyAttendee,
      weeklyRecipeSelectionValue,
      setWeeklyRecipeSelection,
      weeklyServingsValue,
      setWeeklyServings,
      saveWeeklyPlanItem,
      removeWeeklyPlanItem,
      getWeeklyPlanItem,
      getWeeklyDisplayedPlanItem,
      markWeeklyPlanItemCooked,
      undoWeeklyPlanItemCooked,
      recipeNameForId,
      familyMembers,
      familyLoading,
      familyBusy,
      familyError,
      familySuccess,
      newFamilyMemberName,
      editingFamilyMemberId,
      editingFamilyMemberName,
      familyMemberToDelete,
      addFamilyMember,
      startFamilyEdit,
      cancelFamilyEdit,
      saveFamilyMemberEdit,
      requestFamilyMemberDelete,
      cancelFamilyMemberDelete,
      confirmFamilyMemberDelete,
      retryLoad,
      openRecipe,
      closeDetail,
      openCreateForm,
      recipes,
      loading,
      error,
      searchQuery,
      selectedCategoryFilter,
      selectedIngredientFilters,
      showFilterPanel,
      ingredientFilterOptions,
      ingredientMatchCountForRecipe,
      categoryFilterLabel,
      removeSelectedIngredient,
      resetRecipeFilters,
      activeFilterCount,
      hasActiveRecipeFilters,
      showFavoritesOnly,
      selectedFamilyMemberIds,
      selectedFamilyMembers,
      familyFilterLoading,
      familyFilterError,
      handleFamilyFilterChange,
      removeSelectedFamilyMember,
      familyPreferenceCountForRecipe,
      filteredRecipes,
      recipeCategories,
      recipeCategoryGroups,
      isRecipeCategory,
      categoryLabelForCard,
      selectedRecipe,
      selectedRecipeLastCookedAt,
      formatLastCookedDate,
      originalServings,
      effectiveTargetServings,
      targetServingsInput,
      servingsSliderMax,
      servingsLimitInput,
      showServingsLimitEditor,
      setTargetServingsFromSlider,
      toggleServingsLimitEditor,
      applyServingsSliderLimit,
      scaledIngredients,
      resetTargetServings,
      servingsSaveBusy,
      servingsSaveError,
      saveScaledServingsAsDefault,
      showDeleteConfirm,
      recipeToDelete,
      deleteBusy,
      deleteError,
      showCreateForm,
      showEditForm,
      editingRecipe,
      newRecipe,
      selectedRecipePhotoPreview,
      recipePhotoPreviews,
      newRecipePhotoPreview,
      editingPhotoPreview,
      editingPhotoChanged,
      photoBusy,
      photoError,
      captureNewPhoto,
      selectNewPhoto,
      removeNewPhoto,
      captureEditPhoto,
      selectEditPhoto,
      removeEditPhoto,
      addIngredient,
      removeIngredient,
      addStep,
      removeStep,
      createRecipe,
      newRecipePreferenceValues,
      editingRecipePreferenceValues,
      setNewRecipePreference,
      setEditingRecipePreference,
      cancelCreate,
      confirmDelete,
      cancelDelete,
      deleteRecipe,
      toggleFavorite,
      openEditForm,
      updateRecipe,
      cancelEdit
    };
  }
});
</script>

<style scoped>
.app-container {
  min-height: 100vh;
  background: linear-gradient(135deg, #f5f7fa 0%, #c3cfe2 100%);
  padding: 20px;
}

.app-header {
  text-align: center;
  margin-bottom: 30px;
}

.app-header h1 {
  color: #2d3748;
  font-size: 2.5rem;
  margin: 0 0 10px 0;
}

.app-header p {
  color: #718096;
  font-size: 1.2rem;
  margin: 0;
}

.app-main {
  max-width: 1200px;
  margin: 0 auto;
}

.loading-state,
.error-state,
.empty-state {
  text-align: center;
  padding: 60px 20px;
  color: #4a5568;
}

.error-state {
  background: #fff5f5;
  border-radius: 12px;
  padding: 30px;
  max-width: 500px;
  margin: 0 auto;
}

.error-state p {
  margin-bottom: 20px;
  font-size: 1.1rem;
}

.retry-btn,
.create-btn {
  background: #48bb78;
  color: white;
  border: none;
  padding: 12px 24px;
  border-radius: 8px;
  font-size: 1rem;
  cursor: pointer;
  margin-top: 10px;
}

.retry-btn:hover,
.create-btn:hover {
  background: #38a169;
}

.controls {
  display: flex;
  gap: 12px;
  margin-bottom: 24px;
  flex-wrap: wrap;
}

.search-input {
  flex: 1;
  min-width: 200px;
  padding: 12px 16px;
  border: 2px solid #e2e8f0;
  border-radius: 8px;
  font-size: 1rem;
  background: white;
}

.search-input:focus {
  outline: none;
  border-color: #4299e1;
}

.filter-btn {
  padding: 12px 20px;
  background: #edf2f7;
  border: 2px solid #e2e8f0;
  border-radius: 8px;
  font-size: 1rem;
  cursor: pointer;
  min-width: 140px;
}

.filter-btn:hover {
  background: #e2e8f0;
}

.recipes-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 20px;
}

.recipe-card {
  background: white;
  border-radius: 16px;
  padding: 24px;
  box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);
  cursor: pointer;
  transition: transform 0.2s, box-shadow 0.2s;
}

.recipe-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 8px 25px rgba(0, 0, 0, 0.15);
}

.recipe-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 12px;
}

.recipe-header h3 {
  margin: 0;
  color: #2d3748;
  font-size: 1.4rem;
}

.favorite-badge {
  font-size: 1.5rem;
}

.category {
  color: #718096;
  font-size: 0.9rem;
  margin-bottom: 12px;
  text-transform: capitalize;
}

.recipe-meta {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  font-size: 0.85rem;
  color: #a0aec0;
}

.modal-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 1000;
  padding: 20px;
}

.modal-content {
  background: white;
  border-radius: 16px;
  padding: 32px;
  max-width: 600px;
  width: 100%;
  max-height: 90vh;
  overflow-y: auto;
  position: relative;
}

.close-btn {
  position: absolute;
  top: 16px;
  right: 16px;
  background: none;
  border: none;
  font-size: 2rem;
  cursor: pointer;
  color: #a0aec0;
}

.close-btn:hover {
  color: #2d3748;
}

.detail-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
}

.detail-header h2 {
  margin: 0;
  color: #2d3748;
  font-size: 1.8rem;
}

.description {
  color: #4a5568;
  line-height: 1.6;
  margin-bottom: 16px;
}

.detail-meta {
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
  margin-bottom: 24px;
  font-size: 0.9rem;
  color: #718096;
}

.detail-section {
  margin-bottom: 24px;
}

.detail-section h3 {
  color: #2d3748;
  font-size: 1.2rem;
  margin-bottom: 12px;
  border-bottom: 2px solid #e2e8f0;
  padding-bottom: 8px;
}

.detail-section ul,
.detail-section ol {
  margin: 0;
  padding-left: 24px;
}

.detail-section li {
  color: #4a5568;
  line-height: 1.6;
  margin-bottom: 8px;
}

.empty-list {
  color: #a0aec0;
  font-style: italic;
}

.favorite-toggle,
.delete-section {
  display: flex;
  justify-content: center;
  margin-top: 16px;
}

.favorite-toggle button,
.delete-btn {
  padding: 12px 24px;
  border: none;
  border-radius: 8px;
  font-size: 1rem;
  cursor: pointer;
}

.favorite-toggle button {
  background: #edf2f7;
  color: #4a5568;
}

.favorite-toggle button:hover {
  background: #e2e8f0;
}

.delete-btn {
  background: #fed7d7;
  color: #c53030;
}

.delete-btn:hover {
  background: #feb2b2;
}

.create-form,
.edit-form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.form-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.form-group label {
  font-weight: 600;
  color: #4a5568;
  font-size: 0.9rem;
}

.form-group input,
.form-group textarea {
  padding: 12px;
  border: 2px solid #e2e8f0;
  border-radius: 8px;
  font-size: 1rem;
  background: white;
}

.form-group input:focus,
.form-group textarea:focus {
  outline: none;
  border-color: #4299e1;
}

.form-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.form-section {
  margin-top: 8px;
}

.form-section h3 {
  color: #2d3748;
  font-size: 1.1rem;
  margin-bottom: 12px;
}

.ingredient-row,
.step-row {
  display: grid;
  grid-template-columns: auto 1fr auto;
  gap: 8px;
  align-items: center;
}

.ingredient-quantity,
.ingredient-name,
.ingredient-unit,
.step-instruction {
  padding: 10px;
  border: 2px solid #e2e8f0;
  border-radius: 6px;
  font-size: 0.95rem;
}

.remove-btn {
  background: #fed7d7;
  border: none;
  width: 32px;
  height: 32px;
  border-radius: 6px;
  color: #c53030;
  font-size: 1.5rem;
  cursor: pointer;
}

.remove-btn:hover {
  background: #feb2b2;
}

.add-ingredient-btn,
.add-step-btn {
  margin-top: 8px;
  padding: 10px 16px;
  background: #e3f2fd;
  border: none;
  border-radius: 6px;
  color: #1e40af;
  font-size: 0.9rem;
  cursor: pointer;
}

.add-ingredient-btn:hover,
.add-step-btn:hover {
  background: #bee3f8;
}

.form-actions {
  display: flex;
  gap: 12px;
  margin-top: 16px;
}

.submit-btn {
  flex: 1;
  padding: 14px;
  background: #4299e1;
  color: white;
  border: none;
  border-radius: 8px;
  font-size: 1rem;
  cursor: pointer;
}

.submit-btn:hover {
  background: #3182ce;
}

.cancel-btn {
  padding: 14px 24px;
  background: #e2e8f0;
  border: none;
  border-radius: 8px;
  color: #4a5568;
  font-size: 1rem;
  cursor: pointer;
}

.cancel-btn:hover {
  background: #cbd5e0;
}

.delete-modal h2 {
  color: #c53030;
}

.delete-modal p {
  color: #4a5568;
  margin-bottom: 24px;
}

.confirm-buttons {
  display: flex;
  gap: 12px;
  justify-content: center;
}

@media (max-width: 768px) {
  .app-header h1 {
    font-size: 2rem;
  }

  .recipes-grid {
    grid-template-columns: 1fr;
  }

  .form-row {
    grid-template-columns: 1fr;
  }

  .ingredient-row,
  .step-row {
    grid-template-columns: 1fr auto;
  }

  .confirm-buttons {
    flex-direction: column;
  }
}

.detail-photo {
  margin: 18px 0 22px;
  text-align: center;
}

.detail-photo img {
  display: block;
  width: 100%;
  max-height: 360px;
  object-fit: contain;
  border-radius: 12px;
  background: #edf0f3;
}

.photo-form-section {
  border-top: 1px solid #e2e8f0;
  padding-top: 16px;
}

.photo-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-bottom: 12px;
}

.photo-actions button {
  min-height: 42px;
  padding: 9px 14px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #ffffff;
  color: #2d3748;
  cursor: pointer;
}

.photo-actions button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.form-photo-preview {
  display: block;
  width: 100%;
  max-height: 260px;
  object-fit: contain;
  margin: 12px 0;
  border-radius: 10px;
  background: #edf0f3;
}

.photo-placeholder,
.photo-status {
  color: #718096;
  font-size: 0.9rem;
}

.photo-error {
  color: #c53030;
  font-size: 0.9rem;
  margin-top: 10px;
}


/* Rezeptkarten: Foto links, kompakte Informationen rechts. */
.recipes-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(280px, 1fr));
  gap: 14px;
  align-items: stretch;
}

.recipe-card {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 13px;
  min-width: 0;
  min-height: 124px;
  height: auto;
  padding: 12px;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.04);
  text-align: left;
  cursor: pointer;
}

.recipe-card:hover {
  border-color: #cbd5e0;
  transform: translateY(-1px);
}

.recipe-card-photo {
  width: 104px;
  height: 104px;
  flex: 0 0 104px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 9px;
  background: #edf0f3;
}

.recipe-card-photo img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.recipe-card-photo-placeholder {
  color: #94a3b8;
  font-size: 2rem;
}

.recipe-card-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  gap: 5px;
  min-width: 0;
}

.recipe-card .recipe-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
}

.recipe-card .recipe-header h3 {
  min-width: 0;
  font-size: 1.02rem;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.recipe-family-members-slot {
  min-height: 1rem;
  width: 100%;
}

.recipe-card-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  color: #718096;
  font-size: 0.78rem;
  line-height: 1.4;
}

.recipe-card-category {
  padding: 3px 7px;
  border-radius: 5px;
  background: #f1f5f9;
  color: #4a5568;
}

.recipe-card-time {
  white-space: nowrap;
}

@media (max-width: 480px) {
  .recipes-grid {
    grid-template-columns: 1fr;
  }

  .recipe-card {
    gap: 10px;
    padding: 10px;
  }

  .recipe-card-photo {
    width: 88px;
    height: 88px;
    flex-basis: 88px;
  }
}


/* RECIPE_CATEGORY_LAYOUT_V2 */
/* Gruppierte Rezeptsammlung mit großen, gut lesbaren Karten. */
.recipe-category-sections {
  display: flex;
  flex-direction: column;
  gap: 25px;
}

.recipe-category-section {
  min-width: 0;
}

.recipe-category-heading {
  margin: 0 0 13px;
  padding-bottom: 9px;
  border-bottom: 2px solid #e2e8f0;
  color: #2d3748;
  font-size: 1.3rem;
}

.recipes-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  align-items: stretch;
}

.recipe-card {
  display: flex;
  flex-direction: row;
  align-items: center;
  gap: 12px;
  min-width: 0;
  min-height: 154px;
  height: auto;
  padding: 12px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.045);
  text-align: left;
}

.recipe-card-photo {
  width: 132px;
  height: 132px;
  flex: 0 0 132px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  background: #edf0f3;
}

.recipe-card-photo img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.recipe-card-photo-placeholder {
  color: #94a3b8;
  font-size: 2.5rem;
}

.recipe-card-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: center;
  gap: 6px;
  min-width: 0;
}

.recipe-card .recipe-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 7px;
  width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
}

.recipe-card .recipe-header h3 {
  min-width: 0;
  font-size: 1.05rem;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.recipe-family-members-slot {
  min-height: 1.1rem;
  width: 100%;
}

.recipe-card-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  color: #718096;
  font-size: 0.82rem;
  line-height: 1.4;
}

.recipe-card-category {
  padding: 3px 7px;
  border-radius: 5px;
  background: #f1f5f9;
  color: #4a5568;
}

.recipe-card-time {
  white-space: nowrap;
}

@media (max-width: 900px) {
  .recipes-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .recipe-card-photo {
    width: 116px;
    height: 116px;
    flex-basis: 116px;
  }
}

@media (max-width: 580px) {
  .recipes-grid {
    grid-template-columns: 1fr;
  }

  .recipe-card {
    min-height: 128px;
    padding: 10px;
  }

  .recipe-card-photo {
    width: 108px;
    height: 108px;
    flex-basis: 108px;
  }
}


/* RECIPE_CARDS_LARGE_TILE_LAYOUT_V1 */
/* Drei große Rezeptkacheln pro Reihe auf Tablets. */
.recipe-category-sections {
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.recipes-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 18px;
  align-items: stretch;
}

.recipe-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  min-width: 0;
  min-height: 0;
  height: 100%;
  padding: 12px;
  gap: 0;
  background: #ffffff;
  border: 1px solid #e2e8f0;
  border-radius: 13px;
  box-shadow: 0 2px 7px rgba(0, 0, 0, 0.05);
  text-align: left;
  cursor: pointer;
  overflow: hidden;
}

.recipe-card:hover {
  border-color: #cbd5e0;
}

.recipe-card-photo {
  width: 100%;
  height: auto;
  aspect-ratio: 4 / 3;
  flex: 0 0 auto;
  overflow: hidden;
  border-radius: 9px;
  background: #edf0f3;
}

.recipe-card-photo img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.recipe-card-photo-placeholder {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 3rem;
  color: #94a3b8;
}

.recipe-card-content {
  display: flex;
  flex: 1;
  flex-direction: column;
  justify-content: flex-start;
  gap: 7px;
  min-width: 0;
  padding: 12px 3px 4px;
}

.recipe-card .recipe-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  margin: 0;
  padding: 0;
  border: 0;
}

.recipe-card .recipe-header h3 {
  min-width: 0;
  font-size: 1.05rem;
  line-height: 1.3;
  overflow-wrap: anywhere;
}

.recipe-family-members-slot {
  min-height: 1rem;
  width: 100%;
}

.recipe-card-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  color: #718096;
  font-size: 0.82rem;
  line-height: 1.4;
}

.recipe-card-category {
  padding: 3px 7px;
  border-radius: 5px;
  background: #f1f5f9;
  color: #4a5568;
}

.recipe-card-time {
  white-space: nowrap;
}

/* Auch im Tablet-Hochformat bleiben es drei Spalten. */
@media (max-width: 900px) {
  .recipes-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }

  .recipe-card {
    padding: 9px;
  }

  .recipe-card-content {
    padding-top: 9px;
  }
}

/* Smartphone: zwei und bei sehr schmalen Displays eine Spalte. */
@media (max-width: 580px) {
  .recipes-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
}

@media (max-width: 360px) {
  .recipes-grid {
    grid-template-columns: 1fr;
  }
}


/* Portionssteuerung in der Rezeptdetailansicht. */
.servings-adjuster {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 8px 0 22px;
  padding: 14px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #f8fafc;
}

.servings-adjuster-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.servings-adjuster-heading strong {
  color: #2d3748;
}

.servings-adjuster-heading span {
  color: #718096;
  font-size: 0.85rem;
}

.servings-adjuster-controls {
  display: flex;
  align-items: center;
  gap: 10px;
}

.servings-adjuster-controls button {
  width: 42px;
  height: 42px;
  flex: 0 0 42px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #ffffff;
  color: #2d3748;
  font-size: 1.5rem;
}

.servings-adjuster-controls button:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.servings-adjuster-controls input {
  width: 76px;
  min-height: 42px;
  padding: 8px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #ffffff;
  text-align: center;
  font-size: 1.1rem;
}

.servings-reset {
  align-self: flex-start;
  padding: 5px 0;
  background: transparent;
  color: #4a5568;
  font-size: 0.85rem;
  text-decoration: underline;
}


/* Explizite Übernahme der neuen Portionsbasis. */
.servings-save-note {
  margin: 2px 0;
  color: #64748b;
  font-size: 0.86rem;
  line-height: 1.4;
}

.servings-save-button {
  width: 100%;
  min-height: 46px;
  padding: 10px 14px;
  border: 0;
  border-radius: 8px;
  background: #2f6f52;
  color: #ffffff;
  font-weight: 600;
}

.servings-save-button:disabled {
  opacity: 0.6;
  cursor: wait;
}

.servings-save-error {
  margin: 4px 0;
  color: #c53030;
  font-size: 0.9rem;
}

.servings-reset:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}


/* Rezeptdetail und Rezeptformulare füllen den gesamten Bildschirm. */
.full-screen-page-overlay {
  position: fixed;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
  padding: 0;
  overflow: hidden;
  background: #ffffff;
  z-index: 1100;
}

.full-screen-page-overlay > .full-screen-page {
  position: relative;
  width: 100%;
  max-width: none;
  height: 100vh;
  height: 100dvh;
  min-height: 100%;
  max-height: none;
  margin: 0;
  padding:
    calc(env(safe-area-inset-top, 0px) + 72px)
    24px
    calc(env(safe-area-inset-bottom, 0px) + 24px);
  border-radius: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  background: #ffffff;
}

.full-screen-page .fullscreen-close-btn {
  position: fixed;
  top: calc(env(safe-area-inset-top, 0px) + 12px);
  right: 20px;
  z-index: 1200;
  width: 46px;
  height: 46px;
  border-radius: 50%;
  background: #f1f5f9;
  color: #334155;
  font-size: 1.8rem;
  display: flex;
  align-items: center;
  justify-content: center;
}

.full-screen-page .detail-header {
  padding-right: 45px;
}

/* Eingabe der Portionsbasis bei der Rezeptneuanlage. */
.recipe-base-servings-row {
  align-items: center;
  gap: 16px;
}

.recipe-base-servings-row .form-group {
  flex: 1;
  min-width: 180px;
}

.recipe-base-servings-help {
  flex: 1;
  min-width: 180px;
  color: #64748b;
  font-size: 0.9rem;
  line-height: 1.45;
}

@media (max-width: 580px) {
  .full-screen-page-overlay > .full-screen-page {
    padding-left: 16px;
    padding-right: 16px;
  }

  .recipe-base-servings-row {
    display: flex;
    flex-direction: column;
    align-items: stretch;
  }

  .recipe-base-servings-row .form-group,
  .recipe-base-servings-help {
    width: 100%;
    min-width: 0;
  }
}


.servings-slider-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  margin: 8px 0;
}
.servings-slider-row input[type="range"] {
  flex: 1;
  min-width: 80px;
  width: 100%;
  accent-color: #2f6f52;
}
.servings-slider-row output {
  min-width: 105px;
  text-align: right;
  font-weight: 700;
}
.servings-settings-btn {
  flex: 0 0 42px;
  width: 42px;
  height: 42px;
  border: 1px solid #cbd5e0;
  border-radius: 9px;
  background: #f1f5f9;
  color: #334155;
  font-size: 1.25rem;
}
.servings-limit-editor {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  margin: 10px 0;
  padding: 12px;
  border: 1px solid #d8e2dc;
  border-radius: 10px;
  background: #f7faf8;
}
.servings-limit-editor label {
  flex-basis: 100%;
  font-size: 0.9rem;
}
.servings-limit-editor input {
  width: 82px;
  min-height: 40px;
  padding: 7px;
  border: 1px solid #cbd5e0;
  border-radius: 7px;
}
.servings-limit-editor button {
  min-height: 40px;
  padding: 7px 14px;
  border: 0;
  border-radius: 7px;
  background: #2f6f52;
  color: white;
  font-weight: 600;
}
.servings-picker-group { margin: 12px 0 18px; }
.servings-display-note {
  margin: 8px 0;
  color: #64748b;
  font-size: 0.88rem;
}


/* Suche und kombinierbare Rezeptfilter */
.recipe-filter-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}

.recipe-filter-controls .search-input {
  flex: 1 1 240px;
  min-width: 180px;
}

.filter-select {
  flex: 1 1 170px;
  min-width: 145px;
  min-height: 44px;
  padding: 9px 12px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #ffffff;
  color: #2d3748;
  font-size: 0.95rem;
}

.clear-filters-btn {
  min-height: 42px;
  padding: 8px 13px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #f1f5f9;
  color: #334155;
}

@media (max-width: 580px) {
  .recipe-filter-controls {
    align-items: stretch;
  }

  .recipe-filter-controls .search-input,
  .filter-select {
    flex: 1 1 100%;
    width: 100%;
  }
}


/* Kompakte Suchzeile und aufklappbarer Filterbereich. */
.recipe-filter-controls {
  display: block;
  width: 100%;
}

.recipe-search-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  width: 100%;
}

.recipe-search-row .search-input {
  flex: 1 1 220px;
  min-width: 150px;
}

.filter-toggle-btn,
.filter-close-btn,
.filter-favorites-btn {
  min-height: 44px;
  padding: 9px 14px;
  border: 1px solid #cbd5e0;
  border-radius: 9px;
  background: #f1f5f9;
  color: #334155;
  font-weight: 600;
}

.filter-toggle-btn {
  white-space: nowrap;
}

.active-filter-chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 10px 0;
}

.filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 32px;
  padding: 5px 10px;
  border: 1px solid #b8d5c4;
  border-radius: 18px;
  background: #edf7f0;
  color: #275b3d;
  font-size: 0.88rem;
}

.filter-chip span {
  font-size: 1.15rem;
  font-weight: 700;
}

.filter-clear-all {
  min-height: 34px;
  padding: 5px 10px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  color: #64748b;
  text-decoration: underline;
}

.filter-panel {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
  margin-top: 12px;
  padding: 16px;
  border: 1px solid #d5dde5;
  border-radius: 12px;
  background: #ffffff;
  box-shadow: 0 5px 18px rgba(15, 23, 42, 0.08);
}

.filter-panel-section {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.filter-panel-section > label {
  font-weight: 600;
  color: #334155;
}

.filter-select {
  width: 100%;
  min-height: 44px;
  padding: 9px 12px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #ffffff;
  color: #2d3748;
}

.filter-favorites-btn {
  width: 100%;
}

.filter-ingredient-fieldset {
  grid-column: 1 / -1;
  min-width: 0;
  margin: 0;
  padding: 12px;
  border: 1px solid #e2e8f0;
  border-radius: 9px;
}

.filter-ingredient-fieldset legend {
  padding: 0 6px;
  font-weight: 700;
  color: #334155;
}

.filter-help {
  margin: 4px 0 10px;
  color: #64748b;
  font-size: 0.86rem;
}

.filter-ingredient-options {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(160px, 1fr));
  gap: 8px 14px;
  max-height: 220px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.filter-ingredient-option {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 34px;
  color: #334155;
  font-size: 0.93rem;
}

.filter-ingredient-option input {
  width: 18px;
  height: 18px;
  accent-color: #2f6f52;
}

.filter-panel-footer {
  grid-column: 1 / -1;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  border-top: 1px solid #e2e8f0;
  padding-top: 10px;
}

.recipe-ingredient-match-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 38px;
  min-height: 26px;
  margin-top: 5px;
  padding: 3px 8px;
  border: 1px solid #c7dfcf;
  border-radius: 14px;
  background: #edf7f0;
  color: #275b3d;
  font-size: 0.82rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

@media (max-width: 580px) {
  .recipe-search-row {
    align-items: stretch;
  }

  .recipe-search-row .search-input {
    flex-basis: 100%;
    width: 100%;
  }

  .filter-toggle-btn,
  .recipe-search-row .create-btn {
    flex: 1 1 auto;
  }

  .filter-panel {
    grid-template-columns: 1fr;
    padding: 12px;
  }

  .filter-ingredient-fieldset,
  .filter-panel-footer {
    grid-column: 1;
  }

  .filter-ingredient-options {
    grid-template-columns: 1fr 1fr;
  }
}


/* Navigation zwischen Rezeptübersicht und Familienverwaltung */
.app-view-switch {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 18px;
}

.view-switch-btn {
  min-width: 130px;
  padding: 11px 22px;
  border: 2px solid #cbd5e0;
  border-radius: 9px;
  background: #ffffff;
  color: #2d3748;
  font-size: 1rem;
  font-weight: 600;
  cursor: pointer;
}

.view-switch-btn.is-active {
  border-color: #48bb78;
  background: #48bb78;
  color: #ffffff;
}

/* Familienverwaltung */
.family-view {
  max-width: 850px;
  margin: 0 auto;
  padding: 26px;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 4px 18px rgba(45, 55, 72, 0.08);
}

.family-view-heading {
  margin-bottom: 24px;
}

.family-view-heading h2 {
  margin: 0 0 8px;
  color: #2d3748;
}

.family-view-heading p {
  margin: 0;
  color: #718096;
}

.family-add-form,
.family-edit-form {
  display: grid;
  gap: 10px;
}

.family-add-form {
  margin-bottom: 24px;
  padding: 18px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #f7fafc;
}

.family-add-form label,
.family-edit-form label {
  color: #2d3748;
  font-weight: 600;
}

.family-form-row {
  display: flex;
  gap: 10px;
}

.family-form-row input,
.family-edit-form input {
  width: 100%;
  min-width: 0;
  padding: 12px 14px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  font: inherit;
}

.family-form-row button,
.family-member-actions button {
  min-height: 42px;
  padding: 10px 18px;
  border: 0;
  border-radius: 8px;
  background: #48bb78;
  color: #ffffff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.family-form-row button:disabled,
.family-member-actions button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.family-member-list {
  display: grid;
  gap: 12px;
}

.family-member-card {
  padding: 18px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #ffffff;
}

.family-member-info h3 {
  margin: 0 0 14px;
  color: #2d3748;
  font-size: 1.2rem;
}

.family-member-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 9px;
  margin-top: 12px;
}

.family-member-actions .family-secondary-btn {
  border: 1px solid #cbd5e0;
  background: #edf2f7;
  color: #2d3748;
}

.family-member-actions .family-delete-btn {
  background: #e53e3e;
  color: #ffffff;
}

.family-delete-confirm {
  margin-top: 16px;
  padding: 14px;
  border-radius: 9px;
  background: #fff5f5;
  color: #742a2a;
}

.family-delete-confirm p {
  margin: 0;
  line-height: 1.5;
}

.family-message {
  margin: 0 0 16px;
  padding: 12px 14px;
  border-radius: 8px;
}

.family-error {
  background: #fff5f5;
  color: #c53030;
}

.family-success {
  background: #f0fff4;
  color: #276749;
}

.family-empty-state {
  padding: 30px 16px;
  text-align: center;
  color: #718096;
}

.family-empty-state p {
  margin: 5px 0;
}

@media (max-width: 600px) {
  .family-view {
    padding: 16px;
  }

  .family-form-row {
    flex-direction: column;
  }

  .family-form-row button {
    width: 100%;
  }
}



/* Familienauswahl im Rezeptfilter */
.filter-family-fieldset {
  margin: 0 0 18px;
  padding: 14px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #ffffff;
}

.filter-family-fieldset legend {
  padding: 0 6px;
  color: #2d3748;
  font-weight: 700;
}

.filter-family-options {
  display: flex;
  flex-wrap: wrap;
  gap: 10px 18px;
}

.filter-family-option {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 38px;
  color: #2d3748;
  cursor: pointer;
}

.filter-family-option input {
  width: 18px;
  height: 18px;
  accent-color: #3182ce;
}

.family-filter-error {
  margin: 10px 0 0;
  color: #c53030;
}

.recipe-family-match-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 42px;
  margin-top: 6px;
  padding: 4px 9px;
  border-radius: 20px;
  background: #ebf8ff;
  color: #2b6cb0;
  font-size: 0.85rem;
  font-weight: 700;
}



/* Wochenplan */
.weekly-plan-view {
  max-width: 1500px;
  margin: 0 auto;
  padding: 22px;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 4px 18px rgba(45, 55, 72, 0.08);
  touch-action: pan-y;
}

.weekly-view-heading {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 18px;
}

.weekly-view-heading h2 {
  margin: 0 0 6px;
  color: #2d3748;
}

.weekly-view-heading p,
.weekly-view-hint,
.weekly-muted {
  color: #718096;
}

.weekly-view-heading p {
  margin: 0;
}

.weekly-view-hint,
.weekly-muted {
  font-size: 0.9rem;
}

.weekly-navigation {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 20px;
  margin: 16px 0 22px;
}

.weekly-navigation-label {
  min-width: 150px;
  text-align: center;
  color: #4a5568;
  font-weight: 600;
}

.weekly-nav-button {
  width: 46px;
  height: 46px;
  border: 1px solid #cbd5e0;
  border-radius: 50%;
  background: #f7fafc;
  color: #2d3748;
  font-size: 2rem;
  line-height: 1;
  cursor: pointer;
}

.weekly-nav-button:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.weekly-days-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 16px;
  align-items: start;
}

.weekly-day-card {
  min-width: 0;
  overflow: hidden;
  border: 1px solid #e2e8f0;
  border-radius: 13px;
  background: #ffffff;
}

.weekly-day-heading {
  padding: 16px;
  background: #f7fafc;
  border-bottom: 1px solid #e2e8f0;
}

.weekly-day-heading h3 {
  margin: 0 0 5px;
  color: #2d3748;
  font-size: 1.15rem;
  text-transform: capitalize;
}

.weekly-day-heading span {
  color: #718096;
  font-size: 0.85rem;
}

.weekly-attendees {
  padding: 15px;
  border-bottom: 1px solid #e2e8f0;
}

.weekly-attendees h4,
.weekly-slot-heading h4 {
  margin: 0;
  color: #2d3748;
  font-size: 1rem;
}

.weekly-attendee-list {
  display: flex;
  flex-wrap: wrap;
  gap: 7px 12px;
  margin-top: 11px;
}

.weekly-attendee-option {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 34px;
  color: #4a5568;
  font-size: 0.9rem;
}

.weekly-attendee-option input {
  width: 18px;
  height: 18px;
  accent-color: #3182ce;
}

.weekly-attendee-count {
  margin: 10px 0 0;
  color: #718096;
  font-size: 0.85rem;
}

.weekly-meals {
  display: grid;
}

.weekly-meal-slot {
  padding: 15px;
  border-bottom: 1px solid #edf2f7;
}

.weekly-meal-slot:last-child {
  border-bottom: 0;
}

.weekly-slot-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  margin-bottom: 9px;
}

.weekly-slot-filled {
  padding: 3px 8px;
  border-radius: 12px;
  background: #f0fff4;
  color: #276749;
  font-size: 0.75rem;
  font-weight: 700;
}

.weekly-current-recipe {
  margin: 0 0 10px;
  color: #2d3748;
  font-size: 0.9rem;
  font-weight: 600;
}

.weekly-field-label {
  display: block;
  margin: 9px 0 5px;
  color: #718096;
  font-size: 0.82rem;
  font-weight: 600;
}

.weekly-meal-slot select,
.weekly-meal-slot input[type="number"] {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  min-height: 42px;
  padding: 9px 10px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #ffffff;
  color: #2d3748;
  font: inherit;
  font-size: 0.9rem;
}

.weekly-slot-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 12px;
}

.weekly-slot-actions button {
  min-height: 38px;
  padding: 8px 12px;
  border: 0;
  border-radius: 8px;
  font: inherit;
  font-size: 0.85rem;
  font-weight: 600;
  cursor: pointer;
}

.weekly-save-button {
  flex: 1;
  background: #48bb78;
  color: #ffffff;
}

.weekly-remove-button {
  background: #fff5f5;
  color: #c53030;
}

.weekly-slot-actions button:disabled {
  opacity: 0.5;
  cursor: wait;
}

.weekly-message {
  margin: 12px 0;
  padding: 12px 14px;
  border-radius: 8px;
  background: #f7fafc;
  color: #4a5568;
  line-height: 1.45;
}

.weekly-error {
  background: #fff5f5;
  color: #c53030;
}

.weekly-success {
  background: #f0fff4;
  color: #276749;
}

@media (max-width: 900px) {
  .weekly-plan-view {
    padding: 14px;
  }

  .weekly-days-grid {
    grid-template-columns: 1fr;
  }

  .weekly-view-heading {
    align-items: flex-start;
  }
}



/* Kompakte Wochenplanbedienung */
.weekly-attendees {
  padding: 0;
  border-bottom: 1px solid #e2e8f0;
}

.weekly-attendees-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
  min-height: 58px;
  padding: 10px 15px;
  border: 0;
  background: #ffffff;
  color: #2d3748;
  text-align: left;
  cursor: pointer;
}

.weekly-attendees-toggle-main {
  display: flex;
  align-items: center;
  gap: 11px;
}

.weekly-attendees-icon {
  font-size: 1.35rem;
}

.weekly-attendees-toggle-main strong,
.weekly-attendees-toggle-main small {
  display: block;
}

.weekly-attendees-toggle-main small {
  margin-top: 3px;
  color: #718096;
  font-size: 0.8rem;
}

.weekly-collapse-symbol {
  color: #718096;
  font-size: 1.5rem;
  font-weight: 400;
}

.weekly-attendee-list {
  padding: 4px 15px 14px;
  margin-top: 0;
  background: #ffffff;
}

.weekly-slot-summary {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 76px;
  padding: 10px;
  border: 1px solid #edf2f7;
  border-radius: 10px;
  background: #ffffff;
  color: #2d3748;
  text-align: left;
  cursor: pointer;
}

.weekly-slot-summary:disabled {
  opacity: 0.65;
  cursor: wait;
}

.weekly-slot-photo,
.weekly-slot-photo-placeholder,
.weekly-empty-slot-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 66px;
  width: 66px;
  height: 66px;
  border-radius: 9px;
}

.weekly-slot-photo {
  object-fit: cover;
}

.weekly-slot-photo-placeholder {
  background: #f7fafc;
  font-size: 1.8rem;
}

.weekly-empty-slot-icon {
  background: #f7fafc;
  color: #4a5568;
  font-size: 1.8rem;
}

.weekly-slot-summary-content {
  display: block;
  flex: 1;
  min-width: 0;
}

.weekly-slot-summary-content strong,
.weekly-slot-summary-content small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
}

.weekly-slot-summary-content strong {
  color: #2d3748;
  font-size: 0.95rem;
  line-height: 1.35;
}

.weekly-slot-summary-content small {
  margin-top: 5px;
  color: #718096;
  font-size: 0.82rem;
}

.weekly-slot-edit-icon,
.weekly-slot-add-icon {
  flex: 0 0 auto;
  color: #718096;
  font-size: 1.35rem;
}

.weekly-slot-add-icon {
  color: #3182ce;
  font-size: 1.6rem;
}

.weekly-slot-editor {
  margin-top: 10px;
  padding: 13px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #f7fafc;
}

.weekly-editor-heading {
  margin: 0 0 8px;
  color: #4a5568;
  font-size: 0.9rem;
  font-weight: 700;
}

.weekly-cancel-button {
  background: #edf2f7;
  color: #4a5568;
}

.weekly-slot-actions button:disabled {
  opacity: 0.5;
  cursor: wait;
}

@media (max-width: 900px) {
  .weekly-slot-photo,
  .weekly-slot-photo-placeholder,
  .weekly-empty-slot-icon {
    flex-basis: 60px;
    width: 60px;
    height: 60px;
  }
}



/* Wochenplan Version 5: ein Tag und drei große Bildkarten */
.weekly-days-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  max-width: 1150px;
  margin: 0 auto;
}

.weekly-day-card {
  width: 100%;
}

.weekly-meals {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: start;
  gap: 16px;
  padding: 16px;
}

.weekly-meal-slot {
  min-width: 0;
  padding: 0;
  border: 0;
}

.weekly-slot-summary {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  width: 100%;
  min-width: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #ffffff;
  color: #2d3748;
  text-align: left;
  cursor: pointer;
}

.weekly-slot-summary:disabled {
  opacity: 0.65;
  cursor: wait;
}

.weekly-slot-photo,
.weekly-slot-photo-placeholder,
.weekly-empty-slot-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: 100%;
  height: auto;
  aspect-ratio: 4 / 3;
  flex: none;
  border-radius: 0;
}

.weekly-slot-photo {
  object-fit: cover;
}

.weekly-slot-photo-placeholder,
.weekly-empty-slot-icon {
  background: #f1f5f9;
  color: #64748b;
  font-size: 3rem;
}

.weekly-slot-summary-content {
  display: block;
  box-sizing: border-box;
  width: 100%;
  min-width: 0;
  padding: 12px;
}

.weekly-slot-summary-content strong,
.weekly-slot-summary-content small {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
}

.weekly-slot-summary-content strong {
  color: #2d3748;
  font-size: 1rem;
  line-height: 1.35;
}

.weekly-slot-summary-content small {
  margin-top: 5px;
  color: #718096;
  font-size: 0.85rem;
}

.weekly-slot-editor {
  margin-top: 10px;
  padding: 13px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #f7fafc;
}

.weekly-change-recipe-button {
  width: 100%;
  min-height: 40px;
  margin: 0 0 12px;
  padding: 8px 12px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #ffffff;
  color: #2b6cb0;
  font: inherit;
  font-weight: 600;
}

.weekly-item-attendees-heading {
  margin: 8px 0;
  color: #4a5568;
  font-size: 0.88rem;
  font-weight: 700;
}

.weekly-item-attendees {
  display: flex;
  flex-wrap: wrap;
  gap: 5px 12px;
  margin-bottom: 12px;
}

.weekly-serving-hint {
  margin: 6px 0 0;
  color: #718096;
  font-size: 0.78rem;
  line-height: 1.4;
}

.weekly-picker-overlay {
  position: fixed;
  inset: 0;
  z-index: 3000;
  display: grid;
  place-items: center;
  box-sizing: border-box;
  padding: 18px;
  background: rgba(15, 23, 42, 0.62);
}

.weekly-picker-modal {
  box-sizing: border-box;
  width: min(950px, 100%);
  max-height: 90vh;
  padding: 20px;
  overflow-y: auto;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 18px 55px rgba(0, 0, 0, 0.25);
}

.weekly-picker-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 18px;
}

.weekly-picker-heading h3 {
  margin: 0 0 5px;
  color: #2d3748;
  font-size: 1.25rem;
}

.weekly-picker-heading p {
  margin: 0;
  color: #718096;
  font-size: 0.9rem;
}

.weekly-picker-close {
  width: 42px;
  height: 42px;
  flex: 0 0 auto;
  border: 0;
  border-radius: 50%;
  background: #edf2f7;
  color: #2d3748;
  font-size: 1.8rem;
  cursor: pointer;
}

.weekly-recipe-picker-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(155px, 1fr));
  gap: 14px;
}

.weekly-recipe-choice {
  display: flex;
  min-width: 0;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
  border: 1px solid #e2e8f0;
  border-radius: 11px;
  background: #ffffff;
  color: #2d3748;
  text-align: left;
  cursor: pointer;
}

.weekly-recipe-choice img,
.weekly-picker-photo-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 4 / 3;
  object-fit: cover;
  background: #f1f5f9;
  font-size: 2.5rem;
}

.weekly-recipe-choice strong {
  padding: 10px;
  line-height: 1.35;
}

.weekly-recipe-choice:active {
  transform: scale(0.98);
}

.weekly-picker-empty {
  padding: 25px 12px;
  color: #718096;
  text-align: center;
  line-height: 1.5;
}

@media (max-width: 650px) {
  .weekly-plan-view {
    padding: 10px;
  }

  .weekly-meals {
    gap: 8px;
    padding: 9px;
  }

  .weekly-slot-summary-content {
    padding: 8px;
  }

  .weekly-slot-summary-content strong {
    font-size: 0.85rem;
  }

  .weekly-slot-summary-content small {
    font-size: 0.75rem;
  }

  .weekly-slot-photo,
  .weekly-slot-photo-placeholder,
  .weekly-empty-slot-icon {
    aspect-ratio: 1 / 1;
    font-size: 2rem;
  }

  .weekly-picker-modal {
    padding: 14px;
  }

  .weekly-recipe-picker-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}



/* Startseite mit drei eigenständigen Bereichen */
.home-menu {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 18px;
  max-width: 1050px;
  margin: 35px auto;
  padding: 10px;
}

.home-menu-card {
  display: flex;
  min-height: 190px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 25px 18px;
  border: 1px solid #e2e8f0;
  border-radius: 16px;
  background: #ffffff;
  color: #2d3748;
  box-shadow: 0 4px 18px rgba(45, 55, 72, 0.08);
  text-align: center;
  cursor: pointer;
}

.home-menu-card:active {
  transform: scale(0.98);
}

.home-menu-icon {
  font-size: 2.8rem;
}

.home-menu-card strong {
  font-size: 1.2rem;
}

.home-menu-card small {
  color: #718096;
  font-size: 0.9rem;
  line-height: 1.4;
}

.app-subpage-header {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 48px;
}

.app-subpage-header h1 {
  margin: 0;
}

.app-home-button {
  position: absolute;
  left: 0;
  top: 50%;
  display: grid;
  width: 44px;
  height: 44px;
  place-items: center;
  transform: translateY(-50%);
  border: 1px solid #cbd5e0;
  border-radius: 50%;
  background: #ffffff;
  color: #2d3748;
  font-size: 2rem;
  line-height: 1;
  cursor: pointer;
}

.weekly-navigation {
  justify-content: center;
  margin: 26px 0 0;
  padding-top: 16px;
  border-top: 1px solid #edf2f7;
}

.weekly-picker-edit {
  display: grid;
  gap: 13px;
}

.weekly-picker-selected-recipe {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
  padding: 10px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #f7fafc;
}

.weekly-picker-selected-recipe img,
.weekly-picker-selected-recipe .weekly-picker-photo-placeholder {
  width: 112px;
  height: 84px;
  flex: 0 0 112px;
  border-radius: 8px;
  object-fit: cover;
}

.weekly-picker-selected-recipe strong {
  color: #2d3748;
  font-size: 1.05rem;
}

.weekly-picker-edit h4 {
  margin: 3px 0 0;
  color: #2d3748;
}

.weekly-picker-edit input[type="number"] {
  box-sizing: border-box;
  width: 100%;
  min-height: 46px;
  padding: 10px 12px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #ffffff;
  color: #2d3748;
  font: inherit;
}

@media (max-width: 700px) {
  .home-menu {
    grid-template-columns: 1fr;
    max-width: 480px;
    margin: 20px auto;
  }

  .home-menu-card {
    min-height: 130px;
  }

  .app-subpage-header {
    padding-left: 52px;
    padding-right: 52px;
  }

  .weekly-picker-selected-recipe img,
  .weekly-picker-selected-recipe .weekly-picker-photo-placeholder {
    width: 88px;
    height: 72px;
    flex-basis: 88px;
  }
}


/* Tages-Shuffle: unverbindliche Vorschläge und explizite Übernahme */
.weekly-shuffle-entry {
  display: grid;
  gap: 7px;
  margin: 14px 15px;
  padding: 13px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #f7fafc;
}

.weekly-shuffle-entry p,
.weekly-shuffle-note {
  color: #718096;
  font-size: 0.85rem;
  line-height: 1.45;
}

.weekly-shuffle-start-button,
.weekly-shuffle-remix-button,
.weekly-shuffle-accept-button {
  min-height: 44px;
  padding: 9px 13px;
  border-radius: 9px;
  font: inherit;
  font-weight: 600;
}

.weekly-shuffle-start-button {
  justify-self: start;
  border: 1px solid #cbd5e0;
  background: #ffffff;
  color: #2d3748;
}

.weekly-shuffle-panel {
  display: grid;
  gap: 12px;
  padding: 0 15px 16px;
}

.weekly-shuffle-note {
  padding: 0 2px;
}

.weekly-shuffle-confirmed-message {
  padding: 10px 12px;
  border: 1px solid #c6f6d5;
  border-radius: 9px;
  background: #f0fff4;
  color: #276749;
  font-size: 0.9rem;
}

.weekly-shuffle-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 250px), 1fr));
  gap: 12px;
}

.weekly-shuffle-card {
  display: grid;
  align-content: start;
  gap: 11px;
  min-width: 0;
  padding: 13px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #ffffff;
}

.weekly-shuffle-card-confirmed {
  border-color: #68a785;
}

.weekly-shuffle-card-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.weekly-shuffle-card-heading h4 {
  color: #2d3748;
  font-size: 1rem;
}

.weekly-shuffle-accepted-label {
  color: #276749;
  font-size: 0.82rem;
  font-weight: 700;
}

.weekly-shuffle-slots {
  display: grid;
  gap: 10px;
}

.weekly-shuffle-slot {
  display: grid;
  gap: 7px;
  min-width: 0;
  padding-bottom: 10px;
  border-bottom: 1px solid #edf2f7;
}

.weekly-shuffle-slot-content {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.weekly-shuffle-slot-content img,
.weekly-shuffle-photo-placeholder {
  display: grid;
  width: 68px;
  height: 56px;
  flex: 0 0 68px;
  place-items: center;
  border-radius: 8px;
  background: #f7fafc;
  object-fit: cover;
}

.weekly-shuffle-photo-placeholder {
  color: #718096;
  font-size: 1.6rem;
}

.weekly-shuffle-slot-text {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.weekly-shuffle-slot-text strong {
  color: #718096;
  font-size: 0.78rem;
}

.weekly-shuffle-slot-text span {
  color: #2d3748;
  font-size: 0.92rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.weekly-shuffle-slot-text small {
  color: #718096;
  font-size: 0.76rem;
  line-height: 1.35;
}

.weekly-shuffle-remix-button {
  justify-self: start;
  min-height: 36px;
  padding: 6px 10px;
  border: 1px solid #cbd5e0;
  background: #f7fafc;
  color: #4a5568;
  font-size: 0.85rem;
}

.weekly-shuffle-accept-button {
  width: 100%;
  border: 1px solid #48bb78;
  background: #48bb78;
  color: #ffffff;
}

.weekly-shuffle-start-button:disabled,
.weekly-shuffle-remix-button:disabled,
.weekly-shuffle-accept-button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

@media (max-width: 650px) {
  .weekly-shuffle-entry {
    margin: 12px 9px;
  }

  .weekly-shuffle-panel {
    padding-right: 9px;
    padding-left: 9px;
  }

  .weekly-shuffle-grid {
    grid-template-columns: 1fr;
  }
}


.weekly-cooked-actions {
  align-items: center;
}

.weekly-cooked-status {
  display: inline-flex;
  align-items: center;
  min-height: 38px;
  padding: 8px 12px;
  border-radius: 8px;
  background: #edf7ef;
  color: #276749;
  font-size: 0.88rem;
  font-weight: 600;
}

.weekly-cooked-undo-button {
  min-height: 38px;
  padding: 8px 12px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #ffffff;
  color: #4a5568;
  font: inherit;
  font-size: 0.85rem;
  cursor: pointer;
}

.weekly-cooked-undo-button:disabled {
  opacity: 0.5;
  cursor: wait;
}


.cooking-history-view {
  display: grid;
  gap: 18px;
}

.cooking-history-form-section,
.cooking-history-list-section {
  padding: 16px;
  border: 1px solid #e2e8f0;
  border-radius: 12px;
  background: #ffffff;
}

.cooking-history-form-section h3,
.cooking-history-list-section h3 {
  margin: 0 0 8px;
  color: #2d3748;
}

.cooking-history-form-section > p {
  margin: 0 0 14px;
  color: #718096;
  font-size: 0.9rem;
}

.cooking-history-form {
  display: grid;
  gap: 9px;
}

.cooking-history-form label {
  margin-top: 5px;
  color: #4a5568;
  font-size: 0.9rem;
  font-weight: 600;
}

.cooking-history-form input,
.cooking-history-form select {
  box-sizing: border-box;
  width: 100%;
  min-height: 42px;
  padding: 9px 11px;
  border: 1px solid #cbd5e0;
  border-radius: 8px;
  background: #ffffff;
  color: #2d3748;
  font: inherit;
}

.cooking-history-form .submit-btn {
  margin-top: 8px;
}

.cooking-history-list {
  display: grid;
  gap: 10px;
  margin-top: 12px;
}

.cooking-history-card {
  display: grid;
  gap: 10px;
  padding: 14px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #fff;
}

.cooking-history-card-main {
  display: grid;
  gap: 5px;
  min-width: 0;
}

.cooking-history-card-main strong {
  color: #2d3748;
  font-size: 1rem;
}

.cooking-history-card-main time,
.cooking-history-card-main span,
.cooking-history-linked-note {
  color: #718096;
  font-size: 0.86rem;
}

.cooking-history-entry-actions,
.cooking-history-delete-confirm {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.cooking-history-delete-confirm p {
  flex-basis: 100%;
  margin: 0;
  color: #744210;
  font-size: 0.88rem;
}

.cooking-history-linked-note {
  margin: 0;
}


.last-cooked-date {
  margin: 10px 0;
  color: #276749;
  font-size: 0.9rem;
  font-weight: 600;
}

.last-cooked-date-empty {
  color: #718096;
  font-weight: 400;
}


.cooking-history-edit-form {
  margin-top: 8px;
  padding: 14px;
  border: 1px solid #e2e8f0;
  border-radius: 10px;
  background: #f7fafc;
}

.cooking-history-edit-form .cooking-history-entry-actions {
  margin-top: 8px;
}

.cooking-history-edit-form .submit-btn {
  margin-top: 0;
}


/* Kochhistorie: Kalenderansichten */

.history-main-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.history-main-heading h2 {
  margin: 0;
  color: #2d3748;
}

.history-main-heading p {
  margin: 5px 0 0;
  color: #718096;
  font-size: 0.9rem;
}

.history-add-button {
  min-height: 42px;
  padding: 9px 14px;
  border: 0;
  border-radius: 9px;
  background: #52796f;
  color: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.history-section-heading,
.history-calendar-toolbar,
.history-day-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.history-section-heading h3,
.history-calendar-toolbar h3,
.history-day-toolbar h3 {
  margin: 0;
  color: #2d3748;
  text-align: center;
}

.history-back-button {
  min-height: 40px;
  padding: 7px 12px;
  border: 1px solid #d5ded9;
  border-radius: 8px;
  background: #fff;
  color: #41645b;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.history-calendar {
  min-width: 0;
}

.history-calendar-section {
  display: grid;
  gap: 14px;
  padding: 14px;
  border: 1px solid #e2e8f0;
  border-radius: 13px;
  background: #fff;
}

.history-month-weekdays,
.history-month-days {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 5px;
}

.history-month-weekdays {
  color: #718096;
  text-align: center;
  font-size: 0.78rem;
  font-weight: 700;
}

.history-month-weeks {
  display: grid;
  gap: 10px;
}

.history-month-week {
  min-width: 0;
  padding: 8px;
  border: 1px solid #edf0ed;
  border-radius: 10px;
  background: #fbfcfb;
}

.history-week-open-button {
  display: flex;
  justify-content: space-between;
  width: 100%;
  min-height: 34px;
  margin-bottom: 5px;
  padding: 5px 7px;
  border: 0;
  border-radius: 6px;
  background: #eef4f0;
  color: #41645b;
  font: inherit;
  font-size: 0.82rem;
  font-weight: 600;
  cursor: pointer;
}

.history-month-day {
  display: flex;
  min-width: 0;
  min-height: 75px;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 5px 2px;
  border-radius: 7px;
  color: #4a5568;
  font-size: 0.83rem;
}

.history-day-outside-month {
  opacity: 0.35;
}

.history-day-has-meals {
  background: #f0f6f1;
}

.history-month-thumbnails {
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 2px;
}

.history-month-thumbnails img,
.history-thumbnail-placeholder {
  width: 27px;
  height: 27px;
  border-radius: 5px;
  object-fit: cover;
}

.history-thumbnail-placeholder {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: #e8eee9;
  font-size: 0.9rem;
}

.history-month-day small {
  color: #52796f;
  font-size: 0.62rem;
}

.history-week-days {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 8px;
}

.history-week-day-card {
  display: flex;
  min-width: 0;
  min-height: 145px;
  flex-direction: column;
  align-items: center;
  gap: 7px;
  padding: 8px 4px;
  border: 1px solid #e2e8f0;
  border-radius: 9px;
  background: #fff;
  color: #2d3748;
  font: inherit;
  cursor: pointer;
}

.history-week-day-has-meals {
  border-color: #b7cfc0;
  background: #f2f7f3;
}

.history-week-day-name {
  overflow: hidden;
  max-width: 100%;
  color: #718096;
  font-size: 0.74rem;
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
  height: 42px;
  object-fit: cover;
}

.history-week-empty {
  color: #a0aec0;
  font-size: 0.72rem;
}

.history-week-day-card small {
  color: #52796f;
  font-size: 0.68rem;
}

.history-day-list {
  display: grid;
  gap: 12px;
}

.history-day-entry {
  display: grid;
  grid-template-columns: 104px minmax(0, 1fr);
  align-items: start;
  gap: 12px;
}

.history-entry-photo {
  width: 104px;
  height: 104px;
  overflow: hidden;
  border-radius: 9px;
  background: #edf2ee;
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

.history-day-entry > .cooking-history-card-main {
  grid-column: 2;
  grid-row: 1;
  min-width: 0;
}

.history-day-entry > button,
.history-day-entry > form,
.history-day-entry > .cooking-history-entry-actions,
.history-day-entry > .cooking-history-linked-note {
  grid-column: 1 / -1;
}

@media (max-width: 600px) {
  .history-calendar-section {
    padding: 8px;
  }

  .history-week-days {
    grid-template-columns: 1fr;
  }

  .history-week-day-card {
    display: grid;
    grid-template-columns: 70px 28px minmax(0, 1fr) 70px;
    min-height: 65px;
    text-align: left;
  }

  .history-week-thumbnails {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .history-week-thumbnails img,
  .history-week-thumbnails .history-thumbnail-placeholder {
    height: 45px;
  }

  .history-month-day {
    min-height: 62px;
  }

  .history-month-thumbnails img,
  .history-month-thumbnails .history-thumbnail-placeholder {
    width: 22px;
    height: 22px;
  }

  .history-calendar-toolbar h3 {
    font-size: 0.95rem;
  }

  .history-main-heading {
    align-items: stretch;
  }

  .history-add-button {
    width: 100%;
  }

  .history-day-entry {
    grid-template-columns: 80px minmax(0, 1fr);
    gap: 9px;
  }

  .history-entry-photo {
    width: 80px;
    height: 80px;
  }
}


/* Familienvorlieben in Rezeptformularen */

.recipe-preferences-editor {
  display: grid;
  gap: 12px;
  margin: 20px 0;
  padding: 16px;
  border: 1px solid #dfe8e1;
  border-radius: 12px;
  background: #f8faf8;
}

.recipe-preferences-editor h3,
.recipe-preferences-editor p {
  margin: 0;
}

.recipe-preferences-editor > p {
  color: #718096;
  font-size: 0.88rem;
}

.recipe-preference-person {
  display: grid;
  grid-template-columns: minmax(100px, 0.65fr) minmax(0, 1.6fr);
  align-items: center;
  gap: 10px;
  padding: 10px 0;
  border-top: 1px solid #e7ece8;
}

.recipe-preference-choices {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.recipe-preference-choices button {
  min-height: 38px;
  padding: 7px 10px;
  border: 1px solid #d5ded8;
  border-radius: 8px;
  background: #fff;
  color: #52635a;
  font: inherit;
  font-size: 0.82rem;
  cursor: pointer;
  transition: background 120ms ease, border-color 120ms ease;
}

.recipe-preference-choices button.preference-active {
  border-color: #52796f;
  background: #e8f1eb;
  color: #315d4c;
  font-weight: 700;
}

.recipe-preference-choices button.preference-dislikes.preference-active {
  border-color: #c98282;
  background: #faeeee;
  color: #923d3d;
}

.recipe-preference-choices button.preference-neutral.preference-active {
  border-color: #9aa8a0;
  background: #edf0ee;
  color: #48554d;
}

.recipe-preference-empty {
  padding: 8px 0;
  color: #718096;
}

@media (max-width: 600px) {
  .recipe-preference-person {
    grid-template-columns: 1fr;
    gap: 7px;
  }

  .recipe-preference-choices {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .recipe-preference-choices button {
    padding: 7px 4px;
    font-size: 0.72rem;
  }
}


/* Shuffle: Hauptaktionen und eigenes Einstellungsfenster */

.weekly-shuffle-primary-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 9px;
}

.weekly-shuffle-primary-actions .weekly-shuffle-start-button {
  flex: 1 1 220px;
}

.weekly-shuffle-settings-button {
  min-height: 42px;
  padding: 9px 13px;
  border: 1px solid #d5ded8;
  border-radius: 9px;
  background: #fff;
  color: #49675a;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.weekly-settings-overlay {
  position: fixed;
  z-index: 1200;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow-y: auto;
  padding: 18px;
  background: rgb(18 28 22 / 55%);
}

.weekly-settings-modal {
  display: grid;
  gap: 18px;
  width: min(100%, 560px);
  max-height: min(88dvh, 760px);
  overflow-y: auto;
  padding: 22px;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 18px 55px rgb(0 0 0 / 22%);
}

.weekly-settings-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.weekly-settings-heading h3,
.weekly-settings-group h4 {
  margin: 0;
  color: #2d3748;
}

.weekly-settings-group {
  display: grid;
  gap: 10px;
  padding: 14px;
  border: 1px solid #e5ebe6;
  border-radius: 10px;
  background: #fafcfa;
}

.weekly-settings-group > p {
  margin: 0;
  color: #718096;
  font-size: 0.87rem;
}

.weekly-settings-member-list {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.weekly-settings-member,
.weekly-settings-switch {
  display: flex;
  align-items: center;
  gap: 9px;
  min-height: 38px;
  color: #3e5147;
  font-size: 0.9rem;
}

.weekly-settings-member input,
.weekly-settings-switch input {
  width: 18px;
  height: 18px;
  accent-color: #52796f;
}

.weekly-settings-actions {
  display: flex;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 9px;
}

@media (max-width: 600px) {
  .weekly-shuffle-primary-actions {
    display: grid;
    grid-template-columns: 1fr;
  }

  .weekly-settings-member-list {
    grid-template-columns: 1fr;
  }

  .weekly-settings-modal {
    padding: 15px;
  }
}


/* Tagesplan: kompakte Wochenübersicht und große Rezeptbilder */

.weekly-plan-view {
  padding-bottom: 96px;
}

.weekly-view-heading {
  align-items: center;
  margin-bottom: 12px;
}

.weekly-view-heading h2 {
  font-size: clamp(1.4rem, 2.5vw, 2rem);
}

.weekly-view-heading p {
  margin-top: 5px;
  line-height: 1.4;
}

.weekly-week-strip {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 8px;
  width: min(100%, 1150px);
  margin: 0 auto 16px;
}

.weekly-week-day {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-width: 0;
  min-height: 62px;
  padding: 6px 3px;
  border: 1px solid #e2e8f0;
  border-radius: 11px;
  background: #ffffff;
  color: #4a5568;
  cursor: pointer;
  font: inherit;
}

.weekly-week-day span {
  font-size: 0.78rem;
  text-transform: capitalize;
}

.weekly-week-day strong {
  font-size: 1.1rem;
}

.weekly-week-day.is-active {
  border-color: #52796f;
  background: #e9f2ee;
  color: #315a4c;
  box-shadow: inset 0 0 0 1px #52796f;
}

.weekly-week-day:focus-visible,
.weekly-nav-button:focus-visible,
.weekly-slot-summary:focus-visible {
  outline: 3px solid #78a895;
  outline-offset: 3px;
}

.weekly-attendees-toggle {
  min-height: 52px;
  padding: 8px 14px;
}

.weekly-meals {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: stretch;
  gap: clamp(10px, 1.8vw, 20px);
  padding: clamp(12px, 2vw, 22px);
}

.weekly-meal-slot {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.weekly-slot-summary {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  width: 100%;
  min-width: 0;
  min-height: 100%;
  padding: 0;
  overflow: hidden;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  background: #ffffff;
  text-align: left;
  transform: none;
  box-shadow: 0 2px 9px rgba(45, 55, 72, 0.06);
}

.weekly-slot-summary:active {
  transform: scale(0.99);
}

.weekly-slot-photo,
.weekly-slot-photo-placeholder,
.weekly-empty-slot-icon {
  display: block;
  width: 100%;
  height: auto;
  min-height: 180px;
  aspect-ratio: 4 / 3;
}

.weekly-slot-photo {
  object-fit: cover;
  object-position: center;
}

.weekly-slot-photo-placeholder,
.weekly-empty-slot-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #f1f5f2;
  color: #718096;
  font-size: 3rem;
}

.weekly-slot-summary-content {
  box-sizing: border-box;
  width: 100%;
  padding: 13px 14px;
}

.weekly-slot-summary-content strong {
  font-size: 1rem;
  line-height: 1.4;
}

.weekly-slot-summary-content small {
  margin-top: 5px;
  font-size: 0.85rem;
}

.weekly-navigation {
  position: sticky;
  bottom: max(10px, env(safe-area-inset-bottom));
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 18px;
  width: min(100%, 360px);
  margin: 20px auto 6px;
  padding: 8px 14px;
  border: 1px solid #dce5df;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 4px 18px rgba(45, 55, 72, 0.16);
  backdrop-filter: blur(8px);
}

.weekly-navigation-label {
  min-width: 120px;
}

@media (max-width: 650px) {
  .weekly-week-strip {
    gap: 4px;
  }

  .weekly-week-day {
    min-height: 54px;
    border-radius: 8px;
  }

  .weekly-week-day span {
    font-size: 0.68rem;
  }

  .weekly-week-day strong {
    font-size: 0.95rem;
  }

  .weekly-meals {
    grid-template-columns: minmax(0, 1fr);
    gap: 13px;
    padding: 10px;
  }

  .weekly-slot-photo,
  .weekly-slot-photo-placeholder,
  .weekly-empty-slot-icon {
    min-height: 150px;
    aspect-ratio: 16 / 9;
  }

  .weekly-slot-summary-content {
    padding: 12px;
  }

  .weekly-navigation {
    width: min(100%, 330px);
  }
}


/* Kochhistorie: Tagesfokus und schnelle Zeitnavigation */

.history-day-toolbar {
  display: grid;
  grid-template-columns: 48px minmax(0, 1fr) 48px;
  align-items: center;
  gap: 12px;
}

.history-day-toolbar h3 {
  font-size: clamp(1.05rem, 2.4vw, 1.4rem);
  line-height: 1.35;
}

.history-quick-navigation {
  position: sticky;
  bottom: max(10px, env(safe-area-inset-bottom));
  z-index: 15;
  display: flex;
  justify-content: center;
  flex-wrap: wrap;
  gap: 9px;
  width: fit-content;
  max-width: 100%;
  margin: 8px auto 12px;
  padding: 9px 12px;
  border: 1px solid #d5ded9;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.96);
  box-shadow: 0 4px 16px rgba(45, 55, 72, 0.14);
  backdrop-filter: blur(8px);
}

.history-quick-navigation .history-back-button {
  min-width: 76px;
}

.history-month-day {
  appearance: none;
  border: 0;
  background: transparent;
  font: inherit;
  cursor: pointer;
}

.history-month-day:focus-visible,
.history-quick-navigation button:focus-visible {
  outline: 3px solid #78a895;
  outline-offset: 3px;
}

.history-day-entry {
  grid-template-columns: 150px minmax(0, 1fr);
  gap: 16px;
  padding: 14px;
}

.history-entry-photo {
  width: 150px;
  height: 150px;
  border-radius: 12px;
}

@media (max-width: 600px) {
  .history-day-toolbar {
    grid-template-columns: 42px minmax(0, 1fr) 42px;
    gap: 6px;
  }

  .history-day-toolbar h3 {
    font-size: 1rem;
  }

  .history-day-entry {
    grid-template-columns: 96px minmax(0, 1fr);
    gap: 10px;
    padding: 10px;
  }

  .history-entry-photo {
    width: 96px;
    height: 96px;
  }

  .history-quick-navigation {
    width: fit-content;
    gap: 6px;
    padding: 7px;
  }

  .history-quick-navigation .history-back-button {
    min-width: 68px;
    min-height: 38px;
    padding: 6px 9px;
    font-size: 0.85rem;
  }
}


/* Löschbestätigung oberhalb der Rezeptdetailansicht */
.delete-confirm-overlay {
  z-index: 1300;
}

.delete-modal {
  z-index: 1301;
}

.delete-error-message {
  margin: 14px 0;
  padding: 13px 15px;
  border: 1px solid #e8b4b4;
  border-radius: 9px;
  background: #fff3f3;
  color: #9b2c2c;
  font-size: 0.94rem;
  line-height: 1.5;
}

.delete-modal button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

</style>
