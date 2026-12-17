'use strict';

const { mongoose } = require('../config/database');

const bookIssueSchema = new mongoose.Schema(
  {
    book_id:          { type: mongoose.Schema.Types.ObjectId, ref: 'Book',    required: true },
    student_id:       { type: mongoose.Schema.Types.ObjectId, ref: 'Student', required: true },
    issued_by:        { type: mongoose.Schema.Types.ObjectId, ref: 'Admin',   default: null },
    issue_date:       { type: String, required: true },   // 'YYYY-MM-DD'
    due_date:         { type: String, required: true },   // 'YYYY-MM-DD'
    return_date:      { type: String, default: null },    // 'YYYY-MM-DD'
    status:           { type: String, enum: ['issued', 'returned'], default: 'issued' },
    fine_amount:      { type: Number, default: 0, min: 0 },
    last_reminded_at: { type: String, default: null }     // 'YYYY-MM-DD'
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    collection: 'book_issues'
  }
);

bookIssueSchema.index({ student_id: 1, status: 1 });
bookIssueSchema.index({ book_id: 1, status: 1 });
bookIssueSchema.index({ status: 1, due_date: 1 });
bookIssueSchema.index({ issued_by: 1 });
bookIssueSchema.index(
  { book_id: 1, student_id: 1 },
  { unique: true, partialFilterExpression: { status: 'issued' } }
);

module.exports = mongoose.model('BookIssue', bookIssueSchema);
