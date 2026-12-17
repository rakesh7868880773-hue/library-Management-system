'use strict';

/**
 * Blocks the request unless a valid staff (admin or librarian) session exists.
 * API calls receive JSON 401; page requests are redirected to the login page.
 */
function requireAuth(req, res, next) {
  if (req.session && req.session.admin) {
    return next();
  }

  if (req.originalUrl.startsWith('/api/')) {
    return res.status(401).json({
      success: false,
      message: 'Not authenticated. Please log in.'
    });
  }

  return res.redirect('/login.html');
}

/**
 * Enforces role-based access control for staff endpoints (admin vs librarian).
 */
function requireRole(...allowedRoles) {
  return (req, res, next) => {
    const staff = req.session && req.session.admin;
    if (!staff) {
      return res.status(401).json({ success: false, message: 'Not authenticated. Please log in.' });
    }
    const role = staff.role || 'admin';
    if (!allowedRoles.includes(role)) {
      return res.status(403).json({
        success: false,
        message: 'Forbidden. You do not have permission for this action.'
      });
    }
    return next();
  };
}

/**
 * Enforces fine-grained permission checks (admins implicitly hold all permissions).
 */
function requirePermission(permission) {
  return (req, res, next) => {
    const staff = req.session && req.session.admin;
    if (!staff) {
      return res.status(401).json({ success: false, message: 'Not authenticated. Please log in.' });
    }
    const role = staff.role || 'admin';
    if (role === 'admin') {
      return next();
    }
    const perms = Array.isArray(staff.permissions) ? staff.permissions : [];
    if (!perms.includes(permission)) {
      return res.status(403).json({
        success: false,
        message: `Forbidden. Missing "${permission}" permission.`
      });
    }
    return next();
  };
}

/**
 * Blocks access unless a valid student session exists.
 */
function requireStudentAuth(req, res, next) {
  if (req.session && req.session.student) {
    return next();
  }

  if (req.originalUrl.startsWith('/api/')) {
    return res.status(401).json({
      success: false,
      message: 'Student authentication required.'
    });
  }

  return res.redirect('/login.html?role=student');
}

module.exports = {
  requireAuth,
  requireRole,
  requirePermission,
  requireStudentAuth
};
