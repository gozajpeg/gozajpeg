// Anti-Spam Cooldown Utility (localStorage)
const STORAGE_KEY = 'portfolio_dm_lock_v1';
export const COOLDOWN_DURATION_MS = 3 * 60 * 1000; // 3 minutes

/**
 * Clean up legacy cookies and IndexedDB if present from previous versions
 */
function cleanupLegacyStorage() {
  if (typeof window === 'undefined') return;
  try {
    document.cookie = `${STORAGE_KEY}=; Max-Age=0; path=/; SameSite=Lax`;
    if (window.indexedDB?.deleteDatabase) {
      window.indexedDB.deleteDatabase('portfolio_antispam_db');
    }
  } catch {
    // Ignore errors during legacy cleanup
  }
}

/**
 * Get remaining cooldown time in milliseconds (0 if unlocked)
 */
export async function getCooldownRemaining() {
  if (typeof window === 'undefined') return 0;

  cleanupLegacyStorage();

  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return 0;

    const record = JSON.parse(raw);
    if (record?.sent === true && record?.timestamp) {
      const elapsed = Date.now() - record.timestamp;
      const remaining = COOLDOWN_DURATION_MS - elapsed;

      if (remaining > 0) {
        return remaining;
      }

      // Cooldown expired: remove record
      localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore localStorage read errors
  }

  return 0;
}

/**
 * Check if the user is currently in the 3-minute cooldown window
 */
export async function hasUserSentMessage() {
  const remaining = await getCooldownRemaining();
  return remaining > 0;
}

/**
 * Record a message submission in localStorage (starts 3-minute cooldown)
 */
export async function recordMessageSent(sender = '') {
  if (typeof window === 'undefined') return;

  const record = {
    sent: true,
    sender,
    timestamp: Date.now(),
  };

  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(record));
  } catch {
    // Ignore localStorage write errors (e.g. storage disabled / quota exceeded)
  }
}
