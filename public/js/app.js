/**
 * Main Application Router & Controller
 */

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
window.escapeHtml = escapeHtml;

function navigateTo(viewName) {
  // Update sidebar active state
  document.querySelectorAll('.nav-item').forEach(item => {
    const isTarget = item.dataset.view === viewName || (viewName === 'template-studio' && item.dataset.view === 'templates');
    item.classList.toggle('active', isTarget);
  });

  // Switch visible section
  document.querySelectorAll('.view-section').forEach(sec => {
    sec.classList.remove('active');
  });

  const targetSection = document.getElementById(`view-${viewName}`);
  if (targetSection) {
    targetSection.classList.add('active');
  }

  // Toggle studio full-screen mode on body
  document.body.classList.toggle('studio-mode-active', viewName === 'template-studio');

  // Update Page Title in Top Header
  const titles = {
    dashboard: 'Dashboard Overview',
    contacts: 'Audience & Contacts',
    templates: 'Dynamic Email Templates',
    'template-studio': 'Dynamic Template Studio',
    campaigns: 'Mass Campaigns & Dispatch',
    automations: 'Scheduled Drip Automations',
    history: 'Audit Logs & Delivery Reports'
  };

  const validView = titles[viewName] ? viewName : 'dashboard';
  const titleElem = document.getElementById('top-page-title');
  if (titleElem) titleElem.textContent = titles[validView] || 'Mass Mailer';

  // Trigger view data loaders
  if (validView === 'dashboard' && window.loadDashboardView) window.loadDashboardView();
  if (validView === 'contacts' && window.loadContactsView) window.loadContactsView();
  if (validView === 'templates' && window.loadTemplatesView) window.loadTemplatesView();
  if (validView === 'campaigns' && window.loadCampaignsView) window.loadCampaignsView();
  if (validView === 'automations' && window.loadAutomationsView) window.loadAutomationsView();
  if (validView === 'history' && window.loadHistoryView) window.loadHistoryView();
  if (validView === 'template-studio') {
    if (window.setupLivePreviewListeners) window.setupLivePreviewListeners();
    if (window.updateLivePreview) window.updateLivePreview();
  }

  window.location.hash = validView;
}
window.navigateTo = navigateTo;

async function updateHeaderDbStatus() {
  try {
    const stats = await api.get('/stats');
    const dbDot = document.getElementById('header-db-dot');
    const dbText = document.getElementById('header-db-text');
    if (dbDot && dbText) {
      if (stats.dbConnected) {
        dbDot.className = 'status-dot online';
        dbText.textContent = 'MySQL Connected';
      } else {
        dbDot.className = 'status-dot offline';
        dbText.textContent = 'MySQL Needs Setup';
      }
    }
  } catch (e) {}
}
window.updateHeaderDbStatus = updateHeaderDbStatus;

// Authentication Controller
function checkAuthStatus() {
  const token = localStorage.getItem('alpever_auth_token') || sessionStorage.getItem('alpever_auth_token');
  const loginScreen = document.getElementById('login-screen');
  const appContainer = document.querySelector('.app-container');
  const glows = document.querySelectorAll('.ambient-glow, .ambient-glow-2');

  if (!token) {
    if (loginScreen) loginScreen.style.display = 'flex';
    if (appContainer) appContainer.style.display = 'none';
    glows.forEach(g => g.style.display = 'none');
    return false;
  } else {
    if (loginScreen) loginScreen.style.display = 'none';
    if (appContainer) appContainer.style.display = 'flex';
    glows.forEach(g => g.style.display = '');
    return true;
  }
}

async function handleLoginSubmit(e) {
  if (e) e.preventDefault();
  const emailInput = document.getElementById('login-email');
  const passwordInput = document.getElementById('login-password');
  const rememberInput = document.getElementById('login-remember');
  const errorBox = document.getElementById('login-error-msg');
  const submitBtn = document.getElementById('login-submit-btn');

  const email = (emailInput?.value || '').trim();
  const password = (passwordInput?.value || '').trim();

  if (errorBox) errorBox.style.display = 'none';

  if (!email || !password) {
    if (errorBox) {
      errorBox.textContent = 'Please enter both email and password.';
      errorBox.style.display = 'block';
    }
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = 'Verifying...';

  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password })
    });
    const data = await res.json();

    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Invalid credentials');
    }

    const storage = rememberInput && rememberInput.checked ? localStorage : sessionStorage;
    storage.setItem('alpever_auth_token', data.token);
    storage.setItem('alpever_auth_user', JSON.stringify(data.user));

    checkAuthStatus();
    updateHeaderDbStatus();
    const initialView = window.location.hash.replace('#', '') || 'dashboard';
    navigateTo(initialView);
    if (window.loadDashboardView) window.loadDashboardView();
  } catch (err) {
    if (errorBox) {
      errorBox.textContent = err.message || 'Invalid email or password. Please try again.';
      errorBox.style.display = 'block';
    }
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = 'Access Console';
  }
}

function handleLogout() {
  localStorage.removeItem('alpever_auth_token');
  localStorage.removeItem('alpever_auth_user');
  sessionStorage.removeItem('alpever_auth_token');
  sessionStorage.removeItem('alpever_auth_user');
  const emailInput = document.getElementById('login-email');
  const passwordInput = document.getElementById('login-password');
  if (emailInput) emailInput.value = '';
  if (passwordInput) passwordInput.value = '';
  checkAuthStatus();
}

function togglePasswordVisibility() {
  const pwd = document.getElementById('login-password');
  const eyeIcon = document.getElementById('login-pwd-toggle-icon');
  if (!pwd) return;
  if (pwd.type === 'password') {
    pwd.type = 'text';
    if (eyeIcon) eyeIcon.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>`;
  } else {
    pwd.type = 'password';
    if (eyeIcon) eyeIcon.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>`;
  }
}

window.checkAuthStatus = checkAuthStatus;
window.handleLoginSubmit = handleLoginSubmit;
window.handleLogout = handleLogout;
window.togglePasswordVisibility = togglePasswordVisibility;

// Initialize on DOM load
document.addEventListener('DOMContentLoaded', () => {
  // First check auth status
  const isAuthenticated = checkAuthStatus();

  // Setup nav click listeners
  document.querySelectorAll('.nav-item').forEach(item => {
    item.addEventListener('click', (e) => {
      e.preventDefault();
      const view = item.dataset.view;
      if (view) navigateTo(view);
    });
  });

  if (isAuthenticated) {
    // Update header status immediately
    updateHeaderDbStatus();

    // Initial view based on hash or default to dashboard
    const initialView = window.location.hash.replace('#', '') || 'dashboard';
    navigateTo(initialView);
  }

  // Background stats and DB status refresh every 10s if logged in
  setInterval(() => {
    if (checkAuthStatus()) {
      updateHeaderDbStatus();
      if (window.location.hash === '#dashboard' || !window.location.hash) {
        if (window.loadDashboardView) window.loadDashboardView();
      }
    }
  }, 10000);
});
