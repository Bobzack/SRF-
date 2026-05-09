/* ================================================================
   auth.js — Netlify Identity 身份驗證管理
   依賴：netlify-identity-widget（在 HTML 中透過 CDN 載入）
================================================================ */

(function () {
  'use strict';

  const LOGIN_PAGE = '/login.html';
  const MAIN_PAGE  = '/index.html';

  /* ── 初始化 Widget ──────────────────────────────────────── */
  function initIdentity() {
    if (!window.netlifyIdentity) {
      console.error('[auth] netlify-identity-widget 未載入');
      return;
    }
    netlifyIdentity.init();
  }

  /* ── 取得目前登入使用者 ─────────────────────────────────── */
  function currentUser() {
    return window.netlifyIdentity ? netlifyIdentity.currentUser() : null;
  }

  /* ── 取得 JWT Token（供未來 API 請求使用）────────────────── */
  function getToken() {
    const user = currentUser();
    if (!user) return null;
    return user.token && user.token.access_token ? user.token.access_token : null;
  }

  /* ── 在主系統頁面使用：確認已登入，否則跳轉登入頁 ──────── */
  function requireAuth() {
    initIdentity();

    netlifyIdentity.on('init', function (user) {
      if (!user) {
        window.location.replace(LOGIN_PAGE);
      } else {
        renderUserInfo(user);
      }
    });

    // Token 刷新後更新顯示
    netlifyIdentity.on('login', function (user) {
      renderUserInfo(user);
    });
  }

  /* ── 登出 ─────────────────────────────────────────────── */
  function logout() {
    if (!window.netlifyIdentity) return;
    netlifyIdentity.logout();
    netlifyIdentity.on('logout', function () {
      window.location.replace(LOGIN_PAGE);
    });
  }

  /* ── 在 topbar 顯示使用者 Email ──────────────────────────── */
  function renderUserInfo(user) {
    const el = document.getElementById('userEmail');
    if (el && user && user.email) {
      el.textContent = user.email;
    }
  }

  /* ── 在登入頁使用：若已登入直接跳回主頁 ─────────────────── */
  function redirectIfLoggedIn() {
    initIdentity();

    netlifyIdentity.on('init', function (user) {
      if (user) {
        window.location.replace(MAIN_PAGE);
      }
    });

    // 登入成功後跳轉
    netlifyIdentity.on('login', function () {
      netlifyIdentity.close();
      window.location.replace(MAIN_PAGE);
    });
  }

  /* ── 公開 API ────────────────────────────────────────────── */
  window.SRFAuth = {
    requireAuth:        requireAuth,
    redirectIfLoggedIn: redirectIfLoggedIn,
    logout:             logout,
    currentUser:        currentUser,
    getToken:           getToken,
  };
})();
