export const LIMITS = Object.freeze({
  STUDY_MIN_MINUTES: 20,
  STUDY_MAX_MINUTES: 60,
  STUDY_DEFAULT_MINUTES: 30,
  BREAK_MIN_MINUTES: 1,
  BREAK_MAX_MINUTES: 15,
  BREAK_DEFAULT_MINUTES: 5,
  TARGET_CYCLES_MAX: 20
});

export const SUBJECTS = Object.freeze([
  {
    id: 'szoftvertechnologia',
    name: 'Szoftvertechnológia',
    shortName: 'Szoftvertech.',
    color: '#6366f1'
  },
  {
    id: 'mesterseges_intelligencia',
    name: 'Mesterséges Intelligencia',
    shortName: 'Mesterséges Int.',
    color: '#a855f7'
  },
  {
    id: 'adatbazisok',
    name: 'Adatbázisok',
    shortName: 'Adatbázisok',
    color: '#06b6d4'
  },
  {
    id: 'szamitaselmelet',
    name: 'Bevezetés a számításelméletbe',
    shortName: 'Számításelmélet',
    color: '#f59e0b'
  }
]);

const STORAGE_KEY = 'fokusz_ora_v1_data';
const CHECKPOINT_KEY = 'fokusz_ora_v1_checkpoint';

export function clampStudyMinutes(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return LIMITS.STUDY_DEFAULT_MINUTES;
  return Math.min(
    LIMITS.STUDY_MAX_MINUTES,
    Math.max(LIMITS.STUDY_MIN_MINUTES, Math.round(num))
  );
}

export function clampBreakMinutes(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return LIMITS.BREAK_DEFAULT_MINUTES;
  return Math.min(
    LIMITS.BREAK_MAX_MINUTES,
    Math.max(LIMITS.BREAK_MIN_MINUTES, Math.round(num))
  );
}

export function clampTargetCycles(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0; // 0 = folyamatos (végtelen)
  return Math.min(LIMITS.TARGET_CYCLES_MAX, Math.max(0, Math.round(num)));
}

export function getSubjectById(subjectId) {
  return SUBJECTS.find((s) => s.id === subjectId) || SUBJECTS[0];
}

export function formatDurationHuman(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;

  if (hours > 0) {
    return `${hours} ó ${String(minutes).padStart(2, '0')} p ${String(seconds).padStart(2, '0')} mp`;
  }
  return `${minutes} p ${String(seconds).padStart(2, '0')} mp`;
}

export function formatDurationClock(totalSeconds) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const seconds = sec % 60;
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

function createDefaultSubjectTotals() {
  const totals = {};
  for (const subj of SUBJECTS) {
    totals[subj.id] = 0;
  }
  return totals;
}

function createDefaultState() {
  return {
    version: 1,
    subjectTotals: createDefaultSubjectTotals(),
    session: {
      netStudySeconds: 0,
      completedCycles: 0,
      startedAt: new Date().toISOString()
    },
    history: [],
    settings: {
      selectedSubjectId: SUBJECTS[0].id,
      studyMinutes: LIMITS.STUDY_DEFAULT_MINUTES,
      breakMinutes: LIMITS.BREAK_DEFAULT_MINUTES,
      targetCycles: 0,
      soundEnabled: true,
      visualEnabled: true,
      notificationEnabled: true,
      ttsEnabled: false,
      volume: 0.75,
      wakeLockEnabled: true
    }
  };
}

function sanitizeState(raw) {
  const defaults = createDefaultState();
  if (!raw || typeof raw !== 'object') return defaults;

  const subjectTotals = createDefaultSubjectTotals();
  if (raw.subjectTotals && typeof raw.subjectTotals === 'object') {
    for (const subj of SUBJECTS) {
      const val = Number(raw.subjectTotals[subj.id]);
      subjectTotals[subj.id] = Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
    }
  }

  const rawSession = raw.session && typeof raw.session === 'object' ? raw.session : {};
  const session = {
    netStudySeconds:
      Number.isFinite(Number(rawSession.netStudySeconds)) && Number(rawSession.netStudySeconds) >= 0
        ? Math.floor(Number(rawSession.netStudySeconds))
        : 0,
    completedCycles:
      Number.isFinite(Number(rawSession.completedCycles)) && Number(rawSession.completedCycles) >= 0
        ? Math.floor(Number(rawSession.completedCycles))
        : 0,
    startedAt:
      typeof rawSession.startedAt === 'string' ? rawSession.startedAt : defaults.session.startedAt
  };

  const rawSettings = raw.settings && typeof raw.settings === 'object' ? raw.settings : {};
  const validSubject = getSubjectById(rawSettings.selectedSubjectId);
  const rawVolume = Number(rawSettings.volume);

  const settings = {
    selectedSubjectId: validSubject.id,
    studyMinutes: clampStudyMinutes(rawSettings.studyMinutes),
    breakMinutes: clampBreakMinutes(rawSettings.breakMinutes),
    targetCycles: clampTargetCycles(rawSettings.targetCycles),
    soundEnabled:
      typeof rawSettings.soundEnabled === 'boolean'
        ? rawSettings.soundEnabled
        : defaults.settings.soundEnabled,
    visualEnabled:
      typeof rawSettings.visualEnabled === 'boolean'
        ? rawSettings.visualEnabled
        : defaults.settings.visualEnabled,
    notificationEnabled:
      typeof rawSettings.notificationEnabled === 'boolean'
        ? rawSettings.notificationEnabled
        : defaults.settings.notificationEnabled,
    ttsEnabled:
      typeof rawSettings.ttsEnabled === 'boolean'
        ? rawSettings.ttsEnabled
        : defaults.settings.ttsEnabled,
    volume: Number.isFinite(rawVolume) ? Math.min(1, Math.max(0.05, rawVolume)) : 0.75,
    wakeLockEnabled:
      typeof rawSettings.wakeLockEnabled === 'boolean'
        ? rawSettings.wakeLockEnabled
        : defaults.settings.wakeLockEnabled
  };

  const history = Array.isArray(raw.history)
    ? raw.history
        .filter((item) => item && typeof item === 'object' && Number(item.seconds) > 0)
        .slice(0, 100)
        .map((item) => {
          const subj = getSubjectById(item.subjectId);
          return {
            id: typeof item.id === 'string' ? item.id : `${Date.now()}-${Math.random()}`,
            subjectId: subj.id,
            subjectName: subj.name,
            seconds: Math.floor(Number(item.seconds)),
            completedFull: Boolean(item.completedFull),
            recovered: Boolean(item.recovered),
            timestamp:
              typeof item.timestamp === 'string' ? item.timestamp : new Date().toISOString()
          };
        })
    : [];

  return {
    version: 1,
    subjectTotals,
    session,
    history,
    settings
  };
}

let cachedState = null;

export function loadState() {
  if (cachedState) return cachedState;
  try {
    const rawText = localStorage.getItem(STORAGE_KEY);
    if (!rawText) {
      cachedState = createDefaultState();
      return cachedState;
    }
    cachedState = sanitizeState(JSON.parse(rawText));
  } catch {
    cachedState = createDefaultState();
  }
  return cachedState;
}

export function saveState(nextState) {
  cachedState = sanitizeState(nextState);
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cachedState));
  } catch (err) {
    console.error('Hiba a localStorage mentés során:', err);
  }
  return cachedState;
}

export function updateSettings(partial) {
  const current = loadState();
  const merged = {
    ...current,
    settings: {
      ...current.settings,
      ...partial
    }
  };
  return saveState(merged);
}

export function commitStudySeconds(
  subjectId,
  seconds,
  meta = { completedFull: false, incrementCycle: false, recovered: false }
) {
  const current = loadState();
  const validSubject = getSubjectById(subjectId);
  const cleanSeconds = Math.max(0, Math.floor(Number(seconds) || 0));

  if (cleanSeconds <= 0 && !meta.incrementCycle) {
    clearCheckpoint();
    return { state: current, committedSeconds: 0, subject: validSubject };
  }

  const nextTotals = {
    ...current.subjectTotals,
    [validSubject.id]: (current.subjectTotals[validSubject.id] || 0) + cleanSeconds
  };

  const nextSession = {
    ...current.session,
    netStudySeconds: current.session.netStudySeconds + cleanSeconds,
    completedCycles: current.session.completedCycles + (meta.incrementCycle ? 1 : 0)
  };

  const nextHistory = [...current.history];
  if (cleanSeconds > 0) {
    nextHistory.unshift({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      subjectId: validSubject.id,
      subjectName: validSubject.name,
      seconds: cleanSeconds,
      completedFull: Boolean(meta.completedFull),
      recovered: Boolean(meta.recovered),
      timestamp: new Date().toISOString()
    });
  }

  const saved = saveState({
    ...current,
    subjectTotals: nextTotals,
    session: nextSession,
    history: nextHistory.slice(0, 100)
  });

  clearCheckpoint();
  return {
    state: saved,
    committedSeconds: cleanSeconds,
    subject: validSubject
  };
}

export function saveCheckpoint({ subjectId, uncommittedSeconds }) {
  const sec = Math.max(0, Math.floor(Number(uncommittedSeconds) || 0));
  try {
    if (sec <= 0) {
      localStorage.removeItem(CHECKPOINT_KEY);
      return;
    }
    const validSubject = getSubjectById(subjectId);
    localStorage.setItem(
      CHECKPOINT_KEY,
      JSON.stringify({
        subjectId: validSubject.id,
        uncommittedSeconds: sec,
        updatedAt: Date.now()
      })
    );
  } catch {
    // Ignore storage quota issues for checkpoint
  }
}

export function clearCheckpoint() {
  try {
    localStorage.removeItem(CHECKPOINT_KEY);
  } catch {
    // Ignore
  }
}

export function recoverCheckpoint() {
  try {
    const raw = localStorage.getItem(CHECKPOINT_KEY);
    if (!raw) return null;
    localStorage.removeItem(CHECKPOINT_KEY);
    const parsed = JSON.parse(raw);
    const sec = Math.floor(Number(parsed?.uncommittedSeconds) || 0);
    if (sec < 1) return null;

    const result = commitStudySeconds(parsed.subjectId, sec, {
      completedFull: false,
      incrementCycle: false,
      recovered: true
    });
    return {
      subject: result.subject,
      seconds: result.committedSeconds,
      state: result.state
    };
  } catch {
    clearCheckpoint();
    return null;
  }
}

export function resetSessionStats() {
  const current = loadState();
  return saveState({
    ...current,
    session: {
      netStudySeconds: 0,
      completedCycles: 0,
      startedAt: new Date().toISOString()
    }
  });
}

export function setSubjectTotalsOnly(newTotals) {
  const current = loadState();
  const sanitizedTotals = createDefaultSubjectTotals();
  if (newTotals && typeof newTotals === 'object') {
    for (const subj of SUBJECTS) {
      const val = Number(newTotals[subj.id]);
      sanitizedTotals[subj.id] = Number.isFinite(val) && val >= 0 ? Math.floor(val) : 0;
    }
  }
  return saveState({
    ...current,
    subjectTotals: sanitizedTotals
  });
}

export function resetSubjectTotals(subjectIdOrAll = 'all') {
  const current = loadState();
  if (subjectIdOrAll === 'all') {
    return saveState({
      ...current,
      subjectTotals: createDefaultSubjectTotals(),
      history: []
    });
  }
  const subj = getSubjectById(subjectIdOrAll);
  return saveState({
    ...current,
    subjectTotals: {
      ...current.subjectTotals,
      [subj.id]: 0
    },
    history: current.history.filter((entry) => entry.subjectId !== subj.id)
  });
}

export function createExportPayload() {
  const current = loadState();
  const subjectsSummary = {};
  for (const subj of SUBJECTS) {
    const sec = current.subjectTotals[subj.id] || 0;
    subjectsSummary[subj.name] = {
      seconds: sec,
      formatted: formatDurationHuman(sec)
    };
  }

  return {
    app: 'Fókusz Óra PWA',
    exportedAt: new Date().toISOString(),
    version: 1,
    subjectsSummary,
    subjectTotals: current.subjectTotals,
    session: current.session,
    history: current.history,
    settings: current.settings
  };
}

export function importFromJsonString(jsonString, mergeTotals = false) {
  let parsed;
  try {
    parsed = JSON.parse(jsonString);
  } catch {
    throw new Error('Érvénytelen JSON formátumú fájl.');
  }

  if (!parsed || typeof parsed !== 'object' || !parsed.subjectTotals) {
    throw new Error('A kiválasztott fájl nem tartalmaz érvényes tantárgyi tanulási adatokat.');
  }

  const incoming = sanitizeState(parsed);
  const current = loadState();

  if (!mergeTotals) {
    return saveState(incoming);
  }

  const combinedTotals = { ...current.subjectTotals };
  for (const subj of SUBJECTS) {
    combinedTotals[subj.id] =
      (current.subjectTotals[subj.id] || 0) + (incoming.subjectTotals[subj.id] || 0);
  }

  const existingIds = new Set(current.history.map((h) => h.id));
  const mergedHistory = [
    ...current.history,
    ...incoming.history.filter((h) => !existingIds.has(h.id))
  ]
    .sort((a, b) => (a.timestamp < b.timestamp ? 1 : -1))
    .slice(0, 100);

  return saveState({
    ...current,
    subjectTotals: combinedTotals,
    history: mergedHistory
  });
}
