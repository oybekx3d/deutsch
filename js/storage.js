/**
 * German5K - Storage & Streak Engine
 * Compact localStorage persistence for 5,000 words.
 */

export const STORAGE_KEY = 'german5k_state_v1';
export const LEGACY_STORAGE_KEY = 'wm5k_state_v1';

/**
 * One-time migration check: if german5k_state_v1 does not exist in localStorage
 * but legacy wm5k_state_v1 does, copy wm5k_state_v1 into german5k_state_v1 and
 * remove wm5k_state_v1 so existing study progress and streaks are preserved.
 */
export function migrateLegacyStorage() {
  try {
    if (typeof localStorage === 'undefined') return;
    if (!localStorage.getItem(STORAGE_KEY) && localStorage.getItem(LEGACY_STORAGE_KEY)) {
      const legacyData = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacyData) {
        localStorage.setItem(STORAGE_KEY, legacyData);
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      }
    }
  } catch (err) {
    console.warn('Storage migration failed:', err);
  }
}

export function getLocalDateString(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayDayEpoch(date = new Date()) {
  return Math.floor(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000);
}

export function getDefaultState() {
  const today = getLocalDateString();
  return {
    version: 1,
    settings: {
      dailyNewLimit: 20,
      dailyStreakGoal: 15,
      direction: 'de-en', // 'de-en' | 'en-de' | 'mixed'
      autoAudio: true,
      theme: 'dark' // 'dark' | 'light'
    },
    streak: {
      current: 0,
      longest: 0,
      lastGoalMetDate: null,
      todayDate: today,
      todayStudiedCount: 0,
      todayNewCount: 0,
      history: {}
    },
    progress: {} // [box, nextReviewDayEpoch, reps, lapses]
  };
}

let activeState = null;

export function loadState() {
  try {
    migrateLegacyStorage();
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      activeState = getDefaultState();
      saveState(activeState);
      return activeState;
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || !parsed.version) {
      activeState = getDefaultState();
      saveState(activeState);
      return activeState;
    }
    // Deep merge settings and streak with defaults to ensure all keys exist
    const defaults = getDefaultState();
    activeState = {
      version: parsed.version || 1,
      settings: { ...defaults.settings, ...(parsed.settings || {}) },
      streak: { ...defaults.streak, ...(parsed.streak || {}) },
      progress: parsed.progress && typeof parsed.progress === 'object' ? parsed.progress : {}
    };
    return activeState;
  } catch (err) {
    console.error('Failed to load storage state, resetting to default:', err);
    activeState = getDefaultState();
    saveState(activeState);
    return activeState;
  }
}

export function saveState(state = activeState) {
  try {
    if (!state) return;
    activeState = state;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (err) {
    console.error('Failed to save state to localStorage:', err);
  }
}

function syncDayRollover(state) {
  if (!state || !state.streak) return false;
  const today = getLocalDateString();
  const yesterdayDate = new Date();
  yesterdayDate.setDate(yesterdayDate.getDate() - 1);
  const yesterday = getLocalDateString(yesterdayDate);
  let changed = false;

  if (state.streak.todayDate !== today) {
    if (state.streak.lastGoalMetDate !== today && state.streak.lastGoalMetDate !== yesterday) {
      state.streak.current = 0;
    }
    state.streak.todayStudiedCount = 0;
    state.streak.todayNewCount = 0;
    state.streak.todayDate = today;
    changed = true;
  } else if (
    state.streak.current > 0 &&
    state.streak.lastGoalMetDate !== today &&
    state.streak.lastGoalMetDate !== yesterday
  ) {
    state.streak.current = 0;
    changed = true;
  }

  return changed;
}

export function initStorage() {
  const state = loadState();
  if (syncDayRollover(state)) {
    saveState(state);
  }
  return state;
}

export function getState() {
  if (!activeState) {
    return initStorage();
  }
  if (syncDayRollover(activeState)) {
    saveState(activeState);
  }
  return activeState;
}

export function updateSettings(newSettings) {
  const state = getState();
  state.settings = { ...state.settings, ...newSettings };
  saveState(state);
  window.dispatchEvent(new CustomEvent('german5k:settings-changed', { detail: state.settings }));
  return state.settings;
}

export function recordCardReview(wordId, grade, newBox, intervalDays, isNewWord = false) {
  const state = getState();
  const todayEpoch = getTodayDayEpoch();
  const todayStr = getLocalDateString();
  const nextReviewEpoch = todayEpoch + intervalDays;

  const existing = state.progress[wordId] || [0, 0, 0, 0];
  const prevReps = existing[2] || 0;
  const prevLapses = existing[3] || 0;

  const newReps = grade >= 2 ? prevReps + 1 : prevReps;
  const newLapses = grade === 1 ? prevLapses + 1 : prevLapses;

  state.progress[wordId] = [newBox, nextReviewEpoch, newReps, newLapses];

  // Daily streak & counts
  state.streak.todayStudiedCount = (state.streak.todayStudiedCount || 0) + 1;
  if (isNewWord) {
    state.streak.todayNewCount = (state.streak.todayNewCount || 0) + 1;
  }

  // Activity history
  state.streak.history[todayStr] = (state.streak.history[todayStr] || 0) + 1;

  // Prune history older than 30 days
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - 30);
  const cutoffStr = getLocalDateString(cutoffDate);
  for (const dateKey of Object.keys(state.streak.history)) {
    if (dateKey < cutoffStr) {
      delete state.streak.history[dateKey];
    }
  }

  // Streak goal check
  const goalMet = state.streak.todayStudiedCount >= state.settings.dailyStreakGoal;
  if (goalMet && state.streak.lastGoalMetDate !== todayStr) {
    state.streak.current = (state.streak.current || 0) + 1;
    state.streak.longest = Math.max(state.streak.longest || 0, state.streak.current);
    state.streak.lastGoalMetDate = todayStr;
    window.dispatchEvent(new CustomEvent('german5k:streak-achieved', {
      detail: { currentStreak: state.streak.current }
    }));
  }

  saveState(state);
  return state;
}

export function exportBackup() {
  const state = getState();
  const jsonStr = JSON.stringify(state, null, 2);
  const today = getLocalDateString();
  const filename = `german5k-backup-${today}.json`;

  const blob = new Blob([jsonStr], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  return filename;
}

export function importBackup(jsonString) {
  try {
    const data = JSON.parse(jsonString);
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('Invalid JSON format: Root must be an object.');
    }
    if (!data.version || typeof data.version !== 'number') {
      throw new Error('Invalid backup: Missing version number.');
    }
    if (!data.settings || typeof data.settings !== 'object' || Array.isArray(data.settings)) {
      throw new Error('Invalid backup: Missing settings.');
    }
    if (!data.streak || typeof data.streak !== 'object' || Array.isArray(data.streak)) {
      throw new Error('Invalid backup: Missing streak data.');
    }
    if (!data.progress || typeof data.progress !== 'object' || Array.isArray(data.progress)) {
      throw new Error('Invalid backup: Missing progress data.');
    }

    // Merge and sanitize settings & progress safely with defaults
    const defaults = getDefaultState();
    const rawSettings = { ...defaults.settings, ...data.settings };
    const validDirections = new Set(['de-en', 'en-de', 'mixed']);
    const validThemes = new Set(['dark', 'light']);
    const sanitizedSettings = {
      dailyNewLimit: Math.min(100, Math.max(5, Number(rawSettings.dailyNewLimit) || defaults.settings.dailyNewLimit)),
      dailyStreakGoal: Math.min(100, Math.max(5, Number(rawSettings.dailyStreakGoal) || defaults.settings.dailyStreakGoal)),
      direction: validDirections.has(rawSettings.direction) ? rawSettings.direction : defaults.settings.direction,
      autoAudio: Boolean(rawSettings.autoAudio),
      theme: validThemes.has(rawSettings.theme) ? rawSettings.theme : defaults.settings.theme
    };

    const sanitizedProgress = {};
    for (const [key, val] of Object.entries(data.progress)) {
      if (Array.isArray(val) && val.length >= 2) {
        sanitizedProgress[key] = [
          Math.min(5, Math.max(1, Number(val[0]) || 1)),
          Number(val[1]) || 0,
          Math.max(0, Number(val[2]) || 0),
          Math.max(0, Number(val[3]) || 0)
        ];
      }
    }

    const validatedState = {
      version: data.version,
      settings: sanitizedSettings,
      streak: {
        ...defaults.streak,
        ...data.streak,
        history: data.streak.history && typeof data.streak.history === 'object' && !Array.isArray(data.streak.history)
          ? data.streak.history
          : {}
      },
      progress: sanitizedProgress
    };

    saveState(validatedState);
    initStorage();
    window.dispatchEvent(new CustomEvent('german5k:data-imported'));
    return { success: true };
  } catch (err) {
    console.error('Import error:', err);
    return { success: false, error: err.message || 'Corrupted backup file' };
  }
}

export function resetAllProgress() {
  const state = getState();
  const defaults = getDefaultState();
  state.streak = defaults.streak;
  state.progress = {};
  saveState(state);
  window.dispatchEvent(new CustomEvent('german5k:progress-reset'));
  return state;
}

export function getWordProgress(wordId) {
  const state = getState();
  return state.progress[wordId] || null;
}

export function getMasteryStats(totalWordsCount = 5000) {
  const state = getState();
  const todayEpoch = getTodayDayEpoch();
  let dueCount = 0;
  let learningCount = 0;
  let masteredCount = 0;

  for (const key in state.progress) {
    const item = state.progress[key];
    if (!Array.isArray(item)) continue;
    const box = item[0];
    const nextReview = item[1];

    if (box === 5) {
      masteredCount++;
    } else if (box >= 1 && box <= 4) {
      learningCount++;
    }

    if (nextReview <= todayEpoch) {
      dueCount++;
    }
  }

  const seenCount = Object.keys(state.progress).length;
  const unseenCount = Math.max(0, totalWordsCount - seenCount);

  return {
    dueCount,
    learningCount,
    masteredCount,
    unseenCount,
    seenCount,
    totalWordsCount
  };
}

export function get14DayActivity() {
  const state = getState();
  const days = [];
  const today = new Date();

  for (let i = 13; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const dateStr = getLocalDateString(d);
    const count = state.streak.history[dateStr] || 0;
    const isToday = i === 0;
    const dayLabel = d.toLocaleDateString(undefined, { weekday: 'narrow' });
    days.push({
      dateStr,
      count,
      isToday,
      dayLabel,
      goalMet: count >= state.settings.dailyStreakGoal
    });
  }

  return days;
}
