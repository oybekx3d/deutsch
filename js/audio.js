/**
 * German5K - Web Speech API (de-DE) Pronunciation Engine
 */

let cachedVoice = null;
let endFallbackTimer = null;

function loadGermanVoice() {
  if (typeof window === 'undefined' || !window.speechSynthesis) {
    return null;
  }

  try {
    const voices = window.speechSynthesis.getVoices() || [];
    if (voices.length === 0) {
      return null;
    }

    // 1. Filter German voices
    const deVoices = voices.filter(v => v.lang && v.lang.toLowerCase().startsWith('de'));
    if (deVoices.length === 0) {
      return null;
    }

    // 2. High-quality priority match
    const preferredRegex = /Google Deutsch|Anna|Helena|Martin|Petra|Natural|Yannick|Hedda/i;
    const highQuality = deVoices.find(v => preferredRegex.test(v.name));
    if (highQuality) {
      cachedVoice = highQuality;
      return cachedVoice;
    }

    // 3. Exact de-DE match
    const deDeVoice = deVoices.find(v => v.lang.toLowerCase() === 'de-de');
    if (deDeVoice) {
      cachedVoice = deDeVoice;
      return cachedVoice;
    }

    // 4. Any German voice
    cachedVoice = deVoices[0];
    return cachedVoice;
  } catch {
    return null;
  }
}

// Listen for async voice loading
if (typeof window !== 'undefined' && window.speechSynthesis) {
  loadGermanVoice();
  if (typeof window.speechSynthesis.addEventListener === 'function') {
    window.speechSynthesis.addEventListener('voiceschanged', loadGermanVoice);
  } else if (window.speechSynthesis.onvoiceschanged !== undefined) {
    window.speechSynthesis.onvoiceschanged = loadGermanVoice;
  }
}

/**
 * Checks if speech synthesis is available
 */
export function isAudioSupported() {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.speechSynthesis?.speak === 'function' &&
    typeof SpeechSynthesisUtterance !== 'undefined'
  );
}

/**
 * Pronounces a German word with its article (if noun)
 * @param {Object} wordItem WordItem object { de, article, ... }
 * @param {Function} onStart Optional callback
 * @param {Function} onEnd Optional callback
 */
export function speakWord(wordItem, onStart, onEnd) {
  if (!isAudioSupported() || !wordItem?.de) return false;

  const text = wordItem.article ? `${wordItem.article} ${wordItem.de}` : wordItem.de;
  return speakText(text, onStart, onEnd);
}

/**
 * Pronounces a German sentence or phrase
 * @param {string} text Text to pronounce
 * @param {Function} onStart Optional callback
 * @param {Function} onEnd Optional callback
 */
export function speakSentence(text, onStart, onEnd) {
  if (!isAudioSupported() || !text) return false;
  return speakText(text, onStart, onEnd);
}

/**
 * Speaks arbitrary German text with rate 0.95
 */
export function speakText(text, onStart, onEnd) {
  if (!isAudioSupported() || !text) return false;

  try {
    clearTimeout(endFallbackTimer);
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'de-DE';
    utterance.rate = 0.95;

    const voice = cachedVoice || loadGermanVoice();
    if (voice) {
      utterance.voice = voice;
    }

    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(endFallbackTimer);
      if (typeof onEnd === 'function') onEnd();
    };

    if (typeof onStart === 'function') {
      utterance.onstart = onStart;
    }
    utterance.onend = finish;
    utterance.onerror = finish;

    window.speechSynthesis.speak(utterance);
    if (typeof onStart === 'function') {
      // Android WebView sometimes skips onstart; trigger visually immediately if needed
      onStart();
    }
    endFallbackTimer = setTimeout(finish, Math.max(2000, text.length * 140));
    return true;
  } catch (err) {
    console.warn('Speech synthesis failed:', err);
    if (typeof onEnd === 'function') onEnd();
    return false;
  }
}

/**
 * Cancels any active speech
 */
export function cancelAudio() {
  clearTimeout(endFallbackTimer);
  if (isAudioSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Ignore WebView speechSynthesis cancel error
    }
  }
}
