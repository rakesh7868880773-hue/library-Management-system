'use strict';

const express  = require('express');
const mongoose = require('mongoose');
const bcrypt   = require('bcryptjs');
const Admin    = require('../models/Admin');
const { requireRole } = require('../middleware/authMiddleware');

const router = express.Router();
const isValidId = id => mongoose.Types.ObjectId.isValid(id);

router.use(requireRole('admin'));

function mapStaff(doc) {
  const role = doc.role || 'admin';
  const permissions = role === 'admin'
    ? [...Admin.ALL_PERMISSIONS]
    : (Array.isArray(doc.permissions) && doc.permissions.length
        ? doc.permissions
        : [...Admin.DEFAULT_LIBRARIAN_PERMISSIONS]);

  return {
    id: doc._id,
    username: doc.username,
    full_name: doc.full_name,
    email: doc.email || null,
    phone: doc.phone || null,
    role,
    permissions,
    active: doc.active !== false,
    created_at: doc.created_at
  };
}

function sanitizePermissions(perms, role) {
  if (role === 'admin') return [...Admin.ALL_PERMISSIONS];
  const valid = new Set(Admin.ALL_PERMISSIONS.filter(p => p !== 'manage_staff'));
  const list = Array.isArray(perms) ? perms.filter(p => valid.has(p)) : [];
  return list.length ? list : [...Admin.DEFAULT_LIBRARIAN_PERMISSIONS];
}

/* GET /api/staff */
router.get('/', async (req, res, next) => {
  try {
    const staff = await Admin.find().sort({ role: 1, created_at: -1 }).lean();
    return res.json({
      success: true,
      staff: staff.map(mapStaff),
      availablePermissions: Admin.ALL_PERMISSIONS
    });
  } catch (err) {
    return next(err);
  }
});

/* POST /api/staff */
router.post('/', async (req, res, next) => {
  try {
    const username  = String(req.body.username || '').trim().slice(0, 50);
    const full_name = String(req.body.full_name || '').trim().slice(0, 100);
    const email     = req.body.email ? String(req.body.email).trim().toLowerCase().slice(0, 150) : null;
    const phone     = req.body.phone ? String(req.body.phone).trim().slice(0, 20) : null;
    const role      = ['admin', 'librarian'].includes(req.body.role) ? req.body.role : 'librarian';
    const password  = String(req.body.password || '');
    const active    = req.body.active === undefined ? true : Boolean(req.body.active);

    if (!username) return res.status(400).json({ success: false, message: 'Username is required.' });
    if (!full_name) return res.status(400).json({ success: false, message: 'Full name is required.' });
    if (password.length < 6 || password.length > 200)
      return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });

    const password_hash = await bcrypt.hash(password, 10);
    const permissions = sanitizePermissions(req.body.permissions, role);

    const created = await Admin.create({
      username,
      full_name,
      email,
      phone,
      role,
      permissions,
      active,
      password_hash
    });

    return res.status(201).json({
      success: true,
      message: `${role === 'admin' ? 'Admin' : 'Librarian'} account created successfully.`,
      member: mapStaff(created)
    });
  } catch (err) {
    if (err.code === 11000)
      return res.status(409).json({ success: false, message: 'A staff account with this username already exists.' });
    return next(err);
  }
});

/* PUT /api/staff/:id */
router.put('/:id', async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid staff id.' });

    const member = await Admin.findById(req.params.id);
    if (!member) return res.status(404).json({ success: false, message: 'Staff account not found.' });

    const full_name = String(req.body.full_name || member.full_name).trim().slice(0, 100);
    const email     = req.body.email !== undefined
      ? (req.body.email ? String(req.body.email).trim().toLowerCase().slice(0, 150) : null)
      : member.email;
    const phone     = req.body.phone !== undefined
      ? (req.body.phone ? String(req.body.phone).trim().slice(0, 20) : null)
      : member.phone;
    const nextRole  = ['admin', 'librarian'].includes(req.body.role) ? req.body.role : (member.role || 'admin');
    const nextActive = req.body.active !== undefined ? Boolean(req.body.active) : member.active !== false;

    if (!full_name) return res.status(400).json({ success: false, message: 'Full name is required.' });

    const isSelf = String(member._id) === String(req.session.admin.id);
    if (isSelf && (!nextActive || nextRole !== 'admin')) {
      return res.status(409).json({
        success: false,
        message: 'You cannot disable or demote your own currently signed-in admin account.'
      });
    }

    if (member.role === 'admin' && (nextRole !== 'admin' || !nextActive)) {
      const otherAdmins = await Admin.countDocuments({
        _id: { $ne: member._id },
        role: 'admin',
        active: { $ne: false }
      });
      if (otherAdmins < 1) {
        return res.status(409).json({
          success: false,
          message: 'Cannot remove or disable the last active administrator.'
        });
      }
    }

    if (req.body.password) {
      const pwd = String(req.body.password);
      if (pwd.length < 6 || pwd.length > 200)
        return res.status(400).json({ success: false, message: 'Password must be at least 6 characters.' });
      member.password_hash = await bcrypt.hash(pwd, 10);
    }

    member.full_name = full_name;
    member.email = email;
    member.phone = phone;
    member.role = nextRole;
    member.active = nextActive;
    member.permissions = sanitizePermissions(req.body.permissions ?? member.permissions, nextRole);
    await member.save();

    return res.json({
      success: true,
      message: 'Staff account updated successfully.',
      member: mapStaff(member)
    });
  } catch (err) {
    return next(err);
  }
});

/* DELETE /api/staff/:id */
router.delete('/:id', async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid staff id.' });

    if (String(req.params.id) === String(req.session.admin.id)) {
      return res.status(409).json({ success: false, message: 'You cannot delete your own account.' });
    }

    const member = await Admin.findById(req.params.id);
    if (!member) return res.status(404).json({ success: false, message: 'Staff account not found.' });

    if ((member.role || 'admin') === 'admin') {
      const otherAdmins = await Admin.countDocuments({ _id: { $ne: member._id }, role: 'admin' });
      if (otherAdmins < 1) {
        return res.status(409).json({ success: false, message: 'Cannot delete the last administrator account.' });
      }
    }

    await Admin.findByIdAndDelete(req.params.id);
    return res.json({ success: true, message: 'Staff account deleted.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
