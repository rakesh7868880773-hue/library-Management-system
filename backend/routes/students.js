'use strict';

const express  = require('express');
const mongoose = require('mongoose');
const bcrypt   = require('bcryptjs');

const Student   = require('../models/Student');
const BookIssue = require('../models/BookIssue');
const Fine      = require('../models/Fine');
const { requireRole, requirePermission } = require('../middleware/authMiddleware');
const { calculateFine } = require('../services/reminderService');

const router = express.Router();

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isValidId = id => mongoose.Types.ObjectId.isValid(id);

function sanitizeInt(value, fallback = 0) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseStudentQr(raw) {
  const text = String(raw || '').trim();
  const match = text.match(/^LMS:STUDENT:(.+)$/i);
  return match ? match[1].trim() : text;
}

function mapStudent(s, extra = {}) {
  return {
    id:              s._id,
    register_number: s.register_number,
    name:            s.name,
    department:      s.department,
    email:           s.email,
    phone:           s.phone,
    year_of_study:   s.year_of_study,
    active:          s.active !== false,
    has_password:    Boolean(s.password_hash),
    created_at:      s.created_at,
    updated_at:      s.updated_at,
    ...extra
  };
}

function readFields(body) {
  return {
    register_number: String(body.register_number || '').trim().slice(0, 30),
    name:            String(body.name || '').trim().slice(0, 100),
    department:      String(body.department || '').trim().slice(0, 100),
    email:           String(body.email || '').trim().toLowerCase().slice(0, 150),
    phone:           String(body.phone || '').trim().slice(0, 20),
    year_of_study:   sanitizeInt(body.year_of_study, 0)
  };
}

function validate(fields) {
  if (!fields.register_number) return 'Register number is required.';
  if (!fields.name)            return 'Name is required.';
  if (!fields.department)      return 'Department is required.';
  if (!fields.email)           return 'Email is required.';
  if (!fields.phone)           return 'Phone is required.';
  if (fields.year_of_study < 1 || fields.year_of_study > 5)
    return 'Year of study must be between 1 and 5.';
  if (!EMAIL_RE.test(fields.email))
    return 'Invalid email address.';
  return null;
}

function duplicateMessage(error) {
  if (error.keyPattern && error.keyPattern.email)
    return 'A student with this email already exists.';
  return 'A student with this register number already exists.';
}

/* ------------------------------------------------------------------ */
/*  GET /api/students?search=&department=&year=&page=&limit=          */
/* ------------------------------------------------------------------ */
router.get('/', async (req, res, next) => {
  try {
    const search     = String(req.query.search     || '').trim().slice(0, 100);
    const department = String(req.query.department || '').trim().slice(0, 100);
    const year       = sanitizeInt(req.query.year, 0);
    const page       = Math.max(1, sanitizeInt(req.query.page, 1));
    const limit      = Math.min(50, Math.max(1, sanitizeInt(req.query.limit, 20)));
    const skip       = (page - 1) * limit;

    const match = {};
    if (search) {
      const re = new RegExp(escapeRegex(search), 'i');
      match.$or = [{ name: re }, { register_number: re }, { email: re }, { phone: re }];
    }
    if (department) match.department = department;
    if (year >= 1 && year <= 5) match.year_of_study = year;

    const pipeline = [
      { $match: match },
      {
        $lookup: {
          from: 'book_issues',
          let:  { studentId: '$_id' },
          pipeline: [
            { $match: { $expr: { $eq: ['$student_id', '$$studentId'] } } },
            {
              $group: {
                _id: null,
                total_issues:  { $sum: 1 },
                active_issues: { $sum: { $cond: [{ $eq: ['$status', 'issued'] }, 1, 0] } }
              }
            }
          ],
          as: 'issueStats'
        }
      },
      {
        $addFields: {
          total_issues:  { $ifNull: [{ $arrayElemAt: ['$issueStats.total_issues', 0] }, 0] },
          active_issues: { $ifNull: [{ $arrayElemAt: ['$issueStats.active_issues', 0] }, 0] }
        }
      },
      { $sort: { created_at: -1, _id: -1 } },
      {
        $facet: {
          meta: [{ $count: 'total' }],
          rows: [
            { $skip: skip },
            { $limit: limit },
            {
              $project: {
                _id: 0,
                id: '$_id',
                register_number: 1, name: 1, department: 1, email: 1,
                phone: 1, year_of_study: 1, active: { $ifNull: ['$active', true] },
                created_at: 1,
                total_issues: 1, active_issues: 1
              }
            }
          ]
        }
      }
    ];

    const [result] = await Student.aggregate(pipeline);
    const total = result.meta[0]?.total || 0;

    return res.json({
      success: true,
      students: result.rows,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  GET /api/students/departments  — distinct list for filter         */
/* ------------------------------------------------------------------ */
router.get('/departments', async (req, res, next) => {
  try {
    const departments = await Student.distinct('department');
    departments.sort((a, b) => a.localeCompare(b));
    return res.json({ success: true, departments });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  GET /api/students/lookup?code=...  — lookup by register no or QR  */
/* ------------------------------------------------------------------ */
router.get('/lookup', async (req, res, next) => {
  try {
    const regNo = parseStudentQr(req.query.code || '');
    if (!regNo) return res.status(400).json({ success: false, message: 'Register number or QR code is required.' });

    const student = await Student.findOne({
      register_number: new RegExp(`^${escapeRegex(regNo)}$`, 'i')
    }).lean();
    if (!student) return res.status(404).json({ success: false, message: `No student found for "${regNo}".` });

    const [issues, fines] = await Promise.all([
      BookIssue.find({ student_id: student._id })
        .sort({ _id: -1 })
        .limit(15)
        .populate('book_id', 'title author isbn')
        .lean(),
      Fine.find({ student_id: student._id, status: 'pending' }).lean()
    ]);

    const activeIssues = issues
      .filter(i => i.status === 'issued')
      .map(i => {
        const fineInfo = calculateFine(i.due_date);
        return {
          id: i._id,
          issue_date: i.issue_date,
          due_date: i.due_date,
          status: i.status,
          days_overdue: fineInfo.daysOverdue,
          accrued_fine: fineInfo.amount,
          book_title: i.book_id?.title || '',
          book_author: i.book_id?.author || ''
        };
      });

    const recordedPending = fines.reduce((sum, f) => sum + (f.amount || 0), 0);
    const accruingPending = activeIssues.reduce((sum, i) => sum + (i.accrued_fine || 0), 0);

    return res.json({
      success: true,
      student: mapStudent(student, {
        pending_fines: recordedPending + accruingPending,
        active_count: activeIssues.length
      }),
      activeIssues
    });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  POST /api/students/import — College student DB sync / bulk import */
/* ------------------------------------------------------------------ */
router.post('/import', requirePermission('manage_students'), async (req, res, next) => {
  try {
    const rows = Array.isArray(req.body.students) ? req.body.students : [];
    const updateExisting = req.body.update_existing === true;

    if (!rows.length) {
      return res.status(400).json({ success: false, message: 'Provide a non-empty list of students to import.' });
    }
    if (rows.length > 500) {
      return res.status(400).json({ success: false, message: 'Maximum 500 student records per import batch.' });
    }

    let imported = 0;
    let updated = 0;
    let skipped = 0;
    const errors = [];

    for (let idx = 0; idx < rows.length; idx += 1) {
      const raw = rows[idx] || {};
      const fields = readFields(raw);
      const invalid = validate(fields);
      if (invalid) {
        errors.push(`Row ${idx + 1} (${fields.register_number || 'unknown'}): ${invalid}`);
        continue;
      }

      const existing = await Student.findOne({ register_number: fields.register_number });
      if (existing) {
        if (!updateExisting) {
          skipped += 1;
          continue;
        }
        try {
          Object.assign(existing, fields);
          if (raw.password && String(raw.password).length >= 6) {
            existing.password_hash = await bcrypt.hash(String(raw.password), 10);
          }
          await existing.save();
          updated += 1;
        } catch (err) {
          errors.push(`Row ${idx + 1} (${fields.register_number}): ${err.code === 11000 ? duplicateMessage(err) : err.message}`);
        }
        continue;
      }

      try {
        const rawPwd = raw.password && String(raw.password).length >= 4
          ? String(raw.password)
          : fields.register_number;
        const password_hash = await bcrypt.hash(rawPwd, 10);
        await Student.create({ ...fields, password_hash, active: true });
        imported += 1;
      } catch (err) {
        errors.push(`Row ${idx + 1} (${fields.register_number}): ${err.code === 11000 ? duplicateMessage(err) : err.message}`);
      }
    }

    return res.json({
      success: true,
      message: `Import complete: ${imported} added, ${updated} updated, ${skipped} skipped.`,
      summary: { imported, updated, skipped, failed: errors.length, errors: errors.slice(0, 20) }
    });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  GET /api/students/:id                                             */
/* ------------------------------------------------------------------ */
router.get('/:id', async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid student id.' });

    const student = await Student.findById(req.params.id).lean();
    if (!student) return res.status(404).json({ success: false, message: 'Student not found.' });

    const [issues, fines] = await Promise.all([
      BookIssue.find({ student_id: student._id })
        .sort({ _id: -1 })
        .limit(30)
        .populate('book_id', 'title author isbn')
        .lean(),
      Fine.find({ student_id: student._id, status: 'pending' }).lean()
    ]);

    const activeIssues = issues
      .filter(i => i.status === 'issued')
      .map(i => {
        const fineInfo = calculateFine(i.due_date);
        return {
          id:          i._id,
          issue_date:  i.issue_date,
          due_date:    i.due_date,
          status:      i.status,
          days_overdue: fineInfo.daysOverdue,
          accrued_fine: fineInfo.amount,
          book_title:  i.book_id?.title  || null,
          book_author: i.book_id?.author || null
        };
      });

    const history = issues.map(i => ({
      id: i._id,
      issue_date: i.issue_date,
      due_date: i.due_date,
      return_date: i.return_date,
      status: i.status,
      fine_amount: i.fine_amount || 0,
      book_title: i.book_id?.title || null,
      book_author: i.book_id?.author || null
    }));

    const recordedPending = fines.reduce((sum, f) => sum + (f.amount || 0), 0);
    const accruingPending = activeIssues.reduce((sum, i) => sum + (i.accrued_fine || 0), 0);

    return res.json({
      success: true,
      student: mapStudent(student, { pending_fines: recordedPending + accruingPending }),
      activeIssues,
      history
    });
  } catch (error) {
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  POST /api/students                                                */
/* ------------------------------------------------------------------ */
router.post('/', requirePermission('manage_students'), async (req, res, next) => {
  try {
    const fields = readFields(req.body);
    const invalid = validate(fields);
    if (invalid) return res.status(400).json({ success: false, message: invalid });

    const rawPassword = String(req.body.password || '').trim();
    if (rawPassword && (rawPassword.length < 4 || rawPassword.length > 200)) {
      return res.status(400).json({ success: false, message: 'Password must be at least 4 characters.' });
    }
    const password_hash = await bcrypt.hash(rawPassword || fields.register_number, 10);
    const active = req.body.active === undefined ? true : Boolean(req.body.active);

    const student = await Student.create({ ...fields, password_hash, active });
    return res.status(201).json({
      success: true,
      message: 'Student added successfully.',
      student: mapStudent(student)
    });
  } catch (error) {
    if (error.code === 11000)
      return res.status(409).json({ success: false, message: duplicateMessage(error) });
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  PUT /api/students/:id                                             */
/* ------------------------------------------------------------------ */
router.put('/:id', requirePermission('manage_students'), async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid student id.' });

    const existing = await Student.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Student not found.' });

    const fields = readFields(req.body);
    const invalid = validate(fields);
    if (invalid) return res.status(400).json({ success: false, message: invalid });

    const rawPassword = String(req.body.password || '').trim();
    if (rawPassword) {
      if (rawPassword.length < 4 || rawPassword.length > 200) {
        return res.status(400).json({ success: false, message: 'Password must be at least 4 characters.' });
      }
      existing.password_hash = await bcrypt.hash(rawPassword, 10);
    }

    if (req.body.active !== undefined) {
      existing.active = Boolean(req.body.active);
    }

    Object.assign(existing, fields);
    await existing.save();

    return res.json({
      success: true,
      message: 'Student updated successfully.',
      student: mapStudent(existing)
    });
  } catch (error) {
    if (error.code === 11000)
      return res.status(409).json({ success: false, message: duplicateMessage(error) });
    return next(error);
  }
});

/* ------------------------------------------------------------------ */
/*  DELETE /api/students/:id                                          */
/* ------------------------------------------------------------------ */
router.delete('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid student id.' });

    const active = await BookIssue.countDocuments({ student_id: req.params.id, status: 'issued' });
    if (active > 0)
      return res.status(409).json({
        success: false,
        message: 'Cannot delete this student while they have books currently issued.'
      });

    const history = await BookIssue.countDocuments({ student_id: req.params.id });
    if (history > 0)
      return res.status(409).json({
        success: false,
        message: 'Cannot delete this student because they have issue history.'
      });

    const result = await Student.findByIdAndDelete(req.params.id);
    if (!result) return res.status(404).json({ success: false, message: 'Student not found.' });

    return res.json({ success: true, message: 'Student deleted successfully.' });
  } catch (error) {
    return next(error);
  }
});

module.exports = router;
