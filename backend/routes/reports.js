'use strict';

const express      = require('express');
const Book         = require('../models/Book');
const Student      = require('../models/Student');
const BookIssue    = require('../models/BookIssue');
const Category     = require('../models/Category');
const Fine         = require('../models/Fine');
const Notification = require('../models/Notification');
const { calculateFine } = require('../services/reminderService');

const router = express.Router();

const today = () => new Date().toISOString().slice(0, 10);

/* ------------------------------------------------------------------ */
/*  GET /api/reports/summary                                          */
/* ------------------------------------------------------------------ */
router.get('/summary', async (req, res, next) => {
  try {
    const todayStr = today();

    const [
      totalTitles,
      copiesAgg,
      totalStudents,
      currentlyIssued,
      totalReturned,
      overdueIssues,
      totalTransactions,
      totalCategories,
      fineAgg,
      notificationsSent
    ] = await Promise.all([
      Book.countDocuments(),
      Book.aggregate([
        { $group: { _id: null, total: { $sum: '$total_quantity' }, available: { $sum: '$available_quantity' } } }
      ]),
      Student.countDocuments(),
      BookIssue.countDocuments({ status: 'issued' }),
      BookIssue.countDocuments({ status: 'returned' }),
      BookIssue.find({ status: 'issued', due_date: { $lt: todayStr } }, 'due_date').lean(),
      BookIssue.countDocuments(),
      Category.countDocuments(),
      Fine.aggregate([{ $group: { _id: '$status', total: { $sum: '$amount' } } }]),
      Notification.countDocuments({ status: { $ne: 'failed' } })
    ]);

    const fineByStatus = Object.fromEntries(fineAgg.map(x => [x._id, x.total]));
    const accruingFines = overdueIssues.reduce((sum, i) => sum + calculateFine(i.due_date, todayStr).amount, 0);

    return res.json({
      success: true,
      summary: {
        total_titles:       totalTitles,
        total_copies:       copiesAgg[0]?.total     || 0,
        available_copies:   copiesAgg[0]?.available || 0,
        total_students:     totalStudents,
        currently_issued:   currentlyIssued,
        total_returned:     totalReturned,
        overdue_count:      overdueIssues.length,
        total_transactions: totalTransactions,
        total_categories:   totalCategories,
        pending_fines:      (fineByStatus.pending || 0) + accruingFines,
        collected_fines:    fineByStatus.paid || 0,
        notifications_sent: notificationsSent
      }
    });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  GET /api/reports/overdue                                          */
/* ------------------------------------------------------------------ */
router.get('/overdue', async (req, res, next) => {
  try {
    const todayStr = today();

    const issues = await BookIssue
      .find({ status: 'issued', due_date: { $lt: todayStr } })
      .sort({ due_date: 1 })
      .populate('book_id', 'title author')
      .populate('student_id', 'name register_number department phone email')
      .lean();

    const overdue = issues.map(i => {
      const fine = calculateFine(i.due_date, todayStr);
      return {
        id:              i._id,
        issue_date:      i.issue_date,
        due_date:        i.due_date,
        days_overdue:    fine.daysOverdue,
        fine_amount:     fine.amount,
        book_title:      i.book_id?.title    || '',
        book_author:     i.book_id?.author   || '',
        student_name:    i.student_id?.name  || '',
        register_number: i.student_id?.register_number || '',
        department:      i.student_id?.department      || '',
        phone:           i.student_id?.phone  || '',
        email:           i.student_id?.email  || ''
      };
    });

    return res.json({ success: true, overdue });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  GET /api/reports/popular-books?limit=10                           */
/* ------------------------------------------------------------------ */
router.get('/popular-books', async (req, res, next) => {
  try {
    const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 10));

    const books = await Book.aggregate([
      { $lookup: { from: 'book_issues', localField: '_id', foreignField: 'book_id', as: 'issues' } },
      { $lookup: { from: 'categories',  localField: 'category_id', foreignField: '_id', as: 'category' } },
      {
        $addFields: {
          total_issues:  { $size: '$issues' },
          active_issues: {
            $size: { $filter: { input: '$issues', as: 'i', cond: { $eq: ['$$i.status', 'issued'] } } }
          }
        }
      },
      { $sort: { total_issues: -1, title: 1 } },
      { $limit: limit },
      {
        $project: {
          _id: 0,
          id: '$_id',
          title: 1,
          author: 1,
          category_name: { $arrayElemAt: ['$category.name', 0] },
          total_issues: 1,
          active_issues: 1
        }
      }
    ]);

    return res.json({ success: true, books });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  GET /api/reports/active-students?limit=10                         */
/* ------------------------------------------------------------------ */
router.get('/active-students', async (req, res, next) => {
  try {
    const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const todayStr = today();

    const students = await Student.aggregate([
      { $lookup: { from: 'book_issues', localField: '_id', foreignField: 'student_id', as: 'issues' } },
      {
        $addFields: {
          total_issues: { $size: '$issues' },
          active_issues: {
            $size: { $filter: { input: '$issues', as: 'i', cond: { $eq: ['$$i.status', 'issued'] } } }
          },
          overdue_issues: {
            $size: {
              $filter: {
                input: '$issues',
                as: 'i',
                cond: {
                  $and: [
                    { $eq: ['$$i.status', 'issued'] },
                    { $lt: ['$$i.due_date', todayStr] }
                  ]
                }
              }
            }
          }
        }
      },
      { $sort: { total_issues: -1, name: 1 } },
      { $limit: limit },
      {
        $project: {
          _id: 0,
          id: '$_id',
          name: 1,
          register_number: 1,
          department: 1,
          total_issues: 1,
          active_issues: 1,
          overdue_issues: 1
        }
      }
    ]);

    return res.json({ success: true, students });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  GET /api/reports/category-stats                                   */
/* ------------------------------------------------------------------ */
router.get('/category-stats', async (req, res, next) => {
  try {
    const categories = await Category.aggregate([
      { $lookup: { from: 'books', localField: '_id', foreignField: 'category_id', as: 'books' } },
      {
        $lookup: {
          from: 'book_issues',
          let: { bookIds: '$books._id' },
          pipeline: [
            { $match: { $expr: { $and: [{ $eq: ['$status', 'issued'] }, { $in: ['$book_id', '$$bookIds'] }] } } },
            { $count: 'n' }
          ],
          as: 'issued'
        }
      },
      {
        $project: {
          _id: 0,
          id: '$_id',
          name: 1,
          total_books:  { $size: '$books' },
          total_copies: { $sum: '$books.total_quantity' },
          issued_count: { $ifNull: [{ $arrayElemAt: ['$issued.n', 0] }, 0] }
        }
      },
      { $sort: { total_books: -1 } }
    ]);

    return res.json({ success: true, categories });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  GET /api/reports/monthly-activity?months=12                       */
/* ------------------------------------------------------------------ */
router.get('/monthly-activity', async (req, res, next) => {
  try {
    const months = Math.min(24, Math.max(1, parseInt(req.query.months, 10) || 12));

    const cutoff = new Date();
    cutoff.setUTCMonth(cutoff.getUTCMonth() - months);
    const cutoffStr = cutoff.toISOString().slice(0, 10);

    const activity = await BookIssue.aggregate([
      { $match: { issue_date: { $gte: cutoffStr } } },
      {
        $group: {
          _id: { $substrBytes: ['$issue_date', 0, 7] },
          total_issues:  { $sum: 1 },
          total_returns: { $sum: { $cond: [{ $eq: ['$status', 'returned'] }, 1, 0] } },
          fines_total:   { $sum: { $ifNull: ['$fine_amount', 0] } }
        }
      },
      { $sort: { _id: -1 } },
      { $project: { _id: 0, month: '$_id', total_issues: 1, total_returns: 1, fines_total: 1 } }
    ]);

    return res.json({ success: true, activity });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  GET /api/reports/yearly-activity                                  */
/* ------------------------------------------------------------------ */
router.get('/yearly-activity', async (req, res, next) => {
  try {
    const activity = await BookIssue.aggregate([
      {
        $group: {
          _id: { $substrBytes: ['$issue_date', 0, 4] },
          total_issues:  { $sum: 1 },
          total_returns: { $sum: { $cond: [{ $eq: ['$status', 'returned'] }, 1, 0] } },
          active_loans:  { $sum: { $cond: [{ $eq: ['$status', 'issued'] }, 1, 0] } },
          fines_total:   { $sum: { $ifNull: ['$fine_amount', 0] } }
        }
      },
      { $sort: { _id: -1 } },
      { $project: { _id: 0, year: '$_id', total_issues: 1, total_returns: 1, active_loans: 1, fines_total: 1 } }
    ]);

    return res.json({ success: true, activity });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
