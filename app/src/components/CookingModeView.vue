<template>
  <div
    v-if="visible && session && recipe"
    class="cooking-mode-shell"
    role="dialog"
    aria-modal="true"
    aria-labelledby="cooking-mode-recipe-title"
  >
    <!-- Kompakte Top-Leiste (immer erreichbar, ablenkungsfrei) -->
    <header class="cooking-topbar">
      <button
        type="button"
        class="cooking-top-btn cooking-exit-btn"
        :disabled="completionBusy"
        @click="handleExitLater"
      >
        ← Später
      </button>

      <div class="cooking-topbar-center">
        <span class="cooking-step-counter tabular-nums">
          <template v-if="session.stage === 'completion'">
            Abschluss
          </template>
          <template v-else-if="totalSteps > 0">
            Schritt {{ currentStepNumber }} von {{ totalSteps }}
          </template>
          <template v-else>
            Kochübersicht
          </template>
        </span>
        <span
          class="cooking-wake-status"
          :class="{ 'is-paused': session.status === 'paused', 'is-awake': session.status === 'active' && wakeLockActive }"
        >
          <template v-if="session.status === 'paused'">
            Pausiert
          </template>
          <template v-else-if="wakeLockActive">
            Bildschirm aktiv
          </template>
          <template v-else>
            Kochmodus aktiv
          </template>
        </span>
      </div>

      <div class="cooking-topbar-actions">
        <button
          v-if="session.status === 'active'"
          type="button"
          class="cooking-top-btn"
          :disabled="completionBusy"
          @click="emit('pause')"
        >
          Pause
        </button>
        <button
          v-else
          type="button"
          class="cooking-top-btn is-primary"
          :disabled="completionBusy"
          @click="emit('resume')"
        >
          Weiter
        </button>

        <button
          v-if="voiceAssistantEnabled"
          type="button"
          class="cooking-top-btn"
          aria-label="Sprachsteuerung im Kochmodus öffnen"
          @click="emit('open-voice')"
        >
          Sprache
        </button>

        <button
          v-if="session.stage === 'steps' && totalSteps > 0"
          type="button"
          class="cooking-top-btn"
          :aria-expanded="showAllStepsPanel"
          @click="showAllStepsPanel = !showAllStepsPanel"
        >
          {{ showAllStepsPanel ? 'Schließen' : 'Alle Schritte' }}
        </button>
      </div>
    </header>

    <!-- Hinweisbanner bei pausiertem Kochmodus -->
    <div v-if="session.status === 'paused'" class="cooking-paused-banner" role="status">
      <div class="cooking-paused-copy">
        <strong>Kochmodus pausiert</strong>
        <span>Dein Fortschritt bleibt lokal gespeichert. Du kannst jetzt weitermachen oder später fortsetzen.</span>
      </div>
      <div class="cooking-paused-actions">
        <button
          type="button"
          class="btn btn-primary btn-sm"
          @click="emit('resume')"
        >
          ▶ Weiter kochen
        </button>
        <button
          v-if="!confirmAbortOpen"
          type="button"
          class="btn btn-secondary btn-sm"
          @click="confirmAbortOpen = true"
        >
          Verwerfen
        </button>
        <template v-else>
          <button
            type="button"
            class="btn btn-danger btn-sm"
            @click="emit('abort')"
          >
            Wirklich verwerfen
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="confirmAbortOpen = false"
          >
            Behalten
          </button>
        </template>
      </div>
    </div>

    <!-- Alle-Schritte-Übersicht (ausklappbar) -->
    <section
      v-if="showAllStepsPanel && session.stage === 'steps' && totalSteps > 0"
      class="cooking-all-steps-drawer"
      aria-label="Alle Zubereitungsschritte"
    >
      <div class="cooking-all-steps-header">
        <h2>Alle {{ totalSteps }} Schritte</h2>
        <div class="cooking-all-steps-header-actions">
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="emit('restart')"
          >
            Von vorne
          </button>
          <button
            type="button"
            class="btn btn-secondary btn-sm"
            @click="showAllStepsPanel = false"
          >
            Fertig
          </button>
        </div>
      </div>

      <ol class="cooking-all-steps-list">
        <li
          v-for="(stepText, idx) in stepsList"
          :key="'overview-step-' + idx"
          class="cooking-all-step-item"
          :class="{
            'is-current': idx === safeStepIndex,
            'is-completed': isStepCompleted(idx),
          }"
        >
          <button
            type="button"
            class="cooking-all-step-check"
            :aria-label="'Schritt ' + (idx + 1) + (isStepCompleted(idx) ? ' als offen markieren' : ' als erledigt markieren')"
            @click="toggleStepCompleted(idx)"
          >
            {{ isStepCompleted(idx) ? '✓' : idx + 1 }}
          </button>

          <button
            type="button"
            class="cooking-all-step-jump"
            @click="jumpToStep(idx)"
          >
            <span class="cooking-all-step-label">
              Schritt {{ idx + 1 }}
              <em v-if="idx === safeStepIndex"> · Aktuell</em>
            </span>
            <span class="cooking-all-step-preview">{{ stepText }}</span>
          </button>
        </li>
      </ol>
    </section>

    <!-- Scrollbarer Hauptbereich -->
    <main class="cooking-main">
      <!-- PHASE 1: SCHRITT-FÜR-SCHRITT-ANSICHT -->
      <template v-if="session.stage === 'steps'">
        <!-- Rezeptkopf mit großem Foto & Portionsanpassung -->
        <section class="cooking-hero-card">
          <div v-if="recipePhotoUrl && !hideHeroPhoto" class="cooking-hero-media">
            <img
              :src="recipePhotoUrl"
              :alt="'Rezeptfoto: ' + recipe.name"
              class="cooking-hero-img"
            />
            <button
              type="button"
              class="cooking-photo-toggle-btn"
              @click="hideHeroPhoto = true"
            >
              Bild ausblenden
            </button>
          </div>

          <div class="cooking-hero-info">
            <div class="cooking-hero-title-row">
              <div>
                <p v-if="session.mealLabel" class="cooking-meal-context">
                  {{ session.mealLabel }}
                </p>
                <h1 id="cooking-mode-recipe-title" class="cooking-recipe-title">
                  {{ recipe.name }}
                </h1>
              </div>

              <button
                v-if="recipePhotoUrl && hideHeroPhoto"
                type="button"
                class="btn btn-secondary btn-sm"
                @click="hideHeroPhoto = false"
              >
                Bild zeigen
              </button>
            </div>

            <div class="cooking-hero-servings-bar">
              <span class="cooking-servings-label">Portionen:</span>
              <div class="cooking-servings-stepper">
                <button
                  type="button"
                  aria-label="Eine Portion weniger"
                  :disabled="session.servings <= 1"
                  @click="changeServings(session.servings - 1)"
                >
                  −
                </button>
                <strong class="tabular-nums">{{ session.servings }}</strong>
                <button
                  type="button"
                  aria-label="Eine Portion mehr"
                  :disabled="session.servings >= 100"
                  @click="changeServings(session.servings + 1)"
                >
                  +
                </button>
              </div>
              <span
                v-if="session.servings !== recipeDefaultServings"
                class="cooking-scaled-hint tabular-nums"
              >
                Mengen angepasst (Standard: {{ recipeDefaultServings }})
              </span>
            </div>

            <!-- Fortschrittsbalken & Direkt-Sprung -->
            <div v-if="totalSteps > 0" class="cooking-progress-block">
              <div class="cooking-progress-meta tabular-nums">
                <span>Fortschritt: {{ completedCount }} von {{ totalSteps }} erledigt</span>
                <span>{{ progressPercent }} %</span>
              </div>
              <div
                class="cooking-progress-track"
                role="progressbar"
                :aria-valuenow="progressPercent"
                aria-valuemin="0"
                aria-valuemax="100"
              >
                <div
                  class="cooking-progress-fill"
                  :style="{ width: progressPercent + '%' }"
                />
              </div>

              <div class="cooking-step-dots" aria-label="Direkt zu einem Schritt springen">
                <button
                  v-for="(_, idx) in stepsList"
                  :key="'dot-' + idx"
                  type="button"
                  class="cooking-step-dot tabular-nums"
                  :class="{
                    'is-current': idx === safeStepIndex,
                    'is-completed': isStepCompleted(idx),
                  }"
                  :aria-label="'Zu Schritt ' + (idx + 1) + ' springen'"
                  :aria-current="idx === safeStepIndex ? 'step' : undefined"
                  @click="jumpToStep(idx)"
                >
                  {{ isStepCompleted(idx) ? '✓' : idx + 1 }}
                </button>
              </div>
            </div>
          </div>
        </section>

        <!-- Nicht-blockierender Hinweis „Beim nächsten Mal“ beim Kochstart -->
        <section
          v-if="!notesBannerDismissed && (activeNextTimeNotes.length > 0 || showNewCookingNoteForm)"
          class="cooking-ntn-banner"
          aria-label="Hinweise für dieses Rezept"
        >
          <div class="cooking-ntn-head">
            <div>
              <span class="cooking-ntn-kicker">Beim nächsten Mal</span>
              <h2 class="cooking-ntn-title">
                {{
                  activeNextTimeNotes.length === 1
                    ? 'Dein letzter Hinweis zu diesem Rezept:'
                    : `Hinweise zu diesem Rezept (${activeNextTimeNotes.length}):`
                }}
              </h2>
            </div>
            <div class="cooking-ntn-head-actions">
              <button
                v-if="!showNewCookingNoteForm"
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="cookingNotesBusy"
                @click="openNewCookingNoteForm"
              >
                + Neue Notiz
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                @click="notesBannerDismissed = true"
              >
                Ignorieren
              </button>
            </div>
          </div>

          <p v-if="cookingNotesError" class="cooking-inline-error" role="alert">
            {{ cookingNotesError }}
          </p>

          <ul v-if="activeNextTimeNotes.length > 0" class="cooking-ntn-list">
            <li
              v-for="note in activeNextTimeNotes"
              :key="note.id"
              class="cooking-ntn-item"
              :class="{ 'is-acked': Boolean(note.acknowledged_at) }"
            >
              <template v-if="editingCookingNoteId === note.id">
                <textarea
                  v-model="editingCookingNoteText"
                  rows="2"
                  maxlength="600"
                  class="cooking-ntn-textarea"
                />
                <div class="cooking-ntn-item-actions">
                  <button type="button" class="btn btn-secondary btn-sm" :disabled="cookingNotesBusy" @click="editingCookingNoteId = null">
                    Abbrechen
                  </button>
                  <button type="button" class="btn btn-primary btn-sm" :disabled="cookingNotesBusy || !editingCookingNoteText.trim()" @click="saveCookingNoteEdit(note.id)">
                    Speichern
                  </button>
                </div>
              </template>
              <template v-else>
                <p class="cooking-ntn-text">{{ note.note_text }}</p>
                <div class="cooking-ntn-meta-row">
                  <span class="cooking-ntn-meta">
                    {{ note.scope === 'personal' ? cookingMemberName(note.member_id) : 'Familiennotiz' }}
                    <template v-if="note.acknowledged_at"> · Übernommen</template>
                  </span>
                  <div class="cooking-ntn-item-actions">
                    <button
                      v-if="!note.acknowledged_at"
                      type="button"
                      class="btn btn-primary btn-sm"
                      :disabled="cookingNotesBusy"
                      @click="acknowledgeCookingNote(note.id)"
                    >
                      Übernehmen
                    </button>
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      :disabled="cookingNotesBusy"
                      @click="startCookingNoteEdit(note)"
                    >
                      Bearbeiten
                    </button>
                    <button
                      type="button"
                      class="btn btn-secondary btn-sm"
                      :disabled="cookingNotesBusy"
                      @click="archiveCookingNote(note.id)"
                    >
                      Archivieren
                    </button>
                  </div>
                </div>
              </template>
            </li>
          </ul>

          <form
            v-if="showNewCookingNoteForm"
            class="cooking-ntn-new-form"
            @submit.prevent="createCookingNote"
          >
            <div class="cooking-ntn-scope-row">
              <button
                type="button"
                class="btn btn-sm"
                :class="newCookingNoteScope === 'family' ? 'btn-primary' : 'btn-secondary'"
                @click="newCookingNoteScope = 'family'"
              >
                Familiennotiz
              </button>
              <button
                type="button"
                class="btn btn-sm"
                :class="newCookingNoteScope === 'personal' ? 'btn-primary' : 'btn-secondary'"
                :disabled="familyMembers.length === 0"
                @click="newCookingNoteScope = 'personal'"
              >
                Persönlich
              </button>
            </div>
            <select
              v-if="newCookingNoteScope === 'personal' && familyMembers.length > 0"
              v-model="newCookingNoteMemberId"
              class="cooking-ntn-select"
            >
              <option v-for="member in familyMembers" :key="member.id" :value="member.id">
                {{ member.name }}
              </option>
            </select>
            <textarea
              v-model="newCookingNoteText"
              rows="2"
              maxlength="600"
              required
              class="cooking-ntn-textarea"
              placeholder="z. B. Käse erst in den letzten 10 Minuten hinzufügen"
            />
            <div class="cooking-ntn-item-actions">
              <button type="button" class="btn btn-secondary btn-sm" :disabled="cookingNotesBusy" @click="showNewCookingNoteForm = false">
                Abbrechen
              </button>
              <button type="submit" class="btn btn-primary btn-sm" :disabled="cookingNotesBusy || !newCookingNoteText.trim()">
                Speichern
              </button>
            </div>
          </form>
        </section>

        <!-- Großer aktueller Arbeitsschritt -->
        <section
          v-if="totalSteps > 0"
          class="cooking-step-spotlight"
          :class="{ 'is-completed': isStepCompleted(safeStepIndex) }"
          aria-live="polite"
        >
          <div class="cooking-step-spotlight-head">
            <span class="cooking-step-badge tabular-nums">
              Schritt {{ currentStepNumber }} von {{ totalSteps }}
            </span>
            <span v-if="isStepCompleted(safeStepIndex)" class="cooking-step-done-badge">
              ✓ Erledigt
            </span>
          </div>

          <p class="cooking-step-instruction">
            {{ currentStepInstruction }}
          </p>

          <!-- Erkannte Zeitangaben direkt im Schritt -->
          <div v-if="stepDurations.length > 0" class="cooking-step-durations">
            <span class="cooking-section-kicker">Zeitangaben in diesem Schritt:</span>
            <div class="cooking-duration-buttons">
              <button
                v-for="hint in stepDurations"
                :key="hint.key"
                type="button"
                class="cooking-duration-start-btn"
                :disabled="timerBusy"
                @click="startTimerFromHint(hint)"
              >
                ⏱ {{ hint.label }} Timer starten
                <small>({{ hint.sourceText }})</small>
              </button>
            </div>
          </div>

          <div class="cooking-step-complete-row">
            <button
              type="button"
              class="cooking-mark-step-btn"
              :class="{ 'is-completed': isStepCompleted(safeStepIndex) }"
              @click="toggleStepCompleted(safeStepIndex)"
            >
              <template v-if="isStepCompleted(safeStepIndex)">
                ✓ Schritt erledigt (antippen zum Zurücksetzen)
              </template>
              <template v-else>
                ✓ Schritt als erledigt markieren
              </template>
            </button>
          </div>
        </section>

        <!-- Fallback bei Rezepten ohne hinterlegte Schritte -->
        <section v-else class="cooking-step-spotlight">
          <div class="cooking-step-spotlight-head">
            <span class="cooking-step-badge">Ohne einzelne Schritte</span>
          </div>
          <p class="cooking-step-instruction">
            Für dieses Rezept sind noch keine Zubereitungsschritte hinterlegt. Nutze unten die Zutatenliste und Timer – und schließe anschließend das Kochen ab.
          </p>
          <div class="cooking-step-complete-row">
            <button
              type="button"
              class="btn btn-primary"
              @click="goToCompletionStage"
            >
              ✓ Zum Abschluss: Rezept fertig gekocht!
            </button>
          </div>
        </section>

        <!-- Zugehörige Zutaten & vollständige Zutatenliste -->
        <section class="cooking-ingredients-card" aria-label="Zutaten für diesen Schritt">
          <div class="cooking-card-header">
            <h2>
              <template v-if="totalSteps > 0">
                Zugehörige Zutaten ({{ session.servings }} Port.)
              </template>
              <template v-else>
                Alle Zutaten ({{ session.servings }} Port.)
              </template>
            </h2>
            <button
              v-if="totalSteps > 0 && scaledIngredients.length > 0"
              type="button"
              class="btn btn-secondary btn-sm"
              @click="showAllIngredients = !showAllIngredients"
            >
              {{ showAllIngredients ? 'Nur Schritt-Zutaten' : `Alle (${scaledIngredients.length})` }}
            </button>
          </div>

          <ul
            v-if="totalSteps > 0 && !showAllIngredients && matchedStepIngredients.length > 0"
            class="cooking-ingredient-list"
          >
            <li
              v-for="(ing, idx) in matchedStepIngredients"
              :key="'matched-' + (ing.id ?? idx)"
              class="cooking-ingredient-item"
            >
              <strong v-if="ing.formattedQuantity" class="tabular-nums">
                {{ ing.formattedQuantity }}
              </strong>
              <span>{{ ing.name }}</span>
            </li>
          </ul>

          <p
            v-else-if="totalSteps > 0 && !showAllIngredients && matchedStepIngredients.length === 0"
            class="cooking-empty-hint"
          >
            In diesem Schritt wurde keine bestimmte Zutat direkt genannt.
            <button
              v-if="scaledIngredients.length > 0"
              type="button"
              class="cooking-inline-link"
              @click="showAllIngredients = true"
            >
              Alle {{ scaledIngredients.length }} Zutaten anzeigen
            </button>
          </p>

          <ul
            v-if="(totalSteps === 0 || showAllIngredients) && scaledIngredients.length > 0"
            class="cooking-ingredient-list"
          >
            <li
              v-for="(ing, idx) in scaledIngredients"
              :key="'all-ing-' + (ing.id ?? idx)"
              class="cooking-ingredient-item"
            >
              <strong v-if="ing.formattedQuantity" class="tabular-nums">
                {{ ing.formattedQuantity }}
              </strong>
              <span>{{ ing.name }}</span>
            </li>
          </ul>

          <p v-else-if="scaledIngredients.length === 0" class="cooking-empty-hint">
            Keine Zutaten hinterlegt.
          </p>
        </section>

        <!-- Integrierte Essens-Timer (mehrere Timer gleichzeitig) -->
        <section class="cooking-timers-card" aria-label="Koch-Timer">
          <div class="cooking-card-header">
            <div>
              <h2>Timer für dieses Gericht</h2>
              <p class="cooking-timers-subtitle">
                Mehrere Timer können gleichzeitig laufen und bleiben lokal sowie im WLAN aktiv.
              </p>
            </div>
            <button
              type="button"
              class="btn btn-secondary btn-sm"
              @click="showCustomTimerForm = !showCustomTimerForm"
            >
              {{ showCustomTimerForm ? 'Schließen' : '+ Eigener Timer' }}
            </button>
          </div>

          <div class="cooking-quick-presets">
            <button
              v-for="mins in [3, 5, 10, 15, 20]"
              :key="'preset-' + mins"
              type="button"
              class="btn btn-secondary btn-sm"
              :disabled="timerBusy"
              @click="startQuickPresetTimer(mins)"
            >
              + {{ mins }} Min
            </button>
          </div>

          <form
            v-if="showCustomTimerForm"
            class="cooking-custom-timer-form"
            @submit.prevent="createCustomCookingTimer"
          >
            <input
              v-model="customTimerTitle"
              type="text"
              maxlength="60"
              placeholder="z. B. Ofen vorheizen"
              aria-label="Timer-Name"
            />
            <div class="cooking-custom-timer-numbers">
              <input
                v-model.number="customTimerMinutes"
                type="number"
                min="0"
                max="1440"
                step="1"
                aria-label="Minuten"
                placeholder="Min"
              />
              <span>Min</span>
              <input
                v-model.number="customTimerSeconds"
                type="number"
                min="0"
                max="59"
                step="1"
                aria-label="Sekunden"
                placeholder="Sek"
              />
              <span>Sek</span>
            </div>
            <button type="submit" class="btn btn-primary btn-sm" :disabled="timerBusy">
              Starten
            </button>
          </form>

          <p v-if="timerError" class="cooking-inline-error" role="alert">
            {{ timerError }}
          </p>

          <div v-if="activeAndCompletedTimers.length > 0" class="cooking-timers-list">
            <article
              v-for="timer in activeAndCompletedTimers"
              :key="timer.id"
              class="cooking-timer-row"
              :class="{
                'is-paused': timer.state === 'paused',
                'is-done': timer.state === 'completed' || remainingForTimer(timer) === 0,
                'is-recipe-linked': timer.recipe_id === recipe.id,
              }"
            >
              <div class="cooking-timer-info">
                <strong>{{ timer.title }}</strong>
                <span class="cooking-timer-meta tabular-nums">
                  <template v-if="timer.state === 'completed' || remainingForTimer(timer) === 0">
                    🔔 Timer abgelaufen!
                  </template>
                  <template v-else-if="timer.state === 'paused'">
                    Pausiert
                  </template>
                  <template v-else>
                    Läuft · fertig ca. {{ formatTimerFinishClock(timer) }} Uhr
                  </template>
                  <template v-if="timer.recipe_id !== recipe.id">
                    · anderer Timer
                  </template>
                </span>
              </div>

              <strong class="cooking-timer-countdown tabular-nums">
                {{
                  timer.state === 'completed' || remainingForTimer(timer) === 0
                    ? 'Fertig!'
                    : formatClock(remainingForTimer(timer))
                }}
              </strong>

              <div class="cooking-timer-actions">
                <button
                  v-if="timer.state === 'running' && remainingForTimer(timer) > 0"
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="timerBusy"
                  @click="pauseTimer(timer.id)"
                >
                  Pause
                </button>
                <button
                  v-else-if="timer.state === 'paused'"
                  type="button"
                  class="btn btn-primary btn-sm"
                  :disabled="timerBusy"
                  @click="resumeTimer(timer.id)"
                >
                  Weiter
                </button>
                <button
                  v-if="timer.state === 'completed' || remainingForTimer(timer) === 0"
                  type="button"
                  class="btn btn-primary btn-sm"
                  :disabled="timerBusy"
                  @click="dismissTimer(timer.id)"
                >
                  Erledigt
                </button>
                <button
                  v-else
                  type="button"
                  class="btn btn-secondary btn-sm"
                  :disabled="timerBusy"
                  @click="cancelTimer(timer.id)"
                >
                  Abbrechen
                </button>
              </div>
            </article>
          </div>
          <p v-else class="cooking-empty-hint">
            Aktuell läuft kein Timer. Starte oben direkt eine erkannte Zeit oder wähle einen Schnellstart.
          </p>
        </section>
      </template>

      <!-- PHASE 2: ABSCHLUSS-ANSICHT ("Rezept fertig gekocht!") -->
      <section v-else class="cooking-completion-card" aria-labelledby="cooking-completion-heading">
        <div class="cooking-completion-hero">
          <span class="cooking-completion-badge">Geschafft</span>
          <h1 id="cooking-completion-heading">Rezept fertig gekocht!</h1>
          <p class="cooking-completion-subtitle">
            <strong>{{ recipe.name }}</strong>
            <span v-if="session.mealLabel"> · {{ session.mealLabel }}</span>
          </p>
          <p v-if="totalSteps > 0" class="cooking-completion-progress tabular-nums">
            {{ completedCount }} von {{ totalSteps }} Zubereitungsschritten als erledigt markiert.
          </p>
        </div>

        <button
          type="button"
          class="btn btn-secondary btn-sm cooking-back-to-steps-btn"
          :disabled="completionBusy || photoBusy"
          @click="backToStepsStage"
        >
          ← Zurück zu den Schritten
        </button>

        <!-- Portionen bestätigen / anpassen -->
        <div class="cooking-finish-block">
          <div class="cooking-finish-block-head">
            <label for="cooking-finish-servings">Gekochte Portionen bestätigen</label>
            <span class="cooking-muted-note tabular-nums">
              Standard: {{ recipeDefaultServings }} Portionen
            </span>
          </div>
          <div class="servings-adjuster-controls">
            <button
              type="button"
              aria-label="Eine Portion weniger"
              :disabled="session.servings <= 1 || completionBusy || photoBusy"
              @click="changeServings(session.servings - 1)"
            >
              −
            </button>
            <input
              id="cooking-finish-servings"
              :value="session.servings"
              type="number"
              min="1"
              max="100"
              step="1"
              :disabled="completionBusy || photoBusy"
              @input="onCompletionServingsInput"
            />
            <button
              type="button"
              aria-label="Eine Portion mehr"
              :disabled="session.servings >= 100 || completionBusy || photoBusy"
              @click="changeServings(session.servings + 1)"
            >
              +
            </button>
            <span class="servings-unit-label">Portionen</span>
          </div>
        </div>

        <!-- Kochperson & Bemerkung -->
        <div class="cooking-finish-block">
          <label for="cooking-finish-member">Wer hat gekocht? (optional)</label>
          <select
            id="cooking-finish-member"
            :value="session.cookedByMemberId ?? ''"
            :disabled="completionBusy || photoBusy"
            @change="updateSessionField({ cookedByMemberId: ($event.target as HTMLSelectElement).value || null })"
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

          <label for="cooking-finish-note">Bemerkung ergänzen (optional)</label>
          <textarea
            id="cooking-finish-note"
            :value="session.note"
            rows="3"
            maxlength="500"
            placeholder="z. B. Etwas weniger Salz genommen, kam bei den Kindern super an"
            :disabled="completionBusy || photoBusy"
            @input="updateSessionField({ note: ($event.target as HTMLTextAreaElement).value })"
          />
        </div>

        <!-- Optionale „Beim nächsten Mal“-Notiz direkt mit Kochvorgang verknüpft -->
        <div class="cooking-finish-block cooking-next-time-block">
          <label for="cooking-next-time-note">
            Möchtest du eine Notiz für das nächste Mal speichern? (optional)
          </label>
          <p class="cooking-empty-hint">
            Wird getrennt von der offiziellen Rezeptbeschreibung gespeichert und mit diesem Kochvorgang verknüpft.
          </p>
          <div class="cooking-ntn-scope-row">
            <button
              type="button"
              class="btn btn-sm"
              :class="finishNextTimeScope === 'family' ? 'btn-primary' : 'btn-secondary'"
              :disabled="completionBusy || photoBusy"
              @click="finishNextTimeScope = 'family'"
            >
              Familiennotiz
            </button>
            <button
              type="button"
              class="btn btn-sm"
              :class="finishNextTimeScope === 'personal' ? 'btn-primary' : 'btn-secondary'"
              :disabled="completionBusy || photoBusy || familyMembers.length === 0"
              @click="selectFinishPersonalScope"
            >
              Persönliche Notiz
            </button>
          </div>
          <select
            v-if="finishNextTimeScope === 'personal' && familyMembers.length > 0"
            v-model="finishNextTimeMemberId"
            class="cooking-ntn-select"
            :disabled="completionBusy || photoBusy"
          >
            <option v-for="member in familyMembers" :key="member.id" :value="member.id">
              {{ member.name }}
            </option>
          </select>
          <textarea
            id="cooking-next-time-note"
            v-model="finishNextTimeText"
            rows="2"
            maxlength="600"
            placeholder="z. B. Beim nächsten Mal doppelte Soßenmenge oder 5 Min. kürzer backen"
            :disabled="completionBusy || photoBusy"
          />
        </div>

        <!-- Kochfoto hinzufügen -->
        <div class="cooking-finish-block">
          <label>Kochfoto hinzufügen (optional)</label>
          <div class="history-photo-editor">
            <img
              v-if="completionPhotoPreview"
              class="history-form-photo-preview"
              :src="completionPhotoPreview"
              alt="Vorschau des Kochfotos"
            />
            <div class="history-photo-actions">
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="completionBusy || photoBusy"
                @click="emit('pick-photo', 'camera')"
              >
                Foto aufnehmen
              </button>
              <button
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="completionBusy || photoBusy"
                @click="emit('pick-photo', 'gallery')"
              >
                Aus Galerie wählen
              </button>
              <button
                v-if="completionPhotoPreview"
                type="button"
                class="btn btn-secondary btn-sm"
                :disabled="completionBusy || photoBusy"
                @click="emit('clear-photo')"
              >
                Foto entfernen
              </button>
            </div>
          </div>
        </div>

        <!-- Automatische Vorratsabbuchung (PROMPT 16) -->
        <section class="cook-pantry-section" aria-label="Vorratsabbuchung beim Abschluss">
          <label class="cook-pantry-toggle">
            <input
              v-model="deductPantry"
              type="checkbox"
              :disabled="completionBusy || photoBusy"
              @change="onDeductToggleChange"
            />
            <span>Verwendete Zutaten vom Vorrat abbuchen</span>
          </label>

          <div
            v-if="needsFirstTimeConfirmation"
            class="cook-first-confirm-box"
            role="region"
            aria-label="Automatischen Vorratsabzug erstmals bestätigen"
          >
            <p>
              <strong>Automatischer Vorratsverbrauch ist noch nicht bestätigt:</strong>
              Möchtest du die automatische Abbuchung für dieses und künftige Kochereignisse freischalten?
            </p>
            <label class="cook-first-confirm-checkbox">
              <input
                v-model="confirmEnableSettings"
                type="checkbox"
                :disabled="completionBusy || photoBusy"
                @change="onFirstConfirmChecked"
              />
              <span>Automatische Vorratsabbuchung bestätigen &amp; aktivieren</span>
            </label>
          </div>

          <template v-if="deductPantry">
            <div v-if="planPreview.items.length === 0" class="cook-pantry-empty">
              Für dieses Rezept sind keine Zutaten hinterlegt.
            </div>

            <template v-else>
              <div class="cook-pantry-summary-pills tabular-nums">
                <span class="cook-stat-chip is-ready">{{ planPreview.readyCount }} bereit</span>
                <span v-if="planPreview.attentionCount > 0" class="cook-stat-chip is-warn">
                  {{ planPreview.attentionCount }} prüfen
                </span>
                <span v-if="planPreview.shortfallCount > 0" class="cook-stat-chip is-short">
                  {{ planPreview.shortfallCount }} wenig Bestand
                </span>
              </div>

              <ul class="cook-ingredient-list">
                <li
                  v-for="item in planPreview.items"
                  :key="item.ingredientKey"
                  class="cook-ingredient-row"
                  :class="'status-' + item.status"
                >
                  <div class="cook-ingredient-top">
                    <div class="cook-ingredient-title">
                      <strong v-if="item.scaledQuantity !== null" class="tabular-nums">
                        {{ formatIngredientQuantity(item.scaledQuantity) }}
                        <template v-if="item.unit">{{ item.unit }}</template>
                      </strong>
                      <span>{{ item.ingredientName }}</span>
                    </div>
                    <span class="cook-status-tag" :class="'tag-' + item.status">
                      {{ statusLabel(item) }}
                    </span>
                  </div>

                  <p v-if="item.status === 'ready' && item.matchedPantryItemName" class="cook-ingredient-meta tabular-nums">
                    Vorrat „{{ item.matchedPantryItemName }}“:
                    {{ formatIngredientQuantity(item.pantryCurrentQuantity ?? 0) }} {{ item.pantryCurrentUnit }}
                    →
                    {{ formatIngredientQuantity(item.projectedRemainingQuantity ?? 0) }} {{ item.projectedRemainingUnit }}
                  </p>
                  <p v-else-if="item.warningMessage" class="cook-ingredient-warning">
                    {{ item.warningMessage }}
                  </p>

                  <div v-if="showMappingControls(item)" class="cook-ingredient-mapping">
                    <select
                      :aria-label="'Vorratsartikel für ' + item.ingredientName"
                      class="cook-mapping-select"
                      :value="getMappingSelectValue(item)"
                      :disabled="completionBusy || photoBusy"
                      @change="setIngredientOverride(item, ($event.target as HTMLSelectElement).value)"
                    >
                      <option value="auto">Automatisch (exakter Name)</option>
                      <option value="none">Nicht im Vorrat / überspringen</option>
                      <optgroup v-if="item.candidates.length > 0" label="Passende Vorschläge">
                        <option
                          v-for="cand in item.candidates"
                          :key="cand.pantryItemId"
                          :value="'item:' + cand.pantryItemId"
                        >
                          {{ cand.name }}{{ cand.quantity !== null ? ` (${formatIngredientQuantity(cand.quantity)} ${cand.unit})` : '' }}{{ cand.unitCompatible ? '' : ' ⚠ Einheit prüfen' }}
                        </option>
                      </optgroup>
                      <optgroup v-if="otherPantryItems(item).length > 0" label="Alle Vorratsartikel">
                        <option
                          v-for="pantry in otherPantryItems(item)"
                          :key="pantry.id"
                          :value="'item:' + pantry.id"
                        >
                          {{ pantry.name }}{{ pantry.quantity !== null ? ` (${formatIngredientQuantity(pantry.quantity)} ${pantry.unit})` : '' }}{{ areCookingUnitsCompatible(pantry.unit, item.unit) ? '' : ' ⚠ Einheit' }}
                        </option>
                      </optgroup>
                    </select>

                    <label v-if="hasCustomOverride(item.ingredientKey)" class="cook-persist-checkbox">
                      <input
                        type="checkbox"
                        :checked="isOverridePersisted(item.ingredientKey)"
                        :disabled="completionBusy || photoBusy"
                        @change="togglePersistOverride(item.ingredientKey, ($event.target as HTMLInputElement).checked)"
                      />
                      <span>Auswahl dauerhaft im Rezept speichern</span>
                    </label>
                  </div>

                  <button
                    v-else-if="pantryItems.length > 0"
                    type="button"
                    class="cook-edit-mapping-btn"
                    :disabled="completionBusy || photoBusy"
                    @click="expandedMappingKeys[item.ingredientKey] = true"
                  >
                    Zuordnung anpassen
                  </button>
                </li>
              </ul>
            </template>
          </template>
        </section>

        <p v-if="completionError" class="cooking-inline-error" role="alert">
          {{ completionError }}
        </p>

        <div class="cooking-completion-actions">
          <button
            type="button"
            class="btn btn-primary cooking-finish-submit-btn"
            :disabled="completionBusy || photoBusy || (deductPantry && needsFirstTimeConfirmation && !confirmEnableSettings)"
            @click="submitCompletion"
          >
            {{ completionBusy ? 'Wird abgeschlossen ...' : '✓ Kochvorgang abschließen & speichern' }}
          </button>
        </div>
      </section>
    </main>

    <!-- Große Schritt-Steuerung am unteren Bildschirmrand (nur in Phase 1) -->
    <footer v-if="session.stage === 'steps'" class="cooking-bottom-bar">
      <button
        type="button"
        class="cooking-nav-btn is-prev"
        :disabled="safeStepIndex <= 0 || totalSteps === 0"
        @click="goToPreviousStep"
      >
        ‹ Vorheriger
      </button>

      <button
        v-if="totalSteps > 0 && safeStepIndex < totalSteps - 1"
        type="button"
        class="cooking-nav-btn is-next"
        @click="goToNextStep"
      >
        Nächster ›
      </button>

      <button
        v-else
        type="button"
        class="cooking-nav-btn is-finish"
        @click="goToCompletionStage"
      >
        ✓ Fertig gekocht!
      </button>

      <button
        v-if="totalSteps > 1 && safeStepIndex < totalSteps - 1"
        type="button"
        class="cooking-quick-finish-link"
        @click="goToCompletionStage"
      >
        Direkt zum Abschluss ›
      </button>
    </footer>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import {
  analyzeRecipeCookingConsumption,
  areCookingUnitsCompatible,
} from '../services/cooking-consumption-service';
import type {
  CookingIngredientDeductionPreview,
  CookingIngredientMappingOverride,
  PantryCookingDeductionSettings,
} from '../services/cooking-consumption-types';
import {
  extractStepDurations,
  matchIngredientsForStep,
  scaleRecipeIngredients,
  type CookingModeSession,
  type CookingStepDurationHint,
} from '../services/cooking-mode-service';
import type { FamilyMember } from '../services/family-repository';
import type { PantryItem, StorageLocation } from '../services/pantry-repository';
import type { Recipe } from '../services/recipe-repository';
import { formatIngredientQuantity } from '../services/recipe-scaling';
import { formatTimerDuration, SharedTimerService } from '../services/shared-timer-service';
import {
  RecipeNextTimeNotesRepository,
  type RecipeNextTimeNote,
  type RecipeNextTimeNoteScope,
} from '../services/recipe-next-time-notes-repository';
import type { SharedTimerRecord } from '../services/sync-types';

export interface CookingModeCompletePayload {
  servings: number;
  memberId: string | null;
  note: string;
  deductPantry: boolean;
  confirmEnableSettings: boolean;
  mappings: CookingIngredientMappingOverride[];
  nextTimeNote?: {
    text: string;
    scope: RecipeNextTimeNoteScope;
    memberId: string | null;
  } | null;
}

const props = defineProps<{
  visible: boolean;
  session: CookingModeSession | null;
  recipe: Recipe | null;
  recipePhotoUrl: string | null;
  wakeLockActive: boolean;
  familyMembers: ReadonlyArray<FamilyMember>;
  pantryItems: ReadonlyArray<PantryItem>;
  storageLocations: ReadonlyArray<StorageLocation>;
  pantryCookingSettings: PantryCookingDeductionSettings;
  timerRefreshToken: number;
  completionBusy: boolean;
  photoBusy: boolean;
  completionPhotoPreview: string | null;
  completionError: string | null;
  voiceAssistantEnabled?: boolean;
}>();

const emit = defineEmits<{
  (e: 'update-session', next: CookingModeSession): void;
  (e: 'pause'): void;
  (e: 'resume'): void;
  (e: 'exit-later'): void;
  (e: 'restart'): void;
  (e: 'abort'): void;
  (e: 'timers-changed'): void;
  (e: 'pick-photo', source: 'camera' | 'gallery'): void;
  (e: 'clear-photo'): void;
  (e: 'complete', payload: CookingModeCompletePayload): void;
  (e: 'open-voice'): void;
}>();

const timerService = SharedTimerService.getInstance();

const showAllStepsPanel = ref(false);
const showAllIngredients = ref(false);
const hideHeroPhoto = ref(false);
const confirmAbortOpen = ref(false);

const timers = ref<SharedTimerRecord[]>([]);
const nowTick = ref(Date.now());
const timerBusy = ref(false);
const timerError = ref<string | null>(null);
const showCustomTimerForm = ref(false);
const customTimerTitle = ref('');
const customTimerMinutes = ref(10);
const customTimerSeconds = ref(0);

const deductPantry = ref(true);
const confirmEnableSettings = ref(false);
const overridesByKey = ref<Record<string, CookingIngredientMappingOverride>>({});
const expandedMappingKeys = ref<Record<string, boolean>>({});

const nextTimeNotesRepo = new RecipeNextTimeNotesRepository();
const activeNextTimeNotes = ref<RecipeNextTimeNote[]>([]);
const notesBannerDismissed = ref(false);
const cookingNotesBusy = ref(false);
const cookingNotesError = ref<string | null>(null);
const editingCookingNoteId = ref<string | null>(null);
const editingCookingNoteText = ref('');
const showNewCookingNoteForm = ref(false);
const newCookingNoteScope = ref<RecipeNextTimeNoteScope>('family');
const newCookingNoteMemberId = ref('');
const newCookingNoteText = ref('');

const finishNextTimeText = ref('');
const finishNextTimeScope = ref<RecipeNextTimeNoteScope>('family');
const finishNextTimeMemberId = ref('');

let tickInterval: number | null = null;
let autoFinishCheckPending = false;

const stepsList = computed(() =>
  (props.recipe?.steps ?? []).map(step => step.trim()).filter(Boolean),
);
const totalSteps = computed(() => stepsList.value.length);

const safeStepIndex = computed(() => {
  if (!props.session || totalSteps.value === 0) return 0;
  return Math.min(Math.max(0, props.session.currentStepIndex), totalSteps.value - 1);
});

const currentStepNumber = computed(() => safeStepIndex.value + 1);
const currentStepInstruction = computed(
  () => stepsList.value[safeStepIndex.value] ?? '',
);

const recipeDefaultServings = computed(() => {
  const s = Number(props.recipe?.default_servings ?? 4);
  return Number.isFinite(s) && s > 0 ? Math.round(s) : 4;
});

const completedSet = computed(
  () => new Set(props.session?.completedStepIndices ?? []),
);

const completedCount = computed(() => {
  if (totalSteps.value === 0) return 0;
  let count = 0;
  for (let i = 0; i < totalSteps.value; i += 1) {
    if (completedSet.value.has(i)) count += 1;
  }
  return count;
});

const progressPercent = computed(() => {
  if (totalSteps.value === 0) return 100;
  return Math.round((completedCount.value / totalSteps.value) * 100);
});

const scaledIngredients = computed(() => {
  if (!props.recipe || !props.session) return [];
  return scaleRecipeIngredients(props.recipe, props.session.servings);
});

const matchedStepIngredients = computed(() =>
  matchIngredientsForStep(currentStepInstruction.value, scaledIngredients.value),
);

const stepDurations = computed(() =>
  extractStepDurations(currentStepInstruction.value),
);

const activeAndCompletedTimers = computed(() => {
  const recipeId = props.recipe?.id;
  return timers.value
    .filter(
      t =>
        t.state === 'running' ||
        t.state === 'paused' ||
        t.state === 'completed',
    )
    .sort((a, b) => {
      const aLinked = a.recipe_id === recipeId ? 0 : 1;
      const bLinked = b.recipe_id === recipeId ? 0 : 1;
      if (aLinked !== bLinked) return aLinked - bLinked;
      const aDone = a.state === 'completed' || remainingForTimer(a) === 0 ? 0 : 1;
      const bDone = b.state === 'completed' || remainingForTimer(b) === 0 ? 0 : 1;
      if (aDone !== bDone) return aDone - bDone;
      return remainingForTimer(a) - remainingForTimer(b);
    });
});

const needsFirstTimeConfirmation = computed(
  () =>
    !props.pantryCookingSettings.enabled &&
    props.pantryCookingSettings.confirmedAt === null,
);

const overridesMap = computed(() => {
  const map = new Map<string, CookingIngredientMappingOverride>();
  for (const [key, value] of Object.entries(overridesByKey.value)) {
    map.set(key, value);
  }
  return map;
});

const planPreview = computed(() => {
  const servings = props.session?.servings ?? recipeDefaultServings.value;
  if (!props.recipe) {
    return {
      recipeId: '',
      recipeName: '',
      recipeDefaultServings: 4,
      cookedServings: servings,
      settings: props.pantryCookingSettings,
      items: [],
      readyCount: 0,
      attentionCount: 0,
      shortfallCount: 0,
    };
  }
  return analyzeRecipeCookingConsumption({
    recipe: props.recipe,
    cookedServings: servings,
    pantryItems: props.pantryItems,
    locations: props.storageLocations,
    settings: props.pantryCookingSettings,
    overrides: overridesMap.value,
  });
});

function isStepCompleted(index: number): boolean {
  return completedSet.value.has(index);
}

function updateSessionField(patch: Partial<CookingModeSession>): void {
  if (!props.session) return;
  emit('update-session', {
    ...props.session,
    ...patch,
    updatedAt: new Date().toISOString(),
  });
}

function changeServings(nextServings: number): void {
  if (!props.session) return;
  const clamped = Math.min(100, Math.max(1, Math.round(nextServings)));
  updateSessionField({ servings: clamped });
}

function onCompletionServingsInput(event: Event): void {
  const raw = Number((event.target as HTMLInputElement).value);
  if (!Number.isFinite(raw)) return;
  changeServings(raw);
}

function toggleStepCompleted(index: number): void {
  if (!props.session) return;
  const next = new Set(props.session.completedStepIndices);
  if (next.has(index)) {
    next.delete(index);
  } else {
    next.add(index);
  }
  updateSessionField({
    completedStepIndices: Array.from(next).sort((a, b) => a - b),
  });
}

function jumpToStep(index: number): void {
  if (!props.session || totalSteps.value === 0) return;
  const clamped = Math.min(Math.max(0, index), totalSteps.value - 1);
  showAllStepsPanel.value = false;
  showAllIngredients.value = false;
  updateSessionField({
    currentStepIndex: clamped,
    stage: 'steps',
  });
}

function goToPreviousStep(): void {
  if (safeStepIndex.value <= 0) return;
  jumpToStep(safeStepIndex.value - 1);
}

function goToNextStep(): void {
  if (!props.session) return;
  if (safeStepIndex.value >= totalSteps.value - 1) {
    goToCompletionStage();
    return;
  }
  const nextCompleted = new Set(props.session.completedStepIndices);
  nextCompleted.add(safeStepIndex.value);
  showAllIngredients.value = false;
  updateSessionField({
    currentStepIndex: safeStepIndex.value + 1,
    completedStepIndices: Array.from(nextCompleted).sort((a, b) => a - b),
    stage: 'steps',
  });
}

function goToCompletionStage(): void {
  if (!props.session) return;
  const nextCompleted = new Set(props.session.completedStepIndices);
  if (totalSteps.value > 0) {
    nextCompleted.add(safeStepIndex.value);
  }
  showAllStepsPanel.value = false;
  updateSessionField({
    completedStepIndices: Array.from(nextCompleted).sort((a, b) => a - b),
    stage: 'completion',
  });
}

function backToStepsStage(): void {
  updateSessionField({ stage: 'steps' });
}

function handleExitLater(): void {
  showAllStepsPanel.value = false;
  confirmAbortOpen.value = false;
  emit('exit-later');
}

async function loadTimers(): Promise<void> {
  nowTick.value = Date.now();
  try {
    timers.value = await timerService.listTimers({
      includeFinished: true,
      nowMs: nowTick.value,
    });
  } catch {
    // Bei fehlender Verbindung in Tests/Vorschau still abfangen.
  }
}

function remainingForTimer(timer: SharedTimerRecord): number {
  return timerService.computeRemainingMs(timer, nowTick.value);
}

function formatClock(ms: number): string {
  return formatTimerDuration(ms);
}

function formatTimerFinishClock(timer: SharedTimerRecord): string {
  const targetMs = timerService.computeEstimatedFinishMs(timer, nowTick.value);
  if (!targetMs) return '--:--';
  return new Intl.DateTimeFormat('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(targetMs));
}

async function startTimerFromHint(hint: CookingStepDurationHint): Promise<void> {
  if (!props.recipe || !props.session) return;
  timerBusy.value = true;
  timerError.value = null;
  try {
    await timerService.createTimer({
      title: `${props.recipe.name}: Schritt ${currentStepNumber.value}`,
      durationSeconds: Math.max(1, Math.round(hint.durationMs / 1000)),
      recipeId: props.recipe.id,
      plannedItemId: props.session.plannedItemId,
    });
    await loadTimers();
    emit('timers-changed');
  } catch (error) {
    timerError.value =
      error instanceof Error ? error.message : 'Timer konnte nicht gestartet werden.';
  } finally {
    timerBusy.value = false;
  }
}

async function startQuickPresetTimer(minutes: number): Promise<void> {
  if (!props.recipe || !props.session) return;
  timerBusy.value = true;
  timerError.value = null;
  try {
    await timerService.createTimer({
      title: `${props.recipe.name} (${minutes} Min.)`,
      durationMinutes: minutes,
      recipeId: props.recipe.id,
      plannedItemId: props.session.plannedItemId,
    });
    await loadTimers();
    emit('timers-changed');
  } catch (error) {
    timerError.value =
      error instanceof Error ? error.message : 'Timer konnte nicht gestartet werden.';
  } finally {
    timerBusy.value = false;
  }
}

async function createCustomCookingTimer(): Promise<void> {
  if (!props.recipe || !props.session) return;
  timerBusy.value = true;
  timerError.value = null;
  try {
    await timerService.createTimer({
      title:
        customTimerTitle.value.trim() ||
        `${props.recipe.name}: Schritt ${currentStepNumber.value}`,
      durationMinutes: Number(customTimerMinutes.value) || 0,
      durationSeconds: Number(customTimerSeconds.value) || 0,
      recipeId: props.recipe.id,
      plannedItemId: props.session.plannedItemId,
    });
    customTimerTitle.value = '';
    customTimerMinutes.value = 10;
    customTimerSeconds.value = 0;
    showCustomTimerForm.value = false;
    await loadTimers();
    emit('timers-changed');
  } catch (error) {
    timerError.value =
      error instanceof Error ? error.message : 'Timer konnte nicht gestartet werden.';
  } finally {
    timerBusy.value = false;
  }
}

async function pauseTimer(timerId: string): Promise<void> {
  timerBusy.value = true;
  try {
    await timerService.pauseTimer(timerId);
    await loadTimers();
    emit('timers-changed');
  } finally {
    timerBusy.value = false;
  }
}

async function resumeTimer(timerId: string): Promise<void> {
  timerBusy.value = true;
  try {
    await timerService.resumeTimer(timerId);
    await loadTimers();
    emit('timers-changed');
  } finally {
    timerBusy.value = false;
  }
}

async function cancelTimer(timerId: string): Promise<void> {
  timerBusy.value = true;
  try {
    await timerService.cancelTimer(timerId);
    await loadTimers();
    emit('timers-changed');
  } finally {
    timerBusy.value = false;
  }
}

async function dismissTimer(timerId: string): Promise<void> {
  timerBusy.value = true;
  try {
    await timerService.deleteTimer(timerId);
    await loadTimers();
    emit('timers-changed');
  } finally {
    timerBusy.value = false;
  }
}

function onDeductToggleChange(): void {
  if (deductPantry.value && needsFirstTimeConfirmation.value) {
    confirmEnableSettings.value = true;
  }
}

function onFirstConfirmChecked(): void {
  if (confirmEnableSettings.value) {
    deductPantry.value = true;
  }
}

function showMappingControls(item: CookingIngredientDeductionPreview): boolean {
  if (expandedMappingKeys.value[item.ingredientKey]) return true;
  return (
    item.status === 'needs-manual-mapping' ||
    item.status === 'ambiguous' ||
    item.status === 'missing-pantry-item' ||
    item.status === 'incompatible-unit' ||
    hasCustomOverride(item.ingredientKey)
  );
}

function hasCustomOverride(key: string): boolean {
  return Boolean(overridesByKey.value[key]);
}

function isOverridePersisted(key: string): boolean {
  return Boolean(overridesByKey.value[key]?.persistToRecipe);
}

function togglePersistOverride(key: string, checked: boolean): void {
  const current = overridesByKey.value[key];
  if (!current) return;
  overridesByKey.value = {
    ...overridesByKey.value,
    [key]: { ...current, persistToRecipe: checked },
  };
}

function getMappingSelectValue(item: CookingIngredientDeductionPreview): string {
  const override = overridesByKey.value[item.ingredientKey];
  const mode = override?.linkMode ?? item.linkMode;
  const pantryId = override ? override.pantryItemId : item.selectedPantryItemId;
  if (mode === 'none') return 'none';
  if (mode === 'linked' && pantryId) return `item:${pantryId}`;
  if (override?.linkMode === 'auto') return 'auto';
  if (item.linkMode === 'linked' && item.selectedPantryItemId) {
    return `item:${item.selectedPantryItemId}`;
  }
  return 'auto';
}

function setIngredientOverride(
  item: CookingIngredientDeductionPreview,
  rawValue: string,
): void {
  if (rawValue === 'auto') {
    const next = { ...overridesByKey.value };
    delete next[item.ingredientKey];
    overridesByKey.value = next;
    return;
  }
  if (rawValue === 'none') {
    overridesByKey.value = {
      ...overridesByKey.value,
      [item.ingredientKey]: {
        recipeIngredientId: item.recipeIngredientId,
        ingredientName: item.ingredientName,
        pantryItemId: null,
        linkMode: 'none',
        persistToRecipe: overridesByKey.value[item.ingredientKey]?.persistToRecipe ?? false,
      },
    };
    return;
  }
  if (rawValue.startsWith('item:')) {
    const pantryItemId = rawValue.slice(5);
    overridesByKey.value = {
      ...overridesByKey.value,
      [item.ingredientKey]: {
        recipeIngredientId: item.recipeIngredientId,
        ingredientName: item.ingredientName,
        pantryItemId,
        linkMode: 'linked',
        persistToRecipe: overridesByKey.value[item.ingredientKey]?.persistToRecipe ?? true,
      },
    };
  }
}

function otherPantryItems(item: CookingIngredientDeductionPreview): PantryItem[] {
  const candidateIds = new Set(item.candidates.map(c => c.pantryItemId));
  return [...props.pantryItems]
    .filter(p => !candidateIds.has(p.id))
    .sort((a, b) => a.name.localeCompare(b.name, 'de-DE'));
}

function statusLabel(item: CookingIngredientDeductionPreview): string {
  switch (item.status) {
    case 'ready':
      return `−${formatIngredientQuantity(item.projectedDeductedQuantity)} ${item.unit || item.pantryCurrentUnit}`.trim();
    case 'insufficient-stock':
      return `−${formatIngredientQuantity(item.projectedDeductedQuantity)} (knapp)`;
    case 'opted-out':
      return 'Übersprungen';
    case 'no-quantity':
      return 'Ohne Menge';
    case 'pantry-no-quantity':
      return 'Vorrat ohne Menge';
    case 'incompatible-unit':
      return 'Einheit prüfen';
    case 'ambiguous':
      return 'Mehrdeutig';
    case 'missing-pantry-item':
      return 'Vorrat fehlt';
    default:
      return 'Zuordnen';
  }
}

async function loadCookingNextTimeNotes(): Promise<void> {
  if (!props.recipe?.id) {
    activeNextTimeNotes.value = [];
    return;
  }
  try {
    cookingNotesError.value = null;
    activeNextTimeNotes.value = await nextTimeNotesRepo.listActiveForCookingStart(
      props.recipe.id,
      props.session?.cookedByMemberId ?? null,
    );
  } catch (err) {
    cookingNotesError.value = err instanceof Error ? err.message : String(err);
  }
}

function cookingMemberName(memberId: string | null): string {
  if (!memberId) return 'Persönlich';
  return props.familyMembers.find(m => m.id === memberId)?.name ?? 'Familienmitglied';
}

function openNewCookingNoteForm(): void {
  newCookingNoteScope.value = 'family';
  newCookingNoteMemberId.value =
    props.session?.cookedByMemberId ?? props.familyMembers[0]?.id ?? '';
  newCookingNoteText.value = '';
  showNewCookingNoteForm.value = true;
}

async function createCookingNote(): Promise<void> {
  if (!props.recipe?.id || !newCookingNoteText.value.trim()) return;
  cookingNotesBusy.value = true;
  cookingNotesError.value = null;
  try {
    await nextTimeNotesRepo.create({
      recipe_id: props.recipe.id,
      scope: newCookingNoteScope.value,
      member_id: newCookingNoteScope.value === 'personal' ? newCookingNoteMemberId.value : null,
      note_text: newCookingNoteText.value,
    });
    newCookingNoteText.value = '';
    showNewCookingNoteForm.value = false;
    await loadCookingNextTimeNotes();
  } catch (err) {
    cookingNotesError.value = err instanceof Error ? err.message : String(err);
  } finally {
    cookingNotesBusy.value = false;
  }
}

async function acknowledgeCookingNote(noteId: string): Promise<void> {
  cookingNotesBusy.value = true;
  cookingNotesError.value = null;
  try {
    await nextTimeNotesRepo.acknowledge(noteId);
    await loadCookingNextTimeNotes();
  } catch (err) {
    cookingNotesError.value = err instanceof Error ? err.message : String(err);
  } finally {
    cookingNotesBusy.value = false;
  }
}

function startCookingNoteEdit(note: RecipeNextTimeNote): void {
  editingCookingNoteId.value = note.id;
  editingCookingNoteText.value = note.note_text;
}

async function saveCookingNoteEdit(noteId: string): Promise<void> {
  if (!editingCookingNoteText.value.trim()) return;
  cookingNotesBusy.value = true;
  cookingNotesError.value = null;
  try {
    await nextTimeNotesRepo.update(noteId, { note_text: editingCookingNoteText.value });
    editingCookingNoteId.value = null;
    editingCookingNoteText.value = '';
    await loadCookingNextTimeNotes();
  } catch (err) {
    cookingNotesError.value = err instanceof Error ? err.message : String(err);
  } finally {
    cookingNotesBusy.value = false;
  }
}

async function archiveCookingNote(noteId: string): Promise<void> {
  cookingNotesBusy.value = true;
  cookingNotesError.value = null;
  try {
    await nextTimeNotesRepo.archive(noteId);
    await loadCookingNextTimeNotes();
  } catch (err) {
    cookingNotesError.value = err instanceof Error ? err.message : String(err);
  } finally {
    cookingNotesBusy.value = false;
  }
}

function selectFinishPersonalScope(): void {
  finishNextTimeScope.value = 'personal';
  if (!finishNextTimeMemberId.value) {
    finishNextTimeMemberId.value =
      props.session?.cookedByMemberId ?? props.familyMembers[0]?.id ?? '';
  }
}

function submitCompletion(): void {
  if (!props.session || props.completionBusy || props.photoBusy) return;
  const trimmedNextTime = finishNextTimeText.value.trim();
  const nextTimeMember =
    finishNextTimeScope.value === 'personal'
      ? finishNextTimeMemberId.value || props.session.cookedByMemberId || props.familyMembers[0]?.id || null
      : null;

  emit('complete', {
    servings: props.session.servings,
    memberId: props.session.cookedByMemberId,
    note: props.session.note,
    deductPantry: deductPantry.value,
    confirmEnableSettings: confirmEnableSettings.value,
    mappings: Object.values(overridesByKey.value),
    nextTimeNote:
      trimmedNextTime && (finishNextTimeScope.value === 'family' || nextTimeMember)
        ? {
            text: trimmedNextTime,
            scope: finishNextTimeScope.value,
            memberId: nextTimeMember,
          }
        : null,
  });
}

watch(
  () => [props.visible, props.recipe?.id] as const,
  ([isVisible]) => {
    if (!isVisible) return;
    deductPantry.value = props.pantryCookingSettings.enabled;
    confirmEnableSettings.value = false;
    confirmAbortOpen.value = false;
    notesBannerDismissed.value = false;
    editingCookingNoteId.value = null;
    showNewCookingNoteForm.value = false;
    finishNextTimeText.value = '';
    finishNextTimeScope.value = 'family';
    finishNextTimeMemberId.value =
      props.session?.cookedByMemberId ?? props.familyMembers[0]?.id ?? '';
    void loadTimers();
    void loadCookingNextTimeNotes();
  },
  { immediate: true },
);

watch(
  () => props.session?.cookedByMemberId,
  () => {
    if (props.visible && props.recipe?.id) {
      void loadCookingNextTimeNotes();
    }
  },
);

watch(
  () => props.timerRefreshToken,
  () => {
    if (props.visible) {
      void loadTimers();
    }
  },
);

watch(
  () => props.session?.recipeId,
  () => {
    overridesByKey.value = {};
    expandedMappingKeys.value = {};
    showAllStepsPanel.value = false;
    showAllIngredients.value = false;
    confirmAbortOpen.value = false;
  },
);

onMounted(() => {
  if (props.visible) {
    void loadTimers();
  }
  tickInterval = window.setInterval(() => {
    if (!props.visible) return;
    const now = Date.now();
    nowTick.value = now;
    const anyExpired = timers.value.some(
      t => t.state === 'running' && timerService.computeRemainingMs(t, now) === 0,
    );
    if (anyExpired && !autoFinishCheckPending) {
      autoFinishCheckPending = true;
      void loadTimers()
        .then(() => emit('timers-changed'))
        .finally(() => {
          autoFinishCheckPending = false;
        });
    }
  }, 1000);
});

onUnmounted(() => {
  if (tickInterval !== null) {
    window.clearInterval(tickInterval);
    tickInterval = null;
  }
});
</script>

<style scoped>
.cooking-mode-shell {
  position: fixed;
  inset: 0;
  z-index: calc(var(--z-modal) + 10);
  display: flex;
  flex-direction: column;
  background: var(--color-bg-canvas);
  color: var(--color-text-primary);
  overflow: hidden;
}

.cooking-topbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: max(var(--space-2), env(safe-area-inset-top)) var(--space-3) var(--space-2);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
  flex-shrink: 0;
}

.cooking-topbar-center {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  min-width: 100px;
}

.cooking-step-counter {
  font-size: var(--text-md);
  font-weight: 750;
  color: var(--color-text-primary);
}

.cooking-wake-status {
  font-size: 0.72rem;
  font-weight: 650;
  color: var(--color-text-muted);
}

.cooking-wake-status.is-awake {
  color: var(--color-primary-text);
}

.cooking-wake-status.is-paused {
  color: var(--color-warning-text);
}

.cooking-topbar-actions {
  display: flex;
  align-items: center;
  gap: 6px;
}

.cooking-top-btn {
  min-height: 40px;
  padding: 6px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  font-size: var(--text-sm);
  font-weight: 650;
}

.cooking-top-btn.is-primary {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: var(--color-text-on-primary);
}

.cooking-paused-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-3);
  border-bottom: 1px solid var(--color-warning-border);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
  flex-shrink: 0;
}

.cooking-paused-copy {
  display: grid;
  gap: 2px;
  font-size: var(--text-xs);
  flex: 1 1 200px;
}

.cooking-paused-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cooking-all-steps-drawer {
  flex-shrink: 0;
  max-height: 52vh;
  overflow-y: auto;
  padding: var(--space-3);
  border-bottom: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  display: grid;
  gap: var(--space-3);
}

.cooking-all-steps-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
}

.cooking-all-steps-header h2 {
  font-size: var(--text-md);
}

.cooking-all-steps-header-actions {
  display: flex;
  gap: 6px;
}

.cooking-all-steps-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-2);
}

.cooking-all-step-item {
  display: flex;
  align-items: stretch;
  gap: var(--space-2);
  padding: var(--space-2);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.cooking-all-step-item.is-current {
  border-color: var(--color-primary);
  background: var(--color-primary-soft);
}

.cooking-all-step-item.is-completed {
  border-color: var(--color-success-border);
}

.cooking-all-step-check {
  flex-shrink: 0;
  width: 40px;
  min-height: 40px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  font-weight: 700;
  color: var(--color-text-primary);
}

.cooking-all-step-item.is-completed .cooking-all-step-check {
  background: var(--color-success);
  border-color: var(--color-success);
  color: var(--color-text-on-primary);
}

.cooking-all-step-jump {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 2px;
  text-align: left;
  padding: 2px 4px;
}

.cooking-all-step-label {
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--color-primary-text);
}

.cooking-all-step-label em {
  font-style: normal;
  color: var(--color-accent-text);
}

.cooking-all-step-preview {
  font-size: var(--text-sm);
  color: var(--color-text-primary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.cooking-main {
  flex: 1 1 auto;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  padding: var(--space-3);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  max-width: 820px;
  width: 100%;
  margin: 0 auto;
}

.cooking-hero-card,
.cooking-step-spotlight,
.cooking-ingredients-card,
.cooking-timers-card,
.cooking-completion-card {
  background: var(--color-bg-surface);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  box-shadow: var(--shadow-card);
  padding: var(--space-4);
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.cooking-hero-media {
  position: relative;
  border-radius: var(--radius-md);
  overflow: hidden;
  background: var(--color-bg-secondary);
}

.cooking-hero-img {
  display: block;
  width: 100%;
  max-height: 220px;
  object-fit: cover;
}

.cooking-photo-toggle-btn {
  position: absolute;
  right: var(--space-2);
  bottom: var(--space-2);
  min-height: 34px;
  padding: 4px 10px;
  border-radius: var(--radius-sm);
  background: rgba(25, 24, 22, 0.72);
  color: #ffffff;
  font-size: var(--text-xs);
  font-weight: 600;
}

.cooking-hero-title-row {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: var(--space-2);
}

.cooking-meal-context {
  font-size: var(--text-xs);
  font-weight: 650;
  color: var(--color-accent-text);
  margin-bottom: 2px;
}

.cooking-recipe-title {
  font-size: clamp(1.25rem, 3.8vw, 1.7rem);
  line-height: 1.25;
}

.cooking-hero-servings-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border-subtle);
}

.cooking-servings-label {
  font-size: var(--text-sm);
  font-weight: 650;
  color: var(--color-text-secondary);
}

.cooking-servings-stepper {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}

.cooking-servings-stepper button {
  width: 40px;
  height: 40px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-elevated);
  font-size: 1.2rem;
  font-weight: 700;
}

.cooking-servings-stepper strong {
  min-width: 28px;
  text-align: center;
  font-size: var(--text-lg);
}

.cooking-scaled-hint {
  font-size: var(--text-xs);
  color: var(--color-primary-text);
}

.cooking-progress-block {
  display: grid;
  gap: 8px;
}

.cooking-progress-meta {
  display: flex;
  justify-content: space-between;
  font-size: var(--text-xs);
  font-weight: 650;
  color: var(--color-text-secondary);
}

.cooking-progress-track {
  height: 10px;
  border-radius: var(--radius-full);
  background: var(--color-bg-muted);
  overflow: hidden;
}

.cooking-progress-fill {
  height: 100%;
  background: var(--color-primary);
  border-radius: var(--radius-full);
  transition: width 200ms ease;
}

.cooking-step-dots {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cooking-step-dot {
  min-width: 38px;
  height: 38px;
  padding: 0 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-elevated);
  font-size: var(--text-sm);
  font-weight: 700;
  color: var(--color-text-secondary);
}

.cooking-step-dot.is-completed {
  border-color: var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-primary-text);
}

.cooking-step-dot.is-current {
  border-color: var(--color-primary);
  background: var(--color-primary);
  color: var(--color-text-on-primary);
}

.cooking-step-spotlight {
  border-width: 2px;
  border-color: var(--color-primary-border);
  background: var(--color-bg-elevated);
  padding: clamp(16px, 3.8vw, 24px);
}

.cooking-step-spotlight.is-completed {
  border-color: var(--color-success-border);
}

.cooking-step-spotlight-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.cooking-step-badge {
  font-size: var(--text-sm);
  font-weight: 750;
  color: var(--color-primary-text);
}

.cooking-step-done-badge {
  font-size: var(--text-xs);
  font-weight: 750;
  padding: 4px 10px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-primary-text);
}

.cooking-step-instruction {
  font-size: clamp(1.18rem, 4.1vw, 1.55rem);
  line-height: 1.55;
  font-weight: 550;
  color: var(--color-text-primary);
  white-space: pre-line;
  word-break: break-word;
}

.cooking-step-durations {
  display: grid;
  gap: 8px;
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border-subtle);
}

.cooking-section-kicker {
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--color-text-secondary);
}

.cooking-duration-buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.cooking-duration-start-btn {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-height: 46px;
  padding: 8px 14px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-accent-border);
  background: var(--color-accent-soft);
  color: var(--color-accent-text);
  font-size: var(--text-sm);
  font-weight: 700;
}

.cooking-duration-start-btn small {
  font-weight: 500;
  opacity: 0.85;
}

.cooking-step-complete-row {
  padding-top: var(--space-1);
}

.cooking-mark-step-btn {
  width: 100%;
  min-height: 50px;
  padding: 10px 16px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-primary-text);
  font-size: var(--text-base);
  font-weight: 700;
}

.cooking-mark-step-btn.is-completed {
  background: var(--color-success);
  border-color: var(--color-success);
  color: var(--color-text-on-primary);
}

.cooking-card-header {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: var(--space-2);
}

.cooking-card-header h2 {
  font-size: var(--text-md);
}

.cooking-timers-subtitle,
.cooking-empty-hint,
.cooking-muted-note {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.cooking-inline-link {
  color: var(--color-primary-text);
  text-decoration: underline;
  font-size: var(--text-xs);
  font-weight: 700;
  padding: 2px 4px;
}

.cooking-ingredient-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: 8px;
}

.cooking-ingredient-item {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
  font-size: var(--text-md);
}

.cooking-ingredient-item strong {
  color: var(--color-primary-text);
}

.cooking-quick-presets {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cooking-custom-timer-form {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.cooking-custom-timer-form input[type='text'] {
  min-height: 44px;
  padding: 8px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.cooking-custom-timer-numbers {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.cooking-custom-timer-numbers input {
  width: 78px;
  min-height: 44px;
  padding: 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
}

.cooking-timers-list {
  display: grid;
  gap: var(--space-2);
}

.cooking-timer-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.cooking-timer-row.is-recipe-linked {
  border-color: var(--color-primary-border);
}

.cooking-timer-row.is-done {
  border-color: var(--color-accent);
  background: var(--color-accent-soft);
}

.cooking-timer-info {
  flex: 1 1 160px;
  display: grid;
  gap: 2px;
}

.cooking-timer-meta {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.cooking-timer-countdown {
  font-size: clamp(1.15rem, 3vw, 1.45rem);
  color: var(--color-primary-text);
  min-width: 78px;
  text-align: center;
}

.cooking-timer-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cooking-bottom-bar {
  flex-shrink: 0;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-3) max(var(--space-3), env(safe-area-inset-bottom));
  border-top: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-nav);
}

.cooking-nav-btn {
  min-height: 54px;
  padding: 12px 14px;
  border-radius: var(--radius-md);
  font-size: var(--text-md);
  font-weight: 750;
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
}

.cooking-nav-btn.is-next,
.cooking-nav-btn.is-finish {
  background: var(--color-primary);
  border-color: var(--color-primary);
  color: var(--color-text-on-primary);
}

.cooking-nav-btn:disabled {
  opacity: 0.42;
}

.cooking-quick-finish-link {
  grid-column: 1 / -1;
  min-height: 36px;
  font-size: var(--text-xs);
  font-weight: 650;
  color: var(--color-text-secondary);
  text-decoration: underline;
}

.cooking-completion-hero {
  display: grid;
  gap: 6px;
}

.cooking-completion-badge {
  justify-self: start;
  padding: 4px 10px;
  border-radius: var(--radius-xs);
  background: var(--color-success-soft);
  border: 1px solid var(--color-success-border);
  color: var(--color-primary-text);
  font-size: var(--text-xs);
  font-weight: 750;
}

.cooking-completion-hero h1 {
  font-size: clamp(1.35rem, 4vw, 1.85rem);
}

.cooking-completion-subtitle,
.cooking-completion-progress {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.cooking-back-to-steps-btn {
  align-self: flex-start;
}

.cooking-finish-block {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.cooking-finish-block-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--space-2);
}

.cooking-finish-block label {
  font-size: var(--text-sm);
  font-weight: 650;
}

.cooking-finish-block select,
.cooking-finish-block textarea {
  width: 100%;
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-family: inherit;
  font-size: var(--text-base);
}

.cooking-inline-error {
  color: var(--color-danger);
  font-size: var(--text-sm);
  font-weight: 600;
}

.cooking-completion-actions {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding-bottom: max(var(--space-2), env(safe-area-inset-bottom));
}

.cooking-finish-submit-btn {
  width: 100%;
  min-height: 54px;
  font-size: var(--text-md);
}

/* Styles für integrierte PROMPT-16 Vorratsabbuchung */
.cook-pantry-section {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-bg-elevated);
}

.cook-pantry-toggle,
.cook-first-confirm-checkbox,
.cook-persist-checkbox {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-weight: 600;
  font-size: var(--text-sm);
  cursor: pointer;
}

.cook-pantry-toggle input,
.cook-first-confirm-checkbox input,
.cook-persist-checkbox input {
  width: 20px;
  height: 20px;
  accent-color: var(--color-primary);
}

.cook-first-confirm-box {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-accent-border);
  background: var(--color-accent-soft);
  font-size: var(--text-sm);
}

.cook-pantry-summary-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cook-stat-chip {
  padding: 2px 8px;
  border-radius: var(--radius-xs);
  font-size: var(--text-xs);
  font-weight: 700;
  border: 1px solid var(--color-border);
}

.cook-stat-chip.is-ready {
  background: var(--color-success-soft);
  border-color: var(--color-success-border);
  color: var(--color-primary-text);
}

.cook-stat-chip.is-warn,
.cook-stat-chip.is-short {
  background: var(--color-warning-soft);
  border-color: var(--color-warning-border);
  color: var(--color-warning-text);
}

.cook-ingredient-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  gap: var(--space-2);
  max-height: 280px;
  overflow-y: auto;
}

.cook-ingredient-row {
  display: grid;
  gap: 6px;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
}

.cook-ingredient-row.status-incompatible-unit,
.cook-ingredient-row.status-needs-manual-mapping,
.cook-ingredient-row.status-ambiguous,
.cook-ingredient-row.status-insufficient-stock,
.cook-ingredient-row.status-missing-pantry-item {
  border-color: var(--color-warning-border);
}

.cook-ingredient-top {
  display: flex;
  justify-content: space-between;
  align-items: baseline;
  gap: var(--space-2);
}

.cook-ingredient-title {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  font-size: var(--text-sm);
}

.cook-status-tag {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: var(--radius-xs);
  font-size: var(--text-xs);
  font-weight: 700;
  border: 1px solid var(--color-border);
  background: var(--color-bg-secondary);
}

.cook-status-tag.tag-ready {
  border-color: var(--color-success-border);
  background: var(--color-success-soft);
  color: var(--color-primary-text);
}

.cook-status-tag.tag-insufficient-stock,
.cook-status-tag.tag-incompatible-unit,
.cook-status-tag.tag-needs-manual-mapping,
.cook-status-tag.tag-ambiguous,
.cook-status-tag.tag-missing-pantry-item {
  border-color: var(--color-warning-border);
  background: var(--color-warning-soft);
  color: var(--color-warning-text);
}

.cook-ingredient-meta {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.cook-ingredient-warning {
  font-size: var(--text-xs);
  color: var(--color-warning-text);
}

.cook-ingredient-mapping {
  display: grid;
  gap: 6px;
}

.cook-mapping-select {
  width: 100%;
  min-height: 40px;
  padding: 6px 10px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--color-border-strong);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font-size: var(--text-sm);
}

.cook-edit-mapping-btn {
  justify-self: start;
  padding: 2px 0;
  color: var(--color-primary-text);
  font-size: var(--text-xs);
  text-decoration: underline;
}

@media (max-width: 380px) {
  .cooking-topbar {
    padding: max(var(--space-2), env(safe-area-inset-top)) var(--space-2) var(--space-2);
  }

  .cooking-top-btn {
    padding: 6px 9px;
    font-size: var(--text-xs);
  }

  .cooking-main {
    padding: var(--space-2);
  }

  .cooking-hero-card,
  .cooking-step-spotlight,
  .cooking-ingredients-card,
  .cooking-timers-card,
  .cooking-completion-card {
    padding: var(--space-3);
  }
}

.cooking-ntn-banner {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-accent-primary);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-sm);
}

.cooking-ntn-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
}

.cooking-ntn-kicker {
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
  color: var(--color-accent-primary);
}

.cooking-ntn-title {
  margin: 2px 0 0;
  font-size: var(--text-base);
  color: var(--color-text-primary);
}

.cooking-ntn-head-actions,
.cooking-ntn-scope-row,
.cooking-ntn-item-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.cooking-ntn-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.cooking-ntn-item {
  padding: 10px 12px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border-subtle);
  background: var(--color-bg-elevated);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.cooking-ntn-item.is-acked {
  opacity: 0.85;
}

.cooking-ntn-text {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text-primary);
  white-space: pre-wrap;
}

.cooking-ntn-meta-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.cooking-ntn-meta {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.cooking-ntn-new-form {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border-subtle);
}

.cooking-ntn-textarea,
.cooking-ntn-select {
  padding: 8px 10px;
  border: 1px solid var(--color-border-strong);
  border-radius: var(--radius-sm);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  font: inherit;
  font-size: var(--text-sm);
}

.cooking-next-time-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
</style>
