'use strict';

(function () {
  const form = document.getElementById('loginForm');
  const usernameInput = document.getElementById('username');
  const passwordInput = document.getElementById('password');
  const togglePassword = document.getElementById('togglePassword');
  const eyeOpen = document.getElementById('eyeOpen');
  const eyeClosed = document.getElementById('eyeClosed');
  const submitBtn = document.getElementById('loginBtn');
  const submitLabel = submitBtn.querySelector('.btn-label');
  const alertBox = document.getElementById('loginAlert');
  const alertText = document.getElementById('loginAlertText');

  const roleTabs = document.querySelectorAll('.role-tab');
  const rolePill = document.getElementById('rolePill');
  const roleSub = document.getElementById('roleSub');
  const identifierLabel = document.getElementById('identifierLabel');
  const demoNote = document.getElementById('demoNote');

  const ROLE_CONFIG = {
    admin: {
      pill: 'Admin access',
      sub: 'Sign in with your administrator account to open the full library console.',
      label: 'Username',
      placeholder: 'Enter admin username',
      demo: '<strong>Default Admin:</strong> <code>admin</code> / <code>admin123</code>'
    },
    librarian: {
      pill: 'Librarian desk',
      sub: 'Sign in as a librarian to issue books, scan QR codes, process returns and send reminders.',
      label: 'Username',
      placeholder: 'Enter librarian username',
      demo: '<strong>Default Librarian:</strong> <code>librarian</code> / <code>librarian123</code>'
    },
    student: {
      pill: 'Student portal',
      sub: 'Sign in with your college register number and password to check loans, fines and reminders.',
      label: 'Register Number',
      placeholder: 'e.g. CS2021001',
      demo: '<strong>Sample Student:</strong> <code>CS2021001</code> / <code>CS2021001</code> (initial password = register number)'
    }
  };

  let currentRole = 'admin';

  function applyRole(role) {
    currentRole = ROLE_CONFIG[role] ? role : 'admin';
    const cfg = ROLE_CONFIG[currentRole];
    roleTabs.forEach(tab => {
      const active = tab.dataset.role === currentRole;
      tab.classList.toggle('is-active', active);
      tab.setAttribute('aria-selected', String(active));
    });
    rolePill.textContent = cfg.pill;
    roleSub.textContent = cfg.sub;
    identifierLabel.textContent = cfg.label;
    usernameInput.placeholder = cfg.placeholder;
    demoNote.innerHTML = cfg.demo;
    hideError();
  }

  const queryRole = new URLSearchParams(window.location.search).get('role');
  if (queryRole && ROLE_CONFIG[queryRole]) {
    applyRole(queryRole);
  }

  roleTabs.forEach(tab => {
    tab.addEventListener('click', () => {
      applyRole(tab.dataset.role);
      usernameInput.focus();
    });
  });

  // If a session already exists, go straight to the appropriate portal.
  fetch('/api/auth/me', { headers: { Accept: 'application/json' } })
    .then(async (response) => {
      if (!response.ok) return;
      const data = await response.json().catch(() => ({}));
      if (data.role === 'student') {
        window.location.replace('/student-portal.html');
      } else {
        window.location.replace('/dashboard.html');
      }
    })
    .catch(() => {
      /* Server not reachable yet - the form will show a clear error. */
    });

  function showError(message) {
    alertText.textContent = message;
    alertBox.classList.remove('hidden');
  }

  function hideError() {
    alertBox.classList.add('hidden');
  }

  function setLoading(isLoading) {
    submitBtn.disabled = isLoading;
    submitBtn.classList.toggle('is-loading', isLoading);
    submitLabel.textContent = isLoading ? 'Signing in...' : 'Sign in';
  }

  togglePassword.addEventListener('click', () => {
    const showPassword = passwordInput.type === 'password';
    passwordInput.type = showPassword ? 'text' : 'password';

    eyeOpen.classList.toggle('hidden', showPassword);
    eyeClosed.classList.toggle('hidden', !showPassword);

    togglePassword.setAttribute('aria-label', showPassword ? 'Hide password' : 'Show password');
    togglePassword.setAttribute('aria-pressed', String(showPassword));
    passwordInput.focus();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    hideError();

    const identifier = usernameInput.value.trim();
    const password = passwordInput.value;

    if (!identifier || !password) {
      showError(
        currentRole === 'student'
          ? 'Please enter both register number and password.'
          : 'Please enter both username and password.'
      );
      (identifier ? passwordInput : usernameInput).focus();
      return;
    }

    setLoading(true);

    try {
      const endpoint = currentRole === 'student' ? '/api/auth/student-login' : '/api/auth/login';
      const body = currentRole === 'student'
        ? { register_number: identifier, password }
        : { username: identifier, password, portal: currentRole };

      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      let data = {};
      try {
        data = await response.json();
      } catch (parseError) {
        data = {};
      }

      if (!response.ok) {
        throw new Error(data.message || 'Unable to sign in.');
      }

      window.location.replace(data.role === 'student' ? '/student-portal.html' : '/dashboard.html');
    } catch (error) {
      const message = error instanceof TypeError
        ? 'Cannot reach the server. Make sure it is running (npm start).'
        : error.message;

      showError(message);
      setLoading(false);
      passwordInput.focus();
      passwordInput.select();
    }
  });
})();
