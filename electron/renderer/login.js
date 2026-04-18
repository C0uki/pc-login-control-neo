'use strict';

// =====================================================
// PC_Login_Control_System — Login Renderer
// =====================================================

const userIdInput   = document.getElementById('userId');
const passwordInput = document.getElementById('password');
const loginBtn      = document.getElementById('loginBtn');
const messageEl     = document.getElementById('message');
const offlineBadge  = document.getElementById('offline-badge');

// =====================================================
// メッセージ表示
// =====================================================
function showMessage(text, type = 'error') {
  messageEl.textContent = text;
  messageEl.className = `message ${type}`;
}
function clearMessage() {
  messageEl.className = 'message';
  messageEl.textContent = '';
}

// =====================================================
// ローディング切り替え
// =====================================================
function setLoading(loading) {
  loginBtn.disabled = loading;
  if (loading) {
    loginBtn.classList.add('loading');
    loginBtn.textContent = '認証中';
  } else {
    loginBtn.classList.remove('loading');
    loginBtn.textContent = 'ログイン';
  }
}

// =====================================================
// ログイン処理
// =====================================================
async function handleLogin() {
  const userId   = userIdInput.value.trim();
  const password = passwordInput.value;

  // electronAPI の存在確認
  if (!window.electronAPI) {
    showMessage('【初期化エラー】preload.js が読み込めていません。アプリを再起動してください。');
    return;
  }

  // 入力チェック（IDなし＝マスターPW試行として許容）
  if (!password) {
    showMessage('パスワードを入力してください。');
    passwordInput.focus();
    return;
  }

  setLoading(true);
  clearMessage();

  try {
    // authenticate内でマスターPWはローカル照合、通常ユーザーはGAS送信
    const result = await window.electronAPI.authenticate(userId, password);

    if (result.success) {
      showMessage(`ようこそ、${result.userName} さん。`, 'success');
      passwordInput.value = '';
      setTimeout(() => setLoading(false), 2000);
    } else {
      showMessage(result.message || '認証に失敗しました。');
      passwordInput.value = '';
      passwordInput.focus();
      setLoading(false);
      loginBtn.disabled = true;
      setTimeout(() => { loginBtn.disabled = false; }, 3000);
    }
  } catch (err) {
    showMessage('予期しないエラー:\n' + err.message);
    setLoading(false);
  }
}

// =====================================================
// イベントリスナー
// =====================================================
loginBtn.addEventListener('click', handleLogin);

[userIdInput, passwordInput].forEach(input => {
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') handleLogin();
  });
});

// =====================================================
// キーボードショートカット無効化
// =====================================================
document.addEventListener('keydown', e => {
  const blocked = [
    e.key.startsWith('F'),
    e.altKey,
    e.metaKey,
    e.ctrlKey && e.altKey,
  ];
  if (blocked.some(Boolean)) {
    e.preventDefault();
    e.stopPropagation();
  }
}, true);

document.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('dragstart',   e => e.preventDefault());

// =====================================================
// フォーカス制御
// =====================================================
window.addEventListener('DOMContentLoaded', () => {
  userIdInput.focus();
});
