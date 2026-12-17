'use strict';

const { mongoose } = require('../config/database');

const ALL_PERMISSIONS = [
  'manage_books',
  'manage_categories',
  'manage_students',
  'issue_return',
  'send_reminders',
  'manage_fines',
  'view_reports',
  'manage_staff'
];

const DEFAULT_LIBRARIAN_PERMISSIONS = [
  'manage_books',
  'manage_students',
  'issue_return',
  'send_reminders',
  'manage_fines',
  'view_reports'
];

const adminSchema = new mongoose.Schema(
  {
    username:      { type: String, required: true, unique: true, trim: true, maxlength: 50 },
    full_name:     { type: String, required: true, trim: true, maxlength: 100 },
    email:         { type: String, default: null, trim: true, lowercase: true, maxlength: 150 },
    phone:         { type: String, default: null, trim: true, maxlength: 20 },
    role:          { type: String, enum: ['admin', 'librarian'], default: 'admin' },
    permissions:   { type: [String], default: () => [...ALL_PERMISSIONS] },
    active:        { type: Boolean, default: true },
    password_hash: { type: String, required: true }
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    collection: 'admins'
  }
);

const Admin = mongoose.model('Admin', adminSchema);
Admin.ALL_PERMISSIONS = ALL_PERMISSIONS;
Admin.DEFAULT_LIBRARIAN_PERMISSIONS = DEFAULT_LIBRARIAN_PERMISSIONS;

module.exports = Admin;
