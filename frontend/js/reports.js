'use strict';

(function () {
  const { api, escapeHtml, formatDate, showToast } = window.LMS;
  let cachedOverdue = [];

  document.addEventListener('DOMContentLoaded', () => {
    loadAllReports();
    const exportBtn = document.getElementById('exportOverdueBtn');
    if (exportBtn) exportBtn.addEventListener('click', exportOverdueCsv);
  });

  async function loadAllReports() {
    await Promise.all([
      loadSummary(),
      loadOverdue(),
      loadPopularBooks(),
      loadActiveStudents(),
      loadCategoryStats(),
      loadMonthlyActivity(),
      loadYearlyActivity()
    ]);
  }

  function setText(id, val) {
    const el = document.getElementById(id);
    if (el) el.textContent = val;
  }

  async function loadSummary() {
    try {
      const { summary } = await api('/api/reports/summary');
      setText('rTotalTitles', Number(summary.total_titles).toLocaleString('en-IN'));
      setText('rTotalCopies', `${Number(summary.total_copies).toLocaleString('en-IN')} total copies`);
      setText('rAvailable',   Number(summary.available_copies).toLocaleString('en-IN'));
      setText('rIssued',      Number(summary.currently_issued).toLocaleString('en-IN'));
      setText('rOverdue',     Number(summary.overdue_count).toLocaleString('en-IN'));
      setText('rStudents',    Number(summary.total_students).toLocaleString('en-IN'));
      setText('rTransactions',Number(summary.total_transactions).toLocaleString('en-IN'));
      setText('rPendingFines', `Pending fines: Rs.${Number(summary.pending_fines || 0)}`);
      setText('rCollectedFines', `Collected fines: Rs.${Number(summary.collected_fines || 0)}`);
      setText('rNotifications', `SMS sent: ${Number(summary.notifications_sent || 0)}`);

      const oc = document.getElementById('overdueCount');
      if (oc) oc.textContent = Number(summary.overdue_count) + ' overdue';
    } catch (_) {}
  }

  async function loadOverdue() {
    const loading  = document.getElementById('overdueLoading');
    const empty    = document.getElementById('overdueEmpty');
    const tableWrap= document.getElementById('overdueTableWrap');
    const tbody    = document.getElementById('overdueTableBody');

    try {
      const { overdue } = await api('/api/reports/overdue');
      cachedOverdue = overdue || [];
      loading.classList.add('hidden');

      if (!cachedOverdue.length) { empty.classList.remove('hidden'); return; }

      tbody.innerHTML = cachedOverdue.map(o => `
        <tr>
          <td>
            <div class="cell-main">${escapeHtml(o.student_name)}</div>
            <div class="cell-sub">${escapeHtml(o.register_number)} · ${escapeHtml(o.department)}</div>
          </td>
          <td>
            <div class="cell-main">${escapeHtml(o.book_title)}</div>
            <div class="cell-sub">${escapeHtml(o.book_author)}</div>
          </td>
          <td class="cell-date text-danger">${formatDate(o.due_date)}</td>
          <td>
            <span class="badge badge--overdue">${o.days_overdue} ${o.days_overdue === 1 ? 'day' : 'days'}</span>
            ${o.fine_amount > 0 ? `<div class="cell-sub text-danger">Fine: Rs.${o.fine_amount}</div>` : ''}
          </td>
        </tr>`).join('');

      tableWrap.classList.remove('hidden');
    } catch (_) {
      loading.classList.add('hidden');
      empty.classList.remove('hidden');
    }
  }

  function exportOverdueCsv() {
    if (!cachedOverdue.length) {
      showToast('No overdue books to export right now.', 'info');
      return;
    }
    const headers = ['Register No', 'Student', 'Department', 'Phone', 'Book', 'Due Date', 'Days Late', 'Fine (Rs)'];
    const escapeCsv = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = cachedOverdue.map(o => [
      o.register_number, o.student_name, o.department, o.phone,
      o.book_title, o.due_date, o.days_overdue, o.fine_amount || 0
    ].map(escapeCsv).join(','));

    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `overdue-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function loadPopularBooks() {
    const loading  = document.getElementById('popularLoading');
    const empty    = document.getElementById('popularEmpty');
    const tableWrap= document.getElementById('popularTableWrap');
    const tbody    = document.getElementById('popularTableBody');

    try {
      const { books } = await api('/api/reports/popular-books?limit=10');
      loading.classList.add('hidden');

      if (!books.length) { empty.classList.remove('hidden'); return; }

      tbody.innerHTML = books.map((b, i) => `
        <tr>
          <td class="cell-num rank-cell">${i + 1}</td>
          <td>
            <div class="cell-main">${escapeHtml(b.title)}</div>
            <div class="cell-sub">${escapeHtml(b.author)}</div>
          </td>
          <td>${b.category_name ? `<span class="badge badge--neutral">${escapeHtml(b.category_name)}</span>` : '—'}</td>
          <td class="cell-num">
            <strong>${Number(b.total_issues).toLocaleString('en-IN')}</strong>
            ${Number(b.active_issues) > 0 ? `<div class="cell-sub">${b.active_issues} active</div>` : ''}
          </td>
        </tr>`).join('');

      tableWrap.classList.remove('hidden');
    } catch (_) {
      loading.classList.add('hidden');
      empty.classList.remove('hidden');
    }
  }

  async function loadActiveStudents() {
    const loading  = document.getElementById('activeStudentsLoading');
    const empty    = document.getElementById('activeStudentsEmpty');
    const tableWrap= document.getElementById('activeStudentsTableWrap');
    const tbody    = document.getElementById('activeStudentsTableBody');

    try {
      const { students } = await api('/api/reports/active-students?limit=10');
      loading.classList.add('hidden');

      if (!students.length) { empty.classList.remove('hidden'); return; }

      tbody.innerHTML = students.map((s, i) => `
        <tr>
          <td class="cell-num rank-cell">${i + 1}</td>
          <td>
            <div class="cell-main">${escapeHtml(s.name)}</div>
            <div class="cell-sub">${escapeHtml(s.register_number)}</div>
          </td>
          <td>${escapeHtml(s.department)}</td>
          <td class="cell-num"><strong>${s.total_issues}</strong></td>
          <td>
            ${Number(s.active_issues) > 0
              ? `<span class="badge badge--issued">${s.active_issues}</span>`
              : `<span class="badge badge--neutral">0</span>`}
            ${Number(s.overdue_issues) > 0
              ? `<span class="badge badge--overdue" style="margin-left:4px">${s.overdue_issues} overdue</span>`
              : ''}
          </td>
        </tr>`).join('');

      tableWrap.classList.remove('hidden');
    } catch (_) {
      loading.classList.add('hidden');
      empty.classList.remove('hidden');
    }
  }

  async function loadCategoryStats() {
    const loading  = document.getElementById('categoryLoading');
    const tableWrap= document.getElementById('categoryTableWrap');
    const tbody    = document.getElementById('categoryTableBody');

    try {
      const { categories } = await api('/api/reports/category-stats');
      loading.classList.add('hidden');

      if (!categories.length) { tableWrap.classList.add('hidden'); return; }

      tbody.innerHTML = categories.map(c => `
        <tr>
          <td><span class="badge badge--neutral">${escapeHtml(c.name)}</span></td>
          <td class="cell-num">${c.total_books}</td>
          <td class="cell-num">${c.total_copies}</td>
          <td class="cell-num">
            ${Number(c.issued_count) > 0
              ? `<span class="badge badge--issued">${c.issued_count}</span>`
              : '—'}
          </td>
        </tr>`).join('');

      tableWrap.classList.remove('hidden');
    } catch (_) {
      loading.classList.add('hidden');
    }
  }

  async function loadMonthlyActivity() {
    const loading = document.getElementById('monthlyLoading');
    const empty   = document.getElementById('monthlyEmpty');
    const wrap    = document.getElementById('monthlyTableWrap');
    const tbody   = document.getElementById('monthlyTableBody');
    if (!tbody) return;

    try {
      const { activity } = await api('/api/reports/monthly-activity?months=12');
      loading.classList.add('hidden');
      if (!activity || !activity.length) { empty.classList.remove('hidden'); return; }

      tbody.innerHTML = activity.map(m => `
        <tr>
          <td class="cell-mono">${escapeHtml(m.month)}</td>
          <td class="cell-num"><strong>${m.total_issues}</strong></td>
          <td class="cell-num">${m.total_returns}</td>
          <td class="cell-num">Rs.${Number(m.fines_total || 0)}</td>
        </tr>`).join('');
      wrap.classList.remove('hidden');
    } catch (_) {
      loading.classList.add('hidden');
      empty.classList.remove('hidden');
    }
  }

  async function loadYearlyActivity() {
    const loading = document.getElementById('yearlyLoading');
    const empty   = document.getElementById('yearlyEmpty');
    const wrap    = document.getElementById('yearlyTableWrap');
    const tbody   = document.getElementById('yearlyTableBody');
    if (!tbody) return;

    try {
      const { activity } = await api('/api/reports/yearly-activity');
      loading.classList.add('hidden');
      if (!activity || !activity.length) { empty.classList.remove('hidden'); return; }

      tbody.innerHTML = activity.map(y => `
        <tr>
          <td><strong>${escapeHtml(y.year)}</strong></td>
          <td class="cell-num"><strong>${y.total_issues}</strong></td>
          <td class="cell-num">${y.total_returns}</td>
          <td class="cell-num">Rs.${Number(y.fines_total || 0)}</td>
        </tr>`).join('');
      wrap.classList.remove('hidden');
    } catch (_) {
      loading.classList.add('hidden');
      empty.classList.remove('hidden');
    }
  }
})();
