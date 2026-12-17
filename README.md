# Smart Library Management and Automatic Book Return Reminder System

A complete college library management web application built with **HTML5, CSS3, vanilla JavaScript, Node.js, Express.js, and MongoDB (Mongoose)** featuring **Student, Librarian, and Admin portals**, **QR code passes & scanning**, **overdue fine tracking**, **college CSV/API student import**, and **automatic SMS return reminders**.

---

## Features

| Module | What it does |
|--------|-------------|
| **Public Homepage** | College library overview, live searchable book catalogue, portal links (Student / Librarian / Admin), hours & contact info (`index.html`) |
| **Role-Based Auth** | Three separate portals on `/login.html` (`Admin`, `Librarian`, `Student`), bcrypt hashing, session regeneration, httpOnly cookies, RBAC guards |
| **Student Portal** | Register number + password login, personal profile & QR pass, currently borrowed books, due dates, pending fines, SMS reminders received, borrowing history, book search (`student-portal.html`) |
| **Librarian & Admin Desk** | Dashboard stats, Book & Category CRUD + QR labels, Student CRUD + Details + QR pass + CSV import/sync, Issue Books with QR scanner, Returns with fine calculation, Monthly & Yearly Reports (`dashboard.html`, `books.html`, `students.html`, `issue-books.html`, `returns.html`, `reports.html`) |
| **Automatic SMS Reminders** | Background scheduler detects due-soon & overdue active loans, dispatches SMS via Twilio / Fast2SMS / Webhook (with safe simulation fallback), logs delivery history, and stops automatically once returned (`notifications.html`) |
| **Fines & Staff Permissions** | Automatic overdue fine calculation (`FINE_PER_DAY`), mark paid / waive fines, and Admin-only management of Librarian/Admin accounts & granular permissions (`users.html`) |

---

## Architecture

```
Browser (HTML5 + CSS3 + vanilla JS + pure-JS QR SVG/Scanner)
        │
        │  fetch() JSON over HTTP
        ▼
Express server  (backend/server.js)
  ├── express-session  — httpOnly cookie sessions
  ├── authMiddleware   — requireAuth, requireRole, requirePermission, requireStudentAuth
  ├── reminderService  — scheduled due-soon / overdue SMS dispatch (stops on return)
  └── routes/
       ├── public.js        GET /api/public/books
       ├── auth.js          POST /login  POST /student-login  GET /me  POST /logout
       ├── studentPortal.js /api/student/* (profile, loans, fines, notifications, books, change-password)
       ├── dashboard.js     GET /stats  GET /recent
       ├── books.js         Book CRUD + Category CRUD + QR lookup
       ├── students.js      Student CRUD + QR lookup + CSV bulk import
       ├── issues.js        List  POST / (issue)  POST /:id/return (updates stock + records fine)
       ├── fines.js         GET /  POST /:id/pay  POST /:id/waive
       ├── notifications.js GET /  GET /due-alerts  POST /run-reminders  POST /send
       ├── staff.js         Admin-only Librarian & Admin accounts + permissions
       └── reports.js       summary, overdue, popular-books, active-students, category-stats, monthly-activity, yearly-activity
        │
        ▼
MongoDB  "library_management"
  admins · categories · books · students · book_issues · fines · notifications
```

---

## Default Sample Accounts (after `npm run db:setup` + `npm start`)

| Portal | Identifier | Password |
|--------|------------|----------|
| **Admin** | `admin` | `admin123` |
| **Librarian** | `librarian` | `librarian123` |
| **Student** | `CS2021001` | `CS2021001` *(initial password equals register number)* |

---

## Prerequisites

- **Node.js** >= 18 LTS (<https://nodejs.org>)
- **MongoDB** (MongoDB Atlas or local `mongod`)

---

## Setup and Run

### 1 — Configure `backend/.env`

Copy `.env.example` to `backend/.env` and set `MONGODB_URI`, `SESSION_SECRET`, and optional SMS gateway keys (`SMS_PROVIDER=simulation` works out of the box without external keys; set `twilio`, `fast2sms`, or `webhook` for live SMS delivery).

### 2 — Install Dependencies & Seed Database

```powershell
npm install
npm run db:setup
```

### 3 — Start Server & Run Tests

```powershell
npm start
# Open http://localhost:3000

# Run end-to-end integration smoke tests:
npm test
```
