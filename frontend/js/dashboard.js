'use strict';

(function () {
  const { api, escapeHtml, formatDate, daysLate, showToast } = window.LMS;

  document.addEventListener('DOMContentLoaded', loadDashboard);

  async function loadDashboard() {
    const loading = document.getElementById('recentLoading');
    const emptyState = document.getElementById('recentEmpty');

    try {
      const [statsResponse, recentResponse] = await Promise.all([
        api('/api/dashboard/stats'),
        api('/api/dashboard/recent')
      ]);

      renderStats(statsResponse.stats);
      renderRecent(recentResponse.issues || []);
    } catch (error) {
      showToast(error.message, 'error', 'Could not load the dashboard');

      if (emptyState) {
        document.getElementById('emptyTitle').textContent = 'Activity could not be loaded';
        document.getElementById('emptyText').textContent =
          'Make sure the server and database are running, then refresh this page.';
        emptyState.classList.remove('hidden');
      }
    } finally {
      if (loading) {
        loading.classList.add('hidden');
      }
    }
  }

  function setStatValue(id, value) {
    const element = document.getElementById(id);
    if (element) {
      element.textContent = Number(value || 0).toLocaleString('en-IN');
    }
  }

  function renderStats(stats) {
    setStatValue('statTotalBooks', stats.totalCopies);
    setStatValue('statTotalStudents', stats.totalStudents);
    setStatValue('statIssued', stats.issuedBooks);
    setStatValue('statReturned', stats.returnedBooks);
    setStatValue('statOverdue', stats.overdueBooks);

    const titlesMeta = document.getElementById('statBooksMeta');
    if (titlesMeta) {
      titlesMeta.textContent = `${Number(stats.totalTitles).toLocaleString('en-IN')} ${stats.totalTitles === 1 ? 'title' : 'titles'
        } in the catalogue`;
    }

    const overdueMeta = document.getElementById('statOverdueMeta');
    if (overdueMeta) {
      overdueMeta.textContent = stats.overdueBooks > 0
        ? 'Past the due date - needs attention'
        : 'Everything is on time';
    }

    const pendingFinesEl = document.getElementById('statPendingFines');
    if (pendingFinesEl) {
      pendingFinesEl.textContent = `Rs.${Number(stats.pendingFines || 0).toLocaleString('en-IN')}`;
    }

    const alertsMetaEl = document.getElementById('statAlertsMeta');
    if (alertsMetaEl) {
      alertsMetaEl.textContent = `${Number(stats.dueSoonBooks || 0)} due soon · ${Number(stats.notificationsSent || 0)} SMS sent`;
    }
  }

  function renderRecent(issues) {
    const tableWrap = document.getElementById('recentTableWrap');
    const emptyState = document.getElementById('recentEmpty');
    const tbody = document.getElementById('recentTableBody');

    if (!issues.length) {
      if (emptyState) {
        emptyState.classList.remove('hidden');
      }
      return;
    }

    tbody.innerHTML = issues.map(buildRow).join('');
    tableWrap.classList.remove('hidden');
  }

  function buildRow(issue) {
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
        <td class="cell-date">${formatDate(issue.due_date)}</td>
        <td>${buildStatusBadge(issue)}</td>
      </tr>
    `;
  }

  function buildStatusBadge(issue) {
    if (issue.status === 'returned') {
      return '<span class="badge badge--returned">Returned</span>';
    }

    const lateDays = daysLate(issue.due_date);
    if (lateDays > 0) {
      return `<span class="badge badge--overdue">Overdue (${lateDays} ${lateDays === 1 ? 'day' : 'days'})</span>`;
    }

    return '<span class="badge badge--issued">Issued</span>';
  }
})();
