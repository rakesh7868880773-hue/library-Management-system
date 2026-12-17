-- ============================================================
--  LIBRARY MANAGEMENT SYSTEM - MySQL schema + sample data
-- ------------------------------------------------------------
--  How to run:
--    1. Open MySQL Workbench / phpMyAdmin / MySQL Command Line.
--    2. Run this whole file once.
--       Command line example:  mysql -u root -p < database.sql
--
--  WARNING: re-running this file DELETES the existing tables and
--  recreates them with fresh sample data.
--
--  The admin account is NOT inserted here. The Node.js server
--  creates it automatically (bcrypt-hashed) on first start using
--  DEFAULT_ADMIN_USERNAME / DEFAULT_ADMIN_PASSWORD from .env.
-- ============================================================

CREATE DATABASE IF NOT EXISTS library_management
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE library_management;

-- Drop in child -> parent order so foreign keys never block us.
SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS book_issues;
DROP TABLE IF EXISTS books;
DROP TABLE IF EXISTS students;
DROP TABLE IF EXISTS categories;
DROP TABLE IF EXISTS admins;
SET FOREIGN_KEY_CHECKS = 1;

-- ============================================================
-- 1. ADMINS  (people who can log in)
-- ============================================================
CREATE TABLE admins (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  username      VARCHAR(50)  NOT NULL,
  full_name     VARCHAR(100) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  created_at    TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_admins_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 2. CATEGORIES  (Computer Science, Literature, ...)
-- ============================================================
CREATE TABLE categories (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name        VARCHAR(80)  NOT NULL,
  description VARCHAR(255) DEFAULT NULL,
  created_at  TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_categories_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 3. BOOKS
--    total_quantity     = how many copies the library owns
--    available_quantity = how many copies are on the shelf now
-- ============================================================
CREATE TABLE books (
  id                 INT UNSIGNED NOT NULL AUTO_INCREMENT,
  title              VARCHAR(200) NOT NULL,
  author             VARCHAR(150) NOT NULL,
  isbn               VARCHAR(20)  NOT NULL,
  category_id        INT UNSIGNED DEFAULT NULL,
  publisher          VARCHAR(150) DEFAULT NULL,
  total_quantity     INT UNSIGNED NOT NULL DEFAULT 1,
  available_quantity INT UNSIGNED NOT NULL DEFAULT 1,
  created_at         TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_books_isbn (isbn),
  KEY idx_books_title (title),
  KEY idx_books_author (author),
  KEY idx_books_category (category_id),
  CONSTRAINT fk_books_category
    FOREIGN KEY (category_id) REFERENCES categories (id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT chk_books_quantity
    CHECK (total_quantity >= 1 AND available_quantity <= total_quantity)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 4. STUDENTS
-- ============================================================
CREATE TABLE students (
  id              INT UNSIGNED NOT NULL AUTO_INCREMENT,
  register_number VARCHAR(30)  NOT NULL,
  name            VARCHAR(100) NOT NULL,
  department      VARCHAR(100) NOT NULL,
  email           VARCHAR(150) NOT NULL,
  phone           VARCHAR(20)  NOT NULL,
  year_of_study   TINYINT UNSIGNED NOT NULL,
  created_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_students_register (register_number),
  UNIQUE KEY uq_students_email (email),
  KEY idx_students_name (name),
  KEY idx_students_department (department),
  CONSTRAINT chk_students_year
    CHECK (year_of_study BETWEEN 1 AND 5)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
-- 5. BOOK_ISSUES  (one row per issue; return updates the row)
-- ============================================================
CREATE TABLE book_issues (
  id         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  book_id    INT UNSIGNED NOT NULL,
  student_id INT UNSIGNED NOT NULL,
  issued_by  INT UNSIGNED DEFAULT NULL,
  issue_date DATE NOT NULL,
  due_date   DATE NOT NULL,
  return_date DATE DEFAULT NULL,
  status     ENUM('issued','returned') NOT NULL DEFAULT 'issued',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_issues_status (status),
  KEY idx_issues_due_date (due_date),
  KEY idx_issues_book (book_id),
  KEY idx_issues_student (student_id),
  CONSTRAINT fk_issues_book
    FOREIGN KEY (book_id) REFERENCES books (id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_issues_student
    FOREIGN KEY (student_id) REFERENCES students (id)
    ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_issues_admin
    FOREIGN KEY (issued_by) REFERENCES admins (id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT chk_issues_dates
    CHECK (due_date >= issue_date AND (return_date IS NULL OR return_date >= issue_date))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ============================================================
--  SAMPLE DATA - categories
-- ============================================================
INSERT INTO categories (id, name, description) VALUES
(1, 'Computer Science',       'Programming, algorithms, databases and operating systems'),
(2, 'Information Technology', 'Networks, web technologies and IT infrastructure'),
(3, 'Electronics',            'Digital and analog electronics, circuits and devices'),
(4, 'Mathematics',            'Engineering mathematics and applied mathematics'),
(5, 'Literature',             'Novels, classics and general reading'),
(6, 'Management',             'Management, organisational behaviour and business studies'),
(7, 'Science',                'Physics, chemistry and general science');

-- ============================================================
--  SAMPLE DATA - books
--  Quantities match the sample issue records below:
--  outstanding issues: book 1 x2, book 2 x2, book 3 x1,
--  book 6 x1, book 9 x1  =>  available = total - outstanding
-- ============================================================
INSERT INTO books (id, title, author, isbn, category_id, publisher, total_quantity, available_quantity) VALUES
(1,  'Introduction to Algorithms',       'Thomas H. Cormen',        '9780262046305', 1, 'MIT Press',       5, 3),
(2,  'Clean Code',                        'Robert C. Martin',       '9780132350884', 1, 'Prentice Hall',    3, 1),
(3,  'Operating System Concepts',         'Abraham Silberschatz',   '9781118063330', 1, 'Wiley',            4, 3),
(4,  'Database System Concepts',          'Abraham Silberschatz',   '9780078022159', 1, 'McGraw-Hill',      4, 4),
(5,  'Computer Networks',                 'Andrew S. Tanenbaum',    '9780132126953', 2, 'Pearson',          3, 3),
(6,  'Digital Electronics',               'Thomas L. Floyd',        '9780132359238', 3, 'Pearson',          3, 2),
(7,  'Higher Engineering Mathematics',    'B. S. Grewal',           '9788193328491', 4, 'Khanna Publishers',6, 6),
(8,  'The Pragmatic Programmer',          'David Thomas',           '9780135957059', 1, 'Addison-Wesley',   2, 2),
(9,  'Web Technologies',                  'Uttam K. Roy',           '9780198066224', 2, 'Oxford University Press', 4, 3),
(10, 'Organizational Behaviour',          'Stephen P. Robbins',     '9780135871874', 6, 'Pearson',          3, 3),
(11, 'Fundamentals of Physics',           'David Halliday',         '9781118233764', 7, 'Wiley',            5, 5),
(12, 'To Kill a Mockingbird',             'Harper Lee',             '9780061120084', 5, 'Harper Perennial', 2, 2);

-- ============================================================
--  SAMPLE DATA - students
-- ============================================================
INSERT INTO students (id, register_number, name, department, email, phone, year_of_study) VALUES
(1, 'CS2021001', 'Arjun Mehta',  'Computer Science',         'arjun.mehta@college.edu',   '9876543210', 3),
(2, 'IT2021014', 'Priya Sharma', 'Information Technology',   'priya.sharma@college.edu',  '9876543211', 3),
(3, 'CS2022022', 'Rahul Verma',  'Computer Science',         'rahul.verma@college.edu',   '9876543212', 2),
(4, 'EC2022008', 'Sneha Iyer',   'Electronics',              'sneha.iyer@college.edu',    '9876543213', 2),
(5, 'ME2021033', 'Karan Singh',  'Mechanical Engineering',   'karan.singh@college.edu',   '9876543214', 3),
(6, 'IT2023005', 'Ananya Rao',   'Information Technology',   'ananya.rao@college.edu',    '9876543215', 1),
(7, 'CS2022071', 'Vikram Nair',  'Computer Science',         'vikram.nair@college.edu',   '9876543216', 2),
(8, 'CS2021044', 'Meera Joshi',  'Computer Science',         'meera.joshi@college.edu',   '9876543217', 3);

-- ============================================================
--  SAMPLE DATA - book issues
--  Dates are relative to CURDATE() so the dashboard always shows
--  realistic "issued", "returned" and "overdue" records.
--  Overdue now: ids 1, 2 and 5.
-- ============================================================
INSERT INTO book_issues (book_id, student_id, issue_date, due_date, return_date, status) VALUES
-- currently issued
(1, 1, DATE_SUB(CURDATE(), INTERVAL 20 DAY), DATE_SUB(CURDATE(), INTERVAL 6 DAY),  NULL,                                 'issued'),
(2, 2, DATE_SUB(CURDATE(), INTERVAL 15 DAY), DATE_SUB(CURDATE(), INTERVAL 1 DAY),  NULL,                                 'issued'),
(2, 3, DATE_SUB(CURDATE(), INTERVAL 10 DAY), DATE_ADD(CURDATE(), INTERVAL 4 DAY),  NULL,                                 'issued'),
(3, 4, DATE_SUB(CURDATE(), INTERVAL 8 DAY),  DATE_ADD(CURDATE(), INTERVAL 6 DAY),  NULL,                                 'issued'),
(6, 5, DATE_SUB(CURDATE(), INTERVAL 18 DAY), DATE_SUB(CURDATE(), INTERVAL 4 DAY),  NULL,                                 'issued'),
(9, 6, DATE_SUB(CURDATE(), INTERVAL 5 DAY),  DATE_ADD(CURDATE(), INTERVAL 9 DAY),  NULL,                                 'issued'),
(1, 8, DATE_SUB(CURDATE(), INTERVAL 9 DAY),  DATE_ADD(CURDATE(), INTERVAL 5 DAY),  NULL,                                 'issued'),
-- returned
(1,  7, DATE_SUB(CURDATE(), INTERVAL 40 DAY), DATE_SUB(CURDATE(), INTERVAL 26 DAY), DATE_SUB(CURDATE(), INTERVAL 30 DAY), 'returned'),
(4,  8, DATE_SUB(CURDATE(), INTERVAL 35 DAY), DATE_SUB(CURDATE(), INTERVAL 21 DAY), DATE_SUB(CURDATE(), INTERVAL 24 DAY), 'returned'),
(7,  1, DATE_SUB(CURDATE(), INTERVAL 25 DAY), DATE_SUB(CURDATE(), INTERVAL 11 DAY), DATE_SUB(CURDATE(), INTERVAL 12 DAY), 'returned'),
(12, 2, DATE_SUB(CURDATE(), INTERVAL 60 DAY), DATE_SUB(CURDATE(), INTERVAL 46 DAY), DATE_SUB(CURDATE(), INTERVAL 50 DAY), 'returned'),
(8,  3, DATE_SUB(CURDATE(), INTERVAL 12 DAY), DATE_ADD(CURDATE(), INTERVAL 2 DAY),  DATE_SUB(CURDATE(), INTERVAL 6 DAY),  'returned');

-- ============================================================
--  Quick verification (optional): should return 12, 8, 7, 5, 3
-- ============================================================
-- SELECT
--   (SELECT COUNT(*) FROM books)                                            AS titles,
--   (SELECT COUNT(*) FROM students)                                         AS students,
--   (SELECT COUNT(*) FROM book_issues WHERE status = 'issued')               AS issued,
--   (SELECT COUNT(*) FROM book_issues WHERE status = 'returned')             AS returned,
--   (SELECT COUNT(*) FROM book_issues WHERE status = 'issued' AND due_date < CURDATE()) AS overdue;
