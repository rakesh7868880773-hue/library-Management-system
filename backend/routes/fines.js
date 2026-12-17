'use strict';

const express  = require('express');
const mongoose = require('mongoose');
const Fine      = require('../models/Fine');
const BookIssue = require('../models/BookIssue');
const { requirePermission } = require('../middleware/authMiddleware');
const { calculateFine, todayStr } = require('../services/reminderService');

const router = express.Router();
const isValidId = id => mongoose.Types.ObjectId.isValid(id);

/* GET /api/fines?status= */
router.get('/', async (req, res, next) => {
  try {
    const status = ['pending', 'paid', 'waived', ''].includes(req.query.status || '')
      ? String(req.query.status || '')
      : '';

    const filter = status ? { status } : {};

    const [recordedFines, overdueIssues] = await Promise.all([
      Fine.find(filter)
        .sort({ created_at: -1 })
        .limit(100)
        .populate('student_id', 'name register_number department phone')
        .populate('book_id', 'title author isbn')
        .populate('issue_id', 'issue_date due_date return_date')
        .lean(),
      (!status || status === 'pending')
        ? BookIssue.find({ status: 'issued', due_date: { $lt: todayStr() } })
            .sort({ due_date: 1 })
            .limit(100)
            .populate('student_id', 'name register_number department phone')
            .populate('book_id', 'title author isbn')
            .lean()
        : Promise.resolve([])
    ]);

    const recorded = recordedFines.map(f => ({
      id: f._id,
      source: 'recorded',
      issue_id: f.issue_id?._id || f.issue_id,
      student_id: f.student_id?._id || null,
      student_name: f.student_id?.name || '',
      register_number: f.student_id?.register_number || '',
      department: f.student_id?.department || '',
      phone: f.student_id?.phone || '',
      book_title: f.book_id?.title || '',
      book_author: f.book_id?.author || '',
      due_date: f.issue_id?.due_date || null,
      return_date: f.issue_id?.return_date || null,
      days_overdue: f.days_overdue,
      daily_rate: f.daily_rate,
      amount: f.amount,
      status: f.status,
      paid_at: f.paid_at,
      notes: f.notes || null,
      created_at: f.created_at
    }));

    const accruing = overdueIssues.map(i => {
      const calc = calculateFine(i.due_date);
      return {
        id: `accruing-${i._id}`,
        source: 'accruing',
        issue_id: i._id,
        student_id: i.student_id?._id || null,
        student_name: i.student_id?.name || '',
        register_number: i.student_id?.register_number || '',
        department: i.student_id?.department || '',
        phone: i.student_id?.phone || '',
        book_title: i.book_id?.title || '',
        book_author: i.book_id?.author || '',
        due_date: i.due_date,
        return_date: null,
        days_overdue: calc.daysOverdue,
        daily_rate: calc.dailyRate,
        amount: calc.amount,
        status: 'accruing',
        paid_at: null,
        notes: 'Book not yet returned (fine accrues daily)',
        created_at: i.created_at
      };
    });

    const summaryAgg = await Fine.aggregate([
      { $group: { _id: '$status', total: { $sum: '$amount' }, count: { $sum: 1 } } }
    ]);
    const byStatus = Object.fromEntries(summaryAgg.map(x => [x._id, x]));
    const accruingTotal = accruing.reduce((s, x) => s + x.amount, 0);

    return res.json({
      success: true,
      fines: [...accruing, ...recorded],
      summary: {
        pending_recorded: byStatus.pending?.total || 0,
        pending_accruing: accruingTotal,
        pending_total: (byStatus.pending?.total || 0) + accruingTotal,
        paid_total: byStatus.paid?.total || 0,
        waived_total: byStatus.waived?.total || 0,
        pending_count: (byStatus.pending?.count || 0) + accruing.length
      }
    });
  } catch (err) {
    return next(err);
  }
});

/* POST /api/fines/:id/pay */
router.post('/:id/pay', requirePermission('manage_fines'), async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid fine id.' });

    const fine = await Fine.findById(req.params.id);
    if (!fine) return res.status(404).json({ success: false, message: 'Fine record not found.' });
    if (fine.status !== 'pending')
      return res.status(409).json({ success: false, message: `Fine is already marked as ${fine.status}.` });

    fine.status = 'paid';
    fine.paid_at = new Date();
    fine.notes = req.body.notes ? String(req.body.notes).trim().slice(0, 255) : 'Paid at library desk';
    fine.updated_by = req.session?.admin?.id || null;
    await fine.save();

    return res.json({ success: true, message: `Fine of Rs.${fine.amount} marked as paid.` });
  } catch (err) {
    return next(err);
  }
});

/* POST /api/fines/:id/waive */
router.post('/:id/waive', requirePermission('manage_fines'), async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid fine id.' });

    const fine = await Fine.findById(req.params.id);
    if (!fine) return res.status(404).json({ success: false, message: 'Fine record not found.' });
    if (fine.status !== 'pending')
      return res.status(409).json({ success: false, message: `Fine is already marked as ${fine.status}.` });

    fine.status = 'waived';
    fine.notes = req.body.notes ? String(req.body.notes).trim().slice(0, 255) : 'Waived by staff';
    fine.updated_by = req.session?.admin?.id || null;
    await fine.save();

    return res.json({ success: true, message: `Fine of Rs.${fine.amount} waived.` });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
