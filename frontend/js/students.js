'use strict';

(function () {
  const { api, escapeHtml, formatDate, showToast, confirmAction, initials } = window.LMS;

  let currentPage = 1;
  let currentSearch = '';
  let currentDept = '';
  let currentYear = '';
  let debounceTimer = null;
  let loadedStudents = [];

  const searchInput      = document.getElementById('searchInput');
  const deptFilter       = document.getElementById('deptFilter');
  const yearFilter       = document.getElementById('yearFilter');
  const tableLoading     = document.getElementById('tableLoading');
  const emptyState       = document.getElementById('emptyState');
  const tableWrap        = document.getElementById('tableWrap');
  const tableBody        = document.getElementById('tableBody');
  const paginationEl     = document.getElementById('pagination');
  const studentCountLabel= document.getElementById('studentCountLabel');

  const studentModal     = document.getElementById('studentModal');
  const studentModalTitle= document.getElementById('studentModalTitle');
  const studentForm      = document.getElementById('studentForm');
  const studentId        = document.getElementById('studentId');
  const studentName      = document.getElementById('studentName');
  const studentRegNo     = document.getElementById('studentRegNo');
  const studentDept      = document.getElementById('studentDept');
  const studentEmail     = document.getElementById('studentEmail');
  const studentPhone     = document.getElementById('studentPhone');
  const studentYear      = document.getElementById('studentYear');
  const studentPassword  = document.getElementById('studentPassword');
  const studentActive    = document.getElementById('studentActive');
  const studentSaveBtn   = document.getElementById('studentSaveBtn');
  const studentSaveLabel = studentSaveBtn.querySelector('.btn-label');

  const detailModal      = document.getElementById('studentDetailModal');
  const detailBody       = document.getElementById('studentDetailBody');
  const importModal      = document.getElementById('importModal');
  const importForm       = document.getElementById('importForm');
  const importCsvFile    = document.getElementById('importCsvFile');
  const importCsvText    = document.getElementById('importCsvText');

  document.addEventListener('DOMContentLoaded', init);

  async function init() {
    await loadDepartments();
    loadStudents();
    bindEvents();
  }

  function bindEvents() {
    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        currentSearch = searchInput.value.trim();
        currentPage = 1;
        loadStudents();
      }, 350);
    });

    deptFilter.addEventListener('change', () => {
      currentDept = deptFilter.value;
      currentPage = 1;
      loadStudents();
    });

    yearFilter.addEventListener('change', () => {
      currentYear = yearFilter.value;
      currentPage = 1;
      loadStudents();
    });

    document.getElementById('addStudentBtn').addEventListener('click', () => openModal());
    document.getElementById('emptyAddBtn').addEventListener('click', () => openModal());
    document.getElementById('studentModalClose').addEventListener('click', closeModal);
    document.getElementById('studentCancelBtn').addEventListener('click', closeModal);
    studentModal.addEventListener('click', e => { if (e.target === studentModal) closeModal(); });

    document.getElementById('detailCloseBtn').addEventListener('click', () => detailModal.classList.remove('is-open'));
    detailModal.addEventListener('click', e => { if (e.target === detailModal) detailModal.classList.remove('is-open'); });

    document.getElementById('importStudentsBtn').addEventListener('click', () => importModal.classList.add('is-open'));
    document.getElementById('importCloseBtn').addEventListener('click', () => importModal.classList.remove('is-open'));
    document.getElementById('importCancelBtn').addEventListener('click', () => importModal.classList.remove('is-open'));
    importModal.addEventListener('click', e => { if (e.target === importModal) importModal.classList.remove('is-open'); });

    document.getElementById('loadSampleCsvBtn').addEventListener('click', () => {
      importCsvText.value = [
        'register_number,name,department,email,phone,year_of_study',
        'CS2024011,Divya Krishnan,Computer Science,divya.k@college.edu,9876511101,1',
        'EC2024012,Rohan Das,Electronics,rohan.das@college.edu,9876511102,2'
      ].join('\n');
    });

    importCsvFile.addEventListener('change', async () => {
      const file = importCsvFile.files?.[0];
      if (!file) return;
      importCsvText.value = await file.text();
    });

    importForm.addEventListener('submit', handleImport);

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') {
        closeModal();
        detailModal.classList.remove('is-open');
        importModal.classList.remove('is-open');
      }
    });

    studentForm.addEventListener('submit', handleSave);
  }

  async function loadDepartments() {
    try {
      const data = await api('/api/students/departments');
      const depts = data.departments || [];
      const deptList = document.getElementById('deptList');

      depts.forEach(d => {
        const opt = document.createElement('option');
        opt.value = d;
        deptFilter.appendChild(opt.cloneNode(true));
        if (deptList) deptList.appendChild(opt);
      });
    } catch (_) { /* non-fatal */ }
  }

  async function loadStudents() {
    setLoading(true);

    const params = new URLSearchParams({
      page:  currentPage,
      limit: 20,
      ...(currentSearch && { search:     currentSearch }),
      ...(currentDept   && { department: currentDept }),
      ...(currentYear   && { year:       currentYear })
    });

    try {
      const data = await api(`/api/students?${params}`);
      loadedStudents = data.students || [];
      renderStudents(loadedStudents, data.pagination);
    } catch (err) {
      showToast(err.message, 'error', 'Could not load students');
      setLoading(false);
      showEmpty('Could not load students', 'Make sure the server is running and try refreshing.');
    }
  }

  function setLoading(on) {
    tableLoading.classList.toggle('hidden', !on);
    tableWrap.classList.add('hidden');
    emptyState.classList.add('hidden');
    paginationEl.classList.add('hidden');
  }

  function showEmpty(title, text) {
    tableLoading.classList.add('hidden');
    tableWrap.classList.add('hidden');
    emptyState.classList.remove('hidden');
    document.getElementById('emptyTitle').textContent = title;
    document.getElementById('emptyText').textContent  = text;
  }

  function yearSuffix(y) {
    if (y === 1) return '1st';
    if (y === 2) return '2nd';
    if (y === 3) return '3rd';
    return y + 'th';
  }

  function renderStudents(students, pagination) {
    tableLoading.classList.add('hidden');

    if (!students.length) {
      showEmpty('No students found',
        currentSearch || currentDept || currentYear
          ? 'Try adjusting your search or filters.'
          : 'Add your first student using the button above.');
      studentCountLabel.textContent = '0 students';
      return;
    }

    const total = pagination ? pagination.total : students.length;
    studentCountLabel.textContent = `${total.toLocaleString('en-IN')} ${total === 1 ? 'student' : 'students'}`;

    tableBody.innerHTML = students.map(s => {
      const active = Number(s.active_issues || 0);
      const badge  = active > 0
        ? `<span class="badge badge--issued">${active} issued</span>`
        : `<span class="badge badge--neutral">None</span>`;
      const statusPill = s.active === false
        ? `<span class="badge badge--overdue" style="margin-left:6px">Disabled</span>`
        : '';

      return `
        <tr>
          <td>
            <div class="cell-with-avatar">
              <div class="row-avatar">${escapeHtml(initials(s.name))}</div>
              <div>
                <div class="cell-main">${escapeHtml(s.name)}${statusPill}</div>
              </div>
            </div>
          </td>
          <td><span class="cell-mono">${escapeHtml(s.register_number)}</span></td>
          <td>${escapeHtml(s.department)}</td>
          <td>${yearSuffix(s.year_of_study)} Year</td>
          <td>
            <div class="cell-main">${escapeHtml(s.email)}</div>
            <div class="cell-sub">${escapeHtml(s.phone)}</div>
          </td>
          <td>${badge}</td>
          <td>
            <div class="action-btns">
              <button class="btn btn-ghost btn-sm" data-action="view" data-id="${s.id}" title="View Details &amp; QR">Details / QR</button>
              <button class="btn btn-ghost btn-sm" data-action="edit" data-id="${s.id}" title="Edit">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg>
                Edit
              </button>
              <button class="btn btn-sm btn-danger-ghost" data-action="delete" data-id="${s.id}" data-name="${escapeHtml(s.name)}" title="Delete">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>
              </button>
            </div>
          </td>
        </tr>`;
    }).join('');

    tableWrap.classList.remove('hidden');
    renderPagination(pagination);
  }

  function renderPagination(p) {
    if (!p || p.pages <= 1) { paginationEl.classList.add('hidden'); return; }

    let html = `<div class="page-info">Page ${p.page} of ${p.pages} &nbsp;·&nbsp; ${p.total.toLocaleString('en-IN')} total</div><div class="page-btns">`;
    html += `<button class="btn btn-ghost btn-sm" data-pg="${p.page - 1}" ${p.page <= 1 ? 'disabled' : ''}>← Prev</button>`;
    const start = Math.max(1, p.page - 2), end = Math.min(p.pages, p.page + 2);
    for (let i = start; i <= end; i++) {
      html += `<button class="btn btn-sm ${i === p.page ? 'btn-primary' : 'btn-ghost'}" data-pg="${i}">${i}</button>`;
    }
    html += `<button class="btn btn-ghost btn-sm" data-pg="${p.page + 1}" ${p.page >= p.pages ? 'disabled' : ''}>Next →</button></div>`;

    paginationEl.innerHTML = html;
    paginationEl.classList.remove('hidden');
    paginationEl.querySelectorAll('[data-pg]').forEach(btn => {
      btn.addEventListener('click', () => {
        currentPage = Number(btn.dataset.pg);
        loadStudents();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  async function openDetailsModal(id) {
    try {
      const data = await api(`/api/students/${id}`);
      const s = data.student;
      const active = data.activeIssues || [];
      const qrCode = `LMS:STUDENT:${s.register_number}`;
      const qrSvg = window.LMS_QR ? window.LMS_QR.toSvg(qrCode, 140) : '';

      detailBody.innerHTML = `
        <div class="student-pass-card" style="padding:0 0 18px;border-bottom:1px solid var(--border)">
          <div>
            <h4 style="font-size:18px;margin-bottom:6px">${escapeHtml(s.name)}</h4>
            <p class="card-sub">Register No: <code>${escapeHtml(s.register_number)}</code></p>
            <p class="card-sub">Department: ${escapeHtml(s.department)} · Year ${s.year_of_study}</p>
            <p class="card-sub">Phone: ${escapeHtml(s.phone)} · Email: ${escapeHtml(s.email)}</p>
            <p class="card-sub" style="margin-top:8px">
              Pending Fines: <strong class="${s.pending_fines > 0 ? 'text-danger' : 'text-success'}">Rs.${Number(s.pending_fines || 0)}</strong>
            </p>
          </div>
          <div style="text-align:center">
            <div class="qr-box">${qrSvg}</div>
            <div class="qr-code-text" style="display:block">${escapeHtml(qrCode)}</div>
          </div>
        </div>
        <h4 style="margin:14px 0 8px;font-size:14px">Currently Borrowed (${active.length})</h4>
        ${active.length
          ? active.map(i => `
              <div style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;margin-bottom:6px;display:flex;justify-content:space-between;gap:10px">
                <div>
                  <strong>${escapeHtml(i.book_title)}</strong>
                  <div class="cell-sub">Issued ${formatDate(i.issue_date)} · Due ${formatDate(i.due_date)}</div>
                </div>
                <div>
                  ${i.days_overdue > 0
                    ? `<span class="badge badge--overdue">${i.days_overdue}d late (Rs.${i.accrued_fine})</span>`
                    : `<span class="badge badge--issued">On time</span>`}
                </div>
              </div>`).join('')
          : '<p class="card-sub">No active borrowed books.</p>'}
      `;
      detailModal.classList.add('is-open');
    } catch (err) {
      showToast(err.message, 'error', 'Could not load student details');
    }
  }

  function parseCsv(text) {
    const lines = String(text || '')
      .split(/\r?\n/)
      .map(l => l.trim())
      .filter(Boolean);
    if (!lines.length) return [];

    const first = lines[0].toLowerCase();
    const startIdx = first.includes('register_number') ? 1 : 0;
    const rows = [];
    for (let i = startIdx; i < lines.length; i += 1) {
      const cols = lines[i].split(',').map(c => c.trim());
      if (cols.length < 6) continue;
      rows.push({
        register_number: cols[0],
        name: cols[1],
        department: cols[2],
        email: cols[3],
        phone: cols[4],
        year_of_study: Number(cols[5]) || 1
      });
    }
    return rows;
  }

  async function handleImport(e) {
    e.preventDefault();
    const students = parseCsv(importCsvText.value);
    if (!students.length) {
      showToast('Enter at least one valid CSV row.', 'error');
      return;
    }

    try {
      const res = await api('/api/students/import', {
        method: 'POST',
        body: {
          students,
          update_existing: document.getElementById('importUpdateExisting').checked
        }
      });
      showToast(res.message, 'success', 'Import complete');
      importModal.classList.remove('is-open');
      loadStudents();
    } catch (err) {
      showToast(err.message, 'error', 'Import failed');
    }
  }

  document.addEventListener('click', async e => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;

    if (btn.dataset.action === 'view') {
      await openDetailsModal(btn.dataset.id);
    }
    if (btn.dataset.action === 'edit') {
      await openModal(btn.dataset.id);
    }
    if (btn.dataset.action === 'delete') {
      const name = btn.dataset.name;
      const ok = await confirmAction({
        title: `Delete "${name}"?`,
        message: 'This will permanently remove the student record. This cannot be undone.',
        confirmText: 'Delete Student',
        danger: true
      });
      if (!ok) return;
      try {
        await api(`/api/students/${btn.dataset.id}`, { method: 'DELETE' });
        showToast(`${name} removed.`, 'success', 'Student deleted');
        loadStudents();
      } catch (err) {
        showToast(err.message, 'error', 'Delete failed');
      }
    }
  });

  async function openModal(id = null) {
    studentForm.reset();
    studentId.value = '';
    studentActive.checked = true;
    studentPassword.placeholder = 'Defaults to register number';
    studentSaveLabel.textContent = 'Save Student';
    studentModalTitle.textContent = id ? 'Edit Student' : 'Add Student';

    if (id) {
      try {
        const data = await api(`/api/students/${id}`);
        const s = data.student;
        studentId.value    = s.id;
        studentName.value  = s.name;
        studentRegNo.value = s.register_number;
        studentDept.value  = s.department;
        studentEmail.value = s.email;
        studentPhone.value = s.phone;
        studentYear.value  = s.year_of_study;
        studentActive.checked = s.active !== false;
        studentPassword.placeholder = 'Leave blank to keep existing password';
        studentSaveLabel.textContent = 'Update Student';
      } catch (err) {
        showToast(err.message, 'error', 'Could not load student');
        return;
      }
    }

    studentModal.classList.add('is-open');
    studentName.focus();
  }

  function closeModal() {
    studentModal.classList.remove('is-open');
  }

  async function handleSave(e) {
    e.preventDefault();

    const isEdit = !!studentId.value;
    const payload = {
      register_number: studentRegNo.value.trim(),
      name:            studentName.value.trim(),
      department:      studentDept.value.trim(),
      email:           studentEmail.value.trim(),
      phone:           studentPhone.value.trim(),
      year_of_study:   Number(studentYear.value),
      active:          studentActive.checked
    };
    if (studentPassword.value.trim()) {
      payload.password = studentPassword.value.trim();
    }

    studentSaveBtn.disabled = true;
    studentSaveBtn.classList.add('is-loading');

    try {
      if (isEdit) {
        await api(`/api/students/${studentId.value}`, { method: 'PUT', body: payload });
        showToast(`${payload.name} updated.`, 'success', 'Student updated');
      } else {
        await api('/api/students', { method: 'POST', body: payload });
        showToast(`${payload.name} added.`, 'success', 'Student added');
      }
      closeModal();
      loadStudents();
    } catch (err) {
      showToast(err.message, 'error', isEdit ? 'Update failed' : 'Add failed');
    } finally {
      studentSaveBtn.disabled = false;
      studentSaveBtn.classList.remove('is-loading');
    }
  }
})();
