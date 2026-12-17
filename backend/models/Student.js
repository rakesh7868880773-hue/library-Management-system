'use strict';

const { mongoose } = require('../config/database');

const studentSchema = new mongoose.Schema(
  {
    register_number: { type: String, required: true, unique: true, trim: true, maxlength: 30 },
    name:            { type: String, required: true, trim: true, maxlength: 100 },
    department:      { type: String, required: true, trim: true, maxlength: 100 },
    email:           { type: String, required: true, unique: true, trim: true, lowercase: true, maxlength: 150 },
    phone:           { type: String, required: true, trim: true, maxlength: 20 },
    year_of_study:   { type: Number, required: true, min: 1, max: 5 },
    password_hash:   { type: String, default: null },
    active:          { type: Boolean, default: true },
    last_login_at:   { type: Date, default: null }
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    collection: 'students'
  }
);

studentSchema.index({ department: 1 });
studentSchema.index({ created_at: -1 });

module.exports = mongoose.model('Student', studentSchema);
