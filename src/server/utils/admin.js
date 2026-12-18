const User = require('../models/User');
const { isEmailVerified } = require('./emailVerification');

// Admins are configured through the ADMIN_EMAILS env var (comma separated).
// Nothing in the database or the API can grant admin rights.
function adminEmails() {
  return (process.env.ADMIN_EMAILS || '')
    .split(',')
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

function isAdminUser(user) {
  if (!user || !user.email) return false;
  return adminEmails().includes(String(user.email).toLowerCase()) && Boolean(isEmailVerified(user));
}

// Use after auth(true).
async function requireAdmin(req, res, next) {
  try {
    const user = await User.findById(req.user.id).select('email emailVerified provider');
    if (!isAdminUser(user)) {
      return res.status(403).json({ message: 'Nemate pristup admin panelu' });
    }
    req.adminUser = user;
    return next();
  } catch (err) {
    console.error('requireAdmin failed:', err);
    return res.status(500).json({ message: 'Greška servera' });
  }
}

module.exports = { isAdminUser, requireAdmin, adminEmails };
