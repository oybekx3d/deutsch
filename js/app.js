/**
 * German5K — Main Application Controller & View Router
 */

import {
  initStorage,
  getState,
  updateSettings,
  recordCardReview,
  exportBackup,
  importBackup,
  resetAllProgress,
  getMasteryStats,
  get14DayActivity,
  getTodayDayEpoch
} from './storage.js';

import {
  buildDailyQueue,
  buildPracticeQueue,
  buildBonusQueue,
  calculateNextReview,
  getIntervalPreview
} from './srs.js';

import {
  speakWord,
  speakSentence,
  cancelAudio,
  isAudioSupported
} from './audio.js';

// --- State Variables ---
let wordsList = [];
let currentRoute = '#dashboard';

// Study Session State
let sessionQueue = [];
let currentCardIndex = 0;
let isCardFlipped = false;
let isTransitioningCard = false;
let newWordIdsLearned = new Set();
let audioWarningShown = false;
let sessionStats = {
  totalInitial: 0,
  reviewsDone: 0,
  goodOrEasyCount: 0,
  newLearnedCount: 0
};

// Browser View State
let filteredWords = [];
let browserRenderedCount = 0;
const BROWSER_CHUNK_SIZE = 50;
let browserSentinelObserver = null;
let searchDebounceTimer = null;

// --- DOM Element References ---
const elements = {};

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function prefersReducedMotion() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function cacheDOMElements() {
  // Views
  elements.views = {
    dashboard: document.getElementById('view-dashboard'),
    study: document.getElementById('view-study'),
    browser: document.getElementById('view-browser'),
    settings: document.getElementById('view-settings')
  };

  // Nav links & meta
  elements.navLinks = document.querySelectorAll('.nav-link, .bottom-nav-item');
  elements.themeToggle = document.getElementById('btn-theme-toggle');
  elements.metaThemeColor = document.getElementById('meta-theme-color');
  elements.headerStreakCount = document.getElementById('header-streak-count');
  elements.headerStreakPill = document.getElementById('header-streak-pill');

  // Dashboard elements
  elements.dashStreakCount = document.getElementById('dash-streak-count');
  elements.dashLongestStreak = document.getElementById('dash-longest-streak');
  elements.dashStreakFlame = document.getElementById('dash-streak-flame');
  elements.dashGoalText = document.getElementById('dash-goal-text');
  elements.dashGoalBarFill = document.getElementById('dash-goal-bar-fill');
  elements.dashStreakBanner = document.getElementById('dash-streak-banner');
  elements.dashActivityStrip = document.getElementById('dash-activity-strip');

  elements.dashMasteryBar = document.getElementById('dash-mastery-bar');
  elements.dashMasteredPct = document.getElementById('dash-mastered-pct');
  elements.dashLearningPct = document.getElementById('dash-learning-pct');
  elements.dashUnseenPct = document.getElementById('dash-unseen-pct');

  elements.statDueNow = document.getElementById('stat-due-now');
  elements.statNewToday = document.getElementById('stat-new-today');
  elements.statLearning = document.getElementById('stat-learning');
  elements.statMastered = document.getElementById('stat-mastered');

  elements.btnStartSession = document.getElementById('btn-start-session');
  elements.btnQuickPractice = document.getElementById('btn-quick-practice');

  // Study View elements
  elements.studySessionProgress = document.getElementById('study-session-progress');
  elements.studyProgressText = document.getElementById('study-progress-text');
  elements.studyAccuracyBadge = document.getElementById('study-accuracy-badge');
  elements.btnExitSession = document.getElementById('btn-exit-session');

  elements.flashcardScene = document.getElementById('flashcard-scene');
  elements.flashcardInner = document.getElementById('flashcard-inner');
  elements.cardFront = document.getElementById('card-front');
  elements.cardBack = document.getElementById('card-back');
  elements.gradingContainer = document.getElementById('grading-container');

  elements.gradeAgain = document.getElementById('grade-again');
  elements.gradeHard = document.getElementById('grade-hard');
  elements.gradeGood = document.getElementById('grade-good');
  elements.gradeEasy = document.getElementById('grade-easy');

  // Browser View elements
  elements.browserSearchInput = document.getElementById('browser-search-input');
  elements.btnClearSearch = document.getElementById('btn-clear-search');
  elements.filterSrs = document.getElementById('filter-srs');
  elements.filterGender = document.getElementById('filter-gender');
  elements.filterBand = document.getElementById('filter-band');
  elements.browserCountIndicator = document.getElementById('browser-count-indicator');
  elements.wordListContainer = document.getElementById('word-list-container');
  elements.browserSentinel = document.getElementById('browser-sentinel');
  elements.btnLoadMore = document.getElementById('btn-load-more');

  // Settings View elements
  elements.sliderDailyNew = document.getElementById('slider-daily-new');
  elements.valDailyNew = document.getElementById('val-daily-new');
  elements.sliderDailyGoal = document.getElementById('slider-daily-goal');
  elements.valDailyGoal = document.getElementById('val-daily-goal');
  elements.directionBtns = document.querySelectorAll('.direction-option');
  elements.toggleAutoAudio = document.getElementById('toggle-auto-audio');
  elements.toggleTheme = document.getElementById('toggle-theme');

  elements.btnExportBackup = document.getElementById('btn-export-backup');
  elements.inputImportBackup = document.getElementById('input-import-backup');
  elements.btnTriggerImport = document.getElementById('btn-trigger-import');
  elements.btnResetProgress = document.getElementById('btn-reset-progress');

  // Modals & Toast
  elements.modalComplete = document.getElementById('modal-session-complete');
  elements.modalCompleteCards = document.getElementById('summary-cards-reviewed');
  elements.modalCompleteAccuracy = document.getElementById('summary-accuracy');
  elements.modalCompleteNew = document.getElementById('summary-new-words');
  elements.btnFinishSession = document.getElementById('btn-finish-session');
  elements.btnBonusSession = document.getElementById('btn-bonus-session');

  elements.modalReset = document.getElementById('modal-reset-confirm');
  elements.btnConfirmReset = document.getElementById('btn-confirm-reset');
  elements.btnCancelReset = document.getElementById('btn-cancel-reset');

  elements.toastContainer = document.getElementById('toast-container');
}

// --- Toast Notifications ---
export function showToast(message, type = 'info', duration = 3000) {
  if (!elements.toastContainer) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;

  let iconSvg = '';
  if (type === 'streak') {
    iconSvg = '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 23c-4.97 0-9-3.8-9-8.5 0-3.37 2.05-6.57 4.24-8.86a1 1 0 0 1 1.63.48c.36 1.76 1.25 3.33 2.5 4.46.22-1.78.96-3.88 2.25-5.63a1 1 0 0 1 1.76.38c.67 3.23 2.76 5.8 4.62 8.15C20.48 15.34 21 16.92 21 18.5c0 4.7-4.03 8.5-9 8.5z"/></svg>';
  } else if (type === 'success') {
    iconSvg = '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z"/></svg>';
  } else if (type === 'error') {
    iconSvg = '<svg viewBox="0 0 24 24" width="20" height="20"><path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z"/></svg>';
  }

  toast.innerHTML = `${iconSvg}<span>${escapeHtml(message)}</span>`;
  elements.toastContainer.appendChild(toast);

  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transform = 'translateY(12px) scale(0.95)';
    toast.style.transition = 'all 0.2s ease';
    setTimeout(() => {
      if (toast.parentNode) {
        toast.parentNode.removeChild(toast);
      }
    }, 200);
  }, duration);
}

// --- Speech Helper ---
function triggerAudio(speakFn, arg, buttonEl) {
  if (!isAudioSupported()) {
    if (!audioWarningShown) {
      audioWarningShown = true;
      showToast('German voice synthesis is not available in this WebView.', 'info', 3500);
    }
    return;
  }

  document.querySelectorAll('.is-speaking').forEach((el) => el.classList.remove('is-speaking'));
  speakFn(
    arg,
    () => {
      if (buttonEl) buttonEl.classList.add('is-speaking');
    },
    () => {
      if (buttonEl) buttonEl.classList.remove('is-speaking');
    }
  );
}

// --- Theme Management ---
function applyTheme(theme) {
  const safeTheme = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', safeTheme);
  const isDark = safeTheme === 'dark';

  if (elements.metaThemeColor) {
    elements.metaThemeColor.setAttribute('content', isDark ? '#0B0F19' : '#F8FAFC');
  }
  if (elements.toggleTheme) {
    elements.toggleTheme.checked = !isDark;
  }
  if (elements.themeToggle) {
    elements.themeToggle.setAttribute(
      'title',
      isDark ? 'Switch to Light theme' : 'Switch to Dark theme'
    );
    elements.themeToggle.setAttribute(
      'aria-label',
      isDark ? 'Switch to Light theme' : 'Switch to Dark theme'
    );
    elements.themeToggle.innerHTML = isDark
      ? '<svg viewBox="0 0 24 24"><path d="M12 7c-2.76 0-5 2.24-5 5s2.24 5 5 5 5-2.24 5-5-2.24-5-5-5zM2 13h2c.55 0 1-.45 1-1s-.45-1-1-1H2c-.55 0-1 .45-1 1s.45 1 1 1zm18 0h2c.55 0 1-.45 1-1s-.45-1-1-1h-2c-.55 0-1 .45-1 1s.45 1 1 1zM11 2v2c0 .55.45 1 1 1s1-.45 1-1V2c0-.55-.45-1-1-1s-1 .45-1 1zm0 18v2c0 .55.45 1 1 1s1-.45 1-1v-2c0-.55-.45-1-1-1s-1 .45-1 1zM5.99 4.58a.996.996 0 0 0-1.41 0 .996.996 0 0 0 0 1.41l1.06 1.06c.39.39 1.03.39 1.41 0s.39-1.03 0-1.41L5.99 4.58zm12.37 12.37a.996.996 0 0 0-1.41 0 .996.996 0 0 0 0 1.41l1.06 1.06c.39.39 1.03.39 1.41 0a.996.996 0 0 0 0-1.41l-1.06-1.06zm1.06-10.96a.996.996 0 0 0 0-1.41.996.996 0 0 0-1.41 0l-1.06 1.06c-.39.39-.39 1.03 0 1.41s1.03.39 1.41 0l1.06-1.06zM7.05 18.36a.996.996 0 0 0 0-1.41.996.996 0 0 0-1.41 0l-1.06 1.06c-.39.39-.39 1.03 0 1.41s1.03.39 1.41 0l1.06-1.06z"/></svg>'
      : '<svg viewBox="0 0 24 24"><path d="M12 3c-4.97 0-9 4.03-9 9s4.03 9 9 9 9-4.03 9-9c0-.46-.04-.92-.1-1.36-.98 1.37-2.58 2.26-4.4 2.26-2.98 0-5.4-2.42-5.4-5.4 0-1.81.89-3.42 2.26-4.4-.44-.06-.9-.1-1.36-.1z"/></svg>';
  }
}

function toggleTheme() {
  const state = getState();
  const currentTheme = state.settings.theme || 'dark';
  const newTheme = currentTheme === 'dark' ? 'light' : 'dark';
  updateSettings({ theme: newTheme });
  applyTheme(newTheme);
  showToast(`Switched to ${newTheme === 'dark' ? 'Dark' : 'Light'} theme`, 'info', 2000);
}

// --- Router ---
function navigateTo(route) {
  if (!route.startsWith('#')) route = '#' + route;
  if (window.location.hash !== route) {
    window.location.hash = route;
  } else {
    handleRoute();
  }
}

function handleRoute() {
  const validRoutes = new Set(['#dashboard', '#study', '#browser', '#settings']);
  const rawHash = window.location.hash || '#dashboard';
  const targetRoute = validRoutes.has(rawHash) ? rawHash : '#dashboard';

  if (currentRoute === '#study' && targetRoute !== '#study') {
    cancelAudio();
  }
  currentRoute = targetRoute;

  // Update nav links active status
  elements.navLinks.forEach((link) => {
    const target = link.getAttribute('href');
    link.classList.toggle('active', target === currentRoute);
  });

  // Toggle view visibility
  for (const viewKey in elements.views) {
    const viewEl = elements.views[viewKey];
    if (viewEl) {
      viewEl.classList.toggle('active', `#${viewKey}` === currentRoute);
    }
  }

  // View specific setups
  if (currentRoute === '#dashboard') {
    renderDashboard();
  } else if (currentRoute === '#study') {
    if (wordsList.length > 0 && (sessionQueue.length === 0 || currentCardIndex >= sessionQueue.length)) {
      startStudySession('daily', true);
    } else if (sessionQueue.length > 0 && !isCardFlipped) {
      renderCurrentCard();
    }
  } else if (currentRoute === '#browser') {
    filterWords();
  } else if (currentRoute === '#settings') {
    renderSettings();
  }
}

// --- Dashboard View Renderer ---
function renderDashboard() {
  const state = getState();
  const stats = getMasteryStats(wordsList.length || 5000);

  // Streak counters
  const currentStreak = state.streak.current || 0;
  const longestStreak = state.streak.longest || 0;
  if (elements.headerStreakCount) elements.headerStreakCount.textContent = currentStreak;
  if (elements.dashStreakCount) elements.dashStreakCount.textContent = currentStreak;
  if (elements.dashLongestStreak) elements.dashLongestStreak.textContent = `Longest: ${longestStreak} days`;

  const studiedToday = state.streak.todayStudiedCount || 0;
  const goal = state.settings.dailyStreakGoal || 15;
  const goalProgress = Math.min(100, Math.round((studiedToday / goal) * 100));

  if (elements.dashGoalText) {
    elements.dashGoalText.textContent = `${studiedToday} / ${goal} cards`;
  }
  if (elements.dashGoalBarFill) {
    elements.dashGoalBarFill.style.width = `${goalProgress}%`;
  }

  const goalMet = studiedToday >= goal;
  if (elements.headerStreakPill) {
    elements.headerStreakPill.classList.toggle('pulse', goalMet);
  }
  if (elements.dashStreakFlame) {
    elements.dashStreakFlame.classList.toggle('pulse', goalMet);
  }

  if (elements.dashStreakBanner) {
    if (goalMet) {
      elements.dashStreakBanner.className = 'streak-status-banner completed';
      elements.dashStreakBanner.textContent = '★ Daily goal complete! Streak extended for today.';
    } else {
      const remaining = goal - studiedToday;
      elements.dashStreakBanner.className = 'streak-status-banner';
      elements.dashStreakBanner.textContent = `Keep going! ${remaining} more reviews to lock in today's streak.`;
    }
  }

  // 14-Day Activity Strip
  const days = get14DayActivity();
  if (elements.dashActivityStrip) {
    elements.dashActivityStrip.innerHTML = '';
    const maxVal = Math.max(goal, ...days.map(d => d.count), 1);

    days.forEach((day) => {
      const col = document.createElement('div');
      col.className = 'activity-day-col';
      col.tabIndex = 0;
      col.title = `${day.dateStr}: ${day.count} cards`;
      if (day.isToday) col.classList.add('is-today');
      if (day.count > 0) col.classList.add('has-activity');
      if (day.goalMet) col.classList.add('goal-met');

      const heightPercent = Math.max(10, Math.min(100, (day.count / maxVal) * 100));

      col.innerHTML = `
        <div class="activity-tooltip">${escapeHtml(day.dateStr)}: ${day.count} cards</div>
        <div class="activity-bar" style="height: ${heightPercent}%;"></div>
        <div class="activity-day-label">${escapeHtml(day.dayLabel)}</div>
      `;
      elements.dashActivityStrip.appendChild(col);
    });
  }

  // Mastery Bar Proportions
  const totalWords = Math.max(1, stats.totalWordsCount);
  const masteredPct = ((stats.masteredCount / totalWords) * 100).toFixed(1);
  const learningPct = ((stats.learningCount / totalWords) * 100).toFixed(1);
  const unseenPct = Math.max(0, 100 - parseFloat(masteredPct) - parseFloat(learningPct)).toFixed(1);

  if (elements.dashMasteryBar) {
    elements.dashMasteryBar.innerHTML = `
      <div class="mastery-segment mastered" style="width: ${masteredPct}%;" title="Mastered: ${stats.masteredCount}"></div>
      <div class="mastery-segment learning" style="width: ${learningPct}%;" title="Learning: ${stats.learningCount}"></div>
      <div class="mastery-segment unseen" style="width: ${unseenPct}%;" title="Unseen: ${stats.unseenCount}"></div>
    `;
  }
  if (elements.dashMasteredPct) elements.dashMasteredPct.textContent = `${masteredPct}%`;
  if (elements.dashLearningPct) elements.dashLearningPct.textContent = `${learningPct}%`;
  if (elements.dashUnseenPct) elements.dashUnseenPct.textContent = `${unseenPct}%`;

  // 4 Stat Cards
  const remainingNew = Math.max(0, (state.settings.dailyNewLimit || 20) - (state.streak.todayNewCount || 0));
  if (elements.statDueNow) elements.statDueNow.textContent = stats.dueCount;
  if (elements.statNewToday) elements.statNewToday.textContent = remainingNew;
  if (elements.statLearning) elements.statLearning.textContent = stats.learningCount;
  if (elements.statMastered) elements.statMastered.textContent = stats.masteredCount;

  // Start CTA Button
  if (elements.btnStartSession) {
    elements.btnStartSession.innerHTML = `
      <svg viewBox="0 0 24 24" width="22" height="22"><path d="M8 5v14l11-7z"/></svg>
      <span>Start Today's Session (Due: ${stats.dueCount} • New: ${remainingNew})</span>
    `;
  }
}

// --- Study Session Engine ---
function startStudySession(mode = 'daily', skipNavigate = false) {
  if (wordsList.length === 0) {
    showToast('Vocabulary data failed to load. Please refresh.', 'error');
    if (currentRoute !== '#dashboard') navigateTo('#dashboard');
    return;
  }

  const state = getState();
  let activeMode = mode;

  if (activeMode === 'daily') {
    const queueData = buildDailyQueue(wordsList, state);
    sessionQueue = queueData.queue;
  } else if (activeMode === 'practice') {
    sessionQueue = buildPracticeQueue(wordsList, state, 15);
  } else if (activeMode === 'bonus') {
    sessionQueue = buildBonusQueue(wordsList, state, 10);
  }

  if (sessionQueue.length === 0) {
    showToast('No cards due! Starting Quick Practice session instead.', 'info', 2500);
    activeMode = 'practice';
    sessionQueue = buildPracticeQueue(wordsList, state, 15);
  }

  currentCardIndex = 0;
  isCardFlipped = false;
  isTransitioningCard = false;
  newWordIdsLearned = new Set();
  sessionStats = {
    totalInitial: sessionQueue.length,
    reviewsDone: 0,
    goodOrEasyCount: 0,
    newLearnedCount: 0
  };

  if (elements.flashcardScene) {
    elements.flashcardScene.classList.remove('card-exit-left', 'card-enter-right');
  }
  if (elements.modalComplete) {
    elements.modalComplete.classList.remove('active');
  }

  if (!skipNavigate && window.location.hash !== '#study') {
    navigateTo('#study');
  }
  renderCurrentCard();
}

function renderCurrentCard() {
  if (currentCardIndex >= sessionQueue.length) {
    finishSession();
    return;
  }

  const currentItem = sessionQueue[currentCardIndex];
  const word = currentItem.word;
  const state = getState();
  const direction = state.settings.direction || 'de-en';

  isCardFlipped = false;
  isTransitioningCard = false;

  // Reset flip state instantly without spinning backward from 180deg -> 0deg
  elements.flashcardInner.classList.add('no-transition');
  elements.flashcardInner.classList.remove('is-flipped');
  void elements.flashcardInner.offsetWidth;
  elements.flashcardInner.classList.remove('no-transition');

  elements.gradingContainer.classList.remove('visible');
  if (elements.flashcardScene) {
    elements.flashcardScene.setAttribute('aria-label', 'Flashcard front — tap or press Space to reveal answer');
  }

  // Update Session Top Header
  const progressRatio = Math.min(100, Math.round((currentCardIndex / Math.max(1, sessionQueue.length)) * 100));
  if (elements.studySessionProgress) {
    elements.studySessionProgress.style.width = `${progressRatio}%`;
  }
  if (elements.studyProgressText) {
    elements.studyProgressText.textContent = `Card ${currentCardIndex + 1} of ${sessionQueue.length}`;
  }

  const accuracy = sessionStats.reviewsDone > 0
    ? Math.round((sessionStats.goodOrEasyCount / sessionStats.reviewsDone) * 100)
    : 100;
  if (elements.studyAccuracyBadge) {
    elements.studyAccuracyBadge.textContent = `${accuracy}% Acc`;
  }

  // Determine direction for this card
  let isGermanFront = true;
  if (direction === 'en-de') {
    isGermanFront = false;
  } else if (direction === 'mixed') {
    isGermanFront = word.id % 2 === 0;
  }

  // Gender styling
  const validGenders = new Set(['der', 'die', 'das']);
  const gender = validGenders.has(word.article) ? word.article : 'other';
  elements.flashcardInner.setAttribute('data-gender', gender);

  const posClass = `pos-badge gender-${gender}`;
  const safeDe = escapeHtml(word.de);
  const safeEn = escapeHtml(word.en);
  const safePos = escapeHtml(word.pos);
  const safeArticle = escapeHtml(word.article);
  const safePlural = escapeHtml(word.plural);
  const safeExDe = escapeHtml(word.exDe);
  const safeExEn = escapeHtml(word.exEn);

  const articleHtml = word.article ? `<span class="article-badge ${safeArticle}">${safeArticle}</span>` : '';
  const pluralHtml = word.plural ? `<span class="card-plural">pl. ${safePlural}</span>` : '';

  // Render Front Face
  if (isGermanFront) {
    elements.cardFront.innerHTML = `
      <div class="card-top-bar">
        <span class="rank-badge">#${word.id} / 5000</span>
        <span class="${posClass}">${safePos}</span>
      </div>
      <div class="card-center-block">
        ${articleHtml}
        <h2 class="card-headword">${safeDe}</h2>
        <button type="button" class="audio-btn-circle" id="btn-front-audio" title="Listen to German pronunciation (Shortcut: R)" aria-label="Pronounce ${safeDe}">
          <svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>
        </button>
      </div>
      <div class="card-prompt-footer">
        <svg viewBox="0 0 24 24"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>
        <span>Tap card or press [Space] to reveal answer</span>
      </div>
    `;
  } else {
    // English Prompt Front Face
    elements.cardFront.innerHTML = `
      <div class="card-top-bar">
        <span class="rank-badge">#${word.id} / 5000</span>
        <span class="${posClass}">${safePos}</span>
      </div>
      <div class="card-center-block">
        <span class="card-plural">Translate to German:</span>
        <h2 class="card-headword">${safeEn}</h2>
      </div>
      <div class="card-prompt-footer">
        <svg viewBox="0 0 24 24"><path d="M12 4V1L8 5l4 4V6c3.31 0 6 2.69 6 6 0 1.01-.25 1.97-.7 2.8l1.46 1.46C19.54 15.03 20 13.57 20 12c0-4.42-3.58-8-8-8zm0 14c-3.31 0-6-2.69-6-6 0-1.01.25-1.97.7-2.8L5.24 7.74C4.46 8.97 4 10.43 4 12c0 4.42 3.58 8 8 8v3l4-4-4-4v3z"/></svg>
        <span>Tap card or press [Space] to reveal German word</span>
      </div>
    `;
  }

  // Render Back Face
  const exampleDeHtml = word.exDe ? `
    <div class="card-example-block">
      <div class="example-de-row">
        <span class="example-de">${safeExDe}</span>
        <button type="button" class="example-speaker-btn" id="btn-example-audio" title="Listen to example sentence" aria-label="Pronounce example sentence">
          <svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/></svg>
        </button>
      </div>
      <span class="example-en">${safeExEn}</span>
    </div>
  ` : '';

  elements.cardBack.innerHTML = `
    <div class="card-top-bar">
      <span class="rank-badge">#${word.id} / 5000</span>
      <span class="${posClass}">${safePos}</span>
    </div>
    <div class="card-center-block">
      <div class="word-row-head">
        ${articleHtml}
        <h2 class="card-headword">${safeDe}</h2>
      </div>
      ${pluralHtml}
      <div class="card-english-sub">${safeEn}</div>
      <button type="button" class="audio-btn-circle" id="btn-back-audio" title="Repeat pronunciation (Shortcut: R)" aria-label="Repeat pronunciation of ${safeDe}">
        <svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"/></svg>
      </button>
    </div>
    ${exampleDeHtml}
    <div class="card-prompt-footer">
      <span>Select recall quality (1–4) below</span>
    </div>
  `;

  // Update SRS grading intervals preview
  const intervals = getIntervalPreview(currentItem.currentBox || 0);
  const intervalEls = {
    again: elements.gradeAgain.querySelector('.grade-interval'),
    hard: elements.gradeHard.querySelector('.grade-interval'),
    good: elements.gradeGood.querySelector('.grade-interval'),
    easy: elements.gradeEasy.querySelector('.grade-interval')
  };
  if (intervalEls.again) intervalEls.again.textContent = intervals.again;
  if (intervalEls.hard) intervalEls.hard.textContent = intervals.hard;
  if (intervalEls.good) intervalEls.good.textContent = intervals.good;
  if (intervalEls.easy) intervalEls.easy.textContent = intervals.easy;

  // Audio button handlers
  const frontAudioBtn = document.getElementById('btn-front-audio');
  if (frontAudioBtn) {
    frontAudioBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerAudio(speakWord, word, frontAudioBtn);
    });
  }

  const backAudioBtn = document.getElementById('btn-back-audio');
  if (backAudioBtn) {
    backAudioBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerAudio(speakWord, word, backAudioBtn);
    });
  }

  const exampleAudioBtn = document.getElementById('btn-example-audio');
  if (exampleAudioBtn) {
    exampleAudioBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerAudio(speakSentence, word.exDe, exampleAudioBtn);
    });
  }
}

function flipCard() {
  if (isCardFlipped || isTransitioningCard) return;
  if (sessionQueue.length === 0 || currentCardIndex >= sessionQueue.length) return;

  isCardFlipped = true;
  elements.flashcardInner.classList.add('is-flipped');
  elements.gradingContainer.classList.add('visible');
  if (elements.flashcardScene) {
    elements.flashcardScene.setAttribute('aria-label', 'Flashcard answer revealed — select recall quality below');
  }

  // Auto-audio on flip if enabled (silent if TTS unavailable)
  const state = getState();
  if (state.settings.autoAudio) {
    const currentItem = sessionQueue[currentCardIndex];
    if (currentItem && isAudioSupported()) {
      const backAudioBtn = document.getElementById('btn-back-audio');
      speakWord(
        currentItem.word,
        () => { if (backAudioBtn) backAudioBtn.classList.add('is-speaking'); },
        () => { if (backAudioBtn) backAudioBtn.classList.remove('is-speaking'); }
      );
    }
  }
}

function gradeCard(grade) {
  if (isTransitioningCard) return;
  if (!isCardFlipped) {
    flipCard();
    return;
  }

  const currentItem = sessionQueue[currentCardIndex];
  if (!currentItem) return;

  isTransitioningCard = true;
  cancelAudio();

  const { newBox, intervalDays, queueAction } = calculateNextReview(currentItem.currentBox, grade);

  // Update storage & streak
  recordCardReview(currentItem.word.id, grade, newBox, intervalDays, currentItem.isNew);

  // Update session stats
  sessionStats.reviewsDone++;
  if (grade >= 3) {
    sessionStats.goodOrEasyCount++;
  }
  const introducedAsNew = currentItem.wasNew ?? currentItem.isNew;
  if (introducedAsNew && grade >= 2) {
    newWordIdsLearned.add(currentItem.word.id);
    sessionStats.newLearnedCount = newWordIdsLearned.size;
  }

  // Handle Again (<10m) re-insertion
  if (queueAction === 'reinsert') {
    const targetIdx = Math.min(sessionQueue.length, currentCardIndex + 4);
    sessionQueue.splice(targetIdx, 0, {
      ...currentItem,
      currentBox: 1,
      isNew: false,
      wasNew: introducedAsNew
    });
  }

  // Advance immediately when reduced motion is preferred, otherwise slide out outer scene
  const reduced = prefersReducedMotion();
  if (reduced) {
    currentCardIndex++;
    if (currentCardIndex < sessionQueue.length) {
      renderCurrentCard();
    } else {
      finishSession();
    }
    return;
  }

  elements.flashcardScene.classList.add('card-exit-left');
  setTimeout(() => {
    elements.flashcardScene.classList.remove('card-exit-left');
    currentCardIndex++;
    if (currentCardIndex < sessionQueue.length) {
      renderCurrentCard();
      elements.flashcardScene.classList.add('card-enter-right');
      setTimeout(() => {
        elements.flashcardScene.classList.remove('card-enter-right');
      }, 240);
    } else {
      finishSession();
    }
  }, 160);
}

function finishSession() {
  isTransitioningCard = false;
  if (elements.studySessionProgress) {
    elements.studySessionProgress.style.width = '100%';
  }

  const accuracy = sessionStats.reviewsDone > 0
    ? Math.round((sessionStats.goodOrEasyCount / sessionStats.reviewsDone) * 100)
    : 100;

  if (elements.modalCompleteCards) {
    elements.modalCompleteCards.textContent = sessionStats.reviewsDone;
  }
  if (elements.modalCompleteAccuracy) {
    elements.modalCompleteAccuracy.textContent = `${accuracy}%`;
  }
  if (elements.modalCompleteNew) {
    elements.modalCompleteNew.textContent = sessionStats.newLearnedCount;
  }

  elements.modalComplete.classList.add('active');
}

// --- 5,000-Word Browser Engine ---
function normalizeGerman(text = '') {
  return String(text)
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function updateClearSearchVisibility() {
  if (!elements.btnClearSearch || !elements.browserSearchInput) return;
  const hasValue = elements.browserSearchInput.value.trim().length > 0;
  elements.btnClearSearch.classList.toggle('hidden', !hasValue);
}

function filterWords() {
  const query = elements.browserSearchInput.value.trim();
  const normalizedQuery = normalizeGerman(query);
  const srsFilter = elements.filterSrs.value;
  const genderFilter = elements.filterGender.value;
  const bandFilter = elements.filterBand.value;

  updateClearSearchVisibility();

  const state = getState();
  const today = getTodayDayEpoch();

  filteredWords = wordsList.filter((word) => {
    // 1. Text Search (matches article + German headword, plural, or English)
    if (query) {
      const fullDe = word.article ? `${word.article} ${word.de}` : word.de;
      const matchDe = normalizeGerman(fullDe).includes(normalizedQuery);
      const matchPlural = word.plural ? normalizeGerman(word.plural).includes(normalizedQuery) : false;
      const matchEn = normalizeGerman(word.en).includes(normalizedQuery);
      if (!matchDe && !matchPlural && !matchEn) return false;
    }

    // 2. SRS Status Filter
    const progress = state.progress[word.id];
    const isValidProgress = Array.isArray(progress);
    if (srsFilter === 'due') {
      if (!isValidProgress || progress[1] > today) return false;
    } else if (srsFilter === 'learning') {
      if (!isValidProgress || progress[0] < 1 || progress[0] > 4) return false;
    } else if (srsFilter === 'mastered') {
      if (!isValidProgress || progress[0] !== 5) return false;
    } else if (srsFilter === 'unseen') {
      if (isValidProgress) return false;
    }

    // 3. Gender / POS Filter
    if (genderFilter === 'der' && word.article !== 'der') return false;
    if (genderFilter === 'die' && word.article !== 'die') return false;
    if (genderFilter === 'das' && word.article !== 'das') return false;
    if (genderFilter === 'other' && word.article) return false;

    // 4. Frequency Band Filter
    if (bandFilter !== 'all') {
      const [minStr, maxStr] = bandFilter.split('-');
      const min = parseInt(minStr, 10);
      const max = parseInt(maxStr, 10);
      if (word.id < min || word.id > max) return false;
    }

    return true;
  });

  renderBrowserList(true);
}

function resetBrowserFilters() {
  if (elements.browserSearchInput) elements.browserSearchInput.value = '';
  if (elements.filterSrs) elements.filterSrs.value = 'all';
  if (elements.filterGender) elements.filterGender.value = 'all';
  if (elements.filterBand) elements.filterBand.value = 'all';
  filterWords();
}

function renderBrowserList(reset = false) {
  if (reset) {
    browserRenderedCount = 0;
    elements.wordListContainer.innerHTML = '';
  }

  if (filteredWords.length === 0 && reset) {
    elements.wordListContainer.innerHTML = `
      <div class="browser-empty-state">
        <p class="browser-empty-title">No matching words found</p>
        <p class="browser-empty-sub">Try clearing your search query or adjusting the status, gender, or rank filters.</p>
        <button type="button" class="btn-secondary" id="btn-reset-browser-filters">Reset Filters</button>
      </div>
    `;
    const resetBtn = document.getElementById('btn-reset-browser-filters');
    if (resetBtn) {
      resetBtn.addEventListener('click', resetBrowserFilters);
    }
    if (elements.browserCountIndicator) {
      elements.browserCountIndicator.textContent = 'Showing 0 of 0 matching words';
    }
    if (elements.btnLoadMore) {
      elements.btnLoadMore.style.display = 'none';
    }
    return;
  }

  const start = browserRenderedCount;
  const end = Math.min(filteredWords.length, start + BROWSER_CHUNK_SIZE);
  const chunk = filteredWords.slice(start, end);

  const state = getState();
  const fragment = document.createDocumentFragment();

  chunk.forEach((word) => {
    const row = document.createElement('div');
    row.className = 'word-row';

    const progress = state.progress[word.id];
    let boxBadgeHtml = '<span class="box-badge new">New</span>';
    let srsDetailText = 'Not yet studied';
    if (Array.isArray(progress)) {
      const box = progress[0];
      const reps = progress[2] || 0;
      const lapses = progress[3] || 0;
      srsDetailText = `Box ${box} • ${reps} reps • ${lapses} lapses`;
      if (box === 5) {
        boxBadgeHtml = '<span class="box-badge mastered">Box 5 (Mastered)</span>';
      } else {
        boxBadgeHtml = `<span class="box-badge learning">Box ${box}</span>`;
      }
    }

    const safeArticle = escapeHtml(word.article);
    const safeDe = escapeHtml(word.de);
    const safePlural = escapeHtml(word.plural);
    const safeEn = escapeHtml(word.en);
    const safePos = escapeHtml(word.pos);
    const safeExDe = escapeHtml(word.exDe);
    const safeExEn = escapeHtml(word.exEn);

    const articleHtml = word.article ? `<span class="word-row-article ${safeArticle}">${safeArticle}</span>` : '';
    const pluralHtml = word.plural ? `<span class="word-row-plural">pl. ${safePlural}</span>` : '';
    const validGenders = new Set(['der', 'die', 'das']);
    const genderClass = validGenders.has(word.article) ? word.article : 'other';

    const detailsHtml = `
      <div class="word-row-details">
        ${word.exDe ? `
          <div class="word-row-example">
            <div class="example-de-row">
              <span class="example-de">${safeExDe}</span>
              <button type="button" class="example-speaker-btn row-example-audio-btn" title="Listen to example sentence" aria-label="Listen to example sentence">
                <svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/></svg>
              </button>
            </div>
            <span class="example-en">${safeExEn}</span>
          </div>
        ` : ''}
        <div class="word-row-meta">
          <span class="pos-badge gender-${genderClass}">${safePos}</span>
          <span class="word-row-srs-meta">${srsDetailText}</span>
        </div>
      </div>
    `;

    row.innerHTML = `
      <div class="word-row-main">
        <div class="word-row-left">
          <span class="word-row-rank">#${word.id}</span>
          <div class="word-row-content">
            <div class="word-row-head">
              ${articleHtml}
              <span class="word-row-term">${safeDe}</span>
              ${pluralHtml}
            </div>
            <span class="word-row-en">${safeEn}</span>
          </div>
        </div>
        <div class="word-row-right">
          ${boxBadgeHtml}
          <button type="button" class="audio-btn-row" data-id="${word.id}" title="Pronounce ${safeDe}" aria-label="Pronounce ${safeDe}">
            <svg viewBox="0 0 24 24"><path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02z"/></svg>
          </button>
        </div>
      </div>
      ${detailsHtml}
    `;

    // Toggle expanded details on row click
    row.addEventListener('click', () => {
      row.classList.toggle('expanded');
    });

    // Audio click handler
    const audioBtn = row.querySelector('.audio-btn-row');
    audioBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      triggerAudio(speakWord, word, audioBtn);
    });

    const exAudioBtn = row.querySelector('.row-example-audio-btn');
    if (exAudioBtn) {
      exAudioBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        triggerAudio(speakSentence, word.exDe, exAudioBtn);
      });
    }

    fragment.appendChild(row);
  });

  elements.wordListContainer.appendChild(fragment);
  browserRenderedCount = end;

  // Update count indicator
  if (elements.browserCountIndicator) {
    elements.browserCountIndicator.textContent = `Showing ${browserRenderedCount} of ${filteredWords.length} words`;
  }

  // Toggle "Load More" button visibility
  if (elements.btnLoadMore) {
    elements.btnLoadMore.style.display = browserRenderedCount < filteredWords.length ? 'block' : 'none';
  }
}

// Setup Sentinel Intersection Observer for infinite scrolling
function setupBrowserObserver() {
  if (!elements.browserSentinel || typeof IntersectionObserver === 'undefined') return;

  if (browserSentinelObserver) {
    browserSentinelObserver.disconnect();
  }

  browserSentinelObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting && browserRenderedCount < filteredWords.length) {
          renderBrowserList(false);
        }
      });
    },
    { rootMargin: '200px' }
  );

  browserSentinelObserver.observe(elements.browserSentinel);
}

// --- Settings View Controller ---
function renderSettings() {
  const state = getState();
  const { dailyNewLimit, dailyStreakGoal, direction, autoAudio, theme } = state.settings;

  if (elements.sliderDailyNew) elements.sliderDailyNew.value = dailyNewLimit;
  if (elements.valDailyNew) elements.valDailyNew.textContent = dailyNewLimit;

  if (elements.sliderDailyGoal) elements.sliderDailyGoal.value = dailyStreakGoal;
  if (elements.valDailyGoal) elements.valDailyGoal.textContent = dailyStreakGoal;

  elements.directionBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.direction === direction);
  });

  if (elements.toggleAutoAudio) elements.toggleAutoAudio.checked = autoAudio;
  if (elements.toggleTheme) elements.toggleTheme.checked = theme === 'light';
}

// --- Event Listeners Setup ---
function setupEventListeners() {
  // Navigation
  window.addEventListener('hashchange', handleRoute);

  elements.navLinks.forEach((link) => {
    link.addEventListener('click', (e) => {
      e.preventDefault();
      const href = link.getAttribute('href');
      navigateTo(href);
    });
  });

  // Theme toggle
  if (elements.themeToggle) {
    elements.themeToggle.addEventListener('click', toggleTheme);
  }

  // Dashboard CTAs
  if (elements.btnStartSession) {
    elements.btnStartSession.addEventListener('click', () => startStudySession('daily'));
  }
  if (elements.btnQuickPractice) {
    elements.btnQuickPractice.addEventListener('click', () => startStudySession('practice'));
  }

  // Study View Card & Buttons
  if (elements.flashcardScene) {
    elements.flashcardScene.addEventListener('click', flipCard);
    elements.flashcardScene.addEventListener('keydown', (e) => {
      if (e.target !== elements.flashcardScene) return;
      if (e.code === 'Space' || e.key === 'Enter') {
        e.preventDefault();
        flipCard();
      }
    });
  }

  if (elements.btnExitSession) {
    elements.btnExitSession.addEventListener('click', () => {
      cancelAudio();
      navigateTo('#dashboard');
    });
  }

  // SRS Grading Buttons
  if (elements.gradeAgain) {
    elements.gradeAgain.addEventListener('click', (e) => {
      e.stopPropagation();
      gradeCard(1);
    });
  }
  if (elements.gradeHard) {
    elements.gradeHard.addEventListener('click', (e) => {
      e.stopPropagation();
      gradeCard(2);
    });
  }
  if (elements.gradeGood) {
    elements.gradeGood.addEventListener('click', (e) => {
      e.stopPropagation();
      gradeCard(3);
    });
  }
  if (elements.gradeEasy) {
    elements.gradeEasy.addEventListener('click', (e) => {
      e.stopPropagation();
      gradeCard(4);
    });
  }

  // Keyboard Shortcuts
  window.addEventListener('keydown', (e) => {
    const isCompleteModal = elements.modalComplete.classList.contains('active');
    const isResetModal = elements.modalReset.classList.contains('active');
    if (isCompleteModal || isResetModal) {
      if (e.key === 'Escape') {
        elements.modalReset.classList.remove('active');
        if (isCompleteModal) {
          elements.modalComplete.classList.remove('active');
          navigateTo('#dashboard');
        }
      }
      return;
    }

    if (currentRoute !== '#study') return;

    const isInteractiveTarget = e.target &&
      typeof e.target.closest === 'function' &&
      e.target !== elements.flashcardScene &&
      Boolean(e.target.closest('button, a, input, select, textarea'));

    if (e.code === 'Space' || e.key === 'Enter') {
      if (isInteractiveTarget) return;
      e.preventDefault();
      if (!isCardFlipped) {
        flipCard();
      }
    } else if (e.key === '1') {
      e.preventDefault();
      gradeCard(1);
    } else if (e.key === '2') {
      e.preventDefault();
      gradeCard(2);
    } else if (e.key === '3') {
      e.preventDefault();
      gradeCard(3);
    } else if (e.key === '4') {
      e.preventDefault();
      gradeCard(4);
    } else if (e.key === 'r' || e.key === 'R') {
      e.preventDefault();
      const currentItem = sessionQueue[currentCardIndex];
      if (currentItem) {
        const activeBtn = isCardFlipped
          ? document.getElementById('btn-back-audio')
          : document.getElementById('btn-front-audio');
        triggerAudio(speakWord, currentItem.word, activeBtn);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancelAudio();
      navigateTo('#dashboard');
    }
  });

  // Browser Search & Filters
  if (elements.browserSearchInput) {
    elements.browserSearchInput.addEventListener('input', () => {
      updateClearSearchVisibility();
      clearTimeout(searchDebounceTimer);
      searchDebounceTimer = setTimeout(filterWords, 150);
    });
  }

  if (elements.btnClearSearch) {
    elements.btnClearSearch.addEventListener('click', () => {
      elements.browserSearchInput.value = '';
      filterWords();
      elements.browserSearchInput.focus();
    });
  }

  if (elements.filterSrs) elements.filterSrs.addEventListener('change', filterWords);
  if (elements.filterGender) elements.filterGender.addEventListener('change', filterWords);
  if (elements.filterBand) elements.filterBand.addEventListener('change', filterWords);

  if (elements.btnLoadMore) {
    elements.btnLoadMore.addEventListener('click', () => renderBrowserList(false));
  }

  // Settings Controls
  if (elements.sliderDailyNew) {
    elements.sliderDailyNew.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      elements.valDailyNew.textContent = val;
      updateSettings({ dailyNewLimit: val });
    });
  }

  if (elements.sliderDailyGoal) {
    elements.sliderDailyGoal.addEventListener('input', (e) => {
      const val = parseInt(e.target.value, 10);
      elements.valDailyGoal.textContent = val;
      updateSettings({ dailyStreakGoal: val });
    });
  }

  elements.directionBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      const dir = btn.dataset.direction;
      elements.directionBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      updateSettings({ direction: dir });
      showToast(`Study direction set to ${btn.textContent.trim()}`, 'info', 2000);
    });
  });

  if (elements.toggleAutoAudio) {
    elements.toggleAutoAudio.addEventListener('change', (e) => {
      updateSettings({ autoAudio: e.target.checked });
    });
  }

  if (elements.toggleTheme) {
    elements.toggleTheme.addEventListener('change', (e) => {
      const newTheme = e.target.checked ? 'light' : 'dark';
      updateSettings({ theme: newTheme });
      applyTheme(newTheme);
    });
  }

  // Backup & Restore
  if (elements.btnExportBackup) {
    elements.btnExportBackup.addEventListener('click', () => {
      const filename = exportBackup();
      showToast(`Exported backup: ${filename}`, 'success');
    });
  }

  if (elements.btnTriggerImport) {
    elements.btnTriggerImport.addEventListener('click', () => {
      elements.inputImportBackup.click();
    });
  }

  if (elements.inputImportBackup) {
    elements.inputImportBackup.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (event) => {
        const result = importBackup(event.target.result);
        if (result.success) {
          applyTheme(getState().settings.theme || 'dark');
          showToast('Progress and settings imported successfully!', 'success');
          renderDashboard();
          renderSettings();
          filterWords();
        } else {
          showToast(`Import failed: ${result.error}`, 'error', 4000);
        }
      };
      reader.readAsText(file);
      e.target.value = ''; // Reset file input
    });
  }

  // Reset Progress Flow
  if (elements.btnResetProgress) {
    elements.btnResetProgress.addEventListener('click', () => {
      elements.modalReset.classList.add('active');
    });
  }

  if (elements.btnCancelReset) {
    elements.btnCancelReset.addEventListener('click', () => {
      elements.modalReset.classList.remove('active');
    });
  }

  if (elements.modalReset) {
    elements.modalReset.addEventListener('click', (e) => {
      if (e.target === elements.modalReset) {
        elements.modalReset.classList.remove('active');
      }
    });
  }

  if (elements.btnConfirmReset) {
    elements.btnConfirmReset.addEventListener('click', () => {
      resetAllProgress();
      sessionQueue = [];
      currentCardIndex = 0;
      elements.modalReset.classList.remove('active');
      showToast('All learning progress has been reset.', 'info');
      renderDashboard();
      filterWords();
    });
  }

  // Session Complete Modal Actions
  if (elements.btnFinishSession) {
    elements.btnFinishSession.addEventListener('click', () => {
      elements.modalComplete.classList.remove('active');
      navigateTo('#dashboard');
    });
  }

  if (elements.btnBonusSession) {
    elements.btnBonusSession.addEventListener('click', () => {
      elements.modalComplete.classList.remove('active');
      startStudySession('bonus');
    });
  }

  if (elements.modalComplete) {
    elements.modalComplete.addEventListener('click', (e) => {
      if (e.target === elements.modalComplete) {
        elements.modalComplete.classList.remove('active');
        navigateTo('#dashboard');
      }
    });
  }

  // Streak Achieved Event
  window.addEventListener('german5k:streak-achieved', (e) => {
    const streak = e.detail?.currentStreak || 1;
    showToast(`🔥 Streak Extended! ${streak} Day Streak Achieved!`, 'streak', 4000);
    if (currentRoute === '#dashboard') {
      renderDashboard();
    }
  });
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const doRegister = () => {
    navigator.serviceWorker.register('./sw.js').then(
      (reg) => console.log('German5K ServiceWorker registered:', reg.scope),
      (err) => console.warn('German5K ServiceWorker registration failed:', err)
    );
  };
  if (document.readyState === 'complete') {
    doRegister();
  } else {
    window.addEventListener('load', doRegister);
  }
}

// --- App Initialization ---
async function initApp() {
  cacheDOMElements();

  // Initialize storage & theme
  const state = initStorage();
  applyTheme(state.settings.theme || 'dark');

  registerServiceWorker();

  // Fetch words dataset once
  try {
    const res = await fetch('./data/words.json');
    if (!res.ok) throw new Error(`HTTP error ${res.status}`);
    wordsList = await res.json();
    filteredWords = [...wordsList];
  } catch (err) {
    console.error('Failed to load words.json:', err);
    showToast('Failed to load vocabulary data. Check console.', 'error');
  }

  setupEventListeners();
  setupBrowserObserver();

  // Initial routing
  handleRoute();
}

// Run startup
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
