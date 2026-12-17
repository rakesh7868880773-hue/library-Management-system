'use strict';

/**
 * End-to-end integration test.
 *
 *   npm test
 *
 * Boots the real Express server against the MongoDB configured in
 * backend/.env, then exercises auth, RBAC, student portal, page protection,
 * SMS reminders, fines, QR lookups, and CRUD across every module.
 * Any records it creates are deleted again at the end.
 */

process.env.PORT = process.env.TEST_PORT || '3124';
process.env.NODE_ENV = 'development';
process.env.DISABLE_REMINDER_SCHEDULER = 'true';

require('./backend/server.js');

const Admin        = require('./backend/models/Admin');
const Book         = require('./backend/models/Book');
const Category     = require('./backend/models/Category');
const Student      = require('./backend/models/Student');
const BookIssue    = require('./backend/models/BookIssue');
const Notification = require('./backend/models/Notification');
const { mongoose } = require('./backend/config/database');

const BASE = `http://127.0.0.1:${process.env.PORT}`;

let failed = 0;
const createdBookIds = [];
const createdCategoryIds = [];
const createdStudentIds = [];
const createdIssueIds = [];
const createdStaffIds = [];
const createdNotifIds = [];

function check(name, condition) {
  console.log((condition ? 'PASS  ' : 'FAIL  ') + name);
  if (!condition) failed += 1;
}

function cookieOf(response) {
  const setCookies = response.headers.getSetCookie
    ? response.headers.getSetCookie()
    : [response.headers.get('set-cookie') || ''];
  const match = setCookies.find(c => c.startsWith('lms.sid='));
  return match ? match.split(';')[0] : '';
}

async function call(method, path, { body, cookie } = {}) {
  const headers = { Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;

  const response = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });

  let payload = null;
  const text = await response.text();
  if (text) {
    try { payload = JSON.parse(text); } catch (_) { payload = null; }
  }
  return { status: response.status, payload, response };
}

async function waitForServer() {
  for (let attempt = 0; attempt < 80; attempt += 1) {
    try {
      const response = await fetch(BASE + '/login.html');
      if (response.status === 200) return;
    } catch (_) { /* not up yet */ }
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Server did not start (check MongoDB connectivity in backend/.env).');
}

async function run() {
  await waitForServer();

  /* ---------- Public homepage, static assets & page protection ---------- */
  const homePage = await fetch(BASE + '/');
  check('public homepage is served', homePage.status === 200 && (await homePage.text()).includes('Smart College Library'));
  const pubCatalog = await call('GET', '/api/public/books');
  check('public catalog API works', pubCatalog.status === 200 && Array.isArray(pubCatalog.payload?.books));

  const loginPage = await fetch(BASE + '/login.html');
  check('login page is served', loginPage.status === 200 && (await loginPage.text()).includes('Welcome back'));
  check('CSS is served', (await fetch(BASE + '/css/style.css')).status === 200);
  check('JS is served', (await fetch(BASE + '/js/common.js')).status === 200);
  check('QR JS is served', (await fetch(BASE + '/js/qr.js')).status === 200);

  const guard = await fetch(BASE + '/dashboard.html', { redirect: 'manual' });
  check('dashboard page is protected', guard.status === 302 && guard.headers.get('location') === '/login.html');
  check('API is protected without a session', (await fetch(BASE + '/api/dashboard/stats')).status === 401);

  /* ---------- Auth ---------- */
  const badLogin = await call('POST', '/api/auth/login', { body: { username: 'admin', password: 'wrong' } });
  check('bad login is rejected', badLogin.status === 401);

  const login = await call('POST', '/api/auth/login', { body: { username: 'admin', password: 'admin123' } });
  const cookie = cookieOf(login.response);
  check('login succeeds and sets a session cookie', login.status === 200 && cookie.startsWith('lms.sid='));

  const dash = await fetch(BASE + '/dashboard.html', { headers: { Cookie: cookie } });
  check('dashboard loads with a session', dash.status === 200);

  /* ---------- Categories ---------- */
  const stamp = Date.now();
  const categories = await call('GET', '/api/books/categories', { cookie });
  check('categories API works', categories.status === 200 && categories.payload.categories.length >= 1);
  const categoryId = categories.payload.categories[0]?.id || null;

  const createdCat = await call('POST', '/api/books/categories', {
    cookie,
    body: { name: `TestCat-${stamp}`, description: 'Smoke test category' }
  });
  check('create category', createdCat.status === 201);
  const tempCatId = createdCat.payload?.category?.id;
  if (tempCatId) createdCategoryIds.push(tempCatId);

  /* ---------- Books CRUD & QR Lookup ---------- */
  const isbn = `TST${stamp}`;
  const createdBook = await call('POST', '/api/books', {
    cookie,
    body: { title: `Test Book ${stamp}`, author: 'Test Author', isbn, publisher: 'Test Press', category_id: categoryId, total_quantity: 2 }
  });
  check('create book', createdBook.status === 201);
  const bookId = createdBook.payload?.book?.id;
  if (bookId) createdBookIds.push(bookId);

  const dupBook = await call('POST', '/api/books', {
    cookie,
    body: { title: 'Duplicate', author: 'X', isbn, total_quantity: 1 }
  });
  check('duplicate ISBN is rejected', dupBook.status === 409);

  const oneBook = await call('GET', `/api/books/${bookId}`, { cookie });
  check('read book by id', oneBook.status === 200 && oneBook.payload.book.isbn === isbn);

  const qrBookLookup = await call('GET', `/api/books/lookup?code=${encodeURIComponent(`LMS:BOOK:${isbn}`)}`, { cookie });
  check('book QR lookup works', qrBookLookup.status === 200 && qrBookLookup.payload.book.id === bookId);

  const updatedBook = await call('PUT', `/api/books/${bookId}`, {
    cookie,
    body: { title: `Test Book Updated ${stamp}`, author: 'Test Author', isbn, publisher: 'Test Press', category_id: categoryId, total_quantity: 2 }
  });
  check('update book', updatedBook.status === 200 && updatedBook.payload.book.title.includes('Updated'));

  const searchBooks = await call('GET', `/api/books?search=${isbn}`, { cookie });
  check('search finds the book from the database', searchBooks.status === 200 && searchBooks.payload.books.length === 1);

  /* ---------- Students CRUD & QR Lookup ---------- */
  const registerNumber = `TEST${stamp}`.slice(0, 30);
  const email = `test.${stamp}@college.edu`;
  const studentPassword = `Pass${stamp}`;
  const createdStudent = await call('POST', '/api/students', {
    cookie,
    body: {
      register_number: registerNumber,
      name: 'Test Student',
      department: 'Computer Science',
      email,
      phone: '9000000000',
      year_of_study: 2,
      password: studentPassword
    }
  });
  check('create student', createdStudent.status === 201);
  const studentId = createdStudent.payload?.student?.id;
  if (studentId) createdStudentIds.push(studentId);

  const dupStudent = await call('POST', '/api/students', {
    cookie,
    body: { register_number: registerNumber, name: 'Duplicate', department: 'X', email: `other.${stamp}@college.edu`, phone: '9000000001', year_of_study: 1 }
  });
  check('duplicate register number is rejected', dupStudent.status === 409);

  const searchStudents = await call('GET', `/api/students?search=${registerNumber}`, { cookie });
  check('search finds the student from the database', searchStudents.status === 200 && searchStudents.payload.students.length === 1);

  const qrStudentLookup = await call('GET', `/api/students/lookup?code=${encodeURIComponent(`LMS:STUDENT:${registerNumber}`)}`, { cookie });
  check('student QR lookup works', qrStudentLookup.status === 200 && qrStudentLookup.payload.student.id === studentId);

  /* ---------- Issue a book & SMS Reminder ---------- */
  const issue = await call('POST', '/api/issues', {
    cookie,
    body: { book_id: bookId, student_id: studentId, due_days: 14 }
  });
  check('issue book', issue.status === 201 && issue.payload.issue?.book_id === bookId);
  if (issue.payload?.issue?.id) createdIssueIds.push(issue.payload.issue.id);

  const afterIssue = await call('GET', `/api/books/${bookId}`, { cookie });
  check('available quantity decreased after issue', afterIssue.payload.book.available_quantity === 1);

  const dupIssue = await call('POST', '/api/issues', { cookie, body: { book_id: bookId, student_id: studentId, due_days: 7 } });
  check('duplicate active issue is rejected', dupIssue.status === 409);

  const issuedList = await call('GET', `/api/issues?status=issued&limit=50&search=${registerNumber}`, { cookie });
  check('issued list contains the transaction', issuedList.status === 200 &&
    issuedList.payload.issues.some(i => i.id === issue.payload.issue.id && i.student_name === 'Test Student'));

  const smsSend = await call('POST', '/api/notifications/send', {
    cookie,
    body: { issue_id: issue.payload.issue.id }
  });
  check('send SMS reminder for active loan', smsSend.status === 201 && smsSend.payload.notification?.id);
  if (smsSend.payload?.notification?.id) createdNotifIds.push(smsSend.payload.notification.id);

  /* ---------- Student Portal & Access Control ---------- */
  const stuLogin = await call('POST', '/api/auth/student-login', {
    body: { register_number: registerNumber, password: studentPassword }
  });
  const stuCookie = cookieOf(stuLogin.response);
  check('student login succeeds', stuLogin.status === 200 && stuCookie.startsWith('lms.sid='));

  const stuProfile = await call('GET', '/api/student/profile', { cookie: stuCookie });
  check('student views own profile', stuProfile.status === 200 && stuProfile.payload.student.register_number === registerNumber);

  const stuLoans = await call('GET', '/api/student/loans', { cookie: stuCookie });
  check('student views own active loans', stuLoans.status === 200 && stuLoans.payload.active.length === 1);

  const stuBlockedAdmin = await call('GET', '/api/students', { cookie: stuCookie });
  check('student is blocked from staff API', stuBlockedAdmin.status === 401);

  /* ---------- Librarian RBAC ---------- */
  const libUser = `lib_${stamp}`.slice(0, 30);
  const libPass = `LibPass${stamp}`;
  const createdLib = await call('POST', '/api/staff', {
    cookie,
    body: { username: libUser, full_name: 'Test Librarian', role: 'librarian', password: libPass }
  });
  check('admin creates librarian account', createdLib.status === 201);
  if (createdLib.payload?.member?.id) createdStaffIds.push(createdLib.payload.member.id);

  const libLogin = await call('POST', '/api/auth/login', { body: { username: libUser, password: libPass, portal: 'librarian' } });
  const libCookie = cookieOf(libLogin.response);
  check('librarian login succeeds', libLogin.status === 200 && libCookie.startsWith('lms.sid='));

  const libBlockedStaff = await call('GET', '/api/staff', { cookie: libCookie });
  check('librarian cannot access admin-only staff API', libBlockedStaff.status === 403);

  /* ---------- Reports & Fines reflect the transaction ---------- */
  const summary = await call('GET', '/api/reports/summary', { cookie });
  check('reports summary works', summary.status === 200 && typeof summary.payload.summary.total_transactions === 'number');
  const overdue = await call('GET', '/api/reports/overdue', { cookie });
  check('overdue report works', overdue.status === 200 && Array.isArray(overdue.payload.overdue));
  const popular = await call('GET', '/api/reports/popular-books?limit=5', { cookie });
  check('popular books report works', popular.status === 200 && Array.isArray(popular.payload.books));
  const activeStudents = await call('GET', '/api/reports/active-students?limit=5', { cookie });
  check('active students report works', activeStudents.status === 200 && Array.isArray(activeStudents.payload.students));
  const categoryStats = await call('GET', '/api/reports/category-stats', { cookie });
  check('category stats report works', categoryStats.status === 200 && Array.isArray(categoryStats.payload.categories));
  const monthly = await call('GET', '/api/reports/monthly-activity?months=6', { cookie });
  check('monthly activity report works', monthly.status === 200 && Array.isArray(monthly.payload.activity));
  const yearly = await call('GET', '/api/reports/yearly-activity', { cookie });
  check('yearly activity report works', yearly.status === 200 && Array.isArray(yearly.payload.activity));
  const finesRes = await call('GET', '/api/fines', { cookie });
  check('fines API works', finesRes.status === 200 && Array.isArray(finesRes.payload.fines));

  /* ---------- Delete protection while referenced ---------- */
  const deleteBusyBook = await call('DELETE', `/api/books/${bookId}`, { cookie });
  check('cannot delete a book with issue history', deleteBusyBook.status === 409);
  const deleteBusyStudent = await call('DELETE', `/api/students/${studentId}`, { cookie });
  check('cannot delete a student with issue history', deleteBusyStudent.status === 409);

  /* ---------- Return the book ---------- */
  const returned = await call('POST', `/api/issues/${issue.payload.issue.id}/return`, { cookie });
  check('return book', returned.status === 200 && returned.payload.issue.status === 'returned');

  const afterReturn = await call('GET', `/api/books/${bookId}`, { cookie });
  check('available quantity restored after return', afterReturn.payload.book.available_quantity === 2);

  const doubleReturn = await call('POST', `/api/issues/${issue.payload.issue.id}/return`, { cookie });
  check('double return is rejected', doubleReturn.status === 409);

  const smsAfterReturn = await call('POST', '/api/notifications/send', {
    cookie,
    body: { issue_id: issue.payload.issue.id }
  });
  check('reminders stop after book return', smsAfterReturn.status === 409);

  /* ---------- Delete a clean record succeeds ---------- */
  const throwaway = await call('POST', '/api/students', {
    cookie,
    body: { register_number: `DEL${stamp}`.slice(0, 30), name: 'Throwaway', department: 'Testing', email: `del.${stamp}@college.edu`, phone: '9000000002', year_of_study: 1 }
  });
  const deleteClean = throwaway.payload?.student?.id
    ? await call('DELETE', `/api/students/${throwaway.payload.student.id}`, { cookie })
    : { status: 0 };
  check('deleting an unreferenced student succeeds', deleteClean.status === 200);

  if (tempCatId) {
    const deleteCat = await call('DELETE', `/api/books/categories/${tempCatId}`, { cookie });
    check('deleting an unused category succeeds', deleteCat.status === 200);
  }

  /* ---------- Logout ---------- */
  const logout = await call('POST', '/api/auth/logout', { cookie });
  check('logout works', logout.status === 200);
  check('session is invalid after logout', (await call('GET', '/api/dashboard/stats', { cookie })).status === 401);
}

async function cleanup() {
  try {
    if (createdNotifIds.length) await Notification.deleteMany({ _id: { $in: createdNotifIds } });
    if (createdIssueIds.length) await BookIssue.deleteMany({ _id: { $in: createdIssueIds } });
    if (createdBookIds.length)  await Book.deleteMany({ _id: { $in: createdBookIds } });
    if (createdCategoryIds.length) await Category.deleteMany({ _id: { $in: createdCategoryIds } });
    if (createdStudentIds.length) await Student.deleteMany({ _id: { $in: createdStudentIds } });
    if (createdStaffIds.length) await Admin.deleteMany({ _id: { $in: createdStaffIds } });
  } catch (error) {
    console.error('[cleanup]', error.message);
  }
}

(async () => {
  let exitCode = 1;
  try {
    await run();
    exitCode = failed === 0 ? 0 : 1;
  } catch (error) {
    console.error('[TEST ERROR]', error.message);
    exitCode = 1;
  } finally {
    await cleanup();
    console.log(failed === 0 ? 'ALL CHECKS PASSED' : `${failed} CHECK(S) FAILED`);
    await mongoose.disconnect().catch(() => {});
    process.exit(exitCode);
  }
})();
