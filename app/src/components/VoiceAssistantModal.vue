<template>
  <div
    v-if="visible"
    class="voice-modal-overlay"
    role="dialog"
    aria-modal="true"
    aria-labelledby="voice-modal-title"
    @click.self="closeModal"
  >
    <div class="voice-modal-sheet">
      <header class="voice-modal-header">
        <div>
          <h2 id="voice-modal-title">Lokale Sprachsteuerung</h2>
          <p class="voice-modal-subtitle">
            Verarbeitung ausschließlich auf diesem Gerät — keine Cloud-KI, keine Speicherung von Tonaufnahmen.
          </p>
        </div>
        <button
          type="button"
          class="btn btn-secondary btn-icon"
          aria-label="Schließen"
          @click="closeModal"
        >
          ✕
        </button>
      </header>

      <!-- Transparenter Engine- & Datenschutzstatus -->
      <div class="voice-status-bar" role="status">
        <span class="status-badge" :class="speechBadgeClass">
          {{ speechStatusLabel }}
        </span>
        <span class="status-badge status-badge-muted">
          {{ llmStatusLabel }}
        </span>
        <span
          v-if="settings.ttsEnabled"
          class="status-badge"
          :class="canUseOfflineTts ? 'status-badge-success' : 'status-badge-muted'"
        >
          {{ canUseOfflineTts ? 'Offline-Vorlesen bereit' : 'Keine Offline-Stimme' }}
        </span>
      </div>

      <!-- Mikrofon-Steuerung (nur aktiv auf Tastendruck) -->
      <div class="voice-mic-section">
        <button
          v-if="!isListening"
          type="button"
          class="voice-mic-button"
          :class="{ 'is-disabled': !canUseLocalSpeech }"
          :disabled="!canUseLocalSpeech || busy"
          @click="startListening"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" y1="19" x2="12" y2="23" />
            <line x1="8" y1="23" x2="16" y2="23" />
          </svg>
          <span>{{ canUseLocalSpeech ? 'Jetzt sprechen' : 'Lokale Spracheingabe nicht verfügbar' }}</span>
        </button>

        <button
          v-else
          type="button"
          class="voice-mic-button is-active"
          @click="stopListeningNow"
        >
          <span class="voice-pulse-dot" aria-hidden="true"></span>
          <span>{{ listeningLabel }} — Tippen zum Beenden</span>
        </button>

        <p v-if="!canUseLocalSpeech" class="voice-fallback-hint">
          {{ unavailableSpeechHint }}
        </p>
        <p v-else-if="partialTranscript" class="voice-partial-text">
          „{{ partialTranscript }}“
        </p>
      </div>

      <!-- Normale Texteingabe als gleichwertiger Fallback & Bearbeitung -->
      <form class="voice-text-form" @submit.prevent="() => analyzeText(false)">
        <label for="voice-command-input" class="voice-label">
          Eingabe als Text (jederzeit bearbeitbar):
        </label>
        <div class="voice-input-row">
          <input
            id="voice-command-input"
            v-model="commandText"
            type="text"
            class="voice-text-input"
            placeholder="z. B. Füge zwei Liter Milch zum Vorrat hinzu."
            maxlength="1000"
            autocomplete="off"
          />
          <button
            v-if="busy"
            type="button"
            class="btn btn-secondary"
            data-testid="voice-cancel-btn"
            @click="cancelLlmGeneration"
          >
            Abbrechen
          </button>
          <button
            v-else
            type="submit"
            class="btn btn-primary"
            :disabled="!commandText.trim()"
            data-testid="voice-submit-btn"
          >
            Prüfen
          </button>
        </div>
      </form>

      <!-- Klickbare Beispiele -->
      <div class="voice-examples" aria-label="Beispielbefehle">
        <button
          v-for="example in visibleExamples"
          :key="example"
          type="button"
          class="voice-example-btn"
          :disabled="busy"
          @click="useExample(example)"
        >
          {{ example }}
        </button>
      </div>

      <!-- Fehlermeldung / Erfolgsmeldung -->
      <div v-if="errorMessage" class="voice-alert is-error" role="alert">
        {{ errorMessage }}
      </div>
      <div v-if="successMessage" class="voice-alert is-success" role="status">
        {{ successMessage }}
      </div>

      <!-- Echte Verarbeitungsphasen (keine künstlichen Ladebalken) -->
      <div
        v-if="activeStageLabel"
        class="voice-streaming-box"
        role="status"
        aria-live="polite"
        data-testid="voice-stage-panel"
      >
        <div class="voice-streaming-header">
          <strong data-testid="voice-stage-label">{{ activeStageLabel }}</strong>
          <button
            v-if="busy"
            type="button"
            class="btn btn-secondary btn-sm"
            @click="cancelLlmGeneration"
          >
            Abbrechen
          </button>
        </div>
        <ol v-if="busy" class="voice-stage-steps" aria-label="Verarbeitungsschritte">
          <li :class="stageStepClass('analyzing')">Anfrage wird analysiert</li>
          <li :class="stageStepClass('generating')">KI generiert Antwort</li>
          <li :class="stageStepClass('validating')">Ergebnis wird validiert</li>
        </ol>
        <p v-if="busy && streamingText" class="voice-streaming-text">{{ streamingText }}</p>
      </div>

      <!-- Strukturierte Vorschau vor jeder Datenänderung -->
      <section v-if="proposal" class="voice-proposal-card" aria-live="polite">
        <div class="voice-proposal-header">
          <div class="voice-proposal-title-row">
            <h3>{{ proposal.title }}</h3>
            <span class="status-badge status-badge-muted voice-source-badge">
              {{ proposalSourceLabel }}
            </span>
          </div>
          <p>{{ proposal.summary }}</p>
          <div class="voice-proposal-meta-actions">
            <button
              v-if="lastSubmittedText && !busy"
              type="button"
              class="btn btn-secondary btn-sm"
              data-testid="voice-regenerate-btn"
              @click="regenerateResponse"
            >
              Antwort erneut generieren
            </button>
            <template v-if="canUseOfflineTts && readableProposalText">
              <button
                v-if="ttsState !== 'speaking'"
                type="button"
                class="btn btn-secondary btn-sm"
                @click="speakText(readableProposalText)"
              >
                Vorlesen (offline)
              </button>
              <button
                v-else
                type="button"
                class="btn btn-secondary btn-sm"
                @click="stopSpeakingNow"
              >
                Vorlesen stoppen
              </button>
            </template>
          </div>
        </div>

        <ul v-if="proposal.warnings.length > 0" class="voice-warning-list">
          <li v-for="(warning, idx) in proposal.warnings" :key="'w-' + idx">
            {{ warning }}
          </li>
        </ul>

        <!-- Vorschau: Vorratsänderungen (Alter Bestand / Änderung / Neuer Bestand) -->
        <div v-if="proposal.intent.kind === 'pantry_add'" class="voice-editable-list">
          <div
            v-for="(item, idx) in editablePantryItems"
            :key="'pantry-item-' + idx"
            class="voice-diff-card"
          >
            <div class="voice-editable-row">
              <input
                v-model="item.name"
                type="text"
                class="voice-field-input voice-field-name"
                aria-label="Artikelname"
              />
              <input
                v-model.number="item.quantity"
                type="number"
                min="0"
                step="any"
                class="voice-field-input voice-field-qty"
                aria-label="Vorgeschlagene Menge"
                placeholder="Menge"
              />
              <input
                v-model="item.unit"
                type="text"
                class="voice-field-input voice-field-unit"
                aria-label="Einheit"
                placeholder="Einheit"
              />
            </div>
            <dl class="voice-diff-grid tabular-nums">
              <div>
                <dt>Alter Bestand</dt>
                <dd>{{ formatOldPantryStock(item) }}</dd>
              </div>
              <div>
                <dt>Vorgeschlagene Änderung</dt>
                <dd class="voice-diff-change">{{ formatProposedPantryDelta(item) }}</dd>
              </div>
              <div>
                <dt>Neuer Bestand</dt>
                <dd class="voice-diff-new">{{ formatNewPantryStock(item) }}</dd>
              </div>
            </dl>
            <label v-if="item.existingPantryItemId" class="voice-dup-toggle">
              <input v-model="item.addToExisting" type="checkbox" />
              <span>Zu bestehendem Vorrat aufstocken: {{ item.existingPantryLabel }}</span>
            </label>
          </div>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busy || editablePantryItems.every(i => !i.name.trim())"
              @click="confirmPantryAdditions"
            >
              Bestätigen
            </button>
          </div>
        </div>

        <!-- Vorschau: Einkaufsliste (delegiert an bestehendes ShoppingRepository) -->
        <div v-else-if="proposal.intent.kind === 'shopping_add'" class="voice-editable-list">
          <div
            v-for="(item, idx) in editableShoppingItems"
            :key="'shop-item-' + idx"
            class="voice-diff-card"
          >
            <div class="voice-editable-row">
              <input
                v-model="item.name"
                type="text"
                class="voice-field-input voice-field-name"
                aria-label="Produkt"
              />
              <input
                v-model.number="item.quantity"
                type="number"
                min="0"
                step="any"
                class="voice-field-input voice-field-qty"
                aria-label="Zur Übernahme vorgeschlagene Menge"
                placeholder="Menge"
              />
              <input
                v-model="item.unit"
                type="text"
                class="voice-field-input voice-field-unit"
                aria-label="Einheit"
                placeholder="Einheit"
              />
            </div>
            <dl class="voice-diff-grid tabular-nums">
              <div>
                <dt>Produkt</dt>
                <dd>{{ item.name || '–' }}</dd>
              </div>
              <div>
                <dt>Bereits vorhanden</dt>
                <dd>{{ formatExistingShoppingOrPantry(item) }}</dd>
              </div>
              <div>
                <dt>Zur Übernahme</dt>
                <dd class="voice-diff-new">{{ formatQuantityUnit(item.quantity, item.unit) }}</dd>
              </div>
            </dl>
          </div>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busy || editableShoppingItems.every(i => !i.name.trim())"
              @click="confirmShoppingAdditions"
            >
              Bestätigen
            </button>
          </div>
        </div>

        <!-- Vorschau: Timer -->
        <div v-else-if="proposal.intent.kind === 'timer_start'" class="voice-editable-list">
          <div class="voice-editable-row">
            <input
              v-model="editableTimerTitle"
              type="text"
              class="voice-field-input voice-field-name"
              aria-label="Timer-Name"
            />
            <input
              v-model.number="editableTimerMinutes"
              type="number"
              min="0"
              max="1440"
              class="voice-field-input voice-field-qty"
              aria-label="Minuten"
            />
            <span class="voice-inline-unit">Min.</span>
            <input
              v-model.number="editableTimerSeconds"
              type="number"
              min="0"
              max="59"
              class="voice-field-input voice-field-qty"
              aria-label="Sekunden"
            />
            <span class="voice-inline-unit">Sek.</span>
          </div>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busy || editableTimerTotalMs < 1000"
              @click="confirmTimerStart"
            >
              Timer starten
            </button>
          </div>
        </div>

        <!-- Vorschau: Rezeptentwurf (Bearbeiten im Formular oder direkt nach Bestätigung speichern) -->
        <div v-else-if="proposal.intent.kind === 'recipe_create_draft'" class="voice-draft-box">
          <div class="voice-recipe-photo-placeholder">
            Optionales Rezeptbild: kann beim Bearbeiten im Rezeptformular hinzugefügt werden.
          </div>
          <div class="voice-recipe-head">
            <h4>{{ proposal.intent.draft.name }}</h4>
            <p v-if="proposal.intent.draft.description" class="voice-recipe-desc">
              {{ proposal.intent.draft.description }}
            </p>
            <div class="voice-recipe-facts tabular-nums">
              <span>{{ proposal.intent.draft.category || 'Hauptgericht' }}</span>
              <span>{{ proposal.intent.draft.default_servings || 4 }} Portionen</span>
              <span v-if="proposal.intent.draft.preparation_minutes > 0">
                Vorb. {{ proposal.intent.draft.preparation_minutes }} Min.
              </span>
              <span v-if="proposal.intent.draft.cooking_minutes > 0">
                Kochzeit {{ proposal.intent.draft.cooking_minutes }} Min.
              </span>
            </div>
          </div>

          <div class="voice-recipe-section">
            <h5>Zutaten</h5>
            <ul v-if="proposal.intent.draft.ingredients.length > 0" class="voice-ingredient-list tabular-nums">
              <li v-for="(ing, idx) in proposal.intent.draft.ingredients" :key="'draft-ing-' + idx">
                <span class="voice-ing-qty">{{ formatQuantityUnit(ing.quantity, ing.unit) }}</span>
                <span>{{ ing.name }}</span>
              </li>
            </ul>
            <p v-else class="voice-empty-hint">Noch keine Zutaten erkannt — im Formular ergänzbar.</p>
          </div>

          <div class="voice-recipe-section">
            <h5>Zubereitung</h5>
            <ol v-if="proposal.intent.draft.steps.length > 0" class="voice-step-list">
              <li v-for="(step, idx) in proposal.intent.draft.steps" :key="'draft-step-' + idx">
                {{ step }}
              </li>
            </ol>
            <p v-else class="voice-empty-hint">Noch keine Schritte vorhanden — im Formular ergänzbar.</p>
          </div>

          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-secondary"
              data-testid="voice-recipe-edit-btn"
              @click="confirmOpenRecipeDraft"
            >
              Bearbeiten
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busy || !proposal.intent.draft.name.trim()"
              data-testid="voice-recipe-save-btn"
              @click="confirmSaveRecipeDraft"
            >
              Speichern
            </button>
          </div>
        </div>

        <!-- Vorschau: Rezept erklären (lokales Rezept inkl. optionalem lokalem Foto + Offline-LLM) -->
        <div v-else-if="proposal.intent.kind === 'recipe_explain'" class="voice-explain-box">
          <div v-if="proposal.llmExplanation" class="voice-llm-explanation">
            <strong>Antwort des lokalen Modells (offline):</strong>
            <p>{{ proposal.llmExplanation }}</p>
          </div>
          <template v-if="proposal.selectedRecipe">
            <div class="voice-recipe-preview-head">
              <img
                v-if="recipePhotoPreview"
                :src="recipePhotoPreview"
                :alt="proposal.selectedRecipe.name"
                class="voice-recipe-thumb"
              />
              <div class="voice-recipe-head">
                <h4>{{ proposal.selectedRecipe.name }}</h4>
                <div class="voice-recipe-facts tabular-nums">
                  <span v-if="proposal.selectedRecipe.category">{{ proposal.selectedRecipe.category }}</span>
                  <span v-if="proposal.selectedRecipe.default_servings">
                    {{ proposal.selectedRecipe.default_servings }} Portionen
                  </span>
                </div>
              </div>
            </div>
            <div v-if="proposal.selectedRecipe.ingredients.length > 0" class="voice-recipe-section">
              <h5>Zutaten</h5>
              <ul class="voice-ingredient-list tabular-nums">
                <li
                  v-for="(ing, idx) in proposal.selectedRecipe.ingredients"
                  :key="'exp-ing-' + idx"
                >
                  <span class="voice-ing-qty">{{ formatQuantityUnit(ing.quantity, ing.unit) }}</span>
                  <span>{{ ing.name }}</span>
                </li>
              </ul>
            </div>
            <div v-if="proposal.selectedRecipe.steps.length > 0" class="voice-recipe-section">
              <h5>Zubereitung</h5>
              <ol class="voice-step-list">
                <li v-for="(step, idx) in proposal.selectedRecipe.steps" :key="'exp-' + idx">
                  {{ step }}
                </li>
              </ol>
            </div>
            <div class="voice-proposal-actions">
              <button
                type="button"
                class="btn btn-secondary"
                @click="openRecipeDetail(proposal.selectedRecipe.id)"
              >
                Bearbeiten / Öffnen
              </button>
              <button
                type="button"
                class="btn btn-primary"
                @click="confirmStartCooking(proposal.selectedRecipe)"
              >
                Jetzt kochen
              </button>
            </div>
          </template>
          <template v-else>
            <div class="voice-proposal-actions">
              <button type="button" class="btn btn-secondary" @click="clearProposal">
                Schließen
              </button>
              <button
                type="button"
                class="btn btn-primary"
                @click="turnExplainIntoDraft"
              >
                Als Rezeptentwurf anlegen
              </button>
            </div>
          </template>
        </div>

        <!-- Vorschau: Kochmodus starten -->
        <div v-else-if="proposal.intent.kind === 'cooking_start'" class="voice-editable-list">
          <div v-if="proposal.matchedRecipes.length > 0" class="voice-recipe-choices">
            <button
              v-for="candidate in proposal.matchedRecipes"
              :key="candidate.id"
              type="button"
              class="voice-choice-btn"
              :class="{ 'is-selected': selectedCookingRecipeId === candidate.id }"
              @click="selectedCookingRecipeId = candidate.id"
            >
              <strong>{{ candidate.name }}</strong>
              <span v-if="candidate.category">{{ candidate.category }}</span>
            </button>
          </div>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="!selectedCookingRecipeId"
              @click="confirmStartCookingById"
            >
              Kochmodus starten
            </button>
          </div>
        </div>

        <!-- Kochmodus-Schrittbefehle -->
        <div
          v-else-if="
            proposal.intent.kind === 'cooking_next_step' ||
            proposal.intent.kind === 'cooking_prev_step' ||
            proposal.intent.kind === 'cooking_complete_step' ||
            proposal.intent.kind === 'cooking_pause'
          "
          class="voice-proposal-actions"
        >
          <button type="button" class="btn btn-secondary" @click="clearProposal">
            Abbrechen
          </button>
          <button
            type="button"
            class="btn btn-primary"
            :disabled="!cookingModeActive"
            @click="confirmCookingStepAction"
          >
            {{ cookingModeActive ? 'Jetzt ausführen' : 'Kochmodus ist nicht aktiv' }}
          </button>
        </div>

        <!-- Vorschau: Vorratsabfrage (nur lesend) -->
        <div v-else-if="proposal.intent.kind === 'pantry_query'" class="voice-info-list">
          <p v-if="!proposal.pantryResults || proposal.pantryResults.length === 0" class="voice-empty-hint">
            Keine passenden Vorratseinträge gefunden.
          </p>
          <div
            v-for="item in proposal.pantryResults"
            :key="item.id"
            class="voice-result-row"
          >
            <div class="voice-result-main">
              <strong>{{ item.name }}</strong>
              <span class="voice-result-sub">{{ item.quantityDisplay }}</span>
            </div>
            <span
              class="status-badge"
              :class="item.daysUntilExpiry !== null && item.daysUntilExpiry <= 7 ? 'status-badge-warning' : 'status-badge-muted'"
            >
              {{ item.statusLabel }}
            </span>
          </div>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Schließen
            </button>
          </div>
        </div>

        <!-- Vorschau: Fehlende Zutaten für Einkaufsliste (nur nach Bestätigung übernehmen) -->
        <div v-else-if="proposal.intent.kind === 'shopping_missing'" class="voice-editable-list">
          <p v-if="editableMissingShoppingItems.length === 0" class="voice-empty-hint">
            Keine zusätzlichen Zutaten erforderlich.
          </p>
          <label
            v-for="(item, idx) in editableMissingShoppingItems"
            :key="'miss-item-' + idx"
            class="voice-check-card"
            :class="{ 'is-selected': item.selected }"
          >
            <input v-model="item.selected" type="checkbox" />
            <div class="voice-result-main">
              <strong>{{ item.name }}</strong>
              <span class="voice-result-sub">
                Bedarf: {{ item.requiredDisplay }} · Vorrat: {{ item.availableDisplay }}
                <template v-if="item.alreadyOnListDisplay"> · Auf Liste: {{ item.alreadyOnListDisplay }}</template>
              </span>
              <span class="voice-result-accent">
                Zusätzlich einkaufen:
                {{ item.additionalQuantity !== null ? `${item.additionalQuantity} ${item.additionalUnit}`.trim() : 'Bitte prüfen' }}
              </span>
            </div>
          </label>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Abbrechen
            </button>
            <button
              v-if="editableMissingShoppingItems.length > 0"
              type="button"
              class="btn btn-primary"
              :disabled="busy || selectedMissingShoppingCount === 0"
              @click="confirmMissingShoppingAdditions"
            >
              Ausgewählte zur Einkaufsliste ({{ selectedMissingShoppingCount }})
            </button>
          </div>
        </div>

        <!-- Vorschau: Wochenplanvorschläge (überschreibt nie automatisch bestehende Tage) -->
        <div v-else-if="proposal.intent.kind === 'weekly_plan_suggest'" class="voice-editable-list">
          <p v-if="editableWeeklySuggestions.length === 0" class="voice-empty-hint">
            Keine passenden Rezepte gefunden.
          </p>
          <label
            v-for="(sug, idx) in editableWeeklySuggestions"
            :key="'week-sug-' + sug.recipeId + '-' + idx"
            class="voice-check-card"
            :class="{ 'is-selected': sug.selected }"
          >
            <input v-model="sug.selected" type="checkbox" />
            <div class="voice-result-main">
              <div class="voice-result-title-row">
                <strong>{{ sug.recipeName }}</strong>
                <span class="status-badge status-badge-muted">{{ sug.weekdayLabel }} · {{ formatShortDate(sug.dateIso) }}</span>
              </div>
              <span class="voice-result-sub">{{ sug.availableRatioLabel }} · {{ sug.category }}</span>
              <span v-if="sug.reasons.length > 0" class="voice-result-accent">
                {{ sug.reasons.join(' · ') }}
              </span>
            </div>
          </label>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Schließen
            </button>
            <button
              v-if="editableWeeklySuggestions.length > 0"
              type="button"
              class="btn btn-primary"
              :disabled="busy || selectedWeeklySuggestionCount === 0"
              @click="confirmWeeklySuggestions"
            >
              Ausgewählte einplanen ({{ selectedWeeklySuggestionCount }})
            </button>
          </div>
        </div>

        <!-- Vorschau: Aktive Timer abfragen (nur lesend) -->
        <div v-else-if="proposal.intent.kind === 'timer_status'" class="voice-info-list">
          <p v-if="!proposal.timerItems || proposal.timerItems.length === 0" class="voice-empty-hint">
            Aktuell laufen keine passenden Timer.
          </p>
          <div
            v-for="timer in proposal.timerItems"
            :key="timer.id"
            class="voice-result-row"
          >
            <div class="voice-result-main">
              <strong>{{ timer.title }}</strong>
              <span class="voice-result-sub">{{ timerStateLabel(timer.state) }}</span>
            </div>
            <span class="status-badge status-badge-success">{{ timer.remainingDisplay }}</span>
          </div>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Schließen
            </button>
          </div>
        </div>

        <!-- Vorschau: Bestehenden Timer steuern (eindeutige Auswahl + Bestätigung) -->
        <div v-else-if="proposal.intent.kind === 'timer_control'" class="voice-editable-list">
          <div v-if="proposal.timerItems && proposal.timerItems.length > 0" class="voice-recipe-choices">
            <button
              v-for="timer in proposal.timerItems"
              :key="timer.id"
              type="button"
              class="voice-choice-btn"
              :class="{ 'is-selected': selectedTimerId === timer.id }"
              @click="selectedTimerId = timer.id"
            >
              <strong>{{ timer.title }} ({{ timer.remainingDisplay }})</strong>
              <span>{{ timerStateLabel(timer.state) }}</span>
            </button>
          </div>
          <div class="voice-proposal-actions">
            <button type="button" class="btn btn-secondary" @click="clearProposal">
              Abbrechen
            </button>
            <button
              type="button"
              class="btn btn-primary"
              :disabled="busy || !selectedTimerId"
              @click="confirmTimerControl"
            >
              {{ timerControlButtonLabel }}
            </button>
          </div>
        </div>

        <!-- Unbekannter Befehl -->
        <div v-else class="voice-proposal-actions">
          <button type="button" class="btn btn-secondary" @click="clearProposal">
            Neu eingeben
          </button>
        </div>
      </section>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { PluginListenerHandle } from '@capacitor/core';
import { computed, onUnmounted, ref, watch } from 'vue';
import {
  addLocalListeningStateListener,
  addLocalTtsStateListener,
  cancelLocalListening,
  getLocalVoiceCapabilities,
  speakLocalOffline,
  startLocalOnDeviceListening,
  stopLocalListening,
  stopLocalSpeaking,
} from '../services/local-voice-plugin';
import { CookingHistoryRepository } from '../services/cooking-history-repository';
import { FamilyRepository } from '../services/family-repository';
import {
  createRepositoryVoiceShoppingAdapter,
  LocalVoiceAiService,
} from '../services/local-voice-service';
import type {
  ListeningState,
  LocalVoiceCapabilities,
  LocalVoiceSettings,
  MissingShoppingPreviewItem,
  TtsSpeakingState,
  VoiceActionProposal,
  VoiceProcessingStage,
  VoiceQuantityItem,
  VoiceRecipeDraftProposal,
  WeeklyPlanSuggestionItem,
} from '../services/local-voice-types';
import type { PantryItem } from '../services/pantry-repository';
import { RecipePhotoService } from '../services/recipe-photo-service';
import { RecipeRepository, type Recipe } from '../services/recipe-repository';
import { SharedTimerService } from '../services/shared-timer-service';
import { extractWeeklyPlanMeals, type SelectablePlannedMeal } from '../services/shopping-planner-service';
import { ShoppingRepository } from '../services/shopping-repository';
import { buildDeterministicRecipeDraft } from '../services/voice-command-parser';
import { WeeklyPlanRepository } from '../services/weekly-plan-repository';

export type CookingVoiceStepCommand = 'next' | 'prev' | 'complete' | 'pause';

const props = defineProps<{
  visible: boolean;
  settings: LocalVoiceSettings;
  recipes: ReadonlyArray<Recipe>;
  pantryItems: ReadonlyArray<PantryItem>;
  cookingModeActive: boolean;
  activeRecipe?: Recipe | null;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'pantry-updated'): void;
  (e: 'shopping-updated'): void;
  (e: 'timer-started'): void;
  (e: 'open-recipe-draft', draft: VoiceRecipeDraftProposal): void;
  (e: 'recipe-saved', recipeId: string): void;
  (e: 'open-recipe-detail', recipeId: string): void;
  (e: 'start-cooking', recipe: Recipe): void;
  (e: 'cooking-step-command', command: CookingVoiceStepCommand): void;
  (e: 'apply-weekly-suggestions', items: WeeklyPlanSuggestionItem[]): void;
}>();

const voiceService = LocalVoiceAiService.getInstance();
const shoppingRepository = new ShoppingRepository();
const shoppingAdapter = createRepositoryVoiceShoppingAdapter(shoppingRepository);
const familyRepository = new FamilyRepository();
const cookingHistoryRepository = new CookingHistoryRepository();
const weeklyPlanRepository = new WeeklyPlanRepository();
const recipeRepository = new RecipeRepository();
const photoService = new RecipePhotoService();

const capabilities = ref<LocalVoiceCapabilities | null>(null);
const commandText = ref('');
const lastSubmittedText = ref('');
const partialTranscript = ref('');
const streamingText = ref('');
const listeningState = ref<ListeningState>('idle');
const processingStage = ref<VoiceProcessingStage>('idle');
const ttsState = ref<TtsSpeakingState>('idle');
const busy = ref(false);
const errorMessage = ref<string | null>(null);
const successMessage = ref<string | null>(null);
const proposal = ref<VoiceActionProposal | null>(null);
const recipePhotoPreview = ref<string | null>(null);

const editablePantryItems = ref<VoiceQuantityItem[]>([]);
const editableShoppingItems = ref<VoiceQuantityItem[]>([]);
const editableMissingShoppingItems = ref<MissingShoppingPreviewItem[]>([]);
const editableWeeklySuggestions = ref<WeeklyPlanSuggestionItem[]>([]);
const selectedTimerId = ref<string | null>(null);
const editableTimerTitle = ref('Sprach-Timer');
const editableTimerMinutes = ref(10);
const editableTimerSeconds = ref(0);
const selectedCookingRecipeId = ref<string | null>(null);

let listenerHandle: PluginListenerHandle | null = null;
let ttsListenerHandle: PluginListenerHandle | null = null;
let analyzeRunId = 0;

const isListening = computed(() => listeningState.value !== 'idle');

const activeStageLabel = computed(() => {
  if (isListening.value) return 'Sprache wird erkannt …';
  if (!busy.value) return '';
  switch (processingStage.value) {
    case 'analyzing':
      return 'Anfrage wird analysiert …';
    case 'generating':
      return 'KI generiert Antwort …';
    case 'validating':
      return 'Ergebnis wird validiert …';
    default:
      return 'Anfrage wird analysiert …';
  }
});

const canUseLocalSpeech = computed(() => {
  if (props.settings.preferredSpeechEngine === 'text-only') return false;
  return Boolean(
    capabilities.value?.platform === 'android' &&
    capabilities.value?.supportsOnDeviceSpeechApi &&
    capabilities.value?.onDeviceSpeechAvailable &&
    capabilities.value?.germanOfflinePackStatus !== 'missing',
  );
});

const canUseOfflineTts = computed(() =>
  Boolean(
    props.settings.ttsEnabled &&
    capabilities.value?.platform === 'android' &&
    capabilities.value?.offlineTtsAvailable,
  ),
);

const speechStatusLabel = computed(() => {
  if (props.settings.preferredSpeechEngine === 'text-only') {
    return 'Nur Texteingabe gewählt';
  }
  if (!capabilities.value) return 'Gerät wird geprüft …';
  if (capabilities.value.platform === 'web') return 'Web-Vorschau: Nur Texteingabe';
  if (!capabilities.value.supportsOnDeviceSpeechApi) return 'Android < 12: Nur Texteingabe';
  if (!capabilities.value.onDeviceSpeechAvailable) return 'Kein Offline-Sprachdienst';
  if (capabilities.value.germanOfflinePackStatus === 'missing') {
    return 'Deutsches Offline-Sprachpaket fehlt';
  }
  return 'Lokal auf dem Gerät (On-Device)';
});

const speechBadgeClass = computed(() =>
  canUseLocalSpeech.value ? 'status-badge-success' : 'status-badge-muted',
);

const llmStatusLabel = computed(() =>
  voiceService.getLocalLlmBackend().isAvailable()
    ? `Lokales Modell: ${voiceService.getLocalLlmBackend().displayName}`
    : 'Lokales Sprachmodell: nicht installiert (Regel-Parser)',
);

const proposalSourceLabel = computed(() => {
  if (!proposal.value) return '';
  if (proposal.value.llmExplanation) return 'Lokales LLM (offline)';
  const intent = proposal.value.intent;
  if ('source' in intent && intent.source === 'local-llm') return 'Lokales LLM (offline)';
  return 'Regel-Parser (lokal)';
});

const readableProposalText = computed(() => {
  if (!proposal.value) return '';
  if (proposal.value.llmExplanation) return proposal.value.llmExplanation;
  if (proposal.value.intent.kind === 'pantry_query' && proposal.value.pantryResults) {
    if (proposal.value.pantryResults.length === 0) return proposal.value.summary;
    return proposal.value.pantryResults
      .slice(0, 5)
      .map(i => `${i.name}: ${i.quantityDisplay}, ${i.statusLabel}`)
      .join('. ');
  }
  if (proposal.value.intent.kind === 'timer_status' && proposal.value.timerItems) {
    if (proposal.value.timerItems.length === 0) return proposal.value.summary;
    return proposal.value.timerItems
      .map(t => `${t.title}: noch ${t.remainingDisplay}`)
      .join('. ');
  }
  if (proposal.value.intent.kind === 'weekly_plan_suggest' && proposal.value.weeklySuggestions) {
    return proposal.value.weeklySuggestions
      .slice(0, 5)
      .map(s => `${s.weekdayLabel}: ${s.recipeName}`)
      .join('. ');
  }
  if (proposal.value.selectedRecipe) {
    const steps = proposal.value.selectedRecipe.steps.slice(0, 4).join(' ');
    return `${proposal.value.selectedRecipe.name}. ${steps}`;
  }
  return `${proposal.value.title}. ${proposal.value.summary}`;
});

const selectedMissingShoppingCount = computed(
  () => editableMissingShoppingItems.value.filter(i => i.selected).length,
);

const selectedWeeklySuggestionCount = computed(
  () => editableWeeklySuggestions.value.filter(s => s.selected).length,
);

const timerControlButtonLabel = computed(() => {
  if (proposal.value?.intent.kind !== 'timer_control') return 'Ausführen';
  if (proposal.value.intent.action === 'pause') return 'Timer pausieren';
  if (proposal.value.intent.action === 'resume') return 'Timer fortsetzen';
  return 'Timer abbrechen';
});

const unavailableSpeechHint = computed(() => {
  if (props.settings.preferredSpeechEngine === 'text-only') {
    return 'In den Einstellungen ist „Nur Texteingabe“ gewählt. Du kannst alle Befehle direkt eintippen.';
  }
  if (capabilities.value?.platform === 'web') {
    return 'Browser-Spracherkennung (Web Speech API) wird bewusst nicht genutzt, da sie Tonaufnahmen meist in die Cloud überträgt. Nutze hier die Texteingabe.';
  }
  if (capabilities.value && !capabilities.value.supportsOnDeviceSpeechApi) {
    return 'Android 12 (API 31) oder neuer ist für die geräteinterne Spracherkennung nötig. Es erfolgt kein Cloud-Fallback.';
  }
  if (capabilities.value?.germanOfflinePackStatus === 'missing') {
    return 'Das deutsche Offline-Sprachpaket ist nicht installiert. Bitte lade es in den Android-Systemeinstellungen herunter oder nutze die Texteingabe (keine Cloud-Verarbeitung).';
  }
  return 'Installiere ein lokales Offline-Sprachpaket für Deutsch in den Android-Systemeinstellungen oder nutze die Texteingabe.';
});

const listeningLabel = computed(() => {
  switch (listeningState.value) {
    case 'starting':
      return 'Starte lokal …';
    case 'speaking':
      return 'Erkenne lokal …';
    case 'processing':
      return 'Verarbeite lokal …';
    default:
      return 'Höre lokal zu …';
  }
});

const visibleExamples = computed(() =>
  props.cookingModeActive
    ? [
        'Gehe zum nächsten Kochschritt.',
        'Wie lange läuft der Timer noch?',
        'Pausiere den Timer.',
        'Erkläre mir Schritt 2.',
      ]
    : props.activeRecipe
      ? [
          'Erkläre mir Schritt 1.',
          'Was fehlt für dieses Rezept?',
          'Welche Zutaten kann ich ersetzen?',
          'Stelle einen Timer auf 15 Minuten.',
        ]
      : [
          'Wie viele Eier haben wir noch?',
          'Welche Lebensmittel laufen bald ab?',
          'Was fehlt für morgen?',
          'Schlage mir fünf Abendessen für nächste Woche vor.',
          'Erstelle mir einen Kartoffelauflauf für vier Personen.',
        ],
);

const editableTimerTotalMs = computed(() => {
  const mins = Math.max(0, Number(editableTimerMinutes.value) || 0);
  const secs = Math.max(0, Number(editableTimerSeconds.value) || 0);
  return Math.round((mins * 60 + secs) * 1000);
});

async function initModal(): Promise<void> {
  errorMessage.value = null;
  successMessage.value = null;
  streamingText.value = '';
  const [caps] = await Promise.all([
    getLocalVoiceCapabilities(),
    voiceService.getLiteRtBackend().refreshStatus().catch(() => null),
  ]);
  capabilities.value = caps;
  if (!listenerHandle) {
    listenerHandle = await addLocalListeningStateListener(event => {
      listeningState.value = event.state;
      partialTranscript.value = event.partialText || '';
    });
  }
  if (!ttsListenerHandle) {
    ttsListenerHandle = await addLocalTtsStateListener(event => {
      ttsState.value = event.state;
    });
  }
}

watch(
  () => props.visible,
  async visible => {
    if (visible) {
      await initModal();
    } else {
      await cancelLocalListening();
      await stopLocalSpeaking();
      listeningState.value = 'idle';
      ttsState.value = 'idle';
      partialTranscript.value = '';
      streamingText.value = '';
    }
  },
  { immediate: true },
);

onUnmounted(() => {
  void cancelLocalListening();
  void stopLocalSpeaking();
  if (listenerHandle) {
    void listenerHandle.remove();
    listenerHandle = null;
  }
  if (ttsListenerHandle) {
    void ttsListenerHandle.remove();
    ttsListenerHandle = null;
  }
});

async function startListening(): Promise<void> {
  if (!canUseLocalSpeech.value || isListening.value) return;
  errorMessage.value = null;
  successMessage.value = null;
  partialTranscript.value = '';
  listeningState.value = 'starting';
  try {
    const result = await startLocalOnDeviceListening(props.settings.locale || 'de-DE');
    listeningState.value = 'idle';
    if (result.cancelled) return;
    if (result.errorCode && result.errorMessage) {
      errorMessage.value = result.errorMessage;
      return;
    }
    if (result.transcript.trim()) {
      commandText.value = result.transcript.trim();
      await analyzeText();
    }
  } catch (err) {
    listeningState.value = 'idle';
    errorMessage.value =
      err instanceof Error ? err.message : 'Lokale Spracheingabe konnte nicht gestartet werden.';
  }
}

async function stopListeningNow(): Promise<void> {
  await stopLocalListening();
}

function toLocalIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getMondayIsoFor(date: Date): string {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12, 0, 0);
  copy.setDate(copy.getDate() - ((copy.getDay() + 6) % 7));
  return toLocalIsoDate(copy);
}

function formatShortDate(iso: string): string {
  const parts = iso.split('-');
  if (parts.length !== 3) return iso;
  return `${parts[2]}.${parts[1]}.`;
}

function timerStateLabel(state: 'running' | 'paused' | 'completed' | 'cancelled'): string {
  if (state === 'running') return 'Läuft';
  if (state === 'paused') return 'Pausiert';
  if (state === 'completed') return 'Fertig';
  return 'Abgebrochen';
}

async function loadVoiceContext() {
  const now = new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12, 0, 0);
  const todayIso = toLocalIsoDate(now);
  const tomorrowIso = toLocalIsoDate(tomorrow);
  const todayMonday = getMondayIsoFor(now);
  const tomorrowMonday = getMondayIsoFor(tomorrow);

  const [openShoppingItems, familyMembers, latestCookedAtByRecipe, activeTimers, weekToday, weekTomorrow] =
    await Promise.all([
      shoppingRepository
        .listItems({ includeArchived: false })
        .then(list => list.filter(i => i.status === 'open'))
        .catch(() => []),
      familyRepository.getAll().catch(() => []),
      cookingHistoryRepository
        .getLatestCookedAtByRecipe(props.recipes.map(r => r.id))
        .catch(() => new Map<string, string>()),
      SharedTimerService.getInstance()
        .listTimers({ includeFinished: false })
        .catch(() => []),
      weeklyPlanRepository.getWeek(todayMonday).catch(() => null),
      tomorrowMonday === todayMonday
        ? Promise.resolve(null)
        : weeklyPlanRepository.getWeek(tomorrowMonday).catch(() => null),
    ]);

  const familyPreferences =
    familyMembers.length > 0
      ? await familyRepository
          .getPreferencesForMembers(familyMembers.map(m => m.id))
          .catch(() => [])
      : [];

  const hydratedRecipes = await Promise.all(
    props.recipes.map(async recipe => {
      if (recipe.ingredients.length > 0 && recipe.steps.length > 0) return recipe;
      const full = await recipeRepository.getById(recipe.id).catch(() => null);
      return full ?? recipe;
    }),
  );

  const mutableRecipes = [...hydratedRecipes];
  const mealsToday: SelectablePlannedMeal[] = weekToday
    ? extractWeeklyPlanMeals(weekToday, mutableRecipes).filter(
        m => m.planDate === todayIso && m.status === 'planned',
      )
    : [];
  const sourceTomorrowWeek = tomorrowMonday === todayMonday ? weekToday : weekTomorrow;
  const mealsTomorrow: SelectablePlannedMeal[] = sourceTomorrowWeek
    ? extractWeeklyPlanMeals(sourceTomorrowWeek, mutableRecipes).filter(
        m => m.planDate === tomorrowIso && m.status === 'planned',
      )
    : [];

  return {
    recipes: hydratedRecipes,
    openShoppingItems,
    familyMembers,
    familyPreferences,
    latestCookedAtByRecipe,
    activeTimers,
    plannedMealsToday: mealsToday,
    plannedMealsTomorrow: mealsTomorrow,
  };
}

function stageStepClass(step: 'analyzing' | 'generating' | 'validating'): string {
  const order: ReadonlyArray<'analyzing' | 'generating' | 'validating'> = [
    'analyzing',
    'generating',
    'validating',
  ];
  const currentIdx =
    processingStage.value === 'idle' ? -1 : order.indexOf(processingStage.value);
  const stepIdx = order.indexOf(step);
  if (currentIdx === stepIdx) return 'is-active';
  if (currentIdx > stepIdx) return 'is-done';
  return 'is-pending';
}

function formatQuantityUnit(qty: number | null | undefined, unit: string | undefined): string {
  if (qty === null || qty === undefined || Number.isNaN(Number(qty))) {
    return unit?.trim() || 'nach Bedarf';
  }
  const rounded = Math.round(Number(qty) * 1000) / 1000;
  return `${rounded} ${(unit ?? '').trim()}`.trim();
}

function formatOldPantryStock(item: VoiceQuantityItem): string {
  if (!item.existingPantryItemId) return 'Nicht vorhanden (0)';
  if (item.existingQuantity === null || item.existingQuantity === undefined) {
    return 'Vorhanden (ohne Menge)';
  }
  return formatQuantityUnit(item.existingQuantity, item.existingUnit);
}

function formatProposedPantryDelta(item: VoiceQuantityItem): string {
  if (item.quantity === null || item.quantity === undefined || Number.isNaN(Number(item.quantity))) {
    return 'Neu anlegen';
  }
  const sign = item.addToExisting && item.existingPantryItemId ? '+' : '';
  return `${sign}${formatQuantityUnit(item.quantity, item.unit)}`;
}

function formatNewPantryStock(item: VoiceQuantityItem): string {
  if (
    item.addToExisting &&
    item.existingPantryItemId &&
    item.existingQuantity !== null &&
    item.existingQuantity !== undefined &&
    item.quantity !== null &&
    item.quantity !== undefined &&
    !Number.isNaN(Number(item.quantity))
  ) {
    const total = Math.round((item.existingQuantity + Number(item.quantity)) * 1000) / 1000;
    return formatQuantityUnit(total, item.existingUnit || item.unit);
  }
  return `${formatQuantityUnit(item.quantity, item.unit)} (neu)`;
}

function formatExistingShoppingOrPantry(item: VoiceQuantityItem): string {
  const parts: string[] = [];
  if (item.existingShoppingLabel) parts.push(`Liste: ${item.existingShoppingLabel}`);
  if (item.existingPantryLabel) parts.push(`Vorrat: ${item.existingPantryLabel}`);
  return parts.length > 0 ? parts.join(' · ') : 'Nicht vorhanden';
}

async function loadRecipePhotoForProposal(recipe: Recipe | null): Promise<void> {
  recipePhotoPreview.value = null;
  if (!recipe?.main_photo_id) return;
  try {
    recipePhotoPreview.value = await photoService.loadPhotoAsDataUrl(recipe.main_photo_id);
  } catch {
    recipePhotoPreview.value = null;
  }
}

function hydrateEditableProposal(next: VoiceActionProposal): void {
  proposal.value = next;
  void loadRecipePhotoForProposal(next.selectedRecipe);
  if (next.intent.kind === 'pantry_add') {
    editablePantryItems.value = next.intent.items.map(item => ({ ...item }));
  } else if (next.intent.kind === 'shopping_add') {
    editableShoppingItems.value = next.intent.items.map(item => ({ ...item }));
  } else if (next.intent.kind === 'shopping_missing') {
    editableMissingShoppingItems.value = (next.missingShoppingItems ?? []).map(item => ({ ...item }));
  } else if (next.intent.kind === 'weekly_plan_suggest') {
    editableWeeklySuggestions.value = (next.weeklySuggestions ?? []).map(item => ({
      ...item,
      reasons: [...item.reasons],
    }));
  } else if (next.intent.kind === 'timer_start') {
    editableTimerTitle.value = next.intent.title;
    const totalSec = Math.round(next.intent.durationMs / 1000);
    editableTimerMinutes.value = Math.floor(totalSec / 60);
    editableTimerSeconds.value = totalSec % 60;
  } else if (next.intent.kind === 'timer_control') {
    selectedTimerId.value = next.timerItems?.length === 1 ? next.timerItems[0].id : null;
  } else if (next.intent.kind === 'cooking_start') {
    selectedCookingRecipeId.value =
      next.selectedRecipe?.id ?? next.matchedRecipes[0]?.id ?? null;
  }
}

async function analyzeText(forceRegenerate = false): Promise<void> {
  const clean = (forceRegenerate ? lastSubmittedText.value || commandText.value : commandText.value).trim();
  if (!clean) return;
  const runId = ++analyzeRunId;
  lastSubmittedText.value = clean;
  commandText.value = clean;
  busy.value = true;
  processingStage.value = 'analyzing';
  errorMessage.value = null;
  successMessage.value = null;
  streamingText.value = '';
  try {
    const liveContext = await loadVoiceContext();
    if (runId !== analyzeRunId) return;
    const next = await voiceService.analyzeCommand(clean, {
      pantryItems: props.pantryItems,
      activeRecipe: props.activeRecipe ?? null,
      ...liveContext,
      forceRegenerate,
      onStageChange: stage => {
        if (runId === analyzeRunId) {
          processingStage.value = stage;
        }
      },
      onStreamToken: partial => {
        if (runId === analyzeRunId) {
          streamingText.value = partial;
        }
      },
    });
    if (runId !== analyzeRunId) return;
    hydrateEditableProposal(next);
  } catch (err) {
    if (runId !== analyzeRunId) return;
    errorMessage.value =
      err instanceof Error ? err.message : 'Befehl konnte nicht analysiert werden.';
  } finally {
    if (runId === analyzeRunId) {
      busy.value = false;
      processingStage.value = 'idle';
      streamingText.value = '';
    }
  }
}

async function regenerateResponse(): Promise<void> {
  if (!lastSubmittedText.value || busy.value) return;
  await analyzeText(true);
}

async function cancelLlmGeneration(): Promise<void> {
  analyzeRunId += 1;
  await voiceService.getLiteRtBackend().cancel();
  busy.value = false;
  processingStage.value = 'idle';
  streamingText.value = '';
  errorMessage.value = 'Verarbeitung wurde abgebrochen.';
}

async function speakText(text: string): Promise<void> {
  if (!canUseOfflineTts.value || !text.trim()) return;
  const res = await speakLocalOffline(text, props.settings.locale || 'de-DE');
  if (!res.ok && res.errorMessage) {
    errorMessage.value = res.errorMessage;
  }
}

async function stopSpeakingNow(): Promise<void> {
  await stopLocalSpeaking();
  ttsState.value = 'idle';
}

function useExample(text: string): void {
  commandText.value = text;
  void analyzeText(false);
}

function clearProposal(): void {
  void stopLocalSpeaking();
  proposal.value = null;
  recipePhotoPreview.value = null;
  errorMessage.value = null;
}

async function confirmPantryAdditions(): Promise<void> {
  busy.value = true;
  errorMessage.value = null;
  try {
    const res = await voiceService.applyApprovedPantryAdditions(editablePantryItems.value);
    emit('pantry-updated');
    proposal.value = null;
    commandText.value = '';
    successMessage.value = `Vorrat aktualisiert: ${res.createdCount} neu, ${res.updatedCount} aufgestockt.`;
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Vorrat konnte nicht aktualisiert werden.';
  } finally {
    busy.value = false;
  }
}

async function confirmShoppingAdditions(): Promise<void> {
  busy.value = true;
  errorMessage.value = null;
  try {
    const res = await shoppingAdapter.addApprovedItems(
      editableShoppingItems.value.map(item => ({
        name: item.name,
        quantity: item.quantity === null || Number.isNaN(Number(item.quantity)) ? null : Number(item.quantity),
        unit: item.unit,
        category: item.categorySuggestion,
      })),
    );
    emit('shopping-updated');
    proposal.value = null;
    commandText.value = '';
    successMessage.value = `Einkaufsliste aktualisiert: ${res.addedCount} neu, ${res.updatedCount} ergänzt.`;
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Einkaufsliste konnte nicht aktualisiert werden.';
  } finally {
    busy.value = false;
  }
}

async function confirmTimerStart(): Promise<void> {
  busy.value = true;
  errorMessage.value = null;
  try {
    await voiceService.applyApprovedTimer(editableTimerTitle.value, editableTimerTotalMs.value);
    emit('timer-started');
    proposal.value = null;
    commandText.value = '';
    successMessage.value = `Timer „${editableTimerTitle.value || 'Sprach-Timer'}“ gestartet.`;
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Timer konnte nicht gestartet werden.';
  } finally {
    busy.value = false;
  }
}

async function confirmMissingShoppingAdditions(): Promise<void> {
  const selected = editableMissingShoppingItems.value.filter(i => i.selected);
  if (selected.length === 0) return;
  busy.value = true;
  errorMessage.value = null;
  try {
    const res = await shoppingAdapter.addApprovedItems(
      selected.map(item => ({
        name: item.name,
        quantity: item.additionalQuantity,
        unit: item.additionalUnit,
        category: item.category,
        note: 'Aus lokaler KI-Vorratsprüfung ergänzt',
      })),
    );
    emit('shopping-updated');
    proposal.value = null;
    commandText.value = '';
    successMessage.value = `Einkaufsliste aktualisiert: ${res.addedCount} neu, ${res.updatedCount} ergänzt.`;
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Fehlende Zutaten konnten nicht übernommen werden.';
  } finally {
    busy.value = false;
  }
}

function confirmWeeklySuggestions(): void {
  const selected = editableWeeklySuggestions.value.filter(s => s.selected);
  if (selected.length === 0) return;
  proposal.value = null;
  commandText.value = '';
  emit('apply-weekly-suggestions', selected);
}

async function confirmTimerControl(): Promise<void> {
  if (!proposal.value || proposal.value.intent.kind !== 'timer_control' || !selectedTimerId.value) {
    return;
  }
  const action = proposal.value.intent.action;
  busy.value = true;
  errorMessage.value = null;
  try {
    await voiceService.applyApprovedTimerControl(selectedTimerId.value, action);
    emit('timer-started');
    proposal.value = null;
    commandText.value = '';
    successMessage.value =
      action === 'pause'
        ? 'Timer wurde pausiert.'
        : action === 'resume'
          ? 'Timer wurde fortgesetzt.'
          : 'Timer wurde abgebrochen.';
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Timer konnte nicht geändert werden.';
  } finally {
    busy.value = false;
  }
}

function confirmOpenRecipeDraft(): void {
  if (!proposal.value || proposal.value.intent.kind !== 'recipe_create_draft') return;
  const draft = proposal.value.intent.draft;
  proposal.value = null;
  recipePhotoPreview.value = null;
  emit('open-recipe-draft', draft);
}

async function confirmSaveRecipeDraft(): Promise<void> {
  if (!proposal.value || proposal.value.intent.kind !== 'recipe_create_draft') return;
  const draft = proposal.value.intent.draft;
  busy.value = true;
  errorMessage.value = null;
  try {
    const newId = await voiceService.saveApprovedRecipeDraft(draft, recipeRepository);
    proposal.value = null;
    recipePhotoPreview.value = null;
    commandText.value = '';
    successMessage.value = `Rezept „${draft.name}“ wurde im Familienkochbuch gespeichert.`;
    emit('recipe-saved', newId);
  } catch (err) {
    errorMessage.value =
      err instanceof Error ? err.message : 'Rezept konnte nicht gespeichert werden.';
  } finally {
    busy.value = false;
  }
}

function turnExplainIntoDraft(): void {
  if (!proposal.value || proposal.value.intent.kind !== 'recipe_explain') return;
  const draft = buildDeterministicRecipeDraft(
    `Erstelle ein Rezept für ${proposal.value.intent.query}`,
  );
  proposal.value = null;
  emit('open-recipe-draft', draft);
}

function openRecipeDetail(recipeId: string): void {
  proposal.value = null;
  emit('open-recipe-detail', recipeId);
}

function confirmStartCooking(recipe: Recipe): void {
  proposal.value = null;
  emit('start-cooking', recipe);
}

function confirmStartCookingById(): void {
  if (!selectedCookingRecipeId.value) return;
  const match = props.recipes.find(r => r.id === selectedCookingRecipeId.value);
  if (!match) return;
  confirmStartCooking(match);
}

function confirmCookingStepAction(): void {
  if (!proposal.value || !props.cookingModeActive) return;
  const kind = proposal.value.intent.kind;
  proposal.value = null;
  commandText.value = '';
  if (kind === 'cooking_next_step') emit('cooking-step-command', 'next');
  else if (kind === 'cooking_prev_step') emit('cooking-step-command', 'prev');
  else if (kind === 'cooking_complete_step') emit('cooking-step-command', 'complete');
  else if (kind === 'cooking_pause') emit('cooking-step-command', 'pause');
  emit('close');
}

function closeModal(): void {
  void cancelLocalListening();
  void stopLocalSpeaking();
  listeningState.value = 'idle';
  ttsState.value = 'idle';
  emit('close');
}
</script>

<style scoped>
.voice-modal-overlay {
  position: fixed;
  inset: 0;
  z-index: 1200;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  padding: var(--space-3);
  background: rgba(15, 23, 42, 0.56);
}

@media (min-width: 640px) {
  .voice-modal-overlay {
    align-items: center;
  }
}

.voice-modal-sheet {
  width: 100%;
  max-width: 560px;
  max-height: 92vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-elevated);
}

.voice-modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}

.voice-modal-header h2 {
  font-size: var(--text-lg);
  color: var(--color-text-primary);
}

.voice-modal-subtitle {
  margin-top: 2px;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.voice-status-bar {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.voice-mic-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.voice-mic-button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  width: 100%;
  min-height: 54px;
  padding: var(--space-3) var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-primary-border);
  background: var(--color-primary-soft);
  color: var(--color-primary-text);
  font-size: var(--text-base);
  font-weight: 700;
}

.voice-mic-button svg {
  width: 22px;
  height: 22px;
  flex-shrink: 0;
}

.voice-mic-button.is-active {
  border-color: var(--color-danger-border, #c94a3a);
  background: var(--color-danger-soft, #fdecea);
  color: var(--color-danger-text, #8c2318);
}

.voice-mic-button.is-disabled {
  opacity: 0.7;
  cursor: not-allowed;
}

.voice-pulse-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: currentColor;
}

.voice-fallback-hint,
.voice-partial-text {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.voice-partial-text {
  font-style: italic;
}

.voice-text-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.voice-label {
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.voice-input-row {
  display: flex;
  gap: var(--space-2);
}

.voice-text-input,
.voice-field-input {
  min-height: 44px;
  padding: 0 var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  color: var(--color-text-primary);
  font-size: var(--text-base);
}

.voice-text-input {
  flex: 1;
  min-width: 0;
}

.voice-examples {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.voice-example-btn {
  padding: 6px 10px;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
  color: var(--color-text-secondary);
  font-size: var(--text-xs);
  text-align: left;
}

.voice-alert {
  padding: var(--space-3);
  border-radius: var(--radius-md);
  font-size: var(--text-sm);
}

.voice-alert.is-error {
  border: 1px solid var(--color-danger-border, #c94a3a);
  background: var(--color-danger-soft, #fdecea);
  color: var(--color-danger-text, #8c2318);
}

.voice-alert.is-success {
  border: 1px solid var(--color-success-border, #2e7d32);
  background: var(--color-success-soft, #edf7ee);
  color: var(--color-success-text, #1b5e20);
}

.voice-proposal-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-primary-border);
  background: var(--color-bg-elevated);
}

.voice-proposal-header h3 {
  font-size: var(--text-md);
  color: var(--color-text-primary);
}

.voice-proposal-header p {
  margin-top: 2px;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.voice-warning-list {
  margin: 0;
  padding-left: var(--space-4);
  font-size: var(--text-sm);
  color: var(--color-accent-text);
}

.voice-editable-list,
.voice-draft-box,
.voice-explain-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.voice-editable-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}

.voice-field-name {
  flex: 1 1 160px;
  min-width: 0;
}

.voice-field-qty {
  width: 82px;
}

.voice-field-unit {
  width: 96px;
}

.voice-inline-unit {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.voice-dup-toggle {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.voice-draft-meta {
  display: grid;
  gap: var(--space-2);
  margin: 0;
}

.voice-draft-meta dt {
  font-size: var(--text-xs);
  font-weight: 700;
  color: var(--color-text-muted);
}

.voice-draft-meta dd {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text-primary);
}

.voice-streaming-box {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.voice-streaming-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  font-size: var(--text-sm);
  color: var(--color-text-primary);
}

.voice-streaming-text {
  margin: 0;
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
  white-space: pre-wrap;
  word-break: break-word;
}

.voice-proposal-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.voice-source-badge {
  font-size: var(--text-xs);
}

.voice-tts-inline-actions {
  margin-top: var(--space-2);
}

.voice-llm-explanation {
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  font-size: var(--text-sm);
  color: var(--color-text-primary);
}

.voice-llm-explanation p {
  margin: var(--space-1) 0 0;
  white-space: pre-wrap;
}

.voice-explain-desc {
  font-size: var(--text-sm);
  color: var(--color-text-primary);
}

.voice-explain-steps {
  margin: 0;
  padding-left: var(--space-4);
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.voice-recipe-choices {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.voice-choice-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  color: var(--color-text-primary);
  text-align: left;
}

.voice-choice-btn.is-selected {
  border-color: var(--color-primary-border);
  background: var(--color-primary-soft);
}

.voice-choice-btn span {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.voice-info-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.voice-result-row,
.voice-check-card {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
}

.voice-check-card {
  justify-content: flex-start;
  cursor: pointer;
}

.voice-check-card.is-selected {
  border-color: var(--color-primary-border);
  background: var(--color-primary-soft);
}

.voice-check-card input[type='checkbox'] {
  margin-top: 3px;
  flex-shrink: 0;
}

.voice-result-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  flex: 1;
  min-width: 0;
}

.voice-result-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.voice-result-main strong {
  font-size: var(--text-sm);
  color: var(--color-text-primary);
}

.voice-result-sub {
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.voice-result-accent {
  font-size: var(--text-xs);
  font-weight: 600;
  color: var(--color-primary-text);
}

.voice-empty-hint {
  margin: 0;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.status-badge-warning {
  border-color: var(--color-accent-border, #d97706);
  background: var(--color-accent-soft, #fef3c7);
  color: var(--color-accent-text, #92400e);
}

.voice-proposal-meta-actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-2);
}

.voice-stage-steps {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  margin: var(--space-1) 0 0;
  padding-left: var(--space-4);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.voice-stage-steps li.is-active {
  font-weight: 700;
  color: var(--color-primary-text);
}

.voice-stage-steps li.is-done {
  color: var(--color-success, #15803d);
}

.voice-diff-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
}

.voice-diff-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
  gap: var(--space-2);
  margin: 0;
  padding-top: var(--space-2);
  border-top: 1px solid var(--color-border);
}

.voice-diff-grid dt {
  font-size: var(--text-xs);
  color: var(--color-text-muted);
}

.voice-diff-grid dd {
  margin: 2px 0 0;
  font-size: var(--text-sm);
  font-weight: 600;
  color: var(--color-text-primary);
}

.voice-diff-change {
  color: var(--color-primary-text);
}

.voice-diff-new {
  color: var(--color-success, #15803d);
}

.voice-recipe-photo-placeholder {
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-md);
  border: 1px dashed var(--color-border);
  background: var(--color-bg-surface);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.voice-recipe-preview-head {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.voice-recipe-thumb {
  width: 64px;
  height: 64px;
  object-fit: cover;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  flex-shrink: 0;
}

.voice-recipe-head h4 {
  margin: 0;
  font-size: var(--text-md);
  color: var(--color-text-primary);
}

.voice-recipe-desc {
  margin: 2px 0 0;
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}

.voice-recipe-facts {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-top: var(--space-1);
  font-size: var(--text-xs);
  color: var(--color-text-secondary);
}

.voice-recipe-facts span {
  padding: 2px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
}

.voice-recipe-section {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.voice-recipe-section h5 {
  margin: 0;
  font-size: var(--text-xs);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.03em;
  color: var(--color-text-muted);
}

.voice-ingredient-list,
.voice-step-list {
  margin: 0;
  padding-left: var(--space-4);
  font-size: var(--text-sm);
  color: var(--color-text-primary);
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.voice-ingredient-list {
  list-style: none;
  padding-left: 0;
}

.voice-ingredient-list li {
  display: flex;
  gap: var(--space-2);
  padding-bottom: 4px;
  border-bottom: 1px solid var(--color-border);
}

.voice-ing-qty {
  min-width: 78px;
  font-weight: 600;
  color: var(--color-text-secondary);
}

.voice-proposal-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-2);
}
</style>
