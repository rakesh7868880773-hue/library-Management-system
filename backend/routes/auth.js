'use strict';

const express = require('express');
const bcrypt  = require('bcryptjs');
const Admin   = require('../models/Admin');
const Student = require('../models/Student');

const router = express.Router();
const SESSION_COOKIE_NAME = 'lms.sid';

// Constant-time dummy hash used when user is not found (prevents timing attacks)
const DUMMY_HASH = bcrypt.hashSync('this-password-is-never-used', 10);

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* POST /api/auth/login (Admin & Librarian portal) */
router.post('/login', async (req, res, next) => {
  const username = String(req.body.username || '').trim();
  const password = String(req.body.password || '');
  const portal   = String(req.body.portal   || '').trim().toLowerCase();

  if (!username || !password)
    return res.status(400).json({ success: false, message: 'Username and password are required.' });
  if (username.length > 50 || password.length > 200)
    return res.status(400).json({ success: false, message: 'Invalid username or password.' });

  try {
    const admin = await Admin.findOne({ username });
    const hash  = admin ? admin.password_hash : DUMMY_HASH;
    const match = await bcrypt.compare(password, hash);

    if (!admin || !match)
      return res.status(401).json({ success: false, message: 'Invalid username or password.' });

    if (admin.active === false)
      return res.status(403).json({ success: false, message: 'This account is disabled. Contact the administrator.' });

    const role = admin.role || 'admin';
    if (portal === 'admin' && role !== 'admin') {
      return res.status(403).json({
        success: false,
        message: 'Please sign in through the Librarian portal with your librarian account.'
      });
    }
    if (portal === 'librarian' && role !== 'librarian' && role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Librarian access required.' });
    }

    const permissions = role === 'admin'
      ? [...Admin.ALL_PERMISSIONS]
      : (Array.isArray(admin.permissions) && admin.permissions.length
          ? admin.permissions
          : [...Admin.DEFAULT_LIBRARIAN_PERMISSIONS]);

    req.session.regenerate(err => {
      if (err) return next(err);

      req.session.admin = {
        id:          admin._id.toString(),
        username:    admin.username,
        fullName:    admin.full_name,
        role,
        permissions
      };

      req.session.save(saveErr => {
        if (saveErr) return next(saveErr);
        return res.json({
          success: true,
          message: 'Signed in successfully.',
          role,
          admin: req.session.admin
        });
      });
    });
  } catch (err) {
    return next(err);
  }
});

/* POST /api/auth/student-login (Student portal via register number + password) */
router.post('/student-login', async (req, res, next) => {
  const registerNumber = String(req.body.register_number || req.body.username || '').trim();
  const password       = String(req.body.password || '');

  if (!registerNumber || !password)
    return res.status(400).json({ success: false, message: 'Register number and password are required.' });
  if (registerNumber.length > 30 || password.length > 200)
    return res.status(400).json({ success: false, message: 'Invalid register number or password.' });

  try {
    const student = await Student.findOne({
      register_number: new RegExp(`^${escapeRegex(registerNumber)}$`, 'i')
    });

    if (!student) {
      await bcrypt.compare(password, DUMMY_HASH);
      return res.status(401).json({ success: false, message: 'Invalid register number or password.' });
    }

    if (student.active === false) {
      return res.status(403).json({
        success: false,
        message: 'Your student library portal is currently disabled. Contact the library office.'
      });
    }

    let match = false;
    if (student.password_hash) {
      match = await bcrypt.compare(password, student.password_hash);
    } else if (password === student.register_number) {
      // Legacy seeded student without password_hash: default initial password = register number.
      student.password_hash = await bcrypt.hash(password, 10);
      match = true;
    } else {
      await bcrypt.compare(password, DUMMY_HASH);
    }

    if (!match) {
      return res.status(401).json({ success: false, message: 'Invalid register number or password.' });
    }

    student.last_login_at = new Date();
    await student.save();

    req.session.regenerate(err => {
      if (err) return next(err);

      req.session.student = {
        id:             student._id.toString(),
        registerNumber: student.register_number,
        name:           student.name,
        department:     student.department,
        yearOfStudy:    student.year_of_study
      };

      req.session.save(saveErr => {
        if (saveErr) return next(saveErr);
        return res.json({
          success: true,
          message: 'Signed in successfully.',
          role: 'student',
          student: req.session.student
        });
      });
    });
  } catch (err) {
    return next(err);
  }
});

/* GET /api/auth/me */
router.get('/me', (req, res) => {
  if (req.session?.admin) {
    return res.json({
      success: true,
      role: req.session.admin.role || 'admin',
      admin: req.session.admin
    });
  }
  if (req.session?.student) {
    return res.json({
      success: true,
      role: 'student',
      student: req.session.student
    });
  }
  return res.status(401).json({ success: false, message: 'Not authenticated.' });
});

/* POST /api/auth/logout */
router.post('/logout', (req, res) => {
  if (!req.session) return res.json({ success: true, message: 'Already logged out.' });

  req.session.destroy(err => {
    if (err)
      return res.status(500).json({ success: false, message: 'Could not log out. Please try again.' });
    res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
    return res.json({ success: true, message: 'Logged out successfully.' });
  });
});

module.exports = router;
