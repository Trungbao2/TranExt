const GOOGLE_TRANSLATE_URL = 'https://translate.googleapis.com/translate_a/single';
const GOOGLE_DICT_TRANSLATE_URL = 'https://clients5.google.com/translate_a/t';
const MYMEMORY_TRANSLATE_URL = 'https://api.mymemory.translated.net/get';
const DICTIONARY_API_URL = 'https://api.dictionaryapi.dev/api/v2/entries/en';
const MYMEMORY_WARNING_PREFIX = 'MYMEMORY WARNING';
const HTTP_STATUS_OK = 200;
const HTTP_STATUS_NOT_FOUND = 404;
const MAX_CACHE_SIZE = 200;
const MAX_PHONETIC_CACHE_SIZE = 300;
const MAX_PHONETIC_WORDS = 5;

const translationCache = new Map();
const phoneticCache = new Map();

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
 * Lưu giá trị vào cache Map với giới hạn kích thước tối đa.
 * @param {Map<string, string>} cache - Đối tượng Map dùng làm cache.
 * @param {string} cacheKey - Khóa cache.
 * @param {string} value - Giá trị cần lưu.
 * @param {number} maxSize - Số lượng phần tử tối đa.
 */
function setCacheEntry(cache, cacheKey, value, maxSize) {
  if (cache.size >= maxSize) {
    const oldestKey = cache.keys().next().value;
    cache.delete(oldestKey);
  }
  cache.set(cacheKey, value);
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
      setCacheEntry(translationCache, cacheKey, translated, MAX_CACHE_SIZE);
      return translated;
    } catch (error) {
      lastError = error;
      console.warn(`${provider.name} failed:`, error);
    }
  }

  console.error('All translation providers failed:', lastError);
  throw lastError || new Error('Translation failed');
}

/**
 * Loại bỏ dấu câu và ký tự đặc biệt ở hai đầu của một từ.
 * @param {string} rawWord - Từ thô cần làm sạch.
 * @returns {string} Từ đã được làm sạch.
 */
function cleanWordForLookup(rawWord) {
  return rawWord.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, '');
}

/**
 * Bỏ dấu gạch chéo hoặc ngoặc vuông bọc ngoài chuỗi phiên âm.
 * @param {string} phonetic - Chuỗi phiên âm gốc từ API.
 * @returns {string} Chuỗi phiên âm đã bỏ ký tự bọc ngoài.
 */
function stripPhoneticDelimiters(phonetic) {
  return phonetic.trim().replace(/^[/[]+|[/\]]+$/g, '').trim();
}

/**
 * Trích xuất chuỗi phiên âm IPA từ một entry của Free Dictionary API.
 * @param {object} entry - Phần tử đầu tiên trong mảng kết quả API.
 * @returns {string} Chuỗi phiên âm hoặc chuỗi rỗng nếu không có.
 */
function extractPhoneticFromEntry(entry) {
  if (typeof entry?.phonetic === 'string' && entry.phonetic.trim()) {
    return entry.phonetic.trim();
  }

  const phonetics = Array.isArray(entry?.phonetics) ? entry.phonetics : [];
  const match = phonetics.find(
    (item) => typeof item?.text === 'string' && item.text.trim()
  );
  return match ? match.text.trim() : '';
}

/**
 * Tra phiên âm cho một từ đơn tiếng Anh qua Free Dictionary API (có cache).
 * @param {string} word - Từ đơn cần tra phiên âm.
 * @returns {Promise<string>} Chuỗi phiên âm hoặc chuỗi rỗng nếu không tìm thấy.
 */
async function fetchSingleWordPhonetic(word) {
  const normalized = word.trim().toLowerCase();
  if (!normalized || !/[a-z]/i.test(normalized)) {
    return '';
  }

  if (phoneticCache.has(normalized)) {
    return phoneticCache.get(normalized);
  }

  try {
    const response = await fetch(
      `${DICTIONARY_API_URL}/${encodeURIComponent(normalized)}`
    );

    if (response.status === HTTP_STATUS_NOT_FOUND) {
      setCacheEntry(phoneticCache, normalized, '', MAX_PHONETIC_CACHE_SIZE);
      return '';
    }

    if (!response.ok) {
      console.warn(`Dictionary API HTTP ${response.status} for "${normalized}"`);
      return '';
    }

    const data = await response.json();
    const firstEntry = Array.isArray(data) ? data[0] : null;
    const phonetic = extractPhoneticFromEntry(firstEntry);

    setCacheEntry(phoneticCache, normalized, phonetic, MAX_PHONETIC_CACHE_SIZE);
    return phonetic;
  } catch (error) {
    console.warn(`Failed to fetch phonetic for "${normalized}":`, error);
    return '';
  }
}

/**
 * Tra phiên âm cho từ đơn hoặc từ ghép có dấu gạch nối (fallback tách theo dấu '-').
 * @param {string} word - Từ cần tra phiên âm.
 * @returns {Promise<string>} Chuỗi phiên âm đã bỏ ký tự bọc ngoài hoặc chuỗi rỗng.
 */
async function fetchSingleOrHyphenatedPhonetic(word) {
  const directMatch = await fetchSingleWordPhonetic(word);
  if (directMatch) {
    return stripPhoneticDelimiters(directMatch);
  }

  if (!word.includes('-')) {
    return '';
  }

  const parts = word.split('-').map(cleanWordForLookup).filter(Boolean);
  if (parts.length < 2 || parts.length > MAX_PHONETIC_WORDS) {
    return '';
  }

  const results = await Promise.all(parts.map((part) => fetchSingleWordPhonetic(part)));
  const strippedParts = results.map(stripPhoneticDelimiters).filter(Boolean);
  if (strippedParts.length === 0) {
    return '';
  }

  return strippedParts.join(' ');
}

/**
 * Lấy phiên âm IPA cho từ đơn hoặc cụm từ ngắn (tối đa 5 từ).
 * @param {string} text - Từ hoặc cụm từ cần lấy phiên âm.
 * @returns {Promise<string>} Chuỗi phiên âm IPA hoặc chuỗi rỗng nếu không hỗ trợ/không có.
 */
export async function fetchPhonetic(text) {
  if (!text || !text.trim()) {
    return '';
  }

  const rawTokens = text.trim().split(/\s+/);
  if (rawTokens.length > MAX_PHONETIC_WORDS) {
    return '';
  }

  const cleanedTokens = rawTokens.map(cleanWordForLookup).filter(Boolean);
  if (cleanedTokens.length === 0 || cleanedTokens.length > MAX_PHONETIC_WORDS) {
    return '';
  }

  if (cleanedTokens.length === 1) {
    const singlePhonetic = await fetchSingleOrHyphenatedPhonetic(cleanedTokens[0]);
    return singlePhonetic ? `/${singlePhonetic}/` : '';
  }

  const uniqueLowerTokens = [...new Set(cleanedTokens.map((token) => token.toLowerCase()))];
  const lookupResults = await Promise.allSettled(
    uniqueLowerTokens.map((token) => fetchSingleOrHyphenatedPhonetic(token))
  );

  const phoneticByToken = new Map();
  uniqueLowerTokens.forEach((token, index) => {
    const result = lookupResults[index];
    const value = result.status === 'fulfilled' ? result.value : '';
    phoneticByToken.set(token, value);
  });

  let resolvedCount = 0;
  const resolvedParts = cleanedTokens.map((token) => {
    const phonetic = phoneticByToken.get(token.toLowerCase()) || '';
    if (phonetic) {
      resolvedCount += 1;
    }
    return { token, phonetic };
  });

  if (resolvedCount === 0) {
    return '';
  }

  if (resolvedCount === cleanedTokens.length) {
    return `/${resolvedParts.map((item) => item.phonetic).join(' ')}/`;
  }

  return resolvedParts
    .map((item) => (item.phonetic ? `/${item.phonetic}/` : item.token))
    .join(' ');
}
