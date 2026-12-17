'use strict';

const express      = require('express');
const mongoose     = require('mongoose');
const bcrypt       = require('bcryptjs');
const Student      = require('../models/Student');
const Book         = require('../models/Book');
const Category     = require('../models/Category');
const BookIssue    = require('../models/BookIssue');
const Fine         = require('../models/Fine');
const Notification = require('../models/Notification');
const { calculateFine, todayStr } = require('../services/reminderService');

const router = express.Router();
const isValidId = id => mongoose.Types.ObjectId.isValid(id);

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* GET /api/student/profile — strictly scoped to logged-in student */
router.get('/profile', async (req, res, next) => {
  try {
    const student = await Student.findById(req.session.student.id).lean();
    if (!student) return res.status(404).json({ success: false, message: 'Student profile not found.' });

    return res.json({
      success: true,
      student: {
        id: student._id,
        register_number: student.register_number,
        name: student.name,
        department: student.department,
        email: student.email,
        phone: student.phone,
        year_of_study: student.year_of_study,
        qr_payload: `LMS:STUDENT:${student.register_number}`,
        last_login_at: student.last_login_at
      }
    });
  } catch (err) {
    return next(err);
  }
});

/* GET /api/student/loans — own active loans, overdue status & borrowing history */
router.get('/loans', async (req, res, next) => {
  try {
    const studentId = req.session.student.id;
    const today = todayStr();

    const issues = await BookIssue.find({ student_id: studentId })
      .sort({ _id: -1 })
      .populate('book_id', 'title author isbn')
      .lean();

    const loans = issues.map(i => {
      const fineCalc = i.status === 'issued'
        ? calculateFine(i.due_date, today)
        : { daysOverdue: 0, amount: i.fine_amount || 0 };

      return {
        id: i._id,
        issue_date: i.issue_date,
        due_date: i.due_date,
        return_date: i.return_date,
        status: i.status,
        is_overdue: i.status === 'issued' && i.due_date < today,
        days_overdue: fineCalc.daysOverdue,
        fine_amount: fineCalc.amount,
        book_title: i.book_id?.title || '',
        book_author: i.book_id?.author || '',
        book_isbn: i.book_id?.isbn || ''
      };
    });

    return res.json({
      success: true,
      active: loans.filter(l => l.status === 'issued'),
      history: loans
    });
  } catch (err) {
    return next(err);
  }
});

/* GET /api/student/fines — own recorded + accruing fines */
router.get('/fines', async (req, res, next) => {
  try {
    const studentId = req.session.student.id;
    const today = todayStr();

    const [recorded, overdueLoans] = await Promise.all([
      Fine.find({ student_id: studentId })
        .sort({ created_at: -1 })
        .populate('book_id', 'title')
        .populate('issue_id', 'due_date return_date')
        .lean(),
      BookIssue.find({ student_id: studentId, status: 'issued', due_date: { $lt: today } })
        .populate('book_id', 'title')
        .lean()
    ]);

    const items = [
      ...overdueLoans.map(i => {
        const calc = calculateFine(i.due_date, today);
        return {
          id: `accruing-${i._id}`,
          book_title: i.book_id?.title || '',
          due_date: i.due_date,
          days_overdue: calc.daysOverdue,
          amount: calc.amount,
          status: 'accruing'
        };
      }),
      ...recorded.map(f => ({
        id: f._id,
        book_title: f.book_id?.title || '',
        due_date: f.issue_id?.due_date || null,
        return_date: f.issue_id?.return_date || null,
        days_overdue: f.days_overdue,
        amount: f.amount,
        status: f.status,
        paid_at: f.paid_at
      }))
    ];

    const pendingTotal = items
      .filter(f => f.status === 'pending' || f.status === 'accruing')
      .reduce((sum, f) => sum + (f.amount || 0), 0);

    return res.json({ success: true, fines: items, pendingTotal });
  } catch (err) {
    return next(err);
  }
});

/* GET /api/student/notifications — own automatic/manual reminders */
router.get('/notifications', async (req, res, next) => {
  try {
    const studentId = req.session.student.id;
    const rows = await Notification.find({ student_id: studentId })
      .sort({ created_at: -1 })
      .limit(50)
      .populate('book_id', 'title')
      .lean();

    return res.json({
      success: true,
      notifications: rows.map(n => ({
        id: n._id,
        type: n.type,
        channel: n.channel,
        phone: n.phone,
        message: n.message,
        status: n.status,
        sent_date: n.sent_date,
        created_at: n.created_at,
        book_title: n.book_id?.title || ''
      }))
    });
  } catch (err) {
    return next(err);
  }
});

/* GET /api/student/books?search=&category=&page=&limit= — search available library books */
router.get('/books', async (req, res, next) => {
  try {
    const search   = String(req.query.search || '').trim().slice(0, 100);
    const category = String(req.query.category || '').trim();
    const page     = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit    = Math.min(40, Math.max(1, parseInt(req.query.limit, 10) || 16));
    const skip     = (page - 1) * limit;

    const filter = {};
    if (search) {
      const re = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ title: re }, { author: re }, { isbn: re }];
    }
    if (category && isValidId(category)) {
      filter.category_id = category;
    }

    const [total, books, categories] = await Promise.all([
      Book.countDocuments(filter),
      Book.find(filter)
        .populate('category_id', 'name')
        .sort({ available_quantity: -1, title: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Category.find().sort({ name: 1 }).lean()
    ]);

    return res.json({
      success: true,
      books: books.map(b => ({
        id: b._id,
        title: b.title,
        author: b.author,
        isbn: b.isbn,
        publisher: b.publisher,
        category_id: b.category_id?._id || null,
        category_name: b.category_id?.name || null,
        total_quantity: b.total_quantity,
        available_quantity: b.available_quantity
      })),
      categories: categories.map(c => ({ id: c._id, name: c.name })),
      pagination: { total, page, limit, pages: Math.ceil(total / limit) }
    });
  } catch (err) {
    return next(err);
  }
});

/* POST /api/student/change-password */
router.post('/change-password', async (req, res, next) => {
  try {
    const currentPassword = String(req.body.current_password || '');
    const newPassword     = String(req.body.new_password || '');

    if (!currentPassword || !newPassword)
      return res.status(400).json({ success: false, message: 'Both current and new passwords are required.' });
    if (newPassword.length < 4 || newPassword.length > 200)
      return res.status(400).json({ success: false, message: 'New password must be at least 4 characters.' });

    const student = await Student.findById(req.session.student.id);
    if (!student) return res.status(404).json({ success: false, message: 'Student not found.' });

    const validCurrent = student.password_hash
      ? await bcrypt.compare(currentPassword, student.password_hash)
      : currentPassword === student.register_number;

    if (!validCurrent)
      return res.status(401).json({ success: false, message: 'Current password is incorrect.' });

    student.password_hash = await bcrypt.hash(newPassword, 10);
    await student.save();

    return res.json({ success: true, message: 'Password updated successfully.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
