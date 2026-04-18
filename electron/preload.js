'use strict';

// =====================================================
// PC_Login_Control_System - Preload Script
// =====================================================

const { contextBridge, ipcRenderer } = require('electron');

// GAS Deploy URL
const GAS_URL = 'YOUR_GAS_DEPLOY_URL_HERE'; // <-- Set your GAS URL here

// Master password SHA-256 hash (local check, works offline)
const MASTER_HASH = 'bdee489dc5a5e74a67e82aa011fa177f55d45a7f53f7637325bbfedbe1872e0a';

// SHA-256 via Web Crypto API
async function sha256(text) {
  const encoded = new TextEncoder().encode(text);
  const buffer  = await crypto.subtle.digest('SHA-256', encoded);
  return Array.from(new Uint8Array(buffer))
    .map(b => b.toString(16).padStart(2, '0'))
    .join('');
}

contextBridge.exposeInMainWorld('electronAPI', {

  authenticate: async (userId, password) => {
    const passwordHash = await sha256(password);

    // Master password: local check (offline OK)
    if (passwordHash === MASTER_HASH) {
      ipcRenderer.invoke('login-success', { userId: 'MASTER', userName: 'Master' });
      return { success: true, userId: 'MASTER', userName: 'Master' };
    }

    // Normal user: send to GAS
    if (!userId) {
      return { success: false, message: 'Please enter your user ID.' };
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);

      const res = await fetch(GAS_URL, {
        method:   'POST',
        redirect: 'follow',
        headers:  { 'Content-Type': 'application/json' },
        body:     JSON.stringify({ action: 'login', userId, passwordHash }),
        signal:   controller.signal,
      });

      clearTimeout(timer);

      const text = await res.text();
      let result;
      try {
        result = JSON.parse(text);
      } catch {
        return { success: false, message: 'Invalid GAS response.\n' + text.slice(0, 200) };
      }

      if (result.success) {
        ipcRenderer.invoke('login-success', {
          userId:   result.userId,
          userName: result.userName,
        });
      }

      return result;

    } catch (err) {
      const msg = err.name === 'AbortError'
        ? 'Connection timeout (15s). Check internet and GAS URL.'
        : 'Network error:\n' + err.message;
      return { success: false, message: msg };
    }
  },
});
