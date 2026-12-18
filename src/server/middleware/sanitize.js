// Rejects NoSQL operator injection: any key starting with "$" or containing "."
// inside req.body / req.query / req.params (e.g. {"email": {"$ne": null}}).
function hasUnsafeKey(value, depth = 0) {
  if (!value || typeof value !== 'object' || depth > 10) return false;
  if (Array.isArray(value)) return value.some((v) => hasUnsafeKey(v, depth + 1));
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.')) return true;
    if (hasUnsafeKey(value[key], depth + 1)) return true;
  }
  return false;
}

function rejectOperatorInjection(req, res, next) {
  if (hasUnsafeKey(req.body) || hasUnsafeKey(req.query) || hasUnsafeKey(req.params)) {
    return res.status(400).json({ message: 'Neispravan zahtev' });
  }
  return next();
}

module.exports = { rejectOperatorInjection, hasUnsafeKey };
