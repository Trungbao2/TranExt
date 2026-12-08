const GOOGLE_TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single';
const GOOGLE_DICT_TRANSLATE_URL = 'https://clients5.google.com/translate_a/t';
const MYMEMORY_TRANSLATE_URL = 'https://api.mymemory.translated.net/get';
const MYMEMORY_WARNING_PREFIX = 'MYMEMORY WARNING';
const HTTP_STATUS_OK = 200;
const MAX_CACHE_SIZE = 200;

const translationCache = new Map();

/**
 * Tạo khóa cache chuẩn hóa theo văn bản và ngôn ngữ đích.
 * @param {string} text - Văn bản gốc.
 * @param {string} targetLang - Mã ngôn ngữ đích.
 * @returns {string} Khóa cache.
 */
function buildCacheKey(text, targetLang) {
  return `${targetLang}:${text.trim()}`;
}

/**
 * Lưu kết quả dịch vào cache trong bộ nhớ với giới hạn kích thước.
 * @param {string} cacheKey - Khóa cache.
 * @param {string} translation - Kết quả dịch.
 */
function setCachedTranslation(cacheKey, translation) {
  if (translationCache.size >= MAX_CACHE_SIZE) {
    const oldestKey = translationCache.keys().next().value;
    translationCache.delete(oldestKey);
  }
  translationCache.set(cacheKey, translation);
}

/**
 * Dịch văn bản bằng Google Translate API miễn phí (endpoint chính).
 * @param {string} text - Văn bản cần dịch.
 * @param {string} targetLang - Mã ngôn ngữ đích (ví dụ: 'vi', 'en', 'fr').
 * @returns {Promise<string>} Văn bản đã dịch.
 */
async function translateWithGoogle(text, targetLang) {
  const params = new URLSearchParams({
    client: 'gtx',
    sl: 'auto',
    tl: targetLang,
    dt: 't',
    q: text
  });
  const response = await fetch(`${GOOGLE_TRANSLATE_URL}?${params.toString()}`);

  if (!response.ok) {
    throw new Error(`Google Translate HTTP ${response.status}`);
  }

  const data = await response.json();
  const segments = Array.isArray(data?.[0]) ? data[0] : null;
  if (!segments) {
    throw new Error('Invalid Google Translate response');
  }

  const translated = segments
    .map((segment) => (Array.isArray(segment) && typeof segment[0] === 'string' ? segment[0] : ''))
    .join('')
    .trim();

  if (!translated) {
    throw new Error('Empty Google Translate result');
  }

  return translated;
}

/**
 * Dịch văn bản bằng Google Translate dict-chrome-ex (dự phòng cấp 1).
 * @param {string} text - Văn bản cần dịch.
 * @param {string} targetLang - Mã ngôn ngữ đích.
 * @returns {Promise<string>} Văn bản đã dịch.
 */
async function translateWithGoogleDict(text, targetLang) {
  const params = new URLSearchParams({
    client: 'dict-chrome-ex',
    sl: 'auto',
    tl: targetLang,
    q: text
  });
  const response = await fetch(`${GOOGLE_DICT_TRANSLATE_URL}?${params.toString()}`);

  if (!response.ok) {
    throw new Error(`Google Dict HTTP ${response.status}`);
  }

  const data = await response.json();
  const firstItem = Array.isArray(data) ? data[0] : null;
  const rawTranslation = Array.isArray(firstItem) ? firstItem[0] : firstItem;
  const translated = typeof rawTranslation === 'string' ? rawTranslation.trim() : '';

  if (!translated) {
    throw new Error('Empty Google Dict result');
  }

  return translated;
}

/**
 * Dịch văn bản bằng MyMemory API (dự phòng cuối).
 * @param {string} text - Văn bản cần dịch.
 * @param {string} targetLang - Mã ngôn ngữ đích.
 * @returns {Promise<string>} Văn bản đã dịch.
 */
async function translateWithMyMemory(text, targetLang) {
  const params = new URLSearchParams({
    q: text,
    langpair: `en|${targetLang}`
  });
  const response = await fetch(`${MYMEMORY_TRANSLATE_URL}?${params.toString()}`);

  if (!response.ok) {
    throw new Error(`MyMemory HTTP ${response.status}`);
  }

  const data = await response.json();
  const translated = data?.responseData?.translatedText;

  // MyMemory trả về thông báo lỗi ngay trong translatedText khi hết hạn mức miễn phí
  if (
    data?.responseStatus !== HTTP_STATUS_OK ||
    data?.quotaFinished ||
    !translated ||
    translated.toUpperCase().startsWith(MYMEMORY_WARNING_PREFIX)
  ) {
    throw new Error(translated || 'MyMemory quota exceeded or invalid response');
  }

  return translated;
}

const TRANSLATION_PROVIDERS = [
  { name: 'Google Translate', translate: translateWithGoogle },
  { name: 'Google Dict', translate: translateWithGoogleDict },
  { name: 'MyMemory', translate: translateWithMyMemory }
];

/**
 * Dịch văn bản sang ngôn ngữ đích, tự động chuyển qua các API dự phòng khi gặp lỗi.
 * @param {string} text - Văn bản cần dịch.
 * @param {string} [targetLang='vi'] - Mã ngôn ngữ đích.
 * @returns {Promise<string>} Văn bản đã dịch.
 */
export async function translateText(text, targetLang = 'vi') {
  if (!text || !text.trim()) {
    return '';
  }

  const normalizedText = text.trim();
  const cacheKey = buildCacheKey(normalizedText, targetLang);
  if (translationCache.has(cacheKey)) {
    return translationCache.get(cacheKey);
  }

  let lastError = null;
  for (const provider of TRANSLATION_PROVIDERS) {
    try {
      const translated = await provider.translate(normalizedText, targetLang);
      setCachedTranslation(cacheKey, translated);
      return translated;
    } catch (error) {
      lastError = error;
      console.warn(`${provider.name} failed:`, error);
    }
  }

  console.error('All translation providers failed:', lastError);
  throw lastError || new Error('Translation failed');
}
