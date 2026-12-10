import { storageService } from '../utils/storage.js';

const DEFAULT_SPEECH_LANG = 'en-US';
const SPEAKER_ICON_SVG = `
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none"
    stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"
    aria-hidden="true">
    <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon>
    <path d="M15.54 8.46a5 5 0 0 1 0 7.07"></path>
    <path d="M19.07 4.93a10 10 0 0 1 0 14.14"></path>
  </svg>
`;

/**
 * Chuyển đổi các ký tự đặc biệt thành HTML entity để hiển thị an toàn.
 * @param {string} text - Chuỗi cần escape.
 * @returns {string} Chuỗi an toàn để chèn vào HTML.
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Xóa trạng thái đang phát âm trên tất cả nút loa trong danh sách.
 */
function clearSpeakingState() {
  document.querySelectorAll('.btn-speak.speaking').forEach((button) => {
    button.classList.remove('speaking');
  });
}

/**
 * Phát âm văn bản bằng Web Speech API.
 * @param {string} text - Từ hoặc cụm từ cần phát âm.
 * @param {HTMLElement|null} [triggerButton=null] - Nút loa vừa được bấm.
 */
function speakText(text, triggerButton = null) {
  if (!text || !text.trim()) {
    return;
  }

  if (typeof window.speechSynthesis === 'undefined') {
    console.warn('Trình duyệt không hỗ trợ Web Speech API.');
    return;
  }

  try {
    window.speechSynthesis.cancel();
    clearSpeakingState();

    const utterance = new SpeechSynthesisUtterance(text.trim());
    utterance.lang = DEFAULT_SPEECH_LANG;

    if (triggerButton) {
      utterance.onstart = () => {
        triggerButton.classList.add('speaking');
      };
      utterance.onend = () => {
        triggerButton.classList.remove('speaking');
      };
      utterance.onerror = () => {
        triggerButton.classList.remove('speaking');
      };
    }

    window.speechSynthesis.speak(utterance);
  } catch (error) {
    clearSpeakingState();
    console.error('Lỗi khi phát âm từ vựng:', error);
  }
}

document.addEventListener('DOMContentLoaded', async () => {
  const tabBtns = document.querySelectorAll('.tab-btn');
  const tabContents = document.querySelectorAll('.tab-content');
  
  tabBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      tabBtns.forEach(b => b.classList.remove('active'));
      tabContents.forEach(c => c.classList.remove('active'));
      btn.classList.add('active');
      document.getElementById(`tab-${btn.dataset.tab}`).classList.add('active');
    });
  });

  async function renderVocabs() {
    const listEl = document.getElementById('vocab-list');
    const vocabs = await storageService.getVocabularies();
    
    if (vocabs.length === 0) {
      listEl.innerHTML = '<p style="text-align:center; color:#888;">Chưa có từ vựng nào.</p>';
      return;
    }

    listEl.innerHTML = vocabs.map(v => `
      <div class="vocab-item">
        <div class="vocab-text-row">
          <div class="vocab-text">${escapeHtml(v.text)}</div>
          <button
            class="btn-speak"
            type="button"
            data-id="${v.id}"
            title="Phát âm"
            aria-label="Phát âm ${escapeHtml(v.text)}"
          >${SPEAKER_ICON_SVG}</button>
        </div>
        <div class="vocab-trans">${escapeHtml(v.translation)}</div>
        <button class="btn-del" data-id="${v.id}">Xóa</button>
      </div>
    `).join('');

    listEl.querySelectorAll('.btn-speak').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.id);
        const vocab = vocabs.find((item) => item.id === id);
        if (!vocab) {
          return;
        }
        speakText(vocab.text, btn);
      });
    });

    listEl.querySelectorAll('.btn-del').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        const id = parseInt(e.target.dataset.id);
        await storageService.deleteVocabulary(id);
        renderVocabs();
      });
    });
  }

  const enableExt = document.getElementById('enable-ext');
  const targetLang = document.getElementById('target-lang');
  
  const settings = await storageService.getSettings();
  enableExt.checked = settings.isEnabled;
  targetLang.value = settings.targetLang;

  enableExt.addEventListener('change', async () => {
    settings.isEnabled = enableExt.checked;
    await storageService.saveSettings(settings);
  });

  targetLang.addEventListener('change', async () => {
    settings.targetLang = targetLang.value;
    await storageService.saveSettings(settings);
  });

  renderVocabs();
});

window.addEventListener('pagehide', () => {
  if (typeof window.speechSynthesis !== 'undefined') {
    window.speechSynthesis.cancel();
  }
});
