'use strict';

(function () {
  const { api, escapeHtml, formatDate, daysLate, showToast, confirmAction } = window.LMS;

  let currentPage   = 1;
  let currentSearch = '';
  let currentStatus = 'issued';
  let debounceTimer = null;

  const searchInput      = document.getElementById('searchInput');
  const statusFilter     = document.getElementById('statusFilter');
  const tableLoading     = document.getElementById('tableLoading');
  const emptyState       = document.getElementById('emptyState');
  const tableWrap        = document.getElementById('tableWrap');
  const tableBody        = document.getElementById('tableBody');
  const paginationEl     = document.getElementById('pagination');
  const returnsCountLabel= document.getElementById('returnsCountLabel');

  document.addEventListener('DOMContentLoaded', () => {
    loadIssues();
    bindEvents();
  });

  function bindEvents() {
    searchInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        currentSearch = searchInput.value.trim();
        currentPage = 1;
        loadIssues();
      }, 350);
    });

    statusFilter.addEventListener('change', () => {
      currentStatus = statusFilter.value;
      currentPage = 1;
      loadIssues();
    });

    const scanBtn = document.getElementById('scanReturnQrBtn');
    if (scanBtn && window.LMS_QR) {
      scanBtn.addEventListener('click', () => {
        window.LMS_QR.openScannerModal({
          title: 'Scan Student or Book QR',
          placeholder: 'e.g. LMS:STUDENT:CS2021001 or LMS:BOOK:9780262046305',
          onScan: code => {
            const clean = String(code || '').replace(/^LMS:(STUDENT|BOOK):/i, '').trim();
            searchInput.value = clean;
            currentSearch = clean;
            currentPage = 1;
            loadIssues();
          }
        });
      });
    }
  }

  async function loadIssues() {
    setLoading(true);

    const params = new URLSearchParams({
      page:  currentPage,
      limit: 20,
      ...(currentSearch && { search: currentSearch }),
      ...(currentStatus && { status: currentStatus })
    });

    try {
      const data = await api(`/api/issues?${params}`);
      renderIssues(data.issues || [], data.pagination);
    } catch (err) {
      showToast(err.message, 'error', 'Could not load records');
      setLoading(false);
      showEmpty('Could not load records', 'Make sure the server is running and try refreshing.');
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

  function renderIssues(issues, pagination) {
    tableLoading.classList.add('hidden');

    if (!issues.length) {
      showEmpty('No records found',
        currentStatus === 'issued'  ? 'No books are currently issued.' :
        currentStatus === 'overdue' ? 'No books are overdue. Great work!' :
        'No records match your search.');
      returnsCountLabel.textContent = '0 records';
      return;
    }

    const total = pagination ? pagination.total : issues.length;
    returnsCountLabel.textContent = `${total.toLocaleString('en-IN')} ${total === 1 ? 'record' : 'records'}`;

    tableBody.innerHTML = issues.map(issue => {
      const late = issue.status === 'issued' ? daysLate(issue.due_date) : 0;
      const fine = Number(issue.fine_amount || 0);
      let statusBadge;
      if (issue.status === 'returned') {
        statusBadge = `<span class="badge badge--returned">Returned</span>` +
          (fine > 0 ? `<div class="cell-sub text-danger">Fine: Rs.${fine}</div>` : '');
      } else if (late > 0) {
        statusBadge = `<span class="badge badge--overdue">Overdue ${late}d</span>` +
          (fine > 0 ? `<div class="cell-sub text-danger">Fine: Rs.${fine}</div>` : '');
      } else {
        statusBadge = `<span class="badge badge--issued">Issued</span>`;
      }

      const actionBtn = issue.status === 'issued'
        ? `<div class="action-btns">
             <button class="btn btn-sm btn-success" data-action="return" data-id="${issue.id}"
               data-fine="${fine}"
               data-book="${escapeHtml(issue.book_title)}" data-student="${escapeHtml(issue.student_name)}">
               Return
             </button>
             <button class="btn btn-sm btn-ghost" data-action="remind" data-id="${issue.id}" title="Send SMS Reminder">
               SMS
             </button>
           </div>`
        : `<span class="text-muted" style="font-size:12px">${formatDate(issue.return_date)}</span>`;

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
          <td class="cell-date">${formatDate(issue.issue_date)}</td>
          <td class="cell-date ${late > 0 ? 'text-danger' : ''}">${formatDate(issue.due_date)}</td>
          <td>${statusBadge}</td>
          <td>${actionBtn}</td>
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
        loadIssues();
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });
    });
  }

  document.addEventListener('click', async e => {
    const returnBtn = e.target.closest('[data-action="return"]');
    if (returnBtn) {
      const bookName    = returnBtn.dataset.book;
      const studentName = returnBtn.dataset.student;
      const id          = returnBtn.dataset.id;
      const fine        = Number(returnBtn.dataset.fine || 0);

      const ok = await confirmAction({
        title:       `Return "${bookName}"?`,
        message:     fine > 0
          ? `Confirm return from ${studentName}. This book is overdue with an accrued fine of Rs.${fine}. Automatic reminders will stop.`
          : `Confirm that ${studentName} has returned this book. The copy will be marked as available and reminders will stop.`,
        confirmText: 'Confirm Return',
        danger:      false
      });
      if (!ok) return;

      returnBtn.disabled = true;
      try {
        const res = await api(`/api/issues/${id}/return`, { method: 'POST' });
        showToast(res.message || `"${bookName}" returned successfully.`, 'success', 'Book returned');
        loadIssues();
      } catch (err) {
        showToast(err.message, 'error', 'Return failed');
        returnBtn.disabled = false;
      }
      return;
    }

    const remindBtn = e.target.closest('[data-action="remind"]');
    if (remindBtn) {
      remindBtn.disabled = true;
      try {
        const res = await api('/api/notifications/send', {
          method: 'POST',
          body: { issue_id: remindBtn.dataset.id }
        });
        showToast(res.message, 'success', 'SMS Reminder');
      } catch (err) {
        showToast(err.message, 'error', 'SMS Failed');
      } finally {
        remindBtn.disabled = false;
      }
    }
  });
})();
