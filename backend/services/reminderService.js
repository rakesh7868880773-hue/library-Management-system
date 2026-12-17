'use strict';

const BookIssue = require('../models/BookIssue');
const Notification = require('../models/Notification');
const { sendSms } = require('./smsService');

let schedulerHandle = null;

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function daysBetween(laterStr, earlierStr) {
  const a = Date.parse(`${laterStr}T00:00:00Z`);
  const b = Date.parse(`${earlierStr}T00:00:00Z`);
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.round((a - b) / 86400000));
}

function getFineRate() {
  const val = Number(process.env.FINE_PER_DAY);
  return Number.isFinite(val) && val >= 0 ? val : 5;
}

function getReminderLeadDays() {
  const val = parseInt(process.env.REMINDER_DAYS_BEFORE, 10);
  return Number.isFinite(val) && val >= 0 && val <= 30 ? val : 2;
}

function calculateFine(dueDateStr, compareDateStr = todayStr()) {
  if (!dueDateStr || dueDateStr >= compareDateStr) {
    return { daysOverdue: 0, amount: 0, dailyRate: getFineRate() };
  }
  const daysOverdue = daysBetween(compareDateStr, dueDateStr);
  const dailyRate = getFineRate();
  return {
    daysOverdue,
    dailyRate,
    amount: daysOverdue * dailyRate
  };
}

function buildReminderText({ type, studentName, bookTitle, dueDate, daysOverdue, fineAmount }) {
  if (type === 'overdue') {
    return `Smart Library Alert: Dear ${studentName}, "${bookTitle}" was due on ${dueDate} (${daysOverdue} day(s) overdue). Current fine: Rs.${fineAmount}. Please return it immediately.`;
  }
  return `Smart Library Reminder: Dear ${studentName}, please return "${bookTitle}" by ${dueDate} to avoid overdue fines.`;
}

async function dispatchReminderForIssue(issueDoc, { type, message, adminId = null }) {
  const student = issueDoc.student_id;
  const book = issueDoc.book_id;
  if (!student || !book) return null;

  const today = todayStr();
  const fineInfo = calculateFine(issueDoc.due_date, today);
  const finalType = type || (fineInfo.daysOverdue > 0 ? 'overdue' : 'due_soon');
  const finalMessage = (message && String(message).trim()) || buildReminderText({
    type: finalType,
    studentName: student.name,
    bookTitle: book.title,
    dueDate: issueDoc.due_date,
    daysOverdue: fineInfo.daysOverdue,
    fineAmount: fineInfo.amount
  });

  const smsResult = await sendSms(student.phone, finalMessage);

  const notification = await Notification.create({
    student_id: student._id,
    issue_id: issueDoc._id,
    book_id: book._id,
    type: finalType,
    channel: 'sms',
    phone: student.phone,
    message: finalMessage.slice(0, 500),
    status: smsResult.status,
    provider: smsResult.provider,
    provider_ref: smsResult.providerRef,
    error_message: smsResult.error,
    sent_by: adminId || null,
    sent_date: today
  });

  if (smsResult.status !== 'failed') {
    await BookIssue.updateOne(
      { _id: issueDoc._id },
      { $set: { last_reminded_at: today } }
    );
  }

  return notification;
}

/**
 * Automatically finds active (unreturned) loans that are due soon or overdue,
 * sends at most one automatic SMS reminder per loan per day, and logs history.
 * Returned books are skipped automatically (status !== 'issued').
 */
async function runAutomaticReminders({ adminId = null, forceToday = false } = {}) {
  const today = todayStr();
  const windowEnd = addDays(today, getReminderLeadDays());

  const query = {
    status: 'issued',
    due_date: { $lte: windowEnd }
  };
  if (!forceToday) {
    query.$or = [{ last_reminded_at: null }, { last_reminded_at: { $ne: today } }];
  }

  const candidates = await BookIssue.find(query)
    .populate('student_id', 'name register_number phone active')
    .populate('book_id', 'title author')
    .lean();

  let dueSoonCount = 0;
  let overdueCount = 0;
  let failedCount = 0;

  for (const issue of candidates) {
    if (!issue.student_id || issue.student_id.active === false) continue;
    const isOverdue = issue.due_date < today;
    const type = isOverdue ? 'overdue' : 'due_soon';

    const notification = await dispatchReminderForIssue(issue, { type, adminId });
    if (!notification) continue;
    if (notification.status === 'failed') {
      failedCount += 1;
    } else if (isOverdue) {
      overdueCount += 1;
    } else {
      dueSoonCount += 1;
    }
  }

  return {
    checked: candidates.length,
    dueSoonSent: dueSoonCount,
    overdueSent: overdueCount,
    failed: failedCount,
    totalSent: dueSoonCount + overdueCount
  };
}

function startReminderScheduler() {
  if (schedulerHandle) return;
  const minutes = Math.max(5, parseInt(process.env.REMINDER_INTERVAL_MINUTES, 10) || 60);
  const intervalMs = minutes * 60 * 1000;

  // Run once 15 seconds after startup (non-blocking) and then on schedule.
  const initial = setTimeout(() => {
    runAutomaticReminders().catch(err => {
      console.error('[REMINDER SCHEDULER]', err.message);
    });
  }, 15000);
  initial.unref();

  schedulerHandle = setInterval(() => {
    runAutomaticReminders().catch(err => {
      console.error('[REMINDER SCHEDULER]', err.message);
    });
  }, intervalMs);
  schedulerHandle.unref();
}

function stopReminderScheduler() {
  if (schedulerHandle) {
    clearInterval(schedulerHandle);
    schedulerHandle = null;
  }
}

module.exports = {
  todayStr,
  addDays,
  daysBetween,
  getFineRate,
  getReminderLeadDays,
  calculateFine,
  dispatchReminderForIssue,
  runAutomaticReminders,
  startReminderScheduler,
  stopReminderScheduler
};
