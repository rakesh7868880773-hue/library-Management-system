'use strict';

const express  = require('express');
const mongoose = require('mongoose');

const Book      = require('../models/Book');
const Student   = require('../models/Student');
const BookIssue = require('../models/BookIssue');
const Fine      = require('../models/Fine');
const { requirePermission } = require('../middleware/authMiddleware');
const { calculateFine } = require('../services/reminderService');

const router = express.Router();

const isValidId = id => mongoose.Types.ObjectId.isValid(id);

function today() {
  return new Date().toISOString().slice(0, 10);
}

function addDays(dateStr, days) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function refId(value) {
  return value && value._id ? value._id : value;
}

function mapIssue(row) {
  const status = row.status;
  const compareDate = status === 'returned' && row.return_date ? row.return_date : today();
  const fineCalc = calculateFine(row.due_date, compareDate);
  const daysOverdue = status === 'issued' ? fineCalc.daysOverdue : 0;
  const fineAmount = status === 'returned'
    ? (Number(row.fine_amount) || 0)
    : fineCalc.amount;

  return {
    id:              row._id,
    issue_date:      row.issue_date,
    due_date:        row.due_date,
    return_date:     row.return_date,
    status,
    book_id:         refId(row.book_id),
    book_title:      row.book_title  || '',
    book_author:     row.book_author || '',
    book_isbn:       row.book_isbn   || null,
    student_id:      refId(row.student_id),
    student_name:    row.student_name    || '',
    register_number: row.register_number || '',
    department:      row.department      || '',
    phone:           row.phone           || null,
    issued_by_name:  row.issued_by_name  || null,
    days_overdue:    daysOverdue,
    fine_amount:     fineAmount
  };
}

/* ------------------------------------------------------------------ */
/*  GET /api/issues?status=&search=&page=&limit=                      */
/* ------------------------------------------------------------------ */
router.get('/', async (req, res, next) => {
  try {
    const status = ['issued', 'returned', 'overdue', ''].includes(req.query.status || '')
      ? String(req.query.status || '').trim()
      : '';
    const search = String(req.query.search || '').trim().slice(0, 100);
    const page   = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit  = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip   = (page - 1) * limit;

    const match = {};
    if (status === 'overdue') {
      match.status = 'issued';
      match.due_date = { $lt: today() };
    } else if (status === 'issued' || status === 'returned') {
      match.status = status;
    }

    const pipeline = [
      { $match: match },
      { $lookup: { from: 'books',    localField: 'book_id',    foreignField: '_id', as: 'book' } },
      { $lookup: { from: 'students', localField: 'student_id', foreignField: '_id', as: 'student' } },
      { $lookup: { from: 'admins',   localField: 'issued_by',  foreignField: '_id', as: 'admin' } }
    ];

    if (search) {
      const cleanQr = search.replace(/^LMS:(BOOK|STUDENT):/i, '');
      const re = new RegExp(escapeRegex(cleanQr), 'i');
      pipeline.push({
        $match: {
          $or: [
            { 'book.title': re },
            { 'book.isbn': re },
            { 'student.name': re },
            { 'student.register_number': re }
          ]
        }
      });
    }

    pipeline.push({ $sort: { _id: -1 } });
    pipeline.push({
      $facet: {
        meta: [{ $count: 'total' }],
        rows: [
          { $skip: skip },
          { $limit: limit },
          {
            $project: {
              _id: 1,
              issue_date: 1, due_date: 1, return_date: 1, status: 1, fine_amount: 1,
              book_id: '$book_id',
              book_title:  { $arrayElemAt: ['$book.title', 0] },
              book_author: { $arrayElemAt: ['$book.author', 0] },
              book_isbn:   { $arrayElemAt: ['$book.isbn', 0] },
              student_id: '$student_id',
              student_name:    { $arrayElemAt: ['$student.name', 0] },
              register_number: { $arrayElemAt: ['$student.register_number', 0] },
              department:      { $arrayElemAt: ['$student.department', 0] },
              phone:           { $arrayElemAt: ['$student.phone', 0] },
              issued_by_name:  { $arrayElemAt: ['$admin.full_name', 0] }
            }
          }
        ]
      }
    });

    const [result] = await BookIssue.aggregate(pipeline);
    const total = result.meta[0]?.total || 0;

    return res.json({
      success: true,
      issues: result.rows.map(mapIssue),
      pagination: { total, page, limit, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  GET /api/issues/:id                                               */
/* ------------------------------------------------------------------ */
router.get('/:id', async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid issue id.' });

    const issue = await BookIssue
      .findById(req.params.id)
      .populate('book_id', 'title author isbn')
      .populate('student_id', 'name register_number department phone email')
      .populate('issued_by', 'full_name')
      .lean();

    if (!issue) return res.status(404).json({ success: false, message: 'Issue record not found.' });

    return res.json({
      success: true,
      issue: {
        ...mapIssue({
          ...issue,
          book_title:    issue.book_id?.title,
          book_author:   issue.book_id?.author,
          book_isbn:     issue.book_id?.isbn,
          student_name:  issue.student_id?.name,
          register_number: issue.student_id?.register_number,
          department:    issue.student_id?.department,
          phone:         issue.student_id?.phone,
          issued_by_name: issue.issued_by?.full_name
        }),
        email: issue.student_id?.email || null
      }
    });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  POST /api/issues  — issue a book to a student                     */
/* ------------------------------------------------------------------ */
router.post('/', requirePermission('issue_return'), async (req, res, next) => {
  try {
    const { book_id, student_id, due_days } = req.body;

    if (!isValidId(book_id))    return res.status(400).json({ success: false, message: 'Book is required.' });
    if (!isValidId(student_id)) return res.status(400).json({ success: false, message: 'Student is required.' });

    const loanDays = Math.min(60, Math.max(1, parseInt(due_days, 10) || 14));

    const student = await Student.findById(student_id).lean();
    if (!student) return res.status(404).json({ success: false, message: 'Student not found.' });

    const book = await Book.findById(book_id).lean();
    if (!book) return res.status(404).json({ success: false, message: 'Book not found.' });
    if (book.available_quantity < 1)
      return res.status(409).json({
        success: false,
        message: `No copies of "${book.title}" are available right now.`
      });

    const duplicate = await BookIssue.findOne({ book_id, student_id, status: 'issued' }).lean();
    if (duplicate)
      return res.status(409).json({
        success: false,
        message: `${student.name} already has a copy of this book.`
      });

    // Conditional decrement keeps availability correct even under concurrent requests.
    const decremented = await Book.findOneAndUpdate(
      { _id: book_id, available_quantity: { $gte: 1 } },
      { $inc: { available_quantity: -1 } },
      { new: true }
    );
    if (!decremented)
      return res.status(409).json({
        success: false,
        message: `No copies of "${book.title}" are available right now.`
      });

    const issueDate = today();
    const dueDate   = addDays(issueDate, loanDays);
    const adminId   = req.session?.admin?.id && isValidId(req.session.admin.id)
      ? req.session.admin.id
      : null;

    let created;
    try {
      created = await BookIssue.create({
        book_id, student_id, issued_by: adminId, issue_date: issueDate, due_date: dueDate
      });
    } catch (createError) {
      await Book.updateOne({ _id: book_id }, { $inc: { available_quantity: 1 } });
      if (createError.code === 11000)
        return res.status(409).json({
          success: false,
          message: `${student.name} already has a copy of this book.`
        });
      throw createError;
    }

    const populated = await BookIssue
      .findById(created._id)
      .populate('book_id', 'title author isbn')
      .populate('student_id', 'name register_number')
      .lean();

    return res.status(201).json({
      success: true,
      message: 'Book issued successfully.',
      issue: mapIssue({
        ...populated,
        book_title:     populated.book_id?.title,
        book_author:    populated.book_id?.author,
        book_isbn:      populated.book_id?.isbn,
        student_name:   populated.student_id?.name,
        register_number: populated.student_id?.register_number
      })
    });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  POST /api/issues/:id/return  — return a book & record fine if late*/
/* ------------------------------------------------------------------ */
router.post('/:id/return', requirePermission('issue_return'), async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid issue id.' });

    const existing = await BookIssue.findById(req.params.id).lean();
    if (!existing) return res.status(404).json({ success: false, message: 'Issue record not found.' });
    if (existing.status === 'returned')
      return res.status(409).json({ success: false, message: 'This book has already been returned.' });

    const returnDate = today();
    const fineInfo = calculateFine(existing.due_date, returnDate);

    const returned = await BookIssue.findOneAndUpdate(
      { _id: req.params.id, status: 'issued' },
      { $set: { status: 'returned', return_date: returnDate, fine_amount: fineInfo.amount } },
      { new: true }
    );
    if (!returned)
      return res.status(409).json({ success: false, message: 'This book has already been returned.' });

    await Book.updateOne({ _id: returned.book_id }, { $inc: { available_quantity: 1 } });

    if (fineInfo.daysOverdue > 0 && fineInfo.amount > 0) {
      await Fine.findOneAndUpdate(
        { issue_id: returned._id },
        {
          $setOnInsert: {
            issue_id: returned._id,
            student_id: returned.student_id,
            book_id: returned.book_id,
            days_overdue: fineInfo.daysOverdue,
            daily_rate: fineInfo.dailyRate,
            amount: fineInfo.amount,
            status: 'pending'
          }
        },
        { upsert: true, new: true }
      );
    }

    const populated = await BookIssue
      .findById(returned._id)
      .populate('book_id', 'title author isbn')
      .populate('student_id', 'name register_number')
      .lean();

    return res.json({
      success: true,
      message: fineInfo.amount > 0
        ? `"${populated.book_id?.title || 'Book'}" returned. Overdue fine recorded: Rs.${fineInfo.amount}.`
        : `"${populated.book_id?.title || 'Book'}" returned successfully.`,
      fine: fineInfo.amount > 0 ? { days_overdue: fineInfo.daysOverdue, amount: fineInfo.amount } : null,
      issue: mapIssue({
        ...populated,
        book_title:      populated.book_id?.title,
        book_author:     populated.book_id?.author,
        book_isbn:       populated.book_id?.isbn,
        student_name:    populated.student_id?.name,
        register_number: populated.student_id?.register_number
      })
    });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
