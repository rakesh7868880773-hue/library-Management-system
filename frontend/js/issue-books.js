'use strict';

(function () {
  const { api, escapeHtml, formatDate, daysLate, showToast } = window.LMS;

  let selectedBookId    = null;
  let selectedStudentId = null;
  let bookDebounce      = null;
  let studentDebounce   = null;

  const issueForm       = document.getElementById('issueForm');
  const issueBookInput  = document.getElementById('issueBook');
  const issueBookIdEl   = document.getElementById('issueBookId');
  const bookDropdown    = document.getElementById('bookDropdown');
  const bookPreview     = document.getElementById('bookPreview');

  const issueStudentInput  = document.getElementById('issueStudent');
  const issueStudentIdEl   = document.getElementById('issueStudentId');
  const studentDropdown    = document.getElementById('studentDropdown');
  const studentPreview     = document.getElementById('studentPreview');

  const issueDays          = document.getElementById('issueDays');
  const previewIssueDate   = document.getElementById('previewIssueDate');
  const previewDueDate     = document.getElementById('previewDueDate');
  const issueSubmitBtn     = document.getElementById('issueSubmitBtn');

  document.addEventListener('DOMContentLoaded', () => {
    loadRecentIssues();
    updateDatePreview();
    bindEvents();
  });

  function selectBook(b) {
    selectedBookId = b.id;
    issueBookIdEl.value = b.id;
    issueBookInput.value = b.title;
    hideDropdown(bookDropdown);
    bookPreview.innerHTML = `
      <div class="preview-chip preview-chip--book">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"></path><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"></path></svg>
        <span>${escapeHtml(b.title)}</span>
        <span class="preview-sub">${escapeHtml(b.author)} · ${b.available_quantity} available</span>
      </div>`;
    bookPreview.classList.remove('hidden');
  }

  function selectStudent(s) {
    selectedStudentId = s.id;
    issueStudentIdEl.value = s.id;
    issueStudentInput.value = s.name;
    hideDropdown(studentDropdown);
    studentPreview.innerHTML = `
      <div class="preview-chip preview-chip--student">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle></svg>
        <span>${escapeHtml(s.name)}</span>
        <span class="preview-sub">${escapeHtml(s.register_number)} · ${escapeHtml(s.department)}</span>
      </div>`;
    studentPreview.classList.remove('hidden');
  }

  function bindEvents() {
    issueBookInput.addEventListener('input', () => {
      clearTimeout(bookDebounce);
      clearBookSelection();
      const q = issueBookInput.value.trim();
      if (q.length < 2) { hideDropdown(bookDropdown); return; }
      bookDebounce = setTimeout(() => searchBooks(q), 300);
    });

    issueStudentInput.addEventListener('input', () => {
      clearTimeout(studentDebounce);
      clearStudentSelection();
      const q = issueStudentInput.value.trim();
      if (q.length < 2) { hideDropdown(studentDropdown); return; }
      studentDebounce = setTimeout(() => searchStudents(q), 300);
    });

    const scanBookBtn = document.getElementById('scanBookQrBtn');
    if (scanBookBtn && window.LMS_QR) {
      scanBookBtn.addEventListener('click', () => {
        window.LMS_QR.openScannerModal({
          title: 'Scan Book QR / ISBN',
          placeholder: 'e.g. LMS:BOOK:9780262046305 or 9780262046305',
          onScan: async (code) => {
            try {
              const data = await api(`/api/books/lookup?code=${encodeURIComponent(code)}`);
              if (Number(data.book.available_quantity) < 1) {
                showToast(`No copies of "${data.book.title}" are available right now.`, 'error');
                return;
              }
              selectBook(data.book);
              showToast(`Selected "${data.book.title}".`, 'success', 'QR Matched');
            } catch (err) {
              showToast(err.message, 'error', 'Book lookup failed');
            }
          }
        });
      });
    }

    const scanStudentBtn = document.getElementById('scanStudentQrBtn');
    if (scanStudentBtn && window.LMS_QR) {
      scanStudentBtn.addEventListener('click', () => {
        window.LMS_QR.openScannerModal({
          title: 'Scan Student QR / Register Number',
          placeholder: 'e.g. LMS:STUDENT:CS2021001 or CS2021001',
          onScan: async (code) => {
            try {
              const data = await api(`/api/students/lookup?code=${encodeURIComponent(code)}`);
              selectStudent(data.student);
              showToast(`Selected ${data.student.name} (${data.student.register_number}).`, 'success', 'QR Matched');
            } catch (err) {
              showToast(err.message, 'error', 'Student lookup failed');
            }
          }
        });
      });
    }

    document.addEventListener('click', e => {
      if (!bookDropdown.contains(e.target) && e.target !== issueBookInput) hideDropdown(bookDropdown);
      if (!studentDropdown.contains(e.target) && e.target !== issueStudentInput) hideDropdown(studentDropdown);
    });

    issueBookInput.addEventListener('keydown', e => { if (e.key === 'Escape') hideDropdown(bookDropdown); });
    issueStudentInput.addEventListener('keydown', e => { if (e.key === 'Escape') hideDropdown(studentDropdown); });

    issueDays.addEventListener('change', updateDatePreview);
    issueForm.addEventListener('submit', handleIssue);
  }

  function updateDatePreview() {
    const today = new Date();
    const due   = new Date();
    due.setDate(due.getDate() + Number(issueDays.value));

    const fmt = d => d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    previewIssueDate.textContent = fmt(today);
    previewDueDate.textContent   = fmt(due);
  }

  /* ---- Book search ---- */
  async function searchBooks(q) {
    try {
      const data = await api(`/api/books?search=${encodeURIComponent(q)}&limit=8`);
      const books = (data.books || []).filter(b => Number(b.available_quantity) > 0);
      renderBookDropdown(books, q);
    } catch (_) { hideDropdown(bookDropdown); }
  }

  function renderBookDropdown(books, q) {
    if (!books.length) {
      bookDropdown.innerHTML = `<div class="ac-empty">No available books found for "${escapeHtml(q)}"</div>`;
      showDropdown(bookDropdown);
      return;
    }
    bookDropdown.innerHTML = books.map(b => `
      <div class="ac-item" data-id="${b.id}"
           data-title="${escapeHtml(b.title)}"
           data-author="${escapeHtml(b.author)}"
           data-avail="${b.available_quantity}">
        <div class="ac-main">${escapeHtml(b.title)}</div>
        <div class="ac-sub">${escapeHtml(b.author)} &nbsp;·&nbsp;
          <span class="${Number(b.available_quantity) > 0 ? 'text-success' : 'text-danger'}">
            ${b.available_quantity} available
          </span>
        </div>
      </div>`).join('');
    showDropdown(bookDropdown);

    bookDropdown.querySelectorAll('.ac-item').forEach(item => {
      item.addEventListener('click', () => {
        selectBook({
          id: item.dataset.id,
          title: item.dataset.title,
          author: item.dataset.author,
          available_quantity: item.dataset.avail
        });
      });
    });
  }

  /* ---- Student search ---- */
  async function searchStudents(q) {
    try {
      const data = await api(`/api/students?search=${encodeURIComponent(q)}&limit=8`);
      renderStudentDropdown(data.students || []);
    } catch (_) { hideDropdown(studentDropdown); }
  }

  function renderStudentDropdown(students) {
    if (!students.length) {
      studentDropdown.innerHTML = `<div class="ac-empty">No students found</div>`;
      showDropdown(studentDropdown);
      return;
    }
    studentDropdown.innerHTML = students.map(s => `
      <div class="ac-item" data-id="${s.id}"
           data-name="${escapeHtml(s.name)}"
           data-reg="${escapeHtml(s.register_number)}"
           data-dept="${escapeHtml(s.department)}">
        <div class="ac-main">${escapeHtml(s.name)}</div>
        <div class="ac-sub">${escapeHtml(s.register_number)} &nbsp;·&nbsp; ${escapeHtml(s.department)}</div>
      </div>`).join('');
    showDropdown(studentDropdown);

    studentDropdown.querySelectorAll('.ac-item').forEach(item => {
      item.addEventListener('click', () => {
        selectStudent({
          id: item.dataset.id,
          name: item.dataset.name,
          register_number: item.dataset.reg,
          department: item.dataset.dept
        });
      });
    });
  }

  function clearBookSelection() {
    selectedBookId = null;
    issueBookIdEl.value = '';
    bookPreview.classList.add('hidden');
  }
  function clearStudentSelection() {
    selectedStudentId = null;
    issueStudentIdEl.value = '';
    studentPreview.classList.add('hidden');
  }
  function showDropdown(el) { el.classList.remove('hidden'); }
  function hideDropdown(el) { el.classList.add('hidden'); }

  /* ---- Submit issue ---- */
  async function handleIssue(e) {
    e.preventDefault();

    if (!selectedBookId) {
      showToast('Please search for and select a book.', 'error', 'Book required');
      issueBookInput.focus();
      return;
    }
    if (!selectedStudentId) {
      showToast('Please search for and select a student.', 'error', 'Student required');
      issueStudentInput.focus();
      return;
    }

    issueSubmitBtn.disabled = true;
    issueSubmitBtn.classList.add('is-loading');

    try {
      const data = await api('/api/issues', {
        method: 'POST',
        body: { book_id: selectedBookId, student_id: selectedStudentId, due_days: Number(issueDays.value) }
      });
      const issue = data.issue;
      showToast(
        `"${issue.book_title}" issued to ${issue.student_name}. Due: ${formatDate(issue.due_date)}.`,
        'success', 'Book issued'
      );
      issueForm.reset();
      clearBookSelection();
      clearStudentSelection();
      issueBookInput.value = '';
      issueStudentInput.value = '';
      updateDatePreview();
      loadRecentIssues();
    } catch (err) {
      showToast(err.message, 'error', 'Issue failed');
    } finally {
      issueSubmitBtn.disabled = false;
      issueSubmitBtn.classList.remove('is-loading');
    }
  }

  /* ---- Recent issues ---- */
  async function loadRecentIssues() {
    const loading  = document.getElementById('recentLoading');
    const empty    = document.getElementById('recentEmpty');
    const tableWrap= document.getElementById('recentTableWrap');
    const tbody    = document.getElementById('recentTableBody');

    loading.classList.remove('hidden');
    tableWrap.classList.add('hidden');
    empty.classList.add('hidden');

    try {
      const data = await api('/api/issues?status=issued&limit=10');
      const issues = data.issues || [];
      loading.classList.add('hidden');

      if (!issues.length) { empty.classList.remove('hidden'); return; }

      tbody.innerHTML = issues.map(issue => {
        const late = daysLate(issue.due_date);
        const badge = late > 0
          ? `<span class="badge badge--overdue">Overdue ${late}d</span>`
          : `<span class="badge badge--issued">Issued</span>`;
        return `
          <tr>
            <td>
              <div class="cell-main">${escapeHtml(issue.student_name)}</div>
              <div class="cell-sub">${escapeHtml(issue.register_number)}</div>
            </td>
            <td>
              <div class="cell-main">${escapeHtml(issue.book_title)}</div>
              <div class="cell-sub">${escapeHtml(issue.book_author)}</div>
            </td>
            <td class="cell-date">${formatDate(issue.due_date)}</td>
            <td>${badge}</td>
          </tr>`;
      }).join('');

      tableWrap.classList.remove('hidden');
    } catch (err) {
      loading.classList.add('hidden');
      empty.classList.remove('hidden');
    }
  }
})();
