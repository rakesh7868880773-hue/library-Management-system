'use strict';

(function () {
  const { api, escapeHtml, showToast, confirmAction } = window.LMS;

  const PERM_LABELS = {
    manage_books: 'Manage Books',
    manage_categories: 'Manage Categories',
    manage_students: 'Manage Students',
    issue_return: 'Issue & Return Books',
    send_reminders: 'Send SMS Reminders',
    manage_fines: 'Manage Fines',
    view_reports: 'View Reports',
    manage_staff: 'Manage Staff'
  };

  let staffList = [];
  const staffModal = document.getElementById('staffModal');
  const staffForm = document.getElementById('staffForm');
  const staffId = document.getElementById('staffId');
  const staffName = document.getElementById('staffName');
  const staffUsername = document.getElementById('staffUsername');
  const staffRole = document.getElementById('staffRole');
  const staffPassword = document.getElementById('staffPassword');
  const staffEmail = document.getElementById('staffEmail');
  const staffPhone = document.getElementById('staffPhone');
  const staffActive = document.getElementById('staffActive');
  const permGrid = document.getElementById('permGrid');

  document.addEventListener('DOMContentLoaded', () => {
    renderPermCheckboxes(['manage_books', 'manage_students', 'issue_return', 'send_reminders', 'manage_fines', 'view_reports']);
    loadStaff();

    document.getElementById('addStaffBtn').addEventListener('click', () => openModal());
    document.getElementById('staffModalClose').addEventListener('click', () => staffModal.classList.remove('is-open'));
    document.getElementById('staffCancelBtn').addEventListener('click', () => staffModal.classList.remove('is-open'));
    staffForm.addEventListener('submit', handleSave);
    staffRole.addEventListener('change', () => {
      if (staffRole.value === 'admin') {
        renderPermCheckboxes(Object.keys(PERM_LABELS));
      }
    });
  });

  function renderPermCheckboxes(selected) {
    const sel = new Set(selected || []);
    permGrid.innerHTML = Object.entries(PERM_LABELS).map(([key, label]) => `
      <label class="perm-item">
        <input type="checkbox" name="perm" value="${key}" ${sel.has(key) ? 'checked' : ''}>
        <span>${escapeHtml(label)}</span>
      </label>
    `).join('');
  }

  async function loadStaff() {
    const tbody = document.getElementById('staffTableBody');
    try {
      const data = await api('/api/staff');
      staffList = data.staff || [];
      tbody.innerHTML = staffList.map(m => `
        <tr>
          <td>
            <div class="cell-main">${escapeHtml(m.full_name)}</div>
            <div class="cell-sub">${escapeHtml(m.email || m.phone || '—')}</div>
          </td>
          <td class="cell-mono">${escapeHtml(m.username)}</td>
          <td><span class="badge badge--${m.role === 'admin' ? 'issued' : 'neutral'}">${escapeHtml(m.role)}</span></td>
          <td style="font-size:12px;max-width:260px">${escapeHtml((m.permissions || []).join(', '))}</td>
          <td><span class="badge badge--${m.active ? 'returned' : 'overdue'}">${m.active ? 'Active' : 'Disabled'}</span></td>
          <td>
            <div class="action-btns">
              <button type="button" class="btn btn-ghost btn-sm" data-edit="${m.id}">Edit</button>
              <button type="button" class="btn btn-sm btn-danger-ghost" data-del="${m.id}" data-name="${escapeHtml(m.full_name)}">Delete</button>
            </div>
          </td>
        </tr>
      `).join('');
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-danger">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  function openModal(member = null) {
    staffForm.reset();
    staffId.value = member ? member.id : '';
    document.getElementById('staffModalTitle').textContent = member ? 'Edit Staff Account' : 'Add Staff Account';
    staffUsername.disabled = Boolean(member);

    if (member) {
      staffName.value = member.full_name;
      staffUsername.value = member.username;
      staffRole.value = member.role;
      staffEmail.value = member.email || '';
      staffPhone.value = member.phone || '';
      staffActive.checked = member.active !== false;
      staffPassword.required = false;
      staffPassword.placeholder = 'Leave blank to keep current password';
      renderPermCheckboxes(member.permissions);
    } else {
      staffPassword.required = true;
      staffPassword.placeholder = 'Min 6 characters';
      staffRole.value = 'librarian';
      staffActive.checked = true;
      renderPermCheckboxes(['manage_books', 'manage_students', 'issue_return', 'send_reminders', 'manage_fines', 'view_reports']);
    }

    staffModal.classList.add('is-open');
  }

  async function handleSave(e) {
    e.preventDefault();
    const permissions = Array.from(permGrid.querySelectorAll('input[name="perm"]:checked')).map(i => i.value);
    const payload = {
      full_name: staffName.value.trim(),
      username: staffUsername.value.trim(),
      role: staffRole.value,
      email: staffEmail.value.trim() || null,
      phone: staffPhone.value.trim() || null,
      active: staffActive.checked,
      permissions
    };
    if (staffPassword.value) payload.password = staffPassword.value;

    try {
      if (staffId.value) {
        await api(`/api/staff/${staffId.value}`, { method: 'PUT', body: payload });
        showToast('Staff account updated.', 'success');
      } else {
        await api('/api/staff', { method: 'POST', body: payload });
        showToast('Staff account created.', 'success');
      }
      staffModal.classList.remove('is-open');
      loadStaff();
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  document.addEventListener('click', async e => {
    const editBtn = e.target.closest('[data-edit]');
    if (editBtn) {
      const m = staffList.find(x => String(x.id) === String(editBtn.dataset.edit));
      if (m) openModal(m);
      return;
    }

    const delBtn = e.target.closest('[data-del]');
    if (delBtn) {
      const ok = await confirmAction({
        title: `Delete "${delBtn.dataset.name}"?`,
        message: 'This staff account will permanently lose access.',
        confirmText: 'Delete',
        danger: true
      });
      if (!ok) return;
      try {
        await api(`/api/staff/${delBtn.dataset.del}`, { method: 'DELETE' });
        showToast('Staff account deleted.', 'success');
        loadStaff();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });
})();
