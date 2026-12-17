'use strict';

const express      = require('express');
const Book         = require('../models/Book');
const Student      = require('../models/Student');
const BookIssue    = require('../models/BookIssue');
const Fine         = require('../models/Fine');
const Notification = require('../models/Notification');
const { calculateFine, addDays, getReminderLeadDays } = require('../services/reminderService');

const router = express.Router();

const today = () => new Date().toISOString().slice(0, 10);

/* GET /api/dashboard/stats */
router.get('/stats', async (req, res, next) => {
  try {
    const todayStr = today();
    const dueSoonEnd = addDays(todayStr, getReminderLeadDays());

    const [
      totalTitles,
      totalCopiesAgg,
      totalStudents,
      issuedBooks,
      returnedBooks,
      overdueIssues,
      dueSoonBooks,
      pendingFineAgg,
      notificationsSent
    ] = await Promise.all([
      Book.countDocuments(),
      Book.aggregate([{ $group: { _id: null, total: { $sum: '$total_quantity' } } }]),
      Student.countDocuments(),
      BookIssue.countDocuments({ status: 'issued' }),
      BookIssue.countDocuments({ status: 'returned' }),
      BookIssue.find({ status: 'issued', due_date: { $lt: todayStr } }, 'due_date').lean(),
      BookIssue.countDocuments({ status: 'issued', due_date: { $gte: todayStr, $lte: dueSoonEnd } }),
      Fine.aggregate([{ $match: { status: 'pending' } }, { $group: { _id: null, total: { $sum: '$amount' } } }]),
      Notification.countDocuments({ status: { $ne: 'failed' } })
    ]);

    const accruingFines = overdueIssues.reduce((sum, i) => sum + calculateFine(i.due_date, todayStr).amount, 0);
    const pendingFines = (pendingFineAgg[0]?.total || 0) + accruingFines;

    return res.json({
      success: true,
      stats: {
        totalTitles,
        totalCopies:   totalCopiesAgg[0]?.total || 0,
        totalStudents,
        issuedBooks,
        returnedBooks,
        overdueBooks:  overdueIssues.length,
        dueSoonBooks,
        pendingFines,
        notificationsSent
      }
    });
  } catch (err) {
    return next(err);
  }
});

/* GET /api/dashboard/recent */
router.get('/recent', async (req, res, next) => {
  try {
    const issues = await BookIssue
      .find()
      .sort({ _id: -1 })
      .limit(8)
      .populate('book_id',    'title author')
      .populate('student_id', 'name register_number')
      .lean();

    const rows = issues.map(i => ({
      id:              i._id,
      issue_date:      i.issue_date,
      due_date:        i.due_date,
      return_date:     i.return_date,
      status:          i.status,
      book_title:      i.book_id?.title  || '',
      book_author:     i.book_id?.author || '',
      student_name:    i.student_id?.name            || '',
      register_number: i.student_id?.register_number || ''
    }));

    return res.json({ success: true, issues: rows });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
