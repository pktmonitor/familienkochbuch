<template>
  <div class="app-container" :class="{ 'has-bottom-nav': showBottomNav }">
    <AppHeader
      :current-view="currentView"
      :active-timer-count="activeTimerCount"
      :finished-timer-count="finishedTimerCount"
      :open-shopping-count="openShoppingCount"
      :show-voice-shortcut="voiceSettings.enabled && voiceSettings.showMicShortcut"
      @back="handleAppBack"
      @home="goHome"
      @open-timers="openTimersView()"
      @open-voice="openVoiceAssistantModal"
    />

    <main class="app-main" :class="{ 'is-today-mode': currentView === 'today' }">
      <div
        v-if="!loading && !error && finishedTimersList.length > 0 && currentView !== 'timers'"
        class="global-timer-finished-banner"
        role="status"
      >
        <div class="global-timer-finished-copy">
          <strong>Essen ist fertig!</strong>
          <span>{{ finishedTimersBannerText }}</span>
        </div>
        <div class="global-timer-finished-actions">
          <button
            type="button"
            class="btn btn-primary btn-sm"
            @click="openTimersView()"
          >
            Timer ansehen
          </button>
          <button
            v-if="finishedTimersList.length === 1"
            type="button"
            class="btn btn-secondary btn-sm"
            @click="acknowledgeGlobalFinishedTimer(finishedTimersList[0].id)"
          >
            Erledigt
          </button>
        </div>
      </div>

      <!-- Hinweis auf einen lokal gespeicherten / pausierten Kochmodus -->
      <div
        v-if="!loading && !error && activeCookingSession && !cookingModeOpen"
        class="global-cooking-resume-banner"
        role="status"
      >
        <div class="global-cooking-resume-copy">
          <strong>Kochmodus pausiert: {{ activeCookingSession.recipeName }}</strong>
          <span>
            {{
              activeCookingSession.stage === 'completion'
                ? 'Abschluss „Rezept fertig gekocht!“ wartet auf Speicherung'
                : cookingModeResumeStepLabel
            }}
          </span>
        </div>
        <div class="global-cooking-resume-actions">
          <button
            type="button"
            class="btn btn-primary btn-sm"
            @click="resumeCookingMode()"
          >
            ▶ Kochen fortsetzen
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="abortCookingMode()"
          >
            Verwerfen
          </button>
        </div>
      </div>

      <!-- Ladezustand -->
      <div v-if="loading" class="loading-state">
        <p>Lade Rezepte...</p>
      </div>

      <!-- Fehlerzustand -->
      <div v-else-if="error" class="error-state">
        <p>{{ error }}</p>
        <button type="button" class="btn btn-primary" @click="retryLoad">
          Erneut laden
        </button>
      </div>

      <!-- Startseite: Ruhige Kochbuch-Übersicht ohne doppelte Navigationskacheln -->
      <div v-else-if="currentView === 'home'" class="home-dashboard">
        <section class="home-section home-today-section" aria-labelledby="home-today-title">
          <div class="home-section-header">
            <div>
              <h2 id="home-today-title">Heute auf dem Tisch</h2>
              <p class="home-section-subtitle">{{ todayDateLabel }}</p>
            </div>
            <button
              v-if="hasTodayPlannedMeals"
              type="button"
              class="home-text-link"
              @click="openTodayView"
            >
              Zur Tagesansicht ›
            </button>
          </div>

          <p v-if="weeklyLoading && !todayWeeklyDay" class="home-muted-status" role="status">
            Tagesplan wird geladen ...
          </p>

          <div v-else-if="hasTodayPlannedMeals" class="home-today-grid">
            <button
              v-for="entry in todayDisplayedEntries"
              :key="entry.slot.id"
              type="button"
              class="home-today-card"
              :class="{ 'is-cooked': entry.item.status === 'cooked' }"
              @click="openTodayPlannedRecipe(entry.slot.id)"
            >
              <div class="home-today-card-media">
                <img
                  :src="recipePhotoPreviews[entry.item.recipe_id] || editorialImageForSlot(entry.slot, recipeNameForId(entry.item.recipe_id))"
                  :alt="recipePhotoPreviews[entry.item.recipe_id] ? 'Foto von ' + recipeNameForId(entry.item.recipe_id) : recipeNameForId(entry.item.recipe_id)"
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div class="home-today-card-body">
                <span class="home-card-meta">
                  {{ todayActiveMealStructure.length > 1 ? `${entry.meal.name} · ${entry.slot.name}` : entry.slot.name }}
                  <span aria-hidden="true">·</span>
                  <span class="tabular-nums">{{ entry.item.servings }} Portionen</span>
                </span>
                <strong>{{ recipeNameForId(entry.item.recipe_id) }}</strong>
                <span
                  v-if="entry.item.status === 'cooked'"
                  class="home-cooked-text"
                >
                  ✓ Gekocht
                </span>
              </div>
            </button>
          </div>

          <div v-else-if="activeMealStructure.length === 0" class="home-today-empty">
            <p>Aktuell ist keine Mahlzeit aktiv. Aktiviere mindestens eine Mahlzeit in der Konfiguration.</p>
            <button
              type="button"
              class="btn btn-primary"
              @click="openMealConfigModal"
            >
              Mahlzeiten konfigurieren
            </button>
          </div>

          <div v-else-if="todayActiveMealStructure.length === 0" class="home-today-empty">
            <p>Alle aktiven Mahlzeiten wurden für heute ausgelassen.</p>
            <button
              type="button"
              class="btn btn-secondary"
              @click="openTodayView"
            >
              Tagesansicht öffnen
            </button>
          </div>

          <div v-else class="home-today-empty">
            <p>Für heute ist noch kein Gericht eingeplant.</p>
            <button
              type="button"
              class="btn btn-primary"
              @click="openWeeklyPlanView"
            >
              Wochenplan öffnen
            </button>
          </div>
        </section>

        <section class="home-stats-strip" aria-label="Kochbuch-Überblick">
          <button type="button" class="home-stat-card" @click="openRecipeView">
            <strong class="tabular-nums">{{ recipes.length }}</strong>
            <span>Rezepte</span>
          </button>
          <button type="button" class="home-stat-card" @click="openFavoriteRecipesView">
            <strong class="tabular-nums">{{ favoriteRecipesCount }}</strong>
            <span>Favoriten</span>
          </button>
          <button type="button" class="home-stat-card" @click="openShoppingView">
            <strong class="tabular-nums">{{ openShoppingCount }}</strong>
            <span>Einkaufsliste</span>
          </button>
          <button type="button" class="home-stat-card" @click="openFamilyView">
            <strong class="tabular-nums">{{ familyMembers.length }}</strong>
            <span>Familie</span>
          </button>
        </section>

        <section class="home-section home-recipes-section" aria-labelledby="home-recipes-title">
          <div class="home-section-header">
            <div>
              <h2 id="home-recipes-title">
                {{ favoriteRecipesCount > 0 ? 'Lieblingsrezepte' : 'Aus dem Kochbuch' }}
              </h2>
            </div>
            <button
              v-if="recipes.length > 0"
              type="button"
              class="home-text-link"
              @click="openRecipeView"
            >
              Alle Rezepte ›
            </button>
          </div>

          <div v-if="homeFeaturedRecipes.length > 0" class="home-recipes-grid">
            <button
              v-for="recipe in homeFeaturedRecipes"
              :key="recipe.id"
              type="button"
              class="home-recipe-card"
              @click="openRecipe(recipe)"
            >
              <div class="home-recipe-card-media">
                <img
                  :src="recipePhotoPreviews[recipe.id] || editorialImageForRecipe(categoryLabelForCard(recipe), recipe.name)"
                  :alt="recipePhotoPreviews[recipe.id] ? 'Foto von ' + recipe.name : recipe.name"
                  loading="lazy"
                  decoding="async"
                />
              </div>
              <div class="home-recipe-card-body">
                <strong>{{ recipe.name }}</strong>
                <span v-if="categoryLabelForCard(recipe)" class="home-card-meta">
                  {{ categoryLabelForCard(recipe) }}
                </span>
              </div>
            </button>
          </div>

          <div v-else class="home-today-empty">
            <p>Noch keine Rezepte gespeichert.</p>
            <button type="button" class="btn btn-primary" @click="openCreateForm">
              Erstes Rezept anlegen
            </button>
          </div>
        </section>
      </div>

      <!-- Einfache Tagesansicht -->
      <TodayView
        v-else-if="currentView === 'today'"
        :today-date-label="todayDateLabel"
        :weekly-loading="weeklyLoading"
        :weekly-error="weeklyError"
        :weekly-success="weeklySuccess"
        :weekly-busy="weeklyBusy"
        :today-weekly-day="todayWeeklyDay"
        :active-meals-for-today="todayActiveMealStructure"
        :skipped-meals-today="todaySkippedMealTypes"
        :recipe-photo-previews="recipePhotoPreviews"
        :recipe-name-for-id="recipeNameForId"
        :get-today-displayed-plan-item="getTodayDisplayedPlanItem"
        :timer-refresh-token="timerRefreshToken"
        :pantry-check="todayPantryCheck"
        :leftover-rescue="leftoverRescueResult"
        :leftover-warning-days="leftoverWarningDays"
        @open-weekly="openWeeklyPlanView"
        @open-meal-config="openMealConfigModal"
        @open-timers="openTimersView()"
        @timers-changed="refreshTimerSummary"
        @open-planned-recipe="openTodayPlannedRecipe"
        @mark-cooked="markWeeklyPlanItemCooked"
        @undo-cooked="undoWeeklyPlanItemCooked"
        @restore-skipped-meal="restoreSkippedMealToday"
        @open-pantry-details="openTodayPantryDetails"
        @open-pantry-shopping="openPantryShoppingProposal('today')"
        @update-leftover-warning-days="updateLeftoverWarningDays"
        @open-leftover-suggestion="openLeftoverSuggestion"
      />

      <!-- Wochenplanung -->
      <WeeklyPlanView
        v-else-if="currentView === 'weekly'"
        :weekly-plan="weeklyPlan"
        :weekly-loading="weeklyLoading"
        :weekly-busy="weeklyBusy"
        :weekly-error="weeklyError"
        :weekly-success="weeklySuccess"
        :weekly-week-start-date="weeklyWeekStartDate"
        :current-monday-iso="currentMondayIso"
        :weekly-range-label="weeklyRangeLabel"
        :weekly-calendar-week-number="weeklyCalendarWeekNumber"
        :weekly-window-offset="weeklyWindowOffset"
        :visible-weekly-days="visibleWeeklyDays"
        :selected-weekly-day="selectedWeeklyDay"
        :weekly-pantry-check="weeklyPantryCheck"
        :weekly-pantry-day-statuses="weeklyPantryDayStatuses"
        :today-weekly-day="todayWeeklyDay"
        :is-current-weekly-week="isCurrentWeeklyWeek"
        :has-shuffleable-weekly-days="hasShuffleableWeeklyDays"
        :active-meal-structure="activeMealStructure"
        :all-meal-types="mealTypesAll"
        :weekly-day-skips="weeklyDaySkips"
        :family-members="familyMembers"
        :shuffle-ignore-family-preferences="shuffleIgnoreFamilyPreferences"
        :active-shuffle-member-ids="activeShuffleMemberIds"
        :active-shuffle-filter-summary="activeShuffleFilterSummary"
        :exclude-recently-cooked="excludeRecentlyCooked"
        :recently-cooked-days="recentlyCookedDays"
        :weekly-shuffle-busy="weeklyShuffleBusy"
        :weekly-shuffle-modal-date="weeklyShuffleModalDate"
        :weekly-shuffle-modal-day="weeklyShuffleModalDay"
        :weekly-shuffle-modal-session="weeklyShuffleModalSession"
        :weekly-shuffle-week-days="weeklyShuffleWeekDays"
        :pending-shuffle-overwrite="pendingShuffleOverwrite"
        :weekly-recipe-picker="weeklyRecipePicker"
        :weekly-picker-search="weeklyPickerSearch"
        :weekly-picker-category-filter="weeklyPickerCategoryFilter"
        :weekly-picker-slot-label="weeklyPickerSlotLabel"
        :weekly-picker-recipes="weeklyPickerRecipes"
        :weekly-picker-day="weeklyPickerDay"
        :weekly-picker-selected-recipe="weeklyPickerSelectedRecipe"
        :recipe-categories="recipeCategoryRecords"
        :recipe-photo-previews="recipePhotoPreviews"
        :week-templates="weekTemplates"
        :show-template-modal="showTemplateModal"
        :template-modal-mode="templateModalMode"
        :weekly-template-busy="weeklyTemplateBusy"
        :weekly-template-error="weeklyTemplateError"
        :weekly-apply-preview="weeklyApplyPreview"
        :is-today-date="isTodayDate"
        :can-shuffle-plan-date="canShufflePlanDate"
        :can-shuffle-plan-day="canShufflePlanDay"
        :has-planned-weekly-day="hasPlannedWeeklyDay"
        :has-cooked-weekly-day="hasCookedWeeklyDay"
        :count-active-planned-for-day="countActivePlannedForDay"
        :weekly-day-status-badge="weeklyDayStatusBadge"
        :format-weekly-day="formatWeeklyDay"
        :format-weekly-day-short="formatWeeklyDayShort"
        :recipe-name-for-id="recipeNameForId"
        :category-label-for-card="categoryLabelForCard"
        :get-weekly-plan-item="getWeeklyPlanItem"
        :get-weekly-displayed-plan-item="getWeeklyDisplayedPlanItem"
        :weekly-servings-value="weeklyServingsValue"
        :get-weekly-shuffle-slot-recipe="getWeeklyShuffleSlotRecipe"
        :get-weekly-shuffle-unavailable-message="getWeeklyShuffleUnavailableMessage"
        :has-weekly-shuffle-candidates="hasWeeklyShuffleCandidates"
        @touch-start="handleWeekTouchStart"
        @touch-end="handleWeekTouchEnd"
        @shift-week="shiftWeeklyWeek"
        @go-today="goToWeeklyToday"
        @select-strip-day="selectWeeklyStripDay"
        @shift-window="shiftWeeklyWindow"
        @open-meal-config="openMealConfigModal"
        @toggle-meal-day-skip="toggleMealDaySkip"
        @start-shuffle-day="startWeeklyShuffleForSelectedDay"
        @start-shuffle-week="startWeeklyShuffleForWeek"
        @select-all-shuffle-members="selectAllShuffleMembers"
        @toggle-shuffle-member="toggleShuffleMemberInline"
        @toggle-shuffle-ignore-preferences="toggleShuffleIgnorePreferences"
        @toggle-exclude-recent="toggleExcludeRecentlyCooked"
        @change-recent-days="changeRecentlyCookedDays"
        @close-shuffle-modal="closeWeeklyShuffleModal"
        @select-shuffle-modal-day="selectWeeklyShuffleModalDay"
        @reroll-shuffle-day="rerollWeeklyShuffleDay"
        @cancel-shuffle-overwrite="cancelShuffleOverwrite"
        @reshuffle-slot="reshuffleWeeklyProposalCategory"
        @accept-shuffle-proposal="acceptWeeklyShuffleProposal"
        @open-recipe-picker="openWeeklyRecipePicker"
        @close-recipe-picker="closeWeeklyRecipePicker"
        @update:weekly-picker-search="weeklyPickerSearch = $event"
        @update:weekly-picker-category-filter="weeklyPickerCategoryFilter = $event"
        @choose-picker-recipe="chooseWeeklyRecipe"
        @show-picker-choices="showWeeklyRecipeChoices"
        @open-recipe="openRecipe"
        @set-servings="setWeeklyServings"
        @save-plan-item="saveWeeklyPlanItem"
        @remove-plan-item="removeWeeklyPlanItem"
        @mark-cooked="markWeeklyPlanItemCooked"
        @undo-cooked="undoWeeklyPlanItemCooked"
        @open-template-modal="openWeeklyTemplateModal"
        @close-template-modal="closeWeeklyTemplateModal"
        @update:template-modal-mode="templateModalMode = $event"
        @save-template="saveWeeklyTemplateFromCurrentWeek"
        @rename-template="renameWeeklyTemplate"
        @delete-template="deleteWeeklyTemplate"
        @analyze-week-copy="analyzeWeeklyCopy"
        @analyze-template-apply="analyzeWeeklyTemplateApply"
        @clear-apply-preview="clearWeeklyApplyPreview"
        @confirm-apply-preview="confirmWeeklyApplyPreview"
        @export-weekly-pdf="handleExportWeeklyPlanPdf"
        @share-weekly-pdf="handleShareWeeklyPlanPdf"
        @create-shopping-list="openWeeklyShoppingPreview"
        @open-weekly-pantry-details="openWeeklyPantryDetails"
        @open-weekly-pantry-shopping="openPantryShoppingProposal('week')"
      />

      <!-- Kochhistorie: Monat -> Woche -> Tag & Statistiken -->
      <HistoryView
        v-else-if="currentView === 'history'"
        :history-sub-tab="historySubTab"
        :cooking-history="cookingHistory"
        :all-known-recipes="allKnownRecipes"
        :active-meal-structure="activeMealStructure"
        :recipe-categories="recipeCategoryRecords"
        :recipes="recipes"
        :family-members="familyMembers"
        :consumptions-by-event-id="cookingConsumptionsByEventId"
        :next-time-notes-by-event-id="nextTimeNotesByEventId"
        :pantry-items="pantryCatalog"
        :storage-locations="storageLocationsCatalog"
        :pantry-cooking-settings="pantryCookingSettings"
        :manual-history-deduct-pantry="manualHistoryDeductPantry"
        :manual-history-confirm-enable="manualHistoryConfirmEnable"
        :manual-history-mappings="manualHistoryMappings"
        :cooking-history-loading="cookingHistoryLoading"
        :cooking-history-busy="cookingHistoryBusy"
        :cooking-history-error="cookingHistoryError"
        :cooking-history-success="cookingHistorySuccess"
        :show-manual-history-form="showManualHistoryForm"
        :manual-history-recipe-id="manualHistoryRecipeId"
        :manual-history-cooked-at="manualHistoryCookedAt"
        :manual-history-servings="manualHistoryServings"
        :manual-history-cooked-by-member-id="manualHistoryCookedByMemberId"
        :manual-history-note="manualHistoryNote"
        :manual-history-photo-preview="manualHistoryPhotoPreview"
        :photo-busy="photoBusy"
        :history-search-query="historySearchQuery"
        :history-search-results="historySearchResults"
        :history-view-level="historyViewLevel"
        :history-month-title="historyMonthTitle"
        :history-calendar-weeks="historyCalendarWeeks"
        :history-week-title="historyWeekTitle"
        :history-selected-week-days="historySelectedWeekDays"
        :history-day-title="historyDayTitle"
        :history-selected-day-entries="historySelectedDayEntries"
        :recent-cooked-history-entries="recentCookedHistoryEntries"
        :recipe-photo-previews="recipePhotoPreviews"
        :history-edit-target-id="historyEditTargetId"
        :history-edit-cooked-at="historyEditCookedAt"
        :history-edit-servings="historyEditServings"
        :history-edit-cooked-by-member-id="historyEditCookedByMemberId"
        :history-edit-note="historyEditNote"
        :history-edit-photo-preview="historyEditPhotoPreview"
        :history-edit-photo-changed="historyEditPhotoChanged"
        :history-delete-target-id="historyDeleteTargetId"
        :get-history-entry-photo="getHistoryEntryPhoto"
        :format-cooking-history-date="formatCookingHistoryDate"
        @update:history-sub-tab="historySubTab = $event"
        @update:manual-history-recipe-id="manualHistoryRecipeId = $event"
        @update:manual-history-cooked-at="manualHistoryCookedAt = $event"
        @update:manual-history-servings="manualHistoryServings = $event"
        @update:manual-history-cooked-by-member-id="manualHistoryCookedByMemberId = $event"
        @update:manual-history-note="manualHistoryNote = $event"
        @update:manual-history-deduct-pantry="manualHistoryDeductPantry = $event"
        @update:manual-history-confirm-enable="manualHistoryConfirmEnable = $event"
        @update:manual-history-mappings="manualHistoryMappings = $event"
        @update:history-search-query="historySearchQuery = $event"
        @update:history-edit-cooked-at="historyEditCookedAt = $event"
        @update:history-edit-servings="historyEditServings = $event"
        @update:history-edit-cooked-by-member-id="historyEditCookedByMemberId = $event"
        @update:history-edit-note="historyEditNote = $event"
        @update:history-delete-target-id="historyDeleteTargetId = $event"
        @open-manual-form="openManualHistoryForm"
        @close-manual-form="closeManualHistoryForm"
        @manual-recipe-change="updateManualHistoryRecipe"
        @submit-manual-entry="addManualCookingHistoryEntry"
        @pick-manual-photo="pickManualHistoryPhoto"
        @clear-manual-photo="clearManualHistoryPhoto"
        @open-recipe-by-id="openRecipeById"
        @open-history-date-from-search="openHistoryDateFromSearch"
        @change-month="changeHistoryMonth"
        @change-week="changeHistoryWeek"
        @change-day="changeHistoryDay"
        @open-week="openHistoryWeek"
        @open-day="openHistoryDay"
        @back-to-week="backHistoryToWeek"
        @back-to-month="backHistoryToMonth"
        @go-today="goHistoryToday"
        @start-edit-entry="startEditCookingHistoryEntry"
        @save-edit-entry="saveCookingHistoryEntry"
        @cancel-edit-entry="cancelEditCookingHistoryEntry"
        @pick-edit-photo="pickEditHistoryPhoto"
        @clear-edit-photo="clearEditHistoryPhoto"
        @delete-entry="deleteCookingHistoryEntry"
      />

      <!-- Familienverwaltung -->
      <FamilyView
        v-else-if="currentView === 'family'"
        :family-members="familyMembers"
        :recipes="recipes"
        :preference-recipes="familyMemberPreferenceRecipes"
        :family-loading="familyLoading"
        :family-busy="familyBusy"
        :family-error="familyError"
        :family-success="familySuccess"
        :new-family-member-name="newFamilyMemberName"
        :editing-family-member-id="editingFamilyMemberId"
        :editing-family-member-name="editingFamilyMemberName"
        :family-member-to-delete="familyMemberToDelete"
        :expanded-preferences-member-id="expandedFamilyMemberPreferencesId"
        :preferences-search="familyMemberPreferencesSearch"
        :preferences-by-member="familyMemberPreferencesByMember"
        :preferences-loading-id="familyMemberPreferencesLoadingId"
        :preferences-busy-key="familyMemberPreferencesBusyKey"
        :preference-counts="familyMemberPreferenceCounts"
        :category-label-for-card="categoryLabelForCard"
        @update:new-family-member-name="newFamilyMemberName = $event"
        @update:editing-family-member-name="editingFamilyMemberName = $event"
        @update:preferences-search="familyMemberPreferencesSearch = $event"
        @add-member="addFamilyMember"
        @start-edit="startFamilyEdit"
        @cancel-edit="cancelFamilyEdit"
        @save-edit="saveFamilyMemberEdit"
        @request-delete="requestFamilyMemberDelete"
        @cancel-delete="cancelFamilyMemberDelete"
        @confirm-delete="confirmFamilyMemberDelete"
        @toggle-preferences="toggleFamilyMemberPreferencesPanel"
        @set-preference="setFamilyMemberRecipePreference"
      />

      <!-- Vorrat & Lagerorte -->
      <PantryView
        v-else-if="currentView === 'pantry'"
        ref="pantryViewRef"
        :capture-photo="captureSharedPhoto"
        :select-photo="selectSharedPhoto"
        :load-photo-as-data-url="loadSharedPhotoDataUrl"
        :cleanup-detached-photo="cleanupDetachedPhoto"
        @changed="loadPantryCatalog"
      />

      <!-- Gemeinsame Einkaufsliste -->
      <ShoppingListView
        v-else-if="currentView === 'shopping'"
        ref="shoppingViewRef"
        :capture-photo="captureSharedPhoto"
        :select-photo="selectSharedPhoto"
        :load-photo-as-data-url="loadSharedPhotoDataUrl"
        :cleanup-detached-photo="cleanupDetachedPhoto"
        @changed="handleShoppingViewChanged"
        @open-recipe="openRecipeById"
      />

      <!-- Mehr-Hub -->
      <MoreHubView
        v-else-if="currentView === 'more'"
        :recipe-count="recipes.length"
        :family-count="familyMembers.length"
        :history-count="cookingHistory.length"
        :timer-count="activeTimerCount"
        :category-count="activeRecipeCategoriesCount"
        :demo-recipe-count="demoRecipeCount"
        @navigate="openMoreSubView"
        @open-onboarding="openOnboardingWizard"
        @remove-demo="requestRemoveDemoRecipes"
      />

      <!-- Eigenständige Essens-Timer-Ansicht -->
      <TimersView
        v-else-if="currentView === 'timers'"
        :recipes="recipes"
        :refresh-token="timerRefreshToken"
        :prefill-recipe-id="timerPrefillRecipeId"
        @open-recipe="openRecipeFromTimer"
        @timers-changed="refreshTimerSummary"
      />

      <!-- Backup, Export & Import -->
      <BackupRestoreView
        v-else-if="currentView === 'backup'"
        :recipes="allKnownRecipes"
        @restored="handleBackupRestored"
      />

      <!-- Familiengeräte & lokale Synchronisierung -->
      <FamilyDevicesView
        v-else-if="currentView === 'devices'"
        :sync-status="syncStatus"
        @synced="handleSyncedDataRefresh"
      />

      <!-- Darstellungseinstellungen -->
      <DisplaySettingsView
        v-else-if="currentView === 'settings'"
        :pantry-cooking-settings="pantryCookingSettings"
        @open-meal-config="openMealConfigModal"
        @update-pantry-cooking-settings="updatePantryCookingSettings"
        @confirm-enable-pantry-cooking="confirmEnablePantryCooking"
        @pantry-alerts-changed="handlePantryAlertsChanged"
      />

      <!-- Optionale lokale Sprachsteuerung & lokale KI -->
      <VoiceAiSettingsView
        v-else-if="currentView === 'voice'"
        :settings="voiceSettings"
        @update-settings="saveVoiceSettings"
        @open-assistant="openVoiceAssistantModal"
      />

      <!-- Internes Offline-Kochbuch (60 Rezepte, selektiv übernehmbar & anpassbar) -->
      <InternalCookbookView
        v-else-if="currentView === 'cookbook'"
        @imported="handleCookbookImported"
        @open-existing-recipe="openExistingRecipeFromCookbook"
        @open-converter="openMoreSubView('backup')"
      />

      <!-- Rezeptübersicht & Archiv -->
      <RecipesView
        v-else
        :recipes-count="recipes.length"
        :archived-count="archivedRecipes.length"
        :show-archived-recipes="showArchivedRecipes"
        :archive-notice="archiveNotice"
        :has-last-archive-action="Boolean(lastArchiveAction)"
        :archive-restore-confirm-id="archiveRestoreConfirmId"
        :archive-restore-busy-id="archiveRestoreBusyId"
        :search-query="searchQuery"
        :selected-category-filter="selectedCategoryFilter"
        :selected-meal-type-filter="selectedMealTypeFilter"
        :active-meal-types="activeMealTypes"
        :selected-ingredient-filters="selectedIngredientFilters"
        :selected-family-member-ids="selectedFamilyMemberIds"
        :show-favorites-only="showFavoritesOnly"
        :show-filter-panel="showFilterPanel"
        :sort-mode="recipeSortMode"
        :active-filter-count="activeFilterCount"
        :has-active-recipe-filters="hasActiveRecipeFilters"
        :filtered-recipes-count="filteredRecipes.length"
        :filtered-archived-recipes="filteredArchivedRecipes"
        :recipe-category-records="recipeCategoryRecords"
        :recipe-category-groups="recipeCategoryGroups"
        :recipe-photo-previews="recipePhotoPreviews"
        :favorite-busy-id="favoriteBusyId"
        :family-members="familyMembers"
        :selected-family-members="selectedFamilyMembers"
        :family-loading="familyLoading"
        :family-filter-loading="familyFilterLoading"
        :family-filter-error="familyFilterError"
        :ingredient-filter-options="ingredientFilterOptions"
        :category-label-for-card="categoryLabelForCard"
        :category-filter-label="categoryFilterLabel"
        :format-last-cooked-date="formatLastCookedDate"
        :family-preference-count-for-recipe="familyPreferenceCountForRecipe"
        :ingredient-match-count-for-recipe="ingredientMatchCountForRecipe"
        @update:search-query="searchQuery = $event"
        @update:selected-category-filter="selectedCategoryFilter = $event"
        @update:selected-meal-type-filter="selectedMealTypeFilter = $event"
        @update:selected-ingredient-filters="selectedIngredientFilters = $event"
        @update:selected-family-member-ids="selectedFamilyMemberIds = $event"
        @update:show-favorites-only="showFavoritesOnly = $event"
        @update:show-filter-panel="showFilterPanel = $event"
        @update:sort-mode="recipeSortMode = $event"
        @toggle-archived="toggleArchivedRecipesView"
        @dismiss-archive-notice="dismissArchiveNotice"
        @undo-archive-action="undoLastArchiveAction"
        @request-restore-archived="requestRestoreArchivedRecipe"
        @cancel-restore-archived="cancelRestoreArchivedRecipe"
        @restore-archived="restoreArchivedRecipe"
        @family-filter-change="handleFamilyFilterChange"
        @remove-family-member="removeSelectedFamilyMember"
        @remove-ingredient="removeSelectedIngredient"
        @reset-filters="resetRecipeFilters"
        @open-create="openCreateForm"
        @open-url-import="openUrlRecipeImportModal"
        @open-cookbook="openCookbookView"
        @open-category-manage="openRecipeCategoryManageModal"
        @open-recipe="openRecipe"
        @toggle-favorite="toggleFavorite"
      />
    </main>

    <!-- Detailansicht Modal & Teilen/Archivieren -->
    <RecipeDetailModal
      :recipe="selectedRecipe"
      :photo-preview="selectedRecipePhotoPreview"
      :photo-error="photoError"
      :favorite-busy-id="favoriteBusyId"
      :archive-restore-busy-id="archiveRestoreBusyId"
      :last-cooked-at="selectedRecipeLastCookedAt"
      :original-servings="originalServings"
      :effective-target-servings="effectiveTargetServings"
      :servings-save-busy="servingsSaveBusy"
      :servings-save-error="servingsSaveError"
      :scaled-ingredients="scaledIngredients"
      :family-members="familyMembers"
      :meal-types="mealTypesAll"
      :category-records="recipeCategoryRecords"
      :preferences="selectedRecipePreferences"
      :preferences-busy="selectedRecipePreferencesBusy"
      :preferences-error="selectedRecipePreferencesError"
      :pdf-export-busy="pdfExportBusy"
      :export-notice="detailExportNotice"
      :export-error="detailExportError"
      :show-delete-confirm="showDeleteConfirm"
      :delete-busy="deleteBusy"
      :delete-error="deleteError"
      :show-share-dialog="showRecipeShareDialog"
      :share-password="recipeSharePassword"
      :share-include-preferences="recipeShareIncludePreferences"
      :share-busy="recipeShareBusy"
      :share-error="recipeShareError"
      :active-cooking-session="activeCookingSession"
      :get-recipe-category-display-label="getRecipeCategoryDisplayLabel"
      :format-last-cooked-date="formatLastCookedDate"
      @close="closeDetail"
      @toggle-favorite="toggleFavorite"
      @step-target-servings="stepTargetServings"
      @input-target-servings="setTargetServingsFromInput"
      @save-scaled-servings="saveScaledServingsAsDefault"
      @reset-target-servings="resetTargetServings"
      @set-preference="setSelectedRecipePreference"
      @edit="openEditForm"
      @start-cooking="startCookingModeForRecipe"
      @resume-cooking="resumeCookingMode"
      @restart-cooking="restartCookingModeForRecipe"
      @mark-cooked-now="openCookConfirmForRecipe"
      @start-timer="startTimerForRecipe"
      @add-to-shopping="openRecipeShoppingPreview"
      @open-large-print="openLargePrintRecipeView"
      @export-pdf="exportSelectedRecipePdf()"
      @open-share="openRecipeShareDialog"
      @share-text="handleShareRecipeText"
      @share-pdf="handleShareRecipePdf"
      @share-card="handleShareRecipeCard"
      @close-share="closeRecipeShareDialog"
      @export-kochbuch="exportSelectedRecipeKochbuch"
      @update:share-password="recipeSharePassword = $event"
      @update:share-include-preferences="recipeShareIncludePreferences = $event"
      @restore-archived="restoreArchivedRecipe"
      @confirm-delete="confirmDelete"
      @cancel-delete="cancelDelete"
      @delete-recipe="deleteRecipe"
    />

    <!-- Neues Rezept erstellen -->
    <RecipeFormModal
      :visible="showCreateForm"
      mode="create"
      :form="newRecipe"
      :busy="createRecipeBusy"
      :photo-busy="photoBusy"
      :photo-preview="newRecipePhotoPreview"
      :photo-error="photoError"
      :recipe-categories="recipeCategories"
      :category-records="recipeCategoryRecords"
      :meal-types="mealTypesAll"
      :pantry-items="pantryCatalog"
      :is-recipe-category="isRecipeCategory"
      :get-recipe-category-display-label="getRecipeCategoryDisplayLabel"
      :duplicate-matches="createDuplicateMatches"
      :family-members="familyMembers"
      :preference-values="newRecipePreferenceValues"
      @cancel="cancelCreate"
      @submit="createRecipe"
      @open-category-manage="openRecipeCategoryManageModal"
      @capture-photo="captureNewPhoto"
      @select-photo="selectNewPhoto"
      @remove-photo="removeNewPhoto"
      @step-servings="stepNewRecipeServings"
      @open-similar="openSimilarRecipeFromCreate"
      @toggle-suitable-meal-type="toggleNewRecipeSuitableMealType"
      @set-preference="setNewRecipePreference"
      @add-ingredient="addIngredient"
      @remove-ingredient="removeIngredient"
      @apply-quick-ingredients="applyQuickIngredients"
      @add-step="addStep"
      @remove-step="removeStep"
    />

    <!-- Rezept bearbeiten -->
    <RecipeFormModal
      :visible="showEditForm"
      mode="edit"
      :form="editingRecipe"
      :busy="editRecipeBusy"
      :photo-busy="photoBusy"
      :photo-preview="editingPhotoPreview"
      :has-existing-photo-id="Boolean(editingRecipe?.main_photo_id)"
      :photo-changed="editingPhotoChanged"
      :photo-error="photoError"
      :recipe-categories="recipeCategories"
      :category-records="recipeCategoryRecords"
      :meal-types="mealTypesAll"
      :pantry-items="pantryCatalog"
      :is-recipe-category="isRecipeCategory"
      :get-recipe-category-display-label="getRecipeCategoryDisplayLabel"
      :duplicate-matches="[]"
      :family-members="familyMembers"
      :preference-values="editingRecipePreferenceValues"
      @cancel="cancelEdit"
      @submit="updateRecipe"
      @open-category-manage="openRecipeCategoryManageModal"
      @capture-photo="captureEditPhoto"
      @select-photo="selectEditPhoto"
      @remove-photo="removeEditPhoto"
      @step-servings="stepEditingRecipeServings"
      @toggle-suitable-meal-type="toggleEditingRecipeSuitableMealType"
      @set-preference="setEditingRecipePreference"
      @add-ingredient="addIngredient"
      @remove-ingredient="removeIngredient"
      @apply-quick-ingredients="applyQuickIngredients"
      @add-step="addStep"
      @remove-step="removeStep"
    />

    <!-- Als gekocht markieren (mit Portionen, Vorratsabzug, Person & Foto) -->
    <CookConfirmationModal
      :visible="Boolean(markCookedDialogTarget)"
      :recipe="markCookedDialogTarget?.recipe ?? null"
      :initial-servings="markCookedDialogTarget?.servings ?? 4"
      :meal-label="markCookedDialogTarget?.mealLabel"
      :family-members="familyMembers"
      :pantry-items="pantryCatalog"
      :storage-locations="storageLocationsCatalog"
      :pantry-cooking-settings="pantryCookingSettings"
      :busy="weeklyBusy"
      :photo-busy="photoBusy"
      :photo-preview="markCookedPhotoPreview"
      :error="weeklyError"
      @close="closeMarkCookedDialog"
      @pick-photo="pickMarkCookedPhoto"
      @clear-photo="clearMarkCookedPhoto"
      @confirm="confirmMarkCookedDialog"
    />

    <ShoppingPreviewModal
      :visible="Boolean(shoppingPreviewContext)"
      :mode="shoppingPreviewContext?.mode ?? 'recipe'"
      :recipe="shoppingPreviewContext?.recipe ?? null"
      :initial-servings="shoppingPreviewContext?.initialServings ?? 4"
      :weekly-plan="weeklyPlan"
      :recipes="recipes"
      :weekly-range-label="weeklyRangeLabel"
      :format-weekly-day-short="formatWeeklyDayShort"
      :initial-scope-date="shoppingPreviewContext?.initialScopeDate ?? null"
      @close="closeShoppingPreview"
      @applied="handleShoppingPreviewApplied"
    />

    <PantryCheckDetailsModal
      :visible="pantryCheckDetailsScope !== null"
      :result="activePantryCheckDetailsResult"
      :context-label="activePantryCheckContextLabel"
      :pantry-items="pantryCatalog"
      :last-sync-at="syncStatus.lastSyncAt"
      :alternative-suggestions="pantryCheckAlternativeSuggestions"
      :can-replace-meal="Boolean(pantryCheckAlternativeTarget)"
      :busy="pantryCheckActionBusy"
      :feedback-message="pantryCheckFeedbackMessage"
      :feedback-error="pantryCheckFeedbackError"
      @close="closePantryCheckDetails"
      @open-shopping-list="handlePantryDetailsOpenShoppingList"
      @add-missing-to-shopping="handlePantryDetailsAddMissing"
      @add-single-to-shopping="handlePantryCheckAddSingleToShopping"
      @mutate-stock="handlePantryCheckMutateStock"
      @set-ingredient-link-mode="handlePantryCheckSetLinkMode"
      @replace-planned-meal="handlePantryCheckReplacePlannedMeal"
    />

    <PantryShoppingProposalModal
      :visible="pantryShoppingProposalScope !== null"
      :scope="pantryShoppingProposalScope ?? 'today'"
      :result="activePantryShoppingProposalResult"
      :open-shopping-items="openShoppingItems"
      :busy="pantryShoppingProposalBusy"
      :confirmed-message="pantryShoppingProposalConfirmedMessage"
      :error-message="pantryShoppingProposalError"
      @close="closePantryShoppingProposal"
      @update:scope="handlePantryShoppingProposalScopeChange"
      @apply="handlePantryShoppingProposalApply"
      @open-shopping-list="handlePantryShoppingProposalOpenList"
    />

    <MealConfigModal
      :visible="showMealConfigModal"
      @close="showMealConfigModal = false"
      @changed="handleMealConfigChanged"
    />

    <RecipeCategoryManageModal
      :visible="showRecipeCategoryManageModal"
      @close="showRecipeCategoryManageModal = false"
      @changed="handleRecipeCategoriesChanged"
    />

    <!-- Interaktiver Schritt-für-Schritt-Kochmodus -->
    <CookingModeView
      :visible="cookingModeOpen"
      :session="activeCookingSession"
      :recipe="cookingModeRecipe"
      :recipe-photo-url="cookingModeRecipePhotoPreview"
      :wake-lock-active="cookingModeWakeLockActive"
      :family-members="familyMembers"
      :pantry-items="pantryCatalog"
      :storage-locations="storageLocationsCatalog"
      :pantry-cooking-settings="pantryCookingSettings"
      :timer-refresh-token="timerRefreshToken"
      :completion-busy="cookingModeBusy"
      :photo-busy="photoBusy"
      :completion-photo-preview="cookingModePhotoPreview"
      :completion-error="cookingModeError"
      :voice-assistant-enabled="voiceSettings.enabled && voiceSettings.showMicShortcut"
      @update-session="updateCookingModeSession"
      @pause="pauseCookingMode"
      @resume="resumeCookingMode"
      @exit-later="exitCookingModeLater"
      @restart="restartActiveCookingMode"
      @abort="abortCookingMode"
      @timers-changed="refreshTimerSummary"
      @pick-photo="pickCookingModePhoto"
      @clear-photo="clearCookingModePhoto"
      @complete="completeCookingMode"
      @open-voice="openVoiceAssistantModal"
    />

    <!-- Optionales lokales Sprachsteuerungs-Modal (nur auf Benutzeraktion) -->
    <VoiceAssistantModal
      :visible="showVoiceAssistantModal"
      :settings="voiceSettings"
      :recipes="recipes"
      :pantry-items="pantryCatalog"
      :cooking-mode-active="Boolean(cookingModeOpen && activeCookingSession)"
      :active-recipe="cookingModeRecipe || selectedRecipe"
      @close="showVoiceAssistantModal = false"
      @pantry-updated="handleVoicePantryUpdated"
      @shopping-updated="handleVoiceShoppingUpdated"
      @timer-started="handleVoiceTimerStarted"
      @open-recipe-draft="openRecipeDraftFromVoice"
      @recipe-saved="handleVoiceRecipeSaved"
      @open-recipe-detail="openRecipeDetailFromVoice"
      @start-cooking="startCookingModeForRecipe"
      @cooking-step-command="handleCookingVoiceStepCommand"
      @apply-weekly-suggestions="applyWeeklySuggestionsFromVoice"
    />

    <!-- Optionaler Einrichtungsassistent bei Erststart oder aus „Mehr“ -->
    <OnboardingWizardModal
      v-if="showOnboardingWizard"
      @completed="handleOnboardingCompleted"
      @skipped="handleOnboardingSkipped"
      @open-import="handleOnboardingOpenImport"
      @open-new-recipe="handleOnboardingOpenNewRecipe"
    />

    <!-- Reste-Retter Rezeptdetails -->
    <LeftoverRescueDetailModal
      v-if="activeLeftoverSuggestion"
      :suggestion="activeLeftoverSuggestion"
      :slot-options="todayPlanSlotOptions"
      :planning-busy="weeklyBusy"
      @close="activeLeftoverSuggestion = null"
      @add-missing-to-shopping="handleLeftoverAddToShopping"
      @assign-today="handleLeftoverAssignToday"
      @start-cooking="handleLeftoverStartCooking"
    />

    <!-- Android „Teilen → Familienkochbuch“ & manueller URL-/Text-Rezeptimport -->
    <UrlRecipeImportModal
      v-if="showUrlRecipeImportModal"
      :initial-url="urlRecipeImportInitialUrl"
      :initial-shared-text="urlRecipeImportInitialText"
      :from-android-share="urlRecipeImportFromShare"
      @close="closeUrlRecipeImportModal"
      @imported="handleUrlRecipeImported"
      @edit-manual="handleUrlRecipeEditManual"
    />

    <!-- Großdruck / Einfachansicht (Oma-Modus) -->
    <LargePrintRecipeView
      v-if="showLargePrintRecipe && selectedRecipe"
      :recipe="selectedRecipe"
      :target-servings="effectiveTargetServings"
      :category-label="categoryLabelForCard(selectedRecipe)"
      :photo-preview="selectedRecipePhotoPreview"
      :scaled-ingredients="largePrintScaledIngredients"
      :next-time-notes="selectedRecipeNextTimeNotesForPrint"
      :pdf-busy="pdfExportBusy"
      @close="showLargePrintRecipe = false"
      @export-large-pdf="exportSelectedRecipePdf(true)"
      @open-share="openRecipeShareDialog"
    />

    <!-- Bestätigungsdialog: Beispieldaten entfernen (ohne window.confirm) -->
    <div
      v-if="showRemoveDemoConfirm"
      class="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="remove-demo-dialog-title"
      @click="cancelRemoveDemoRecipes"
    >
      <div class="modal-content demo-remove-dialog" @click.stop>
        <h2 id="remove-demo-dialog-title">Beispieldaten entfernen?</h2>
        <p>
          Möchtest du {{ demoRecipeCount === 1 ? 'das 1 Beispielrezept' : 'alle ' + demoRecipeCount + ' Beispielrezepte' }}
          entfernen?
        </p>
        <p class="demo-remove-note">
          Deine eigenen Rezepte, Vorratsbestände und Notizen bleiben vollständig geschützt.
          Falls ein Beispielrezept bereits gekocht wurde, wird es nur archiviert, damit die Kochhistorie erhalten bleibt.
        </p>
        <p v-if="removeDemoError" class="demo-remove-error" role="alert">
          {{ removeDemoError }}
        </p>
        <div class="demo-remove-actions">
          <button
            type="button"
            class="btn btn-secondary"
            :disabled="removeDemoBusy"
            @click="cancelRemoveDemoRecipes"
          >
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-danger"
            :disabled="removeDemoBusy"
            @click="confirmRemoveDemoRecipes"
          >
            {{ removeDemoBusy ? 'Entferne …' : 'Beispieldaten entfernen' }}
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="removeDemoFeedback"
      class="demo-feedback-toast"
      role="status"
      aria-live="polite"
    >
      <span>{{ removeDemoFeedback }}</span>
      <button
        type="button"
        class="btn btn-secondary btn-sm"
        @click="removeDemoFeedback = ''"
      >
        OK
      </button>
    </div>

    <BottomNavigation
      :current-view="currentView"
      :visible="showBottomNav"
      :open-shopping-count="openShoppingCount"
      @navigate="navigateFromBottomBar"
    />
  </div>
</template>

<script lang="ts">
import {
  buildCategoryLookupMap,
  getRecipeAssignedCategoryIds,
  getRecipeCategoryDisplayLabel,
  getRecipeCategoryGroupKey,
  getRecipeCategoryRecords,
  getRecipePrimaryCategorySortLabel,
  RECIPE_CATEGORY_OPTIONS,
  recipeMatchesCategoryFilter,
  recipeMatchesShuffleSlot,
} from './services/recipe-categories';
import { RecipeCategoryRepository } from './services/recipe-category-repository';
import type { RecipeCategoryRecord } from './services/recipe-category-types';

import { defineComponent, ref, computed, watch, onMounted, onUnmounted } from 'vue';
import { App, type RestoredListenerEvent } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import {
  RecipeRepository,
  type Recipe,
  type RecipeDraft as RepositoryRecipeDraft,
} from './services/recipe-repository';
import { RecipePhotoService } from './services/recipe-photo-service';
import { WebPhotoVaultService } from './services/web-photo-vault';
import {
  getIngredientMatchCounts,
  sortRecipesByIngredientMatches,
  getFamilyPreferenceMatchCounts,
  sortRecipesByFamilyPreferences,
  sortRecipesByLastCooked,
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
  type PlannedItem,
  type PlannedMenuItemInput,
} from './services/weekly-plan-repository';
import {
  WeeklyTemplateRepository,
  type WeekApplyPreview,
  type WeekConflictStrategy,
  type WeekTemplate,
} from './services/weekly-template-repository';
import { MealConfigRepository } from './services/meal-config-repository';
import {
  resolveLegacySlotLabel,
  type MealDaySkipRecord,
  type MealSlotRecord,
  type MealTypeWithSlots,
} from './services/meal-config-types';
import {
  CookingHistoryRepository,
  type CookingHistoryEntry,
} from './services/cooking-history-repository';
import {
  buildActiveShuffleSlotsForDate,
  createFlexibleShuffleProposals,
  reshuffleFlexibleProposalSlot,
  isRecipeSuitableForMealType,
  getShuffleUnavailableMessage,
  type FlexibleShuffleProposal,
  type ShuffleProposalKey,
  type ShuffleUnavailableReason,
} from './services/shuffle-service';
import { syncMealRemindersFromDatabase } from './services/meal-reminder-service';
import {
  editorialImageForRecipe,
  editorialImageForSlot,
} from './services/editorial-images';
import AppHeader from './components/AppHeader.vue';
import BottomNavigation, { type NavTabView } from './components/BottomNavigation.vue';
import TodayView from './components/TodayView.vue';
import WeeklyPlanView from './components/WeeklyPlanView.vue';
import MealConfigModal from './components/MealConfigModal.vue';
import HistoryView from './components/HistoryView.vue';
import FamilyView from './components/FamilyView.vue';
import RecipesView, { type RecipeSortMode } from './components/RecipesView.vue';
import RecipeDetailModal from './components/RecipeDetailModal.vue';
import RecipeFormModal, { type FormIngredientDraft } from './components/RecipeFormModal.vue';
import RecipeCategoryManageModal from './components/RecipeCategoryManageModal.vue';
import CookConfirmationModal, { type CookConfirmPayload } from './components/CookConfirmationModal.vue';
import PantryView from './components/PantryView.vue';
import ShoppingListView from './components/ShoppingListView.vue';
import ShoppingPreviewModal from './components/ShoppingPreviewModal.vue';
import PantryCheckDetailsModal from './components/PantryCheckDetailsModal.vue';
import PantryShoppingProposalModal from './components/PantryShoppingProposalModal.vue';
import MoreHubView, { type MoreTargetView } from './components/MoreHubView.vue';
import BackupRestoreView from './components/BackupRestoreView.vue';
import DisplaySettingsView from './components/DisplaySettingsView.vue';
import FamilyDevicesView from './components/FamilyDevicesView.vue';
import TimersView from './components/TimersView.vue';
import CookingModeView, { type CookingModeCompletePayload } from './components/CookingModeView.vue';
import VoiceAssistantModal, { type CookingVoiceStepCommand } from './components/VoiceAssistantModal.vue';
import VoiceAiSettingsView from './components/VoiceAiSettingsView.vue';
import OnboardingWizardModal from './components/OnboardingWizardModal.vue';
import InternalCookbookView from './components/InternalCookbookView.vue';
import LeftoverRescueDetailModal, {
  type TodayPlanSlotOption,
} from './components/LeftoverRescueDetailModal.vue';
import UrlRecipeImportModal from './components/UrlRecipeImportModal.vue';
import LargePrintRecipeView from './components/LargePrintRecipeView.vue';
import {
  generateWeeklyPlanPdf,
  type PdfNextTimeNoteItem,
} from './services/pdf-export-service';
import {
  formatRecipeAsText,
  generateRecipeShareCardPng,
  shareBinaryFileLocally,
  shareTextLocally,
} from './services/recipe-share-service';
import {
  addSharedIntentListener,
  consumePendingShare,
  type IncomingSharePayload,
} from './services/share-target-plugin';
import type {
  SaveUrlDraftResult,
  UrlRecipeImportDraft,
} from './services/url-recipe-import-service';
import {
  computeLeftoverRescue,
  loadLeftoverRescueSettings,
  saveLeftoverRescueSettings,
  type LeftoverRescueResult,
  type RecipeRescueSuggestion,
} from './services/leftover-rescue-service';
import { DemoOnboardingService } from './services/demo-onboarding-service';
import {
  RecipeNextTimeNotesRepository,
  type RecipeNextTimeNote,
} from './services/recipe-next-time-notes-repository';
import { LocalVoiceAiService } from './services/local-voice-service';
import {
  DEFAULT_LOCAL_VOICE_SETTINGS,
  type LocalVoiceSettings,
  type VoiceRecipeDraftProposal,
  type WeeklyPlanSuggestionItem,
} from './services/local-voice-types';
import {
  CookingModeService,
  CookingWakeLockBridge,
  type CookingModeSession,
} from './services/cooking-mode-service';
import { CookingConsumptionService } from './services/cooking-consumption-service';
import {
  DEFAULT_UPGRADED_PANTRY_COOKING_SETTINGS,
  type CookingIngredientMappingOverride,
  type CookingPantryConsumptionRecord,
  type IngredientPantryLinkMode,
  type PantryCookingDeductionSettings,
} from './services/cooking-consumption-types';
import {
  PantryRepository,
  type PantryItem,
  type StorageLocation,
} from './services/pantry-repository';
import { ShoppingRepository } from './services/shopping-repository';
import type { ShoppingItem } from './services/shopping-types';
import {
  buildSingleIngredientShoppingAddition,
  computePantryStockMutation,
  evaluateWeeklyPlanDayStatuses,
  evaluateWeeklyPlanPantry,
  proposalItemsToApprovedAdditions,
  suggestAlternativeRecipes,
  type AlternativeRecipeSuggestion,
  type PantryCheckItem,
  type PantryCheckResult,
  type PantryCheckScope,
  type PantryDayStatus,
  type PantryShoppingProposalItem,
  type PantryStockMutationMode,
} from './services/pantry-check-service';
import {
  syncPantryAlerts,
  type PantryAlertSettings,
} from './services/pantry-alert-service';
import { SharedTimerService } from './services/shared-timer-service';
import type { SharedTimerRecord } from './services/sync-types';
import {
  SyncEngineService,
  type SyncStatusSnapshot,
} from './services/sync-engine-service';
import { SyncTrackingService } from './services/sync-tracking-service';
import { findSimilarRecipes } from './services/recipe-similarity';
import { generateRecipePdf } from './services/pdf-export-service';
import { BackupService } from './services/backup-service';
import { exportBinaryFileOffline, sanitizeExportFilename } from './services/file-transfer';


interface WeeklyShuffleSession {
  proposals: FlexibleShuffleProposal<Recipe>[];
  familyMemberIds: string[];
  preferences: MemberRecipePreference[];
  recentlyCookedRecipeIds: string[];
  ignoreFamilyPreferences: boolean;
  confirmedKey: ShuffleProposalKey | null;
}

export default defineComponent({
  name: 'App',
  components: {
    AppHeader,
    BottomNavigation,
    TodayView,
    WeeklyPlanView,
    MealConfigModal,
    RecipeCategoryManageModal,
    CookConfirmationModal,
    CookingModeView,
    HistoryView,
    FamilyView,
    RecipesView,
    RecipeDetailModal,
    RecipeFormModal,
    PantryView,
    ShoppingListView,
    ShoppingPreviewModal,
    PantryCheckDetailsModal,
    PantryShoppingProposalModal,
    MoreHubView,
    TimersView,
    BackupRestoreView,
    FamilyDevicesView,
    DisplaySettingsView,
    VoiceAssistantModal,
    VoiceAiSettingsView,
    OnboardingWizardModal,
    InternalCookbookView,
    LeftoverRescueDetailModal,
    UrlRecipeImportModal,
    LargePrintRecipeView,
  },

  setup() {
      const isWebBrowser =
        Capacitor.getPlatform() === 'web' && !import.meta.env.VITEST;
      const repository = new RecipeRepository();
      const categoryRepository = new RecipeCategoryRepository();
      const photoService = isWebBrowser
        ? new WebPhotoVaultService()
        : new RecipePhotoService();
      const mediaRepository = new MediaRepository();
      const familyRepository = new FamilyRepository();
      const mealConfigRepository = new MealConfigRepository();
      const demoOnboardingService = new DemoOnboardingService();
      const showOnboardingWizard = ref(false);
      const showLargePrintRecipe = ref(false);
      const selectedRecipeNextTimeNotesForPrint = ref<PdfNextTimeNoteItem[]>([]);
      const showUrlRecipeImportModal = ref(false);
      const urlRecipeImportInitialUrl = ref('');
      const urlRecipeImportInitialText = ref('');
      const urlRecipeImportFromShare = ref(false);
      const lastHandledShareIds = new Set<string>();
      const showRemoveDemoConfirm = ref(false);
      const removeDemoBusy = ref(false);
      const removeDemoError = ref('');
      const removeDemoFeedback = ref('');

      const recipeCategories = RECIPE_CATEGORY_OPTIONS;
      const recipeCategoryRecords = ref<RecipeCategoryRecord[]>([]);
      const recipeCategoriesById = computed(() =>
        buildCategoryLookupMap(recipeCategoryRecords.value),
      );
      const activeRecipeCategoriesCount = computed(() =>
        recipeCategoryRecords.value.filter(c => c.archived_at === null).length,
      );
      const showRecipeCategoryManageModal = ref(false);

    // State
    const recipes = ref<Recipe[]>([]);
    const archivedRecipes = ref<Recipe[]>([]);
    const demoRecipeCount = computed(() =>
      recipes.value.filter(r => r.is_demo === true).length,
    );
    const loading = ref(true);
    const error = ref<string | null>(null);
    const searchQuery = ref('');
    const selectedCategoryFilter = ref('');
    const selectedMealTypeFilter = ref('');
    const selectedIngredientFilters = ref<string[]>([]);
    const showFilterPanel = ref(false);
    const recipeIngredientIndex = ref<
      { recipeId: string; name: string }[]
    >([]);
    const showFavoritesOnly = ref(false);
    const recipeSortMode = ref<RecipeSortMode>('default');

    // Familienfilter in der Rezeptübersicht
    const selectedFamilyMemberIds = ref<string[]>([]);
    const familyPreferenceRows = ref<
      { member_id: string; recipe_id: string; preference: 'likes' | 'dislikes' }[]
    >([]);
    const familyFilterLoading = ref(false);
    const familyFilterError = ref<string | null>(null);
    let familyFilterRequestId = 0;
    const showArchivedRecipes = ref(false);
    const archiveRestoreConfirmId = ref<string | null>(null);
    const archiveRestoreBusyId = ref<string | null>(null);
    const archiveNotice = ref<string | null>(null);
    const lastArchiveAction = ref<{
      type: 'archived' | 'restored';
      recipeId: string;
      recipeName: string;
    } | null>(null);

    const selectedRecipe = ref<Recipe | null>(null);
    const latestCookedAtByRecipe = ref<Map<string, string>>(new Map());
    const favoriteBusyId = ref<string | null>(null);
    const createRecipeBusy = ref(false);
    const editRecipeBusy = ref(false);
    const showDeleteConfirm = ref(false);
    const recipeToDelete = ref<string | null>(null);
    const deleteBusy = ref(false);
    const deleteError = ref<string | null>(null);
    const showCreateForm = ref(false);
    const showEditForm = ref(false);
    const editingRecipe = ref<EditingRecipeDraft | null>(null);

    // Familienvorlieben direkt beim Erstellen, Bearbeiten, in Details und im Profil.
    type RecipePreferenceChoice = 'likes' | 'dislikes' | null;

    const newRecipePreferenceValues = ref<
      Record<string, RecipePreferenceChoice>
    >({});

    const editingRecipePreferenceValues = ref<
      Record<string, RecipePreferenceChoice>
    >({});

    const selectedRecipePreferences = ref<
      Record<string, RecipePreferenceChoice>
    >({});
    const selectedRecipePreferencesBusy = ref(false);
    const selectedRecipePreferencesError = ref<string | null>(null);

    // Navigation & Familienverwaltung
    type AppRootView =
      | 'home'
      | 'recipes'
      | 'family'
      | 'weekly'
      | 'today'
      | 'history'
      | 'pantry'
      | 'shopping'
      | 'timers'
      | 'more'
      | 'backup'
      | 'devices'
      | 'settings'
      | 'voice'
      | 'cookbook';
    const currentView = ref<AppRootView>('home');
    const previousViewBeforeTimers = ref<AppRootView>('home');
    const timerPrefillRecipeId = ref<string | null>(null);
    const pantryViewRef = ref<{ refreshData: () => Promise<void> } | null>(null);
    const shoppingViewRef = ref<{ refreshData: () => Promise<void> } | null>(null);
    const pantryRepository = new PantryRepository();
    const cookingConsumptionService = CookingConsumptionService.getInstance();
    const pantryCatalog = ref<PantryItem[]>([]);
    const storageLocationsCatalog = ref<StorageLocation[]>([]);
    const recipeNextTimeNotesRepo = new RecipeNextTimeNotesRepository();
    const nextTimeNotesByEventId = ref<Record<string, RecipeNextTimeNote[]>>({});
    const pantryCookingSettings = ref<PantryCookingDeductionSettings>({
      ...DEFAULT_UPGRADED_PANTRY_COOKING_SETTINGS,
    });
    const cookingConsumptionsByEventId = ref<
      Record<string, CookingPantryConsumptionRecord[]>
    >({});
    const shoppingRepository = new ShoppingRepository();
    const openShoppingCount = ref(0);
    const openShoppingItems = ref<ShoppingItem[]>([]);
    const hydratedWeeklyRecipes = ref<Recipe[]>([]);
    const pantryCheckDetailsScope = ref<'today' | 'week' | null>(null);
    const pantryShoppingProposalScope = ref<PantryCheckScope | null>(null);
    const pantryShoppingProposalBusy = ref(false);
    const pantryShoppingProposalConfirmedMessage = ref<string | null>(null);
    const pantryShoppingProposalError = ref<string | null>(null);
    let hydratedWeeklyRecipesLoadSeq = 0;
    const localVoiceService = LocalVoiceAiService.getInstance();
    const voiceSettings = ref<LocalVoiceSettings>({ ...DEFAULT_LOCAL_VOICE_SETTINGS });
    const showVoiceAssistantModal = ref(false);
    const shoppingPreviewContext = ref<{
      mode: 'recipe' | 'weekly';
      recipe: Recipe | null;
      initialServings: number;
      initialScopeDate?: string | null;
    } | null>(null);
    const syncEngine = SyncEngineService.getInstance();
    const syncTracking = SyncTrackingService.getInstance();
    const timerService = SharedTimerService.getInstance();
    const timerRefreshToken = ref(0);
    const allTimersSummary = ref<SharedTimerRecord[]>([]);
    const timerNowTick = ref(Date.now());
    const syncStatus = ref<SyncStatusSnapshot>({
      phase: 'idle',
      statusLabel: 'Bereit im lokalen WLAN',
      isSyncing: false,
      discoveredPeers: [],
      wifi: {
        connectedToWifi: false,
        localIpv4: null,
        interfaceName: null,
        hasLocalNetworkPermission: false,
        hasCameraPermission: false,
        sdkInt: 0,
      },
      lastSyncAt: null,
      lastError: null,
      pendingOutboxCount: 0,
      unresolvedConflictCount: 0,
      pendingMediaCount: 0,
    });
    const backupService = new BackupService();
    const pdfExportBusy = ref(false);
    const detailExportNotice = ref<string | null>(null);
    const detailExportError = ref<string | null>(null);
    const showRecipeShareDialog = ref(false);
    const recipeSharePassword = ref('');
    const recipeShareIncludePreferences = ref(true);
    const recipeShareBusy = ref(false);
    const recipeShareError = ref<string | null>(null);
    const familyMembers = ref<FamilyMember[]>([]);
    const familyLoading = ref(false);
    const familyBusy = ref(false);
    const familyError = ref<string | null>(null);
    const familySuccess = ref<string | null>(null);
    const newFamilyMemberName = ref('');
    const editingFamilyMemberId = ref<string | null>(null);
    const editingFamilyMemberName = ref('');
    const familyMemberToDelete = ref<string | null>(null);
    const expandedFamilyMemberPreferencesId = ref<string | null>(null);
    const familyMemberPreferencesSearch = ref('');
    const familyMemberPreferencesByMember = ref<
      Record<string, Record<string, RecipePreferenceChoice>>
    >({});
    const familyMemberPreferencesLoadingId = ref<string | null>(null);
    const familyMemberPreferencesBusyKey = ref<string | null>(null);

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

    const parseLocalIsoDate = (isoDate: string): Date => {
      const [year, month, day] = isoDate.split('-').map(Number);
      return new Date(year, month - 1, day, 12, 0, 0);
    };

    const formatLocalIsoDate = (date: Date): string => [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0'),
    ].join('-');

    const addIsoDays = (isoDate: string, days: number): string => {
      const date = parseLocalIsoDate(isoDate);
      date.setDate(date.getDate() + days);
      return formatLocalIsoDate(date);
    };

    const getDayOffsetInWeek = (
      weekStartIso: string,
      targetIso: string,
    ): number => {
      for (let offset = 0; offset < 7; offset += 1) {
        if (addIsoDays(weekStartIso, offset) === targetIso) {
          return offset;
        }
      }
      return 0;
    };

    const getCurrentMondayIso = (): string => {
      const date = new Date();
      date.setHours(12, 0, 0, 0);
      date.setDate(date.getDate() - ((date.getDay() + 6) % 7));

      return formatLocalIsoDate(date);
    };

    const weeklyWeekStartDate = ref(getCurrentMondayIso());
    const weeklyWindowOffset = ref(
      Math.min(4, getDayOffsetInWeek(weeklyWeekStartDate.value, getCurrentLocalDateIso())),
    );
    const selectedWeeklyDate = ref(getCurrentLocalDateIso());
    const weeklyPlan = ref<WeeklyPlan | null>(null);
    const weeklyLoading = ref(false);
    const weeklyBusy = ref(false);
    const weeklyError = ref<string | null>(null);
    const weeklySuccess = ref<string | null>(null);
    const currentMondayIso = computed(() => getCurrentMondayIso());
    const weeklyTemplateRepository = new WeeklyTemplateRepository();
    const weekTemplates = ref<WeekTemplate[]>([]);
    const showTemplateModal = ref(false);
    const templateModalMode = ref<'templates' | 'save'>('templates');
    const weeklyTemplateBusy = ref(false);
    const weeklyTemplateError = ref<string | null>(null);
    const weeklyApplyPreview = ref<WeekApplyPreview | null>(null);

    // Kochhistorie und manuelle Erfassung.
    const cookingHistory = ref<CookingHistoryEntry[]>([]);
    const cookingHistoryLoading = ref(false);
    const cookingHistoryBusy = ref(false);
    const cookingHistoryError = ref<string | null>(null);
    const cookingHistorySuccess = ref<string | null>(null);
    const cookingEventPhotoPreviews = ref<Record<string, string>>({});
    const historySearchQuery = ref('');
    const historyDeleteTargetId = ref<string | null>(null);
    const historyEditTargetId = ref<string | null>(null);
    const historyEditCookedAt = ref('');
    const historyEditServings = ref('');
    const historyEditCookedByMemberId = ref('');
    const historyEditNote = ref('');
    const historyEditPhotoAsset = ref<StoredMediaAsset | null>(null);
    const historyEditPhotoPreview = ref<string | null>(null);
    const historyEditPhotoChanged = ref(false);
    const manualHistoryRecipeId = ref('');
    const manualHistoryCookedAt = ref(`${getCurrentLocalDateIso()}T12:00`);
    const manualHistoryServings = ref('');
    const manualHistoryCookedByMemberId = ref('');
    const manualHistoryNote = ref('');
    const manualHistoryPhotoAsset = ref<StoredMediaAsset | null>(null);
    const manualHistoryPhotoPreview = ref<string | null>(null);
    const manualHistoryDeductPantry = ref(false);
    const manualHistoryConfirmEnable = ref(false);
    const manualHistoryMappings = ref<Record<string, CookingIngredientMappingOverride>>({});
    const markCookedDialogTarget = ref<{
      mode: 'planned' | 'direct';
      itemId: string | null;
      recipe: Recipe;
      recipeName: string;
      servings: number;
      mealLabel?: string;
    } | null>(null);
    const markCookedPhotoAsset = ref<StoredMediaAsset | null>(null);
    const markCookedPhotoPreview = ref<string | null>(null);

    // Interaktiver Schritt-für-Schritt-Kochmodus (PROMPT 17).
    const cookingModeService = CookingModeService.getInstance();
    const activeCookingSession = ref<CookingModeSession | null>(null);
    const cookingModeOpen = ref(false);
    const cookingModeRecipe = ref<Recipe | null>(null);
    const cookingModeRecipePhotoPreview = ref<string | null>(null);
    const cookingModeWakeLockActive = ref(false);
    const cookingModeBusy = ref(false);
    const cookingModeError = ref<string | null>(null);
    const cookingModePhotoAsset = ref<StoredMediaAsset | null>(null);
    const cookingModePhotoPreview = ref<string | null>(null);
    const selectedRecipePlannedContext = ref<{
      plannedItemId: string | null;
      mealLabel: string;
    } | null>(null);

    // Kochhistorie: Monats-, Wochen- und Tagesansicht.
    const historyViewLevel = ref<'month' | 'week' | 'day'>('month');
    const historyCalendarMonth = ref(getCurrentLocalDateIso().slice(0, 7));
    const selectedHistoryWeekStart = ref<string | null>(null);
    const selectedHistoryDate = ref<string | null>(null);
    const showManualHistoryForm = ref(false);
    const historySubTab = ref<'calendar' | 'stats'>('calendar');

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

    const historySearchResults = computed(() => {
      const query = normalizeFilterText(historySearchQuery.value);
      if (!query) return [];
      return cookingHistory.value.filter(entry => {
        if (
          normalizeFilterText(entry.recipe_name).includes(query) ||
          normalizeFilterText(entry.cooked_by_member_name ?? '').includes(query) ||
          normalizeFilterText(entry.recipe_category ?? '').includes(query)
        ) {
          return true;
        }
        const matchedRecipe = allKnownRecipes.value.find(
          r => r.id === entry.recipe_id,
        );
        if (matchedRecipe) {
          const cats = getRecipeCategoryRecords(
            matchedRecipe,
            recipeCategoriesById.value,
          );
          if (cats.some(cat => normalizeFilterText(cat.name).includes(query))) {
            return true;
          }
        }
        return false;
      });
    });

    const recentCookedHistoryEntries = computed(() =>
      cookingHistory.value
        .filter(entry => entry.completion_type === 'cooked')
        .slice(0, 5),
    );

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

    // Flexible Mahlzeitenstruktur & tagesweise Auslassungen
    const mealTypesAll = ref<MealTypeWithSlots[]>([]);
    const weeklyDaySkips = ref<MealDaySkipRecord[]>([]);
    const showMealConfigModal = ref(false);

    const activeMealTypes = computed(() =>
      mealTypesAll.value.filter(
        meal => meal.is_active && meal.archived_at === null,
      ),
    );

    const activeMealStructure = computed(() =>
      activeMealTypes.value
        .map(meal => ({
          ...meal,
          slots: meal.slots.filter(
            slot => slot.is_active && slot.archived_at === null,
          ),
        }))
        .filter(meal => meal.slots.length > 0),
    );

    // Shuffle-Vorschläge bleiben bis zur Übernahme ausschließlich im UI-Pop-up.
    const weeklyShuffleSessions = ref<
      Record<string, WeeklyShuffleSession>
    >({});
    const weeklyShuffleModalDate = ref<string | null>(null);
    const pendingShuffleOverwrite = ref<{
      planDate: string;
      proposal: FlexibleShuffleProposal<Recipe>;
      existingItems: { slotLabel: string; recipeName: string }[];
      hasCookedItems: boolean;
    } | null>(null);
    const weeklyShuffleBusy = ref(false);

    const SHUFFLE_SETTINGS_KEYS = {
      ignorePreferences: 'familienkochbuch.shuffle-ignore-preferences',
      excludeRecentlyCooked: 'familienkochbuch.shuffle-exclude-recently-cooked',
      recentlyCookedDays: 'familienkochbuch.shuffle-recently-cooked-days',
      memberIds: 'familienkochbuch.shuffle-member-ids',
    } as const;

    const readShuffleBooleanSetting = (key: string): boolean => {
      try {
        return window.localStorage.getItem(key) === 'true';
      } catch {
        return false;
      }
    };

    const readShuffleDaysSetting = (key: string): number => {
      const allowedPeriods = [3, 5, 7, 10, 14];
      try {
        const raw = window.localStorage.getItem(key);
        const parsed = raw ? Number(raw) : 7;
        return allowedPeriods.includes(parsed) ? parsed : 7;
      } catch {
        return 7;
      }
    };

    const readShuffleMemberIdsSetting = (key: string): string[] => {
      try {
        const raw = window.localStorage.getItem(key);
        if (raw === null) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return [...new Set(
          parsed.filter((id): id is string => typeof id === 'string' && id.trim().length > 0),
        )];
      } catch {
        return [];
      }
    };

    const excludeRecentlyCooked = ref(
      readShuffleBooleanSetting(SHUFFLE_SETTINGS_KEYS.excludeRecentlyCooked),
    );
    const recentlyCookedDays = ref(
      readShuffleDaysSetting(SHUFFLE_SETTINGS_KEYS.recentlyCookedDays),
    );
    const shuffleIgnoreFamilyPreferences = ref(
      readShuffleBooleanSetting(SHUFFLE_SETTINGS_KEYS.ignorePreferences),
    );
    const shuffleFamilyMemberIds = ref<string[]>(
      readShuffleMemberIdsSetting(SHUFFLE_SETTINGS_KEYS.memberIds),
    );

    const weeklyRecipeSelections = ref<Record<string, string>>({});
    const weeklyServingsDraft = ref<Record<string, number>>({});
    const weeklyExpandedSlots = ref<Record<string, boolean>>({});
    const weeklyRecipePicker = ref<{
      planDate: string;
      mealTypeId: string;
      mealSlotId: string;
      slotKey: string;
      recipeId: string | null;
    } | null>(null);
    const weeklyPickerSearch = ref('');
    const weeklyPickerCategoryFilter = ref<string>('slot');

    let weeklyTouchStartX: number | null = null;

    const selectedRecipePhotoPreview = ref<string | null>(null);

    // Temporärer UI-Zustand, keine Änderung an gespeicherten Rezeptdaten.
    const targetServingsInput = ref<string>('4');
    const servingsSaveBusy = ref(false);
    const servingsSaveError = ref<string | null>(null);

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
      id?: string;
      name: string;
      quantity: number | null;
      unit: string;
      pantry_item_id?: string | null;
      pantry_link_mode?: IngredientPantryLinkMode;
    }

    interface StepDraft {
      instruction: string;
    }

    interface RecipeDraft {
      name: string;
      description: string;
      category: string;
      category_ids?: string[];
      suitable_meal_type_ids: string[];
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

    const toRepositoryDraft = (form: RecipeDraft): RepositoryRecipeDraft => {
      const cleanCategoryIds = Array.from(
        new Set(
          (form.category_ids ?? [])
            .map(id => id.trim())
            .filter(Boolean),
        ),
      );
      const primaryCategory =
        cleanCategoryIds.length > 0
          ? recipeCategoriesById.value.get(cleanCategoryIds[0])
          : undefined;
      const categoryText =
        cleanCategoryIds.length > 0
          ? primaryCategory?.name ?? form.category
          : form.category;

      return {
        name: form.name.trim(),
        description: form.description,
        category: categoryText,
        category_id: cleanCategoryIds[0] ?? null,
        category_ids: cleanCategoryIds,
        suitable_meal_type_ids: [...(form.suitable_meal_type_ids ?? [])],
        default_servings: form.default_servings,
        preparation_minutes: form.preparation_minutes,
        cooking_minutes: form.cooking_minutes,
        ingredients: form.ingredients
          .filter(item => item.name.trim())
          .map(item => ({
            id: item.id,
            name: item.name.trim(),
            quantity: item.quantity,
            unit: item.unit.trim(),
            pantry_item_id: item.pantry_item_id ?? null,
            pantry_link_mode: item.pantry_link_mode ?? 'auto',
          })),
        steps: form.steps
          .map(item => item.instruction.trim())
          .filter(Boolean)
      };
    };

    const newRecipe = ref<RecipeDraft>({
      name: '',
      description: '',
      category: '',
      category_ids: [],
      suitable_meal_type_ids: [],
      default_servings: 4,
      preparation_minutes: 0,
      cooking_minutes: 0,
      ingredients: [{ name: '', quantity: null, unit: '', pantry_item_id: null, pantry_link_mode: 'auto' }],
      steps: [{ instruction: '' }]
    });

    // Einheitliche Normalisierung für die Text- und Zutatensuche.
    const normalizeFilterText = (value: string): string =>
      value.trim().toLocaleLowerCase('de-DE');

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
        (left, right) => left.localeCompare(right, 'de-DE')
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
      recipeOrCategory: Recipe | string | null | undefined
    ): string | null => {
      if (recipeOrCategory && typeof recipeOrCategory === 'object') {
        const records = getRecipeCategoryRecords(
          recipeOrCategory,
          recipeCategoriesById.value,
        );
        if (records.length > 0) {
          return records.map(cat => cat.name).join(', ');
        }
        const groupKey = getRecipeCategoryGroupKey(recipeOrCategory.category);
        if (groupKey === 'none') return null;
        return getRecipeCategoryDisplayLabel(recipeOrCategory.category);
      }
      const groupKey = getRecipeCategoryGroupKey(recipeOrCategory);
      if (groupKey === 'none') return null;
      return getRecipeCategoryDisplayLabel(recipeOrCategory);
    };

    const recipeCategorySearchTerms = (recipe: Recipe): string[] =>
      getRecipeCategoryRecords(recipe, recipeCategoriesById.value).map(
        cat => cat.name,
      );

    const filteredArchivedRecipes = computed(() => {
      const query = normalizeFilterText(searchQuery.value);
      const list = query
        ? archivedRecipes.value.filter(recipe => {
            const fields = [
              recipe.name,
              recipe.description ?? '',
              recipe.category ?? '',
              getRecipeCategoryDisplayLabel(recipe.category),
              ...recipeCategorySearchTerms(recipe),
            ];
            return fields.some(value =>
              normalizeFilterText(value).includes(query),
            );
          })
        : archivedRecipes.value;

      return [...list].sort((left, right) =>
        left.name.localeCompare(right.name, 'de-DE'),
      );
    });

    const familyMemberPreferenceRecipes = computed(() => {
      const query = normalizeFilterText(familyMemberPreferencesSearch.value);
      const filtered = query
        ? recipes.value.filter(recipe => {
            const fields = [
              recipe.name,
              recipe.category ?? '',
              getRecipeCategoryDisplayLabel(recipe.category),
              ...recipeCategorySearchTerms(recipe),
            ];
            return fields.some(value =>
              normalizeFilterText(value).includes(query),
            );
          })
        : recipes.value;

      return [...filtered].sort((left, right) =>
        left.name.localeCompare(right.name, 'de-DE'),
      );
    });

    const filteredRecipes = computed(() => {
      let result = recipes.value;

      // Favoriten bleiben ein echter Ein-/Ausschlussfilter.
      if (showFavoritesOnly.value) {
        result = result.filter(recipe => recipe.is_favorite);
      }

      // Die Kategorie bleibt ebenfalls ein echter Filter.
      if (selectedCategoryFilter.value) {
        result = result.filter(recipe =>
          recipeMatchesCategoryFilter(
            recipe,
            selectedCategoryFilter.value,
            recipeCategoriesById.value,
          ),
        );
      }

      // Optionale Mahlzeiteneignung.
      if (selectedMealTypeFilter.value) {
        result = result.filter(recipe =>
          isRecipeSuitableForMealType(recipe, selectedMealTypeFilter.value),
        );
      }

      // Freitextsuche durchsucht Name, Beschreibung, Kategorie und Zutaten.
      const query = normalizeFilterText(searchQuery.value);

      if (query) {
        result = result.filter(recipe => {
          const recipeFields = [
            recipe.name,
            recipe.description ?? '',
            recipe.category ?? '',
            getRecipeCategoryDisplayLabel(recipe.category),
            ...recipeCategorySearchTerms(recipe),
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
      const familySorted = sortRecipesByFamilyPreferences(
        ingredientSorted,
        selectedFamilyMemberIds.value,
        familyPreferenceRows.value
      );

      switch (recipeSortMode.value) {
        case 'category':
          return [...familySorted].sort(
            (left, right) =>
              getRecipePrimaryCategorySortLabel(
                left,
                recipeCategoriesById.value,
              ).localeCompare(
                getRecipePrimaryCategorySortLabel(
                  right,
                  recipeCategoriesById.value,
                ),
                'de-DE',
              ) || left.name.localeCompare(right.name, 'de-DE'),
          );
        case 'lastCooked':
          return sortRecipesByLastCooked(
            familySorted,
            latestCookedAtByRecipe.value,
          );
        case 'name':
          return [...familySorted].sort((left, right) =>
            left.name.localeCompare(right.name, 'de-DE'),
          );
        case 'favorites':
          return [...familySorted].sort(
            (left, right) =>
              Number(Boolean(right.is_favorite)) -
                Number(Boolean(left.is_favorite)) ||
              left.name.localeCompare(right.name, 'de-DE'),
          );
        default:
          return familySorted;
      }
    });

    const categoryFilterLabel = (key: string): string => {
      const cat = recipeCategoriesById.value.get(key);
      if (cat) {
        return cat.archived_at ? `${cat.name} (archiviert)` : cat.name;
      }
      const labels: Record<string, string> = {
        main: 'Hauptgericht',
        soups: 'Suppe / Vorspeise',
        sides: 'Beilage',
        none: 'Ohne Kategorie',
        other: 'Weitere Rezepte'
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
      selectedMealTypeFilter.value = '';
      selectedIngredientFilters.value = [];
      showFavoritesOnly.value = false;
      recipeSortMode.value = 'default';
      selectedFamilyMemberIds.value = [];
      familyPreferenceRows.value = [];
      familyFilterRequestId += 1;
      familyFilterLoading.value = false;
      familyFilterError.value = null;
    };

    const activeFilterCount = computed(() =>
      Number(Boolean(searchQuery.value.trim())) +
      Number(Boolean(selectedCategoryFilter.value)) +
      Number(Boolean(selectedMealTypeFilter.value)) +
      selectedIngredientFilters.value.length +
      Number(showFavoritesOnly.value) +
      selectedFamilyMemberIds.value.length
    );

    const hasActiveRecipeFilters = computed(
      () => activeFilterCount.value > 0
    );

    // Bei Zutaten-Auswahl, Familienfilter oder expliziter Sortierung gibt es eine gemeinsame Liste.
    // Ohne diese Filter bleibt die Kategorie-Gruppierung dynamisch erhalten.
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

      if (recipeSortMode.value !== 'default') {
        const sortTitles: Record<Exclude<RecipeSortMode, 'default'>, string> = {
          category: 'Nach Kategorie (A–Z)',
          lastCooked: 'Zuletzt gekocht',
          name: 'Alphabetisch (A–Z)',
          favorites: 'Favoriten zuerst',
        };
        return [{
          key: `sorted-${recipeSortMode.value}`,
          title: sortTitles[recipeSortMode.value],
          recipes: filteredRecipes.value,
        }];
      }

      if (recipeCategoryRecords.value.length > 0) {
        const grouped = new Map<string, Recipe[]>();
        const uncategorized: Recipe[] = [];
        const unmatchedOther: Recipe[] = [];

        for (const recipe of filteredRecipes.value) {
          const assignedIds = getRecipeAssignedCategoryIds(
            recipe,
            recipeCategoriesById.value,
          );
          const primaryId =
            selectedCategoryFilter.value &&
            assignedIds.includes(selectedCategoryFilter.value) &&
            recipeCategoriesById.value.has(selectedCategoryFilter.value)
              ? selectedCategoryFilter.value
              : assignedIds.find(id => recipeCategoriesById.value.has(id));

          if (primaryId) {
            const list = grouped.get(primaryId) ?? [];
            list.push(recipe);
            grouped.set(primaryId, list);
          } else if (getRecipeCategoryGroupKey(recipe.category) === 'other') {
            unmatchedOther.push(recipe);
          } else {
            uncategorized.push(recipe);
          }
        }

        const groups: { key: string; title: string; recipes: Recipe[] }[] = [];
        const sortedCats = [
          ...recipeCategoryRecords.value.filter(c => c.archived_at === null),
          ...recipeCategoryRecords.value.filter(c => c.archived_at !== null),
        ];
        for (const cat of sortedCats) {
          const list = grouped.get(cat.id);
          if (list && list.length > 0) {
            groups.push({
              key: cat.id,
              title: cat.archived_at ? `${cat.name} (archiviert)` : cat.name,
              recipes: list,
            });
          }
        }
        if (uncategorized.length > 0) {
          groups.push({
            key: 'none',
            title: 'Ohne Kategorie',
            recipes: uncategorized,
          });
        }
        if (unmatchedOther.length > 0) {
          groups.push({
            key: 'other',
            title: 'Weitere Rezepte',
            recipes: unmatchedOther,
          });
        }
        return groups;
      }

      const definitions = [
        { key: 'main', title: 'Hauptgerichte' },
        { key: 'soups', title: 'Suppen & Vorspeisen' },
        { key: 'sides', title: 'Beilagen' },
        { key: 'none', title: 'Ohne Kategorie' },
        { key: 'other', title: 'Weitere Rezepte' }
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

    const allKnownRecipes = computed(() =>
      [...recipes.value, ...archivedRecipes.value].sort((left, right) =>
        left.name.localeCompare(right.name, 'de-DE'),
      ),
    );

    const createDuplicateMatches = computed(() =>
      findSimilarRecipes(newRecipe.value.name, [
        ...recipes.value,
        ...archivedRecipes.value,
      ]),
    );

    const visibleWeeklyDays = computed(() => {
      const days = weeklyPlan.value?.days ?? [];
      if (days.length <= 3) return days;
      const start = Math.min(4, Math.max(0, weeklyWindowOffset.value));
      return days.slice(start, start + 3);
    });

    const selectedWeeklyDay = computed(() => {
      const days = visibleWeeklyDays.value;
      if (days.length === 0) return null;
      return (
        days.find(day => day.plan_date === selectedWeeklyDate.value) ??
        days[0] ??
        null
      );
    });

    const weeklyShuffleModalDay = computed(() => {
      const date = weeklyShuffleModalDate.value;
      if (!date || !weeklyPlan.value) return null;
      return weeklyPlan.value.days.find(day => day.plan_date === date) ?? null;
    });

    const weeklyShuffleModalSession = computed(() => {
      const date = weeklyShuffleModalDate.value;
      return date ? weeklyShuffleSessions.value[date] ?? null : null;
    });

    const weeklyShuffleWeekDays = computed(() =>
      (weeklyPlan.value?.days ?? []).filter(
        day =>
          canShufflePlanDate(day.plan_date) &&
          Boolean(weeklyShuffleSessions.value[day.plan_date]),
      ),
    );

    const todayWeeklyDay = computed(() => {
      const today = getCurrentLocalDateIso();

      return (weeklyPlan.value?.days ?? []).find(
        day => day.plan_date === today
      ) ?? null;
    });

    const isCurrentWeeklyWeek = computed(
      () => weeklyWeekStartDate.value === getCurrentMondayIso(),
    );

    const isTodayDate = (isoDate: string): boolean =>
      isoDate === getCurrentLocalDateIso();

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

    const isMealSkippedOnDate = (
      planDate: string,
      mealTypeId: string,
    ): boolean =>
      weeklyDaySkips.value.some(
        skip =>
          skip.plan_date === planDate &&
          skip.meal_type_id === mealTypeId &&
          skip.is_skipped,
      );

    const skippedMealIdsSetForDate = (planDate: string): Set<string> => {
      const set = new Set<string>();
      for (const skip of weeklyDaySkips.value) {
        if (skip.plan_date === planDate && skip.is_skipped) {
          set.add(skip.meal_type_id);
        }
      }
      return set;
    };

    const getActiveSlotsForDate = (
      planDate: string,
    ): Array<{ meal: MealTypeWithSlots; slot: MealSlotRecord }> => {
      const result: Array<{ meal: MealTypeWithSlots; slot: MealSlotRecord }> = [];
      for (const meal of activeMealStructure.value) {
        if (isMealSkippedOnDate(planDate, meal.id)) continue;
        for (const slot of meal.slots) {
          result.push({ meal, slot });
        }
      }
      return result;
    };

    const todayActiveMealStructure = computed(() => {
      const todayIso = getCurrentLocalDateIso();
      return activeMealStructure.value.filter(
        meal => !isMealSkippedOnDate(todayIso, meal.id),
      );
    });

    const todaySkippedMealTypes = computed(() => {
      const todayIso = getCurrentLocalDateIso();
      return activeMealStructure.value.filter(meal =>
        isMealSkippedOnDate(todayIso, meal.id),
      );
    });

    const getTodayDisplayedPlanItem = (mealSlotId: string): PlannedItem | null => {
      const day = todayWeeklyDay.value;
      return day ? getWeeklyDisplayedPlanItem(day, mealSlotId) : null;
    };

    const todayDisplayedEntries = computed(() => {
      const entries: Array<{
        meal: MealTypeWithSlots;
        slot: MealSlotRecord;
        item: PlannedItem;
      }> = [];
      for (const meal of todayActiveMealStructure.value) {
        for (const slot of meal.slots) {
          const item = getTodayDisplayedPlanItem(slot.id);
          if (item) {
            entries.push({ meal, slot, item });
          }
        }
      }
      return entries;
    });

    const hasTodayPlannedMeals = computed(
      () => todayDisplayedEntries.value.length > 0,
    );

    const homeSlotEmoji = (slot: MealSlotRecord): string => {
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
    };

    const favoriteRecipesCount = computed(
      () => recipes.value.filter(recipe => recipe.is_favorite).length,
    );

    const homeFeaturedRecipes = computed(() => {
      const favorites = recipes.value
        .filter(recipe => recipe.is_favorite)
        .sort((a, b) => a.name.localeCompare(b.name, 'de-DE'));

      if (favorites.length >= 6) {
        return favorites.slice(0, 6);
      }

      const favoriteIds = new Set(favorites.map(recipe => recipe.id));
      const others = recipes.value
        .filter(recipe => !favoriteIds.has(recipe.id))
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at));

      return [...favorites, ...others].slice(0, 6);
    });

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

    const weeklySlotKey = (date: string, mealSlotId: string): string =>
      `${date}_${mealSlotId}`;

    const getWeeklyPlanItem = (day: WeeklyPlanDay, mealSlotId: string): PlannedItem | null =>
      day.planned_items.find(
        item => item.meal_slot_id === mealSlotId && item.status === 'planned',
      ) ?? null;

    // Für die Anzeige auch gekochte Einträge berücksichtigen.
    // Ein neuer geplanter Eintrag hat Vorrang vor älteren gekochten Einträgen.
    const getWeeklyDisplayedPlanItem = (
      day: WeeklyPlanDay,
      mealSlotId: string,
    ): PlannedItem | null => {
      const plannedItem = getWeeklyPlanItem(day, mealSlotId);
      if (plannedItem) return plannedItem;

      return day.planned_items
        .filter(item => item.meal_slot_id === mealSlotId && item.status === 'cooked')
        .sort((left, right) =>
          right.updated_at.localeCompare(left.updated_at),
        )[0] ?? null;
    };

    const weeklyRecipeSelectionValue = (
      day: WeeklyPlanDay,
      mealSlotId: string,
    ): string => {
      const key = weeklySlotKey(day.plan_date, mealSlotId);
      return weeklyRecipeSelections.value[key] ??
        getWeeklyPlanItem(day, mealSlotId)?.recipe_id ??
        '';
    };

    const getDefaultRecipeServings = (recipe?: Recipe | null): number => {
      const portions = Number(recipe?.default_servings);
      if (Number.isFinite(portions) && portions >= 1) {
        return Math.min(100, Math.round(portions));
      }
      return 4;
    };

    const weeklyServingsValue = (
      day: WeeklyPlanDay,
      mealSlotId: string,
    ): number => {
      const key = weeklySlotKey(day.plan_date, mealSlotId);

      if (weeklyServingsDraft.value[key] !== undefined) {
        return weeklyServingsDraft.value[key];
      }

      const existing = getWeeklyPlanItem(day, mealSlotId);
      if (existing) return existing.servings;

      const selectedId = weeklyRecipeSelectionValue(day, mealSlotId);
      const selectedRecipe =
        recipes.value.find(item => item.id === selectedId) ?? null;

      return getDefaultRecipeServings(selectedRecipe);
    };

    const recipeNameForId = (recipeId: string): string =>
      recipes.value.find(recipe => recipe.id === recipeId)?.name ??
      archivedRecipes.value.find(recipe => recipe.id === recipeId)?.name ??
      'Rezept nicht gefunden';

    const hasPlannedWeeklyDay = (day: WeeklyPlanDay): boolean =>
      getActiveSlotsForDate(day.plan_date).some(
        ({ slot }) => getWeeklyDisplayedPlanItem(day, slot.id)?.status === 'planned',
      );

    const hasCookedWeeklyDay = (day: WeeklyPlanDay): boolean =>
      getActiveSlotsForDate(day.plan_date).some(
        ({ slot }) => getWeeklyDisplayedPlanItem(day, slot.id)?.status === 'cooked',
      );

    const countActivePlannedForDay = (day: WeeklyPlanDay): number => {
      const activeSlotIds = new Set(
        getActiveSlotsForDate(day.plan_date).map(({ slot }) => slot.id),
      );
      return day.planned_items.filter(
        item => item.status === 'planned' && activeSlotIds.has(item.meal_slot_id),
      ).length;
    };

    const weeklyDayStatusBadge = (day: WeeklyPlanDay): string => {
      const activeSlots = getActiveSlotsForDate(day.plan_date);
      if (activeSlots.length === 0) {
        return activeMealStructure.value.length > 0 ? 'Ausgelassen' : 'Keine Felder';
      }

      const displayedCount = activeSlots.filter(
        ({ slot }) => Boolean(getWeeklyDisplayedPlanItem(day, slot.id)),
      ).length;
      const cookedCount = activeSlots.filter(
        ({ slot }) => getWeeklyDisplayedPlanItem(day, slot.id)?.status === 'cooked',
      ).length;

      if (displayedCount === 0) return 'Noch offen';
      if (cookedCount === displayedCount) {
        return `✓ ${cookedCount}/${activeSlots.length} gekocht`;
      }
      return `${displayedCount}/${activeSlots.length} geplant`;
    };

    const findMealAndSlotById = (
      mealSlotId: string,
    ): { meal: MealTypeWithSlots; slot: MealSlotRecord } | null => {
      for (const meal of mealTypesAll.value) {
        const slot = meal.slots.find(s => s.id === mealSlotId);
        if (slot) return { meal, slot };
      }
      return null;
    };

    const weeklyPickerSlotLabel = computed(() => {
      const picker = weeklyRecipePicker.value;
      if (!picker) return 'Gericht';
      const found = findMealAndSlotById(picker.mealSlotId);
      if (!found) return resolveLegacySlotLabel(picker.slotKey);
      return activeMealStructure.value.length > 1
        ? `${found.meal.name} · ${found.slot.name}`
        : found.slot.name;
    });

    const weeklyPickerRecipes = computed(() => {
      const picker = weeklyRecipePicker.value;
      if (!picker) return [];
      const found = findMealAndSlotById(picker.mealSlotId);
      const filterMode = weeklyPickerCategoryFilter.value;

      let list = recipes.value.filter(recipe =>
        isRecipeSuitableForMealType(recipe, picker.mealTypeId),
      );

      if (filterMode === 'slot') {
        if (found?.slot) {
          list = list.filter(recipe =>
            recipeMatchesShuffleSlot(
              recipe,
              found.slot,
              recipeCategoriesById.value,
            ),
          );
        }
      } else if (filterMode === 'none') {
        list = list.filter(recipe =>
          recipeMatchesCategoryFilter(
            recipe,
            'none',
            recipeCategoriesById.value,
          ),
        );
      } else if (filterMode === 'other') {
        list = list.filter(
          recipe => getRecipeCategoryGroupKey(recipe.category) === 'other',
        );
      } else if (filterMode !== 'all') {
        list = list.filter(recipe =>
          recipeMatchesCategoryFilter(
            recipe,
            filterMode,
            recipeCategoriesById.value,
          ),
        );
      }

      const query = normalizeFilterText(weeklyPickerSearch.value);
      if (query) {
        list = list.filter(recipe => {
          const fields = [
            recipe.name,
            recipe.description ?? '',
            recipe.category ?? '',
            getRecipeCategoryDisplayLabel(recipe.category),
            ...recipeCategorySearchTerms(recipe),
          ];
          return fields.some(value =>
            normalizeFilterText(value).includes(query),
          );
        });
      }

      return [...list].sort((a, b) =>
        a.name.localeCompare(b.name, 'de-DE'),
      );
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

      return Math.min(100, Math.max(1, Math.round(value)));
    });

    const effectiveTargetServings = computed(() => {
      const raw = targetServingsInput.value.trim();
      const value = Number(raw);

      if (!raw || !Number.isFinite(value) || value < 1) {
        return originalServings.value;
      }

      return Math.min(100, Math.max(1, Math.round(value)));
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

    const clampServings = (value: number, fallback = 4): number => {
      if (!Number.isFinite(value)) return fallback;
      return Math.min(100, Math.max(1, Math.round(value)));
    };

    const setTargetServingsFromInput = (rawInput: string): void => {
      const raw = rawInput.trim();
      if (!raw) {
        targetServingsInput.value = '';
        return;
      }

      const value = Number(raw);
      if (!Number.isFinite(value)) return;
      targetServingsInput.value = String(clampServings(value, originalServings.value));
    };

    const stepTargetServings = (delta: number): void => {
      targetServingsInput.value = String(
        clampServings(effectiveTargetServings.value + delta, originalServings.value),
      );
    };

    const stepNewRecipeServings = (delta: number): void => {
      newRecipe.value.default_servings = clampServings(
        Number(newRecipe.value.default_servings || 4) + delta,
        4,
      );
    };

    const stepEditingRecipeServings = (delta: number): void => {
      if (!editingRecipe.value) return;
      editingRecipe.value.default_servings = clampServings(
        Number(editingRecipe.value.default_servings || 1) + delta,
        1,
      );
    };

    const resetTargetServings = (): void => {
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
          category_id: recipe.category_id ?? null,
          category_ids: [...(recipe.category_ids ?? [])],
          suitable_meal_type_ids: [...(recipe.suitable_meal_type_ids ?? [])],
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

    const refreshAllLatestCookedDates = async (): Promise<void> => {
      try {
        const ids = [
          ...recipes.value.map(recipe => recipe.id),
          ...archivedRecipes.value.map(recipe => recipe.id),
        ];
        if (ids.length === 0) {
          latestCookedAtByRecipe.value = new Map();
          return;
        }
        latestCookedAtByRecipe.value =
          await cookingHistoryRepository.getLatestCookedAtByRecipe(ids);
      } catch (err) {
        console.warn('Letzte Kochdaten konnten nicht geladen werden:', err);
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

        if (weeklyPlan.value) {
          void loadHydratedWeeklyRecipes(weeklyPlan.value);
        }

        void refreshAllLatestCookedDates();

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
    const openRecipe = async (
      recipe: Recipe,
      initialServings?: number,
      plannedContext?: { plannedItemId: string | null; mealLabel: string } | null,
    ) => {
      error.value = null;
      selectedRecipePreferencesError.value = null;
      detailExportNotice.value = null;
      detailExportError.value = null;
      showRecipeShareDialog.value = false;
      recipeSharePassword.value = '';
      recipeShareError.value = null;

      let resolvedPlannedContext = plannedContext ?? null;
      if (!resolvedPlannedContext && weeklyRecipePicker.value && weeklyPlan.value) {
        const picker = weeklyRecipePicker.value;
        const day = weeklyPlan.value.days.find(d => d.plan_date === picker.planDate);
        const existingItem = day ? getWeeklyPlanItem(day, picker.mealSlotId) : undefined;
        if (existingItem && existingItem.status === 'planned' && existingItem.recipe_id === recipe.id) {
          const foundMeal = findMealAndSlotById(existingItem.meal_slot_id);
          const mealLabel = foundMeal
            ? `${foundMeal.meal.name} · ${foundMeal.slot.name}`
            : resolveLegacySlotLabel(existingItem.slot);
          resolvedPlannedContext = {
            plannedItemId: existingItem.id,
            mealLabel,
          };
        }
      }
      selectedRecipePlannedContext.value = resolvedPlannedContext;

      try {
        const fullRecipe = await repository.getById(recipe.id);
        if (!fullRecipe) {
          error.value = 'Das Rezept wurde nicht gefunden.';
          return;
        }
        const baseServings = clampServings(
          Number(fullRecipe.default_servings) || 1,
          1,
        );
        const requestedServings =
          typeof initialServings === 'number' &&
          Number.isFinite(initialServings) &&
          initialServings >= 1
            ? clampServings(initialServings, baseServings)
            : baseServings;

        targetServingsInput.value = String(requestedServings);
        servingsSaveError.value = null;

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
          console.warn(
            'Letztes Kochdatum konnte nicht geladen werden:',
            historyError,
          );
        }

        try {
          if (familyMembers.value.length === 0) {
            familyMembers.value = await familyRepository.getAll();
          }

          const savedPreferences =
            await familyRepository.getPreferencesForRecipe(fullRecipe.id);
          const preferenceMap: Record<string, RecipePreferenceChoice> = {};

          for (const row of savedPreferences) {
            preferenceMap[row.member_id] = row.preference;
          }

          selectedRecipePreferences.value = preferenceMap;
        } catch (prefErr) {
          selectedRecipePreferences.value = {};
          selectedRecipePreferencesError.value =
            'Familienvorlieben konnten nicht geladen werden: ' +
            (prefErr instanceof Error ? prefErr.message : String(prefErr));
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
      selectedRecipePlannedContext.value = null;
      selectedRecipePreferences.value = {};
      selectedRecipePreferencesError.value = null;
      detailExportNotice.value = null;
      detailExportError.value = null;
      showRecipeShareDialog.value = false;
      recipeSharePassword.value = '';
      recipeShareError.value = null;
      photoError.value = null;
    };

    const loadActiveNotesForPrint = async (recipeId: string): Promise<PdfNextTimeNoteItem[]> => {
      try {
        const notesRepo = new RecipeNextTimeNotesRepository();
        const active = await notesRepo.listByRecipe(recipeId, { includeArchived: false });
        const memberNames = new Map(familyMembers.value.map(m => [m.id, m.name]));
        return active.map(n => ({
          label:
            n.scope === 'family'
              ? 'Familie'
              : n.member_id
                ? memberNames.get(n.member_id) || 'Persönlich'
                : 'Persönlich',
          text: n.note_text,
        }));
      } catch {
        return [];
      }
    };

    const largePrintScaledIngredients = computed(() =>
      scaledIngredients.value.map((ing, idx) => ({
        key: ing.id || String(idx),
        amountText: [ing.displayQuantity, ing.unit?.trim()].filter(Boolean).join(' '),
        name: ing.name,
      })),
    );

    const openLargePrintRecipeView = async (): Promise<void> => {
      if (!selectedRecipe.value) return;
      selectedRecipeNextTimeNotesForPrint.value = await loadActiveNotesForPrint(
        selectedRecipe.value.id,
      );
      showLargePrintRecipe.value = true;
    };

    const exportSelectedRecipePdf = async (largePrint = false): Promise<void> => {
      const recipe = selectedRecipe.value;
      if (!recipe || pdfExportBusy.value) return;

      pdfExportBusy.value = true;
      detailExportNotice.value = null;
      detailExportError.value = null;

      try {
        const nextTimeNotes = await loadActiveNotesForPrint(recipe.id);
        const pdfBytes = await generateRecipePdf(recipe, {
          servings: effectiveTargetServings.value,
          categoryLabel: categoryLabelForCard(recipe),
          photoDataUrl: selectedRecipePhotoPreview.value,
          nextTimeNotes,
          largePrint,
        });
        const suffix = largePrint ? '-grossdruck.pdf' : '.pdf';
        const filename = sanitizeExportFilename(recipe.name, suffix);
        const result = await exportBinaryFileOffline(
          pdfBytes,
          filename,
          'application/pdf',
        );
        detailExportNotice.value = result.locationLabel
          ? `PDF gespeichert (${result.locationLabel}).`
          : `PDF „${filename}“ wurde exportiert.`;
      } catch (err) {
        detailExportError.value =
          'PDF-Export fehlgeschlagen: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        pdfExportBusy.value = false;
      }
    };

    const handleShareRecipeText = async (): Promise<void> => {
      const recipe = selectedRecipe.value;
      if (!recipe || recipeShareBusy.value) return;
      recipeShareBusy.value = true;
      recipeShareError.value = null;
      try {
        const nextTimeNotes = await loadActiveNotesForPrint(recipe.id);
        const text = formatRecipeAsText(recipe, {
          servings: effectiveTargetServings.value,
          categoryLabel: categoryLabelForCard(recipe),
          nextTimeNotes,
        });
        const result = await shareTextLocally(recipe.name, text);
        detailExportNotice.value = result.message;
        showRecipeShareDialog.value = false;
      } catch (err) {
        recipeShareError.value =
          'Teilen fehlgeschlagen: ' + (err instanceof Error ? err.message : String(err));
      } finally {
        recipeShareBusy.value = false;
      }
    };

    const handleShareRecipePdf = async (): Promise<void> => {
      const recipe = selectedRecipe.value;
      if (!recipe || recipeShareBusy.value) return;
      recipeShareBusy.value = true;
      recipeShareError.value = null;
      try {
        const nextTimeNotes = await loadActiveNotesForPrint(recipe.id);
        const pdfBytes = await generateRecipePdf(recipe, {
          servings: effectiveTargetServings.value,
          categoryLabel: categoryLabelForCard(recipe),
          photoDataUrl: selectedRecipePhotoPreview.value,
          nextTimeNotes,
        });
        const filename = sanitizeExportFilename(recipe.name, '.pdf');
        const result = await shareBinaryFileLocally({
          title: recipe.name,
          filename,
          mimeType: 'application/pdf',
          bytes: pdfBytes,
        });
        detailExportNotice.value = result.message;
        showRecipeShareDialog.value = false;
      } catch (err) {
        recipeShareError.value =
          'PDF-Teilen fehlgeschlagen: ' + (err instanceof Error ? err.message : String(err));
      } finally {
        recipeShareBusy.value = false;
      }
    };

    const handleShareRecipeCard = async (): Promise<void> => {
      const recipe = selectedRecipe.value;
      if (!recipe || recipeShareBusy.value) return;
      recipeShareBusy.value = true;
      recipeShareError.value = null;
      try {
        const pngBytes = await generateRecipeShareCardPng(recipe, {
          servings: effectiveTargetServings.value,
          categoryLabel: categoryLabelForCard(recipe),
          photoDataUrl: selectedRecipePhotoPreview.value,
        });
        const filename = sanitizeExportFilename(recipe.name, '-karte.png');
        const result = await shareBinaryFileLocally({
          title: recipe.name,
          text: `${recipe.name} (${effectiveTargetServings.value} Portionen)`,
          filename,
          mimeType: 'image/png',
          bytes: pngBytes,
        });
        detailExportNotice.value = result.message;
        showRecipeShareDialog.value = false;
      } catch (err) {
        recipeShareError.value =
          'Bildkarten-Teilen fehlgeschlagen: ' + (err instanceof Error ? err.message : String(err));
      } finally {
        recipeShareBusy.value = false;
      }
    };

    const buildCurrentWeeklyPlanPdf = async (opts: {
      includeMissingIngredients: boolean;
      includeShoppingList: boolean;
      largePrint: boolean;
    }): Promise<{ bytes: Uint8Array; filename: string } | null> => {
      if (!weeklyPlan.value) return null;
      const byId = new Map<string, Recipe>(recipes.value.map(r => [r.id, r]));
      const calendarWeekNumeric = Number.parseInt(weeklyCalendarWeekNumber.value, 10) || 1;
      const bytes = await generateWeeklyPlanPdf({
        weeklyPlan: weeklyPlan.value,
        weekRangeLabel: weeklyRangeLabel.value,
        calendarWeekNumber: calendarWeekNumeric,
        mealTypes: mealTypesAll.value,
        recipesById: byId,
        missingIngredients: weeklyPantryCheck.value?.missingItems ?? [],
        shoppingItems: openShoppingItems.value,
        includeMissingIngredients: opts.includeMissingIngredients,
        includeShoppingList: opts.includeShoppingList,
        largePrint: opts.largePrint,
      });
      const filename = sanitizeExportFilename(
        `wochenplan-kw${calendarWeekNumeric}${opts.largePrint ? '-grossdruck' : ''}`,
        '.pdf',
      );
      return { bytes, filename };
    };

    const handleExportWeeklyPlanPdf = async (opts: {
      includeMissingIngredients: boolean;
      includeShoppingList: boolean;
      largePrint: boolean;
    }): Promise<void> => {
      try {
        const built = await buildCurrentWeeklyPlanPdf(opts);
        if (!built) return;
        const result = await exportBinaryFileOffline(
          built.bytes,
          built.filename,
          'application/pdf',
        );
        weeklySuccess.value = result.locationLabel
          ? `Wochenplan-PDF gespeichert (${result.locationLabel}).`
          : `Wochenplan-PDF „${built.filename}“ wurde exportiert.`;
      } catch (err) {
        weeklyError.value =
          'Wochenplan-PDF fehlgeschlagen: ' +
          (err instanceof Error ? err.message : String(err));
      }
    };

    const handleShareWeeklyPlanPdf = async (opts: {
      includeMissingIngredients: boolean;
      includeShoppingList: boolean;
      largePrint: boolean;
    }): Promise<void> => {
      try {
        const built = await buildCurrentWeeklyPlanPdf(opts);
        if (!built) return;
        const result = await shareBinaryFileLocally({
          title: `Wochenplan KW ${weeklyCalendarWeekNumber.value}`,
          filename: built.filename,
          mimeType: 'application/pdf',
          bytes: built.bytes,
        });
        weeklySuccess.value = result.message;
      } catch (err) {
        weeklyError.value =
          'Wochenplan-Teilen fehlgeschlagen: ' +
          (err instanceof Error ? err.message : String(err));
      }
    };

    const openRecipeShareDialog = (): void => {
      detailExportNotice.value = null;
      detailExportError.value = null;
      recipeShareError.value = null;
      recipeSharePassword.value = '';
      recipeShareIncludePreferences.value = true;
      showRecipeShareDialog.value = true;
    };

    const closeRecipeShareDialog = (): void => {
      if (recipeShareBusy.value) return;
      showRecipeShareDialog.value = false;
      recipeSharePassword.value = '';
      recipeShareError.value = null;
    };

    const exportSelectedRecipeKochbuch = async (): Promise<void> => {
      const recipe = selectedRecipe.value;
      if (!recipe || recipeShareBusy.value) return;

      recipeShareBusy.value = true;
      recipeShareError.value = null;
      detailExportNotice.value = null;
      detailExportError.value = null;

      try {
        const { bytes: archiveBytes } = await backupService.exportRecipes(
          [recipe.id],
          recipeSharePassword.value,
          { includePreferences: recipeShareIncludePreferences.value },
        );
        const filename = sanitizeExportFilename(recipe.name, '.kochbuch');
        const result = await exportBinaryFileOffline(
          archiveBytes,
          filename,
          'application/octet-stream',
        );
        showRecipeShareDialog.value = false;
        recipeSharePassword.value = '';
        detailExportNotice.value = result.locationLabel
          ? `Rezeptdatei gespeichert (${result.locationLabel}).`
          : `Rezeptdatei „${filename}“ wurde erstellt.`;
      } catch (err) {
        recipeShareError.value =
          'Export fehlgeschlagen: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        recipeShareBusy.value = false;
      }
    };

    // Toggle favorite
    const toggleFavorite = async (id: string) => {
      if (favoriteBusyId.value) return;

      const currentRecipe =
        selectedRecipe.value?.id === id
          ? selectedRecipe.value
          : recipes.value.find(r => r.id === id) ??
            archivedRecipes.value.find(r => r.id === id);

      if (!currentRecipe) return;

      const nextFavorite = !currentRecipe.is_favorite;
      favoriteBusyId.value = id;

      try {
        await repository.setFavorite(id, nextFavorite);

        if (selectedRecipe.value?.id === id) {
          selectedRecipe.value = {
            ...selectedRecipe.value,
            is_favorite: nextFavorite,
          };
        }

        recipes.value = recipes.value.map(r =>
          r.id === id ? { ...r, is_favorite: nextFavorite } : r,
        );
        archivedRecipes.value = archivedRecipes.value.map(r =>
          r.id === id ? { ...r, is_favorite: nextFavorite } : r,
        );

        await loadRecipes();
      } catch (err: any) {
        error.value = 'Fehler beim Ändern des Favoritenstatus: ' + err.message;
      } finally {
        favoriteBusyId.value = null;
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

      const targetName = recipeNameForId(id);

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

        lastArchiveAction.value = {
          type: 'archived',
          recipeId: id,
          recipeName: targetName,
        };
        archiveNotice.value = `„${targetName}“ wurde ins Archiv verschoben.`;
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
      newRecipePreferenceValues.value = {};

      if (familyMembers.value.length === 0) {
        void loadFamilyMembers();
      }
      void loadPantryCatalog();

      newRecipe.value = {
        name: '',
        description: '',
        category: '',
        category_ids: [],
        suitable_meal_type_ids: [],
        default_servings: 4,
        preparation_minutes: 0,
        cooking_minutes: 0,
        ingredients: [{ name: '', quantity: null, unit: '', pantry_item_id: null, pantry_link_mode: 'auto' }],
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
        category_ids: [],
        suitable_meal_type_ids: [],
        default_servings: 4,
        preparation_minutes: 0,
        cooking_minutes: 0,
        ingredients: [{ name: '', quantity: null, unit: '', pantry_item_id: null, pantry_link_mode: 'auto' }],
        steps: [{ instruction: '' }]
      };
    };

    const openSimilarRecipeFromCreate = async (
      recipeId: string,
    ): Promise<void> => {
      if (createRecipeBusy.value || photoBusy.value) return;

      const match =
        recipes.value.find(item => item.id === recipeId) ??
        archivedRecipes.value.find(item => item.id === recipeId);
      if (!match) return;

      await cancelCreate();
      await openRecipe(match);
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
        unit: '',
        pantry_item_id: null,
        pantry_link_mode: 'auto',
      });
    };

    const removeIngredient = (index: number) => {
      const items = activeForm().ingredients;
      if (items.length > 1) {
        items.splice(index, 1);
      }
    };

    const applyQuickIngredients = (
      applyMode: 'append' | 'replace',
      parsedIngredients: FormIngredientDraft[],
    ): void => {
      if (parsedIngredients.length === 0) return;

      const form = activeForm();
      const copied = parsedIngredients.map(item => ({
        name: item.name,
        quantity: item.quantity,
        unit: item.unit,
        pantry_item_id: item.pantry_item_id ?? null,
        pantry_link_mode: item.pantry_link_mode ?? ('auto' as const),
      }));

      if (applyMode === 'replace') {
        form.ingredients = copied;
        return;
      }

      const nonEmptyExisting = form.ingredients.filter(
        ing =>
          ing.name.trim().length > 0 ||
          ing.unit.trim().length > 0 ||
          ing.quantity !== null,
      );
      form.ingredients = [...nonEmptyExisting, ...copied];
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

    const toggleSuitableMealTypeIds = (
      currentIds: readonly string[],
      mealTypeId: string,
    ): string[] =>
      currentIds.includes(mealTypeId)
        ? currentIds.filter(id => id !== mealTypeId)
        : [...currentIds, mealTypeId];

    const toggleNewRecipeSuitableMealType = (mealTypeId: string): void => {
      newRecipe.value.suitable_meal_type_ids = toggleSuitableMealTypeIds(
        newRecipe.value.suitable_meal_type_ids,
        mealTypeId,
      );
    };

    const toggleEditingRecipeSuitableMealType = (mealTypeId: string): void => {
      if (!editingRecipe.value) return;
      editingRecipe.value.suitable_meal_type_ids = toggleSuitableMealTypeIds(
        editingRecipe.value.suitable_meal_type_ids,
        mealTypeId,
      );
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
      if (photoBusy.value || createRecipeBusy.value) return;

      createRecipeBusy.value = true;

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
      } finally {
        createRecipeBusy.value = false;
      }
    };

    // Cancel edit
    const cancelEdit = async () => {
      if (photoBusy.value || editRecipeBusy.value) return;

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
      if (!editingRecipe.value || photoBusy.value || editRecipeBusy.value) return;

      const id = editingRecipe.value.id;
      const photoChange = editingPhotoChanged.value
        ? editingPhotoAsset.value
        : undefined;

      editRecipeBusy.value = true;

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
            clampServings(refreshed.default_servings || 1, 1)
          );
          selectedRecipePreferences.value = {
            ...editingRecipePreferenceValues.value,
          };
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

        editRecipeBusy.value = false;
        await cancelEdit();
        await loadRecipes();
        void syncMealRemindersFromDatabase();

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
      } finally {
        editRecipeBusy.value = false;
      }
    };

    // Open edit form
    const openEditForm = async (recipe: Recipe) => {
      editingPhotoAsset.value = null;
      editingPhotoPreview.value = null;
      editingPhotoChanged.value = false;
      photoError.value = null;
      void loadPantryCatalog();

      editingRecipe.value = {
        ...recipe,
        category_ids: getRecipeAssignedCategoryIds(
          recipe,
          recipeCategoriesById.value,
        ),
        suitable_meal_type_ids: [...(recipe.suitable_meal_type_ids ?? [])],
        ingredients: recipe.ingredients.map(i => ({
          id: i.id,
          name: i.name,
          quantity: i.quantity,
          unit: i.unit,
          pantry_item_id: i.pantry_item_id ?? null,
          pantry_link_mode: i.pantry_link_mode ?? 'auto',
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
        shuffleFamilyMemberIds.value =
          shuffleFamilyMemberIds.value.filter(id => existingIds.has(id));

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
      expandedFamilyMemberPreferencesId.value = null;
      familyMemberPreferencesSearch.value = '';
      void loadFamilyMembers();
    };

    const toggleFamilyMemberPreferencesPanel = async (
      memberId: string,
    ): Promise<void> => {
      if (expandedFamilyMemberPreferencesId.value === memberId) {
        expandedFamilyMemberPreferencesId.value = null;
        return;
      }

      expandedFamilyMemberPreferencesId.value = memberId;
      familyMemberPreferencesSearch.value = '';
      familyError.value = null;

      if (familyMemberPreferencesByMember.value[memberId]) {
        return;
      }

      familyMemberPreferencesLoadingId.value = memberId;

      try {
        const rows = await familyRepository.getPreferencesForMember(memberId);
        const map: Record<string, RecipePreferenceChoice> = {};
        for (const row of rows) {
          map[row.recipe_id] = row.preference;
        }

        familyMemberPreferencesByMember.value = {
          ...familyMemberPreferencesByMember.value,
          [memberId]: map,
        };
      } catch (err) {
        familyError.value =
          'Vorlieben konnten nicht geladen werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        familyMemberPreferencesLoadingId.value = null;
      }
    };

    const setFamilyMemberRecipePreference = async (
      memberId: string,
      recipeId: string,
      preference: RecipePreferenceChoice,
    ): Promise<void> => {
      const busyKey = `${memberId}_${recipeId}`;
      if (familyMemberPreferencesBusyKey.value) return;

      familyMemberPreferencesBusyKey.value = busyKey;
      familyError.value = null;

      try {
        await familyRepository.setPreference(memberId, recipeId, preference);

        const currentMemberMap = {
          ...(familyMemberPreferencesByMember.value[memberId] ?? {}),
        };

        if (preference === null) {
          delete currentMemberMap[recipeId];
        } else {
          currentMemberMap[recipeId] = preference;
        }

        familyMemberPreferencesByMember.value = {
          ...familyMemberPreferencesByMember.value,
          [memberId]: currentMemberMap,
        };

        if (selectedRecipe.value?.id === recipeId) {
          selectedRecipePreferences.value = {
            ...selectedRecipePreferences.value,
            [memberId]: preference,
          };
        }

        if (selectedFamilyMemberIds.value.includes(memberId)) {
          await loadFamilyFilterPreferences();
        }
      } catch (err) {
        familyError.value =
          'Vorliebe konnte nicht gespeichert werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        familyMemberPreferencesBusyKey.value = null;
      }
    };

    const setSelectedRecipePreference = async (
      memberId: string,
      preference: RecipePreferenceChoice,
    ): Promise<void> => {
      const recipe = selectedRecipe.value;
      if (!recipe || selectedRecipePreferencesBusy.value) return;

      selectedRecipePreferencesBusy.value = true;
      selectedRecipePreferencesError.value = null;

      try {
        await familyRepository.setPreference(memberId, recipe.id, preference);

        selectedRecipePreferences.value = {
          ...selectedRecipePreferences.value,
          [memberId]: preference,
        };

        if (familyMemberPreferencesByMember.value[memberId]) {
          const memberMap = {
            ...familyMemberPreferencesByMember.value[memberId],
          };
          if (preference === null) {
            delete memberMap[recipe.id];
          } else {
            memberMap[recipe.id] = preference;
          }
          familyMemberPreferencesByMember.value = {
            ...familyMemberPreferencesByMember.value,
            [memberId]: memberMap,
          };
        }

        if (selectedFamilyMemberIds.value.includes(memberId)) {
          await loadFamilyFilterPreferences();
        }
      } catch (err) {
        selectedRecipePreferencesError.value =
          'Vorliebe konnte nicht gespeichert werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        selectedRecipePreferencesBusy.value = false;
      }
    };

    const familyMemberPreferenceCounts = (
      memberId: string,
    ): { likes: number; dislikes: number } | null => {
      const map = familyMemberPreferencesByMember.value[memberId];
      if (!map) return null;

      let likes = 0;
      let dislikes = 0;
      for (const value of Object.values(map)) {
        if (value === 'likes') likes += 1;
        else if (value === 'dislikes') dislikes += 1;
      }
      return { likes, dislikes };
    };

    const toggleArchivedRecipesView = (show?: boolean): void => {
      showArchivedRecipes.value =
        typeof show === 'boolean' ? show : !showArchivedRecipes.value;
      archiveRestoreConfirmId.value = null;
      if (showArchivedRecipes.value) {
        showFilterPanel.value = false;
      }
    };

    const requestRestoreArchivedRecipe = (recipeId: string): void => {
      archiveRestoreConfirmId.value = recipeId;
    };

    const cancelRestoreArchivedRecipe = (): void => {
      archiveRestoreConfirmId.value = null;
    };

    const restoreArchivedRecipe = async (recipe: Recipe): Promise<void> => {
      if (archiveRestoreBusyId.value) return;

      archiveRestoreBusyId.value = recipe.id;
      error.value = null;

      try {
        await repository.unarchive(recipe.id);
        archiveRestoreConfirmId.value = null;

        if (selectedRecipe.value?.id === recipe.id) {
          selectedRecipe.value = {
            ...selectedRecipe.value,
            archived_at: null,
          };
        }

        await loadRecipes();

        lastArchiveAction.value = {
          type: 'restored',
          recipeId: recipe.id,
          recipeName: recipe.name,
        };
        archiveNotice.value =
          `„${recipe.name}“ wurde in die aktive Rezeptsammlung wiederhergestellt.`;
      } catch (err) {
        error.value =
          'Das Rezept konnte nicht wiederhergestellt werden: ' +
          getPhotoErrorMessage(err);
      } finally {
        archiveRestoreBusyId.value = null;
      }
    };

    const undoLastArchiveAction = async (): Promise<void> => {
      const action = lastArchiveAction.value;
      if (!action || archiveRestoreBusyId.value) return;

      archiveRestoreBusyId.value = action.recipeId;
      error.value = null;

      try {
        if (action.type === 'archived') {
          await repository.unarchive(action.recipeId);
          archiveNotice.value =
            `„${action.recipeName}“ wurde wiederhergestellt.`;
        } else {
          await repository.archive(action.recipeId);
          if (selectedRecipe.value?.id === action.recipeId) {
            closeDetail();
          }
          archiveNotice.value =
            `„${action.recipeName}“ wurde wieder archiviert.`;
        }
        lastArchiveAction.value = null;
        await loadRecipes();
      } catch (err) {
        error.value =
          'Aktion konnte nicht rückgängig gemacht werden: ' +
          getPhotoErrorMessage(err);
      } finally {
        archiveRestoreBusyId.value = null;
      }
    };

    const dismissArchiveNotice = (): void => {
      archiveNotice.value = null;
      lastArchiveAction.value = null;
    };

    const captureSharedPhoto = (): Promise<StoredMediaAsset | null> =>
      photoService.capturePhoto();

    const selectSharedPhoto = (): Promise<StoredMediaAsset | null> =>
      photoService.selectPhoto();

    const loadSharedPhotoDataUrl = (mediaId: string): Promise<string> =>
      photoService.loadPhotoAsDataUrl(mediaId);

    const openRecipeView = (): void => {
      currentView.value = 'recipes';
      familyError.value = null;
      familySuccess.value = null;
      familyMemberToDelete.value = null;
      editingFamilyMemberId.value = null;
      archiveRestoreConfirmId.value = null;
    };

    const openFavoriteRecipesView = (): void => {
      showFavoritesOnly.value = true;
      openRecipeView();
    };

    const openPantryView = (): void => {
      currentView.value = 'pantry';
      familyError.value = null;
      familySuccess.value = null;
      archiveRestoreConfirmId.value = null;
    };

    const refreshShoppingCount = async (): Promise<void> => {
      try {
        const items = await shoppingRepository.listItems({ includeArchived: false });
        const openItems = items.filter(item => item.status === 'open');
        openShoppingItems.value = openItems;
        openShoppingCount.value = openItems.length;
      } catch {
        // DB evtl. noch nicht bereit
      }
    };

    const openShoppingView = (): void => {
      currentView.value = 'shopping';
      familyError.value = null;
      familySuccess.value = null;
      archiveRestoreConfirmId.value = null;
      void refreshShoppingCount();
      void shoppingViewRef.value?.refreshData();
    };

    const openRecipeShoppingPreview = (recipe: Recipe): void => {
      shoppingPreviewContext.value = {
        mode: 'recipe',
        recipe,
        initialServings: effectiveTargetServings.value || recipe.default_servings || 4,
        initialScopeDate: null,
      };
    };

    const openWeeklyShoppingPreview = (): void => {
      shoppingPreviewContext.value = {
        mode: 'weekly',
        recipe: null,
        initialServings: 4,
        initialScopeDate: null,
      };
    };

    const openTodayShoppingPreview = (): void => {
      shoppingPreviewContext.value = {
        mode: 'weekly',
        recipe: null,
        initialServings: 4,
        initialScopeDate: getCurrentLocalDateIso(),
      };
    };

    const closeShoppingPreview = (): void => {
      shoppingPreviewContext.value = null;
    };

    const handleShoppingPreviewApplied = async (summary: {
      addedCount: number;
      updatedCount: number;
    }): Promise<void> => {
      const mode = shoppingPreviewContext.value?.mode;
      shoppingPreviewContext.value = null;
      await refreshShoppingCount();
      await shoppingViewRef.value?.refreshData();

      const parts: string[] = [];
      if (summary.addedCount > 0) {
        parts.push(
          summary.addedCount === 1
            ? '1 Artikel neu auf die Einkaufsliste gesetzt'
            : `${summary.addedCount} Artikel neu auf die Einkaufsliste gesetzt`,
        );
      }
      if (summary.updatedCount > 0) {
        parts.push(
          summary.updatedCount === 1
            ? '1 offenen Artikel aktualisiert'
            : `${summary.updatedCount} offene Artikel aktualisiert`,
        );
      }
      const message =
        parts.length > 0
          ? `${parts.join(' · ')}.`
          : 'Keine Änderungen an der Einkaufsliste vorgenommen.';

      if (mode === 'recipe') {
        detailExportNotice.value = message;
      } else if (mode === 'weekly') {
        weeklySuccess.value = message;
      }
    };

    const openMoreView = (): void => {
      currentView.value = 'more';
      familyError.value = null;
      familySuccess.value = null;
      archiveRestoreConfirmId.value = null;
      void loadCookingHistory();
      if (familyMembers.value.length === 0) {
        void loadFamilyMembers();
      }
    };

    const openBackupView = (): void => {
      currentView.value = 'backup';
    };

    const loadPantryCatalog = async (): Promise<void> => {
      try {
        const [items, locs] = await Promise.all([
          pantryRepository.getAllItems(),
          pantryRepository.getAllLocations(),
        ]);
        pantryCatalog.value = items;
        storageLocationsCatalog.value = locs;
      } catch {
        // DB evtl. noch nicht bereit
      }
    };

    const loadPantryCookingSettings = async (): Promise<void> => {
      try {
        pantryCookingSettings.value =
          await cookingConsumptionService.getSettings();
      } catch {
        // Fallback beibehalten
      }
    };

    const updatePantryCookingSettings = async (
      next: PantryCookingDeductionSettings,
    ): Promise<void> => {
      pantryCookingSettings.value =
        await cookingConsumptionService.saveSettings(next);
    };

    const confirmEnablePantryCooking = async (): Promise<void> => {
      pantryCookingSettings.value =
        await cookingConsumptionService.confirmAndEnable();
    };

    const openDisplaySettingsView = (): void => {
      currentView.value = 'settings';
      void loadPantryCookingSettings();
    };

    const openDevicesView = (): void => {
      currentView.value = 'devices';
      void syncEngine
        .getStatusSnapshot()
        .then(status => {
          syncStatus.value = status;
        })
        .catch(() => {});
    };

    const loadVoiceSettings = async (): Promise<void> => {
      voiceSettings.value = await localVoiceService.loadSettings();
      void localVoiceService.bootstrapLocalLlm().catch(() => {});
    };

    const saveVoiceSettings = async (next: LocalVoiceSettings): Promise<void> => {
      voiceSettings.value = await localVoiceService.saveSettings(next);
    };

    const openVoiceSettingsView = (): void => {
      currentView.value = 'voice';
      void loadVoiceSettings();
    };

    const openVoiceAssistantModal = (): void => {
      void loadPantryCatalog();
      showVoiceAssistantModal.value = true;
    };

    const handleVoicePantryUpdated = async (): Promise<void> => {
      await loadPantryCatalog();
      await pantryViewRef.value?.refreshData();
    };

    const handleVoiceShoppingUpdated = async (): Promise<void> => {
      await refreshShoppingCount();
      await shoppingViewRef.value?.refreshData();
    };

    const handleVoiceTimerStarted = (): void => {
      timerRefreshToken.value += 1;
      void refreshTimerSummary();
    };

    const applyWeeklySuggestionsFromVoice = async (
      suggestions: WeeklyPlanSuggestionItem[],
    ): Promise<void> => {
      showVoiceAssistantModal.value = false;
      if (suggestions.length === 0) return;

      let addedCount = 0;
      let skippedCount = 0;
      let firstDateIso = suggestions[0].dateIso;

      try {
        for (const item of suggestions) {
          const d = parseLocalIsoDate(item.dateIso);
          d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
          const mondayIso = formatLocalIsoDate(d);
          const planId = await weeklyRepository.getOrCreateWeek(mondayIso);
          const plan = await weeklyRepository.getWeek(mondayIso);
          const day = plan?.days.find(entry => entry.plan_date === item.dateIso);
          const hasMainMeal = Boolean(
            day?.planned_items.some(
              planned => planned.slot === 'main' && planned.status === 'planned',
            ),
          );
          if (hasMainMeal) {
            skippedCount += 1;
            continue;
          }
          const recipe = recipes.value.find(r => r.id === item.recipeId);
          await weeklyRepository.savePlannedItem(
            planId,
            item.dateIso,
            'main',
            item.recipeId,
            recipe?.default_servings || 4,
          );
          addedCount += 1;
        }

        const firstDate = parseLocalIsoDate(firstDateIso);
        firstDate.setDate(firstDate.getDate() - ((firstDate.getDay() + 6) % 7));
        weeklyWeekStartDate.value = formatLocalIsoDate(firstDate);
        currentView.value = 'weekly';
        await loadWeeklyPlan(firstDateIso);

        if (skippedCount > 0) {
          weeklySuccess.value =
            `${addedCount} Vorschlag/Vorschläge eingeplant. ` +
            `${skippedCount} Tag(e) wurden nicht überschrieben, da bereits ein Hauptgericht geplant war.`;
        } else {
          weeklySuccess.value = `${addedCount} Vorschlag/Vorschläge im Wochenplan übernommen.`;
        }
      } catch (err) {
        currentView.value = 'weekly';
        weeklyError.value =
          'Vorschläge konnten nicht eingeplant werden: ' +
          (err instanceof Error ? err.message : String(err));
      }
    };

    const openRecipeDraftFromVoice = (draft: VoiceRecipeDraftProposal): void => {
      showVoiceAssistantModal.value = false;
      openCreateForm();
      newRecipe.value = {
        name: draft.name,
        description: draft.description,
        category: draft.category,
        category_ids: [],
        suitable_meal_type_ids: [],
        default_servings: draft.default_servings || 4,
        preparation_minutes: draft.preparation_minutes || 0,
        cooking_minutes: draft.cooking_minutes || 0,
        ingredients:
          draft.ingredients.length > 0
            ? draft.ingredients.map(item => ({
                name: item.name,
                quantity: item.quantity,
                unit: item.unit,
                pantry_item_id: null,
                pantry_link_mode: 'auto' as const,
              }))
            : [{ name: '', quantity: null, unit: '', pantry_item_id: null, pantry_link_mode: 'auto' as const }],
        steps:
          draft.steps.length > 0
            ? draft.steps.map(instruction => ({ instruction }))
            : [{ instruction: '' }],
      };
    };

    const openRecipeDetailFromVoice = (recipeId: string): void => {
      showVoiceAssistantModal.value = false;
      void openRecipeById(recipeId);
    };

    const handleVoiceRecipeSaved = async (recipeId: string): Promise<void> => {
      await loadRecipes();
      showVoiceAssistantModal.value = false;
      void openRecipeById(recipeId);
    };

    const handleCookingVoiceStepCommand = (command: CookingVoiceStepCommand): void => {
      const session = activeCookingSession.value;
      const recipe = cookingModeRecipe.value;
      if (!session || !recipe) return;

      const totalSteps = recipe.steps.length;
      if (command === 'pause') {
        pauseCookingMode();
        return;
      }
      if (command === 'prev') {
        if (session.stage === 'completion') {
          persistCookingModeSession({
            ...session,
            stage: 'steps',
            updatedAt: new Date().toISOString(),
          });
        } else if (session.currentStepIndex > 0) {
          persistCookingModeSession({
            ...session,
            currentStepIndex: session.currentStepIndex - 1,
            stage: 'steps',
            updatedAt: new Date().toISOString(),
          });
        }
        return;
      }
      if (command === 'complete') {
        const nextCompleted = new Set(session.completedStepIndices);
        if (totalSteps > 0) nextCompleted.add(session.currentStepIndex);
        persistCookingModeSession({
          ...session,
          completedStepIndices: Array.from(nextCompleted).sort((a, b) => a - b),
          updatedAt: new Date().toISOString(),
        });
        return;
      }
      if (command === 'next') {
        const nextCompleted = new Set(session.completedStepIndices);
        if (totalSteps > 0) nextCompleted.add(session.currentStepIndex);
        if (session.currentStepIndex >= totalSteps - 1) {
          persistCookingModeSession({
            ...session,
            completedStepIndices: Array.from(nextCompleted).sort((a, b) => a - b),
            stage: 'completion',
            updatedAt: new Date().toISOString(),
          });
        } else {
          persistCookingModeSession({
            ...session,
            currentStepIndex: session.currentStepIndex + 1,
            completedStepIndices: Array.from(nextCompleted).sort((a, b) => a - b),
            stage: 'steps',
            updatedAt: new Date().toISOString(),
          });
        }
      }
    };

    const activeTimerCount = computed(() =>
      allTimersSummary.value.filter(
        t => (t.state === 'running' || t.state === 'paused') &&
          (t.state !== 'running' || timerService.computeRemainingMs(t, timerNowTick.value) > 0),
      ).length,
    );

    const finishedTimersList = computed(() =>
      allTimersSummary.value.filter(
        t => t.state === 'completed' ||
          (t.state === 'running' && timerService.computeRemainingMs(t, timerNowTick.value) === 0),
      ),
    );

    const finishedTimerCount = computed(() => finishedTimersList.value.length);

    const finishedTimersBannerText = computed(() => {
      const list = finishedTimersList.value;
      if (list.length === 0) return '';
      if (list.length === 1) return list[0].title;
      return `${list[0].title} und ${list.length - 1} weitere`;
    });

    const refreshTimerSummary = async (): Promise<void> => {
      try {
        timerNowTick.value = Date.now();
        allTimersSummary.value = await timerService.listTimers({
          includeFinished: true,
          nowMs: timerNowTick.value,
        });
      } catch {
        // DB evtl. noch nicht initialisiert
      }
    };

    const acknowledgeGlobalFinishedTimer = async (timerId: string): Promise<void> => {
      await timerService.deleteTimer(timerId);
      timerRefreshToken.value += 1;
      await refreshTimerSummary();
    };

    const openTimersView = (recipeId?: string | null): void => {
      if (currentView.value !== 'timers') {
        previousViewBeforeTimers.value = currentView.value;
      }
      timerPrefillRecipeId.value = recipeId ?? null;
      currentView.value = 'timers';
      familyError.value = null;
      familySuccess.value = null;
      archiveRestoreConfirmId.value = null;
      void refreshTimerSummary();
    };

    const startTimerForRecipe = (recipe: Recipe): void => {
      closeDetail();
      openTimersView(recipe.id);
    };

    const openRecipeFromTimer = (recipeId: string): void => {
      void openRecipeById(recipeId);
    };

    // Interaktiver Kochmodus: Wake-Lock, Persistenz & Abschluss.
    const cookingModeResumeStepLabel = computed(() => {
      const session = activeCookingSession.value;
      if (!session) return '';
      const total = cookingModeRecipe.value?.steps.filter(s => s.trim()).length ?? 0;
      if (total > 0) {
        const step = Math.min(session.currentStepIndex + 1, total);
        return `Schritt ${step} von ${total} · ${session.servings} Portionen`;
      }
      return `${session.servings} Portionen`;
    });

    const syncWakeLockState = async (): Promise<void> => {
      const hiddenInBrowser =
        typeof document !== 'undefined' && document.visibilityState === 'hidden';
      const shouldKeepOn =
        cookingModeOpen.value &&
        activeCookingSession.value?.status === 'active' &&
        !hiddenInBrowser;
      const result = await CookingWakeLockBridge.setKeepScreenOn(shouldKeepOn);
      cookingModeWakeLockActive.value = result.active;
    };

    watch(
      [cookingModeOpen, () => activeCookingSession.value?.status],
      () => {
        void syncWakeLockState();
      },
      { immediate: true },
    );

    const handleVisibilityWakeSync = (): void => {
      void syncWakeLockState();
    };

    const loadCookingModeRecipeAssets = async (
      recipeId: string,
      photoMediaId: string | null,
    ): Promise<Recipe | null> => {
      const loaded = await repository.getById(recipeId).catch(() => null);
      const fallback =
        recipes.value.find(r => r.id === recipeId) ??
        archivedRecipes.value.find(r => r.id === recipeId) ??
        null;
      const resolved = loaded ?? fallback;
      if (!resolved) {
        return null;
      }

      cookingModeRecipe.value = resolved;
      cookingModeRecipePhotoPreview.value = null;
      if (resolved.main_photo_id) {
        cookingModeRecipePhotoPreview.value = await photoService
          .loadPhotoAsDataUrl(resolved.main_photo_id)
          .catch(() => null);
      }

      if (photoMediaId) {
        cookingModePhotoPreview.value = await photoService
          .loadPhotoAsDataUrl(photoMediaId)
          .catch(() => null);
      } else {
        cookingModePhotoPreview.value = null;
      }

      return resolved;
    };

    const clearCookingModeTempAssets = async (): Promise<void> => {
      const staged = cookingModePhotoAsset.value;
      const sessionPhotoId = activeCookingSession.value?.photoMediaId ?? null;
      cookingModePhotoAsset.value = null;
      cookingModePhotoPreview.value = null;
      const idsToClean = new Set<string>();
      if (staged?.mediaId) idsToClean.add(staged.mediaId);
      if (sessionPhotoId) idsToClean.add(sessionPhotoId);
      for (const mediaId of idsToClean) {
        await photoService.deletePhoto(mediaId).catch(() => {});
      }
    };

    const restoreSavedCookingSession = async (): Promise<void> => {
      try {
        const saved = await cookingModeService.loadSession();
        if (!saved) {
          activeCookingSession.value = null;
          cookingModeRecipe.value = null;
          cookingModeRecipePhotoPreview.value = null;
          cookingModeOpen.value = false;
          return;
        }

        const [resolved] = await Promise.all([
          loadCookingModeRecipeAssets(saved.recipeId, saved.photoMediaId),
          loadPantryCatalog(),
          loadPantryCookingSettings(),
          familyMembers.value.length === 0 ? loadFamilyMembers() : Promise.resolve(),
        ]);

        if (!resolved) {
          await cookingModeService.clearSession();
          activeCookingSession.value = null;
          cookingModeRecipe.value = null;
          cookingModeRecipePhotoPreview.value = null;
          cookingModeOpen.value = false;
          return;
        }

        activeCookingSession.value = saved;
        cookingModeError.value = null;
        if (saved.status === 'active') {
          cookingModeOpen.value = true;
        }
      } catch (err) {
        console.warn('Gespeicherter Kochmodus konnte nicht wiederhergestellt werden:', err);
      }
    };

    const persistCookingModeSession = (session: CookingModeSession): void => {
      activeCookingSession.value = session;
      void cookingModeService
        .saveSession(session)
        .then(normalized => {
          if (activeCookingSession.value?.startedAt === normalized.startedAt) {
            activeCookingSession.value = normalized;
          }
        })
        .catch(err => {
          console.warn('Kochmodus-Fortschritt konnte nicht gespeichert werden:', err);
        });
    };

    const startCookingModeForRecipe = async (recipe: Recipe): Promise<void> => {
      if (cookingModeBusy.value) return;
      cookingModeError.value = null;

      const plannedCtx =
        selectedRecipe.value?.id === recipe.id
          ? selectedRecipePlannedContext.value
          : null;
      const requestedServings =
        selectedRecipe.value?.id === recipe.id
          ? effectiveTargetServings.value || recipe.default_servings || 4
          : recipe.default_servings || 4;

      await clearCookingModeTempAssets();
      closeDetail();

      await Promise.all([
        loadPantryCatalog(),
        loadPantryCookingSettings(),
        familyMembers.value.length === 0 ? loadFamilyMembers() : Promise.resolve(),
      ]);

      const resolved = await loadCookingModeRecipeAssets(recipe.id, null);
      if (!resolved) {
        error.value = 'Das Rezept konnte für den Kochmodus nicht geladen werden.';
        return;
      }

      const now = new Date().toISOString();
      const newSession: CookingModeSession = {
        version: 1,
        recipeId: resolved.id,
        recipeName: resolved.name,
        plannedItemId: plannedCtx?.plannedItemId ?? null,
        mealLabel: plannedCtx?.mealLabel ?? '',
        servings: clampServings(requestedServings, resolved.default_servings || 4),
        currentStepIndex: 0,
        completedStepIndices: [],
        status: 'active',
        stage: 'steps',
        note: '',
        cookedByMemberId: null,
        photoMediaId: null,
        startedAt: now,
        updatedAt: now,
      };

      const saved = await cookingModeService.saveSession(newSession);
      activeCookingSession.value = saved;
      cookingModeOpen.value = true;
      void refreshTimerSummary();
    };

    const restartCookingModeForRecipe = async (recipe: Recipe): Promise<void> => {
      await startCookingModeForRecipe(recipe);
    };

    const restartActiveCookingMode = async (): Promise<void> => {
      if (!activeCookingSession.value || cookingModeBusy.value) return;
      await clearCookingModeTempAssets();
      const now = new Date().toISOString();
      const restarted: CookingModeSession = {
        ...activeCookingSession.value,
        currentStepIndex: 0,
        completedStepIndices: [],
        status: 'active',
        stage: 'steps',
        photoMediaId: null,
        updatedAt: now,
      };
      persistCookingModeSession(restarted);
    };

    const resumeCookingMode = async (): Promise<void> => {
      const session = activeCookingSession.value;
      if (!session) return;
      cookingModeError.value = null;

      if (!cookingModeRecipe.value || cookingModeRecipe.value.id !== session.recipeId) {
        const resolved = await loadCookingModeRecipeAssets(
          session.recipeId,
          session.photoMediaId,
        );
        if (!resolved) {
          await cookingModeService.clearSession();
          activeCookingSession.value = null;
          cookingModeOpen.value = false;
          error.value = 'Das zugehörige Rezept ist nicht mehr vorhanden.';
          return;
        }
      }

      await Promise.all([
        loadPantryCatalog(),
        loadPantryCookingSettings(),
        familyMembers.value.length === 0 ? loadFamilyMembers() : Promise.resolve(),
      ]);

      closeDetail();
      const activeNext: CookingModeSession = {
        ...session,
        status: 'active',
        updatedAt: new Date().toISOString(),
      };
      persistCookingModeSession(activeNext);
      cookingModeOpen.value = true;
      void refreshTimerSummary();
    };

    const updateCookingModeSession = (next: CookingModeSession): void => {
      persistCookingModeSession(next);
    };

    const pauseCookingMode = (): void => {
      if (!activeCookingSession.value) return;
      persistCookingModeSession({
        ...activeCookingSession.value,
        status: 'paused',
        updatedAt: new Date().toISOString(),
      });
    };

    const exitCookingModeLater = (): void => {
      if (activeCookingSession.value) {
        persistCookingModeSession({
          ...activeCookingSession.value,
          status: 'paused',
          updatedAt: new Date().toISOString(),
        });
      }
      cookingModeOpen.value = false;
    };

    const abortCookingMode = async (): Promise<void> => {
      if (cookingModeBusy.value) return;
      await clearCookingModeTempAssets();
      await cookingModeService.clearSession().catch(() => {});
      activeCookingSession.value = null;
      cookingModeRecipe.value = null;
      cookingModeRecipePhotoPreview.value = null;
      cookingModeError.value = null;
      cookingModeOpen.value = false;
    };

    const pickCookingModePhoto = async (
      sourceType: 'camera' | 'gallery',
    ): Promise<void> => {
      if (photoBusy.value || cookingModeBusy.value || !activeCookingSession.value) {
        return;
      }
      photoBusy.value = true;
      cookingModeError.value = null;
      try {
        const asset =
          sourceType === 'camera'
            ? await photoService.capturePhoto()
            : await photoService.selectPhoto();
        if (!asset) return;

        const preview = await photoService.loadPhotoAsDataUrl(asset.mediaId);
        await clearCookingModeTempAssets();
        cookingModePhotoAsset.value = asset;
        cookingModePhotoPreview.value = preview;
        persistCookingModeSession({
          ...activeCookingSession.value,
          photoMediaId: asset.mediaId,
          updatedAt: new Date().toISOString(),
        });
      } catch (err) {
        cookingModeError.value =
          'Kochfoto konnte nicht übernommen werden: ' +
          getPhotoErrorMessage(err);
      } finally {
        photoBusy.value = false;
      }
    };

    const clearCookingModePhoto = async (): Promise<void> => {
      if (photoBusy.value || cookingModeBusy.value) return;
      await clearCookingModeTempAssets();
      if (activeCookingSession.value) {
        persistCookingModeSession({
          ...activeCookingSession.value,
          photoMediaId: null,
          updatedAt: new Date().toISOString(),
        });
      }
    };

    const completeCookingMode = async (
      payload: CookingModeCompletePayload,
    ): Promise<void> => {
      const session = activeCookingSession.value;
      const recipe = cookingModeRecipe.value;
      if (!session || !recipe || cookingModeBusy.value || photoBusy.value) {
        return;
      }

      cookingModeBusy.value = true;
      cookingModeError.value = null;
      weeklyError.value = null;

      try {
        const canDeduct =
          payload.deductPantry &&
          (pantryCookingSettings.value.confirmedAt !== null ||
            payload.confirmEnableSettings);

        const pantryDeductionOpt = canDeduct
          ? {
              enabled: true,
              recipe,
              mappings: payload.mappings,
              confirmEnableSettings: payload.confirmEnableSettings,
            }
          : undefined;

        const photoOption = cookingModePhotoAsset.value
          ? { photoAsset: cookingModePhotoAsset.value }
          : session.photoMediaId
            ? { photoId: session.photoMediaId }
            : {};

        let eventId: string;
        if (session.plannedItemId) {
          try {
            eventId = await cookingHistoryRepository.markPlannedItemCooked(
              session.plannedItemId,
              {
                servings: payload.servings,
                cookedByMemberId: payload.memberId,
                note: payload.note,
                ...photoOption,
                pantryDeduction: pantryDeductionOpt,
              },
            );
          } catch (plannedErr) {
            const msg =
              plannedErr instanceof Error ? plannedErr.message : String(plannedErr);
            if (
              msg.includes('nicht gefunden') ||
              msg.includes('bereits als gekocht')
            ) {
              eventId = await cookingHistoryRepository.createManualEvent(
                recipe.id,
                {
                  cookedAt: new Date().toISOString(),
                  servings: payload.servings,
                  cookedByMemberId: payload.memberId,
                  note: payload.note,
                  ...photoOption,
                  pantryDeduction: pantryDeductionOpt,
                },
              );
            } else {
              throw plannedErr;
            }
          }
        } else {
          eventId = await cookingHistoryRepository.createManualEvent(
            recipe.id,
            {
              cookedAt: new Date().toISOString(),
              servings: payload.servings,
              cookedByMemberId: payload.memberId,
              note: payload.note,
              ...photoOption,
              pantryDeduction: pantryDeductionOpt,
            },
          );
        }

        if (payload.nextTimeNote && payload.nextTimeNote.text.trim()) {
          await recipeNextTimeNotesRepo.create({
            recipe_id: recipe.id,
            cooking_event_id: eventId,
            scope: payload.nextTimeNote.scope,
            member_id:
              payload.nextTimeNote.scope === 'personal'
                ? payload.nextTimeNote.memberId
                : null,
            note_text: payload.nextTimeNote.text,
          });
        }

        // Nach erfolgreicher Übernahme verknüpfte Temp-Referenzen vor Clear zurücksetzen,
        // damit das gespeicherte Kochfoto in der Kochhistorie erhalten bleibt.
        cookingModePhotoAsset.value = null;
        cookingModePhotoPreview.value = null;
        await cookingModeService.clearSession();
        activeCookingSession.value = null;
        cookingModeRecipe.value = null;
        cookingModeRecipePhotoPreview.value = null;
        cookingModeOpen.value = false;

        await loadPantryCookingSettings();
        await loadPantryCatalog();
        await pantryViewRef.value?.refreshData();
        if (payload.mappings.some(m => m.persistToRecipe)) {
          await loadRecipes();
        }
        await loadCookingHistory();
        await refreshWeeklyPlan().catch(() => {});
        void syncMealRemindersFromDatabase();
        void refreshTimerSummary();

        let feedback = `${recipe.name} wurde fertig gekocht und in der Kochhistorie gespeichert.`;
        if (canDeduct) {
          const summary = await cookingConsumptionService.getSummaryForEvent(eventId);
          if (
            summary.compactMessage &&
            (pantryCookingSettings.value.showCompactSummary || summary.shortfallCount > 0)
          ) {
            feedback = `${feedback} ${summary.compactMessage}`;
          }
        }
        weeklySuccess.value = feedback;
      } catch (err) {
        cookingModeError.value =
          'Kochvorgang konnte nicht abgeschlossen werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        cookingModeBusy.value = false;
      }
    };

    const loadRecipeCategories = async (): Promise<void> => {
      try {
        recipeCategoryRecords.value = await categoryRepository.listCategories({
          includeArchived: true,
        });
        if (
          selectedCategoryFilter.value &&
          selectedCategoryFilter.value !== 'none' &&
          selectedCategoryFilter.value !== 'other' &&
          selectedCategoryFilter.value !== 'main' &&
          selectedCategoryFilter.value !== 'soups' &&
          selectedCategoryFilter.value !== 'sides' &&
          !recipeCategoryRecords.value.some(
            c => c.id === selectedCategoryFilter.value,
          )
        ) {
          selectedCategoryFilter.value = '';
        }
      } catch (err) {
        console.warn('Rezeptkategorien konnten nicht geladen werden:', err);
      }
    };

    const openRecipeCategoryManageModal = (): void => {
      showRecipeCategoryManageModal.value = true;
    };

    const handleRecipeCategoriesChanged = async (): Promise<void> => {
      await loadRecipeCategories();
      await loadMealConfig();
      await loadRecipes();
      if (selectedRecipe.value) {
        const refreshed = await repository.getById(selectedRecipe.value.id).catch(() => null);
        if (refreshed) {
          selectedRecipe.value = refreshed;
        }
      }
      if (weeklyPlan.value) {
        await refreshWeeklyPlan().catch(() => {});
      }
      weeklyShuffleSessions.value = {};
    };

    const openMoreSubView = (target: MoreTargetView): void => {
      switch (target) {
        case 'timers':
          openTimersView();
          break;
        case 'categories':
          openRecipeCategoryManageModal();
          break;
        case 'family':
          openFamilyView();
          break;
        case 'history':
          openCookingHistoryView();
          break;
        case 'backup':
          openBackupView();
          break;
        case 'devices':
          openDevicesView();
          break;
        case 'settings':
          openDisplaySettingsView();
          break;
        case 'voice':
          openVoiceSettingsView();
          break;
        case 'cookbook':
          openCookbookView();
          break;
      }
    };

    const openCookbookView = (): void => {
      currentView.value = 'cookbook';
    };

    const handleCookbookImported = async (payload: {
      recipeIds: string[];
      openEditId?: string;
    }): Promise<void> => {
      await loadRecipes();
      if (payload.openEditId) {
        const recipe = await repository.getById(payload.openEditId);
        if (recipe) {
          currentView.value = 'recipes';
          await openEditForm(recipe);
        }
      }
    };

    const openExistingRecipeFromCookbook = async (recipeId: string): Promise<void> => {
      await openRecipeById(recipeId);
    };

    const refreshAfterOnboarding = async (): Promise<void> => {
      await loadRecipeCategories();
      await loadMealConfig();
      await loadRecipes();
      await loadFamilyMembers();
      if (weeklyPlan.value) {
        await refreshWeeklyPlan().catch(() => {});
      }
    };

    const openOnboardingWizard = (): void => {
      removeDemoFeedback.value = '';
      showOnboardingWizard.value = true;
    };

    const openUrlRecipeImportModal = (): void => {
      urlRecipeImportInitialUrl.value = '';
      urlRecipeImportInitialText.value = '';
      urlRecipeImportFromShare.value = false;
      showUrlRecipeImportModal.value = true;
    };

    const closeUrlRecipeImportModal = (): void => {
      showUrlRecipeImportModal.value = false;
      urlRecipeImportInitialUrl.value = '';
      urlRecipeImportInitialText.value = '';
      urlRecipeImportFromShare.value = false;
    };

    const presentIncomingShare = (share: IncomingSharePayload | null): void => {
      if (!share || !share.id) return;
      if (lastHandledShareIds.has(share.id)) return;
      lastHandledShareIds.add(share.id);
      if (lastHandledShareIds.size > 20) {
        const oldest = lastHandledShareIds.values().next().value;
        if (oldest) lastHandledShareIds.delete(oldest);
      }
      // Bewusst KEIN automatischer URL-Abruf im Hintergrund – erst Dialog zur Bestätigung öffnen
      showOnboardingWizard.value = false;
      urlRecipeImportInitialUrl.value = share.url || '';
      urlRecipeImportInitialText.value = share.text || '';
      urlRecipeImportFromShare.value = true;
      showUrlRecipeImportModal.value = true;
    };

    const checkPendingSharedIntent = async (): Promise<void> => {
      const share = await consumePendingShare();
      if (share) {
        presentIncomingShare(share);
      }
    };

    const handleUrlRecipeImported = async (result: SaveUrlDraftResult): Promise<void> => {
      closeUrlRecipeImportModal();
      await loadRecipes();
      const created = await repository.getById(result.recipeId);
      if (created) {
        currentView.value = 'recipes';
        await openRecipe(created);
      }
    };

    const handleUrlRecipeEditManual = (draft: UrlRecipeImportDraft): void => {
      closeUrlRecipeImportModal();
      newRecipePreferenceValues.value = {};
      if (familyMembers.value.length === 0) {
        void loadFamilyMembers();
      }
      void loadPantryCatalog();
      const descParts: string[] = [];
      if (draft.description.trim()) descParts.push(draft.description.trim());
      if (draft.author.trim()) descParts.push(`Autor: ${draft.author.trim()}`);
      if (draft.finalUrl.trim()) descParts.push(`Quelle: ${draft.finalUrl.trim()}`);

      newRecipe.value = {
        name: draft.title.trim(),
        description: descParts.join('\n\n'),
        category: draft.category.trim(),
        category_ids: [],
        suitable_meal_type_ids: [],
        default_servings: Math.max(1, Math.round(draft.servings || 4)),
        preparation_minutes: Math.max(0, Math.round(draft.prepMinutes || 0)),
        cooking_minutes: Math.max(0, Math.round(draft.cookMinutes || 0)),
        ingredients:
          draft.ingredients.length > 0
            ? draft.ingredients.map(ing => ({
                name: ing.name,
                quantity: ing.quantity,
                unit: ing.unit,
                pantry_item_id: null,
                pantry_link_mode: 'auto' as const,
              }))
            : [{ name: '', quantity: null, unit: '', pantry_item_id: null, pantry_link_mode: 'auto' as const }],
        steps:
          draft.steps.length > 0
            ? draft.steps.map(instruction => ({ instruction }))
            : [{ instruction: '' }],
      };
      showCreateForm.value = true;
    };

    const handleOnboardingCompleted = async (): Promise<void> => {
      showOnboardingWizard.value = false;
      await refreshAfterOnboarding();
    };

    const handleOnboardingSkipped = async (): Promise<void> => {
      showOnboardingWizard.value = false;
      await refreshAfterOnboarding();
    };

    const handleOnboardingOpenImport = async (): Promise<void> => {
      showOnboardingWizard.value = false;
      await refreshAfterOnboarding();
      openBackupView();
    };

    const handleOnboardingOpenNewRecipe = async (): Promise<void> => {
      showOnboardingWizard.value = false;
      await refreshAfterOnboarding();
      openCreateForm();
    };

    const requestRemoveDemoRecipes = (): void => {
      removeDemoError.value = '';
      removeDemoFeedback.value = '';
      showRemoveDemoConfirm.value = true;
    };

    const cancelRemoveDemoRecipes = (): void => {
      if (removeDemoBusy.value) return;
      showRemoveDemoConfirm.value = false;
      removeDemoError.value = '';
    };

    const confirmRemoveDemoRecipes = async (): Promise<void> => {
      if (removeDemoBusy.value) return;
      removeDemoBusy.value = true;
      removeDemoError.value = '';
      try {
        const result = await demoOnboardingService.removeDemoRecipes();
        showRemoveDemoConfirm.value = false;
        await loadRecipes();
        await loadCookingHistory();
        if (weeklyPlan.value) {
          await refreshWeeklyPlan().catch(() => {});
        }
        if (result.archivedWithHistoryCount > 0) {
          removeDemoFeedback.value = `${result.deletedCount} Beispielrezepte entfernt. ${result.archivedWithHistoryCount} bereits gekochtes Beispielrezept wurde zum Schutz der Kochhistorie archiviert.`;
        } else {
          removeDemoFeedback.value = `${result.deletedCount} Beispielrezepte entfernt. Deine eigenen Rezepte bleiben geschützt.`;
        }
      } catch (err) {
        removeDemoError.value =
          err instanceof Error
            ? err.message
            : 'Die Beispielrezepte konnten nicht entfernt werden.';
      } finally {
        removeDemoBusy.value = false;
      }
    };

    const handleSyncedDataRefresh = async (): Promise<void> => {
      await loadRecipeCategories();
      await loadMealConfig();
      await loadRecipes();
      await loadFamilyMembers();
      await loadCookingHistory();
      await loadPantryCatalog();
      await loadPantryCookingSettings();
      await loadWeekTemplates();
      await loadWeeklyPlan(weeklyWeekStartDate.value || getCurrentLocalDateIso());
      await pantryViewRef.value?.refreshData();
      await refreshShoppingCount();
      await shoppingViewRef.value?.refreshData();
      timerRefreshToken.value += 1;
      void refreshTimerSummary();
      void syncMealRemindersFromDatabase();
      void restoreSavedCookingSession();
      void syncEngine
        .getStatusSnapshot()
        .then(status => {
          syncStatus.value = status;
        })
        .catch(() => {});
    };

    const handleBackupRestored = async (): Promise<void> => {
      await syncTracking.ensurePreSyncBaseline().catch(() => {});
      await loadRecipeCategories();
      await loadMealConfig();
      await loadRecipes();
      await loadFamilyMembers();
      await loadCookingHistory();
      await loadPantryCatalog();
      await loadPantryCookingSettings();
      await loadWeekTemplates();
      weeklyWeekStartDate.value = getCurrentMondayIso();
      await loadWeeklyPlan(getCurrentLocalDateIso());
      await pantryViewRef.value?.refreshData();
      await refreshShoppingCount();
      await shoppingViewRef.value?.refreshData();
      timerRefreshToken.value += 1;
      void refreshTimerSummary();
      void syncMealRemindersFromDatabase();
      void restoreSavedCookingSession();
      void syncEngine
        .getStatusSnapshot()
        .then(status => {
          syncStatus.value = status;
        })
        .catch(() => {});
    };

    const goHome = (): void => {
      currentView.value = 'home';
      weeklyRecipePicker.value = null;
      showTemplateModal.value = false;
      weeklyApplyPreview.value = null;
      weeklyTemplateError.value = null;
      weeklyError.value = null;
      weeklySuccess.value = null;
      familyError.value = null;
      familySuccess.value = null;
      familyMemberToDelete.value = null;
      editingFamilyMemberId.value = null;
      archiveRestoreConfirmId.value = null;

      if (!weeklyPlan.value || !isCurrentWeeklyWeek.value) {
        weeklyWeekStartDate.value = getCurrentMondayIso();
        void loadWeeklyPlan(getCurrentLocalDateIso());
      }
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

    const loadMealConfig = async (): Promise<void> => {
      try {
        mealTypesAll.value = await mealConfigRepository.listMealTypesWithSlots({
          includeArchived: false,
        });
        if (
          selectedMealTypeFilter.value &&
          !mealTypesAll.value.some(
            m =>
              m.id === selectedMealTypeFilter.value &&
              m.is_active &&
              m.archived_at === null,
          )
        ) {
          selectedMealTypeFilter.value = '';
        }
      } catch (err) {
        console.warn('Mahlzeitenstruktur konnte nicht geladen werden:', err);
      }
    };

    const loadWeeklyDaySkips = async (
      planDays: readonly WeeklyPlanDay[] = weeklyPlan.value?.days ?? [],
    ): Promise<void> => {
      try {
        const dates = [
          ...planDays.map(d => d.plan_date),
          getCurrentLocalDateIso(),
        ];
        weeklyDaySkips.value = await mealConfigRepository.listDaySkipsForDates(dates);
      } catch (err) {
        console.warn('Tagesauslassungen konnten nicht geladen werden:', err);
      }
    };

    const openMealConfigModal = (): void => {
      showMealConfigModal.value = true;
    };

    const handleMealConfigChanged = async (): Promise<void> => {
      await loadMealConfig();
      await loadWeeklyDaySkips();
      weeklyShuffleSessions.value = {};
      pendingShuffleOverwrite.value = null;
      weeklyRecipePicker.value = null;
      void syncMealRemindersFromDatabase();
    };

    const toggleMealDaySkip = async (
      planDate: string,
      mealTypeId: string,
      skipped: boolean,
    ): Promise<void> => {
      if (weeklyBusy.value) return;
      weeklyBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        await mealConfigRepository.setMealDaySkipped(planDate, mealTypeId, skipped);
        await loadWeeklyDaySkips();

        const nextSessions = { ...weeklyShuffleSessions.value };
        delete nextSessions[planDate];
        weeklyShuffleSessions.value = nextSessions;
        if (weeklyShuffleModalDate.value === planDate) {
          closeWeeklyShuffleModal();
        }

        const mealName =
          mealTypesAll.value.find(m => m.id === mealTypeId)?.name ?? 'Mahlzeit';
        weeklySuccess.value = skipped
          ? `${mealName} für ${formatWeeklyDay(planDate)} ausgelassen.`
          : `${mealName} für ${formatWeeklyDay(planDate)} wieder aktiviert.`;
        void syncMealRemindersFromDatabase();
      } catch (err) {
        weeklyError.value =
          'Auslassung konnte nicht gespeichert werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyBusy.value = false;
      }
    };

    const restoreSkippedMealToday = async (mealTypeId: string): Promise<void> => {
      await toggleMealDaySkip(getCurrentLocalDateIso(), mealTypeId, false);
    };

    const loadHydratedWeeklyRecipes = async (
      plan: WeeklyPlan | null,
    ): Promise<void> => {
      const seq = ++hydratedWeeklyRecipesLoadSeq;
      if (!plan) {
        hydratedWeeklyRecipes.value = [];
        return;
      }

      const uniqueIds = new Set<string>();
      for (const day of plan.days) {
        for (const item of day.planned_items) {
          if (item.recipe_id) {
            uniqueIds.add(item.recipe_id);
          }
        }
      }

      if (uniqueIds.size === 0) {
        hydratedWeeklyRecipes.value = [];
        return;
      }

      try {
        const loaded = await Promise.all(
          Array.from(uniqueIds).map(id =>
            repository.getById(id).catch(() => null),
          ),
        );
        if (seq !== hydratedWeeklyRecipesLoadSeq) {
          return;
        }
        hydratedWeeklyRecipes.value = loaded.filter(
          (recipe): recipe is Recipe => recipe !== null,
        );
      } catch {
        if (seq === hydratedWeeklyRecipesLoadSeq) {
          hydratedWeeklyRecipes.value = [];
        }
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
      await Promise.all([
        loadWeeklyDaySkips(refreshed.days),
        loadHydratedWeeklyRecipes(refreshed),
      ]);
    };

    const loadWeeklyPlan = async (preferredDateIso?: string): Promise<void> => {
      weeklyLoading.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;
      weeklyPlan.value = null;

      try {
        await Promise.all([
          loadMealConfig(),
          loadFamilyMembers(),
          loadPantryCatalog(),
          refreshShoppingCount(),
        ]);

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
        await Promise.all([
          loadWeeklyDaySkips(plan.days),
          loadHydratedWeeklyRecipes(plan),
        ]);
        weeklyRecipeSelections.value = {};
        weeklyServingsDraft.value = {};
        const targetDate = preferredDateIso ?? getCurrentLocalDateIso();
        const targetOffset = getDayOffsetInWeek(
          weeklyWeekStartDate.value,
          targetDate,
        );
        weeklyWindowOffset.value = Math.min(4, Math.max(0, targetOffset));
        selectedWeeklyDate.value =
          plan.days[targetOffset]?.plan_date ??
          plan.days[0]?.plan_date ??
          targetDate;
      } catch (err) {
        weeklyError.value =
          'Wochenplan konnte nicht geladen werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyLoading.value = false;
      }
    };

    const todayPantryCheck = computed<PantryCheckResult>(() =>
      evaluateWeeklyPlanPantry({
        scope: 'today',
        weekPlan: weeklyPlan.value,
        recipes: hydratedWeeklyRecipes.value,
        activeMealStructure: activeMealStructure.value,
        daySkips: weeklyDaySkips.value,
        pantryItems: pantryCatalog.value,
        locations: storageLocationsCatalog.value,
        openShoppingItems: openShoppingItems.value,
        targetDateIso: getCurrentLocalDateIso(),
      }),
    );

    const weeklyPantryCheck = computed<PantryCheckResult>(() =>
      evaluateWeeklyPlanPantry({
        scope: 'week',
        weekPlan: weeklyPlan.value,
        recipes: hydratedWeeklyRecipes.value,
        activeMealStructure: activeMealStructure.value,
        daySkips: weeklyDaySkips.value,
        pantryItems: pantryCatalog.value,
        locations: storageLocationsCatalog.value,
        openShoppingItems: openShoppingItems.value,
      }),
    );

    const activePantryCheckDetailsResult = computed<PantryCheckResult | null>(() => {
      if (pantryCheckDetailsScope.value === 'today') {
        return todayPantryCheck.value;
      }
      if (pantryCheckDetailsScope.value === 'week') {
        return weeklyPantryCheck.value;
      }
      return null;
    });

    const activePantryCheckContextLabel = computed<string>(() => {
      if (pantryCheckDetailsScope.value === 'today') {
        return todayDateLabel.value;
      }
      if (pantryCheckDetailsScope.value === 'week') {
        return `${weeklyRangeLabel.value} (KW ${weeklyCalendarWeekNumber.value})`;
      }
      return '';
    });

    const pantryCheckActionBusy = ref(false);
    const pantryCheckFeedbackMessage = ref<string | null>(null);
    const pantryCheckFeedbackError = ref<string | null>(null);
    const hydratedAllRecipesForAlternatives = ref<Recipe[]>([]);
    const familyPrefsForAlternatives = ref<MemberRecipePreference[]>([]);

    const weeklyPantryDayStatuses = computed<Record<string, PantryDayStatus>>(() =>
      evaluateWeeklyPlanDayStatuses({
        weekPlan: weeklyPlan.value,
        recipes: hydratedWeeklyRecipes.value,
        activeMealStructure: activeMealStructure.value,
        daySkips: weeklyDaySkips.value,
        pantryItems: pantryCatalog.value,
        locations: storageLocationsCatalog.value,
        openShoppingItems: openShoppingItems.value,
      }),
    );

    const pantryCheckAlternativeTarget = computed(() => {
      const result = activePantryCheckDetailsResult.value;
      const plan = weeklyPlan.value;
      if (!result || !plan || result.missingCount === 0) return null;

      const missingPlannedIds = new Set<string>();
      for (const item of result.missingItems) {
        for (const src of item.sourceMeals) {
          missingPlannedIds.add(src.plannedItemId);
        }
      }

      for (const day of plan.days) {
        for (const planned of day.planned_items) {
          if (planned.status === 'planned' && missingPlannedIds.has(planned.id)) {
            return planned;
          }
        }
      }
      return null;
    });

    const pantryCheckAlternativeSuggestions = computed<AlternativeRecipeSuggestion[]>(() => {
      const target = pantryCheckAlternativeTarget.value;
      const plan = weeklyPlan.value;
      if (!target || !plan || hydratedAllRecipesForAlternatives.value.length === 0) {
        return [];
      }
      const plannedWeekIds = plan.days.flatMap(d =>
        d.planned_items
          .filter(i => i.status === 'planned')
          .map(i => i.recipe_id),
      );
      return suggestAlternativeRecipes({
        targetMealDate: target.plan_date,
        targetMealTypeId: target.meal_type_id,
        targetMealSlotId: target.meal_slot_id,
        targetServings: target.servings,
        excludeRecipeIds: [target.recipe_id],
        plannedThisWeekRecipeIds: plannedWeekIds,
        recipes: hydratedAllRecipesForAlternatives.value,
        pantryItems: pantryCatalog.value,
        preferences: familyPrefsForAlternatives.value,
        memberIds: target.attendees,
        maxResults: 5,
      });
    });

    const loadAlternativeRecipePool = async (): Promise<void> => {
      try {
        const memberIds = familyMembers.value.map(m => m.id);
        const [loadedRecipes, prefs] = await Promise.all([
          Promise.all(
            recipes.value
              .filter(r => !r.archived_at)
              .map(r => repository.getById(r.id).catch(() => null)),
          ),
          memberIds.length > 0
            ? familyRepository.getPreferencesForMembers(memberIds).catch(() => [])
            : Promise.resolve([]),
        ]);
        hydratedAllRecipesForAlternatives.value = loadedRecipes.filter(
          (r): r is Recipe => r !== null,
        );
        familyPrefsForAlternatives.value = prefs;
      } catch {
        // Alternative-Suche ist optional
      }
    };

    const leftoverWarningDays = ref<number>(loadLeftoverRescueSettings().warningDays);
    const activeLeftoverSuggestion = ref<RecipeRescueSuggestion | null>(null);

    const leftoverRescueResult = computed<LeftoverRescueResult>(() =>
      computeLeftoverRescue({
        pantryItems: pantryCatalog.value,
        locations: storageLocationsCatalog.value,
        recipes: hydratedAllRecipesForAlternatives.value,
        preferences: familyPrefsForAlternatives.value,
        latestCookedAtByRecipe: latestCookedAtByRecipe.value,
        warningDays: leftoverWarningDays.value,
        todayIso: getCurrentLocalDateIso(),
      }),
    );

    const todayPlanSlotOptions = computed<TodayPlanSlotOption[]>(() => {
      const options: TodayPlanSlotOption[] = [];
      for (const meal of todayActiveMealStructure.value) {
        for (const slot of meal.slots) {
          const existing = getTodayDisplayedPlanItem(slot.id);
          const slotKey =
            slot.id === 'slot-soup'
              ? 'soup'
              : slot.id === 'slot-side'
                ? 'side'
                : 'main';
          options.push({
            mealTypeId: meal.id,
            slotId: slot.id,
            slotKey,
            label:
              todayActiveMealStructure.value.length > 1
                ? `${meal.name} · ${slot.name}`
                : slot.name,
            existingRecipeName: existing ? recipeNameForId(existing.recipe_id) : null,
          });
        }
      }
      return options;
    });

    const updateLeftoverWarningDays = (days: number): void => {
      const saved = saveLeftoverRescueSettings({ warningDays: days });
      leftoverWarningDays.value = saved.warningDays;
    };

    const openLeftoverSuggestion = (suggestion: RecipeRescueSuggestion): void => {
      activeLeftoverSuggestion.value = suggestion;
    };

    const handleLeftoverAddToShopping = (recipe: Recipe): void => {
      activeLeftoverSuggestion.value = null;
      openRecipeShoppingPreview(recipe);
    };

    const handleLeftoverStartCooking = async (recipe: Recipe): Promise<void> => {
      activeLeftoverSuggestion.value = null;
      await startCookingModeForRecipe(recipe);
    };

    const handleLeftoverAssignToday = async (payload: {
      recipe: Recipe;
      slot: TodayPlanSlotOption;
      overwriteConfirmed: boolean;
    }): Promise<void> => {
      const existing = getTodayDisplayedPlanItem(payload.slot.slotId);
      if (existing && !payload.overwriteConfirmed) {
        return;
      }
      const todayIso = getCurrentLocalDateIso();
      weeklyBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;
      try {
        const weekStart = getCurrentMondayIso();
        const planId =
          weeklyPlan.value?.week_start_date === weekStart
            ? weeklyPlan.value.id
            : await weeklyRepository.getOrCreateWeek(weekStart);
        await weeklyRepository.savePlannedItem(
          planId,
          todayIso,
          payload.slot.slotKey,
          payload.recipe.id,
          payload.recipe.default_servings || 4,
          familyMembers.value.map(m => m.id),
          {
            mealTypeId: payload.slot.mealTypeId,
            mealSlotId: payload.slot.slotId,
          },
        );
        activeLeftoverSuggestion.value = null;
        await loadWeeklyPlan(todayIso);
        void syncMealRemindersFromDatabase();
        weeklySuccess.value = `„${payload.recipe.name}“ wurde für heute eingeplant (${payload.slot.label}).`;
      } catch (err) {
        weeklyError.value = err instanceof Error ? err.message : String(err);
      } finally {
        weeklyBusy.value = false;
      }
    };

    watch(
      [
        currentView,
        () => recipes.value.length,
        () => familyMembers.value.length,
      ],
      ([view]) => {
        if (view === 'today') {
          void loadAlternativeRecipePool();
        }
      },
      { immediate: true },
    );

    const handleShoppingViewChanged = async (): Promise<void> => {
      await Promise.all([refreshShoppingCount(), loadPantryCatalog()]);
    };

    const handlePantryAlertsChanged = (_next: PantryAlertSettings): void => {
      void syncPantryAlerts({
        todayResult: todayPantryCheck.value,
        weekResult: weeklyPantryCheck.value,
        force: true,
      });
    };

    watch(
      [todayPantryCheck, weeklyPantryCheck],
      ([todayRes, weekRes]) => {
        if (todayRes.overallStatus === 'no-meals' && weekRes.overallStatus === 'no-meals') {
          return;
        }
        void syncPantryAlerts({
          todayResult: todayRes,
          weekResult: weekRes,
        });
      },
    );

    const openTodayPantryDetails = (): void => {
      pantryCheckFeedbackMessage.value = null;
      pantryCheckFeedbackError.value = null;
      pantryCheckDetailsScope.value = 'today';
      void loadPantryCatalog();
      void refreshShoppingCount();
      void loadAlternativeRecipePool();
      if (weeklyPlan.value) {
        void loadHydratedWeeklyRecipes(weeklyPlan.value);
      }
    };

    const openWeeklyPantryDetails = (): void => {
      pantryCheckFeedbackMessage.value = null;
      pantryCheckFeedbackError.value = null;
      pantryCheckDetailsScope.value = 'week';
      void loadPantryCatalog();
      void refreshShoppingCount();
      void loadAlternativeRecipePool();
      if (weeklyPlan.value) {
        void loadHydratedWeeklyRecipes(weeklyPlan.value);
      }
    };

    const closePantryCheckDetails = (): void => {
      pantryCheckDetailsScope.value = null;
      pantryCheckFeedbackMessage.value = null;
      pantryCheckFeedbackError.value = null;
    };

    const handlePantryDetailsOpenShoppingList = (): void => {
      pantryCheckDetailsScope.value = null;
      openShoppingView();
    };

    const activePantryShoppingProposalResult = computed<PantryCheckResult | null>(() => {
      if (pantryShoppingProposalScope.value === 'today') {
        return todayPantryCheck.value;
      }
      if (pantryShoppingProposalScope.value === 'week') {
        return weeklyPantryCheck.value;
      }
      return null;
    });

    const openPantryShoppingProposal = (scope: PantryCheckScope): void => {
      pantryShoppingProposalConfirmedMessage.value = null;
      pantryShoppingProposalError.value = null;
      pantryShoppingProposalScope.value = scope;
      void loadPantryCatalog();
      void refreshShoppingCount();
      if (weeklyPlan.value) {
        void loadHydratedWeeklyRecipes(weeklyPlan.value);
      }
    };

    const closePantryShoppingProposal = (): void => {
      pantryShoppingProposalScope.value = null;
      pantryShoppingProposalConfirmedMessage.value = null;
      pantryShoppingProposalError.value = null;
    };

    const handlePantryShoppingProposalScopeChange = (next: PantryCheckScope): void => {
      pantryShoppingProposalConfirmedMessage.value = null;
      pantryShoppingProposalError.value = null;
      pantryShoppingProposalScope.value = next;
    };

    const handlePantryShoppingProposalOpenList = (): void => {
      closePantryShoppingProposal();
      openShoppingView();
    };

    const handlePantryShoppingProposalApply = async (
      items: PantryShoppingProposalItem[],
    ): Promise<void> => {
      pantryShoppingProposalBusy.value = true;
      pantryShoppingProposalError.value = null;
      pantryShoppingProposalConfirmedMessage.value = null;
      try {
        const ops = proposalItemsToApprovedAdditions(items, openShoppingItems.value);
        if (ops.length === 0) {
          pantryShoppingProposalError.value = 'Bitte mindestens eine fehlende Zutat mit Menge auswählen.';
          return;
        }
        await shoppingRepository.applyApprovedAdditions(ops);
        // Nur Einkaufsliste aktualisieren – gekaufte Mengen gehen erst nach dem tatsächlichen Kauf in den Vorrat!
        await refreshShoppingCount();
        await shoppingViewRef.value?.refreshData();
        pantryShoppingProposalConfirmedMessage.value =
          'Die fehlenden Zutaten wurden zur Einkaufsliste hinzugefügt.';
      } catch (err) {
        pantryShoppingProposalError.value =
          err instanceof Error ? err.message : String(err);
      } finally {
        pantryShoppingProposalBusy.value = false;
      }
    };

    const handlePantryDetailsAddMissing = (): void => {
      const scope = pantryCheckDetailsScope.value ?? 'today';
      pantryCheckDetailsScope.value = null;
      openPantryShoppingProposal(scope);
    };

    const handlePantryCheckAddSingleToShopping = async (
      item: PantryCheckItem,
    ): Promise<void> => {
      pantryCheckActionBusy.value = true;
      pantryCheckFeedbackMessage.value = null;
      pantryCheckFeedbackError.value = null;
      try {
        const op = buildSingleIngredientShoppingAddition({
          item,
          openShoppingItems: openShoppingItems.value,
        });
        const summary = await shoppingRepository.applyApprovedAdditions([op]);
        await refreshShoppingCount();
        await shoppingViewRef.value?.refreshData();
        pantryCheckFeedbackMessage.value =
          summary.updatedCount > 0
            ? `„${item.name}“ auf der Einkaufsliste aktualisiert.`
            : `Fehlmenge für „${item.name}“ auf die Einkaufsliste gesetzt.`;
      } catch (err) {
        pantryCheckFeedbackError.value =
          err instanceof Error ? err.message : String(err);
      } finally {
        pantryCheckActionBusy.value = false;
      }
    };

    const handlePantryCheckMutateStock = async (
      item: PantryCheckItem,
      mode: PantryStockMutationMode,
      inputQuantity: number,
      inputUnit: string,
    ): Promise<void> => {
      pantryCheckActionBusy.value = true;
      pantryCheckFeedbackMessage.value = null;
      pantryCheckFeedbackError.value = null;
      try {
        const existing = item.matchedPantryItemId
          ? pantryCatalog.value.find(p => p.id === item.matchedPantryItemId) ?? null
          : null;

        const computedNext = computePantryStockMutation({
          mode,
          existingQuantity: existing?.quantity ?? null,
          existingUnit: existing?.unit ?? '',
          inputQuantity,
          inputUnit,
        });

        if (!computedNext.ok) {
          pantryCheckFeedbackError.value = computedNext.error;
          return;
        }

        if (existing) {
          await pantryRepository.updateItem(existing.id, {
            name: existing.name,
            quantity: computedNext.quantity,
            unit: computedNext.unit,
            storage_location_id: existing.storage_location_id,
            best_before_date: existing.best_before_date,
            brand: existing.brand,
            barcode: existing.barcode,
            purchase_price: existing.purchase_price,
            last_purchased_at:
              mode === 'add' ? new Date().toISOString() : existing.last_purchased_at,
            product_id: existing.product_id,
            category: existing.category,
            ingredients_text: existing.ingredients_text,
            allergens: existing.allergens,
            nutriments: existing.nutriments,
            source_attribution: existing.source_attribution,
          });
          pantryCheckFeedbackMessage.value =
            mode === 'replace'
              ? `Bestand von „${existing.name}“ wurde auf ${computedNext.quantity} ${computedNext.unit} korrigiert.`
              : `Zugang für „${existing.name}“ verbucht (neu: ${computedNext.quantity} ${computedNext.unit}).`;
        } else {
          await pantryRepository.createItem({
            name: item.name,
            quantity: computedNext.quantity,
            unit: computedNext.unit,
            storage_location_id: null,
            best_before_date: null,
            last_purchased_at: mode === 'add' ? new Date().toISOString() : null,
          });
          pantryCheckFeedbackMessage.value = `„${item.name}“ (${computedNext.quantity} ${computedNext.unit}) neu im Vorrat angelegt.`;
        }

        await loadPantryCatalog();
        await pantryViewRef.value?.refreshData();
      } catch (err) {
        pantryCheckFeedbackError.value =
          err instanceof Error ? err.message : String(err);
      } finally {
        pantryCheckActionBusy.value = false;
      }
    };

    const handlePantryCheckSetLinkMode = async (
      item: PantryCheckItem,
      mode: IngredientPantryLinkMode,
      pantryItemId: string | null,
    ): Promise<void> => {
      pantryCheckActionBusy.value = true;
      pantryCheckFeedbackMessage.value = null;
      pantryCheckFeedbackError.value = null;
      try {
        const byRecipe = new Map<string, CookingIngredientMappingOverride[]>();
        for (const src of item.sourceMeals) {
          const list = byRecipe.get(src.recipeId) ?? [];
          list.push({
            recipeIngredientId: src.recipeIngredientId ?? null,
            ingredientName: item.name,
            linkMode: mode,
            pantryItemId: mode === 'linked' ? pantryItemId : null,
            persistToRecipe: true,
          });
          byRecipe.set(src.recipeId, list);
        }

        for (const [recipeId, mappings] of byRecipe.entries()) {
          await cookingConsumptionService.saveRecipeIngredientLinks(recipeId, mappings);
        }

        if (weeklyPlan.value) {
          await loadHydratedWeeklyRecipes(weeklyPlan.value);
        }
        await loadRecipes();

        if (mode === 'none') {
          pantryCheckFeedbackMessage.value = `„${item.name}“ wird künftig nicht mehr als fehlend geprüft.`;
        } else if (mode === 'linked') {
          pantryCheckFeedbackMessage.value = `Zuordnung für „${item.name}“ gespeichert.`;
        } else {
          pantryCheckFeedbackMessage.value = `„${item.name}“ wird wieder automatisch geprüft.`;
        }
      } catch (err) {
        pantryCheckFeedbackError.value =
          err instanceof Error ? err.message : String(err);
      } finally {
        pantryCheckActionBusy.value = false;
      }
    };

    const handlePantryCheckReplacePlannedMeal = async (
      nextRecipeId: string,
    ): Promise<void> => {
      const target = pantryCheckAlternativeTarget.value;
      const plan = weeklyPlan.value;
      if (!target || !plan) return;

      pantryCheckActionBusy.value = true;
      pantryCheckFeedbackMessage.value = null;
      pantryCheckFeedbackError.value = null;
      try {
        await weeklyRepository.savePlannedItem(
          plan.id,
          target.plan_date,
          target.slot,
          nextRecipeId,
          target.servings,
          target.attendees ?? [],
          {
            mealTypeId: target.meal_type_id,
            mealSlotId: target.meal_slot_id,
          },
        );
        await refreshWeeklyPlan();
        void syncMealRemindersFromDatabase();
        const nextName =
          hydratedAllRecipesForAlternatives.value.find(r => r.id === nextRecipeId)?.name ??
          'Alternative';
        pantryCheckFeedbackMessage.value = `Geplante Mahlzeit durch „${nextName}“ ersetzt.`;
      } catch (err) {
        pantryCheckFeedbackError.value =
          err instanceof Error ? err.message : String(err);
      } finally {
        pantryCheckActionBusy.value = false;
      }
    };


    const getWeeklyShuffleSlotRecipe = (
      proposal: FlexibleShuffleProposal<Recipe>,
      mealSlotId: string,
    ): Recipe | null => proposal.recipesBySlotId[mealSlotId] ?? null;

    const getWeeklyShuffleUnavailableMessage = (
      reason?: ShuffleUnavailableReason,
    ): string => reason
      ? getShuffleUnavailableMessage(reason)
      : 'Für dieses Feld ist kein passendes Rezept vorhanden.';

    const hasWeeklyShuffleCandidates = (
      proposal: FlexibleShuffleProposal<Recipe>,
    ): boolean => Object.values(proposal.recipesBySlotId).some(Boolean);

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

    const persistShuffleMemberIds = (memberIds: string[]): void => {
      try {
        window.localStorage.setItem(
          SHUFFLE_SETTINGS_KEYS.memberIds,
          JSON.stringify(memberIds),
        );
      } catch {
        // Einstellungen bleiben in der aktuellen Sitzung aktiv.
      }
    };

    const activeShuffleMemberIds = computed((): string[] => {
      const availableIds = new Set(
        familyMembers.value.map(member => member.id),
      );
      return [
        ...new Set(shuffleFamilyMemberIds.value),
      ].filter(id => availableIds.has(id));
    });

    const activeShuffleFilterSummary = computed((): string => {
      let base: string;
      if (shuffleIgnoreFamilyPreferences.value) {
        base = 'Ohne Familienvorlieben (reiner Zufall)';
      } else if (familyMembers.value.length === 0) {
        base = 'Keine Familienmitglieder – neutrale Auswahl';
      } else if (activeShuffleMemberIds.value.length === 0) {
        const names = familyMembers.value.map(member => member.name);
        base = names.length <= 3
          ? `Alle (${names.join(', ')})`
          : `Gesamte Familie (${names.length} Personen)`;
      } else {
        const selectedSet = new Set(activeShuffleMemberIds.value);
        const names = familyMembers.value
          .filter(member => selectedSet.has(member.id))
          .map(member => member.name);
        base = names.join(', ');
      }

      if (excludeRecentlyCooked.value) {
        return `${base} · ohne letzte ${recentlyCookedDays.value} Tage`;
      }
      return base;
    });

    const closeWeeklyShuffleModal = (): void => {
      weeklyShuffleModalDate.value = null;
      pendingShuffleOverwrite.value = null;
    };

    const cancelShuffleOverwrite = (): void => {
      pendingShuffleOverwrite.value = null;
    };

    const buildShuffleSession = async (
      planDate: string,
    ): Promise<WeeklyShuffleSession> => {
      const ignoreFamilyPreferences = shuffleIgnoreFamilyPreferences.value;

      const memberIds = ignoreFamilyPreferences
        ? []
        : await resolveEffectiveShuffleMemberIds();

      const preferences =
        ignoreFamilyPreferences || memberIds.length === 0
          ? []
          : await familyRepository.getPreferencesForMembers(memberIds);

      const recentlyCookedRecipeIds = await getRecentlyCookedRecipeIds();
      const slotSpecs = buildActiveShuffleSlotsForDate(
        activeMealStructure.value,
        skippedMealIdsSetForDate(planDate),
      );

      return {
        proposals: createFlexibleShuffleProposals(
          slotSpecs,
          recipes.value,
          memberIds,
          preferences,
          {
            recentlyCookedRecipeIds,
            ignoreFamilyPreferences,
            categoriesById: recipeCategoriesById.value,
          },
        ),
        familyMemberIds: [...memberIds],
        preferences: [...preferences],
        recentlyCookedRecipeIds: [...recentlyCookedRecipeIds],
        ignoreFamilyPreferences,
        confirmedKey: null,
      };
    };

    const refreshOpenShuffleSessionsAfterFilterChange = async (): Promise<void> => {
      const openDate = weeklyShuffleModalDate.value;
      pendingShuffleOverwrite.value = null;

      if (!openDate) {
        weeklyShuffleSessions.value = {};
        return;
      }

      weeklyShuffleBusy.value = true;
      weeklyError.value = null;

      try {
        const existingDates = Object.keys(weeklyShuffleSessions.value).filter(
          date =>
            canShufflePlanDate(date) &&
            buildActiveShuffleSlotsForDate(
              activeMealStructure.value,
              skippedMealIdsSetForDate(date),
            ).length > 0,
        );
        const targetDates = existingDates.includes(openDate)
          ? existingDates
          : [openDate];

        const nextSessions: Record<string, WeeklyShuffleSession> = {};
        for (const date of targetDates) {
          nextSessions[date] = await buildShuffleSession(date);
        }
        weeklyShuffleSessions.value = nextSessions;
      } catch (err) {
        weeklyError.value =
          'Vorschläge konnten nicht aktualisiert werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyShuffleBusy.value = false;
      }
    };

    const persistShuffleSetting = (key: string, value: string): void => {
      try {
        window.localStorage.setItem(key, value);
      } catch {
        // Einstellungen bleiben in der aktuellen Sitzung aktiv.
      }
    };

    const toggleShuffleMemberInline = (memberId: string): void => {
      if (weeklyBusy.value || weeklyShuffleBusy.value) return;

      if (shuffleIgnoreFamilyPreferences.value) {
        shuffleIgnoreFamilyPreferences.value = false;
        persistShuffleSetting(SHUFFLE_SETTINGS_KEYS.ignorePreferences, 'false');
      }

      const current = activeShuffleMemberIds.value;
      const next = current.includes(memberId)
        ? current.filter(id => id !== memberId)
        : [...current, memberId];

      shuffleFamilyMemberIds.value = next;
      persistShuffleMemberIds(next);
      void refreshOpenShuffleSessionsAfterFilterChange();
    };

    const selectAllShuffleMembers = (): void => {
      if (weeklyBusy.value || weeklyShuffleBusy.value) return;

      shuffleIgnoreFamilyPreferences.value = false;
      persistShuffleSetting(SHUFFLE_SETTINGS_KEYS.ignorePreferences, 'false');
      shuffleFamilyMemberIds.value = [];
      persistShuffleMemberIds([]);
      void refreshOpenShuffleSessionsAfterFilterChange();
    };

    const toggleShuffleIgnorePreferences = (): void => {
      if (weeklyBusy.value || weeklyShuffleBusy.value) return;

      const next = !shuffleIgnoreFamilyPreferences.value;
      shuffleIgnoreFamilyPreferences.value = next;
      persistShuffleSetting(
        SHUFFLE_SETTINGS_KEYS.ignorePreferences,
        String(next),
      );
      void refreshOpenShuffleSessionsAfterFilterChange();
    };

    const toggleExcludeRecentlyCooked = (event: Event): void => {
      if (weeklyBusy.value || weeklyShuffleBusy.value) return;

      const checked = (event.target as HTMLInputElement).checked;
      excludeRecentlyCooked.value = checked;
      persistShuffleSetting(
        SHUFFLE_SETTINGS_KEYS.excludeRecentlyCooked,
        String(checked),
      );
      void refreshOpenShuffleSessionsAfterFilterChange();
    };

    const changeRecentlyCookedDays = (event: Event): void => {
      if (weeklyBusy.value || weeklyShuffleBusy.value) return;

      const allowedPeriods = [3, 5, 7, 10, 14];
      const parsed = Number((event.target as HTMLSelectElement).value);
      const nextDays = allowedPeriods.includes(parsed) ? parsed : 7;
      recentlyCookedDays.value = nextDays;
      persistShuffleSetting(
        SHUFFLE_SETTINGS_KEYS.recentlyCookedDays,
        String(nextDays),
      );
      void refreshOpenShuffleSessionsAfterFilterChange();
    };

    /**
     * Liefert die für Shuffle wirksamen Familienmitglieder:
     * - Ohne manuelle Auswahl (leeres Array) = alle vorhandenen Familienmitglieder.
     * - Mit manueller Auswahl = ausschließlich die ausgewählten Personen.
     * - Wenn keine Familienmitglieder angelegt sind = leeres Array (kein Fehler).
     */
    const resolveEffectiveShuffleMemberIds = async (): Promise<string[]> => {
      if (familyMembers.value.length === 0) {
        await loadFamilyMembers();
      }

      const validSelectedIds = activeShuffleMemberIds.value;
      if (validSelectedIds.length !== shuffleFamilyMemberIds.value.length) {
        shuffleFamilyMemberIds.value = validSelectedIds;
      }

      if (validSelectedIds.length > 0) {
        return [...validSelectedIds];
      }

      return familyMembers.value.map(member => member.id);
    };

    const canShufflePlanDay = (day: WeeklyPlanDay): boolean =>
      canShufflePlanDate(day.plan_date) &&
      buildActiveShuffleSlotsForDate(
        activeMealStructure.value,
        skippedMealIdsSetForDate(day.plan_date),
      ).length > 0;

    const hasShuffleableWeeklyDays = computed(() =>
      (weeklyPlan.value?.days ?? []).some(
        day => canShufflePlanDay(day),
      ),
    );

    const startWeeklyShuffleForWeek = async (): Promise<void> => {
      const plan = weeklyPlan.value;

      if (
        !plan ||
        weeklyBusy.value ||
        weeklyShuffleBusy.value
      ) return;

      const daysToPrepare = plan.days.filter(
        day => canShufflePlanDay(day),
      );

      if (daysToPrepare.length === 0) {
        weeklyError.value =
          activeMealStructure.value.length === 0
            ? 'Aktuell ist keine aktive Mahlzeit mit Gerichtsfeldern konfiguriert.'
            : 'In dieser Kalenderwoche liegen keine planbaren Tage mehr.';
        return;
      }

      weeklyShuffleBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;
      pendingShuffleOverwrite.value = null;

      try {
        const nextSessions: Record<string, WeeklyShuffleSession> = {};
        for (const day of daysToPrepare) {
          nextSessions[day.plan_date] = await buildShuffleSession(day.plan_date);
        }
        weeklyShuffleSessions.value = nextSessions;

        const preferredDay =
          selectedWeeklyDay.value &&
          canShufflePlanDay(selectedWeeklyDay.value)
            ? selectedWeeklyDay.value
            : daysToPrepare[0];

        const preferredOffset = plan.days.findIndex(
          day => day.plan_date === preferredDay.plan_date,
        );
        if (preferredOffset >= 0) {
          weeklyWindowOffset.value = Math.min(4, Math.max(0, preferredOffset));
          selectedWeeklyDate.value = preferredDay.plan_date;
        }
        weeklyShuffleModalDate.value = preferredDay.plan_date;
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

      if (!canShufflePlanDay(day)) {
        weeklyError.value =
          'Für diesen Tag sind keine aktiven, nicht ausgelassenen Mahlzeiten vorhanden.';
        return;
      }

      weeklyShuffleBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;
      pendingShuffleOverwrite.value = null;
      weeklyRecipePicker.value = null;
      weeklyExpandedSlots.value = {};

      try {
        const session = await buildShuffleSession(day.plan_date);

        weeklyShuffleSessions.value = {
          ...weeklyShuffleSessions.value,
          [day.plan_date]: session,
        };
        weeklyShuffleModalDate.value = day.plan_date;
      } catch (err) {
        weeklyError.value =
          'Zufallsvorschläge konnten nicht erstellt werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyShuffleBusy.value = false;
      }
    };

    const startWeeklyShuffleForSelectedDay = async (): Promise<void> => {
      const targetDay = selectedWeeklyDay.value;
      if (!targetDay || weeklyBusy.value || weeklyShuffleBusy.value) {
        return;
      }
      await startWeeklyShuffle(targetDay);
    };

    const rerollWeeklyShuffleDay = async (
      planDate: string,
    ): Promise<void> => {
      if (
        weeklyBusy.value ||
        weeklyShuffleBusy.value ||
        !canShufflePlanDate(planDate)
      ) {
        return;
      }

      weeklyShuffleBusy.value = true;
      weeklyError.value = null;
      pendingShuffleOverwrite.value = null;

      try {
        const session = await buildShuffleSession(planDate);
        weeklyShuffleSessions.value = {
          ...weeklyShuffleSessions.value,
          [planDate]: session,
        };
      } catch (err) {
        weeklyError.value =
          'Neue Vorschläge konnten nicht erstellt werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyShuffleBusy.value = false;
      }
    };

    const selectWeeklyShuffleModalDay = (planDate: string): void => {
      if (weeklyBusy.value || weeklyShuffleBusy.value || !weeklyPlan.value) {
        return;
      }
      if (!weeklyShuffleSessions.value[planDate]) return;

      const dayIndex = weeklyPlan.value.days.findIndex(
        day => day.plan_date === planDate,
      );
      if (dayIndex >= 0) {
        weeklyWindowOffset.value = Math.min(4, Math.max(0, dayIndex));
        selectedWeeklyDate.value = planDate;
      }
      weeklyShuffleModalDate.value = planDate;
      pendingShuffleOverwrite.value = null;
      weeklyError.value = null;
    };

    const reshuffleWeeklyProposalCategory = (
      planDate: string,
      proposalKey: ShuffleProposalKey,
      mealSlotId: string,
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

      const remixed = reshuffleFlexibleProposalSlot(
        proposal,
        mealSlotId,
        recipes.value,
        session.familyMemberIds,
        session.preferences,
        {
          recentlyCookedRecipeIds: session.recentlyCookedRecipeIds,
          ignoreFamilyPreferences: session.ignoreFamilyPreferences,
          categoriesById: recipeCategoriesById.value,
        },
      );

      weeklyShuffleSessions.value = {
        ...weeklyShuffleSessions.value,
        [planDate]: {
          ...session,
          proposals: session.proposals.map(item =>
            item.key === proposalKey ? remixed : item,
          ),
        },
      };

      weeklyError.value = null;
    };

    const acceptWeeklyShuffleProposal = async (
      day: WeeklyPlanDay,
      proposal: FlexibleShuffleProposal<Recipe>,
      confirmedOverwrite = false,
    ): Promise<void> => {
      if (!weeklyPlan.value || weeklyBusy.value || weeklyShuffleBusy.value) {
        return;
      }

      const session = weeklyShuffleSessions.value[day.plan_date];

      if (
        !session ||
        !canShufflePlanDate(day.plan_date)
      ) {
        return;
      }

      const items: PlannedMenuItemInput[] = [];
      for (const spec of proposal.slots) {
        const recipe = proposal.recipesBySlotId[spec.mealSlotId];
        if (!recipe) continue;
        items.push({
          slot: spec.slotKey,
          mealTypeId: spec.mealTypeId,
          mealSlotId: spec.mealSlotId,
          recipeId: recipe.id,
          servings: getDefaultRecipeServings(recipe),
          memberIds: [],
        });
      }

      if (items.length === 0) {
        weeklyError.value =
          'Dieser Vorschlag enthält kein passendes Gericht und kann nicht übernommen werden.';
        return;
      }

      const existingPlanned = day.planned_items.filter(
        item => item.status === 'planned',
      );

      if (existingPlanned.length > 0 && !confirmedOverwrite) {
        pendingShuffleOverwrite.value = {
          planDate: day.plan_date,
          proposal,
          existingItems: existingPlanned.map(item => {
            const found = findMealAndSlotById(item.meal_slot_id);
            const slotLabel = found
              ? `${found.meal.name} · ${found.slot.name}`
              : resolveLegacySlotLabel(item.slot);
            return {
              slotLabel,
              recipeName: recipeNameForId(item.recipe_id),
            };
          }),
          hasCookedItems: day.planned_items.some(
            item => item.status === 'cooked',
          ),
        };
        weeklyError.value = null;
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
          confirmedOverwrite,
        );

        const nextSessions = { ...weeklyShuffleSessions.value };
        delete nextSessions[day.plan_date];
        weeklyShuffleSessions.value = nextSessions;

        closeWeeklyShuffleModal();

        weeklySuccess.value = confirmedOverwrite
          ? `Alte Planung gelöscht: Vorschlag ${proposal.key} wurde für ${formatWeeklyDay(day.plan_date)} übernommen.`
          : `Vorschlag ${proposal.key} wurde für ${formatWeeklyDay(day.plan_date)} übernommen.`;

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

        void syncMealRemindersFromDatabase();
      } catch (err) {
        weeklyError.value =
          'Der Vorschlag konnte nicht übernommen werden: ' +
          (err instanceof Error ? err.message : String(err));
      } finally {
        weeklyBusy.value = false;
      }
    };

    const loadCookingHistoryPhotos = async (
      entries: CookingHistoryEntry[],
    ): Promise<void> => {
      const missingIds = [...new Set(
        entries
          .map(entry => entry.photo_id)
          .filter((id): id is string =>
            typeof id === 'string' &&
            id.length > 0 &&
            !cookingEventPhotoPreviews.value[id],
          ),
      )];

      if (missingIds.length === 0) return;

      const loaded: Record<string, string> = {};
      for (const mediaId of missingIds) {
        try {
          loaded[mediaId] = await photoService.loadPhotoAsDataUrl(mediaId);
        } catch {
          // Falls ein Event-Foto nicht lesbar ist, greift der Rezeptfoto-Fallback.
        }
      }

      if (Object.keys(loaded).length > 0) {
        cookingEventPhotoPreviews.value = {
          ...cookingEventPhotoPreviews.value,
          ...loaded,
        };
      }
    };

    const getHistoryEntryPhoto = (entry: CookingHistoryEntry): string | null => {
      if (entry.photo_id) {
        const eventPhoto = cookingEventPhotoPreviews.value[entry.photo_id];
        if (eventPhoto) return eventPhoto;
      }
      return recipePhotoPreviews.value[entry.recipe_id] ?? null;
    };

    const loadCookingHistory = async (): Promise<void> => {
      cookingHistoryLoading.value = true;
      cookingHistoryError.value = null;

      try {
        cookingHistory.value =
          await cookingHistoryRepository.getRecentHistory();
        cookingConsumptionsByEventId.value =
          await cookingConsumptionService
            .getConsumptionsByEventIds(cookingHistory.value.map(e => e.id))
            .catch(() => ({}));
        nextTimeNotesByEventId.value =
          await recipeNextTimeNotesRepo
            .listByCookingEventIds(cookingHistory.value.map(e => e.id))
            .catch(() => ({}));
        void loadCookingHistoryPhotos(cookingHistory.value);
        void refreshAllLatestCookedDates();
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
      historySubTab.value = 'calendar';
      historyViewLevel.value = 'day';
      historyCalendarMonth.value = today.slice(0, 7);
      selectedHistoryWeekStart.value = getHistoryWeekStart(today);
      selectedHistoryDate.value = today;
      historySearchQuery.value = '';
      showManualHistoryForm.value = false;
      cookingHistorySuccess.value = null;
      cookingHistoryError.value = null;
      historyDeleteTargetId.value = null;
      cancelEditCookingHistoryEntry();
      void loadCookingHistory();
      if (familyMembers.value.length === 0) {
        void loadFamilyMembers();
      }
    };

    const openRecipeById = async (recipeId: string): Promise<void> => {
      const candidate =
        recipes.value.find(item => item.id === recipeId) ??
        archivedRecipes.value.find(item => item.id === recipeId) ??
        (await repository.getById(recipeId));

      if (!candidate) {
        cookingHistoryError.value =
          'Das zugehörige Rezept konnte nicht gefunden werden.';
        return;
      }

      await openRecipe(candidate);
    };

    const openHistoryDateFromSearch = (cookedAtIso: string): void => {
      const dateKey = getHistoryDateKey(cookedAtIso) || cookedAtIso.slice(0, 10);
      if (!dateKey) return;
      historySearchQuery.value = '';
      openHistoryDay(dateKey);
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

    const clearManualHistoryPhoto = async (): Promise<void> => {
      const staged = manualHistoryPhotoAsset.value;
      manualHistoryPhotoAsset.value = null;
      manualHistoryPhotoPreview.value = null;
      if (staged) {
        try {
          await photoService.deletePhoto(staged.mediaId);
        } catch {
          // Nicht verknüpfte Temp-Datei wird ignoriert, falls bereits gelöscht.
        }
      }
    };

    const pickManualHistoryPhoto = async (
      sourceType: 'camera' | 'gallery',
    ): Promise<void> => {
      if (photoBusy.value || cookingHistoryBusy.value) return;
      photoBusy.value = true;
      cookingHistoryError.value = null;
      try {
        const asset =
          sourceType === 'camera'
            ? await photoService.capturePhoto()
            : await photoService.selectPhoto();
        if (!asset) return;

        const preview = await photoService.loadPhotoAsDataUrl(asset.mediaId);
        await clearManualHistoryPhoto();
        manualHistoryPhotoAsset.value = asset;
        manualHistoryPhotoPreview.value = preview;
      } catch (err) {
        cookingHistoryError.value =
          'Kochfoto konnte nicht übernommen werden: ' +
          getPhotoErrorMessage(err);
      } finally {
        photoBusy.value = false;
      }
    };

    const openManualHistoryForm = (): void => {
      cookingHistoryError.value = null;
      cookingHistorySuccess.value = null;
      manualHistoryConfirmEnable.value = false;
      manualHistoryMappings.value = {};
      void loadPantryCatalog();
      void loadPantryCookingSettings().then(() => {
        manualHistoryDeductPantry.value = pantryCookingSettings.value.enabled;
      });
      manualHistoryDeductPantry.value = pantryCookingSettings.value.enabled;
      showManualHistoryForm.value = true;
    };

    const closeManualHistoryForm = (): void => {
      void clearManualHistoryPhoto();
      manualHistoryMappings.value = {};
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
      manualHistoryMappings.value = {};
    };

    const addManualCookingHistoryEntry = async (): Promise<void> => {
      if (cookingHistoryBusy.value) return;

      const listRecipe = recipes.value.find(
        item => item.id === manualHistoryRecipeId.value
      );

      if (!listRecipe) {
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
        const fullRecipe = (await repository.getById(listRecipe.id)) ?? listRecipe;
        const canDeduct =
          manualHistoryDeductPantry.value &&
          (pantryCookingSettings.value.confirmedAt !== null ||
            manualHistoryConfirmEnable.value);
        const mappingList = Object.values(manualHistoryMappings.value);

        const eventId = await cookingHistoryRepository.createManualEvent(fullRecipe.id, {
          cookedAt: manualHistoryCookedAt.value,
          servings,
          cookedByMemberId: manualHistoryCookedByMemberId.value || null,
          note: manualHistoryNote.value,
          photoAsset: manualHistoryPhotoAsset.value,
          pantryDeduction: canDeduct
            ? {
                enabled: true,
                recipe: fullRecipe,
                mappings: mappingList,
                confirmEnableSettings: manualHistoryConfirmEnable.value,
              }
            : undefined,
        });

        await loadPantryCookingSettings();
        await loadPantryCatalog();
        await pantryViewRef.value?.refreshData();
        if (mappingList.some(m => m.persistToRecipe)) {
          await loadRecipes();
        }
        await loadCookingHistory();

        let successText = `${fullRecipe.name} wurde in der Kochhistorie gespeichert.`;
        if (canDeduct) {
          const summary = await cookingConsumptionService.getSummaryForEvent(eventId);
          if (
            summary.compactMessage &&
            (pantryCookingSettings.value.showCompactSummary || summary.shortfallCount > 0)
          ) {
            successText = `${successText} ${summary.compactMessage}`;
          }
        }
        cookingHistorySuccess.value = successText;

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
        manualHistoryNote.value = '';
        manualHistoryPhotoAsset.value = null;
        manualHistoryPhotoPreview.value = null;
        manualHistoryMappings.value = {};
        manualHistoryConfirmEnable.value = false;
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
      historyEditNote.value = entry.note ?? '';
      historyEditPhotoAsset.value = null;
      historyEditPhotoChanged.value = false;
      historyEditPhotoPreview.value = entry.photo_id
        ? cookingEventPhotoPreviews.value[entry.photo_id] ?? null
        : null;

      if (entry.photo_id && !historyEditPhotoPreview.value) {
        const targetId = entry.id;
        void photoService
          .loadPhotoAsDataUrl(entry.photo_id)
          .then(url => {
            if (
              historyEditTargetId.value === targetId &&
              !historyEditPhotoChanged.value
            ) {
              historyEditPhotoPreview.value = url;
            }
          })
          .catch(() => {
            // Vorschau bleibt leer, falls nicht lesbar.
          });
      }

      cookingHistoryError.value = null;
    };

    const pickEditHistoryPhoto = async (
      sourceType: 'camera' | 'gallery',
    ): Promise<void> => {
      if (photoBusy.value || cookingHistoryBusy.value) return;
      photoBusy.value = true;
      cookingHistoryError.value = null;
      try {
        const asset =
          sourceType === 'camera'
            ? await photoService.capturePhoto()
            : await photoService.selectPhoto();
        if (!asset) return;

        const preview = await photoService.loadPhotoAsDataUrl(asset.mediaId);
        const previousStaged = historyEditPhotoAsset.value;
        historyEditPhotoAsset.value = asset;
        historyEditPhotoPreview.value = preview;
        historyEditPhotoChanged.value = true;
        if (previousStaged) {
          await photoService.deletePhoto(previousStaged.mediaId).catch(() => {});
        }
      } catch (err) {
        cookingHistoryError.value =
          'Kochfoto konnte nicht übernommen werden: ' +
          getPhotoErrorMessage(err);
      } finally {
        photoBusy.value = false;
      }
    };

    const clearEditHistoryPhoto = (): void => {
      const staged = historyEditPhotoAsset.value;
      historyEditPhotoAsset.value = null;
      historyEditPhotoPreview.value = null;
      historyEditPhotoChanged.value = true;
      if (staged) {
        void photoService.deletePhoto(staged.mediaId).catch(() => {});
      }
    };

    const cancelEditCookingHistoryEntry = (): void => {
      const staged = historyEditPhotoAsset.value;
      if (staged) {
        void photoService.deletePhoto(staged.mediaId).catch(() => {});
      }
      historyEditTargetId.value = null;
      historyEditCookedAt.value = '';
      historyEditServings.value = '';
      historyEditCookedByMemberId.value = '';
      historyEditNote.value = '';
      historyEditPhotoAsset.value = null;
      historyEditPhotoPreview.value = null;
      historyEditPhotoChanged.value = false;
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

      const photoChanged = historyEditPhotoChanged.value;
      const previousPhotoId = entry.photo_id;

      try {
        const updated = await cookingHistoryRepository.updateEvent(
          entry.id,
          {
            cookedAt: cookedAt.toISOString(),
            servings,
            cookedByMemberId:
              historyEditCookedByMemberId.value || null,
            note: historyEditNote.value,
            ...(photoChanged
              ? historyEditPhotoAsset.value
                ? { photoAsset: historyEditPhotoAsset.value }
                : { photoId: null }
              : {}),
          },
        );

        if (!updated) {
          cookingHistoryError.value =
            'Der Historieneintrag wurde nicht mehr gefunden.';
          return;
        }

        // Nach dem Commit ist die staged Datei übernommen, daher nicht beim Schließen löschen.
        historyEditPhotoAsset.value = null;

        cookingHistory.value =
          await cookingHistoryRepository.getRecentHistory();
        void loadCookingHistoryPhotos(cookingHistory.value);
        void refreshAllLatestCookedDates();

        cancelEditCookingHistoryEntry();

        if (photoChanged && previousPhotoId) {
          await cleanupDetachedPhoto(previousPhotoId).catch(() => {});
        }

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
        const deleteResult =
          await cookingHistoryRepository.deleteUnlinkedEventDetailed(entry.id);

        if (!deleteResult.deleted) {
          cookingHistorySuccess.value =
            'Der Eintrag war bereits nicht mehr vorhanden.';
        } else {
          cookingHistorySuccess.value =
            deleteResult.restoredItemNames.length > 0
              ? `Historieneintrag wurde gelöscht. Vorrat wieder gutgeschrieben: ${deleteResult.restoredItemNames.join(', ')}.`
              : 'Historieneintrag wurde gelöscht.';
          if (entry.photo_id) {
            await cleanupDetachedPhoto(entry.photo_id).catch(() => {});
          }
        }

        historyDeleteTargetId.value = null;
        await loadPantryCatalog();
        await pantryViewRef.value?.refreshData();
        await loadCookingHistory();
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

      // Immer die aktuelle Woche laden und auf heute fokussieren.
      weeklyWeekStartDate.value = getCurrentMondayIso();
      void loadWeeklyPlan(getCurrentLocalDateIso());
      void loadPantryCatalog();
      void loadAlternativeRecipePool();
      void refreshShoppingCount();
    };

    const openTodayPlannedRecipe = async (
      mealSlotId: string,
    ): Promise<void> => {
      const item = getTodayDisplayedPlanItem(mealSlotId);
      if (!item) return;

      const recipe =
        recipes.value.find(candidate => candidate.id === item.recipe_id) ??
        archivedRecipes.value.find(candidate => candidate.id === item.recipe_id);

      if (!recipe) {
        weeklyError.value =
          'Das Rezept dieses Planeintrags konnte nicht gefunden werden.';
        return;
      }

      const foundMeal = findMealAndSlotById(item.meal_slot_id);
      const mealLabel = foundMeal
        ? `${foundMeal.meal.name} · ${foundMeal.slot.name}`
        : resolveLegacySlotLabel(item.slot);

      await openRecipe(recipe, item.servings, {
        plannedItemId: item.status === 'planned' ? item.id : null,
        mealLabel,
      });
    };

    const loadWeekTemplates = async (): Promise<void> => {
      try {
        weekTemplates.value = await weeklyTemplateRepository.listTemplates();
      } catch (err) {
        console.warn('Wochenvorlagen konnten nicht geladen werden:', err);
      }
    };

    const openWeeklyTemplateModal = (mode: 'templates' | 'save'): void => {
      templateModalMode.value = mode;
      weeklyTemplateError.value = null;
      weeklyApplyPreview.value = null;
      showTemplateModal.value = true;
      void loadWeekTemplates();
    };

    const closeWeeklyTemplateModal = (): void => {
      if (weeklyTemplateBusy.value) return;
      showTemplateModal.value = false;
      weeklyTemplateError.value = null;
      weeklyApplyPreview.value = null;
    };

    const saveWeeklyTemplateFromCurrentWeek = async (
      name: string,
    ): Promise<void> => {
      if (weeklyTemplateBusy.value) return;

      weeklyTemplateBusy.value = true;
      weeklyTemplateError.value = null;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        const saved = await weeklyTemplateRepository.saveTemplateFromWeek(
          weeklyWeekStartDate.value,
          name,
        );
        await loadWeekTemplates();
        showTemplateModal.value = false;
        weeklyApplyPreview.value = null;
        weeklySuccess.value =
          `Wochenvorlage „${saved.name}“ (${saved.items.length} ${saved.items.length === 1 ? 'Mahlzeit' : 'Mahlzeiten'}) wurde gespeichert.`;
      } catch (err) {
        weeklyTemplateError.value =
          err instanceof Error ? err.message : String(err);
      } finally {
        weeklyTemplateBusy.value = false;
      }
    };

    const renameWeeklyTemplate = async (
      templateId: string,
      name: string,
    ): Promise<void> => {
      if (weeklyTemplateBusy.value) return;

      weeklyTemplateBusy.value = true;
      weeklyTemplateError.value = null;

      try {
        await weeklyTemplateRepository.renameTemplate(templateId, name);
        await loadWeekTemplates();
      } catch (err) {
        weeklyTemplateError.value =
          err instanceof Error ? err.message : String(err);
      } finally {
        weeklyTemplateBusy.value = false;
      }
    };

    const deleteWeeklyTemplate = async (templateId: string): Promise<void> => {
      if (weeklyTemplateBusy.value) return;

      weeklyTemplateBusy.value = true;
      weeklyTemplateError.value = null;

      try {
        await weeklyTemplateRepository.deleteTemplate(templateId);
        await loadWeekTemplates();
      } catch (err) {
        weeklyTemplateError.value =
          err instanceof Error ? err.message : String(err);
      } finally {
        weeklyTemplateBusy.value = false;
      }
    };

    const analyzeWeeklyCopy = async (
      sourceWeekStartDate: string,
    ): Promise<void> => {
      if (weeklyTemplateBusy.value) return;

      weeklyTemplateBusy.value = true;
      weeklyTemplateError.value = null;

      try {
        weeklyApplyPreview.value =
          await weeklyTemplateRepository.analyzeWeekCopy(
            sourceWeekStartDate,
            weeklyWeekStartDate.value,
          );
      } catch (err) {
        weeklyTemplateError.value =
          err instanceof Error ? err.message : String(err);
      } finally {
        weeklyTemplateBusy.value = false;
      }
    };

    const analyzeWeeklyTemplateApply = async (
      templateId: string,
    ): Promise<void> => {
      if (weeklyTemplateBusy.value) return;

      weeklyTemplateBusy.value = true;
      weeklyTemplateError.value = null;

      try {
        weeklyApplyPreview.value =
          await weeklyTemplateRepository.analyzeTemplateApply(
            templateId,
            weeklyWeekStartDate.value,
          );
      } catch (err) {
        weeklyTemplateError.value =
          err instanceof Error ? err.message : String(err);
      } finally {
        weeklyTemplateBusy.value = false;
      }
    };

    const clearWeeklyApplyPreview = (): void => {
      if (weeklyTemplateBusy.value) return;
      weeklyApplyPreview.value = null;
      weeklyTemplateError.value = null;
    };

    const confirmWeeklyApplyPreview = async (
      strategy: WeekConflictStrategy,
    ): Promise<void> => {
      const preview = weeklyApplyPreview.value;
      if (!preview || weeklyTemplateBusy.value) return;

      weeklyTemplateBusy.value = true;
      weeklyTemplateError.value = null;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        const result = await weeklyTemplateRepository.applyPreviewToTargetWeek(
          preview,
          strategy,
        );
        await refreshWeeklyPlan();
        void syncMealRemindersFromDatabase();

        showTemplateModal.value = false;
        weeklyApplyPreview.value = null;

        const parts = [
          `${result.appliedCount} ${result.appliedCount === 1 ? 'Mahlzeit' : 'Mahlzeiten'} übernommen`,
        ];
        if (result.skippedConflictCount > 0) {
          parts.push(`${result.skippedConflictCount} belegte Plätze behalten`);
        }
        if (result.skippedCookedCount > 0) {
          parts.push(`${result.skippedCookedCount} gekochte Einträge geschützt`);
        }
        weeklySuccess.value = `${preview.sourceLabel}: ${parts.join(', ')}.`;
      } catch (err) {
        weeklyTemplateError.value =
          err instanceof Error ? err.message : String(err);
      } finally {
        weeklyTemplateBusy.value = false;
      }
    };

    const openWeeklyPlanView = (): void => {
      currentView.value = 'weekly';
      closeWeeklyShuffleModal();
      weeklyShuffleSessions.value = {};
      showTemplateModal.value = false;
      weeklyApplyPreview.value = null;
      weeklyTemplateError.value = null;

      // Beim Öffnen über das Hauptmenü mit der aktuellen Woche und dem heutigen Tag beginnen.
      weeklyWeekStartDate.value = getCurrentMondayIso();
      void loadWeeklyPlan(getCurrentLocalDateIso());
      void loadPantryCatalog();
      void refreshShoppingCount();
      void loadWeekTemplates();
    };

    const shiftWeeklyWeek = (weeks: number): void => {
      if (weeklyLoading.value || weeklyBusy.value || weeklyShuffleBusy.value) {
        return;
      }

      closeWeeklyShuffleModal();
      weeklyShuffleSessions.value = {};
      showTemplateModal.value = false;
      weeklyApplyPreview.value = null;
      weeklyTemplateError.value = null;
      weeklyWeekStartDate.value = addIsoDays(
        weeklyWeekStartDate.value,
        weeks * 7,
      );
      weeklyExpandedSlots.value = {};
      weeklyRecipePicker.value = null;
      weeklySuccess.value = null;
      weeklyError.value = null;

      void loadWeeklyPlan(getCurrentLocalDateIso());
    };

    const goToWeeklyToday = (): void => {
      if (weeklyLoading.value || weeklyBusy.value || weeklyShuffleBusy.value) {
        return;
      }

      closeWeeklyShuffleModal();
      weeklyShuffleSessions.value = {};
      showTemplateModal.value = false;
      weeklyApplyPreview.value = null;
      weeklyTemplateError.value = null;
      weeklyWeekStartDate.value = getCurrentMondayIso();
      weeklyExpandedSlots.value = {};
      weeklyRecipePicker.value = null;
      weeklySuccess.value = null;
      weeklyError.value = null;

      void loadWeeklyPlan(getCurrentLocalDateIso());
    };

    const selectWeeklyStripDay = (index: number): void => {
      const days = weeklyPlan.value?.days ?? [];
      const target = days[index];
      if (!target) return;

      selectedWeeklyDate.value = target.plan_date;
      if (index < weeklyWindowOffset.value) {
        weeklyWindowOffset.value = Math.min(4, Math.max(0, index));
      } else if (index > weeklyWindowOffset.value + 2) {
        weeklyWindowOffset.value = Math.min(4, Math.max(0, index - 2));
      }
    };

    const shiftWeeklyWindow = (amount: number): void => {
      const nextOffset = Math.min(
        4,
        Math.max(0, weeklyWindowOffset.value + amount),
      );
      weeklyWindowOffset.value = nextOffset;

      const nextSlice = (weeklyPlan.value?.days ?? []).slice(
        nextOffset,
        nextOffset + 3,
      );
      if (
        nextSlice.length > 0 &&
        !nextSlice.some(day => day.plan_date === selectedWeeklyDate.value)
      ) {
        selectedWeeklyDate.value = nextSlice[0].plan_date;
      }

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

    const openWeeklyRecipePicker = (
      day: WeeklyPlanDay,
      meal: MealTypeWithSlots,
      slot: MealSlotRecord,
    ): void => {
      const key = weeklySlotKey(day.plan_date, slot.id);
      const existing = getWeeklyPlanItem(day, slot.id);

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

      const existingRecipe = existing
        ? recipes.value.find(item => item.id === existing.recipe_id) ?? null
        : null;

      weeklyServingsDraft.value = {
        ...weeklyServingsDraft.value,
        [key]: existing?.servings ?? getDefaultRecipeServings(existingRecipe),
      };

      weeklyPickerSearch.value = '';
      weeklyPickerCategoryFilter.value = 'slot';

      weeklyRecipePicker.value = {
        planDate: day.plan_date,
        mealTypeId: meal.id,
        mealSlotId: slot.id,
        slotKey: slot.slot_key,
        recipeId: existing?.recipe_id ?? null,
      };
      weeklyError.value = null;
    };

    const closeWeeklyRecipePicker = (): void => {
      weeklyRecipePicker.value = null;
      weeklyPickerSearch.value = '';
    };

    const chooseWeeklyRecipe = (recipe: Recipe): void => {
      const picker = weeklyRecipePicker.value;
      if (!picker || !weeklyPlan.value) return;

      const day = weeklyPlan.value.days.find(
        item => item.plan_date === picker.planDate,
      );

      if (!day) {
        weeklyRecipePicker.value = null;
        return;
      }

      const key = weeklySlotKey(picker.planDate, picker.mealSlotId);
      const existing = getWeeklyPlanItem(day, picker.mealSlotId);

      weeklyRecipeSelections.value = {
        ...weeklyRecipeSelections.value,
        [key]: recipe.id,
      };
      weeklyServingsDraft.value = {
        ...weeklyServingsDraft.value,
        [key]: existing && existing.recipe_id === recipe.id
          ? existing.servings
          : getDefaultRecipeServings(recipe),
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
      weeklyPickerSearch.value = '';
      weeklyPickerCategoryFilter.value = 'slot';
      weeklyRecipePicker.value = {
        ...weeklyRecipePicker.value,
        recipeId: null,
      };
      weeklyError.value = null;
    };

    const isWeeklySlotEditorOpen = (
      date: string,
      mealSlotId: string,
    ): boolean => Boolean(
      weeklyExpandedSlots.value[weeklySlotKey(date, mealSlotId)],
    );

    const toggleWeeklySlotEditor = (
      day: WeeklyPlanDay,
      mealSlotId: string,
    ): void => {
      const key = weeklySlotKey(day.plan_date, mealSlotId);
      const isExpanded = isWeeklySlotEditorOpen(day.plan_date, mealSlotId);

      if (!isExpanded) {
        const existing = getWeeklyPlanItem(day, mealSlotId);

        weeklyRecipeSelections.value = {
          ...weeklyRecipeSelections.value,
          [key]: existing?.recipe_id ?? '',
        };

        weeklyServingsDraft.value = {
          ...weeklyServingsDraft.value,
          [key]: existing?.servings ?? weeklyServingsValue(day, mealSlotId),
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
      mealSlotId: string,
    ): void => {
      const key = weeklySlotKey(date, mealSlotId);
      const selections = { ...weeklyRecipeSelections.value };
      const servings = { ...weeklyServingsDraft.value };

      delete selections[key];
      delete servings[key];

      weeklyRecipeSelections.value = selections;
      weeklyServingsDraft.value = servings;
      weeklyExpandedSlots.value = {
        ...weeklyExpandedSlots.value,
        [key]: false,
      };
    };

    const setWeeklyRecipeSelection = (
      date: string,
      mealSlotId: string,
      event: Event,
    ): void => {
      const key = weeklySlotKey(date, mealSlotId);
      const recipeId = (event.target as HTMLSelectElement).value;
      weeklyRecipeSelections.value[key] = recipeId;

      const recipe = recipes.value.find(item => item.id === recipeId);
      if (recipe) {
        weeklyServingsDraft.value[key] = getDefaultRecipeServings(recipe);
      }
    };

    const setWeeklyServings = (
      date: string,
      mealSlotId: string,
      event: Event,
    ): void => {
      const key = weeklySlotKey(date, mealSlotId);
      const value = Number((event.target as HTMLInputElement).value);

      if (Number.isFinite(value)) {
        weeklyServingsDraft.value[key] = value;
      }
    };

    const saveWeeklyPlanItem = async (
      day: WeeklyPlanDay,
      mealSlotId: string,
    ): Promise<void> => {
      if (!weeklyPlan.value || weeklyBusy.value) return;

      const recipeId = weeklyRecipeSelectionValue(day, mealSlotId);
      if (!recipeId) {
        weeklyError.value = 'Bitte zuerst ein Rezept auswählen.';
        return;
      }

      const servings = Number(weeklyServingsValue(day, mealSlotId));

      if (!Number.isInteger(servings) || servings < 1 || servings > 100) {
        weeklyError.value =
          'Die Portionszahl muss eine ganze Zahl zwischen 1 und 100 sein.';
        return;
      }

      const resolved = findMealAndSlotById(mealSlotId);
      const slotKey =
        resolved?.slot.slot_key ??
        weeklyRecipePicker.value?.slotKey ??
        'main';
      const mealTypeId =
        resolved?.meal.id ?? weeklyRecipePicker.value?.mealTypeId;

      weeklyBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        await weeklyRepository.savePlannedItem(
          weeklyPlan.value.id,
          day.plan_date,
          slotKey,
          recipeId,
          servings,
          [],
          {
            mealTypeId,
            mealSlotId,
          },
        );

        await refreshWeeklyPlan();
        void syncMealRemindersFromDatabase();

        const key = weeklySlotKey(day.plan_date, mealSlotId);
        const selections = { ...weeklyRecipeSelections.value };
        const servingsDraft = { ...weeklyServingsDraft.value };

        delete selections[key];
        delete servingsDraft[key];

        weeklyRecipeSelections.value = selections;
        weeklyServingsDraft.value = servingsDraft;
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
      mealSlotId: string,
    ): Promise<void> => {
      if (weeklyBusy.value) return;

      const existing = getWeeklyPlanItem(day, mealSlotId);
      if (!existing) return;

      weeklyBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        await weeklyRepository.removePlannedItem(existing.id);
        await refreshWeeklyPlan();
        void syncMealRemindersFromDatabase();
        weeklyRecipePicker.value = null;

        const key = weeklySlotKey(day.plan_date, mealSlotId);
        delete weeklyRecipeSelections.value[key];
        delete weeklyServingsDraft.value[key];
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

    const clearMarkCookedPhoto = async (): Promise<void> => {
      const staged = markCookedPhotoAsset.value;
      markCookedPhotoAsset.value = null;
      markCookedPhotoPreview.value = null;
      if (staged) {
        await photoService.deletePhoto(staged.mediaId).catch(() => {});
      }
    };

    const pickMarkCookedPhoto = async (
      sourceType: 'camera' | 'gallery',
    ): Promise<void> => {
      if (photoBusy.value || weeklyBusy.value) return;
      photoBusy.value = true;
      weeklyError.value = null;
      try {
        const asset =
          sourceType === 'camera'
            ? await photoService.capturePhoto()
            : await photoService.selectPhoto();
        if (!asset) return;

        const preview = await photoService.loadPhotoAsDataUrl(asset.mediaId);
        await clearMarkCookedPhoto();
        markCookedPhotoAsset.value = asset;
        markCookedPhotoPreview.value = preview;
      } catch (err) {
        weeklyError.value =
          'Kochfoto konnte nicht übernommen werden: ' +
          getPhotoErrorMessage(err);
      } finally {
        photoBusy.value = false;
      }
    };

    const closeMarkCookedDialog = (): void => {
      if (weeklyBusy.value || photoBusy.value) return;
      void clearMarkCookedPhoto();
      markCookedDialogTarget.value = null;
    };

    const markWeeklyPlanItemCooked = async (
      day: WeeklyPlanDay,
      mealSlotId: string,
    ): Promise<void> => {
      if (weeklyBusy.value) return;

      const item = getWeeklyPlanItem(day, mealSlotId);
      if (!item) return;

      if (familyMembers.value.length === 0) {
        void loadFamilyMembers();
      }

      weeklyError.value = null;
      weeklySuccess.value = null;
      markCookedPhotoAsset.value = null;
      markCookedPhotoPreview.value = null;

      await Promise.all([loadPantryCatalog(), loadPantryCookingSettings()]);
      const resolvedRecipe =
        (await repository.getById(item.recipe_id)) ??
        recipes.value.find(r => r.id === item.recipe_id) ??
        archivedRecipes.value.find(r => r.id === item.recipe_id);

      if (!resolvedRecipe) {
        weeklyError.value = 'Das zugehörige Rezept konnte nicht geladen werden.';
        return;
      }

      const foundMeal = findMealAndSlotById(item.meal_slot_id);
      const mealLabel = foundMeal
        ? `${foundMeal.meal.name} · ${foundMeal.slot.name}`
        : resolveLegacySlotLabel(item.slot);

      markCookedDialogTarget.value = {
        mode: 'planned',
        itemId: item.id,
        recipe: resolvedRecipe,
        recipeName: resolvedRecipe.name || recipeNameForId(item.recipe_id),
        servings: item.servings,
        mealLabel,
      };
    };

    const openCookConfirmForRecipe = async (recipe: Recipe): Promise<void> => {
      if (weeklyBusy.value) return;
      if (familyMembers.value.length === 0) {
        void loadFamilyMembers();
      }
      weeklyError.value = null;
      weeklySuccess.value = null;
      detailExportNotice.value = null;
      markCookedPhotoAsset.value = null;
      markCookedPhotoPreview.value = null;

      await Promise.all([loadPantryCatalog(), loadPantryCookingSettings()]);
      const fullRecipe = (await repository.getById(recipe.id)) ?? recipe;
      const initialServings =
        selectedRecipe.value?.id === fullRecipe.id
          ? effectiveTargetServings.value || fullRecipe.default_servings || 4
          : fullRecipe.default_servings || 4;

      markCookedDialogTarget.value = {
        mode: 'direct',
        itemId: null,
        recipe: fullRecipe,
        recipeName: fullRecipe.name,
        servings: initialServings,
      };
    };

    const confirmMarkCookedDialog = async (
      payload: CookConfirmPayload,
    ): Promise<void> => {
      const target = markCookedDialogTarget.value;
      if (!target || weeklyBusy.value || photoBusy.value) return;

      weeklyBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        const canDeduct =
          payload.deductPantry &&
          (pantryCookingSettings.value.confirmedAt !== null ||
            payload.confirmEnableSettings);

        const pantryDeductionOpt = canDeduct
          ? {
              enabled: true,
              recipe: target.recipe,
              mappings: payload.mappings,
              confirmEnableSettings: payload.confirmEnableSettings,
            }
          : undefined;

        let eventId: string;
        if (target.mode === 'planned' && target.itemId) {
          eventId = await cookingHistoryRepository.markPlannedItemCooked(
            target.itemId,
            {
              servings: payload.servings,
              cookedByMemberId: payload.memberId,
              photoAsset: markCookedPhotoAsset.value,
              pantryDeduction: pantryDeductionOpt,
            },
          );
        } else {
          eventId = await cookingHistoryRepository.createManualEvent(
            target.recipe.id,
            {
              cookedAt: new Date().toISOString(),
              servings: payload.servings,
              cookedByMemberId: payload.memberId,
              photoAsset: markCookedPhotoAsset.value,
              pantryDeduction: pantryDeductionOpt,
            },
          );
        }

        const wasDirectMode = target.mode === 'direct';
        markCookedDialogTarget.value = null;
        markCookedPhotoAsset.value = null;
        markCookedPhotoPreview.value = null;

        await loadPantryCookingSettings();
        await loadPantryCatalog();
        await pantryViewRef.value?.refreshData();
        if (payload.mappings.some(m => m.persistToRecipe)) {
          await loadRecipes();
          if (selectedRecipe.value?.id === target.recipe.id) {
            const refreshedRecipe = await repository.getById(target.recipe.id);
            if (refreshedRecipe) {
              selectedRecipe.value = refreshedRecipe;
            }
          }
        }
        await loadCookingHistory();
        void syncMealRemindersFromDatabase();

        let feedback = `${target.recipeName} wurde als gekocht markiert.`;
        if (canDeduct) {
          const summary = await cookingConsumptionService.getSummaryForEvent(eventId);
          if (
            summary.compactMessage &&
            (pantryCookingSettings.value.showCompactSummary || summary.shortfallCount > 0)
          ) {
            feedback = `${feedback} ${summary.compactMessage}`;
          }
        }

        if (wasDirectMode && selectedRecipe.value?.id === target.recipe.id) {
          detailExportNotice.value = feedback;
        }

        try {
          await refreshWeeklyPlan();
          weeklySuccess.value = feedback;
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
      mealSlotId: string,
    ): Promise<void> => {
      if (weeklyBusy.value) return;

      const item = getWeeklyDisplayedPlanItem(day, mealSlotId);
      if (!item || item.status !== 'cooked') return;

      weeklyBusy.value = true;
      weeklyError.value = null;
      weeklySuccess.value = null;

      try {
        const result =
          await cookingHistoryRepository.undoPlannedItemCookedDetailed(item.id);

        if (result.status === 'plan-not-found') {
          weeklyError.value =
            'Der ursprüngliche Planeintrag wurde nicht gefunden. ' +
            'Der Historieneintrag bleibt erhalten und wurde nicht gelöscht.';
          return;
        }

        if (result.status === 'not-cooked') {
          await refreshWeeklyPlan();
          weeklySuccess.value =
            'Der Planeintrag war bereits nicht mehr als gekocht markiert.';
          return;
        }

        await loadPantryCatalog();
        await pantryViewRef.value?.refreshData();
        await loadCookingHistory();

        try {
          await refreshWeeklyPlan();
          void syncMealRemindersFromDatabase();
          const restoreHint =
            result.restoredItemNames.length > 0
              ? ` Vorrat wieder gutgeschrieben: ${result.restoredItemNames.join(', ')}.`
              : '';
          weeklySuccess.value =
            'Die Gekocht-Markierung wurde rückgängig gemacht. ' +
            'Das Gericht ist wieder als geplant eingetragen.' +
            restoreHint;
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
        weeklyTemplateBusy.value ||
        cookingHistoryBusy.value ||
        cookingModeBusy.value ||
        servingsSaveBusy.value
      ) {
        return;
      }

      if (cookingModeOpen.value && activeCookingSession.value) {
        if (activeCookingSession.value.stage === 'completion') {
          updateCookingModeSession({
            ...activeCookingSession.value,
            stage: 'steps',
            updatedAt: new Date().toISOString(),
          });
        } else {
          exitCookingModeLater();
        }
        return;
      }

      // Zuerst das jeweils oberste Fenster schließen.
      if (showRecipeCategoryManageModal.value) {
        showRecipeCategoryManageModal.value = false;
        return;
      }

      if (showMealConfigModal.value) {
        showMealConfigModal.value = false;
        return;
      }

      if (pantryShoppingProposalScope.value !== null) {
        closePantryShoppingProposal();
        return;
      }

      if (pantryCheckDetailsScope.value !== null) {
        closePantryCheckDetails();
        return;
      }

      if (shoppingPreviewContext.value) {
        closeShoppingPreview();
        return;
      }

      if (markCookedDialogTarget.value) {
        closeMarkCookedDialog();
        return;
      }

      if (showRecipeShareDialog.value) {
        closeRecipeShareDialog();
        return;
      }

      if (showTemplateModal.value) {
        if (weeklyApplyPreview.value) {
          clearWeeklyApplyPreview();
        } else {
          closeWeeklyTemplateModal();
        }
        return;
      }

      if (showLargePrintRecipe.value) {
        showLargePrintRecipe.value = false;
        return;
      }

      if (showUrlRecipeImportModal.value) {
        closeUrlRecipeImportModal();
        return;
      }

      if (showRemoveDemoConfirm.value) {
        cancelRemoveDemoRecipes();
        return;
      }

      if (showOnboardingWizard.value) {
        void handleOnboardingSkipped();
        return;
      }

      if (showVoiceAssistantModal.value) {
        showVoiceAssistantModal.value = false;
        return;
      }

      if (pendingShuffleOverwrite.value) {
        cancelShuffleOverwrite();
        return;
      }

      if (weeklyShuffleModalDate.value) {
        closeWeeklyShuffleModal();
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

      if (selectedRecipe.value) {
        closeDetail();
        return;
      }

      if (archiveRestoreConfirmId.value) {
        cancelRestoreArchivedRecipe();
        return;
      }

      if (showFilterPanel.value) {
        showFilterPanel.value = false;
        return;
      }

      // Aufgeklappte Bereiche zuerst einklappen.
      if (currentView.value === 'weekly') {
        const hasExpandedSlots =
          Object.values(weeklyExpandedSlots.value).some(Boolean);

        if (hasExpandedSlots) {
          weeklyExpandedSlots.value = {};
          return;
        }
      }

      // In der Kochhistorie stufenweise zurückgehen.
      if (currentView.value === 'history') {
        if (historySubTab.value === 'stats') {
          historySubTab.value = 'calendar';
          return;
        }

        if (historyViewLevel.value === 'day') {
          backHistoryToWeek();
          return;
        }

        if (historyViewLevel.value === 'week') {
          backHistoryToMonth();
          return;
        }

        openMoreView();
        return;
      }

      if (
        currentView.value === 'family' ||
        currentView.value === 'backup' ||
        currentView.value === 'devices' ||
        currentView.value === 'settings' ||
        currentView.value === 'voice' ||
        currentView.value === 'cookbook'
      ) {
        openMoreView();
        return;
      }

      if (currentView.value === 'timers') {
        timerPrefillRecipeId.value = null;
        const backTarget = previousViewBeforeTimers.value;
        if (backTarget && backTarget !== 'timers') {
          currentView.value = backTarget;
        } else {
          goHome();
        }
        return;
      }

      // Unteransicht verlassen und zur Startseite zurückkehren.
      if (currentView.value !== 'home') {
        goHome();
        return;
      }

      // Erst auf dem Hauptmenü wird die Android-App beendet.
      if (!isWebBrowser) {
        void App.exitApp().catch(err => {
          console.warn(
            'Die App konnte nicht regulär beendet werden:',
            err
          );
        });
      }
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

          void syncMealRemindersFromDatabase();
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

    if (!isWebBrowser) {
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
    }

    // Android-Zurück-Taste und Zurück-Geste.
    let backButtonListenerDisposed = false;
    let backButtonListenerHandle: {
      remove: () => Promise<void>
    } | null = null;

    if (!isWebBrowser) {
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
    }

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
        void refreshTimerSummary();
        void syncEngine.startSyncRuntime().catch(() => {});
        void syncWakeLockState();
        void checkPendingSharedIntent();
      } else {
        clearAutomaticDayCloseTimer();
        void CookingWakeLockBridge.setKeepScreenOn(false).then(() => {
          cookingModeWakeLockActive.value = false;
        });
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

    const isTextInputFocused = ref(false);
    const isViewportShrunkForKeyboard = ref(false);
    let baselineViewportHeight =
      typeof window !== 'undefined' ? window.innerHeight : 0;

    const isTextInputElement = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
      if (tag !== 'INPUT') return false;
      const type = (target as HTMLInputElement).type.toLowerCase();
      return ![
        'checkbox',
        'radio',
        'button',
        'submit',
        'reset',
        'range',
        'file',
      ].includes(type);
    };

    const handleDocumentFocusIn = (event: FocusEvent): void => {
      if (isTextInputElement(event.target)) {
        isTextInputFocused.value = true;
      }
    };

    const handleDocumentFocusOut = (): void => {
      window.setTimeout(() => {
        isTextInputFocused.value = isTextInputElement(document.activeElement);
      }, 60);
    };

    const handleVisualViewportResize = (): void => {
      const vv = window.visualViewport;
      if (!vv) return;
      if (vv.height > baselineViewportHeight) {
        baselineViewportHeight = vv.height;
      }
      isViewportShrunkForKeyboard.value =
        baselineViewportHeight > 0 && vv.height < baselineViewportHeight * 0.72;
    };

    const showBottomNav = computed(() =>
      !loading.value &&
      !error.value &&
      !cookingModeOpen.value &&
      !selectedRecipe.value &&
      !showRecipeCategoryManageModal.value &&
      !showMealConfigModal.value &&
      pantryShoppingProposalScope.value === null &&
      pantryCheckDetailsScope.value === null &&
      !shoppingPreviewContext.value &&
      !showCreateForm.value &&
      !showEditForm.value &&
      !weeklyRecipePicker.value &&
      !weeklyShuffleModalDate.value &&
      !showDeleteConfirm.value &&
      !showRecipeShareDialog.value &&
      !markCookedDialogTarget.value &&
      !showVoiceAssistantModal.value &&
      !showOnboardingWizard.value &&
      !showRemoveDemoConfirm.value &&
      !activeLeftoverSuggestion.value &&
      !isTextInputFocused.value &&
      !isViewportShrunkForKeyboard.value,
    );

    const navigateFromBottomBar = (view: NavTabView): void => {
      showFilterPanel.value = false;
      closeWeeklyShuffleModal();
      switch (view) {
        case 'today':
          openTodayView();
          break;
        case 'recipes':
          openRecipeView();
          break;
        case 'weekly':
          openWeeklyPlanView();
          break;
        case 'pantry':
          openPantryView();
          break;
        case 'shopping':
          openShoppingView();
          break;
        case 'more':
          openMoreView();
          break;
      }
    };

    let unsubscribeSyncStatus: (() => void) | null = null;
    let unsubscribeDataSynced: (() => void) | null = null;
    let globalTimerTickHandle: number | null = null;
    let globalAutoFinishBusy = false;
    let shareIntentListenerDisposed = false;
    let shareIntentListenerHandle: { remove: () => Promise<void> } | null = null;

    onUnmounted(() => {
      document.removeEventListener('focusin', handleDocumentFocusIn);
      document.removeEventListener('focusout', handleDocumentFocusOut);
      document.removeEventListener('visibilitychange', handleVisibilityWakeSync);
      window.visualViewport?.removeEventListener(
        'resize',
        handleVisualViewportResize,
      );
      void CookingWakeLockBridge.setKeepScreenOn(false);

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

      shareIntentListenerDisposed = true;
      if (shareIntentListenerHandle) {
        void shareIntentListenerHandle.remove();
        shareIntentListenerHandle = null;
      }

      if (unsubscribeSyncStatus) {
        unsubscribeSyncStatus();
        unsubscribeSyncStatus = null;
      }
      if (unsubscribeDataSynced) {
        unsubscribeDataSynced();
        unsubscribeDataSynced = null;
      }
      if (globalTimerTickHandle !== null) {
        window.clearInterval(globalTimerTickHandle);
        globalTimerTickHandle = null;
      }
      void syncEngine.stopSyncRuntime();

      automaticDayCloseActive = false;
      clearAutomaticDayCloseTimer();
    });

    // Rezepte nach dem Mounten der App laden.
    onMounted(() => {
      document.addEventListener('focusin', handleDocumentFocusIn);
      document.addEventListener('focusout', handleDocumentFocusOut);
      document.addEventListener('visibilitychange', handleVisibilityWakeSync);
      window.visualViewport?.addEventListener(
        'resize',
        handleVisualViewportResize,
      );

      void loadRecipeCategories();
      void loadMealConfig();
      void loadRecipes().finally(() => {
        void restoreSavedCookingSession();
        if (!error.value) {
          void demoOnboardingService
            .shouldShowOnboardingOnStart(recipes.value.length)
            .then(shouldShow => {
              if (shouldShow && !showUrlRecipeImportModal.value) {
                showOnboardingWizard.value = true;
              }
            })
            .catch(() => {});
        }
        void checkPendingSharedIntent();
      });

      void addSharedIntentListener(payload => {
        presentIncomingShare(payload);
      })
        .then(handle => {
          if (shareIntentListenerDisposed) {
            void handle?.remove();
          } else {
            shareIntentListenerHandle = handle;
          }
        })
        .catch(() => {});
      void loadCookingHistory();
      void loadPantryCatalog();
      void loadPantryCookingSettings();
      void loadVoiceSettings();
      void refreshTimerSummary();
      void refreshShoppingCount();
      weeklyWeekStartDate.value = getCurrentMondayIso();
      void loadWeeklyPlan(getCurrentLocalDateIso());

      globalTimerTickHandle = window.setInterval(() => {
        const hasRunning = allTimersSummary.value.some(t => t.state === 'running');
        if (!hasRunning) return;
        const now = Date.now();
        timerNowTick.value = now;
        const anyExpired = allTimersSummary.value.some(
          t => t.state === 'running' && timerService.computeRemainingMs(t, now) === 0,
        );
        if (anyExpired && !globalAutoFinishBusy) {
          globalAutoFinishBusy = true;
          void refreshTimerSummary().finally(() => {
            globalAutoFinishBusy = false;
          });
        }
      }, 1000);

      // Verpasste Tagesabschlüsse beim Öffnen nachholen und Erinnerungen abgleichen.
      void runAutomaticDayClose().finally(() => {
        void syncMealRemindersFromDatabase();
      });

      // Den nächsten lokalen Tageswechsel überwachen.
      scheduleAutomaticDayClose();

      unsubscribeSyncStatus = syncEngine.onStatusChange(status => {
        syncStatus.value = status;
      });
      unsubscribeDataSynced = syncEngine.onDataSynced(() => {
        void handleSyncedDataRefresh();
      });
      void syncEngine
        .startSyncRuntime()
        .then(() => syncEngine.getStatusSnapshot())
        .then(status => {
          syncStatus.value = status;
        })
        .catch(() => {});
    });

    return {
      currentView,
      pantryViewRef,
      pantryCatalog,
      storageLocationsCatalog,
      nextTimeNotesByEventId,
      pantryCookingSettings,
      cookingConsumptionsByEventId,
      updatePantryCookingSettings,
      confirmEnablePantryCooking,
      openCookConfirmForRecipe,
      shoppingViewRef,
      openShoppingCount,
      openShoppingItems,
      shoppingPreviewContext,
      pantryCheckDetailsScope,
      pantryShoppingProposalScope,
      pantryShoppingProposalBusy,
      pantryShoppingProposalConfirmedMessage,
      pantryShoppingProposalError,
      activePantryShoppingProposalResult,
      openPantryShoppingProposal,
      closePantryShoppingProposal,
      handlePantryShoppingProposalScopeChange,
      handlePantryShoppingProposalOpenList,
      handlePantryShoppingProposalApply,
      todayPantryCheck,
      weeklyPantryCheck,
      weeklyPantryDayStatuses,
      activePantryCheckDetailsResult,
      activePantryCheckContextLabel,
      pantryCheckActionBusy,
      pantryCheckFeedbackMessage,
      pantryCheckFeedbackError,
      pantryCheckAlternativeTarget,
      pantryCheckAlternativeSuggestions,
      refreshShoppingCount,
      handleShoppingViewChanged,
      handlePantryAlertsChanged,
      loadPantryCatalog,
      openShoppingView,
      openRecipeShoppingPreview,
      openWeeklyShoppingPreview,
      openTodayShoppingPreview,
      openTodayPantryDetails,
      openWeeklyPantryDetails,
      closePantryCheckDetails,
      handlePantryDetailsOpenShoppingList,
      handlePantryDetailsAddMissing,
      handlePantryCheckAddSingleToShopping,
      handlePantryCheckMutateStock,
      handlePantryCheckSetLinkMode,
      handlePantryCheckReplacePlannedMeal,
      leftoverWarningDays,
      leftoverRescueResult,
      activeLeftoverSuggestion,
      todayPlanSlotOptions,
      updateLeftoverWarningDays,
      openLeftoverSuggestion,
      handleLeftoverAddToShopping,
      handleLeftoverAssignToday,
      handleLeftoverStartCooking,
      closeShoppingPreview,
      handleShoppingPreviewApplied,
      syncStatus,
      timerRefreshToken,
      timerPrefillRecipeId,
      activeTimerCount,
      finishedTimerCount,
      finishedTimersList,
      finishedTimersBannerText,
      refreshTimerSummary,
      acknowledgeGlobalFinishedTimer,
      openTimersView,
      startTimerForRecipe,
      openRecipeFromTimer,
      showBottomNav,
      navigateFromBottomBar,
      goHome,
      handleAppBack,
      openFamilyView,
      openRecipeView,
      openFavoriteRecipesView,
      openPantryView,
      openMoreView,
      openMoreSubView,
      openDevicesView,
      handleSyncedDataRefresh,
      handleBackupRestored,
      captureSharedPhoto,
      selectSharedPhoto,
      loadSharedPhotoDataUrl,
      cleanupDetachedPhoto,
      allKnownRecipes,
      openTodayView,
      openTodayPlannedRecipe,
      openWeeklyPlanView,
      openCookingHistoryView,
      historySubTab,
      cookingHistory,
      cookingHistoryLoading,
      historySearchQuery,
      historySearchResults,
      recentCookedHistoryEntries,
      getHistoryEntryPhoto,
      openRecipeById,
      openHistoryDateFromSearch,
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
      historyEditNote,
      historyEditPhotoPreview,
      historyEditPhotoChanged,
      pickEditHistoryPhoto,
      clearEditHistoryPhoto,
      startEditCookingHistoryEntry,
      saveCookingHistoryEntry,
      cancelEditCookingHistoryEntry,
      manualHistoryRecipeId,
      manualHistoryCookedAt,
      manualHistoryServings,
      manualHistoryCookedByMemberId,
      manualHistoryNote,
      manualHistoryPhotoPreview,
      manualHistoryDeductPantry,
      manualHistoryConfirmEnable,
      manualHistoryMappings,
      pickManualHistoryPhoto,
      clearManualHistoryPhoto,
      formatCookingHistoryDate,
      updateManualHistoryRecipe,
      addManualCookingHistoryEntry,
      deleteCookingHistoryEntry,
      activeCookingSession,
      cookingModeOpen,
      cookingModeRecipe,
      cookingModeRecipePhotoPreview,
      cookingModeWakeLockActive,
      cookingModeBusy,
      cookingModeError,
      cookingModePhotoPreview,
      cookingModeResumeStepLabel,
      startCookingModeForRecipe,
      restartCookingModeForRecipe,
      restartActiveCookingMode,
      resumeCookingMode,
      updateCookingModeSession,
      pauseCookingMode,
      exitCookingModeLater,
      abortCookingMode,
      pickCookingModePhoto,
      clearCookingModePhoto,
      completeCookingMode,
      weeklyPlan,
      weeklyLoading,
      weeklyBusy,
      weeklyError,
      weeklySuccess,
      weeklyWeekStartDate,
      currentMondayIso,
      weeklyWindowOffset,
      weeklyRangeLabel,
      weeklyCalendarWeekNumber,
      isCurrentWeeklyWeek,
      isTodayDate,
      hasPlannedWeeklyDay,
      hasCookedWeeklyDay,
      shiftWeeklyWeek,
      goToWeeklyToday,
      weekTemplates,
      showTemplateModal,
      templateModalMode,
      weeklyTemplateBusy,
      weeklyTemplateError,
      weeklyApplyPreview,
      openWeeklyTemplateModal,
      closeWeeklyTemplateModal,
      saveWeeklyTemplateFromCurrentWeek,
      renameWeeklyTemplate,
      deleteWeeklyTemplate,
      analyzeWeeklyCopy,
      analyzeWeeklyTemplateApply,
      clearWeeklyApplyPreview,
      confirmWeeklyApplyPreview,
      weeklyRecipePicker,
      weeklyPickerSearch,
      weeklyPickerCategoryFilter,
      weeklyPickerSlotLabel,
      weeklyPickerRecipes,
      weeklyPickerDay,
      weeklyPickerSelectedRecipe,
      showWeeklyRecipeChoices,
      openWeeklyRecipePicker,
      closeWeeklyRecipePicker,
      chooseWeeklyRecipe,
      weeklyExpandedSlots,
      isWeeklySlotEditorOpen,
      toggleWeeklySlotEditor,
      cancelWeeklySlotEdit,
      visibleWeeklyDays,
      selectedWeeklyDay,
      mealTypesAll,
      activeMealTypes,
      activeMealStructure,
      weeklyDaySkips,
      showMealConfigModal,
      openMealConfigModal,
      handleMealConfigChanged,
      toggleMealDaySkip,
      restoreSkippedMealToday,
      todayActiveMealStructure,
      todaySkippedMealTypes,
      todayDisplayedEntries,
      homeSlotEmoji,
      formatWeeklyDay,
      formatWeeklyDayShort,
      selectWeeklyStripDay,
      shiftWeeklyWindow,
      handleWeekTouchStart,
      handleWeekTouchEnd,
      weeklyShuffleSessions,
      weeklyShuffleModalDate,
      weeklyShuffleModalDay,
      weeklyShuffleModalSession,
      weeklyShuffleWeekDays,
      pendingShuffleOverwrite,
      weeklyShuffleBusy,
      excludeRecentlyCooked,
      recentlyCookedDays,
      shuffleIgnoreFamilyPreferences,
      activeShuffleMemberIds,
      activeShuffleFilterSummary,
      toggleShuffleMemberInline,
      selectAllShuffleMembers,
      toggleShuffleIgnorePreferences,
      toggleExcludeRecentlyCooked,
      changeRecentlyCookedDays,
      todayWeeklyDay,
      canShufflePlanDate,
      canShufflePlanDay,
      countActivePlannedForDay,
      weeklyDayStatusBadge,
      todayDateLabel,
      getTodayDisplayedPlanItem,
      hasTodayPlannedMeals,
      favoriteRecipesCount,
      homeFeaturedRecipes,
      startWeeklyShuffleForSelectedDay,
      startWeeklyShuffle,
      startWeeklyShuffleForWeek,
      rerollWeeklyShuffleDay,
      selectWeeklyShuffleModalDay,
      closeWeeklyShuffleModal,
      cancelShuffleOverwrite,
      hasShuffleableWeeklyDays,
      reshuffleWeeklyProposalCategory,
      acceptWeeklyShuffleProposal,
      getWeeklyShuffleSlotRecipe,
      getWeeklyShuffleUnavailableMessage,
      hasWeeklyShuffleCandidates,
      weeklyRecipeSelectionValue,
      setWeeklyRecipeSelection,
      weeklyServingsValue,
      setWeeklyServings,
      saveWeeklyPlanItem,
      removeWeeklyPlanItem,
      getWeeklyPlanItem,
      getWeeklyDisplayedPlanItem,
      markWeeklyPlanItemCooked,
      markCookedDialogTarget,
      markCookedPhotoPreview,
      pickMarkCookedPhoto,
      clearMarkCookedPhoto,
      closeMarkCookedDialog,
      confirmMarkCookedDialog,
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
      expandedFamilyMemberPreferencesId,
      familyMemberPreferencesSearch,
      familyMemberPreferencesByMember,
      familyMemberPreferencesLoadingId,
      familyMemberPreferencesBusyKey,
      familyMemberPreferenceRecipes,
      toggleFamilyMemberPreferencesPanel,
      setFamilyMemberRecipePreference,
      familyMemberPreferenceCounts,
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
      pdfExportBusy,
      detailExportNotice,
      detailExportError,
      exportSelectedRecipePdf,
      showLargePrintRecipe,
      largePrintScaledIngredients,
      selectedRecipeNextTimeNotesForPrint,
      openLargePrintRecipeView,
      handleShareRecipeText,
      handleShareRecipePdf,
      handleShareRecipeCard,
      handleExportWeeklyPlanPdf,
      handleShareWeeklyPlanPdf,
      showRecipeShareDialog,
      recipeSharePassword,
      recipeShareIncludePreferences,
      recipeShareBusy,
      recipeShareError,
      openRecipeShareDialog,
      closeRecipeShareDialog,
      exportSelectedRecipeKochbuch,
      openCreateForm,
      createDuplicateMatches,
      openSimilarRecipeFromCreate,
      recipes,
      archivedRecipes,
      filteredArchivedRecipes,
      showArchivedRecipes,
      toggleArchivedRecipesView,
      archiveRestoreConfirmId,
      archiveRestoreBusyId,
      archiveNotice,
      lastArchiveAction,
      requestRestoreArchivedRecipe,
      cancelRestoreArchivedRecipe,
      restoreArchivedRecipe,
      undoLastArchiveAction,
      dismissArchiveNotice,
      loading,
      error,
      searchQuery,
      selectedCategoryFilter,
      selectedMealTypeFilter,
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
      recipeSortMode,
      selectedFamilyMemberIds,
      selectedFamilyMembers,
      familyFilterLoading,
      familyFilterError,
      handleFamilyFilterChange,
      removeSelectedFamilyMember,
      familyPreferenceCountForRecipe,
      filteredRecipes,
      recipeCategories,
      recipeCategoryRecords,
      activeRecipeCategoriesCount,
      showRecipeCategoryManageModal,
      openRecipeCategoryManageModal,
      handleRecipeCategoriesChanged,
      recipeCategoryGroups,
      isRecipeCategory,
      categoryLabelForCard,
      getRecipeCategoryDisplayLabel,
      selectedRecipe,
      selectedRecipePreferences,
      selectedRecipePreferencesBusy,
      selectedRecipePreferencesError,
      setSelectedRecipePreference,
      selectedRecipeLastCookedAt,
      formatLastCookedDate,
      originalServings,
      effectiveTargetServings,
      targetServingsInput,
      setTargetServingsFromInput,
      stepTargetServings,
      stepNewRecipeServings,
      stepEditingRecipeServings,
      scaledIngredients,
      resetTargetServings,
      servingsSaveBusy,
      servingsSaveError,
      saveScaledServingsAsDefault,
      favoriteBusyId,
      createRecipeBusy,
      editRecipeBusy,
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
      applyQuickIngredients,
      addStep,
      removeStep,
      createRecipe,
      toggleNewRecipeSuitableMealType,
      toggleEditingRecipeSuitableMealType,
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
      cancelEdit,
      voiceSettings,
      showVoiceAssistantModal,
      saveVoiceSettings,
      openVoiceAssistantModal,
      handleVoicePantryUpdated,
      handleVoiceShoppingUpdated,
      handleVoiceTimerStarted,
      applyWeeklySuggestionsFromVoice,
      openRecipeDraftFromVoice,
      handleVoiceRecipeSaved,
      openRecipeDetailFromVoice,
      handleCookingVoiceStepCommand,
      showOnboardingWizard,
      demoRecipeCount,
      showRemoveDemoConfirm,
      removeDemoBusy,
      removeDemoError,
      removeDemoFeedback,
      openOnboardingWizard,
      showUrlRecipeImportModal,
      urlRecipeImportInitialUrl,
      urlRecipeImportInitialText,
      urlRecipeImportFromShare,
      openUrlRecipeImportModal,
      closeUrlRecipeImportModal,
      handleUrlRecipeImported,
      handleUrlRecipeEditManual,
      openCookbookView,
      handleCookbookImported,
      openExistingRecipeFromCookbook,
      handleOnboardingCompleted,
      handleOnboardingSkipped,
      handleOnboardingOpenImport,
      handleOnboardingOpenNewRecipe,
      requestRemoveDemoRecipes,
      cancelRemoveDemoRecipes,
      confirmRemoveDemoRecipes,
      editorialImageForRecipe,
      editorialImageForSlot
    };
  }
});
</script>

<style scoped>
/* ==========================================================================
   App-Layout & Seitenstruktur (Phase 2 Designsystem)
   ========================================================================== */

.app-container {
  min-height: 100vh;
  min-height: 100dvh;
  background: var(--color-bg-canvas);
  color: var(--color-text-primary);
}

.app-main {
  max-width: var(--container-max);
  margin: 0 auto;
  padding: var(--space-4) var(--space-4) calc(env(safe-area-inset-bottom, 0px) + var(--space-6));
}

.app-main.is-today-mode {
  max-width: var(--container-menu-max);
}

.app-container.has-bottom-nav .app-main {
  padding-bottom: calc(var(--bottom-nav-height) + env(safe-area-inset-bottom, 0px) + var(--space-6));
}

@media (min-width: 768px) {
  .app-container.has-bottom-nav .app-main {
    padding-bottom: calc(var(--bottom-nav-height) + env(safe-area-inset-bottom, 0px) + var(--space-8));
  }
}

.loading-state,
.error-state,
.empty-state {
  text-align: center;
  padding: var(--space-8) var(--space-4);
  color: var(--color-text-secondary);
}

.error-state {
  max-width: 520px;
  margin: var(--space-6) auto;
  padding: var(--space-6);
  border: 1px solid var(--color-danger-border);
  border-radius: var(--radius-lg);
  background: var(--color-danger-soft);
  color: var(--color-danger);
}

.error-state p {
  margin-bottom: var(--space-4);
  font-size: var(--text-md);
}

/* ==========================================================================
   Startseite (Kochbuch-Dashboard ohne doppelte Navigationskacheln)
   ========================================================================== */

.home-dashboard {
  display: grid;
  gap: var(--space-5);
  max-width: var(--container-max);
  margin: var(--space-1) auto var(--space-6);
}

.home-section {
  display: grid;
  gap: var(--space-3);
}

.home-section-header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.home-section-header h2 {
  margin: 0;
  font-size: var(--text-xl);
  color: var(--color-text-primary);
}

.home-section-subtitle {
  margin: 2px 0 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  text-transform: capitalize;
}

.home-text-link {
  min-height: 36px;
  padding: 6px 2px;
  color: var(--color-primary-text);
  font-size: var(--text-sm);
  font-weight: 600;
  white-space: nowrap;
}

.home-text-link:hover {
  text-decoration: underline;
}

.home-muted-status {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
}

.home-today-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 240px), 1fr));
  gap: var(--space-3);
}

.home-today-card,
.home-recipe-card {
  display: flex;
  flex-direction: column;
  min-width: 0;
  overflow: hidden;
  padding: 0;
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
  color: var(--color-text-primary);
  text-align: left;
  transition: border-color var(--transition-fast), box-shadow var(--transition-fast), transform var(--transition-fast);
}

.home-today-card:hover,
.home-recipe-card:hover {
  border-color: var(--color-primary-border);
  box-shadow: var(--shadow-elevated);
}

.home-today-card:active,
.home-recipe-card:active {
  transform: scale(0.99);
}

.home-today-card.is-cooked {
  border-color: var(--color-primary-border);
}

.home-today-card-media,
.home-recipe-card-media {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: var(--aspect-recipe-card);
  overflow: hidden;
  background: var(--color-bg-secondary);
}

.home-today-card-media img,
.home-recipe-card-media img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.home-card-placeholder {
  font-size: 2.5rem;
  opacity: 0.72;
}

.home-today-card-body,
.home-recipe-card-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: var(--space-3) var(--space-4) var(--space-4);
}

.home-card-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  font-weight: 600;
}

.home-today-card-body strong,
.home-recipe-card-body strong {
  font-family: var(--font-display);
  font-weight: 600;
  font-size: 1.12rem;
  line-height: 1.28;
  letter-spacing: -0.01em;
  color: var(--color-text-primary);
  overflow-wrap: anywhere;
}

.home-cooked-text {
  margin-top: 2px;
  color: var(--color-primary-text);
  font-size: var(--text-xs);
  font-weight: 700;
}

.home-today-empty {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
}

.home-today-empty p {
  margin: 0;
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
}

.home-stats-strip {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-3);
}

@media (min-width: 640px) {
  .home-stats-strip {
    grid-template-columns: repeat(4, minmax(0, 1fr));
  }
}

.home-stat-card {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-height: 72px;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
  color: var(--color-text-primary);
  text-align: left;
  transition: border-color var(--transition-fast);
}

.home-stat-card:hover {
  border-color: var(--color-primary-border);
}

.home-stat-card strong {
  font-family: var(--font-display);
  font-size: 1.65rem;
  font-weight: 600;
  line-height: 1.1;
  color: var(--color-primary-text);
}

.home-stat-card span {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  font-weight: 500;
}

.home-recipes-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-3);
}

@media (max-width: 820px) {
  .home-recipes-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (max-width: 600px) {
  .home-dashboard {
    gap: var(--space-4);
  }

  .home-today-empty {
    padding: var(--space-4);
  }

  .home-today-empty .btn {
    width: 100%;
  }

  .home-stat-card {
    padding: var(--space-3);
    min-height: 64px;
  }

  .home-stat-card strong {
    font-size: 1.25rem;
  }

  .home-stat-card span {
    font-size: var(--text-xs);
  }

  .home-recipes-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-2);
  }

  .home-recipe-card-body {
    padding: var(--space-2) var(--space-3) var(--space-3);
  }

  .home-recipe-card-body strong {
    font-size: 0.94rem;
  }
}

.global-timer-finished-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  max-width: var(--container-max);
  margin: 0 auto var(--space-4);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-accent-border);
  background: var(--color-accent-soft);
  box-shadow: var(--shadow-card);
}

.global-timer-finished-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.global-timer-finished-copy strong {
  color: var(--color-accent-text);
  font-size: var(--text-md);
}

.global-timer-finished-copy span {
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.global-timer-finished-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.global-cooking-resume-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  max-width: var(--container-max);
  margin: 0 auto var(--space-4);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-primary-border);
  background: var(--color-primary-soft);
  box-shadow: var(--shadow-card);
}

.global-cooking-resume-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.global-cooking-resume-copy strong {
  color: var(--color-primary-text);
  font-size: var(--text-md);
  overflow-wrap: anywhere;
}

.global-cooking-resume-copy span {
  color: var(--color-text-secondary);
  font-size: var(--text-sm);
  font-weight: 600;
}

.global-cooking-resume-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.demo-remove-dialog {
  max-width: 440px;
  width: min(100%, 440px);
  padding: var(--space-5);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.demo-remove-dialog h2 {
  margin: 0;
  font-size: var(--text-xl);
  color: var(--color-text-primary);
}

.demo-remove-dialog p {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text-primary);
  line-height: 1.5;
}

.demo-remove-note {
  color: var(--color-text-secondary) !important;
}

.demo-remove-error {
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-danger-border);
  background: var(--color-danger-soft);
  color: var(--color-danger-text) !important;
  font-weight: 600;
}

.demo-remove-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
  margin-top: var(--space-2);
}

.demo-feedback-toast {
  position: fixed;
  left: 50%;
  bottom: calc(88px + env(safe-area-inset-bottom, 0px));
  transform: translateX(-50%);
  z-index: 950;
  display: flex;
  align-items: center;
  gap: var(--space-3);
  width: min(calc(100% - 24px), 520px);
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-primary-border);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  box-shadow: var(--shadow-elevated);
  font-size: var(--text-sm);
  line-height: 1.4;
}

.demo-feedback-toast span {
  flex: 1;
  min-width: 0;
}
</style>
