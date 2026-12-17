'use strict';

const { mongoose } = require('../config/database');

const fineSchema = new mongoose.Schema(
  {
    issue_id:     { type: mongoose.Schema.Types.ObjectId, ref: 'BookIssue', required: true, unique: true },
    student_id:   { type: mongoose.Schema.Types.ObjectId, ref: 'Student',   required: true },
    book_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'Book',      required: true },
    days_overdue: { type: Number, required: true, min: 1 },
    daily_rate:   { type: Number, required: true, min: 0 },
    amount:       { type: Number, required: true, min: 0 },
    status:       { type: String, enum: ['pending', 'paid', 'waived'], default: 'pending' },
    paid_at:      { type: Date, default: null },
    notes:        { type: String, default: null, trim: true, maxlength: 255 },
    updated_by:   { type: mongoose.Schema.Types.ObjectId, ref: 'Admin', default: null }
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    collection: 'fines'
  }
);

fineSchema.index({ student_id: 1, status: 1 });
fineSchema.index({ status: 1, created_at: -1 });

module.exports = mongoose.model('Fine', fineSchema);
