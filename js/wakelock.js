// =========================================================
// SCREEN WAKE LOCK MANAGER (Firefox Android 126+ & Chrome)
// Automatically re-acquires when returning to active tab
// =========================================================

export class WakeLockManager {
  constructor(onStatusChange = () => {}) {
    this.sentinel = null;
    this.enabled = false;
    this.onStatusChange = onStatusChange;

    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.enabled && !this.sentinel) {
        this.acquire();
      }
    });
  }

  isSupported() {
    return typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  }

  isActive() {
    return Boolean(this.sentinel && !this.sentinel.released);
  }

  async setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (this.enabled) {
      await this.acquire();
    } else {
      await this.release();
    }
  }

  async acquire() {
    if (!this.isSupported() || document.visibilityState !== 'visible') {
      this.onStatusChange(false);
      return false;
    }
    if (this.isActive()) {
      this.onStatusChange(true);
      return true;
    }

    try {
      const sentinel = await navigator.wakeLock.request('screen');
      this.sentinel = sentinel;
      sentinel.addEventListener('release', () => {
        if (this.sentinel === sentinel) this.sentinel = null;
        this.onStatusChange(false);
      });
      this.onStatusChange(true);
      return true;
    } catch {
      this.sentinel = null;
      this.onStatusChange(false);
      return false;
    }
  }

  async release() {
    if (!this.sentinel) {
      this.onStatusChange(false);
      return;
    }
    try {
      await this.sentinel.release();
    } catch {
      // Ignore release errors
    } finally {
      this.sentinel = null;
      this.onStatusChange(false);
    }
  }
}
