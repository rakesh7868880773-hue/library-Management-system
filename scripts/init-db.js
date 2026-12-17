'use strict';

/**
 * MongoDB setup for the Smart Library Management System.
 *
 *   npm run db:setup   -> creates indexes and seeds sample data only where
 *                         a collection is completely empty (safe to re-run)
 *   npm run db:reset   -> DROPS the app collections, then seeds fresh
 *                         sample data. Destructive: run only on purpose.
 *
 * Uses the same backend/.env connection as the server.
 */

const bcrypt = require('bcryptjs');
const { connectDB, mongoose } = require('../backend/config/database');

const Admin        = require('../backend/models/Admin');
const Category     = require('../backend/models/Category');
const Book         = require('../backend/models/Book');
const Student      = require('../backend/models/Student');
const BookIssue    = require('../backend/models/BookIssue');
const Fine         = require('../backend/models/Fine');
const Notification = require('../backend/models/Notification');

const forceReset = process.argv.includes('--reset');

const CATEGORIES = [
  { name: 'Computer Science',        description: 'Programming, algorithms, databases and operating systems' },
  { name: 'Information Technology',  description: 'Networks, web technologies and IT infrastructure' },
  { name: 'Electronics',             description: 'Digital and analog electronics, circuits and devices' },
  { name: 'Mathematics',             description: 'Engineering mathematics and applied mathematics' },
  { name: 'Literature',              description: 'Novels, classics and general reading' },
  { name: 'Management',              description: 'Management, organisational behaviour and business studies' },
  { name: 'Science',                 description: 'Physics, chemistry and general science' }
];

const BOOKS = [
  { title: 'Introduction to Algorithms',    author: 'Thomas H. Cormen',      isbn: '9780262046305', category: 'Computer Science',       publisher: 'MIT Press',                total_quantity: 5 },
  { title: 'Clean Code',                    author: 'Robert C. Martin',      isbn: '9780132350884', category: 'Computer Science',       publisher: 'Prentice Hall',            total_quantity: 3 },
  { title: 'Operating System Concepts',     author: 'Abraham Silberschatz',  isbn: '9781118063330', category: 'Computer Science',       publisher: 'Wiley',                    total_quantity: 4 },
  { title: 'Database System Concepts',      author: 'Abraham Silberschatz',  isbn: '9780078022159', category: 'Computer Science',       publisher: 'McGraw-Hill',              total_quantity: 4 },
  { title: 'Computer Networks',             author: 'Andrew S. Tanenbaum',   isbn: '9780132126953', category: 'Information Technology', publisher: 'Pearson',                  total_quantity: 3 },
  { title: 'Digital Electronics',           author: 'Thomas L. Floyd',       isbn: '9780132359238', category: 'Electronics',            publisher: 'Pearson',                  total_quantity: 3 },
  { title: 'Higher Engineering Mathematics',author: 'B. S. Grewal',          isbn: '9788193328491', category: 'Mathematics',            publisher: 'Khanna Publishers',        total_quantity: 6 },
  { title: 'The Pragmatic Programmer',      author: 'David Thomas',          isbn: '9780135957059', category: 'Computer Science',       publisher: 'Addison-Wesley',           total_quantity: 2 },
  { title: 'Web Technologies',              author: 'Uttam K. Roy',          isbn: '9780198066224', category: 'Information Technology', publisher: 'Oxford University Press',  total_quantity: 4 },
  { title: 'Organizational Behaviour',      author: 'Stephen P. Robbins',    isbn: '9780135871874', category: 'Management',             publisher: 'Pearson',                  total_quantity: 3 },
  { title: 'Fundamentals of Physics',       author: 'David Halliday',        isbn: '9781118233764', category: 'Science',                publisher: 'Wiley',                    total_quantity: 5 },
  { title: 'To Kill a Mockingbird',         author: 'Harper Lee',            isbn: '9780061120084', category: 'Literature',             publisher: 'Harper Perennial',         total_quantity: 2 }
];

const STUDENTS = [
  { register_number: 'CS2021001', name: 'Arjun Mehta',  department: 'Computer Science',       email: 'arjun.mehta@college.edu',  phone: '9876543210', year_of_study: 3 },
  { register_number: 'IT2021014', name: 'Priya Sharma', department: 'Information Technology', email: 'priya.sharma@college.edu', phone: '9876543211', year_of_study: 3 },
  { register_number: 'CS2022022', name: 'Rahul Verma',  department: 'Computer Science',       email: 'rahul.verma@college.edu',  phone: '9876543212', year_of_study: 2 },
  { register_number: 'EC2022008', name: 'Sneha Iyer',   department: 'Electronics',            email: 'sneha.iyer@college.edu',   phone: '9876543213', year_of_study: 2 },
  { register_number: 'ME2021033', name: 'Karan Singh',  department: 'Mechanical Engineering', email: 'karan.singh@college.edu',  phone: '9876543214', year_of_study: 3 },
  { register_number: 'IT2023005', name: 'Ananya Rao',   department: 'Information Technology', email: 'ananya.rao@college.edu',   phone: '9876543215', year_of_study: 1 },
  { register_number: 'CS2022071', name: 'Vikram Nair',  department: 'Computer Science',       email: 'vikram.nair@college.edu',  phone: '9876543216', year_of_study: 2 },
  { register_number: 'CS2021044', name: 'Meera Joshi',  department: 'Computer Science',       email: 'meera.joshi@college.edu',  phone: '9876543217', year_of_study: 3 }
];

// [book isbn, student register number, issue day offset, due day offset, return day offset|null]
const ISSUES = [
  ['9780262046305', 'CS2021001', -20, -6,  null],
  ['9780132350884', 'IT2021014', -15, -1,  null],
  ['9780132350884', 'CS2022022', -13,  1,  null],
  ['9781118063330', 'EC2022008',  -8,  6,  null],
  ['9780132359238', 'ME2021033', -18, -4,  null],
  ['9780198066224', 'IT2023005',  -5,  9,  null],
  ['9780262046305', 'CS2021044',  -9,  5,  null],
  ['9780262046305', 'CS2022071', -40, -26, -30],
  ['9780078022159', 'CS2021044', -35, -21, -24],
  ['9788193328491', 'CS2021001', -25, -11, -12],
  ['9780061120084', 'IT2021014', -60, -46, -50],
  ['9780135957059', 'CS2022022', -12,  2,  -6]
];

function shiftDate(offsetDays) {
  const d = new Date();
  d.setUTCHours(0, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + offsetDays);
  return d.toISOString().slice(0, 10);
}

async function ensureIndexes() {
  await Promise.all([
    Admin.createIndexes(),
    Category.createIndexes(),
    Book.createIndexes(),
    Student.createIndexes(),
    BookIssue.createIndexes(),
    Fine.createIndexes(),
    Notification.createIndexes()
  ]);
  console.log('[SETUP] Indexes ensured on all collections.');
}

async function seedCategories() {
  if (await Category.estimatedDocumentCount() > 0) {
    console.log('[SETUP] categories already has data - skipped.');
    return;
  }
  await Category.insertMany(CATEGORIES);
  console.log(`[SETUP] Seeded ${CATEGORIES.length} categories.`);
}

async function seedBooks() {
  if (await Book.estimatedDocumentCount() > 0) {
    console.log('[SETUP] books already has data - skipped.');
    return;
  }

  const categories = await Category.find().lean();
  const categoryByName = new Map(categories.map(c => [c.name, c._id]));

  const docs = BOOKS.map(b => ({
    title:              b.title,
    author:             b.author,
    isbn:               b.isbn,
    publisher:          b.publisher,
    category_id:        categoryByName.get(b.category) || null,
    total_quantity:     b.total_quantity,
    available_quantity: b.total_quantity
  }));

  await Book.insertMany(docs);
  console.log(`[SETUP] Seeded ${docs.length} books.`);
}

async function seedStudents() {
  if (await Student.estimatedDocumentCount() > 0) {
    console.log('[SETUP] students already has data - skipped.');
    return;
  }
  const docs = [];
  for (const s of STUDENTS) {
    docs.push({
      ...s,
      password_hash: await bcrypt.hash(s.register_number, 10),
      active: true
    });
  }
  await Student.insertMany(docs);
  console.log(`[SETUP] Seeded ${docs.length} students (initial password = register number).`);
}

async function seedIssues() {
  if (await BookIssue.estimatedDocumentCount() > 0) {
    console.log('[SETUP] book_issues already has data - skipped.');
    return;
  }

  const books = await Book.find({}, 'isbn total_quantity').lean();
  const students = await Student.find({}, 'register_number').lean();
  const bookByIsbn = new Map(books.map(b => [b.isbn, b]));
  const studentByReg = new Map(students.map(s => [s.register_number, s._id]));

  const docs = [];
  for (const [isbn, regNo, issueOffset, dueOffset, returnOffset] of ISSUES) {
    const book = bookByIsbn.get(isbn);
    const studentId = studentByReg.get(regNo);
    if (!book || !studentId) continue;

    docs.push({
      book_id:     book._id,
      student_id:  studentId,
      issued_by:   null,
      issue_date:  shiftDate(issueOffset),
      due_date:    shiftDate(dueOffset),
      return_date: returnOffset === null ? null : shiftDate(returnOffset),
      status:      returnOffset === null ? 'issued' : 'returned'
    });
  }

  if (!docs.length) {
    console.log('[SETUP] Sample books/students not found - issues not seeded.');
    return;
  }

  await BookIssue.insertMany(docs);
  console.log(`[SETUP] Seeded ${docs.length} book issue records.`);

  // Keep available_quantity in sync with the seeded outstanding issues.
  const outstanding = await BookIssue.aggregate([
    { $match: { status: 'issued' } },
    { $group: { _id: '$book_id', count: { $sum: 1 } } }
  ]);
  const outstandingByBook = new Map(outstanding.map(o => [String(o._id), o.count]));

  const ops = books.map(book => ({
    updateOne: {
      filter: { _id: book._id },
      update: {
        $set: {
          available_quantity: Math.max(0, book.total_quantity - (outstandingByBook.get(String(book._id)) || 0))
        }
      }
    }
  }));
  if (ops.length) await Book.bulkWrite(ops);
  console.log('[SETUP] Book availability reconciled with seeded issues.');
}

async function resetCollections() {
  console.log('[SETUP] --reset requested: dropping app collections...');
  await Promise.all([
    Admin.deleteMany({}),
    Category.deleteMany({}),
    Book.deleteMany({}),
    Student.deleteMany({}),
    BookIssue.deleteMany({}),
    Fine.deleteMany({}),
    Notification.deleteMany({})
  ]);
  console.log('[SETUP] App collections cleared. Default staff accounts are recreated on next server start.');
}

async function main() {
  await connectDB();

  try {
    await ensureIndexes();
    if (forceReset) await resetCollections();

    await seedCategories();
    await seedBooks();
    await seedStudents();
    await seedIssues();

    const counts = {
      admins:        await Admin.estimatedDocumentCount(),
      categories:    await Category.estimatedDocumentCount(),
      books:         await Book.estimatedDocumentCount(),
      students:      await Student.estimatedDocumentCount(),
      book_issues:   await BookIssue.estimatedDocumentCount(),
      fines:         await Fine.estimatedDocumentCount(),
      notifications: await Notification.estimatedDocumentCount()
    };
    console.log('[SETUP] Collection counts:', counts);
    console.log('[SETUP] Database ready.');
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
}

main().catch(error => {
  console.error('\n[DB SETUP FAILED]', error.message);
  if (error.name === 'MongooseServerSelectionError')
    console.error('  -> MongoDB is unreachable. Check MONGODB_URI in backend/.env and your network.');
  if (error.code === 11000)
    console.error('  -> A unique index conflict was detected. Use "npm run db:reset" only if a fresh start is intended.');
  process.exit(1);
});
