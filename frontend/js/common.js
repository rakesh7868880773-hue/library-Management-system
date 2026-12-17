'use strict';

/**
 * Shared helpers used by staff console pages (Admin & Librarian).
 * Grouped under window.LMS so page scripts can call LMS.api(...), etc.
 */
window.LMS = (function () {
  const ICONS = {
    success: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>',
    error: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="16" x2="12" y2="12"></line><line x1="12" y1="8" x2="12.01" y2="8"></line></svg>',
    close: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>',
    trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path><line x1="10" y1="11" x2="10" y2="17"></line><line x1="14" y1="11" x2="14" y2="17"></line></svg>'
  };

  let currentStaff = null;

  async function api(path, options = {}) {
    const config = { method: 'GET', ...options };
    config.headers = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(options.headers || {})
    };

    if (config.body && typeof config.body !== 'string') {
      config.body = JSON.stringify(config.body);
    }

    const response = await fetch(path, config);

    let payload = null;
    const rawText = await response.text();
    if (rawText) {
      try {
        payload = JSON.parse(rawText);
      } catch (parseError) {
        payload = null;
      }
    }

    if (response.status === 401) {
      window.location.replace('/login.html');
      throw new Error('Your session has expired. Please sign in again.');
    }

    if (!response.ok) {
      throw new Error(
        payload && payload.message ? payload.message : 'Request failed. Please try again.'
      );
    }

    return payload;
  }

  function escapeHtml(value) {
    return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (character) => {
      const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
      return map[character];
    });
  }

  function parseDateOnly(value) {
    if (!value) return null;
    const match = String(value).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }

  function formatDate(value) {
    const date = parseDateOnly(value);
    if (!date) return '\u2014';
    return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function formatLongDate(date = new Date()) {
    return date.toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric'
    });
  }

  function daysLate(dueDate) {
    const due = parseDateOnly(dueDate);
    if (!due) return 0;
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return Math.max(0, Math.round((today - due) / 86400000));
  }

  function initials(name) {
    const parts = String(name || 'A').trim().split(/\s+/).slice(0, 2);
    return parts.map((part) => part.charAt(0)).join('').toUpperCase() || 'A';
  }

  function setText(id, value) {
    const element = document.getElementById(id);
    if (element) element.textContent = value;
  }

  function getToastStack() {
    let stack = document.querySelector('.toast-stack');
    if (!stack) {
      stack = document.createElement('div');
      stack.className = 'toast-stack';
      stack.setAttribute('aria-live', 'polite');
      document.body.appendChild(stack);
    }
    return stack;
  }

  function showToast(message, type = 'success', title = '') {
    const stack = getToastStack();
    const toast = document.createElement('div');
    const defaultTitles = { success: 'Success', error: 'Something went wrong', info: 'Notice' };

    toast.className = `toast toast--${type}`;
    toast.setAttribute('role', type === 'error' ? 'alert' : 'status');
    toast.innerHTML = `
      <div class="toast-icon" aria-hidden="true">${ICONS[type] || ICONS.info}</div>
      <div class="toast-body">
        <div class="toast-title">${escapeHtml(title || defaultTitles[type] || defaultTitles.info)}</div>
        <div class="toast-msg">${escapeHtml(message)}</div>
      </div>
      <button type="button" class="toast-close" aria-label="Dismiss notification">${ICONS.close}</button>
    `;

    stack.appendChild(toast);

    const remove = () => {
      if (toast.classList.contains('is-leaving')) return;
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 220);
    };

    toast.querySelector('.toast-close').addEventListener('click', remove);
    window.setTimeout(remove, 4500);
  }

  function confirmAction(options = {}) {
    const {
      title = 'Are you sure?',
      message = 'This action cannot be undone.',
      confirmText = 'Confirm',
      cancelText = 'Cancel',
      danger = true
    } = options;

    return new Promise((resolve) => {
      const overlay = document.createElement('div');
      overlay.className = 'modal-overlay';
      overlay.innerHTML = `
        <div class="modal" role="dialog" aria-modal="true" aria-labelledby="confirmModalTitle" aria-describedby="confirmModalText">
          <div class="modal-icon ${danger ? '' : 'modal-icon--info'}">${danger ? ICONS.trash : ICONS.info}</div>
          <h3 id="confirmModalTitle">${escapeHtml(title)}</h3>
          <p id="confirmModalText">${escapeHtml(message)}</p>
          <div class="modal-actions">
            <button type="button" class="btn btn-ghost" data-action="cancel">${escapeHtml(cancelText)}</button>
            <button type="button" class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-action="confirm">${escapeHtml(confirmText)}</button>
          </div>
        </div>
      `;

      document.body.appendChild(overlay);
      window.requestAnimationFrame(() => overlay.classList.add('is-open'));

      const finish = (result) => {
        document.removeEventListener('keydown', onKeyDown);
        overlay.classList.remove('is-open');
        window.setTimeout(() => overlay.remove(), 200);
        resolve(result);
      };

      const onKeyDown = (event) => {
        if (event.key === 'Escape') finish(false);
      };

      document.addEventListener('keydown', onKeyDown);

      overlay.addEventListener('click', (event) => {
        if (event.target === overlay) {
          finish(false);
          return;
        }
        const button = event.target.closest('[data-action]');
        if (button) finish(button.dataset.action === 'confirm');
      });

      overlay.querySelector('[data-action="confirm"]').focus();
    });
  }

  let closeSidebar = () => {};

  function initSidebar() {
    const sidebar = document.getElementById('sidebar');
    const scrim = document.getElementById('sidebarScrim');
    const menuBtn = document.getElementById('menuBtn');

    if (!sidebar || !menuBtn) return;

    const openSidebar = () => {
      sidebar.classList.add('is-open');
      if (scrim) scrim.classList.add('is-open');
      document.body.style.overflow = 'hidden';
    };

    closeSidebar = () => {
      sidebar.classList.remove('is-open');
      if (scrim) scrim.classList.remove('is-open');
      document.body.style.overflow = '';
    };

    menuBtn.addEventListener('click', openSidebar);
    if (scrim) scrim.addEventListener('click', closeSidebar);

    sidebar.querySelectorAll('.nav-link:not(.is-disabled)').forEach((link) => {
      link.addEventListener('click', closeSidebar);
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') closeSidebar();
    });

    window.addEventListener('resize', () => {
      if (window.innerWidth > 1024) closeSidebar();
    });
  }

  function injectExtraNavLinks(role) {
    const nav = document.querySelector('.sidebar-nav');
    if (!nav) return;

    const path = window.location.pathname.toLowerCase();

    if (!nav.querySelector('a[href="/notifications.html"]')) {
      const link = document.createElement('a');
      link.className = `nav-link${path === '/notifications.html' ? ' is-active' : ''}`;
      link.href = '/notifications.html';
      if (path === '/notifications.html') link.setAttribute('aria-current', 'page');
      link.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path><path d="M13.73 21a2 2 0 0 1-3.46 0"></path></svg>Reminders &amp; Fines';
      nav.appendChild(link);
    }

    if (role === 'admin' && !nav.querySelector('a[href="/users.html"]')) {
      const section = document.createElement('div');
      section.className = 'nav-section';
      section.textContent = 'Administration';
      nav.appendChild(section);

      const link = document.createElement('a');
      link.className = `nav-link${path === '/users.html' ? ' is-active' : ''}`;
      link.href = '/users.html';
      if (path === '/users.html') link.setAttribute('aria-current', 'page');
      link.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>Staff &amp; Permissions';
      nav.appendChild(link);
    }
  }

  function injectNotificationBell() {
    const actions = document.querySelector('.topbar-actions');
    if (!actions || actions.querySelector('#alertsBellLink')) return;

    const bell = document.createElement('a');
    bell.id = 'alertsBellLink';
    bell.href = '/notifications.html';
    bell.className = 'icon-btn bell-wrap';
    bell.title = 'Book return reminders & overdue alerts';
    bell.setAttribute('aria-label', 'Book return reminders and alerts');
    bell.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"></path>
        <path d="M13.73 21a2 2 0 0 1-3.46 0"></path>
      </svg>
      <span class="bell-badge hidden" id="alertsBellBadge">0</span>
    `;
    actions.insertBefore(bell, actions.firstChild);

    api('/api/notifications/due-alerts')
      .then(data => {
        const badge = document.getElementById('alertsBellBadge');
        const total = data?.counts?.total || 0;
        if (badge && total > 0) {
          badge.textContent = total > 99 ? '99+' : String(total);
          badge.classList.remove('hidden');
        }
      })
      .catch(() => { /* ignore */ });
  }

  async function loadCurrentAdmin() {
    try {
      const data = await api('/api/auth/me');
      if (data.role === 'student') {
        window.location.replace('/student-portal.html');
        return;
      }
      const admin = data.admin;
      currentStaff = admin;
      const role = admin.role || 'admin';

      setText('userName', admin.fullName);
      setText('userAvatar', initials(admin.fullName));
      setText('greetingName', String(admin.fullName).split(' ')[0]);

      const roleLabelEl = document.querySelector('.profile-meta span');
      if (roleLabelEl) {
        roleLabelEl.textContent = role === 'admin' ? 'Administrator' : 'Librarian';
      }
      const topbarTitle = document.querySelector('.topbar-title');
      if (topbarTitle && topbarTitle.firstChild && topbarTitle.firstChild.nodeType === 3) {
        topbarTitle.firstChild.textContent = role === 'admin' ? 'Admin Console ' : 'Librarian Desk ';
      }

      injectExtraNavLinks(role);
      injectNotificationBell();

      document.dispatchEvent(new CustomEvent('lms:user-loaded', { detail: admin }));
    } catch (error) {
      // api() already redirects to login on 401.
    }
  }

  function getStaff() {
    return currentStaff;
  }

  function initLogout() {
    const logoutBtn = document.getElementById('logoutBtn');
    if (!logoutBtn) return;

    logoutBtn.addEventListener('click', async () => {
      const confirmed = await confirmAction({
        title: 'Log out of the library console?',
        message: 'You will need to sign in again to manage books, students and issues.',
        confirmText: 'Log out',
        danger: false
      });

      if (!confirmed) return;

      logoutBtn.disabled = true;
      try {
        await api('/api/auth/logout', { method: 'POST' });
      } catch (error) {
        // Ignore and redirect.
      }
      window.location.replace('/login.html');
    });
  }

  function initDates() {
    const longDate = formatLongDate();
    setText('topbarDate', longDate);
    setText('todayLabel', longDate);
  }

  document.addEventListener('DOMContentLoaded', () => {
    initSidebar();
    initDates();
    initLogout();
    loadCurrentAdmin();
  });

  return {
    api,
    escapeHtml,
    formatDate,
    formatLongDate,
    daysLate,
    initials,
    showToast,
    confirmAction,
    closeSidebar,
    getStaff
  };
})();
