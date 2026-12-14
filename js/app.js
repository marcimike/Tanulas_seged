import {
  LIMITS,
  SUBJECTS,
  clampStudyMinutes,
  clampBreakMinutes,
  clampTargetCycles,
  getSubjectById,
  formatDurationHuman,
  formatDurationClock,
  loadState,
  updateSettings,
  commitStudySeconds,
  saveCheckpoint,
  recoverCheckpoint,
  resetSessionStats,
  setSubjectTotalsOnly,
  resetSubjectTotals,
  createExportPayload,
  importFromJsonString
} from './storage.js';
import { AlertManager } from './alerts.js';
import { StudyTimerEngine } from './timer.js';
import {
  SubjectCloudSync,
  createPairingHash,
  parsePairingHash
} from './sync.js';

const RING_RADIUS = 136;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

class FokuszOraApp {
  constructor() {
    this.alerts = new AlertManager();
    this.state = loadState();
    this.dom = {};
    this.bannerTimeoutId = null;

    this.timer = new StudyTimerEngine({
      studyMinutes: this.state.settings.studyMinutes,
      breakMinutes: this.state.settings.breakMinutes,
      targetCycles: this.state.settings.targetCycles,
      subjectId: this.state.settings.selectedSubjectId,
      onTick: (snapshot) => this.renderTimerSnapshot(snapshot),
      onCommitStudy: (payload) => this.handleCommitStudy(payload),
      onCheckpoint: (cp) => saveCheckpoint(cp),
      onPhaseTransition: (transition) => this.handlePhaseTransition(transition)
    });

    this.cloudSync = new SubjectCloudSync({
      onStatusChange: (cfg) => this.renderSyncStatus(cfg),
      onTotalsUpdated: (totals) => this.handleRemoteTotalsUpdated(totals)
    });
  }

  init() {
    this._cacheDom();
    this._setupProgressRing();
    this._bindEvents();
    this._registerServiceWorker();

    // Esetleges előző, véletlenül bezárt tanulási szakasz helyreállítása
    const recovered = recoverCheckpoint();
    if (recovered && recovered.seconds > 0) {
      this.state = recovered.state;
      this.cloudSync.recordDeltaAndSync(recovered.subject.id, recovered.seconds);
      this.showToast(
        `Előző félbeszakadt munkamenetből +${formatDurationHuman(recovered.seconds)} jóváírva (${recovered.subject.name}).`,
        'info'
      );
    }

    // Élő pontos helyi idő óra (másodpercekkel együtt)
    this._updateWallClock();
    setInterval(() => this._updateWallClock(), 250);

    // Wake Lock visszajelző szinkronizáció
    this.alerts.onWakeLockChange = () => this._renderWakeLockBadge();

    this._populateSyncInputs();
    this.renderAll();
    this._checkUrlPairingHashOrInitialSync();
  }

  _cacheDom() {
    const ids = [
      'currentClockTime',
      'currentClockDate',
      'wakeLockBadge',
      'btnQuickSound',
      'btnQuickNotify',
      'btnFullscreen',
      'phaseAlertBanner',
      'phaseAlertText',
      'btnDismissAlert',
      'phaseBadge',
      'cycleCounterBadge',
      'activeSubjectPill',
      'activeSubjectDot',
      'activeSubjectName',
      'progressRingCircle',
      'countdownDisplay',
      'phaseSubInfo',
      'btnStart',
      'btnPauseResume',
      'btnStop',
      'btnSkip',
      'sessionNetTime',
      'sessionNetHuman',
      'sessionLivePending',
      'sessionCompletedCycles',
      'btnResetSession',
      'subjectGrid',
      'studySlider',
      'studyNumber',
      'btnStudyDec',
      'btnStudyInc',
      'studyLimitHint',
      'breakSlider',
      'breakNumber',
      'btnBreakDec',
      'btnBreakInc',
      'breakLimitHint',
      'modeContinuousBtn',
      'modeFixedCyclesBtn',
      'fixedCyclesControls',
      'btnCyclesDec',
      'targetCyclesNumber',
      'btnCyclesInc',
      'chkSound',
      'volumeSlider',
      'volumeValueText',
      'btnTestAlert',
      'chkVisual',
      'chkNotification',
      'notificationStatusText',
      'chkTts',
      'chkWakeLock',
      'totalAllSubjects',
      'subjectStatsList',
      'recentHistoryList',
      'syncStatusBadge',
      'syncLastTimeText',
      'syncQuickActions',
      'btnSyncNow',
      'btnCopyPairingLink',
      'syncSettingsDetails',
      'inputSupabaseUrl',
      'inputSupabaseKey',
      'inputSyncCode',
      'btnSaveSyncConfig',
      'btnDisconnectSync',
      'btnExportJson',
      'btnImportJson',
      'fileImportInput',
      'chkImportMerge',
      'btnResetAllData',
      'toastContainer'
    ];

    for (const id of ids) {
      this.dom[id] = document.getElementById(id);
    }
  }

  _setupProgressRing() {
    const circle = this.dom.progressRingCircle;
    if (!circle) return;
    circle.style.strokeDasharray = `${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`;
    circle.style.strokeDashoffset = '0';
  }

  _bindEvents() {
    // Fő vezérlőgombok
    this.dom.btnStart.addEventListener('click', () => this.onStartClicked());
    this.dom.btnPauseResume.addEventListener('click', () => this.onPauseResumeClicked());
    this.dom.btnStop.addEventListener('click', () => this.onStopClicked());
    this.dom.btnSkip.addEventListener('click', () => this.onSkipClicked());

    // Banner bezárása
    this.dom.btnDismissAlert.addEventListener('click', () => this.hideAlertBanner());

    // Fejléc gyorsgombok
    this.dom.btnQuickSound.addEventListener('click', () => {
      const next = !this.state.settings.soundEnabled;
      this.alerts.unlockAudio();
      this._saveAndSyncSettings({ soundEnabled: next });
      this.showToast(next ? 'Hangjelzés bekapcsolva.' : 'Hangjelzés némítva.');
    });

    this.dom.btnQuickNotify.addEventListener('click', async () => {
      await this._handleNotificationToggle(true);
    });

    this.dom.btnFullscreen.addEventListener('click', () => this._toggleFullscreen());

    // Session nullázás
    this.dom.btnResetSession.addEventListener('click', () => {
      if (this.state.session.netStudySeconds === 0 && this.state.session.completedCycles === 0) {
        return;
      }
      const ok = window.confirm(
        'Biztosan nullázod a jelenlegi session nettó tanulási idejét és körszámlálóját? (A tantárgyak elmentett összideje megmarad!)'
      );
      if (!ok) return;
      this.state = resetSessionStats();
      this.renderSessionStats(this.timer.getSnapshot());
      this.showToast('A jelenlegi session számlálója nullázva.');
    });

    // Tanulási időtartam beállítók (20..60 perc)
    this.dom.studySlider.addEventListener('input', (e) => {
      this._applyStudyMinutes(e.target.value, false);
    });
    this.dom.studyNumber.addEventListener('change', (e) => {
      this._applyStudyMinutes(e.target.value, true);
    });
    this.dom.studyNumber.addEventListener('blur', (e) => {
      this._applyStudyMinutes(e.target.value, true);
    });
    this.dom.btnStudyDec.addEventListener('click', () => {
      this._applyStudyMinutes(this.state.settings.studyMinutes - 1, true);
    });
    this.dom.btnStudyInc.addEventListener('click', () => {
      this._applyStudyMinutes(this.state.settings.studyMinutes + 1, true);
    });

    // Szünet időtartam beállítók (1..15 perc)
    this.dom.breakSlider.addEventListener('input', (e) => {
      this._applyBreakMinutes(e.target.value, false);
    });
    this.dom.breakNumber.addEventListener('change', (e) => {
      this._applyBreakMinutes(e.target.value, true);
    });
    this.dom.breakNumber.addEventListener('blur', (e) => {
      this._applyBreakMinutes(e.target.value, true);
    });
    this.dom.btnBreakDec.addEventListener('click', () => {
      this._applyBreakMinutes(this.state.settings.breakMinutes - 1, true);
    });
    this.dom.btnBreakInc.addEventListener('click', () => {
      this._applyBreakMinutes(this.state.settings.breakMinutes + 1, true);
    });

    // Körök ismétlődésének módja (Folyamatos vs Fix körszám)
    this.dom.modeContinuousBtn.addEventListener('click', () => {
      this._saveAndSyncSettings({ targetCycles: 0 });
    });
    this.dom.modeFixedCyclesBtn.addEventListener('click', () => {
      const nextCycles = this.state.settings.targetCycles > 0 ? this.state.settings.targetCycles : 4;
      this._saveAndSyncSettings({ targetCycles: nextCycles });
    });
    this.dom.btnCyclesDec.addEventListener('click', () => {
      const current = this.state.settings.targetCycles || 4;
      this._saveAndSyncSettings({ targetCycles: Math.max(1, current - 1) });
    });
    this.dom.btnCyclesInc.addEventListener('click', () => {
      const current = this.state.settings.targetCycles || 4;
      this._saveAndSyncSettings({
        targetCycles: Math.min(LIMITS.TARGET_CYCLES_MAX, current + 1)
      });
    });
    this.dom.targetCyclesNumber.addEventListener('change', (e) => {
      const val = Math.max(1, clampTargetCycles(e.target.value) || 1);
      this._saveAndSyncSettings({ targetCycles: val });
    });

    // Jelzési beállítások
    this.dom.chkSound.addEventListener('change', (e) => {
      this.alerts.unlockAudio();
      this._saveAndSyncSettings({ soundEnabled: e.target.checked });
    });

    this.dom.volumeSlider.addEventListener('input', (e) => {
      const vol = Math.min(100, Math.max(5, Number(e.target.value) || 75)) / 100;
      this.dom.volumeValueText.textContent = `${Math.round(vol * 100)}%`;
      this._saveAndSyncSettings({ volume: vol });
    });

    this.dom.btnTestAlert.addEventListener('click', async () => {
      this.alerts.unlockAudio();
      if (this.state.settings.soundEnabled) {
        this.alerts.playChime('test', this.state.settings.volume);
      }
      if (this.state.settings.ttsEnabled) {
        this.alerts.speakHungarian('Jelzés tesztelése. A Fókusz Óra készen áll a tanulásra!');
      }
      if (this.state.settings.visualEnabled) {
        this.alerts.triggerVisualAlert(
          'study_started',
          'Teszt jelzés: A vizuális és hangjelzés megfelelően működik!',
          (msg, kind) => this.showAlertBanner(msg, kind)
        );
      }
      if (
        this.state.settings.notificationEnabled &&
        this.alerts.getNotificationPermission() === 'granted'
      ) {
        await this.alerts.sendSystemNotification(
          'Fókusz Óra – Teszt értesítés',
          'A háttérbeli rendszerértesítések megfelelően működnek!'
        );
      }
    });

    this.dom.chkVisual.addEventListener('change', (e) => {
      this._saveAndSyncSettings({ visualEnabled: e.target.checked });
    });

    this.dom.chkNotification.addEventListener('change', async (e) => {
      await this._handleNotificationToggle(e.target.checked);
    });

    this.dom.chkTts.addEventListener('change', (e) => {
      this._saveAndSyncSettings({ ttsEnabled: e.target.checked });
      if (e.target.checked) {
        this.alerts.speakHungarian('Magyar hangbemondás bekapcsolva.');
      }
    });

    this.dom.chkWakeLock.addEventListener('change', (e) => {
      this._saveAndSyncSettings({ wakeLockEnabled: e.target.checked });
      this._syncWakeLockWithTimer();
    });

    // Felhő szinkron gombok
    this.dom.btnSaveSyncConfig.addEventListener('click', () => this.onSaveSyncConfigClicked());
    this.dom.btnDisconnectSync.addEventListener('click', () => this.onDisconnectSyncClicked());
    this.dom.btnSyncNow.addEventListener('click', async () => {
      const updated = await this.cloudSync.syncNow();
      if (updated) {
        this.showToast('Tantárgyi tanulási idők sikeresen szinkronizálva!', 'success');
      } else if (this.cloudSync.lastError) {
        this.showToast(this.cloudSync.lastError, 'warning');
      }
    });
    this.dom.btnCopyPairingLink.addEventListener('click', () => this.copyPhonePairingLink());

    window.addEventListener('online', () => {
      if (this.cloudSync.isConfigured()) {
        this.cloudSync.syncNow();
      }
    });

    // Export / Import / Összes törlése
    this.dom.btnExportJson.addEventListener('click', () => this.exportJson());
    this.dom.btnImportJson.addEventListener('click', () => this.dom.fileImportInput.click());
    this.dom.fileImportInput.addEventListener('change', (e) => this.importJsonFile(e));
    this.dom.btnResetAllData.addEventListener('click', () => this.onResetAllData());

    // Háttérbe helyezés és visszatérés pontos szinkronizálása (mobil és asztali böngészőkhöz)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        this.timer.flushCheckpoint();
      } else {
        this.alerts.stopTitleFlash();
        this.timer.tick();
        if (this.cloudSync.isConfigured()) {
          this.cloudSync.syncNow();
        }
      }
    });

    window.addEventListener('pagehide', () => {
      this.timer.flushCheckpoint();
    });

    // Billentyűparancs: Szóköz = Start / Pause / Resume (ha nem beviteli mezőben áll)
    window.addEventListener('keydown', (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
      if (e.code === 'Space') {
        e.preventDefault();
        if (this.timer.status === 'idle') {
          this.onStartClicked();
        } else {
          this.onPauseResumeClicked();
        }
      }
    });
  }

  async onStartClicked() {
    this.alerts.unlockAudio();
    this.alerts.stopTitleFlash();
    this.hideAlertBanner();

    if (
      this.state.settings.notificationEnabled &&
      this.alerts.getNotificationPermission() === 'default'
    ) {
      await this.alerts.requestNotificationPermission();
      this._renderNotificationPermissionStatus();
    }

    this.timer.start();
    this._syncWakeLockWithTimer();
  }

  onPauseResumeClicked() {
    this.alerts.unlockAudio();
    this.alerts.stopTitleFlash();
    if (this.timer.status === 'running') {
      this.timer.pause();
    } else if (this.timer.status === 'paused') {
      this.timer.resume();
    }
    this._syncWakeLockWithTimer();
  }

  onStopClicked() {
    this.alerts.stopTitleFlash();
    this.timer.stop();
    this._syncWakeLockWithTimer();
  }

  onSkipClicked() {
    this.alerts.unlockAudio();
    this.alerts.stopTitleFlash();
    this.timer.skipPhase();
    this._syncWakeLockWithTimer();
  }

  handleCommitStudy({ subjectId, seconds, completedFull, incrementCycle, reason }) {
    const result = commitStudySeconds(subjectId, seconds, {
      completedFull,
      incrementCycle,
      recovered: false
    });
    this.state = result.state;
    this.renderSubjectCards();
    this.renderStatsAndHistory();

    if (result.committedSeconds > 0) {
      this.cloudSync.recordDeltaAndSync(result.subject.id, result.committedSeconds);
    }

    if (reason === 'subject_switch' && result.committedSeconds > 0) {
      this.showToast(
        `+${formatDurationHuman(result.committedSeconds)} jóváírva (${result.subject.name}) a tantárgyváltás előtt.`,
        'success'
      );
    }
  }

  handlePhaseTransition(transition) {
    const {
      eventType,
      committedSeconds,
      subjectId,
      runCycleIndex,
      cyclesCompletedInRun,
      targetCycles
    } = transition;
    const subj = getSubjectById(subjectId);
    const { settings } = this.state;

    if (eventType === 'study_completed') {
      const breakMin = settings.breakMinutes;
      const msg = `Lejárt a tanulási idő (+${formatDurationHuman(committedSeconds)} • ${subj.name})! Kezdődik a(z) ${breakMin} perces szünet.`;

      if (settings.soundEnabled) {
        this.alerts.playChime('study_end', settings.volume);
      }
      if (settings.ttsEnabled) {
        this.alerts.speakHungarian(
          `Lejárt a tanulási szakasz. Kezdődik a ${breakMin} perces szünet!`
        );
      }
      if (settings.visualEnabled) {
        this.alerts.triggerVisualAlert('break_started', msg, (m, k) => this.showAlertBanner(m, k));
      } else {
        this.showAlertBanner(msg, 'break_started');
      }
      if (settings.notificationEnabled) {
        this.alerts.sendSystemNotification(
          'Szünet kezdődik! ☕',
          `${subj.name}: +${formatDurationHuman(committedSeconds)} jóváírva. Most ${breakMin} perc pihenő következik.`
        );
      }
    } else if (eventType === 'break_completed') {
      const studyMin = settings.studyMinutes;
      const cycleLabel =
        targetCycles > 0 ? `${runCycleIndex}. / ${targetCycles} kör` : `${runCycleIndex}. kör`;
      const msg = `Vége a szünetnek! Indul a következő, ${studyMin} perces tanulási szakasz (${cycleLabel} – ${subj.name}).`;

      if (settings.soundEnabled) {
        this.alerts.playChime('break_end', settings.volume);
      }
      if (settings.ttsEnabled) {
        this.alerts.speakHungarian(
          `Vége a szünetnek. Folytatódik a tanulás: ${subj.name}.`
        );
      }
      if (settings.visualEnabled) {
        this.alerts.triggerVisualAlert('study_started', msg, (m, k) => this.showAlertBanner(m, k));
      } else {
        this.showAlertBanner(msg, 'study_started');
      }
      if (settings.notificationEnabled) {
        this.alerts.sendSystemNotification(
          'Vége a szünetnek – Tanulás indul! 📚',
          `${cycleLabel}: ${studyMin} perc fókusz (${subj.name}).`
        );
      }
    } else if (eventType === 'goal_completed') {
      const msg = `Gratulálok! Mind a(z) ${cyclesCompletedInRun} beállított tanulási kör sikeresen teljesítve!`;
      if (settings.soundEnabled) {
        this.alerts.playChime('goal_reached', settings.volume);
      }
      if (settings.ttsEnabled) {
        this.alerts.speakHungarian(msg);
      }
      if (settings.visualEnabled) {
        this.alerts.triggerVisualAlert('study_started', msg, (m, k) => this.showAlertBanner(m, k));
      } else {
        this.showAlertBanner(msg, 'study_started');
      }
      if (settings.notificationEnabled) {
        this.alerts.sendSystemNotification('Minden kör teljesítve! 🎉', msg);
      }
      this._syncWakeLockWithTimer();
    } else if (eventType === 'stopped_partial') {
      if (committedSeconds > 0) {
        this.showToast(
          `Félbeszakított tanulási idő jóváírva: +${formatDurationHuman(committedSeconds)} (${subj.name}).`,
          'success'
        );
      } else {
        this.showToast('Visszaszámláló leállítva.');
      }
    } else if (eventType === 'skipped_phase') {
      if (committedSeconds > 0) {
        this.showToast(
          `Szakasz átugorva • +${formatDurationHuman(committedSeconds)} jóváírva (${subj.name}).`,
          'success'
        );
      } else {
        this.showToast(
          transition.nextPhase === 'break'
            ? 'Átlépve a szünetre.'
            : 'Szünet átugorva – indul a következő tanulási kör!'
        );
      }
    }
  }

  _applyStudyMinutes(rawValue, notifyIfClamped) {
    const rawNum = Number(rawValue);
    const clamped = clampStudyMinutes(rawValue);
    if (
      notifyIfClamped &&
      Number.isFinite(rawNum) &&
      (rawNum < LIMITS.STUDY_MIN_MINUTES || rawNum > LIMITS.STUDY_MAX_MINUTES)
    ) {
      this.showToast(
        `A tanulási idő minimum ${LIMITS.STUDY_MIN_MINUTES} perc és maximum ${LIMITS.STUDY_MAX_MINUTES} perc (1 óra) lehet.`,
        'warning'
      );
      this._flashHint(this.dom.studyLimitHint);
    }
    this._saveAndSyncSettings({ studyMinutes: clamped });
  }

  _applyBreakMinutes(rawValue, notifyIfClamped) {
    const rawNum = Number(rawValue);
    const clamped = clampBreakMinutes(rawValue);
    if (
      notifyIfClamped &&
      Number.isFinite(rawNum) &&
      (rawNum < LIMITS.BREAK_MIN_MINUTES || rawNum > LIMITS.BREAK_MAX_MINUTES)
    ) {
      this.showToast(
        `A szünet hossza minimum ${LIMITS.BREAK_MIN_MINUTES} perc és maximum ${LIMITS.BREAK_MAX_MINUTES} perc lehet.`,
        'warning'
      );
      this._flashHint(this.dom.breakLimitHint);
    }
    this._saveAndSyncSettings({ breakMinutes: clamped });
  }

  _flashHint(el) {
    if (!el) return;
    el.classList.remove('hint-warn');
    void el.offsetWidth;
    el.classList.add('hint-warn');
  }

  _saveAndSyncSettings(partial) {
    this.state = updateSettings(partial);
    const s = this.state.settings;
    this.timer.setDurations({
      studyMinutes: s.studyMinutes,
      breakMinutes: s.breakMinutes,
      targetCycles: s.targetCycles
    });
    this.timer.setSubject(s.selectedSubjectId);
    this.renderSettingsControls();
    this.renderSubjectCards();
  }

  async _handleNotificationToggle(wantEnabled) {
    if (!wantEnabled) {
      this._saveAndSyncSettings({ notificationEnabled: false });
      this._renderNotificationPermissionStatus();
      return;
    }

    const perm = await this.alerts.requestNotificationPermission();
    if (perm === 'granted') {
      this._saveAndSyncSettings({ notificationEnabled: true });
      this.showToast('Rendszerértesítések engedélyezve.');
    } else if (perm === 'denied') {
      this._saveAndSyncSettings({ notificationEnabled: false });
      this.showToast(
        'A böngészőben le van tiltva az értesítés. Engedélyezd a címsor melletti lakat ikonnál.',
        'warning'
      );
    } else if (perm === 'unsupported') {
      this._saveAndSyncSettings({ notificationEnabled: false });
      this.showToast('Ez a böngésző nem támogatja a rendszerértesítéseket.', 'warning');
    }
    this._renderNotificationPermissionStatus();
  }

  _syncWakeLockWithTimer() {
    const keepAwake =
      this.state.settings.wakeLockEnabled && this.timer.status === 'running';
    this.alerts.setWakeLock(keepAwake);
  }

  _updateWallClock() {
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    this.dom.currentClockTime.textContent = `${hh}:${mm}:${ss}`;

    const dateFormatted = now.toLocaleDateString('hu-HU', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      weekday: 'long'
    });
    if (this.dom.currentClockDate.textContent !== dateFormatted) {
      this.dom.currentClockDate.textContent = dateFormatted;
    }
  }

  renderAll() {
    this.renderSettingsControls();
    this.renderSubjectCards();
    this.renderStatsAndHistory();
    this.renderTimerSnapshot(this.timer.getSnapshot());
    this._renderWakeLockBadge();
    this._renderNotificationPermissionStatus();
    this.renderSyncStatus(this.cloudSync.getPublicConfig());
  }

  renderTimerSnapshot(snapshot) {
    const {
      status,
      phase,
      remainingSec,
      progress,
      runCycleIndex,
      targetCycles,
      subjectId
    } = snapshot;

    // Téma osztály a body elemen (fázis és állapot szerint)
    document.body.dataset.phase = phase;
    document.body.dataset.status = status;

    // Nagy óra MM:SS formázása (60 percnél 60:00!)
    const mins = Math.floor(remainingSec / 60);
    const secs = remainingSec % 60;
    const clockStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    this.dom.countdownDisplay.textContent = clockStr;

    // SVG körgyűrű frissítése
    if (this.dom.progressRingCircle) {
      const offset = RING_CIRCUMFERENCE * progress;
      this.dom.progressRingCircle.style.strokeDashoffset = `${offset}`;
    }

    // Fázis felirat
    if (status === 'idle') {
      this.dom.phaseBadge.textContent = 'KÉSZENLÉT – TANULÁSRA KÉSZ';
    } else if (status === 'paused') {
      this.dom.phaseBadge.textContent =
        phase === 'study' ? 'TANULÁS SZÜNETELTETVE' : 'SZÜNET MEGÁLLÍTVA';
    } else {
      this.dom.phaseBadge.textContent =
        phase === 'study' ? 'TANULÁSI SZAKASZ' : 'SZÜNET – PIHENŐ';
    }

    // Körszámláló jelvény
    const totalCompletedSession = this.state.session.completedCycles;
    const cyclePart =
      status === 'idle'
        ? targetCycles > 0
          ? `Cél: ${targetCycles} kör`
          : 'Folyamatos ismétlés'
        : targetCycles > 0
          ? `${runCycleIndex}. / ${targetCycles} kör`
          : `${runCycleIndex}. kör folyamatban`;
    this.dom.cycleCounterBadge.textContent = `${cyclePart} • Teljesített körök: ${totalCompletedSession}`;

    // Aktív tantárgy jelvény az óra felett
    const activeSubject = getSubjectById(subjectId);
    this.dom.activeSubjectDot.style.backgroundColor = activeSubject.color;
    this.dom.activeSubjectName.textContent = activeSubject.name;

    // Óra alatti segédszöveg
    const s = this.state.settings;
    if (status === 'idle') {
      this.dom.phaseSubInfo.textContent = `Tanulás: ${s.studyMinutes} perc • Szünet: ${s.breakMinutes} perc`;
    } else if (status === 'paused') {
      this.dom.phaseSubInfo.textContent = 'Óra megállítva – kattints a Folytatásra';
    } else if (phase === 'study') {
      this.dom.phaseSubInfo.textContent = `Utána automatikusan ${s.breakMinutes} perces szünet következik`;
    } else {
      this.dom.phaseSubInfo.textContent = `Utána automatikusan ${s.studyMinutes} perces tanulás indul`;
    }

    // Vezérlőgombok láthatósága és felirata
    const isIdle = status === 'idle';
    this.dom.btnStart.hidden = !isIdle;
    this.dom.btnPauseResume.hidden = isIdle;
    this.dom.btnStop.hidden = isIdle;
    this.dom.btnSkip.hidden = isIdle;

    if (!isIdle) {
      if (status === 'running') {
        this.dom.btnPauseResume.textContent = '⏸ Szüneteltetés';
        this.dom.btnPauseResume.classList.remove('btn-resume');
      } else {
        this.dom.btnPauseResume.textContent = '▶ Folytatás';
        this.dom.btnPauseResume.classList.add('btn-resume');
      }
      this.dom.btnSkip.textContent =
        phase === 'study' ? '⏭ Szünetre ugrás' : '⏭ Tanulás indítása';
    }

    // Böngészőfül címének élő frissítése (ha épp nem villog figyelmeztetés)
    if (!this.alerts.isTitleFlashing()) {
      if (isIdle) {
        document.title = 'Fókusz Óra – Tanulást Segítő';
      } else {
        const prefix = status === 'paused' ? '⏸' : phase === 'study' ? '📚' : '☕';
        const label = phase === 'study' ? activeSubject.shortName : 'Szünet';
        document.title = `${prefix} ${clockStr} • ${label} | Fókusz Óra`;
      }
    }

    this.renderSessionStats(snapshot);
  }

  renderSessionStats(snapshot) {
    const netSec = this.state.session.netStudySeconds;
    this.dom.sessionNetTime.textContent = formatDurationClock(netSec);
    this.dom.sessionNetHuman.textContent = formatDurationHuman(netSec);
    this.dom.sessionCompletedCycles.textContent = String(this.state.session.completedCycles);

    if (snapshot && snapshot.status !== 'idle' && snapshot.phase === 'study') {
      const pending = snapshot.uncommittedStudySec;
      this.dom.sessionLivePending.hidden = false;
      this.dom.sessionLivePending.textContent =
        pending > 0
          ? `+${formatDurationHuman(pending)} az aktuális szakaszban (megállításkor is jóváíródik)`
          : 'Aktuális tanulási szakasz elindítva';
    } else {
      this.dom.sessionLivePending.hidden = true;
    }
  }

  renderSettingsControls() {
    const s = this.state.settings;

    this.dom.studySlider.value = String(s.studyMinutes);
    this.dom.studyNumber.value = String(s.studyMinutes);
    this.dom.btnStudyDec.disabled = s.studyMinutes <= LIMITS.STUDY_MIN_MINUTES;
    this.dom.btnStudyInc.disabled = s.studyMinutes >= LIMITS.STUDY_MAX_MINUTES;

    this.dom.breakSlider.value = String(s.breakMinutes);
    this.dom.breakNumber.value = String(s.breakMinutes);
    this.dom.btnBreakDec.disabled = s.breakMinutes <= LIMITS.BREAK_MIN_MINUTES;
    this.dom.btnBreakInc.disabled = s.breakMinutes >= LIMITS.BREAK_MAX_MINUTES;

    const isFixed = s.targetCycles > 0;
    this.dom.modeContinuousBtn.classList.toggle('active', !isFixed);
    this.dom.modeContinuousBtn.setAttribute('aria-pressed', String(!isFixed));
    this.dom.modeFixedCyclesBtn.classList.toggle('active', isFixed);
    this.dom.modeFixedCyclesBtn.setAttribute('aria-pressed', String(isFixed));
    this.dom.fixedCyclesControls.hidden = !isFixed;
    if (isFixed) {
      this.dom.targetCyclesNumber.value = String(s.targetCycles);
      this.dom.btnCyclesDec.disabled = s.targetCycles <= 1;
      this.dom.btnCyclesInc.disabled = s.targetCycles >= LIMITS.TARGET_CYCLES_MAX;
    }

    this.dom.chkSound.checked = s.soundEnabled;
    this.dom.volumeSlider.value = String(Math.round(s.volume * 100));
    this.dom.volumeValueText.textContent = `${Math.round(s.volume * 100)}%`;
    this.dom.chkVisual.checked = s.visualEnabled;
    this.dom.chkNotification.checked =
      s.notificationEnabled && this.alerts.getNotificationPermission() !== 'denied';
    this.dom.chkTts.checked = s.ttsEnabled;
    this.dom.chkWakeLock.checked = s.wakeLockEnabled;

    // Fejléc hang gyorskapcsoló állapota
    this.dom.btnQuickSound.classList.toggle('is-active', s.soundEnabled);
    this.dom.btnQuickSound.textContent = s.soundEnabled ? '🔊 Hang: BE' : '🔇 Hang: KI';
  }

  renderSubjectCards() {
    const selectedId = this.state.settings.selectedSubjectId;
    const totals = this.state.subjectTotals;
    this.dom.subjectGrid.innerHTML = '';

    for (const subj of SUBJECTS) {
      const isSelected = subj.id === selectedId;
      const totalSec = totals[subj.id] || 0;

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `subject-card${isSelected ? ' is-selected' : ''}`;
      btn.style.setProperty('--subj-color', subj.color);
      btn.setAttribute('aria-pressed', String(isSelected));
      btn.dataset.subjectId = subj.id;

      btn.innerHTML = `
        <span class="subject-card-top">
          <span class="subject-dot" style="background:${subj.color}"></span>
          <span class="subject-check">${isSelected ? 'Aktív' : 'Választás'}</span>
        </span>
        <span class="subject-card-title">${subj.name}</span>
        <span class="subject-card-time">Összesen: ${formatDurationHuman(totalSec)}</span>
      `;

      btn.addEventListener('click', () => {
        if (this.state.settings.selectedSubjectId === subj.id) return;
        this._saveAndSyncSettings({ selectedSubjectId: subj.id });
      });

      this.dom.subjectGrid.appendChild(btn);
    }
  }

  renderStatsAndHistory() {
    const totals = this.state.subjectTotals;
    const grandTotalSec = SUBJECTS.reduce((acc, s) => acc + (totals[s.id] || 0), 0);
    const maxSubjectSec = Math.max(1, ...SUBJECTS.map((s) => totals[s.id] || 0));

    this.dom.totalAllSubjects.textContent = formatDurationHuman(grandTotalSec);

    // Tantárgyankénti bontás sávdiagrammal
    this.dom.subjectStatsList.innerHTML = '';
    for (const subj of SUBJECTS) {
      const sec = totals[subj.id] || 0;
      const barPct = grandTotalSec > 0 ? Math.round((sec / maxSubjectSec) * 100) : 0;
      const sharePct = grandTotalSec > 0 ? Math.round((sec / grandTotalSec) * 100) : 0;

      const row = document.createElement('div');
      row.className = 'stat-subject-row';
      row.innerHTML = `
        <div class="stat-row-header">
          <div class="stat-row-name">
            <span class="subject-dot" style="background:${subj.color}"></span>
            <span>${subj.name}</span>
          </div>
          <div class="stat-row-Right">
            <strong class="stat-row-duration">${formatDurationHuman(sec)}</strong>
            <span class="stat-row-share">(${sharePct}%)</span>
            <button type="button" class="btn-icon-reset" title="${subj.name} nullázása" aria-label="${subj.name} idejének nullázása">✕</button>
          </div>
        </div>
        <div class="stat-bar-track">
          <div class="stat-bar-fill" style="width:${barPct}%; background:${subj.color}"></div>
        </div>
      `;

      const resetBtn = row.querySelector('.btn-icon-reset');
      resetBtn.disabled = sec === 0;
      resetBtn.addEventListener('click', () => {
        if (sec === 0) return;
        const ok = window.confirm(
          `Biztosan törlöd a(z) "${subj.name}" tantárgy eddig elmentett tanulási idejét (${formatDurationHuman(sec)})?`
        );
        if (!ok) return;
        this.state = resetSubjectTotals(subj.id);
        this.cloudSync.pushExactTotals(this.state.subjectTotals);
        this.renderSubjectCards();
        this.renderStatsAndHistory();
        this.showToast(`${subj.name} mentett ideje nullázva.`);
      });

      this.dom.subjectStatsList.appendChild(row);
    }

    // Legutóbbi naplóbejegyzések
    this.dom.recentHistoryList.innerHTML = '';
    const recent = this.state.history.slice(0, 8);
    if (recent.length === 0) {
      const empty = document.createElement('p');
      empty.className = 'empty-history';
      empty.textContent = 'Még nincs elmentett tanulási szakasz. Válassz tantárgyat és indítsd el az órát!';
      this.dom.recentHistoryList.appendChild(empty);
    } else {
      for (const item of recent) {
        const subj = getSubjectById(item.subjectId);
        const dateObj = new Date(item.timestamp);
        const timeText = dateObj.toLocaleString('hu-HU', {
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit'
        });
        const badgeText = item.recovered
          ? 'helyreállított'
          : item.completedFull
            ? 'teljes kör'
            : 'félbeszakított';

        const li = document.createElement('div');
        li.className = 'history-item';
        li.innerHTML = `
          <div class="history-left">
            <span class="subject-dot" style="background:${subj.color}"></span>
            <div>
              <div class="history-subj">${subj.name}</div>
              <div class="history-meta">${timeText} • ${badgeText}</div>
            </div>
          </div>
          <div class="history-duration">+${formatDurationHuman(item.seconds)}</div>
        `;
        this.dom.recentHistoryList.appendChild(li);
      }
    }
  }

  _renderWakeLockBadge() {
    const el = this.dom.wakeLockBadge;
    if (!el) return;
    if (!this.alerts.isWakeLockSupported()) {
      el.textContent = 'Képernyőőr: nem támogatott';
      el.classList.remove('is-active');
      return;
    }
    const active = this.alerts.isWakeLockActive();
    el.textContent = active ? '☀ Kijelző ébren tartva' : '☾ Kijelző készenlét';
    el.classList.toggle('is-active', active);
  }

  _renderNotificationPermissionStatus() {
    const perm = this.alerts.getNotificationPermission();
    const enabled = this.state.settings.notificationEnabled;
    let label = '';
    if (perm === 'unsupported') {
      label = 'Nem támogatott ebben a böngészőben';
    } else if (perm === 'denied') {
      label = 'Letiltva a böngészőben';
    } else if (perm === 'granted') {
      label = enabled ? 'Engedélyezve (háttérben is jelez)' : 'Kikapcsolva';
    } else {
      label = 'Indításkor kér engedélyt';
    }
    if (this.dom.notificationStatusText) {
      this.dom.notificationStatusText.textContent = label;
    }
    if (this.dom.btnQuickNotify) {
      const isLive = perm === 'granted' && enabled;
      this.dom.btnQuickNotify.classList.toggle('is-active', isLive);
      this.dom.btnQuickNotify.textContent = isLive ? '🔔 Értesítés: BE' : '🔕 Értesítés';
    }
  }

  showAlertBanner(message, kind = 'study_started') {
    this.dom.phaseAlertText.textContent = message;
    this.dom.phaseAlertBanner.dataset.kind = kind;
    this.dom.phaseAlertBanner.hidden = false;

    if (this.bannerTimeoutId) clearTimeout(this.bannerTimeoutId);
    this.bannerTimeoutId = setTimeout(() => {
      this.hideAlertBanner();
    }, 10000);
  }

  hideAlertBanner() {
    this.dom.phaseAlertBanner.hidden = true;
    if (this.bannerTimeoutId) {
      clearTimeout(this.bannerTimeoutId);
      this.bannerTimeoutId = null;
    }
  }

  showToast(message, type = 'info') {
    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;
    toast.textContent = message;
    this.dom.toastContainer.appendChild(toast);

    setTimeout(() => {
      toast.classList.add('toast-out');
      setTimeout(() => toast.remove(), 280);
    }, 4200);
  }

  exportJson() {
    const payload = createExportPayload();
    const jsonStr = JSON.stringify(payload, null, 2);
    const blob = new Blob([jsonStr], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const today = new Date().toISOString().slice(0, 10);

    const a = document.createElement('a');
    a.href = url;
    a.download = `fokusz-ora-tanulas-${today}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);

    this.showToast('Tanulási statisztika sikeresen exportálva JSON fájlba.', 'success');
  }

  async importJsonFile(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const merge = Boolean(this.dom.chkImportMerge.checked);
      this.state = importFromJsonString(text, merge);
      this.cloudSync.pushExactTotals(this.state.subjectTotals);
      const s = this.state.settings;
      this.timer.setDurations({
        studyMinutes: s.studyMinutes,
        breakMinutes: s.breakMinutes,
        targetCycles: s.targetCycles
      });
      this.timer.setSubject(s.selectedSubjectId);
      this.renderAll();
      this.showToast(
        merge
          ? 'Az importált tanulási idők sikeresen hozzáadva a meglévőkhöz!'
          : 'A tanulási adatok sikeresen betöltve!',
        'success'
      );
    } catch (err) {
      this.showToast(err.message || 'Nem sikerült betölteni a JSON fájlt.', 'warning');
    }
  }

  onResetAllData() {
    const ok = window.confirm(
      'Biztosan törölni szeretnéd mind a 4 tantárgy eddig elmentett összes tanulási idejét és a naplót? (Tipp: előtte érdemes JSON exportot készíteni!)'
    );
    if (!ok) return;
    this.state = resetSubjectTotals('all');
    this.cloudSync.pushExactTotals(this.state.subjectTotals);
    this.renderSubjectCards();
    this.renderStatsAndHistory();
    this.showToast('Minden tantárgy mentett ideje törölve.');
  }

  handleRemoteTotalsUpdated(remoteTotals) {
    // KIZÁRÓLAG a 4 tantárgy eddig tanult összidejét frissíti, semmi mást nem ír felül
    this.state = setSubjectTotalsOnly(remoteTotals);
    this.renderSubjectCards();
    this.renderStatsAndHistory();
  }

  _populateSyncInputs() {
    const cfg = this.cloudSync.getPublicConfig();
    this.dom.inputSupabaseUrl.value = cfg.supabaseUrl || '';
    this.dom.inputSupabaseKey.value = cfg.supabaseAnonKey || '';
    this.dom.inputSyncCode.value = cfg.syncCode || '';
  }

  async _checkUrlPairingHashOrInitialSync() {
    const pairData = parsePairingHash(window.location.hash);
    if (pairData) {
      // Azonnal eltávolítjuk a kulcsot az URL sávból biztonsági okból
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search
      );
      this.dom.inputSupabaseUrl.value = pairData.supabaseUrl;
      this.dom.inputSupabaseKey.value = pairData.supabaseAnonKey;
      this.dom.inputSyncCode.value = pairData.syncCode;
      await this._connectCloudSync(pairData, true);
      return;
    }

    if (this.cloudSync.isConfigured()) {
      this.cloudSync.syncNow();
    }
  }

  async onSaveSyncConfigClicked() {
    const credentials = {
      supabaseUrl: this.dom.inputSupabaseUrl.value,
      supabaseAnonKey: this.dom.inputSupabaseKey.value,
      syncCode: this.dom.inputSyncCode.value
    };
    await this._connectCloudSync(credentials, false);
  }

  async _connectCloudSync(credentials, fromPairingLink = false) {
    try {
      this.dom.btnSaveSyncConfig.disabled = true;
      await this.cloudSync.configureAndConnect(
        credentials,
        this.state.subjectTotals,
        async ({ localTotals, remoteTotals }) => {
          const localSum = SUBJECTS.reduce((a, s) => a + (localTotals[s.id] || 0), 0);
          const remoteSum = SUBJECTS.reduce((a, s) => a + (remoteTotals[s.id] || 0), 0);
          const shouldMerge = window.confirm(
            `A felhőben már van mentett tantárgyi idő (összesen ${formatDurationHuman(remoteSum)}), és ezen az eszközön is van helyi idő (${formatDurationHuman(localSum)}).\n\nKattints az OK gombra a kettő ÖSSZEADÁSÁHOZ, vagy a Mégse gombra a felhőbeli értékek átvételéhez!`
          );
          return shouldMerge ? 'merge' : 'use_cloud';
        }
      );
      this._populateSyncInputs();
      this.dom.syncSettingsDetails.open = false;
      this.showToast(
        fromPairingLink
          ? 'Eszköz sikeresen párosítva és tantárgyi idők szinkronizálva!'
          : 'Felhő szinkronizáció sikeresen bekapcsolva!',
        'success'
      );
    } catch (err) {
      this.dom.syncSettingsDetails.open = true;
      this.showToast(err.message || 'Sikertelen csatlakozás a felhőhöz.', 'warning');
    } finally {
      this.dom.btnSaveSyncConfig.disabled = false;
    }
  }

  onDisconnectSyncClicked() {
    const ok = window.confirm(
      'Biztosan kikapcsolod a felhő szinkronizációt ezen az eszközön? (A helyben mentett tantárgyi idők megmaradnak.)'
    );
    if (!ok) return;
    this.cloudSync.disconnect();
    this._populateSyncInputs();
    this.showToast('Felhő szinkron kikapcsolva ezen az eszközön.');
  }

  async copyPhonePairingLink() {
    const cfg = this.cloudSync.getPublicConfig();
    if (!cfg.enabled) return;

    const isLocalhost =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    const baseUrl = isLocalhost
      ? 'https://marcimike.github.io/Tanulas_seged/'
      : `${window.location.origin}${window.location.pathname}`;
    const pairingUrl = `${baseUrl}${createPairingHash(cfg)}`;

    try {
      await navigator.clipboard.writeText(pairingUrl);
      this.showToast(
        'Párosító link vágólapra másolva! Küldd át a telefonodra és nyisd meg az azonnali összekötéshez.',
        'success'
      );
    } catch {
      window.prompt('Másold ki ezt a párosító linket a telefonodhoz:', pairingUrl);
    }
  }

  renderSyncStatus(cfg) {
    if (!this.dom.syncStatusBadge) return;
    const badge = this.dom.syncStatusBadge;
    const sub = this.dom.syncLastTimeText;

    this.dom.syncQuickActions.hidden = !cfg.enabled;
    this.dom.btnDisconnectSync.hidden = !cfg.enabled;

    if (!cfg.enabled) {
      badge.dataset.state = 'disabled';
      badge.textContent = 'Kikapcsolva';
      sub.textContent = 'Helyi mentés aktív ezen az eszközön';
      return;
    }

    if (cfg.status === 'syncing') {
      badge.dataset.state = 'syncing';
      badge.textContent = 'Szinkronizálás...';
      sub.textContent = 'Tantárgyi idők egyeztetése a felhővel...';
    } else if (cfg.status === 'synced') {
      badge.dataset.state = 'synced';
      badge.textContent = 'Szinkronizálva ✓';
      const timeLabel = cfg.lastSyncedAt
        ? new Date(cfg.lastSyncedAt).toLocaleTimeString('hu-HU', {
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit'
          })
        : '';
      sub.textContent = timeLabel
        ? `Utoljára frissítve: ${timeLabel}`
        : 'Tantárgyi idők naprakészek';
    } else if (cfg.status === 'offline_pending') {
      badge.dataset.state = 'offline_pending';
      badge.textContent = 'Függőben (offline)';
      sub.textContent =
        cfg.pendingSecondsTotal > 0
          ? `+${formatDurationHuman(cfg.pendingSecondsTotal)} feltöltésre vár (online állapotban automatikus)`
          : 'Változás feltöltésre vár';
    } else if (cfg.status === 'error') {
      badge.dataset.state = 'error';
      badge.textContent = 'Szinkron hiba';
      sub.textContent = cfg.lastError || 'Ellenőrizd a Supabase kapcsolatot';
    } else {
      badge.dataset.state = 'synced';
      badge.textContent = 'Bekapcsolva';
      sub.textContent = 'Kapcsolat beállítva';
    }
  }

  async _toggleFullscreen() {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      this.showToast('A teljes képernyős mód nem érhető el ezen az eszközön.', 'warning');
    }
  }

  _registerServiceWorker() {
    if ('serviceWorker' in navigator && window.location.protocol.startsWith('http')) {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Service Worker regisztráció sikertelen:', err);
      });
    }
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const app = new FokuszOraApp();
  app.init();
  window.fokuszApp = app;
});
