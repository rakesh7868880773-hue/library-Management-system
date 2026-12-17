'use strict';

(function () {
  let debounceTimer = null;
  let categoriesLoaded = false;

  function esc(val) {
    return String(val ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function fmtDate(val) {
    if (!val) return '\u2014';
    const m = String(val).slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '\u2014';
    const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  async function api(path, options = {}) {
    const cfg = {
      method: 'GET',
      ...options,
      headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(options.headers || {}) }
    };
    if (cfg.body && typeof cfg.body !== 'string') cfg.body = JSON.stringify(cfg.body);
    const res = await fetch(path, cfg);
    const data = await res.json().catch(() => ({}));
    if (res.status === 401) {
      window.location.replace('/login.html?role=student');
      throw new Error('Session expired');
    }
    if (!res.ok) throw new Error(data.message || 'Request failed');
    return data;
  }

  function switchTab(name) {
    ['overview', 'reminders', 'catalogue'].forEach(t => {
      document.getElementById(`tab-${t}`).classList.toggle('hidden', t !== name);
    });
    document.querySelectorAll('[data-stab]').forEach(btn => {
      btn.classList.toggle('is-active', btn.dataset.stab === name);
    });
    if (name === 'catalogue') loadCatalog();
  }

  async function loadStudentData() {
    const [profileRes, loansRes, finesRes, notifRes] = await Promise.all([
      api('/api/student/profile'),
      api('/api/student/loans'),
      api('/api/student/fines'),
      api('/api/student/notifications')
    ]);

    const s = profileRes.student;
    document.getElementById('stuName').textContent = s.name;
    document.getElementById('stuGreeting').textContent = s.name.split(' ')[0];
    document.getElementById('stuDept').textContent = s.register_number;
    document.getElementById('stuTopReg').textContent = `${s.department} · Year ${s.year_of_study}`;
    document.getElementById('stuAvatar').textContent = s.name.slice(0, 2).toUpperCase();

    document.getElementById('stuProfileInfo').innerHTML = `
      <h2 style="font-size:20px;margin-bottom:8px">${esc(s.name)}</h2>
      <p class="card-sub">Register Number: <strong>${esc(s.register_number)}</strong></p>
      <p class="card-sub">Department: ${esc(s.department)} · Year ${s.year_of_study}</p>
      <p class="card-sub">Mobile (SMS): ${esc(s.phone)} · Email: ${esc(s.email)}</p>
    `;

    if (window.LMS_QR) {
      document.getElementById('stuQrBox').innerHTML = window.LMS_QR.toSvg(s.qr_payload, 145);
      document.getElementById('stuQrText').textContent = s.qr_payload;
    }

    const active = loansRes.active || [];
    const history = loansRes.history || [];
    const overdueCount = active.filter(l => l.is_overdue).length;

    document.getElementById('stBorrowed').textContent = active.length;
    document.getElementById('stOverdue').textContent = overdueCount;
    document.getElementById('stFines').textContent = `Rs.${Number(finesRes.pendingTotal || 0)}`;
    document.getElementById('stReminders').textContent = (notifRes.notifications || []).length;

    const activeBody = document.getElementById('stActiveBody');
    activeBody.innerHTML = active.length
      ? active.map(l => `
          <tr>
            <td><div class="cell-main">${esc(l.book_title)}</div><div class="cell-sub">${esc(l.book_author)}</div></td>
            <td class="cell-date">${fmtDate(l.issue_date)}</td>
            <td class="cell-date ${l.is_overdue ? 'text-danger' : ''}">${fmtDate(l.due_date)}</td>
            <td>${l.is_overdue
              ? `<span class="badge badge--overdue">Overdue ${l.days_overdue}d · Fine Rs.${l.fine_amount}</span>`
              : '<span class="badge badge--issued">Borrowed</span>'}</td>
          </tr>`).join('')
      : '<tr><td colspan="4" style="text-align:center;color:var(--muted)">No books currently borrowed.</td></tr>';

    const histBody = document.getElementById('stHistoryBody');
    histBody.innerHTML = history.length
      ? history.map(l => `
          <tr>
            <td><div class="cell-main">${esc(l.book_title)}</div><div class="cell-sub">${esc(l.book_author)}</div></td>
            <td class="cell-date">${fmtDate(l.issue_date)}</td>
            <td class="cell-date">${fmtDate(l.due_date)}</td>
            <td class="cell-date">${fmtDate(l.return_date)}</td>
            <td><span class="badge badge--${l.status === 'returned' ? 'returned' : l.is_overdue ? 'overdue' : 'issued'}">${esc(l.status)}</span></td>
          </tr>`).join('')
      : '<tr><td colspan="5" style="text-align:center;color:var(--muted)">No borrowing history yet.</td></tr>';

    const finesBody = document.getElementById('stFinesBody');
    const fines = finesRes.fines || [];
    finesBody.innerHTML = fines.length
      ? fines.map(f => `
          <tr>
            <td>${esc(f.book_title)}</td>
            <td>${f.days_overdue}d</td>
            <td><strong>Rs.${Number(f.amount || 0)}</strong></td>
            <td><span class="badge badge--${f.status === 'paid' ? 'returned' : f.status === 'waived' ? 'neutral' : 'overdue'}">${esc(f.status)}</span></td>
          </tr>`).join('')
      : '<tr><td colspan="4" style="text-align:center;color:var(--muted)">No fines on your account.</td></tr>';

    const notifBody = document.getElementById('stNotifBody');
    const notifs = notifRes.notifications || [];
    notifBody.innerHTML = notifs.length
      ? notifs.map(n => `
          <tr>
            <td><div class="cell-main">${esc(n.book_title || 'Library')}</div><div class="cell-sub">${esc(n.type)}</div></td>
            <td style="font-size:12.5px">${esc(n.message)}</td>
            <td class="cell-date">${fmtDate(n.sent_date)}</td>
          </tr>`).join('')
      : '<tr><td colspan="3" style="text-align:center;color:var(--muted)">No reminders sent yet.</td></tr>';
  }

  async function loadCatalog() {
    const q = document.getElementById('stBookSearch').value.trim();
    const cat = document.getElementById('stBookCategory').value;
    const params = new URLSearchParams({ limit: 24, ...(q && { search: q }), ...(cat && { category: cat }) });

    try {
      const data = await api(`/api/student/books?${params}`);
      if (!categoriesLoaded && data.categories) {
        categoriesLoaded = true;
        document.getElementById('stBookCategory').innerHTML = '<option value="">All Categories</option>' +
          data.categories.map(c => `<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('');
      }
      const books = data.books || [];
      document.getElementById('stBooksBody').innerHTML = books.length
        ? books.map(b => `
            <tr>
              <td><div class="cell-main">${esc(b.title)}</div><div class="cell-sub">${esc(b.author)}</div></td>
              <td class="cell-mono">${esc(b.isbn)}</td>
              <td>${esc(b.category_name || '—')}</td>
              <td>${b.available_quantity > 0
                ? `<span class="badge badge--returned">${b.available_quantity} of ${b.total_quantity}</span>`
                : '<span class="badge badge--overdue">Out of stock</span>'}</td>
            </tr>`).join('')
        : '<tr><td colspan="4" style="text-align:center;color:var(--muted)">No matching books found.</td></tr>';
    } catch (_) { /* handled */ }
  }

  document.addEventListener('DOMContentLoaded', () => {
    const sidebar = document.getElementById('sidebar');
    const scrim = document.getElementById('sidebarScrim');
    document.getElementById('menuBtn').addEventListener('click', () => {
      sidebar.classList.add('is-open');
      scrim.classList.add('is-open');
    });
    scrim.addEventListener('click', () => {
      sidebar.classList.remove('is-open');
      scrim.classList.remove('is-open');
    });

    document.querySelectorAll('[data-stab]').forEach(btn => {
      btn.addEventListener('click', () => {
        switchTab(btn.dataset.stab);
        sidebar.classList.remove('is-open');
        scrim.classList.remove('is-open');
      });
    });

    document.getElementById('stBookSearch').addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(loadCatalog, 300);
    });
    document.getElementById('stBookCategory').addEventListener('change', loadCatalog);

    document.getElementById('stuLogoutBtn').addEventListener('click', async () => {
      await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
      window.location.replace('/login.html?role=student');
    });

    const pwdModal = document.getElementById('pwdModal');
    document.getElementById('openPwdModalBtn').addEventListener('click', () => pwdModal.classList.add('is-open'));
    document.getElementById('pwdCloseBtn').addEventListener('click', () => pwdModal.classList.remove('is-open'));
    document.getElementById('pwdCancelBtn').addEventListener('click', () => pwdModal.classList.remove('is-open'));
    document.getElementById('pwdForm').addEventListener('submit', async e => {
      e.preventDefault();
      const msg = document.getElementById('pwdMsg');
      msg.textContent = '';
      try {
        const res = await api('/api/student/change-password', {
          method: 'POST',
          body: {
            current_password: document.getElementById('curPwd').value,
            new_password: document.getElementById('newPwd').value
          }
        });
        msg.textContent = res.message;
        msg.style.color = 'var(--success-600)';
        e.target.reset();
        setTimeout(() => pwdModal.classList.remove('is-open'), 900);
      } catch (err) {
        msg.textContent = err.message;
        msg.style.color = 'var(--danger-600)';
      }
    });

    loadStudentData().catch(() => {});
  });
})();
