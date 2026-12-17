'use strict';

const express      = require('express');
const mongoose     = require('mongoose');
const BookIssue    = require('../models/BookIssue');
const Notification = require('../models/Notification');
const { requirePermission } = require('../middleware/authMiddleware');
const {
  todayStr,
  addDays,
  getReminderLeadDays,
  calculateFine,
  dispatchReminderForIssue,
  runAutomaticReminders
} = require('../services/reminderService');

const router = express.Router();
const isValidId = id => mongoose.Types.ObjectId.isValid(id);

/* GET /api/notifications?type=&status=&limit= */
router.get('/', async (req, res, next) => {
  try {
    const type = ['due_soon', 'overdue', 'manual', 'issue_notice', 'return_notice'].includes(req.query.type)
      ? req.query.type
      : '';
    const status = ['sent', 'simulated', 'failed'].includes(req.query.status)
      ? req.query.status
      : '';
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 40));

    const filter = {};
    if (type) filter.type = type;
    if (status) filter.status = status;

    const notifications = await Notification.find(filter)
      .sort({ created_at: -1 })
      .limit(limit)
      .populate('student_id', 'name register_number department')
      .populate('book_id', 'title')
      .populate('sent_by', 'full_name')
      .lean();

    const rows = notifications.map(n => ({
      id: n._id,
      type: n.type,
      channel: n.channel,
      phone: n.phone,
      message: n.message,
      status: n.status,
      provider: n.provider,
      provider_ref: n.provider_ref,
      error_message: n.error_message,
      sent_date: n.sent_date,
      created_at: n.created_at,
      student_name: n.student_id?.name || '',
      register_number: n.student_id?.register_number || '',
      book_title: n.book_id?.title || '',
      sent_by_name: n.sent_by?.full_name || 'Auto Scheduler'
    }));

    return res.json({
      success: true,
      notifications: rows,
      smsProvider: process.env.SMS_PROVIDER || 'simulation'
    });
  } catch (err) {
    return next(err);
  }
});

/* GET /api/notifications/due-alerts — active due-soon & overdue loans */
router.get('/due-alerts', async (req, res, next) => {
  try {
    const today = todayStr();
    const leadDays = getReminderLeadDays();
    const windowEnd = addDays(today, leadDays);

    const issues = await BookIssue.find({
      status: 'issued',
      due_date: { $lte: windowEnd }
    })
      .sort({ due_date: 1 })
      .limit(100)
      .populate('student_id', 'name register_number phone department active')
      .populate('book_id', 'title author')
      .lean();

    const alerts = issues
      .filter(i => i.student_id && i.student_id.active !== false)
      .map(i => {
        const isOverdue = i.due_date < today;
        const fineInfo = calculateFine(i.due_date, today);
        return {
          issue_id: i._id,
          student_id: i.student_id._id,
          student_name: i.student_id.name,
          register_number: i.student_id.register_number,
          phone: i.student_id.phone,
          book_title: i.book_id?.title || '',
          issue_date: i.issue_date,
          due_date: i.due_date,
          last_reminded_at: i.last_reminded_at,
          alert_type: isOverdue ? 'overdue' : 'due_soon',
          days_overdue: fineInfo.daysOverdue,
          accrued_fine: fineInfo.amount
        };
      });

    const overdueCount = alerts.filter(a => a.alert_type === 'overdue').length;
    const dueSoonCount = alerts.filter(a => a.alert_type === 'due_soon').length;

    return res.json({
      success: true,
      alerts,
      counts: {
        total: alerts.length,
        overdue: overdueCount,
        dueSoon: dueSoonCount,
        leadDays
      }
    });
  } catch (err) {
    return next(err);
  }
});

/* POST /api/notifications/run-reminders — trigger automatic due/overdue reminders now */
router.post('/run-reminders', requirePermission('send_reminders'), async (req, res, next) => {
  try {
    const forceToday = req.body.force === true;
    const adminId = req.session?.admin?.id || null;
    const summary = await runAutomaticReminders({ adminId, forceToday });

    return res.json({
      success: true,
      message: summary.totalSent > 0
        ? `Processed ${summary.checked} alert(s): ${summary.totalSent} SMS reminder(s) dispatched.`
        : `Checked ${summary.checked} active due/overdue loan(s). No new reminders needed today.`,
      summary
    });
  } catch (err) {
    return next(err);
  }
});

/* POST /api/notifications/send — send manual SMS reminder for an active loan */
router.post('/send', requirePermission('send_reminders'), async (req, res, next) => {
  try {
    const { issue_id, message } = req.body;
    if (!isValidId(issue_id))
      return res.status(400).json({ success: false, message: 'Valid issue_id is required.' });

    const issue = await BookIssue.findById(issue_id)
      .populate('student_id', 'name register_number phone active')
      .populate('book_id', 'title author')
      .lean();

    if (!issue) return res.status(404).json({ success: false, message: 'Issue record not found.' });
    if (issue.status === 'returned') {
      return res.status(409).json({
        success: false,
        message: 'Book has already been returned. Reminders are stopped for returned books.'
      });
    }

    const customMsg = message ? String(message).trim().slice(0, 500) : '';
    const notification = await dispatchReminderForIssue(issue, {
      type: customMsg ? 'manual' : undefined,
      message: customMsg,
      adminId: req.session?.admin?.id || null
    });

    if (!notification || notification.status === 'failed') {
      return res.status(502).json({
        success: false,
        message: notification?.error_message || 'Failed to deliver SMS reminder.'
      });
    }

    return res.status(201).json({
      success: true,
      message: notification.status === 'simulated'
        ? `SMS reminder logged for ${issue.student_id.name} (${issue.student_id.phone}) [simulation mode].`
        : `SMS reminder sent to ${issue.student_id.name} (${issue.student_id.phone}).`,
      notification: {
        id: notification._id,
        status: notification.status,
        provider: notification.provider,
        phone: notification.phone
      }
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
