export class AlertManager {
  constructor() {
    this.audioCtx = null;
    this.wakeLockSentinel = null;
    this.shouldKeepAwake = false;
    this.flashTimeoutId = null;
    this.titleFlashIntervalId = null;
    this.baseDocumentTitle = 'Fókusz Óra – Tanulást Segítő';
    this.onWakeLockChange = null;

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.shouldKeepAwake) {
        this._acquireWakeLockInternal();
      }
    });
  }

  unlockAudio() {
    try {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return false;

      if (!this.audioCtx) {
        this.audioCtx = new AudioContextClass();
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume();
      }

      // 1-mintás néma puffer lejátszása iOS Safari / Android Chrome feloldáshoz
      const buffer = this.audioCtx.createBuffer(1, 1, 22050);
      const source = this.audioCtx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.audioCtx.destination);
      source.start(0);
      return true;
    } catch {
      return false;
    }
  }

  playChime(type = 'study_end', volume = 0.75) {
    try {
      this.unlockAudio();
      if (!this.audioCtx) return;

      const ctx = this.audioCtx;
      const now = ctx.currentTime;
      const masterGain = Math.min(1, Math.max(0.05, Number(volume) || 0.75)) * 0.42;

      // Dallamok típus szerint (frekvencia Hz, kezdés mp, hossz mp)
      let notes = [];
      if (type === 'study_end') {
        // Kellemes, felszabadító C-dúr hármashangzat + oktáv csengő (tanulás vége -> szünet)
        notes = [
          { freq: 523.25, start: 0.0, dur: 0.55 },  // C5
          { freq: 659.25, start: 0.16, dur: 0.55 }, // E5
          { freq: 783.99, start: 0.32, dur: 0.65 }, // G5
          { freq: 1046.5, start: 0.50, dur: 1.10 }  // C6
        ];
      } else if (type === 'break_end') {
        // Energikus, fókuszba visszahívó kettős szignál (szünet vége -> tanulás)
        notes = [
          { freq: 587.33, start: 0.0, dur: 0.28 },  // D5
          { freq: 783.99, start: 0.16, dur: 0.32 }, // G5
          { freq: 987.77, start: 0.32, dur: 0.45 }, // B5
          { freq: 783.99, start: 0.68, dur: 0.25 }, // G5
          { freq: 1174.66, start: 0.84, dur: 0.85 } // D6
        ];
      } else if (type === 'goal_reached') {
        // Ünnepélyes lezáró fanfár minden beállított kör teljesítésekor
        notes = [
          { freq: 523.25, start: 0.0, dur: 0.35 },
          { freq: 659.25, start: 0.14, dur: 0.35 },
          { freq: 783.99, start: 0.28, dur: 0.35 },
          { freq: 987.77, start: 0.42, dur: 0.45 },
          { freq: 1046.5, start: 0.58, dur: 1.25 }
        ];
      } else {
        // Hangteszt rövid akkord
        notes = [
          { freq: 523.25, start: 0.0, dur: 0.35 },
          { freq: 659.25, start: 0.14, dur: 0.45 },
          { freq: 783.99, start: 0.28, dur: 0.65 }
        ];
      }

      for (const note of notes) {
        this._scheduleBellNote(ctx, now + note.start, note.freq, note.dur, masterGain);
      }
    } catch (err) {
      console.warn('Hangjelzés lejátszási hiba:', err);
    }
  }

  _scheduleBellNote(ctx, startTime, freq, duration, peakGain) {
    const oscMain = ctx.createOscillator();
    const oscHarmonic = ctx.createOscillator();
    const gainNode = ctx.createGain();

    oscMain.type = 'sine';
    oscMain.frequency.setValueAtTime(freq, startTime);

    oscHarmonic.type = 'triangle';
    oscHarmonic.frequency.setValueAtTime(freq * 2, startTime);

    const harmonicGain = ctx.createGain();
    harmonicGain.gain.setValueAtTime(0.18, startTime);

    gainNode.gain.setValueAtTime(0.0001, startTime);
    gainNode.gain.linearRampToValueAtTime(peakGain, startTime + 0.02);
    gainNode.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    oscMain.connect(gainNode);
    oscHarmonic.connect(harmonicGain);
    harmonicGain.connect(gainNode);
    gainNode.connect(ctx.destination);

    oscMain.start(startTime);
    oscHarmonic.start(startTime);
    oscMain.stop(startTime + duration + 0.04);
    oscHarmonic.stop(startTime + duration + 0.04);
  }

  speakHungarian(text) {
    try {
      if (!('speechSynthesis' in window) || !text) return;
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'hu-HU';
      utterance.rate = 1.0;
      const voices = window.speechSynthesis.getVoices();
      const huVoice = voices.find((v) => v.lang && v.lang.toLowerCase().startsWith('hu'));
      if (huVoice) {
        utterance.voice = huVoice;
      }
      window.speechSynthesis.speak(utterance);
    } catch {
      // Ignore if speechSynthesis unavailable
    }
  }

  triggerVisualAlert(alertKind, titleShort, onShowBanner) {
    // 1. Képernyő keret és háttér pulzáló villanás
    document.body.classList.remove('alert-flash-study', 'alert-flash-break');
    void document.body.offsetWidth; // reflow az animáció újraindításához
    const flashClass = alertKind === 'break_started' ? 'alert-flash-break' : 'alert-flash-study';
    document.body.classList.add(flashClass);

    if (this.flashTimeoutId) clearTimeout(this.flashTimeoutId);
    this.flashTimeoutId = setTimeout(() => {
      document.body.classList.remove('alert-flash-study', 'alert-flash-break');
    }, 5500);

    // 2. Felületi banner értesítés
    if (typeof onShowBanner === 'function') {
      onShowBanner(titleShort, alertKind);
    }

    // 3. Böngészőfül címének villogtatása (ha másik fülön van a felhasználó)
    this.stopTitleFlash();
    let toggle = false;
    let ticks = 0;
    this.titleFlashIntervalId = setInterval(() => {
      toggle = !toggle;
      ticks += 1;
      document.title = toggle ? `🔔 ${titleShort}` : this.baseDocumentTitle;
      if (ticks >= 12) {
        this.stopTitleFlash();
      }
    }, 650);
  }

  stopTitleFlash() {
    if (this.titleFlashIntervalId) {
      clearInterval(this.titleFlashIntervalId);
      this.titleFlashIntervalId = null;
    }
  }

  isTitleFlashing() {
    return Boolean(this.titleFlashIntervalId);
  }

  getNotificationPermission() {
    if (!('Notification' in window)) return 'unsupported';
    return Notification.permission;
  }

  async requestNotificationPermission() {
    if (!('Notification' in window)) return 'unsupported';
    if (Notification.permission === 'granted') return 'granted';
    try {
      const result = await Notification.requestPermission();
      return result;
    } catch {
      return Notification.permission;
    }
  }

  async sendSystemNotification(title, body, tag = 'fokusz-ora-alert') {
    try {
      if ('vibrate' in navigator) {
        navigator.vibrate([250, 120, 250]);
      }
    } catch {
      // Ignore vibration errors
    }

    if (!('Notification' in window) || Notification.permission !== 'granted') {
      return false;
    }

    const options = {
      body,
      icon: './icons/icon-192.svg',
      badge: './icons/icon-192.svg',
      tag,
      renotify: true,
      vibrate: [250, 120, 250]
    };

    try {
      if ('serviceWorker' in navigator) {
        const reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise((_, reject) => setTimeout(() => reject(new Error('sw-timeout')), 900))
        ]);
        if (reg && typeof reg.showNotification === 'function') {
          await reg.showNotification(title, options);
          return true;
        }
      }
    } catch {
      // Fallback sima Notification példányra
    }

    try {
      new Notification(title, options);
      return true;
    } catch {
      return false;
    }
  }

  async setWakeLock(shouldKeepAwake) {
    this.shouldKeepAwake = Boolean(shouldKeepAwake);
    if (!this.shouldKeepAwake) {
      await this._releaseWakeLockInternal();
      return;
    }
    await this._acquireWakeLockInternal();
  }

  isWakeLockSupported() {
    return 'wakeLock' in navigator;
  }

  isWakeLockActive() {
    return Boolean(this.wakeLockSentinel && !this.wakeLockSentinel.released);
  }

  async _acquireWakeLockInternal() {
    if (!('wakeLock' in navigator)) {
      this._notifyWakeLockState();
      return;
    }
    if (this.wakeLockSentinel && !this.wakeLockSentinel.released) {
      this._notifyWakeLockState();
      return;
    }
    if (document.visibilityState !== 'visible') {
      return;
    }
    try {
      this.wakeLockSentinel = await navigator.wakeLock.request('screen');
      this.wakeLockSentinel.addEventListener('release', () => {
        this._notifyWakeLockState();
      });
      this._notifyWakeLockState();
    } catch {
      this._notifyWakeLockState();
    }
  }

  async _releaseWakeLockInternal() {
    if (this.wakeLockSentinel) {
      try {
        await this.wakeLockSentinel.release();
      } catch {
        // Ignore
      }
      this.wakeLockSentinel = null;
    }
    this._notifyWakeLockState();
  }

  _notifyWakeLockState() {
    if (typeof this.onWakeLockChange === 'function') {
      this.onWakeLockChange(this.isWakeLockActive(), this.isWakeLockSupported());
    }
  }
}
