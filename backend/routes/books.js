'use strict';

const express   = require('express');
const mongoose  = require('mongoose');
const Book      = require('../models/Book');
const Category  = require('../models/Category');
const BookIssue = require('../models/BookIssue');
const { requireRole, requirePermission } = require('../middleware/authMiddleware');

const router = express.Router();

const isValidId = id => mongoose.Types.ObjectId.isValid(id);

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseBookQr(raw) {
  const text = String(raw || '').trim();
  const match = text.match(/^LMS:BOOK:(.+)$/i);
  return match ? match[1].trim() : text;
}

/* ------------------------------------------------------------------ */
/*  GET /api/books?search=&category=&page=&limit=                     */
/* ------------------------------------------------------------------ */
router.get('/', async (req, res, next) => {
  try {
    const search   = String(req.query.search   || '').trim().slice(0, 100);
    const category = req.query.category || '';
    const page     = Math.max(1,  parseInt(req.query.page,  10) || 1);
    const limit    = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip     = (page - 1) * limit;

    const filter = {};
    if (search) {
      const re = new RegExp(escapeRegex(search), 'i');
      filter.$or = [{ title: re }, { author: re }, { isbn: re }];
    }
    if (category && isValidId(category)) {
      filter.category_id = category;
    }

    const [total, books] = await Promise.all([
      Book.countDocuments(filter),
      Book.find(filter)
          .populate('category_id', 'name')
          .sort({ created_at: -1, _id: -1 })
          .skip(skip)
          .limit(limit)
          .lean()
    ]);

    const rows = books.map(b => ({
      id:                 b._id,
      title:              b.title,
      author:             b.author,
      isbn:               b.isbn,
      publisher:          b.publisher,
      total_quantity:     b.total_quantity,
      available_quantity: b.available_quantity,
      created_at:         b.created_at,
      category_id:        b.category_id?._id   || null,
      category_name:      b.category_id?.name  || null
    }));

    return res.json({
      success: true,
      books: rows,
      pagination: { total, page, limit, pages: Math.ceil(total / limit) }
    });
  } catch (err) {
    return next(err);
  }
});

/* GET /api/books/lookup?code=... (ISBN or QR payload LMS:BOOK:<isbn>) */
router.get('/lookup', async (req, res, next) => {
  try {
    const code = parseBookQr(req.query.code || '');
    if (!code) return res.status(400).json({ success: false, message: 'Book code or ISBN is required.' });

    const b = await Book.findOne({ isbn: new RegExp(`^${escapeRegex(code)}$`, 'i') })
      .populate('category_id', 'name')
      .lean();
    if (!b) return res.status(404).json({ success: false, message: `No book found matching "${code}".` });

    return res.json({
      success: true,
      book: {
        id: b._id,
        title: b.title,
        author: b.author,
        isbn: b.isbn,
        publisher: b.publisher,
        total_quantity: b.total_quantity,
        available_quantity: b.available_quantity,
        category_id: b.category_id?._id || null,
        category_name: b.category_id?.name || null
      }
    });
  } catch (err) {
    return next(err);
  }
});

/* GET /api/books/categories */
router.get('/categories', async (req, res, next) => {
  try {
    const [categories, counts] = await Promise.all([
      Category.find().sort({ name: 1 }).lean(),
      Book.aggregate([{ $group: { _id: '$category_id', count: { $sum: 1 } } }])
    ]);
    const countMap = new Map(counts.map(c => [String(c._id), c.count]));
    return res.json({
      success: true,
      categories: categories.map(c => ({
        id: c._id,
        name: c.name,
        description: c.description,
        book_count: countMap.get(String(c._id)) || 0
      }))
    });
  } catch (err) {
    return next(err);
  }
});

/* POST /api/books/categories */
router.post('/categories', requireRole('admin'), async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim().slice(0, 80);
    const description = req.body.description ? String(req.body.description).trim().slice(0, 255) : null;
    if (!name) return res.status(400).json({ success: false, message: 'Category name is required.' });

    const created = await Category.create({ name, description });
    return res.status(201).json({
      success: true,
      message: 'Category created successfully.',
      category: { id: created._id, name: created.name, description: created.description, book_count: 0 }
    });
  } catch (err) {
    if (err.code === 11000)
      return res.status(409).json({ success: false, message: 'A category with this name already exists.' });
    return next(err);
  }
});

/* PUT /api/books/categories/:id */
router.put('/categories/:id', requireRole('admin'), async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid category id.' });

    const name = String(req.body.name || '').trim().slice(0, 80);
    const description = req.body.description ? String(req.body.description).trim().slice(0, 255) : null;
    if (!name) return res.status(400).json({ success: false, message: 'Category name is required.' });

    const updated = await Category.findByIdAndUpdate(
      req.params.id,
      { $set: { name, description } },
      { new: true, runValidators: true }
    );
    if (!updated) return res.status(404).json({ success: false, message: 'Category not found.' });

    return res.json({
      success: true,
      message: 'Category updated successfully.',
      category: { id: updated._id, name: updated.name, description: updated.description }
    });
  } catch (err) {
    if (err.code === 11000)
      return res.status(409).json({ success: false, message: 'A category with this name already exists.' });
    return next(err);
  }
});

/* DELETE /api/books/categories/:id */
router.delete('/categories/:id', requireRole('admin'), async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid category id.' });

    const inUse = await Book.countDocuments({ category_id: req.params.id });
    if (inUse > 0)
      return res.status(409).json({
        success: false,
        message: `Cannot delete this category while ${inUse} book(s) belong to it.`
      });

    const deleted = await Category.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ success: false, message: 'Category not found.' });

    return res.json({ success: true, message: 'Category deleted successfully.' });
  } catch (err) {
    return next(err);
  }
});

/* GET /api/books/:id */
router.get('/:id', async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid book id.' });

    const b = await Book.findById(req.params.id).populate('category_id', 'name').lean();
    if (!b) return res.status(404).json({ success: false, message: 'Book not found.' });

    return res.json({
      success: true,
      book: {
        id: b._id, title: b.title, author: b.author, isbn: b.isbn,
        publisher: b.publisher, total_quantity: b.total_quantity,
        available_quantity: b.available_quantity,
        created_at: b.created_at, updated_at: b.updated_at,
        category_id: b.category_id?._id || null,
        category_name: b.category_id?.name || null
      }
    });
  } catch (err) {
    return next(err);
  }
});

/* POST /api/books */
router.post('/', requirePermission('manage_books'), async (req, res, next) => {
  try {
    const { title, author, isbn, publisher, category_id, total_quantity } = req.body;

    if (!title?.trim())  return res.status(400).json({ success: false, message: 'Title is required.' });
    if (!author?.trim()) return res.status(400).json({ success: false, message: 'Author is required.' });
    if (!isbn?.trim())   return res.status(400).json({ success: false, message: 'ISBN is required.' });

    const qty = parseInt(total_quantity, 10) || 1;
    if (qty < 1 || qty > 9999)
      return res.status(400).json({ success: false, message: 'Quantity must be between 1 and 9999.' });

    const catId = category_id && isValidId(category_id) ? category_id : null;

    const book = await Book.create({
      title:              title.trim().slice(0, 200),
      author:             author.trim().slice(0, 150),
      isbn:               isbn.trim().slice(0, 20),
      publisher:          publisher ? publisher.trim().slice(0, 150) : null,
      category_id:        catId,
      total_quantity:     qty,
      available_quantity: qty
    });

    const populated = await Book.findById(book._id).populate('category_id', 'name').lean();
    return res.status(201).json({
      success: true,
      message: 'Book added successfully.',
      book: {
        id: populated._id, title: populated.title, author: populated.author,
        isbn: populated.isbn, publisher: populated.publisher,
        total_quantity: populated.total_quantity,
        available_quantity: populated.available_quantity,
        category_id: populated.category_id?._id || null,
        category_name: populated.category_id?.name || null
      }
    });
  } catch (err) {
    if (err.code === 11000)
      return res.status(409).json({ success: false, message: 'A book with this ISBN already exists.' });
    return next(err);
  }
});

/* PUT /api/books/:id */
router.put('/:id', requirePermission('manage_books'), async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid book id.' });

    const existing = await Book.findById(req.params.id);
    if (!existing) return res.status(404).json({ success: false, message: 'Book not found.' });

    const { title, author, isbn, publisher, category_id, total_quantity } = req.body;

    if (!title?.trim())  return res.status(400).json({ success: false, message: 'Title is required.' });
    if (!author?.trim()) return res.status(400).json({ success: false, message: 'Author is required.' });
    if (!isbn?.trim())   return res.status(400).json({ success: false, message: 'ISBN is required.' });

    const newQty = parseInt(total_quantity, 10) || 1;
    if (newQty < 1 || newQty > 9999)
      return res.status(400).json({ success: false, message: 'Quantity must be between 1 and 9999.' });

    const issuedCount = existing.total_quantity - existing.available_quantity;
    if (newQty < issuedCount)
      return res.status(400).json({
        success: false,
        message: `Cannot set total below ${issuedCount} (copies currently issued).`
      });

    const catId = category_id && isValidId(category_id) ? category_id : null;

    existing.title              = title.trim().slice(0, 200);
    existing.author             = author.trim().slice(0, 150);
    existing.isbn               = isbn.trim().slice(0, 20);
    existing.publisher          = publisher ? publisher.trim().slice(0, 150) : null;
    existing.category_id        = catId;
    existing.total_quantity     = newQty;
    existing.available_quantity = newQty - issuedCount;
    await existing.save();

    const populated = await Book.findById(existing._id).populate('category_id', 'name').lean();
    return res.json({
      success: true,
      message: 'Book updated successfully.',
      book: {
        id: populated._id, title: populated.title, author: populated.author,
        isbn: populated.isbn, publisher: populated.publisher,
        total_quantity: populated.total_quantity,
        available_quantity: populated.available_quantity,
        category_id: populated.category_id?._id || null,
        category_name: populated.category_id?.name || null
      }
    });
  } catch (err) {
    if (err.code === 11000)
      return res.status(409).json({ success: false, message: 'A book with this ISBN already exists.' });
    return next(err);
  }
});

/* DELETE /api/books/:id */
router.delete('/:id', requireRole('admin'), async (req, res, next) => {
  try {
    if (!isValidId(req.params.id))
      return res.status(400).json({ success: false, message: 'Invalid book id.' });

    const activeIssues = await BookIssue.countDocuments({ book_id: req.params.id, status: 'issued' });
    if (activeIssues > 0)
      return res.status(409).json({
        success: false,
        message: 'Cannot delete this book while copies are currently issued to students.'
      });

    const history = await BookIssue.countDocuments({ book_id: req.params.id });
    if (history > 0)
      return res.status(409).json({
        success: false,
        message: 'Cannot delete this book because it appears in issue history.'
      });

    const result = await Book.findByIdAndDelete(req.params.id);
    if (!result) return res.status(404).json({ success: false, message: 'Book not found.' });

    return res.json({ success: true, message: 'Book deleted successfully.' });
  } catch (err) {
    return next(err);
  }
});

module.exports = router;
