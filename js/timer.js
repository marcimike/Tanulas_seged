import { clampStudyMinutes, clampBreakMinutes, clampTargetCycles } from './storage.js';

export class StudyTimerEngine {
  constructor({
    studyMinutes = 30,
    breakMinutes = 5,
    targetCycles = 0,
    subjectId = 'szoftvertechnologia',
    nowFn = () => Date.now(),
    onTick = () => {},
    onCommitStudy = () => {},
    onCheckpoint = () => {},
    onPhaseTransition = () => {}
  } = {}) {
    this.nowFn = nowFn;
    this.onTick = onTick;
    this.onCommitStudy = onCommitStudy;
    this.onCheckpoint = onCheckpoint;
    this.onPhaseTransition = onPhaseTransition;

    this.studyDurationSec = clampStudyMinutes(studyMinutes) * 60;
    this.breakDurationSec = clampBreakMinutes(breakMinutes) * 60;
    this.targetCycles = clampTargetCycles(targetCycles);
    this.subjectId = subjectId;

    this.status = 'idle'; // 'idle' | 'running' | 'paused'
    this.phase = 'study'; // 'study' | 'break'
    this.phaseDurationSec = this.studyDurationSec;

    this.accumulatedActiveMs = 0;
    this.lastResumeMs = null;
    this.committedInPhaseSec = 0;

    this.runCycleIndex = 1;
    this.cyclesCompletedInRun = 0;

    this._intervalId = null;
    this._lastCheckpointSec = 0;
  }

  setDurations({ studyMinutes, breakMinutes, targetCycles }) {
    if (studyMinutes !== undefined) {
      this.studyDurationSec = clampStudyMinutes(studyMinutes) * 60;
    }
    if (breakMinutes !== undefined) {
      this.breakDurationSec = clampBreakMinutes(breakMinutes) * 60;
    }
    if (targetCycles !== undefined) {
      this.targetCycles = clampTargetCycles(targetCycles);
    }

    if (this.status === 'idle') {
      this.phase = 'study';
      this.phaseDurationSec = this.studyDurationSec;
    }
    this._emitTick();
  }

  setSubject(newSubjectId) {
    if (!newSubjectId || newSubjectId === this.subjectId) return;

    // Ha aktív (vagy szüneteltetett) tanulási szakasz közben vált tantárgyat,
    // az addig eltelt tanulási másodperceket jóváírjuk az előző tantárgyhoz.
    if (this.status !== 'idle' && this.phase === 'study') {
      const { uncommittedStudySec, elapsedSec } = this._computeTiming(this.nowFn());
      if (uncommittedStudySec > 0) {
        this.onCommitStudy({
          subjectId: this.subjectId,
          seconds: uncommittedStudySec,
          completedFull: false,
          incrementCycle: false,
          reason: 'subject_switch'
        });
        this.committedInPhaseSec = elapsedSec;
        this._lastCheckpointSec = 0;
      }
    }

    this.subjectId = newSubjectId;
    this._persistCheckpointIfNeeded();
    this._emitTick();
  }

  start() {
    if (this.status === 'running') return;
    if (this.status === 'paused') {
      this.resume();
      return;
    }

    const now = this.nowFn();
    this.status = 'running';
    this.phase = 'study';
    this.phaseDurationSec = this.studyDurationSec;
    this.accumulatedActiveMs = 0;
    this.lastResumeMs = now;
    this.committedInPhaseSec = 0;
    this.runCycleIndex = 1;
    this.cyclesCompletedInRun = 0;
    this._lastCheckpointSec = 0;

    this._startLoop();
    this._emitTick();
  }

  pause() {
    if (this.status !== 'running') return;
    this.tick(); // Előbb feldolgozzuk az esetlegesen lejárt ezredmásodperceket
    if (this.status !== 'running') return;

    const now = this.nowFn();
    this.accumulatedActiveMs += Math.max(0, now - this.lastResumeMs);
    this.lastResumeMs = null;
    this.status = 'paused';

    this._stopLoop();
    this._persistCheckpointIfNeeded(true);
    this._emitTick();
  }

  resume() {
    if (this.status !== 'paused') return;
    this.lastResumeMs = this.nowFn();
    this.status = 'running';

    this._startLoop();
    this._emitTick();
  }

  stop() {
    if (this.status === 'idle') return;
    const now = this.nowFn();
    const { uncommittedStudySec } = this._computeTiming(now);
    const stoppedPhase = this.phase;

    let committed = 0;
    if (stoppedPhase === 'study' && uncommittedStudySec > 0) {
      committed = uncommittedStudySec;
      this.onCommitStudy({
        subjectId: this.subjectId,
        seconds: committed,
        completedFull: false,
        incrementCycle: false,
        reason: 'stopped_partial'
      });
    } else {
      this.onCheckpoint({ subjectId: this.subjectId, uncommittedSeconds: 0 });
    }

    this._resetToIdle();
    this.onPhaseTransition({
      eventType: 'stopped_partial',
      finishedPhase: stoppedPhase,
      nextPhase: 'study',
      runCycleIndex: this.runCycleIndex,
      cyclesCompletedInRun: this.cyclesCompletedInRun,
      targetCycles: this.targetCycles,
      committedSeconds: committed,
      subjectId: this.subjectId
    });
    this._emitTick();
  }

  skipPhase() {
    if (this.status === 'idle') return;
    const now = this.nowFn();
    const { uncommittedStudySec } = this._computeTiming(now);

    if (this.phase === 'study') {
      let committed = 0;
      if (uncommittedStudySec > 0) {
        committed = uncommittedStudySec;
        this.onCommitStudy({
          subjectId: this.subjectId,
          seconds: committed,
          completedFull: false,
          incrementCycle: false,
          reason: 'skipped_study'
        });
      } else {
        this.onCheckpoint({ subjectId: this.subjectId, uncommittedSeconds: 0 });
      }

      // Átváltás szünetre
      this.phase = 'break';
      this.phaseDurationSec = this.breakDurationSec;
      this.accumulatedActiveMs = 0;
      this.committedInPhaseSec = 0;
      this._lastCheckpointSec = 0;
      this.lastResumeMs = this.status === 'running' ? now : null;

      this.onPhaseTransition({
        eventType: 'skipped_phase',
        finishedPhase: 'study',
        nextPhase: 'break',
        runCycleIndex: this.runCycleIndex,
        cyclesCompletedInRun: this.cyclesCompletedInRun,
        targetCycles: this.targetCycles,
        committedSeconds: committed,
        subjectId: this.subjectId
      });
    } else {
      // Szünet átugrása -> ha elértük a cél körszámot, leáll, egyébként következő tanulási szakasz
      if (this.targetCycles > 0 && this.cyclesCompletedInRun >= this.targetCycles) {
        this._resetToIdle();
        this.onPhaseTransition({
          eventType: 'goal_completed',
          finishedPhase: 'break',
          nextPhase: 'study',
          runCycleIndex: this.runCycleIndex,
          cyclesCompletedInRun: this.cyclesCompletedInRun,
          targetCycles: this.targetCycles,
          committedSeconds: 0,
          subjectId: this.subjectId
        });
      } else {
        this.runCycleIndex += 1;
        this.phase = 'study';
        this.phaseDurationSec = this.studyDurationSec;
        this.accumulatedActiveMs = 0;
        this.committedInPhaseSec = 0;
        this._lastCheckpointSec = 0;
        this.lastResumeMs = this.status === 'running' ? now : null;

        this.onPhaseTransition({
          eventType: 'skipped_phase',
          finishedPhase: 'break',
          nextPhase: 'study',
          runCycleIndex: this.runCycleIndex,
          cyclesCompletedInRun: this.cyclesCompletedInRun,
          targetCycles: this.targetCycles,
          committedSeconds: 0,
          subjectId: this.subjectId
        });
      }
    }

    this._emitTick();
  }

  flushCheckpoint() {
    this._persistCheckpointIfNeeded(true);
  }

  tick() {
    if (this.status !== 'running') {
      this._emitTick();
      return;
    }

    const now = this.nowFn();
    let lastTransitionPayload = null;
    let safetyCounter = 0;
    const MAX_CATCHUP_PHASES = 24;

    while (this.status === 'running' && safetyCounter < MAX_CATCHUP_PHASES) {
      const phaseDurationMs = this.phaseDurationSec * 1000;
      const remainingToPhaseEndMs = phaseDurationMs - this.accumulatedActiveMs;
      const phaseEndMs = this.lastResumeMs + remainingToPhaseEndMs;

      if (now < phaseEndMs) {
        break;
      }

      safetyCounter += 1;

      if (this.phase === 'study') {
        const uncommitted = Math.max(0, this.phaseDurationSec - this.committedInPhaseSec);
        this.cyclesCompletedInRun += 1;

        this.onCommitStudy({
          subjectId: this.subjectId,
          seconds: uncommitted,
          completedFull: true,
          incrementCycle: true,
          reason: 'study_completed'
        });

        // Azonnali automatikus váltás szünet visszaszámlálóra
        this.phase = 'break';
        this.phaseDurationSec = this.breakDurationSec;
        this.accumulatedActiveMs = 0;
        this.committedInPhaseSec = 0;
        this._lastCheckpointSec = 0;
        this.lastResumeMs = phaseEndMs;

        lastTransitionPayload = {
          eventType: 'study_completed',
          finishedPhase: 'study',
          nextPhase: 'break',
          runCycleIndex: this.runCycleIndex,
          cyclesCompletedInRun: this.cyclesCompletedInRun,
          targetCycles: this.targetCycles,
          committedSeconds: uncommitted,
          subjectId: this.subjectId
        };
      } else {
        // Szünet lejárt
        if (this.targetCycles > 0 && this.cyclesCompletedInRun >= this.targetCycles) {
          const completedCount = this.cyclesCompletedInRun;
          const finalCycleIdx = this.runCycleIndex;
          this._resetToIdle();
          lastTransitionPayload = {
            eventType: 'goal_completed',
            finishedPhase: 'break',
            nextPhase: 'study',
            runCycleIndex: finalCycleIdx,
            cyclesCompletedInRun: completedCount,
            targetCycles: this.targetCycles,
            committedSeconds: 0,
            subjectId: this.subjectId
          };
          break;
        }

        // Azonnali automatikus visszaváltás a következő tanulási körre
        this.runCycleIndex += 1;
        this.phase = 'study';
        this.phaseDurationSec = this.studyDurationSec;
        this.accumulatedActiveMs = 0;
        this.committedInPhaseSec = 0;
        this._lastCheckpointSec = 0;
        this.lastResumeMs = phaseEndMs;

        lastTransitionPayload = {
          eventType: 'break_completed',
          finishedPhase: 'break',
          nextPhase: 'study',
          runCycleIndex: this.runCycleIndex,
          cyclesCompletedInRun: this.cyclesCompletedInRun,
          targetCycles: this.targetCycles,
          committedSeconds: 0,
          subjectId: this.subjectId
        };
      }
    }

    // Ha extrém hosszú ideig (pl. napokig) maradt nyitva háttérben, biztonságosan megállítjuk a túlcsordulás után
    if (safetyCounter >= MAX_CATCHUP_PHASES && this.status === 'running') {
      this._resetToIdle();
    }

    if (lastTransitionPayload) {
      this.onPhaseTransition(lastTransitionPayload);
    } else {
      this._persistCheckpointIfNeeded(false);
    }

    this._emitTick();
  }

  getSnapshot() {
    const timing = this._computeTiming(this.nowFn());
    return {
      status: this.status,
      phase: this.phase,
      phaseDurationSec: this.phaseDurationSec,
      elapsedSec: timing.elapsedSec,
      remainingSec: timing.remainingSec,
      uncommittedStudySec: timing.uncommittedStudySec,
      progress: timing.progress,
      runCycleIndex: this.runCycleIndex,
      cyclesCompletedInRun: this.cyclesCompletedInRun,
      targetCycles: this.targetCycles,
      subjectId: this.subjectId
    };
  }

  _computeTiming(now) {
    if (this.status === 'idle') {
      return {
        activeElapsedMs: 0,
        elapsedSec: 0,
        remainingSec: this.studyDurationSec,
        uncommittedStudySec: 0,
        progress: 0
      };
    }

    const phaseDurationMs = this.phaseDurationSec * 1000;
    const liveDeltaMs =
      this.status === 'running' && this.lastResumeMs !== null
        ? Math.max(0, now - this.lastResumeMs)
        : 0;
    const activeElapsedMs = Math.min(phaseDurationMs, this.accumulatedActiveMs + liveDeltaMs);

    const elapsedSec = Math.min(this.phaseDurationSec, Math.floor(activeElapsedMs / 1000));
    const remainingSec = Math.max(0, this.phaseDurationSec - elapsedSec);
    const uncommittedStudySec =
      this.phase === 'study' ? Math.max(0, elapsedSec - this.committedInPhaseSec) : 0;
    const progress = phaseDurationMs > 0 ? Math.min(1, Math.max(0, activeElapsedMs / phaseDurationMs)) : 0;

    return {
      activeElapsedMs,
      elapsedSec,
      remainingSec,
      uncommittedStudySec,
      progress
    };
  }

  _persistCheckpointIfNeeded(force = false) {
    if (this.status === 'idle' || this.phase !== 'study') {
      this.onCheckpoint({ subjectId: this.subjectId, uncommittedSeconds: 0 });
      this._lastCheckpointSec = 0;
      return;
    }
    const { uncommittedStudySec } = this._computeTiming(this.nowFn());
    if (force || Math.abs(uncommittedStudySec - this._lastCheckpointSec) >= 5) {
      this._lastCheckpointSec = uncommittedStudySec;
      this.onCheckpoint({
        subjectId: this.subjectId,
        uncommittedSeconds: uncommittedStudySec
      });
    }
  }

  _resetToIdle() {
    this._stopLoop();
    this.status = 'idle';
    this.phase = 'study';
    this.phaseDurationSec = this.studyDurationSec;
    this.accumulatedActiveMs = 0;
    this.lastResumeMs = null;
    this.committedInPhaseSec = 0;
    this._lastCheckpointSec = 0;
  }

  _startLoop() {
    this._stopLoop();
    this._intervalId = setInterval(() => this.tick(), 200);
  }

  _stopLoop() {
    if (this._intervalId) {
      clearInterval(this._intervalId);
      this._intervalId = null;
    }
  }

  _emitTick() {
    this.onTick(this.getSnapshot());
  }
}
