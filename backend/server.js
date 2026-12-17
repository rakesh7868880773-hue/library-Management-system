'use strict';

const path = require('path');
// Load credentials from backend/.env
require('dotenv').config({ path: path.join(__dirname, '.env') });

const express = require('express');
const session = require('express-session');
const bcrypt  = require('bcryptjs');

const { connectDB } = require('./config/database');
const Admin         = require('./models/Admin');
const { requireAuth, requireStudentAuth } = require('./middleware/authMiddleware');
const { startReminderScheduler, stopReminderScheduler } = require('./services/reminderService');

const publicRoutes        = require('./routes/public');
const authRoutes          = require('./routes/auth');
const dashboardRoutes     = require('./routes/dashboard');
const booksRoutes         = require('./routes/books');
const studentsRoutes      = require('./routes/students');
const issuesRoutes        = require('./routes/issues');
const reportsRoutes       = require('./routes/reports');
const finesRoutes         = require('./routes/fines');
const notificationsRoutes = require('./routes/notifications');
const staffRoutes         = require('./routes/staff');
const studentPortalRoutes = require('./routes/studentPortal');

const app = express();
const PORT      = Number(process.env.PORT) || 3000;
const SESSION_COOKIE_NAME = 'lms.sid';
const PUBLIC_DIR = path.join(__dirname, '..', 'frontend');

/* ------------------------------------------------------------------ */
/*  Security headers                                                  */
/* ------------------------------------------------------------------ */
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.use(express.json({ limit: '512kb' }));
app.use(express.urlencoded({ extended: false, limit: '512kb' }));

/* ------------------------------------------------------------------ */
/*  Sessions                                                          */
/* ------------------------------------------------------------------ */
const SESSION_SECRET = process.env.SESSION_SECRET || 'lms-dev-secret-change-in-production-please';

const sessionMaxAgeHours = Number(process.env.SESSION_MAX_AGE_HOURS) || 8;

app.use(
  session({
    name:   SESSION_COOKIE_NAME,
    secret: SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly:  true,
      sameSite: 'lax',
      secure:   process.env.NODE_ENV === 'production',
      maxAge:   sessionMaxAgeHours * 60 * 60 * 1000
    }
  })
);

/* ------------------------------------------------------------------ */
/*  Page protection — role-aware HTML guards                          */
/* ------------------------------------------------------------------ */
const PUBLIC_PAGES = new Set(['/index.html', '/login.html']);

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  const reqPath = req.path.toLowerCase();
  if (!reqPath.endsWith('.html')) return next();

  res.setHeader('Cache-Control', 'no-store');

  if (PUBLIC_PAGES.has(reqPath)) return next();

  if (reqPath === '/student-portal.html') {
    if (req.session && req.session.student) return next();
    return res.redirect('/login.html?role=student');
  }

  if (reqPath === '/users.html') {
    if (!req.session || !req.session.admin) return res.redirect('/login.html');
    if ((req.session.admin.role || 'admin') !== 'admin') return res.redirect('/dashboard.html');
    return next();
  }

  if (req.session && req.session.admin) return next();
  if (req.session && req.session.student) return res.redirect('/student-portal.html');

  return res.redirect('/login.html');
});

app.get('/', (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  return res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
});

app.use(express.static(PUBLIC_DIR));

/* ------------------------------------------------------------------ */
/*  API routes                                                        */
/* ------------------------------------------------------------------ */
app.use('/api/public',        publicRoutes);
app.use('/api/auth',          authRoutes);
app.use('/api/student',       requireStudentAuth, studentPortalRoutes);
app.use('/api/dashboard',     requireAuth, dashboardRoutes);
app.use('/api/books',         requireAuth, booksRoutes);
app.use('/api/students',      requireAuth, studentsRoutes);
app.use('/api/issues',        requireAuth, issuesRoutes);
app.use('/api/reports',       requireAuth, reportsRoutes);
app.use('/api/fines',         requireAuth, finesRoutes);
app.use('/api/notifications', requireAuth, notificationsRoutes);
app.use('/api/staff',         requireAuth, staffRoutes);

app.use('/api', (req, res) =>
  res.status(404).json({ success: false, message: 'API route not found.' })
);

/* ------------------------------------------------------------------ */
/*  404 page                                                          */
/* ------------------------------------------------------------------ */
app.use((req, res) => {
  res.status(404).type('html').send(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Page not found</title>
  <style>
    body{margin:0;min-height:100vh;display:grid;place-items:center;
         font-family:"Segoe UI",system-ui,sans-serif;background:#f4f6fb;color:#172033}
    .box{text-align:center;background:#fff;padding:48px 40px;border-radius:16px;
         border:1px solid #e3e8f0;box-shadow:0 10px 30px rgba(15,35,70,.08);max-width:420px}
    h1{margin:0 0 8px;font-size:44px;color:#1b4b91}
    p{margin:0 0 22px;color:#64748b}
    a{display:inline-block;background:#1f5fbf;color:#fff;text-decoration:none;
      padding:11px 20px;border-radius:10px;font-weight:600}
  </style>
</head>
<body>
  <div class="box">
    <h1>404</h1><p>The page you are looking for does not exist.</p>
    <a href="/">Back to home</a>
  </div>
</body></html>`);
});

/* ------------------------------------------------------------------ */
/*  Global error handler                                              */
/* ------------------------------------------------------------------ */
app.use((error, req, res, next) => {
  console.error('[ERROR]', error);
  if (req.originalUrl.startsWith('/api/')) {
    if (error.type === 'entity.parse.failed')
      return res.status(400).json({ success: false, message: 'Invalid JSON in request body.' });
    return res.status(500).json({ success: false, message: 'Something went wrong on the server.' });
  }
  return res.status(500).type('text').send('Internal Server Error');
});

/* ------------------------------------------------------------------ */
/*  Startup                                                           */
/* ------------------------------------------------------------------ */
async function ensureDefaultAccounts() {
  const adminCount = await Admin.countDocuments({ role: { $ne: 'librarian' } });
  if (adminCount === 0) {
    const username = process.env.DEFAULT_ADMIN_USERNAME || 'admin';
    const password = process.env.DEFAULT_ADMIN_PASSWORD || 'admin123';
    const fullName = process.env.DEFAULT_ADMIN_NAME     || 'Library Administrator';
    const passwordHash = await bcrypt.hash(password, 10);

    await Admin.create({
      username,
      full_name: fullName,
      role: 'admin',
      permissions: [...Admin.ALL_PERMISSIONS],
      active: true,
      password_hash: passwordHash
    });
    console.log(`[SETUP] Default admin created     → username: "${username}"`);
  }

  const librarianCount = await Admin.countDocuments({ role: 'librarian' });
  if (librarianCount === 0) {
    const libUser = process.env.DEFAULT_LIBRARIAN_USERNAME || 'librarian';
    const libPass = process.env.DEFAULT_LIBRARIAN_PASSWORD || 'librarian123';
    const libName = process.env.DEFAULT_LIBRARIAN_NAME     || 'Head Librarian';

    const existingSameUser = await Admin.findOne({ username: libUser }).lean();
    if (!existingSameUser) {
      const passwordHash = await bcrypt.hash(libPass, 10);
      await Admin.create({
        username: libUser,
        full_name: libName,
        role: 'librarian',
        permissions: [...Admin.DEFAULT_LIBRARIAN_PERMISSIONS],
        active: true,
        password_hash: passwordHash
      });
      console.log(`[SETUP] Default librarian created → username: "${libUser}"`);
    }
  }
}

async function start() {
  try {
    await connectDB();
    await ensureDefaultAccounts();
    if (process.env.DISABLE_REMINDER_SCHEDULER !== 'true') {
      startReminderScheduler();
    }

    const server = app.listen(PORT, () => {
      console.log('');
      console.log('  Smart Library Management System is running');
      console.log(`  URL:         http://localhost:${PORT}`);
      console.log(`  Environment: ${process.env.NODE_ENV || 'development'}`);
      console.log(`  SMS Gateway: ${process.env.SMS_PROVIDER || 'simulation'}`);
      console.log('  Press Ctrl+C to stop.\n');
    });

    server.on('error', err => {
      if (err.code === 'EADDRINUSE') {
        console.error(`\n[START ERROR] Port ${PORT} is already in use.\n`);
      } else {
        console.error('\n[START ERROR]', err.message, '\n');
      }
      process.exit(1);
    });

    const shutdown = () => {
      console.log('\nShutting down…');
      stopReminderScheduler();
      server.close(() => process.exit(0));
    };
    process.on('SIGINT',  shutdown);
    process.on('SIGTERM', shutdown);

  } catch (err) {
    console.error('\n[DB ERROR]', err.message, '\n');
    if (err.message.includes('authentication'))
      console.error('  → Check MONGODB_USERNAME and MONGODB_PASSWORD in backend/.env\n');
    if (err.message.includes('ENOTFOUND') || err.message.includes('ECONNREFUSED'))
      console.error('  → Check your internet connection (MongoDB Atlas is cloud-hosted)\n');
    process.exit(1);
  }
}

start();
