<template>
  <section class="more-hub-view" aria-label="Weitere Bereiche">
    <div class="more-hub-grid">
      <button
        type="button"
        class="more-hub-card"
        data-testid="more-open-cookbook-btn"
        @click="emit('navigate', 'cookbook')"
      >
        <div class="more-hub-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
            <path d="M9 7h7" />
            <path d="M9 11h5" />
          </svg>
        </div>
        <div class="more-hub-body">
          <div class="more-hub-title-row">
            <h2>Internes Kochbuch</h2>
            <span class="status-badge status-badge-success tabular-nums">60 Rezepte</span>
          </div>
          <p>6 Küchen offline durchsuchen, einzeln oder gesammelt übernehmen und frei anpassen.</p>
        </div>
        <span class="more-hub-chevron" aria-hidden="true">›</span>
      </button>

      <button
        type="button"
        class="more-hub-card"
        @click="emit('navigate', 'timers')"
      >
        <div class="more-hub-icon is-accent" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="13" r="8" />
            <path d="M12 9v4l2.5 1.5" />
            <path d="M9 3h6" />
          </svg>
        </div>
        <div class="more-hub-body">
          <div class="more-hub-title-row">
            <h2>Essens-Timer</h2>
            <span class="status-badge status-badge-muted tabular-nums">{{ timerCount }} aktiv</span>
          </div>
          <p>Mehrere Koch-Timer gleichzeitig starten, benennen und zuverlässig offline nutzen.</p>
        </div>
        <span class="more-hub-chevron" aria-hidden="true">›</span>
      </button>

      <button
        type="button"
        class="more-hub-card"
        @click="emit('navigate', 'categories')"
      >
        <div class="more-hub-icon is-accent" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" />
            <circle cx="7" cy="7" r="1.5" />
          </svg>
        </div>
        <div class="more-hub-body">
          <div class="more-hub-title-row">
            <h2>Kategorien verwalten</h2>
            <span class="status-badge status-badge-muted tabular-nums">{{ categoryCount }} aktiv</span>
          </div>
          <p>Eigene Rezeptkategorien &amp; Gerichtstypen anlegen, sortieren, zusammenführen und verwalten.</p>
        </div>
        <span class="more-hub-chevron" aria-hidden="true">›</span>
      </button>

      <button
        type="button"
        class="more-hub-card"
        @click="emit('navigate', 'family')"
      >
        <div class="more-hub-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
            <circle cx="9" cy="7" r="4" />
            <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
            <path d="M16 3.13a4 4 0 0 1 0 7.75" />
          </svg>
        </div>
        <div class="more-hub-body">
          <div class="more-hub-title-row">
            <h2>Familie &amp; Vorlieben</h2>
            <span class="status-badge status-badge-muted">{{ familyCount }} Personen</span>
          </div>
          <p>Mitglieder pflegen und Vorlieben für den Shuffle hinterlegen.</p>
        </div>
        <span class="more-hub-chevron" aria-hidden="true">›</span>
      </button>

      <button
        type="button"
        class="more-hub-card"
        @click="emit('navigate', 'history')"
      >
        <div class="more-hub-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="9" />
            <path d="M12 7v5l3 2" />
          </svg>
        </div>
        <div class="more-hub-body">
          <div class="more-hub-title-row">
            <h2>Kochhistorie</h2>
            <span class="status-badge status-badge-muted">{{ historyCount }} Einträge</span>
          </div>
          <p>Vollständige Historie durchsuchen, bearbeiten und Kochfotos ansehen.</p>
        </div>
        <span class="more-hub-chevron" aria-hidden="true">›</span>
      </button>

      <button
        type="button"
        class="more-hub-card"
        @click="emit('navigate', 'backup')"
      >
        <div class="more-hub-icon is-accent" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3v12" />
            <path d="M7 10l5 5 5-5" />
            <path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
          </svg>
        </div>
        <div class="more-hub-body">
          <div class="more-hub-title-row">
            <h2>Backup, Export &amp; Import</h2>
            <span class="status-badge status-badge-success">.kochbuch</span>
          </div>
          <p>Rezepte teilen, verschlüsseltes Komplettbackup sichern oder auf neues Gerät übertragen.</p>
        </div>
        <span class="more-hub-chevron" aria-hidden="true">›</span>
      </button>

      <button
        type="button"
        class="more-hub-card"
        @click="emit('navigate', 'devices')"
      >
        <div class="more-hub-icon is-accent" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <rect x="2" y="4" width="9" height="14" rx="2" />
            <rect x="13" y="8" width="9" height="12" rx="2" />
            <path d="M11 10h2" />
          </svg>
        </div>
        <div class="more-hub-body">
          <div class="more-hub-title-row">
            <h2>Familiengeräte &amp; WLAN-Sync</h2>
            <span class="status-badge status-badge-muted">Nur WLAN</span>
          </div>
          <p>Geräte per QR-Code verbinden sowie Rezepte, Vorrat, Wochenplan und Timer lokal abgleichen.</p>
        </div>
        <span class="more-hub-chevron" aria-hidden="true">›</span>
      </button>

      <button
        type="button"
        class="more-hub-card"
        @click="emit('navigate', 'settings')"
      >
        <div class="more-hub-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </div>
        <div class="more-hub-body">
          <div class="more-hub-title-row">
            <h2>Darstellung &amp; Erinnerungen</h2>
            <span class="status-badge status-badge-muted">{{ recipeCount }} Rezepte</span>
          </div>
          <p>Schriftgröße, Bildgröße, dunkles Design und lokale Essensplan-Erinnerungen einstellen.</p>
        </div>
        <span class="more-hub-chevron" aria-hidden="true">›</span>
      </button>

      <button
        type="button"
        class="more-hub-card"
        @click="emit('navigate', 'voice')"
      >
        <div class="more-hub-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
            <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
            <line x1="12" y1="19" x2="12" y2="23" />
            <line x1="8" y1="23" x2="16" y2="23" />
          </svg>
        </div>
        <div class="more-hub-body">
          <div class="more-hub-title-row">
            <h2>Lokale Sprachsteuerung &amp; KI</h2>
            <span class="status-badge status-badge-muted">Optional</span>
          </div>
          <p>Geräteinterne Spracheingabe ohne Cloud-KI, lokale Geräteprüfung und Texteingabe-Fallback.</p>
        </div>
        <span class="more-hub-chevron" aria-hidden="true">›</span>
      </button>

      <button
        type="button"
        class="more-hub-card"
        @click="emit('open-onboarding')"
      >
        <div class="more-hub-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <path d="M12 3l2.6 5.3L20 9.1l-4 3.9.9 5.5L12 15.9 7.1 18.5 8 13l-4-3.9 5.4-.8L12 3z" />
          </svg>
        </div>
        <div class="more-hub-body">
          <div class="more-hub-title-row">
            <h2>Einrichtungsassistent</h2>
            <span class="status-badge status-badge-muted">Optional</span>
          </div>
          <p>Haushalt, Familie, Mahlzeiten, Kategorien oder die 6 Beispielrezepte erneut öffnen.</p>
        </div>
        <span class="more-hub-chevron" aria-hidden="true">›</span>
      </button>

      <button
        v-if="demoRecipeCount > 0"
        type="button"
        class="more-hub-card is-danger"
        data-testid="more-remove-demo-btn"
        @click="emit('remove-demo')"
      >
        <div class="more-hub-icon is-danger" aria-hidden="true">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            <path d="M10 11v6" />
            <path d="M14 11v6" />
            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
          </svg>
        </div>
        <div class="more-hub-body">
          <div class="more-hub-title-row">
            <h2>Beispieldaten entfernen</h2>
            <span class="status-badge status-badge-muted tabular-nums">{{ demoRecipeCount }} Demo</span>
          </div>
          <p>Entfernt ausschließlich Beispielrezepte. Eigene Rezepte, Vorräte und Notizen bleiben geschützt.</p>
        </div>
        <span class="more-hub-chevron" aria-hidden="true">›</span>
      </button>
    </div>

    <div class="more-offline-card">
      <h3>Lokales WLAN &amp; Datenschutz</h3>
      <p>
        Alle Rezepte, Vorräte, Wochenpläne und Fotos bleiben verschlüsselt auf euren Geräten.
        Die Familiensynchronisierung erfolgt ausschließlich direkt und verschlüsselt im selben
        lokalen WLAN — ohne Cloud-Server, externe Dienste oder Mobilfunk.
      </p>
    </div>
  </section>
</template>

<script setup lang="ts">
export type MoreTargetView = 'cookbook' | 'categories' | 'timers' | 'family' | 'history' | 'backup' | 'devices' | 'settings' | 'voice';

withDefaults(
  defineProps<{
    recipeCount: number;
    familyCount: number;
    historyCount: number;
    timerCount?: number;
    categoryCount?: number;
    demoRecipeCount?: number;
  }>(),
  {
    timerCount: 0,
    categoryCount: 0,
    demoRecipeCount: 0,
  },
);

const emit = defineEmits<{
  (e: 'navigate', view: MoreTargetView): void;
  (e: 'open-onboarding'): void;
  (e: 'remove-demo'): void;
}>();
</script>

<style scoped>
.more-hub-view {
  max-width: 780px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.more-hub-grid {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.more-hub-card {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  width: 100%;
  padding: var(--space-4);
  border-radius: var(--radius-lg);
  border: 1px solid var(--color-border);
  background: var(--color-bg-surface);
  box-shadow: var(--shadow-card);
  text-align: left;
}

.more-hub-card:hover {
  border-color: var(--color-primary-border);
  box-shadow: var(--shadow-elevated);
}

.more-hub-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  flex: 0 0 48px;
  border-radius: var(--radius-md);
  background: var(--color-primary-soft);
  border: 1px solid var(--color-primary-border);
  color: var(--color-primary);
}

.more-hub-icon.is-accent {
  background: var(--color-accent-soft);
  border-color: var(--color-accent-border);
  color: var(--color-accent-text);
}

.more-hub-card.is-danger:hover {
  border-color: var(--color-danger-border);
}

.more-hub-icon.is-danger {
  background: var(--color-danger-soft);
  border-color: var(--color-danger-border);
  color: var(--color-danger-text);
}

.more-hub-icon svg {
  width: 24px;
  height: 24px;
}

.more-hub-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.more-hub-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}

.more-hub-title-row h2 {
  font-size: var(--text-md);
  color: var(--color-text-primary);
}

.more-hub-body p {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
  line-height: 1.45;
}

.more-hub-chevron {
  font-size: 1.5rem;
  color: var(--color-text-muted);
  flex: 0 0 auto;
}

.more-offline-card {
  padding: var(--space-4);
  border-radius: var(--radius-md);
  border: 1px solid var(--color-border);
  background: var(--color-bg-elevated);
}

.more-offline-card h3 {
  font-size: var(--text-base);
  margin-bottom: 4px;
}

.more-offline-card p {
  font-size: var(--text-sm);
  color: var(--color-text-secondary);
}
</style>
