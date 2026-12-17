'use strict';

const { mongoose } = require('../config/database');

const notificationSchema = new mongoose.Schema(
  {
    student_id:    { type: mongoose.Schema.Types.ObjectId, ref: 'Student',   required: true },
    issue_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'BookIssue', default: null },
    book_id:       { type: mongoose.Schema.Types.ObjectId, ref: 'Book',      default: null },
    type:          {
      type: String,
      enum: ['due_soon', 'overdue', 'manual', 'issue_notice', 'return_notice'],
      required: true
    },
    channel:       { type: String, enum: ['sms'], default: 'sms' },
    phone:         { type: String, required: true, trim: true, maxlength: 20 },
    message:       { type: String, required: true, trim: true, maxlength: 500 },
    status:        { type: String, enum: ['sent', 'simulated', 'failed'], default: 'simulated' },
    provider:      { type: String, default: 'simulation', trim: true, maxlength: 40 },
    provider_ref:  { type: String, default: null, trim: true, maxlength: 120 },
    error_message: { type: String, default: null, trim: true, maxlength: 300 },
    sent_by:       { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null },
    sent_date:     { type: String, required: true } // 'YYYY-MM-DD'
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    collection: 'notifications'
  }
);

notificationSchema.index({ student_id: 1, created_at: -1 });
notificationSchema.index({ issue_id: 1, sent_date: 1 });
notificationSchema.index({ created_at: -1 });

module.exports = mongoose.model('Notification', notificationSchema);
