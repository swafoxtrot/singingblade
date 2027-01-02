// =========================================================
// SCREEN WAKE LOCK MANAGER
// Keeps mobile screen awake during active drills / Sandbox
// =========================================================
export class WakeLockManager {
  constructor(onChange = null) {
    this.enabled = false;
    this.sentinel = null;
    this.onChange = onChange;
    this.handleVisibility = () => {
      if (this.enabled && document.visibilityState === 'visible') {
        this.request();
      }
    };
    document.addEventListener('visibilitychange', this.handleVisibility);
  }

  isSupported() {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  }

  isActive() {
    return Boolean(this.sentinel && !this.sentinel.released);
  }

  notify() {
    if (this.onChange) this.onChange(this.isActive());
  }

  async request() {
    if (!this.enabled || !this.isSupported()) return;
    if (this.isActive()) return;
    try {
      this.sentinel = await navigator.wakeLock.request('screen');
      this.sentinel.addEventListener('release', () => {
        this.sentinel = null;
        this.notify();
      });
      this.notify();
    } catch {
      this.sentinel = null;
      this.notify();
    }
  }

  async release() {
    if (!this.sentinel) {
      this.notify();
      return;
    }
    try {
      await this.sentinel.release();
    } catch {
      // Ignore release errors
    } finally {
      this.sentinel = null;
      this.notify();
    }
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (this.enabled) {
      this.request();
    } else {
      this.release();
    }
  }
}
