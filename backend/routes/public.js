'use strict';

const express  = require('express');
const mongoose = require('mongoose');
const Book     = require('../models/Book');
const Category = require('../models/Category');

const router = express.Router();

const isValidId = id => mongoose.Types.ObjectId.isValid(id);

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* GET /api/public/books?search=&category=&available=&limit= */
router.get('/books', async (req, res, next) => {
  try {
    const search        = String(req.query.search || '').trim().slice(0, 100);
    const category      = String(req.query.category || '').trim();
    const onlyAvailable = req.query.available === 'true';
    const page          = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit         = Math.min(24, Math.max(1, parseInt(req.query.limit, 10) || 12));
    const skip          = (page - 1) * limit;

    const filter = {};
    if (search) {
      const re = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ title: re }, { author: re }, { isbn: re }];
    }
    if (category && isValidId(category)) {
      filter.category_id = category;
    }
    if (onlyAvailable) {
      filter.available_quantity = { $gte: 1 };
    }

    const [total, books, categories, statsAgg] = await Promise.all([
      Book.countDocuments(filter),
      Book.find(filter)
        .populate('category_id', 'name')
        .sort({ available_quantity: -1, title: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Category.find().sort({ name: 1 }).lean(),
      Book.aggregate([
        {
          $group: {
            _id: null,
            totalTitles: { $sum: 1 },
            totalCopies: { $sum: '$total_quantity' },
            availableCopies: { $sum: '$available_quantity' }
          }
        }
      ])
    ]);

    return res.json({
      success: true,
      books: books.map(b => ({
        id: b._id,
        title: b.title,
        author: b.author,
        isbn: b.isbn,
        publisher: b.publisher,
        category_id: b.category_id?._id || null,
        category_name: b.category_id?.name || null,
        total_quantity: b.total_quantity,
        available_quantity: b.available_quantity
      })),
      categories: categories.map(c => ({ id: c._id, name: c.name })),
      stats: {
        totalTitles: statsAgg[0]?.totalTitles || 0,
        totalCopies: statsAgg[0]?.totalCopies || 0,
        availableCopies: statsAgg[0]?.availableCopies || 0,
        totalCategories: categories.length
      },
      pagination: { total, page, limit, pages: Math.ceil(total / limit) }
    });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
