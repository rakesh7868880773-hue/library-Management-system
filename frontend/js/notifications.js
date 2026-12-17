'use strict';

(function () {
  const { api, escapeHtml, formatDate, showToast, confirmAction } = window.LMS;

  document.addEventListener('DOMContentLoaded', () => {
    loadAll();
    document.getElementById('runRemindersBtn').addEventListener('click', runAutoReminders);
  });

  async function loadAll() {
    await Promise.all([loadAlerts(), loadFines(), loadHistory()]);
  }

  async function loadAlerts() {
    const tbody = document.getElementById('alertsTableBody');
    try {
      const data = await api('/api/notifications/due-alerts');
      const alerts = data.alerts || [];
      document.getElementById('nfOverdue').textContent = data.counts?.overdue ?? 0;
      document.getElementById('nfDueSoon').textContent = data.counts?.dueSoon ?? 0;

      if (!alerts.length) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--muted)">No books due soon or overdue.</td></tr>';
        return;
      }

      tbody.innerHTML = alerts.map(a => `
        <tr>
          <td>
            <div class="cell-main">${escapeHtml(a.student_name)}</div>
            <div class="cell-sub">${escapeHtml(a.register_number)} · ${escapeHtml(a.phone)}</div>
          </td>
          <td>
            <div class="cell-main">${escapeHtml(a.book_title)}</div>
            <div class="cell-sub">${a.alert_type === 'overdue' ? `<span class="text-danger">${a.days_overdue}d overdue · Rs.${a.accrued_fine}</span>` : 'Due soon'}</div>
          </td>
          <td class="cell-date">${formatDate(a.due_date)}</td>
          <td>
            <button type="button" class="btn btn-primary btn-sm" data-send-sms="${a.issue_id}">Send SMS</button>
          </td>
        </tr>
      `).join('');
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="4" class="text-danger">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  async function loadFines() {
    const tbody = document.getElementById('finesTableBody');
    try {
      const data = await api('/api/fines');
      const fines = data.fines || [];
      document.getElementById('nfPendingFines').textContent = `Rs.${Number(data.summary?.pending_total || 0)}`;
      document.getElementById('nfPaidFines').textContent = `Rs.${Number(data.summary?.paid_total || 0)}`;

      if (!fines.length) {
        tbody.innerHTML = '<tr><td colspan="4" style="text-align:center;color:var(--muted)">No fines recorded or accruing.</td></tr>';
        return;
      }

      tbody.innerHTML = fines.map(f => {
        let actions = `<span class="badge badge--${f.status === 'paid' ? 'returned' : f.status === 'waived' ? 'neutral' : 'overdue'}">${escapeHtml(f.status)}</span>`;
        if (f.source === 'recorded' && f.status === 'pending') {
          actions = `
            <div class="action-btns">
              <button type="button" class="btn btn-success btn-sm" data-pay-fine="${f.id}">Mark Paid</button>
              <button type="button" class="btn btn-ghost btn-sm" data-waive-fine="${f.id}">Waive</button>
            </div>`;
        } else if (f.source === 'accruing') {
          actions = `<span class="badge badge--overdue">Accruing (unreturned)</span>`;
        }

        return `
          <tr>
            <td>
              <div class="cell-main">${escapeHtml(f.student_name)}</div>
              <div class="cell-sub">${escapeHtml(f.register_number)}</div>
            </td>
            <td>
              <div class="cell-main">${escapeHtml(f.book_title)}</div>
              <div class="cell-sub">${f.days_overdue} day(s) late</div>
            </td>
            <td><strong>Rs.${Number(f.amount || 0)}</strong></td>
            <td>${actions}</td>
          </tr>`;
      }).join('');
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="4" class="text-danger">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  async function loadHistory() {
    const tbody = document.getElementById('historyTableBody');
    try {
      const data = await api('/api/notifications?limit=40');
      document.getElementById('nfGateway').textContent = `SMS Gateway: ${data.smsProvider || 'simulation'}`;
      const rows = data.notifications || [];
      if (!rows.length) {
        tbody.innerHTML = '<tr><td colspan="6" style="text-align:center;color:var(--muted)">No SMS notifications logged yet.</td></tr>';
        return;
      }

      tbody.innerHTML = rows.map(n => `
        <tr>
          <td>
            <div class="cell-main">${escapeHtml(n.student_name)}</div>
            <div class="cell-sub">${escapeHtml(n.register_number)} · ${escapeHtml(n.phone)}</div>
          </td>
          <td>${escapeHtml(n.book_title || '—')}</td>
          <td><span class="badge badge--${n.type === 'overdue' ? 'overdue' : 'issued'}">${escapeHtml(n.type)}</span></td>
          <td style="max-width:340px;font-size:12.5px">${escapeHtml(n.message)}</td>
          <td><span class="badge badge--${n.status === 'failed' ? 'overdue' : 'returned'}">${escapeHtml(n.status)}</span></td>
          <td class="cell-date">${formatDate(n.sent_date)}<div class="cell-sub">${escapeHtml(n.sent_by_name)}</div></td>
        </tr>
      `).join('');
    } catch (err) {
      tbody.innerHTML = `<tr><td colspan="6" class="text-danger">${escapeHtml(err.message)}</td></tr>`;
    }
  }

  async function runAutoReminders() {
    const btn = document.getElementById('runRemindersBtn');
    btn.disabled = true;
    try {
      const res = await api('/api/notifications/run-reminders', { method: 'POST', body: { force: false } });
      showToast(res.message, 'success', 'Reminders Run');
      await loadAll();
    } catch (err) {
      showToast(err.message, 'error', 'Reminder Error');
    } finally {
      btn.disabled = false;
    }
  }

  document.addEventListener('click', async e => {
    const smsBtn = e.target.closest('[data-send-sms]');
    if (smsBtn) {
      smsBtn.disabled = true;
      try {
        const res = await api('/api/notifications/send', {
          method: 'POST',
          body: { issue_id: smsBtn.dataset.sendSms }
        });
        showToast(res.message, 'success', 'SMS Sent');
        await loadAll();
      } catch (err) {
        showToast(err.message, 'error', 'SMS Failed');
      } finally {
        smsBtn.disabled = false;
      }
      return;
    }

    const payBtn = e.target.closest('[data-pay-fine]');
    if (payBtn) {
      const ok = await confirmAction({
        title: 'Mark fine as paid?',
        message: 'Confirm receipt of fine payment from the student.',
        confirmText: 'Mark Paid',
        danger: false
      });
      if (!ok) return;
      try {
        const res = await api(`/api/fines/${payBtn.dataset.payFine}/pay`, { method: 'POST', body: {} });
        showToast(res.message, 'success');
        await loadAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
      return;
    }

    const waiveBtn = e.target.closest('[data-waive-fine]');
    if (waiveBtn) {
      const ok = await confirmAction({
        title: 'Waive this fine?',
        message: 'This will mark the pending fine as waived.',
        confirmText: 'Waive Fine',
        danger: true
      });
      if (!ok) return;
      try {
        const res = await api(`/api/fines/${waiveBtn.dataset.waiveFine}/waive`, { method: 'POST', body: {} });
        showToast(res.message, 'success');
        await loadAll();
      } catch (err) {
        showToast(err.message, 'error');
      }
    }
  });
})();
