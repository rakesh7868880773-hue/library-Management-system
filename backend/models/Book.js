'use strict';

const { mongoose } = require('../config/database');

const bookSchema = new mongoose.Schema(
  {
    title:              { type: String, required: true, trim: true, maxlength: 200 },
    author:             { type: String, required: true, trim: true, maxlength: 150 },
    isbn:               { type: String, required: true, unique: true, trim: true, maxlength: 20 },
    publisher:          { type: String, default: null, trim: true, maxlength: 150 },
    category_id:        { type: mongoose.Schema.Types.ObjectId, ref: 'Category', default: null },
    total_quantity:     { type: Number, required: true, min: 1, max: 9999, default: 1 },
    available_quantity: { type: Number, required: true, min: 0, default: 1 }
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    collection: 'books'
  }
);

bookSchema.index({ category_id: 1 });
bookSchema.index({ created_at: -1 });

module.exports = mongoose.model('Book', bookSchema);
