<template>
  <div
    class="weekly-plan-view"
    @touchstart.passive="emit('touch-start', $event)"
    @touchend.passive="emit('touch-end', $event)"
  >
    <div class="weekly-view-heading">
      <div>
        <h2>Wochenplanung</h2>
        <p>
          {{ weeklyRangeLabel }}
          · Kalenderwoche {{ weeklyCalendarWeekNumber }}
        </p>
      </div>

      <div class="weekly-week-nav" role="group" aria-label="Kalenderwoche wechseln">
        <button
          type="button"
          class="btn btn-secondary btn-sm weekly-week-nav-btn"
          :disabled="weeklyLoading || weeklyBusy || weeklyShuffleBusy"
          @click="emit('shift-week', -1)"
        >
          ‹ Vorherige
        </button>

        <button
          type="button"
          class="btn btn-sm weekly-week-today-btn"
          :disabled="
            weeklyLoading ||
            weeklyBusy ||
            weeklyShuffleBusy ||
            (isCurrentWeeklyWeek && selectedWeeklyDay?.plan_date === todayWeeklyDay?.plan_date)
          "
          @click="emit('go-today')"
        >
          Heute
        </button>

        <button
          type="button"
          class="btn btn-secondary btn-sm weekly-week-nav-btn"
          :disabled="weeklyLoading || weeklyBusy || weeklyShuffleBusy"
          @click="emit('shift-week', 1)"
        >
          Nächste ›
        </button>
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
        :class="{
          'is-active': day.plan_date === selectedWeeklyDay?.plan_date,
          'is-in-window': index >= weeklyWindowOffset && index <= weeklyWindowOffset + 2,
          'is-today': isTodayDate(day.plan_date),
          'is-past': !canShufflePlanDate(day.plan_date),
          'has-planned': hasPlannedWeeklyDay(day),
          'has-cooked': hasCookedWeeklyDay(day)
        }"
        :aria-current="day.plan_date === selectedWeeklyDay?.plan_date ? 'date' : undefined"
        :aria-label="formatWeeklyDay(day.plan_date)"
        @click="emit('select-strip-day', index)"
      >
        <span class="weekly-week-day-abbr">{{ formatWeeklyDayShort(day.plan_date) }}</span>
        <strong class="tabular-nums">{{ day.plan_date.slice(8, 10) }}</strong>
        <span
          class="weekly-day-status-dot"
          :class="dayStripDotClass(day)"
          :title="dayStripDotTitle(day)"
          aria-hidden="true"
        ></span>
      </button>
    </nav>

    <PantryCheckBanner
      v-if="!weeklyLoading && weeklyPlan && weeklyPantryCheck && weeklyPantryCheck.overallStatus !== 'no-meals'"
      :result="weeklyPantryCheck"
      @open-details="emit('open-weekly-pantry-details')"
      @open-shopping="emit('open-weekly-pantry-shopping')"
    />

    <div
      v-if="!weeklyLoading && weeklyPlan"
      class="weekly-template-toolbar"
    >
      <button
        type="button"
        class="btn btn-primary btn-sm"
        :disabled="weeklyBusy || weeklyShuffleBusy || weeklyTemplateBusy"
        @click="emit('create-shopping-list')"
      >
        Einkauf für diese Woche erstellen
      </button>
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        :disabled="weeklyBusy || weeklyShuffleBusy || weeklyTemplateBusy"
        @click="openTemplatesModal('save')"
      >
        Als Vorlage speichern
      </button>
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        :disabled="weeklyBusy || weeklyShuffleBusy || weeklyTemplateBusy"
        @click="openTemplatesModal('templates')"
      >
        Vorlagen &amp; Woche kopieren
      </button>
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        :disabled="weeklyBusy || weeklyShuffleBusy"
        @click="emit('open-meal-config')"
      >
        Mahlzeiten
      </button>
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        :disabled="weeklyBusy || weeklyShuffleBusy"
        @click="showWeeklyPrintDialog = true"
      >
        Wochenplan drucken
      </button>
    </div>

    <section
      v-if="!weeklyLoading && weeklyPlan"
      class="weekly-shuffle-entry weekly-shuffle-primary-entry"
    >
      <div class="weekly-shuffle-primary-actions">
        <button
          type="button"
          class="weekly-shuffle-start-button"
          :disabled="
            weeklyBusy ||
            weeklyShuffleBusy ||
            !selectedWeeklyDay ||
            !canShufflePlanDay(selectedWeeklyDay)
          "
          @click="emit('start-shuffle-day')"
        >
          <template v-if="!selectedWeeklyDay || !canShufflePlanDate(selectedWeeklyDay.plan_date)">
            Vergangener Tag
          </template>
          <template v-else-if="!canShufflePlanDay(selectedWeeklyDay)">
            Keine aktiven Mahlzeiten
          </template>
          <template v-else-if="countActivePlannedForDay(selectedWeeklyDay) > 0">
            🎲 Neu mischen ({{ isTodayDate(selectedWeeklyDay.plan_date) ? 'Heute' : formatWeeklyDayShort(selectedWeeklyDay.plan_date) }})
          </template>
          <template v-else>
            🎲 Tag ({{ isTodayDate(selectedWeeklyDay.plan_date) ? 'Heute' : formatWeeklyDayShort(selectedWeeklyDay.plan_date) }})
          </template>
        </button>

        <button
          type="button"
          class="weekly-shuffle-week-button"
          :disabled="
            weeklyBusy ||
            weeklyShuffleBusy ||
            !hasShuffleableWeeklyDays
          "
          @click="emit('start-shuffle-week')"
        >
          📅 Woche mischen
        </button>
      </div>

      <div class="weekly-shuffle-members-bar">
        <div class="weekly-shuffle-members-header">
          <strong>Berücksichtigen:</strong>
          <span>{{ activeShuffleFilterSummary }}</span>
        </div>

        <div
          class="weekly-shuffle-member-chips"
          role="group"
          aria-label="Familienmitglieder und Vorlieben für Shuffle"
        >
          <button
            v-if="familyMembers.length > 0"
            type="button"
            class="weekly-shuffle-member-chip"
            :class="{ 'is-active': !shuffleIgnoreFamilyPreferences && activeShuffleMemberIds.length === 0 }"
            :aria-pressed="!shuffleIgnoreFamilyPreferences && activeShuffleMemberIds.length === 0"
            :disabled="weeklyBusy || weeklyShuffleBusy"
            @click="emit('select-all-shuffle-members')"
          >
            Alle
          </button>

          <button
            v-for="member in familyMembers"
            :key="member.id"
            type="button"
            class="weekly-shuffle-member-chip"
            :class="{ 'is-active': !shuffleIgnoreFamilyPreferences && activeShuffleMemberIds.includes(member.id) }"
            :aria-pressed="!shuffleIgnoreFamilyPreferences && activeShuffleMemberIds.includes(member.id)"
            :disabled="weeklyBusy || weeklyShuffleBusy"
            @click="emit('toggle-shuffle-member', member.id)"
          >
            {{ member.name }}
          </button>

          <button
            type="button"
            class="weekly-shuffle-member-chip"
            :class="{ 'is-active': shuffleIgnoreFamilyPreferences }"
            :aria-pressed="shuffleIgnoreFamilyPreferences"
            :disabled="weeklyBusy || weeklyShuffleBusy"
            @click="emit('toggle-shuffle-ignore-preferences')"
          >
            Ohne Vorlieben
          </button>
        </div>

        <div class="weekly-shuffle-inline-options">
          <label class="weekly-shuffle-inline-check">
            <input
              type="checkbox"
              :checked="excludeRecentlyCooked"
              :disabled="weeklyBusy || weeklyShuffleBusy"
              @change="emit('toggle-exclude-recent', $event)"
            />
            <span>Kürzlich gekochte ausschließen</span>
          </label>

          <div v-if="excludeRecentlyCooked" class="weekly-shuffle-inline-period">
            <label for="weekly-recent-cooked-days-inline">Zeitraum:</label>
            <select
              id="weekly-recent-cooked-days-inline"
              :value="recentlyCookedDays"
              :disabled="weeklyBusy || weeklyShuffleBusy"
              @change="emit('change-recent-days', $event)"
            >
              <option :value="3">Letzte 3 Tage</option>
              <option :value="5">Letzte 5 Tage</option>
              <option :value="7">Letzte 7 Tage</option>
              <option :value="10">Letzte 10 Tage</option>
              <option :value="14">Letzte 14 Tage</option>
            </select>
          </div>
        </div>
      </div>
    </section>

    <!-- Separates Pop-up für Shuffle-Vorschläge und Überschreibungsabfrage -->
    <div
      v-if="weeklyShuffleModalDay && weeklyShuffleModalSession"
      class="weekly-shuffle-overlay"
      @click.self="emit('close-shuffle-modal')"
    >
      <section
        class="weekly-shuffle-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="weekly-shuffle-modal-title"
      >
        <header class="weekly-shuffle-modal-heading">
          <div class="weekly-shuffle-modal-title-wrap">
            <div class="weekly-day-heading-meta">
              <h3 id="weekly-shuffle-modal-title">
                Zufallsvorschläge · {{ formatWeeklyDay(weeklyShuffleModalDay.plan_date) }}
              </h3>
              <span
                v-if="isTodayDate(weeklyShuffleModalDay.plan_date)"
                class="weekly-day-today-badge"
              >
                Heute
              </span>
            </div>
            <p class="weekly-shuffle-modal-subtitle">
              {{ activeShuffleFilterSummary }}
            </p>
          </div>

          <button
            type="button"
            class="weekly-picker-close"
            aria-label="Vorschlagsfenster schließen"
            :disabled="weeklyBusy || weeklyShuffleBusy"
            @click="emit('close-shuffle-modal')"
          >
            ×
          </button>
        </header>

        <div
          v-if="weeklyShuffleWeekDays.length > 1"
          class="weekly-shuffle-modal-day-tabs"
          role="tablist"
          aria-label="Vorbereitete Tage im Shuffle"
        >
          <button
            v-for="preparedDay in weeklyShuffleWeekDays"
            :key="preparedDay.id"
            type="button"
            role="tab"
            class="weekly-shuffle-modal-day-tab"
            :class="{
              'is-active': preparedDay.plan_date === weeklyShuffleModalDay.plan_date,
              'has-planned': countActivePlannedForDay(preparedDay) > 0
            }"
            :aria-selected="preparedDay.plan_date === weeklyShuffleModalDay.plan_date"
            :disabled="weeklyBusy || weeklyShuffleBusy"
            @click="emit('select-shuffle-modal-day', preparedDay.plan_date)"
          >
            {{ formatWeeklyDayShort(preparedDay.plan_date) }} {{ preparedDay.plan_date.slice(8, 10) }}.
          </button>
        </div>

        <div class="weekly-shuffle-modal-toolbar">
          <div
            class="weekly-shuffle-member-chips"
            role="group"
            aria-label="Familienmitglieder im Vorschlag anpassen"
          >
            <button
              v-if="familyMembers.length > 0"
              type="button"
              class="weekly-shuffle-member-chip"
              :class="{ 'is-active': !shuffleIgnoreFamilyPreferences && activeShuffleMemberIds.length === 0 }"
              :aria-pressed="!shuffleIgnoreFamilyPreferences && activeShuffleMemberIds.length === 0"
              :disabled="weeklyBusy || weeklyShuffleBusy"
              @click="emit('select-all-shuffle-members')"
            >
              Alle
            </button>
            <button
              v-for="member in familyMembers"
              :key="member.id"
              type="button"
              class="weekly-shuffle-member-chip"
              :class="{ 'is-active': !shuffleIgnoreFamilyPreferences && activeShuffleMemberIds.includes(member.id) }"
              :aria-pressed="!shuffleIgnoreFamilyPreferences && activeShuffleMemberIds.includes(member.id)"
              :disabled="weeklyBusy || weeklyShuffleBusy"
              @click="emit('toggle-shuffle-member', member.id)"
            >
              {{ member.name }}
            </button>
            <button
              type="button"
              class="weekly-shuffle-member-chip"
              :class="{ 'is-active': shuffleIgnoreFamilyPreferences }"
              :aria-pressed="shuffleIgnoreFamilyPreferences"
              :disabled="weeklyBusy || weeklyShuffleBusy"
              @click="emit('toggle-shuffle-ignore-preferences')"
            >
              Ohne Vorlieben
            </button>
          </div>

          <div class="weekly-shuffle-modal-actions">
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="weeklyBusy || weeklyShuffleBusy"
              @click="emit('reroll-shuffle-day', weeklyShuffleModalDay.plan_date)"
            >
              ↻ Alle neu würfeln
            </button>
          </div>
        </div>

        <p v-if="weeklyError" class="weekly-message weekly-error" role="alert">
          {{ weeklyError }}
        </p>

        <!-- Bestätigung bei bereits geplanten Gerichten -->
        <section
          v-if="
            pendingShuffleOverwrite &&
            pendingShuffleOverwrite.planDate === weeklyShuffleModalDay.plan_date
          "
          class="weekly-shuffle-overwrite-confirm"
          role="alertdialog"
          aria-labelledby="shuffle-overwrite-title"
        >
          <h4 id="shuffle-overwrite-title">
            Alte geplante Gerichte löschen und ersetzen?
          </h4>
          <p>
            Für {{ formatWeeklyDay(weeklyShuffleModalDay.plan_date) }}
            sind bereits {{ pendingShuffleOverwrite.existingItems.length }}
            {{ pendingShuffleOverwrite.existingItems.length === 1 ? 'Gericht' : 'Gerichte' }}
            eingeplant:
          </p>

          <ul class="weekly-shuffle-existing-list">
            <li
              v-for="(item, idx) in pendingShuffleOverwrite.existingItems"
              :key="idx"
            >
              <strong>{{ item.slotLabel }}:</strong> {{ item.recipeName }}
            </li>
          </ul>

          <p
            v-if="pendingShuffleOverwrite.hasCookedItems"
            class="weekly-shuffle-cooked-keep-note"
          >
            Hinweis: Bereits als gekocht markierte Gerichte dieses Tages bleiben erhalten.
          </p>

          <div class="weekly-shuffle-overwrite-actions">
            <button
              type="button"
              class="btn btn-secondary"
              :disabled="weeklyBusy"
              @click="emit('cancel-shuffle-overwrite')"
            >
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-danger-solid"
              :disabled="weeklyBusy"
              @click="
                emit(
                  'accept-shuffle-proposal',
                  weeklyShuffleModalDay,
                  pendingShuffleOverwrite.proposal,
                  true
                )
              "
            >
              {{
                weeklyBusy
                  ? 'Wird gespeichert ...'
                  : `Alte löschen & Vorschlag ${pendingShuffleOverwrite.proposal.key} übernehmen`
              }}
            </button>
          </div>
        </section>

        <template v-else>
          <p
            v-if="countActivePlannedForDay(weeklyShuffleModalDay) > 0"
            class="weekly-shuffle-existing-hint"
            role="status"
          >
            Für diesen Tag {{ countActivePlannedForDay(weeklyShuffleModalDay) === 1 ? 'ist bereits 1 Gericht' : `sind bereits ${countActivePlannedForDay(weeklyShuffleModalDay)} Gerichte` }} geplant. Bei Auswahl wirst du gefragt, ob die alten Einträge gelöscht werden sollen.
          </p>

          <div class="weekly-shuffle-grid">
            <article
              v-for="proposal in weeklyShuffleModalSession.proposals"
              :key="proposal.key"
              class="weekly-shuffle-card"
            >
              <header class="weekly-shuffle-card-heading">
                <h4>Vorschlag {{ proposal.key }}</h4>
              </header>

              <div class="weekly-shuffle-slots">
                <section
                  v-for="slotSpec in proposal.slots"
                  :key="slotSpec.mealSlotId"
                  class="weekly-shuffle-slot"
                >
                  <div class="weekly-shuffle-slot-content">
                    <img
                      v-if="
                        getWeeklyShuffleSlotRecipe(proposal, slotSpec.mealSlotId) &&
                        recipePhotoPreviews[
                          getWeeklyShuffleSlotRecipe(proposal, slotSpec.mealSlotId)?.id ?? ''
                        ]
                      "
                      :src="recipePhotoPreviews[
                        getWeeklyShuffleSlotRecipe(proposal, slotSpec.mealSlotId)?.id ?? ''
                      ]"
                      :alt="'Foto von ' + (
                        getWeeklyShuffleSlotRecipe(proposal, slotSpec.mealSlotId)?.name ?? ''
                      )"
                      loading="lazy"
                      decoding="async"
                    />
                    <div
                      v-else
                      class="weekly-shuffle-photo-placeholder"
                      aria-hidden="true"
                    >
                      {{ slotEmojiForSpec(slotSpec) }}
                    </div>

                    <div class="weekly-shuffle-slot-text">
                      <strong>
                        {{ activeMealStructure.length > 1 ? `${slotSpec.mealTypeName} · ${slotSpec.slotName}` : slotSpec.slotName }}
                      </strong>
                      <span
                        v-if="getWeeklyShuffleSlotRecipe(proposal, slotSpec.mealSlotId)"
                      >
                        {{ getWeeklyShuffleSlotRecipe(proposal, slotSpec.mealSlotId)?.name }}
                      </span>
                      <small
                        v-if="proposal.unavailableReasons[slotSpec.mealSlotId]"
                      >
                        {{
                          getWeeklyShuffleUnavailableMessage(
                            proposal.unavailableReasons[slotSpec.mealSlotId]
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
                      emit(
                        'reshuffle-slot',
                        weeklyShuffleModalDay.plan_date,
                        proposal.key,
                        slotSpec.mealSlotId
                      )
                    "
                  >
                    ↻ Neu
                  </button>
                </section>
              </div>

              <button
                type="button"
                class="weekly-shuffle-accept-button"
                :disabled="
                  weeklyBusy ||
                  weeklyShuffleBusy ||
                  !hasWeeklyShuffleCandidates(proposal)
                "
                @click="emit('accept-shuffle-proposal', weeklyShuffleModalDay, proposal)"
              >
                ✓ Vorschlag {{ proposal.key }} auswählen
              </button>
            </article>
          </div>
        </template>
      </section>
    </div>

    <p v-if="weeklyLoading" class="weekly-message">
      Wochenplan wird geladen ...
    </p>

    <p v-if="weeklyError && !weeklyShuffleModalDate && !showTemplateModal" class="weekly-message weekly-error" role="alert">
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
        :class="{ 'is-today': isTodayDate(day.plan_date) }"
      >
        <header class="weekly-day-heading">
          <div class="weekly-day-heading-top">
            <div class="weekly-day-heading-meta">
              <h3>{{ formatWeeklyDay(day.plan_date) }}</h3>
              <span v-if="isTodayDate(day.plan_date)" class="weekly-day-today-badge">Heute</span>
              <span v-else-if="!canShufflePlanDate(day.plan_date)" class="weekly-day-past-badge">Vergangen</span>
            </div>
            <span class="weekly-day-status-pill" :class="{ 'has-items': hasPlannedWeeklyDay(day) || hasCookedWeeklyDay(day) }">
              {{ weeklyDayStatusBadge(day) }}
            </span>
          </div>
          <span class="weekly-day-date-sub">{{ day.plan_date.split('-').reverse().join('.') }}</span>
        </header>

        <div v-if="activeMealStructure.length === 0" class="weekly-empty-config">
          <p>Aktuell ist keine Mahlzeit aktiv. Aktiviere mindestens eine Mahlzeit, um den Tag zu planen.</p>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="emit('open-meal-config')"
          >
            Mahlzeiten konfigurieren
          </button>
        </div>

        <div v-else class="weekly-meal-groups">
          <section
            v-for="meal in activeMealStructure"
            :key="meal.id"
            class="weekly-meal-group"
            :class="{ 'is-skipped': isMealSkippedOnDate(day.plan_date, meal.id) }"
          >
            <header class="weekly-meal-group-header">
              <h4>{{ meal.name }}</h4>
              <button
                type="button"
                class="weekly-meal-skip-btn"
                :disabled="weeklyBusy"
                @click="
                  emit(
                    'toggle-meal-day-skip',
                    day.plan_date,
                    meal.id,
                    !isMealSkippedOnDate(day.plan_date, meal.id),
                  )
                "
              >
                {{ isMealSkippedOnDate(day.plan_date, meal.id) ? 'Wieder aktivieren' : 'Auslassen' }}
              </button>
            </header>

            <p
              v-if="isMealSkippedOnDate(day.plan_date, meal.id)"
              class="weekly-meal-skipped-banner"
            >
              {{ meal.name }} für diesen Tag ausgelassen. Vorhandene Einträge bleiben gespeichert.
            </p>

            <section v-else class="weekly-meals">
              <article
                v-for="slot in meal.slots"
                :key="slot.id"
                class="weekly-meal-slot"
                :class="{
                  'is-empty': !getWeeklyDisplayedPlanItem(day, slot.id),
                  'is-cooked': getWeeklyDisplayedPlanItem(day, slot.id)?.status === 'cooked'
                }"
              >
                <button
                  type="button"
                  class="weekly-slot-summary"
                  :disabled="weeklyBusy"
                  @click="emit('open-recipe-picker', day, meal, slot)"
                >
                  <template v-if="getWeeklyDisplayedPlanItem(day, slot.id)">
                    <img
                      v-if="recipePhotoPreviews[getWeeklyDisplayedPlanItem(day, slot.id)?.recipe_id ?? '']"
                      class="weekly-slot-photo"
                      :src="recipePhotoPreviews[getWeeklyDisplayedPlanItem(day, slot.id)?.recipe_id ?? '']"
                      :alt="'Foto von ' + recipeNameForId(getWeeklyDisplayedPlanItem(day, slot.id)?.recipe_id ?? '')"
                      loading="lazy"
                      decoding="async"
                    />
                    <div v-else class="weekly-slot-photo-placeholder" aria-hidden="true">
                      {{ slotEmoji(slot) }}
                    </div>

                    <span class="weekly-slot-summary-content">
                      <span class="weekly-slot-course">{{ slot.name }}</span>
                      <strong>
                        {{ recipeNameForId(getWeeklyDisplayedPlanItem(day, slot.id)?.recipe_id ?? '') }}
                      </strong>
                      <small class="tabular-nums">
                        {{ getWeeklyDisplayedPlanItem(day, slot.id)?.servings }} Portionen
                      </small>
                    </span>
                  </template>

                  <template v-else>
                    <span class="weekly-empty-slot-icon" aria-hidden="true">
                      {{ slotEmoji(slot) }}
                    </span>
                    <span class="weekly-slot-summary-content">
                      <span class="weekly-slot-course">{{ slot.name }}</span>
                      <strong>Noch nichts geplant</strong>
                      <small>Antippen und Gericht auswählen</small>
                    </span>
                    <span class="weekly-slot-add-icon" aria-hidden="true">+</span>
                  </template>
                </button>

                <div
                  v-if="getWeeklyDisplayedPlanItem(day, slot.id)"
                  class="weekly-slot-actions weekly-cooked-actions"
                >
                  <template
                    v-if="getWeeklyDisplayedPlanItem(day, slot.id)?.status === 'cooked'"
                  >
                    <span
                      class="weekly-cooked-status"
                      :class="{
                        'is-auto': getWeeklyDisplayedPlanItem(day, slot.id)?.completion_type === 'auto_archived'
                      }"
                      role="status"
                    >
                      {{
                        getWeeklyDisplayedPlanItem(day, slot.id)?.completion_type === 'auto_archived'
                          ? 'Automatisch abgeschlossen'
                          : '✓ Gekocht'
                      }}
                    </span>

                    <small
                      v-if="getWeeklyDisplayedPlanItem(day, slot.id)?.completion_type === 'auto_archived'"
                      class="weekly-cooked-auto-hint"
                    >
                      Nicht als tatsächlich gekocht bestätigt
                    </small>

                    <button
                      v-if="getWeeklyDisplayedPlanItem(day, slot.id)?.completion_type !== 'auto_archived'"
                      type="button"
                      class="weekly-cooked-undo-button"
                      :disabled="weeklyBusy"
                      @click="emit('undo-cooked', day, slot.id)"
                    >
                      Rückgängig
                    </button>
                  </template>

                  <button
                    v-else
                    type="button"
                    class="weekly-save-button"
                    :disabled="weeklyBusy"
                    @click="emit('mark-cooked', day, slot.id)"
                  >
                    Als gekocht markieren
                  </button>
                </div>
              </article>
            </section>
          </section>
        </div>
      </article>
    </div>

    <!-- Tagesnavigation für das gleitende 3-Tage-Fenster -->
    <div v-if="!weeklyLoading && weeklyPlan" class="weekly-navigation" role="navigation" aria-label="Tagesnavigation">
      <button
        type="button"
        class="weekly-nav-button"
        :disabled="weeklyWindowOffset === 0"
        aria-label="Einen Tag zurück"
        @click="emit('shift-window', -1)"
      >
        ‹
      </button>

      <span class="weekly-navigation-label tabular-nums">
        Tage {{ weeklyWindowOffset + 1 }}–{{ Math.min(7, weeklyWindowOffset + 3) }} von 7
      </span>

      <button
        type="button"
        class="weekly-nav-button"
        :disabled="weeklyWindowOffset >= 4"
        aria-label="Einen Tag weiter"
        @click="emit('shift-window', 1)"
      >
        ›
      </button>
    </div>

    <!-- Modal: Wochenvorlagen & Woche kopieren -->
    <div
      v-if="showTemplateModal"
      class="weekly-picker-overlay"
      @click.self="closeTemplatesModal"
    >
      <section
        class="weekly-picker-modal weekly-template-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="weekly-template-modal-title"
      >
        <header class="weekly-picker-heading">
          <div>
            <h3 id="weekly-template-modal-title">
              {{
                weeklyApplyPreview
                  ? 'Übernahme prüfen'
                  : templateModalMode === 'save'
                    ? 'Aktuelle Woche als Vorlage speichern'
                    : 'Wochenvorlagen & Woche kopieren'
              }}
            </h3>
            <p>
              Zielwoche: {{ weeklyRangeLabel }} (KW {{ weeklyCalendarWeekNumber }})
            </p>
          </div>
          <button
            type="button"
            class="weekly-picker-close"
            aria-label="Vorlagenfenster schließen"
            :disabled="weeklyTemplateBusy"
            @click="closeTemplatesModal"
          >
            ×
          </button>
        </header>

        <p v-if="weeklyTemplateError" class="weekly-message weekly-error" role="alert">
          {{ weeklyTemplateError }}
        </p>

        <!-- Konflikt- & Übernahmevorschau -->
        <div v-if="weeklyApplyPreview" class="weekly-template-preview">
          <div class="weekly-template-preview-summary">
            <strong>{{ weeklyApplyPreview.sourceLabel }}</strong>
            <span>
              {{ weeklyApplyPreview.entries.length }} geplante
              {{ weeklyApplyPreview.entries.length === 1 ? 'Mahlzeit' : 'Mahlzeiten' }}
              für die Übernahme gefunden.
            </span>
            <span v-if="weeklyApplyPreview.skippedMissingRecipeCount > 0" class="weekly-template-warn">
              Hinweis: {{ weeklyApplyPreview.skippedMissingRecipeCount }} Rezept(e) aus dieser Vorlage existieren nicht mehr und werden übersprungen.
            </span>
            <span v-if="(weeklyApplyPreview.skippedInactiveMealCount ?? 0) > 0" class="weekly-template-warn">
              Hinweis: {{ weeklyApplyPreview.skippedInactiveMealCount }} Eintrag/Einträge für deaktivierte oder ausgelassene Mahlzeiten werden übersprungen.
            </span>
          </div>

          <div
            v-if="weeklyApplyPreview.conflicts.length === 0"
            class="weekly-template-clean-box"
          >
            <p>Keine Konflikte mit bestehenden Mahlzeiten in dieser Zielwoche.</p>
            <div class="weekly-slot-actions">
              <button
                type="button"
                class="weekly-save-button"
                :disabled="weeklyTemplateBusy"
                @click="emit('confirm-apply-preview', 'fill-empty')"
              >
                {{ weeklyTemplateBusy ? 'Wird übernommen ...' : 'Jetzt in Wochenplan übernehmen' }}
              </button>
              <button
                type="button"
                class="weekly-cancel-button"
                :disabled="weeklyTemplateBusy"
                @click="emit('clear-apply-preview')"
              >
                Zurück
              </button>
            </div>
          </div>

          <div v-else class="weekly-template-conflicts">
            <h4>Konflikte in der Zielwoche ({{ weeklyApplyPreview.conflicts.length }})</h4>
            <p class="weekly-template-conflict-note">
              Bestehende Mahlzeiten werden niemals ungefragt überschrieben. Bereits gekochte Einträge bleiben stets geschützt.
            </p>

            <ul class="weekly-template-conflict-list">
              <li
                v-for="conflict in weeklyApplyPreview.conflicts"
                :key="`${conflict.targetDate}_${conflict.mealSlotId}`"
              >
                <div class="weekly-conflict-slot-head">
                  <strong>{{ formatWeeklyDay(conflict.targetDate) }} · {{ conflictLabelFor(conflict) }}</strong>
                  <span
                    class="weekly-conflict-badge"
                    :class="conflict.existingStatus === 'cooked' ? 'is-cooked' : 'is-planned'"
                  >
                    {{ conflict.existingStatus === 'cooked' ? 'Bereits gekocht (geschützt)' : 'Bereits geplant' }}
                  </span>
                </div>
                <div class="weekly-conflict-compare">
                  <span>Vorhanden: {{ conflict.existingRecipeName }} ({{ conflict.existingServings }} Port.)</span>
                  <span>Neu: {{ conflict.incomingRecipeName }} ({{ conflict.incomingServings }} Port.)</span>
                </div>
              </li>
            </ul>

            <div class="weekly-template-conflict-actions">
              <button
                type="button"
                class="weekly-save-button"
                :disabled="weeklyTemplateBusy"
                @click="emit('confirm-apply-preview', 'fill-empty')"
              >
                {{
                  weeklyApplyPreview.plannedConflictCount > 0
                    ? 'Nur freie Plätze füllen'
                    : 'Freie Plätze übernehmen (gekochte behalten)'
                }}
              </button>

              <button
                v-if="weeklyApplyPreview.plannedConflictCount > 0"
                type="button"
                class="weekly-remove-button"
                :disabled="weeklyTemplateBusy"
                @click="emit('confirm-apply-preview', 'overwrite-planned')"
              >
                Bestehende geplante Einträge ersetzen
              </button>

              <button
                type="button"
                class="weekly-cancel-button"
                :disabled="weeklyTemplateBusy"
                @click="emit('clear-apply-preview')"
              >
                Abbrechen
              </button>
            </div>
          </div>
        </div>

        <template v-else>
          <div class="weekly-template-mode-tabs" role="tablist" aria-label="Vorlagen-Modus">
            <button
              type="button"
              role="tab"
              :aria-selected="templateModalMode === 'templates'"
              :class="{ 'is-active': templateModalMode === 'templates' }"
              @click="emit('update:templateModalMode', 'templates')"
            >
              Vorlagen &amp; Woche kopieren
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="templateModalMode === 'save'"
              :class="{ 'is-active': templateModalMode === 'save' }"
              @click="emit('update:templateModalMode', 'save')"
            >
              Als Vorlage speichern
            </button>
          </div>

          <form
            v-if="templateModalMode === 'save'"
            class="weekly-template-save-form"
            @submit.prevent="submitSaveTemplate"
          >
            <label for="weekly-template-name-input">Name der Wochenvorlage</label>
            <input
              id="weekly-template-name-input"
              v-model="newTemplateName"
              type="text"
              maxlength="80"
              required
              placeholder="z. B. Schnelle Schulwoche, Herbst-Favoriten..."
              :disabled="weeklyTemplateBusy"
            />
            <p class="weekly-serving-hint">
              Es werden ausschließlich die aktuell geplanten Mahlzeiten dieser Woche gespeichert – niemals bereits gekochte Einträge und ohne Personenauswahl.
            </p>
            <div class="weekly-slot-actions">
              <button
                type="submit"
                class="weekly-save-button"
                :disabled="weeklyTemplateBusy || !newTemplateName.trim()"
              >
                {{ weeklyTemplateBusy ? 'Wird gespeichert ...' : 'Wochenvorlage speichern' }}
              </button>
            </div>
          </form>

          <div v-else class="weekly-template-manage">
            <!-- Andere Woche in aktuelle Zielwoche kopieren -->
            <section class="weekly-template-section">
              <h4>Bestehende Woche kopieren</h4>
              <p class="weekly-serving-hint">
                Übernimmt ausschließlich geplante Mahlzeiten (keine bereits gekochten Einträge) und prüft vorher auf Konflikte.
              </p>

              <div class="weekly-copy-quick-buttons">
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="weeklyTemplateBusy"
                  @click="emit('analyze-week-copy', shiftIsoWeekStart(weeklyWeekStartDate, -7))"
                >
                  Vorherige Woche kopieren
                </button>
                <button
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="weeklyTemplateBusy"
                  @click="emit('analyze-week-copy', shiftIsoWeekStart(weeklyWeekStartDate, 7))"
                >
                  Nächste Woche kopieren
                </button>
                <button
                  v-if="!isCurrentWeeklyWeek"
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="weeklyTemplateBusy"
                  @click="emit('analyze-week-copy', currentMondayIso)"
                >
                  Aktuelle Woche kopieren
                </button>
              </div>

              <div class="weekly-copy-custom-row">
                <label for="weekly-copy-source-date">Beliebige Quellwoche (Datum in dieser Woche):</label>
                <div class="weekly-copy-custom-controls">
                  <input
                    id="weekly-copy-source-date"
                    v-model="customSourceDate"
                    type="date"
                    :disabled="weeklyTemplateBusy"
                  />
                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    :disabled="weeklyTemplateBusy || !customSourceDate"
                    @click="analyzeCustomWeekCopy"
                  >
                    Vorschau prüfen
                  </button>
                </div>
              </div>
            </section>

            <!-- Gespeicherte Wochenvorlagen -->
            <section class="weekly-template-section">
              <h4>Gespeicherte Wochenvorlagen ({{ weekTemplates.length }})</h4>

              <p v-if="weekTemplates.length === 0" class="weekly-picker-empty">
                Noch keine Wochenvorlagen gespeichert. Wechsle oben auf „Als Vorlage speichern“, um deine Lieblingswoche zu sichern.
              </p>

              <ul v-else class="weekly-template-list">
                <li
                  v-for="tpl in weekTemplates"
                  :key="tpl.id"
                  class="weekly-template-card"
                >
                  <form
                    v-if="renamingTemplateId === tpl.id"
                    class="weekly-template-rename-form"
                    @submit.prevent="submitRenameTemplate(tpl.id)"
                  >
                    <input
                      v-model="renamingTemplateName"
                      type="text"
                      maxlength="80"
                      required
                      aria-label="Neuer Vorlagenname"
                      :disabled="weeklyTemplateBusy"
                    />
                    <button
                      type="submit"
                      class="btn btn-primary btn-sm"
                      :disabled="weeklyTemplateBusy || !renamingTemplateName.trim()"
                    >
                      Speichern
                    </button>
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      :disabled="weeklyTemplateBusy"
                      @click="cancelRenameTemplate"
                    >
                      Abbrechen
                    </button>
                  </form>

                  <template v-else>
                    <div class="weekly-template-card-head">
                      <div>
                        <strong>{{ tpl.name }}</strong>
                        <small class="tabular-nums">
                          {{ tpl.items.length }} {{ tpl.items.length === 1 ? 'Mahlzeit' : 'Mahlzeiten' }}
                        </small>
                      </div>

                      <div class="weekly-template-card-actions">
                        <button
                          type="button"
                          class="btn btn-primary btn-sm"
                          :disabled="weeklyTemplateBusy"
                          @click="emit('analyze-template-apply', tpl.id)"
                        >
                          Übernehmen
                        </button>
                        <button
                          type="button"
                          class="btn btn-secondary btn-sm"
                          :disabled="weeklyTemplateBusy"
                          @click="startRenameTemplate(tpl)"
                        >
                          Umbenennen
                        </button>
                        <button
                          v-if="deletingTemplateId !== tpl.id"
                          type="button"
                          class="btn btn-danger btn-sm"
                          :disabled="weeklyTemplateBusy"
                          @click="deletingTemplateId = tpl.id"
                        >
                          Löschen
                        </button>
                      </div>
                    </div>

                    <div
                      v-if="deletingTemplateId === tpl.id"
                      class="weekly-template-delete-confirm"
                    >
                      <span>Vorlage „{{ tpl.name }}“ wirklich löschen?</span>
                      <button
                        type="button"
                        class="btn btn-danger-solid btn-sm"
                        :disabled="weeklyTemplateBusy"
                        @click="confirmDeleteTemplate(tpl.id)"
                      >
                        Ja, löschen
                      </button>
                      <button
                        type="button"
                        class="btn btn-secondary btn-sm"
                        :disabled="weeklyTemplateBusy"
                        @click="deletingTemplateId = null"
                      >
                        Abbrechen
                      </button>
                    </div>
                  </template>
                </li>
              </ul>
            </section>
          </div>
        </template>
      </section>
    </div>

    <!-- Zweistufiges Auswahl- und Bearbeitungsfenster -->
    <div
      v-if="weeklyRecipePicker"
      class="weekly-picker-overlay"
      @click.self="emit('close-recipe-picker')"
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
              Passe bei Bedarf die Portionszahl an.
            </p>
          </div>
          <button
            type="button"
            class="weekly-picker-close"
            aria-label="Fenster schließen"
            @click="emit('close-recipe-picker')"
          >
            ×
          </button>
        </header>

        <div v-if="!weeklyRecipePicker.recipeId" class="weekly-picker-controls">
          <input
            :value="weeklyPickerSearch"
            type="text"
            class="weekly-picker-search-input"
            placeholder="Rezepte durchsuchen..."
            aria-label="Rezepte im Picker suchen"
            @input="emit('update:weeklyPickerSearch', ($event.target as HTMLInputElement).value)"
          />

          <div class="weekly-picker-filter-tabs" role="tablist" aria-label="Rezeptfilter im Wochenplan">
            <button
              type="button"
              role="tab"
              :aria-selected="weeklyPickerCategoryFilter === 'slot'"
              :class="{ 'is-active': weeklyPickerCategoryFilter === 'slot' }"
              @click="emit('update:weeklyPickerCategoryFilter', 'slot')"
            >
              Passend ({{ weeklyPickerSlotLabel }})
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="weeklyPickerCategoryFilter === 'none'"
              :class="{ 'is-active': weeklyPickerCategoryFilter === 'none' }"
              @click="emit('update:weeklyPickerCategoryFilter', 'none')"
            >
              Ohne Kategorie
            </button>
            <button
              type="button"
              role="tab"
              :aria-selected="weeklyPickerCategoryFilter === 'all'"
              :class="{ 'is-active': weeklyPickerCategoryFilter === 'all' }"
              @click="emit('update:weeklyPickerCategoryFilter', 'all')"
            >
              Alle Rezepte
            </button>
          </div>

          <select
            v-if="activePickerCategories.length > 0"
            :value="selectedPickerCustomCategoryValue"
            class="weekly-picker-category-select"
            aria-label="Nach Kategorie filtern"
            @change="onPickerCategorySelectChange"
          >
            <option value="">Kategorie direkt wählen …</option>
            <option
              v-for="cat in activePickerCategories"
              :key="cat.id"
              :value="cat.id"
            >
              {{ cat.name }}
            </option>
          </select>
        </div>

        <div
          v-if="!weeklyRecipePicker.recipeId"
          class="weekly-recipe-picker-grid"
        >
          <button
            v-for="recipe in weeklyPickerRecipes"
            :key="recipe.id"
            type="button"
            class="weekly-recipe-choice"
            @click="emit('choose-picker-recipe', recipe)"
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
            <div class="weekly-recipe-choice-body">
              <strong>{{ recipe.name }}</strong>
              <small v-if="categoryLabelForCard(recipe)">
                {{ categoryLabelForCard(recipe) }}
              </small>
            </div>
          </button>
        </div>

        <p
          v-if="!weeklyRecipePicker.recipeId && weeklyPickerRecipes.length === 0"
          class="weekly-picker-empty"
        >
          {{
            weeklyPickerSearch.trim()
              ? 'Keine passenden Rezepte für diese Suche gefunden.'
              : 'In dieser Auswahl gibt es noch keine Rezepte. Wähle einen anderen Filter oder lege ein passendes Rezept an.'
          }}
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
            <div>
              <strong>{{ weeklyPickerSelectedRecipe.name }}</strong>
              <small
                v-if="categoryLabelForCard(weeklyPickerSelectedRecipe)"
                class="weekly-picker-selected-category"
              >
                {{ categoryLabelForCard(weeklyPickerSelectedRecipe) }}
              </small>
            </div>
          </div>

          <div class="weekly-picker-secondary-actions">
            <button
              type="button"
              class="weekly-change-recipe-button"
              :disabled="weeklyBusy"
              @click="emit('show-picker-choices')"
            >
              Anderes Gericht auswählen
            </button>

            <button
              type="button"
              class="weekly-view-recipe-button"
              :disabled="weeklyBusy"
              @click="emit('open-recipe', weeklyPickerSelectedRecipe, weeklyServingsValue(weeklyPickerDay, weeklyRecipePicker.mealSlotId))"
            >
              Rezept ansehen
            </button>
          </div>

          <label
            class="weekly-field-label"
            :for="'weekly-servings-' + weeklyPickerDay.plan_date + '-' + weeklyRecipePicker.mealSlotId"
          >
            Portionen
          </label>

          <input
            :id="'weekly-servings-' + weeklyPickerDay.plan_date + '-' + weeklyRecipePicker.mealSlotId"
            type="number"
            min="1"
            max="100"
            step="1"
            :value="weeklyServingsValue(weeklyPickerDay, weeklyRecipePicker.mealSlotId)"
            :disabled="weeklyBusy"
            @input="emit('set-servings', weeklyPickerDay.plan_date, weeklyRecipePicker.mealSlotId, $event)"
          />

          <p class="weekly-serving-hint">
            Standard-Portionszahl des Rezepts als Vorschlag; manuell änderbar.
          </p>

          <p v-if="weeklyError" class="weekly-message weekly-error" role="alert">
            {{ weeklyError }}
          </p>

          <div class="weekly-slot-actions">
            <button
              type="button"
              class="weekly-save-button"
              :disabled="weeklyBusy"
              @click="emit('save-plan-item', weeklyPickerDay, weeklyRecipePicker.mealSlotId)"
            >
              Speichern
            </button>

            <button
              v-if="getWeeklyPlanItem(weeklyPickerDay, weeklyRecipePicker.mealSlotId)"
              type="button"
              class="weekly-remove-button"
              :disabled="weeklyBusy"
              @click="emit('remove-plan-item', weeklyPickerDay, weeklyRecipePicker.mealSlotId)"
            >
              Entfernen
            </button>

            <button
              type="button"
              class="weekly-cancel-button"
              :disabled="weeklyBusy"
              @click="emit('close-recipe-picker')"
            >
              Abbrechen
            </button>
          </div>
        </div>
      </section>
    </div>

    <!-- Druck- und PDF-Dialog für den Wochenplan -->
    <div
      v-if="showWeeklyPrintDialog && weeklyPlan"
      class="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="weekly-print-title"
      @click.self="showWeeklyPrintDialog = false"
    >
      <div class="modal-content weekly-print-modal" @click.stop>
        <h3 id="weekly-print-title">Wochenplan drucken (A4-PDF)</h3>
        <p class="weekly-print-hint">
          Nur aktivierte Mahlzeiten und Gerichtsfelder werden in das PDF aufgenommen.
        </p>
        <label class="weekly-print-check">
          <input v-model="printIncludeMissing" type="checkbox" />
          <span>Fehlende Zutaten für diese Woche einschließen</span>
        </label>
        <label class="weekly-print-check">
          <input v-model="printIncludeShopping" type="checkbox" />
          <span>Offene Einkaufsliste einschließen</span>
        </label>
        <label class="weekly-print-check">
          <input v-model="printLargePrint" type="checkbox" />
          <span>Großdruck-Schrift verwenden</span>
        </label>

        <div class="weekly-print-actions">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="showWeeklyPrintDialog = false"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="triggerShareWeeklyPdf"
          >
            Über Android teilen
          </button>
          <button
            type="button"
            class="btn btn-primary btn-sm"
            @click="triggerExportWeeklyPdf"
          >
            Als A4-PDF speichern
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { Recipe } from '../services/recipe-repository';
import type { FamilyMember, MemberRecipePreference } from '../services/family-repository';
import {
  resolveLegacySlotLabel,
  type MealDaySkipRecord,
  type MealSlotRecord,
  type MealTypeWithSlots,
} from '../services/meal-config-types';
import type {
  PlannedItem,
  WeeklyPlan,
  WeeklyPlanDay,
} from '../services/weekly-plan-repository';
import type {
  FlexibleShuffleProposal,
  FlexibleShuffleSlotSpec,
  ShuffleProposalKey,
  ShuffleUnavailableReason,
} from '../services/shuffle-service';
import type { RecipeCategoryRecord } from '../services/recipe-category-types';
import type {
  WeekApplyPreview,
  WeekConflictStrategy,
  WeekPlanConflict,
  WeekTemplate,
} from '../services/weekly-template-repository';
import PantryCheckBanner from './PantryCheckBanner.vue';
import type { PantryCheckResult } from '../services/pantry-check-service';

export interface WeeklyViewShuffleSession {
  proposals: FlexibleShuffleProposal<Recipe>[];
  familyMemberIds: string[];
  preferences: MemberRecipePreference[];
  recentlyCookedRecipeIds: string[];
  ignoreFamilyPreferences: boolean;
  confirmedKey: ShuffleProposalKey | null;
}

const props = defineProps<{
  weeklyPlan: WeeklyPlan | null;
  weeklyLoading: boolean;
  weeklyBusy: boolean;
  weeklyError: string | null;
  weeklySuccess: string | null;
  weeklyWeekStartDate: string;
  currentMondayIso: string;
  weeklyRangeLabel: string;
  weeklyCalendarWeekNumber: string;
  weeklyWindowOffset: number;
  visibleWeeklyDays: ReadonlyArray<WeeklyPlanDay>;
  selectedWeeklyDay: WeeklyPlanDay | null;
  todayWeeklyDay: WeeklyPlanDay | null;
  isCurrentWeeklyWeek: boolean;
  hasShuffleableWeeklyDays: boolean;
  activeMealStructure: ReadonlyArray<MealTypeWithSlots>;
  allMealTypes?: ReadonlyArray<MealTypeWithSlots>;
  weeklyDaySkips: ReadonlyArray<MealDaySkipRecord>;
  familyMembers: ReadonlyArray<FamilyMember>;
  shuffleIgnoreFamilyPreferences: boolean;
  activeShuffleMemberIds: ReadonlyArray<string>;
  activeShuffleFilterSummary: string;
  excludeRecentlyCooked: boolean;
  recentlyCookedDays: number;
  weeklyShuffleBusy: boolean;
  weeklyShuffleModalDate: string | null;
  weeklyShuffleModalDay: WeeklyPlanDay | null;
  weeklyShuffleModalSession: WeeklyViewShuffleSession | null;
  weeklyShuffleWeekDays: ReadonlyArray<WeeklyPlanDay>;
  pendingShuffleOverwrite: {
    planDate: string;
    proposal: FlexibleShuffleProposal<Recipe>;
    existingItems: { slotLabel: string; recipeName: string }[];
    hasCookedItems: boolean;
  } | null;
  weeklyRecipePicker: {
    planDate: string;
    mealTypeId: string;
    mealSlotId: string;
    slotKey: string;
    recipeId: string | null;
  } | null;
  weeklyPickerSearch: string;
  weeklyPickerCategoryFilter: string;
  weeklyPickerSlotLabel: string;
  weeklyPickerRecipes: ReadonlyArray<Recipe>;
  weeklyPickerDay: WeeklyPlanDay | null;
  weeklyPickerSelectedRecipe: Recipe | null;
  recipeCategories?: ReadonlyArray<RecipeCategoryRecord>;
  recipePhotoPreviews: Record<string, string>;
  weekTemplates: ReadonlyArray<WeekTemplate>;
  showTemplateModal: boolean;
  templateModalMode: 'templates' | 'save';
  weeklyTemplateBusy: boolean;
  weeklyTemplateError: string | null;
  weeklyApplyPreview: WeekApplyPreview | null;
  isTodayDate: (isoDate: string) => boolean;
  canShufflePlanDate: (isoDate: string) => boolean;
  canShufflePlanDay: (day: WeeklyPlanDay) => boolean;
  hasPlannedWeeklyDay: (day: WeeklyPlanDay) => boolean;
  hasCookedWeeklyDay: (day: WeeklyPlanDay) => boolean;
  countActivePlannedForDay: (day: WeeklyPlanDay) => number;
  weeklyDayStatusBadge: (day: WeeklyPlanDay) => string;
  formatWeeklyDay: (isoDate: string) => string;
  formatWeeklyDayShort: (isoDate: string) => string;
  recipeNameForId: (recipeId: string) => string;
  categoryLabelForCard: (recipeOrCategory: Recipe | string | null | undefined) => string | null;
  getWeeklyPlanItem: (day: WeeklyPlanDay, mealSlotId: string) => PlannedItem | null;
  getWeeklyDisplayedPlanItem: (day: WeeklyPlanDay, mealSlotId: string) => PlannedItem | null;
  weeklyServingsValue: (day: WeeklyPlanDay, mealSlotId: string) => number;
  getWeeklyShuffleSlotRecipe: (proposal: FlexibleShuffleProposal<Recipe>, mealSlotId: string) => Recipe | null;
  getWeeklyShuffleUnavailableMessage: (reason?: ShuffleUnavailableReason) => string;
  hasWeeklyShuffleCandidates: (proposal: FlexibleShuffleProposal<Recipe>) => boolean;
  weeklyPantryCheck?: PantryCheckResult | null;
  weeklyPantryDayStatuses?: Record<string, { overallStatus: string; missingCount: number; needsCheckCount: number; plannedMealCount: number }> | null;
}>();

function dayStripDotClass(day: WeeklyPlanDay): Record<string, boolean> {
  const status = props.weeklyPantryDayStatuses?.[day.plan_date]?.overallStatus;
  if (status === 'missing') {
    return { 'is-pantry-missing': true };
  }
  if (status === 'needs-check') {
    return { 'is-pantry-warning': true };
  }
  if (status === 'all-available') {
    return { 'is-pantry-ok': true };
  }
  return {
    'is-planned': props.hasPlannedWeeklyDay(day),
    'is-cooked': !props.hasPlannedWeeklyDay(day) && props.hasCookedWeeklyDay(day),
  };
}

function dayStripDotTitle(day: WeeklyPlanDay): string {
  const entry = props.weeklyPantryDayStatuses?.[day.plan_date];
  if (!entry || entry.overallStatus === 'no-meals') return '';
  if (entry.overallStatus === 'missing') {
    return entry.missingCount === 1 ? '1 Zutat fehlt' : `${entry.missingCount} Zutaten fehlen`;
  }
  if (entry.overallStatus === 'needs-check') {
    return entry.needsCheckCount === 1
      ? '1 Zutat noch prüfen'
      : `${entry.needsCheckCount} Zutaten noch prüfen`;
  }
  return 'Alle Zutaten vorhanden';
}

const emit = defineEmits<{
  (e: 'touch-start', event: TouchEvent): void;
  (e: 'touch-end', event: TouchEvent): void;
  (e: 'shift-week', weeks: number): void;
  (e: 'go-today'): void;
  (e: 'select-strip-day', index: number): void;
  (e: 'shift-window', amount: number): void;
  (e: 'open-meal-config'): void;
  (e: 'toggle-meal-day-skip', planDate: string, mealTypeId: string, skipped: boolean): void;
  (e: 'start-shuffle-day'): void;
  (e: 'start-shuffle-week'): void;
  (e: 'select-all-shuffle-members'): void;
  (e: 'toggle-shuffle-member', memberId: string): void;
  (e: 'toggle-shuffle-ignore-preferences'): void;
  (e: 'toggle-exclude-recent', event: Event): void;
  (e: 'change-recent-days', event: Event): void;
  (e: 'close-shuffle-modal'): void;
  (e: 'select-shuffle-modal-day', planDate: string): void;
  (e: 'reroll-shuffle-day', planDate: string): void;
  (e: 'cancel-shuffle-overwrite'): void;
  (e: 'reshuffle-slot', planDate: string, key: ShuffleProposalKey, mealSlotId: string): void;
  (e: 'accept-shuffle-proposal', day: WeeklyPlanDay, proposal: FlexibleShuffleProposal<Recipe>, confirmedOverwrite?: boolean): void;
  (e: 'open-recipe-picker', day: WeeklyPlanDay, meal: MealTypeWithSlots, slot: MealSlotRecord): void;
  (e: 'close-recipe-picker'): void;
  (e: 'update:weeklyPickerSearch', value: string): void;
  (e: 'update:weeklyPickerCategoryFilter', value: string): void;
  (e: 'choose-picker-recipe', recipe: Recipe): void;
  (e: 'show-picker-choices'): void;
  (e: 'open-recipe', recipe: Recipe, initialServings?: number): void;
  (e: 'set-servings', date: string, mealSlotId: string, event: Event): void;
  (e: 'save-plan-item', day: WeeklyPlanDay, mealSlotId: string): void;
  (e: 'remove-plan-item', day: WeeklyPlanDay, mealSlotId: string): void;
  (e: 'mark-cooked', day: WeeklyPlanDay, mealSlotId: string): void;
  (e: 'undo-cooked', day: WeeklyPlanDay, mealSlotId: string): void;
  (e: 'open-template-modal', mode: 'templates' | 'save'): void;
  (e: 'close-template-modal'): void;
  (e: 'update:templateModalMode', mode: 'templates' | 'save'): void;
  (e: 'save-template', name: string): void;
  (e: 'rename-template', templateId: string, name: string): void;
  (e: 'delete-template', templateId: string): void;
  (e: 'analyze-week-copy', sourceWeekStartDate: string): void;
  (e: 'analyze-template-apply', templateId: string): void;
  (e: 'clear-apply-preview'): void;
  (e: 'confirm-apply-preview', strategy: WeekConflictStrategy): void;
  (e: 'create-shopping-list'): void;
  (e: 'open-weekly-pantry-details'): void;
  (e: 'open-weekly-pantry-shopping'): void;
  (
    e: 'export-weekly-pdf',
    options: { includeMissingIngredients: boolean; includeShoppingList: boolean; largePrint: boolean },
  ): void;
  (
    e: 'share-weekly-pdf',
    options: { includeMissingIngredients: boolean; includeShoppingList: boolean; largePrint: boolean },
  ): void;
}>();

const showWeeklyPrintDialog = ref(false);
const printIncludeMissing = ref(true);
const printIncludeShopping = ref(true);
const printLargePrint = ref(false);

function triggerExportWeeklyPdf(): void {
  emit('export-weekly-pdf', {
    includeMissingIngredients: printIncludeMissing.value,
    includeShoppingList: printIncludeShopping.value,
    largePrint: printLargePrint.value,
  });
  showWeeklyPrintDialog.value = false;
}

function triggerShareWeeklyPdf(): void {
  emit('share-weekly-pdf', {
    includeMissingIngredients: printIncludeMissing.value,
    includeShoppingList: printIncludeShopping.value,
    largePrint: printLargePrint.value,
  });
  showWeeklyPrintDialog.value = false;
}

const newTemplateName = ref('');
const customSourceDate = ref('');
const renamingTemplateId = ref<string | null>(null);
const renamingTemplateName = ref('');
const deletingTemplateId = ref<string | null>(null);

const activePickerCategories = computed(() =>
  (props.recipeCategories ?? []).filter((cat: RecipeCategoryRecord) => cat.archived_at === null),
);

const selectedPickerCustomCategoryValue = computed(() =>
  activePickerCategories.value.some((cat: RecipeCategoryRecord) => cat.id === props.weeklyPickerCategoryFilter)
    ? props.weeklyPickerCategoryFilter
    : '',
);

function onPickerCategorySelectChange(event: Event): void {
  const val = (event.target as HTMLSelectElement).value;
  emit('update:weeklyPickerCategoryFilter', val || 'all');
}

watch(
  () => props.showTemplateModal,
  open => {
    if (!open) {
      newTemplateName.value = '';
      renamingTemplateId.value = null;
      renamingTemplateName.value = '';
      deletingTemplateId.value = null;
    } else if (!customSourceDate.value) {
      customSourceDate.value = shiftIsoWeekStart(props.weeklyWeekStartDate, -7);
    }
  },
);

function openTemplatesModal(mode: 'templates' | 'save'): void {
  emit('open-template-modal', mode);
}

function closeTemplatesModal(): void {
  emit('close-template-modal');
}

function submitSaveTemplate(): void {
  const name = newTemplateName.value.trim();
  if (!name) return;
  emit('save-template', name);
}

function startRenameTemplate(tpl: WeekTemplate): void {
  renamingTemplateId.value = tpl.id;
  renamingTemplateName.value = tpl.name;
  deletingTemplateId.value = null;
}

function cancelRenameTemplate(): void {
  renamingTemplateId.value = null;
  renamingTemplateName.value = '';
}

function submitRenameTemplate(templateId: string): void {
  const name = renamingTemplateName.value.trim();
  if (!name) return;
  emit('rename-template', templateId, name);
  renamingTemplateId.value = null;
  renamingTemplateName.value = '';
}

function confirmDeleteTemplate(templateId: string): void {
  emit('delete-template', templateId);
  deletingTemplateId.value = null;
}

function shiftIsoWeekStart(weekStartIso: string, deltaDays: number): string {
  const [y, m, d] = weekStartIso.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12, 0, 0);
  date.setDate(date.getDate() + deltaDays);
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function toMondayIsoFromDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const date = new Date(y, m - 1, d, 12, 0, 0);
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('-');
}

function analyzeCustomWeekCopy(): void {
  if (!customSourceDate.value) return;
  emit('analyze-week-copy', toMondayIsoFromDate(customSourceDate.value));
}

function isMealSkippedOnDate(planDate: string, mealTypeId: string): boolean {
  return props.weeklyDaySkips.some(
    s => s.plan_date === planDate && s.meal_type_id === mealTypeId && s.is_skipped,
  );
}

function slotEmoji(slot: MealSlotRecord): string {
  const key = slot.slot_key.toLowerCase();
  if (slot.preferred_category_key === 'soup' || key.includes('suppe') || key === 'soup') {
    return '🍲';
  }
  if (slot.preferred_category_key === 'side' || key.includes('beilage') || key.includes('salat') || key === 'side') {
    return '🥗';
  }
  if (key.includes('dessert') || key.includes('nachtisch')) {
    return '🍨';
  }
  if (key.includes('frueh') || key.includes('früh')) {
    return '🥐';
  }
  if (slot.preferred_category_key === 'main' || key === 'main') {
    return '🍽️';
  }
  return '🍴';
}

function slotEmojiForSpec(spec: FlexibleShuffleSlotSpec): string {
  const key = spec.slotKey.toLowerCase();
  if (spec.preferredCategoryKey === 'soup' || key.includes('suppe') || key === 'soup') {
    return '🍲';
  }
  if (spec.preferredCategoryKey === 'side' || key.includes('beilage') || key.includes('salat') || key === 'side') {
    return '🥗';
  }
  if (key.includes('dessert') || key.includes('nachtisch')) {
    return '🍨';
  }
  if (spec.preferredCategoryKey === 'main' || key === 'main') {
    return '🍽';
  }
  return '🍴';
}

function conflictLabelFor(conflict: WeekPlanConflict): string {
  const pool = props.allMealTypes ?? props.activeMealStructure;
  const meal = pool.find(m => m.id === conflict.mealTypeId);
  const slot = meal?.slots.find(s => s.id === conflict.mealSlotId);
  if (meal && slot) {
    return `${meal.name} · ${slot.name}`;
  }
  if (slot) return slot.name;
  return resolveLegacySlotLabel(conflict.slot);
}
</script>

<style scoped>
.weekly-plan-view {
  max-width: var(--container-max);
  margin: 0 auto;
  padding: var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
  touch-action: pan-y;
}

.weekly-view-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}

.weekly-view-heading h2 {
  font-size: var(--text-xl);
}

.weekly-view-heading p {
  margin-top: 4px;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.weekly-week-nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.weekly-week-today-btn {
  border-color: var(--color-primary-border);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
}

.weekly-week-strip {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: var(--space-2);
  margin: 0 0 var(--space-3);
}

.weekly-template-toolbar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: 0 0 var(--space-4);
}

.weekly-week-day {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-width: 0;
  min-height: 62px;
  padding: 6px 3px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-secondary);
}

.weekly-week-day-abbr {
  font-size: 0.76rem;
  font-weight: 600;
  text-transform: capitalize;
}

.weekly-week-day strong {
  font-size: 1.05rem;
  color: var(--color-text-primary);
}

.weekly-week-day.is-past:not(.is-active) {
  opacity: 0.72;
}

.weekly-week-day.is-today:not(.is-active) {
  border-color: var(--color-accent-border);
  background: var(--color-accent-soft);
}

.weekly-week-day.is-in-window:not(.is-active) {
  border-color: var(--color-primary-border);
  background: var(--color-bg-elevated);
}

.weekly-week-day.is-active {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
  box-shadow: inset 0 0 0 1px var(--color-primary);
}

.weekly-week-day.is-active strong {
  color: var(--color-primary-text);
}

.weekly-day-status-dot {
  width: 7px;
  height: 7px;
  border-radius: var(--radius-full);
  background: transparent;
}

.weekly-day-status-dot.is-planned {
  background: var(--color-primary);
}

.weekly-day-status-dot.is-cooked {
  background: var(--color-accent);
}

.weekly-day-status-dot.is-pantry-missing {
  background: var(--color-danger);
}

.weekly-day-status-dot.is-pantry-warning {
  background: var(--color-warning);
}

.weekly-day-status-dot.is-pantry-ok {
  background: var(--color-success);
}

.weekly-shuffle-entry {
  display: grid;
  gap: var(--space-3);
  margin: 0 0 var(--space-4);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-secondary);
}

.weekly-shuffle-primary-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: stretch;
  gap: var(--space-2);
}

.weekly-shuffle-start-button,
.weekly-shuffle-week-button {
  min-width: 0;
  min-height: var(--touch-min);
  padding: 10px 10px;
  border-radius: var(--radius-sm);
  font-size: 0.9rem;
  font-weight: 600;
  line-height: 1.25;
  text-align: center;
}

.weekly-shuffle-start-button {
  border: 1px solid var(--color-primary);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
}

.weekly-shuffle-start-button:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

.weekly-shuffle-week-button {
  border: 1px solid var(--color-primary-border);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
}

.weekly-shuffle-week-button:hover:not(:disabled) {
  background: var(--color-bg-surface);
}

.weekly-shuffle-members-bar {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.weekly-shuffle-members-header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px var(--space-2);
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.weekly-shuffle-members-header strong {
  color: var(--color-text-primary);
}

.weekly-shuffle-member-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.weekly-shuffle-member-chip {
  min-height: 36px;
  padding: 5px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-full);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  font-size: var(--text-xs);
  font-weight: 600;
}

.weekly-shuffle-member-chip.is-active {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
}

.weekly-shuffle-inline-options {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2) var(--space-4);
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border-subtle);
}

.weekly-shuffle-inline-check {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 38px;
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 500;
  cursor: pointer;
}

.weekly-shuffle-inline-check input {
  width: 18px;
  height: 18px;
  accent-color: var(--color-primary);
}

.weekly-shuffle-inline-period {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.weekly-shuffle-inline-period select {
  min-height: 38px;
  padding: 6px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: var(--text-sm);
}

.weekly-shuffle-overlay {
  position: fixed;
  z-index: var(--z-dialog);
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-3);
  background: var(--color-overlay);
}

.weekly-shuffle-modal {
  display: grid;
  align-content: start;
  gap: var(--space-3);
  width: min(100%, 980px);
  max-height: 92dvh;
  overflow-y: auto;
  padding: var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-canvas);
  box-shadow: var(--shadow-modal);
}

.weekly-shuffle-modal-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.weekly-shuffle-modal-title-wrap {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.weekly-shuffle-modal-title-wrap h3 {
  font-size: var(--text-lg);
  text-transform: capitalize;
}

.weekly-shuffle-modal-subtitle {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.weekly-shuffle-modal-day-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.weekly-shuffle-modal-day-tab {
  min-height: 38px;
  padding: 6px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 700;
}

.weekly-shuffle-modal-day-tab.has-planned::after {
  content: ' •';
  color: var(--color-primary);
}

.weekly-shuffle-modal-day-tab.is-active {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
}

.weekly-shuffle-modal-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.weekly-shuffle-modal-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-left: auto;
}

.weekly-shuffle-existing-hint {
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-warning-border);
  border-radius: var(--radius-sm);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  font-size: var(--text-sm);
}

.weekly-shuffle-overwrite-confirm {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-5);
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
}

.weekly-shuffle-overwrite-confirm h4 {
  color: var(--color-danger);
  font-size: var(--text-lg);
}

.weekly-shuffle-overwrite-confirm p {
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  line-height: var(--leading-snug);
}

.weekly-shuffle-existing-list {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: var(--space-3) var(--space-4);
  list-style: none;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  font-size: var(--text-sm);
}

.weekly-shuffle-cooked-keep-note {
  color: var(--color-primary-text) !important;
  font-weight: 600;
}

.weekly-shuffle-overwrite-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}

.weekly-days-grid {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-4);
}

@media (min-width: 960px) {
  .weekly-days-grid {
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: start;
  }

  .weekly-days-grid .weekly-meals {
    grid-template-columns: 1fr;
    gap: var(--space-3);
  }

  .weekly-days-grid .weekly-slot-summary {
    flex-direction: row;
    align-items: center;
  }

  .weekly-days-grid .weekly-slot-photo,
  .weekly-days-grid .weekly-slot-photo-placeholder,
  .weekly-days-grid .weekly-empty-slot-icon {
    width: 72px;
    height: 72px;
    aspect-ratio: 1 / 1;
  }
}

.weekly-day-card {
  min-width: 0;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
}

.weekly-day-card.is-today {
  border-color: var(--color-primary-border);
}

.weekly-day-heading {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: var(--space-4);
  background: var(--color-bg-secondary);
  border-bottom: 1px solid var(--color-border);
}

.weekly-day-heading-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.weekly-day-card.is-today .weekly-day-heading {
  background: var(--color-primary-soft);
  border-bottom-color: var(--color-primary-border);
}

.weekly-day-heading-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.weekly-day-heading h3 {
  font-size: var(--text-lg);
  text-transform: capitalize;
}

.weekly-day-today-badge {
  padding: 2px 8px;
  border-radius: var(--radius-full);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
  font-size: var(--text-xs);
  font-weight: 700;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.weekly-day-past-badge {
  padding: 2px 8px;
  border-radius: var(--radius-full);
  background: var(--color-bg-muted);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
}

.weekly-day-status-pill {
  padding: 3px 10px;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-full);
  background: var(--color-bg-surface);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
}

.weekly-day-status-pill.has-items {
  border-color: var(--color-primary-border);
  color: var(--color-primary-text);
}

.weekly-day-date-sub {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  font-variant-numeric: tabular-nums;
}

.weekly-shuffle-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-3);
}

.weekly-shuffle-card {
  display: grid;
  align-content: start;
  gap: var(--space-3);
  min-width: 0;
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.weekly-shuffle-card-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.weekly-shuffle-slots {
  display: grid;
  gap: var(--space-2);
}

.weekly-shuffle-slot {
  display: grid;
  gap: 6px;
  min-width: 0;
  padding-bottom: var(--space-2);
  border-bottom: 1px solid var(--color-border-subtle);
}

.weekly-shuffle-slot:last-child {
  border-bottom: 0;
  padding-bottom: 0;
}

.weekly-shuffle-slot-content {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
}

.weekly-shuffle-slot-content img,
.weekly-shuffle-photo-placeholder {
  display: grid;
  width: 60px;
  height: 52px;
  flex: 0 0 60px;
  place-items: center;
  border-radius: var(--radius-sm);
  background: var(--color-bg-secondary);
  object-fit: cover;
}

.weekly-shuffle-photo-placeholder {
  color: var(--color-text-muted);
  font-size: 1.4rem;
}

.weekly-shuffle-slot-text {
  display: grid;
  gap: 2px;
  min-width: 0;
}

.weekly-shuffle-slot-text strong {
  color: var(--color-accent-text);
  font-size: var(--text-xs);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.weekly-shuffle-slot-text span {
  color: var(--color-text-primary);
  font-size: 0.94rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}

.weekly-shuffle-slot-text small {
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

.weekly-shuffle-remix-button {
  justify-self: start;
  min-height: 34px;
  padding: 5px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  font-size: 0.82rem;
  font-weight: 600;
}

.weekly-shuffle-accept-button {
  width: 100%;
  min-height: var(--touch-min);
  padding: 9px 14px;
  border: 1px solid var(--color-primary);
  border-radius: var(--radius-sm);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
  font-size: 0.92rem;
  font-weight: 600;
}

.weekly-shuffle-accept-button:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

.weekly-shuffle-start-button:disabled,
.weekly-shuffle-week-button:disabled,
.weekly-shuffle-remix-button:disabled,
.weekly-shuffle-accept-button:disabled {
  opacity: 0.52;
  cursor: not-allowed;
}

.weekly-empty-config {
  display: grid;
  gap: var(--space-3);
  justify-items: start;
  padding: var(--space-4);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.weekly-meal-groups {
  display: grid;
  gap: 0;
}

.weekly-meal-group {
  border-bottom: 1px solid var(--color-border);
}

.weekly-meal-group:last-child {
  border-bottom: 0;
}

.weekly-meal-group-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4) 0;
}

.weekly-meal-group-header h4 {
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--color-text-primary);
}

.weekly-meal-skip-btn {
  min-height: 32px;
  padding: 4px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
}

.weekly-meal-skip-btn:hover:not(:disabled) {
  color: var(--color-text-primary);
  border-color: var(--color-primary-border);
}

.weekly-meal-skipped-banner {
  margin: var(--space-2) var(--space-4) var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px dashed var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

.weekly-meals {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  align-items: stretch;
  gap: var(--space-4);
  padding: var(--space-3) var(--space-4) var(--space-4);
}

.weekly-meal-slot {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  min-width: 0;
}

.weekly-slot-summary {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: stretch;
  width: 100%;
  min-width: 0;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  text-align: left;
  box-shadow: var(--shadow-card);
}

.weekly-slot-summary:hover:not(:disabled) {
  border-color: var(--color-primary-border);
}

.weekly-slot-summary:disabled {
  opacity: 0.6;
  cursor: wait;
}

.weekly-slot-photo,
.weekly-slot-photo-placeholder,
.weekly-empty-slot-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: var(--aspect-recipe-card);
  flex: none;
  background: var(--color-bg-secondary);
}

.weekly-slot-photo {
  object-fit: cover;
}

.weekly-slot-photo-placeholder,
.weekly-empty-slot-icon {
  color: var(--color-text-muted);
  font-size: 2.6rem;
}

.weekly-slot-summary-content {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  width: 100%;
  min-width: 0;
  padding: var(--space-3);
}

.weekly-slot-course {
  color: var(--color-accent-text);
  font-size: var(--text-xs);
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.weekly-slot-summary-content strong {
  color: var(--color-text-primary);
  font-size: 0.98rem;
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.weekly-slot-summary-content small {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.weekly-slot-add-icon {
  display: none;
}

.weekly-slot-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.weekly-cooked-actions {
  justify-content: space-between;
}

.weekly-save-button,
.weekly-remove-button,
.weekly-cancel-button,
.weekly-cooked-undo-button {
  min-height: 40px;
  padding: 8px 13px;
  border-radius: var(--radius-sm);
  font-size: 0.88rem;
  font-weight: 600;
}

.weekly-save-button {
  flex: 1 1 auto;
  border: 1px solid var(--color-primary);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
}

.weekly-save-button:hover:not(:disabled) {
  background: var(--color-primary-hover);
}

.weekly-remove-button {
  border: 1px solid var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger);
}

.weekly-cancel-button,
.weekly-cooked-undo-button {
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.weekly-cancel-button:hover:not(:disabled),
.weekly-cooked-undo-button:hover:not(:disabled) {
  background: var(--color-bg-secondary);
}

.weekly-slot-actions button:disabled {
  opacity: 0.52;
  cursor: not-allowed;
}

.weekly-cooked-status {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  padding: 5px 10px;
  border: 1px solid var(--color-success-border);
  border-radius: var(--radius-sm);
  background: var(--color-success-soft);
  color: var(--color-primary-text);
  font-size: 0.84rem;
  font-weight: 600;
}

.weekly-cooked-status.is-auto {
  border-color: var(--color-border);
  background: var(--color-bg-secondary);
  color: var(--color-text-secondary);
}

.weekly-cooked-auto-hint {
  color: var(--color-text-muted);
  font-size: var(--text-xs);
}

.weekly-navigation {
  position: static;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-4);
  width: min(100%, 340px);
  margin: var(--space-5) auto 0;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.weekly-navigation-label {
  min-width: 110px;
  text-align: center;
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.weekly-picker-overlay {
  position: fixed;
  inset: 0;
  z-index: var(--z-dialog);
  display: grid;
  place-items: center;
  padding: var(--space-4);
  background: var(--color-overlay);
}

.weekly-picker-modal {
  width: min(940px, 100%);
  max-height: 90dvh;
  padding: var(--space-5);
  overflow-y: auto;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-modal);
}

.weekly-template-modal {
  width: min(740px, 100%);
  display: grid;
  gap: var(--space-3);
}

.weekly-template-mode-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.weekly-template-mode-tabs button {
  min-height: 38px;
  padding: 7px 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.weekly-template-mode-tabs button.is-active {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
}

.weekly-template-save-form,
.weekly-template-manage,
.weekly-template-preview {
  display: grid;
  gap: var(--space-3);
}

.weekly-template-save-form label {
  font-size: var(--text-sm);
  font-weight: 600;
}

.weekly-template-save-form input,
.weekly-copy-custom-controls input,
.weekly-template-rename-form input {
  min-height: var(--touch-min);
  padding: 9px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.weekly-template-section {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.weekly-template-section h4 {
  font-size: var(--text-md);
}

.weekly-copy-quick-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.weekly-copy-custom-row {
  display: grid;
  gap: 6px;
  margin-top: var(--space-1);
}

.weekly-copy-custom-row label {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-text-secondary);
}

.weekly-copy-custom-controls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.weekly-template-list,
.weekly-template-conflict-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: var(--space-2);
}

.weekly-template-card {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.weekly-template-card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.weekly-template-card-head strong {
  display: block;
}

.weekly-template-card-head small {
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

.weekly-template-card-actions,
.weekly-template-delete-confirm,
.weekly-template-rename-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.weekly-template-delete-confirm {
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border-subtle);
  font-size: var(--text-sm);
  color: var(--color-danger);
}

.weekly-template-preview-summary,
.weekly-template-clean-box,
.weekly-template-conflicts {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.weekly-template-warn {
  color: var(--color-warning-text);
  font-size: var(--text-xs);
}

.weekly-template-conflict-note {
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

.weekly-template-conflict-list li {
  display: grid;
  gap: 4px;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  font-size: var(--text-xs);
}

.weekly-conflict-slot-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.weekly-conflict-badge {
  padding: 2px 8px;
  border-radius: var(--radius-full);
  font-weight: 700;
}

.weekly-conflict-badge.is-planned {
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.weekly-conflict-badge.is-cooked {
  background: var(--color-success-soft);
  color: var(--color-primary-text);
}

.weekly-conflict-compare {
  display: grid;
  gap: 2px;
  color: var(--color-text-secondary);
}

.weekly-template-conflict-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-1);
}

.weekly-picker-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
  margin-bottom: var(--space-4);
}

.weekly-picker-heading h3 {
  margin-bottom: 4px;
  font-size: var(--text-lg);
}

.weekly-picker-heading p {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.weekly-picker-close {
  width: var(--touch-min);
  height: var(--touch-min);
  flex: 0 0 var(--touch-min);
  border-radius: var(--radius-full);
  border: 1px solid var(--color-border);
  background: var(--color-bg-secondary);
  color: var(--color-text-primary);
  font-size: 1.5rem;
}

.weekly-picker-controls {
  display: grid;
  gap: var(--space-2);
  margin-bottom: var(--space-4);
}

.weekly-picker-search-input {
  width: 100%;
  min-height: var(--touch-min);
  padding: 10px 14px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.weekly-picker-filter-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.weekly-picker-filter-tabs button {
  min-height: 38px;
  padding: 7px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.weekly-picker-filter-tabs button.is-active {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
}

.weekly-picker-category-select {
  width: 100%;
  min-height: 40px;
  padding: 8px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: var(--text-sm);
}

.weekly-recipe-picker-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(155px, 1fr));
  gap: var(--space-3);
}

.weekly-recipe-choice {
  display: flex;
  min-width: 0;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  text-align: left;
}

.weekly-recipe-choice:hover {
  border-color: var(--color-primary-border);
}

.weekly-recipe-choice img,
.weekly-picker-photo-placeholder {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: var(--aspect-recipe-card);
  object-fit: cover;
  background: var(--color-bg-secondary);
  font-size: 2.3rem;
}

.weekly-recipe-choice-body {
  display: grid;
  gap: 3px;
  padding: var(--space-3);
}

.weekly-recipe-choice-body strong {
  font-size: 0.94rem;
  line-height: 1.32;
  overflow-wrap: anywhere;
}

.weekly-recipe-choice-body small,
.weekly-picker-selected-category {
  display: block;
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

.weekly-picker-empty {
  padding: var(--space-6) var(--space-3);
  color: var(--color-text-secondary);
  text-align: center;
}

.weekly-picker-edit {
  display: grid;
  gap: var(--space-3);
}

.weekly-picker-selected-recipe {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-secondary);
}

.weekly-picker-selected-recipe img,
.weekly-picker-selected-recipe .weekly-picker-photo-placeholder {
  width: 96px;
  height: 72px;
  flex: 0 0 96px;
  border-radius: var(--radius-sm);
  object-fit: cover;
}

.weekly-picker-secondary-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.weekly-change-recipe-button,
.weekly-view-recipe-button {
  flex: 1 1 180px;
  min-height: var(--touch-min);
  padding: 8px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-primary-text);
  font-size: 0.9rem;
  font-weight: 600;
}

.weekly-field-label {
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.weekly-picker-edit input[type='number'] {
  width: 100%;
  min-height: var(--touch-min);
  padding: 10px 12px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
}

.weekly-serving-hint {
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
}

@media (max-width: 860px) {
  .weekly-shuffle-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 780px) {
  .weekly-meals {
    grid-template-columns: 1fr;
    gap: var(--space-3);
  }

  .weekly-slot-summary {
    flex-direction: row;
    align-items: center;
  }

  .weekly-slot-photo,
  .weekly-slot-photo-placeholder,
  .weekly-empty-slot-icon {
    width: 82px;
    height: 82px;
    aspect-ratio: 1 / 1;
  }

  .weekly-slot-add-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    margin-right: var(--space-3);
    border-radius: var(--radius-full);
    background: var(--color-primary-soft);
    color: var(--color-primary-text);
    font-size: 1.25rem;
    font-weight: 700;
    flex: none;
  }
}

@media (max-width: 600px) {
  .weekly-plan-view {
    padding: var(--space-3);
  }

  .weekly-week-nav {
    width: 100%;
  }

  .weekly-week-nav-btn,
  .weekly-week-today-btn {
    flex: 1 1 auto;
  }

  .weekly-week-strip {
    gap: 4px;
  }

  .weekly-week-day {
    min-height: 54px;
  }

  .weekly-week-day-abbr {
    font-size: 0.7rem;
  }

  .weekly-shuffle-start-button,
  .weekly-shuffle-week-button {
    padding: 9px 8px;
    font-size: 0.84rem;
  }

  .weekly-shuffle-modal {
    padding: var(--space-4);
  }

  .weekly-shuffle-modal-actions {
    width: 100%;
    margin-left: 0;
  }

  .weekly-shuffle-modal-actions .btn {
    flex: 1 1 auto;
  }

  .weekly-picker-modal {
    padding: var(--space-4);
  }

  .weekly-recipe-picker-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.weekly-print-modal {
  display: grid;
  gap: var(--space-3);
  max-width: 460px;
}

.weekly-print-modal h3 {
  margin: 0;
}

.weekly-print-hint {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.weekly-print-check {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--text-sm);
  cursor: pointer;
}

.weekly-print-actions {
  display: flex;
  justify-content: flex-end;
  gap: var(--space-2);
  flex-wrap: wrap;
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border);
}
</style>
