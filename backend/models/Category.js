'use strict';

const { mongoose } = require('../config/database');

const categorySchema = new mongoose.Schema(
  {
    name:        { type: String, required: true, unique: true, trim: true, maxlength: 80 },
    description: { type: String, default: null, maxlength: 255 }
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    collection: 'categories'
  }
);

module.exports = mongoose.model('Category', categorySchema);
