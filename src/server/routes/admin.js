const express = require('express');
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const { requireAdmin } = require('../utils/admin');
const Field = require('../models/Field');
const User = require('../models/User');
const Match = require('../models/Match');
const { sanitizeGameIds } = require('../constants/games');

const router = express.Router();

// Everything here is admin only (ADMIN_EMAILS env var).
router.use(auth(true), requireAdmin);

const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const clampInt = (v, min, max, dflt) => {
  const n = parseInt(v, 10);
  if (!Number.isFinite(n)) return dflt;
  return Math.min(max, Math.max(min, n));
};
const isValidId = (id) => mongoose.Types.ObjectId.isValid(String(id));

router.get('/me', (req, res) => {
  res.json({ ok: true, email: req.adminUser.email });
});

// ---------- Overview ----------
router.get('/stats', async (req, res) => {
  try {
    const [
      users, players, courts, unverified,
      fieldsTotal, fieldsPublished, fieldsHidden, fieldsListing, fieldsPartner,
      matchesTotal, matchesOpen, matchesFull, matchesCompleted, matchesFailed, matchesCancelled,
      pendingApproval,
    ] = await Promise.all([
      User.countDocuments({}),
      User.countDocuments({ role: 'player' }),
      User.countDocuments({ role: 'court' }),
      User.countDocuments({ provider: 'local', emailVerified: { $ne: true } }),
      Field.countDocuments({}),
      Field.countDocuments({ published: { $ne: false } }),
      Field.countDocuments({ published: false }),
      Field.countDocuments({ listingOnly: true }),
      Field.countDocuments({ listingOnly: { $ne: true } }),
      Match.countDocuments({}),
      Match.countDocuments({ status: 'open' }),
      Match.countDocuments({ status: 'full' }),
      Match.countDocuments({ status: 'completed' }),
      Match.countDocuments({ status: 'failed' }),
      Match.countDocuments({ status: 'otkazano' }),
      Match.countDocuments({ courtApproval: 'pending', status: { $in: ['open', 'full'] } }),
    ]);
    res.json({
      users: { total: users, players, courts, unverified },
      fields: { total: fieldsTotal, published: fieldsPublished, hidden: fieldsHidden, listing: fieldsListing, partner: fieldsPartner },
      matches: {
        total: matchesTotal, open: matchesOpen, full: matchesFull, completed: matchesCompleted,
        failed: matchesFailed, cancelled: matchesCancelled, pendingCourtApproval: pendingApproval,
      },
    });
  } catch (e) {
    console.error('Admin stats error:', e);
    res.status(500).json({ message: 'Greška servera' });
  }
});

// ---------- Venues (fields) ----------
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);

/**
 * Validates an admin edit of a venue. Returns { set, unset } or { error }.
 * Only whitelisted keys are ever written; ownership (courtOwner) cannot be changed here.
 */
function buildFieldUpdate(body, current) {
  const set = {};
  const unset = {};
  const b = body && typeof body === 'object' ? body : {};

  const textKeys = {
    name: 120, address: 200, description: 1000, contactPhone: 40, contactLabel: 120,
    source: 200, adminNotes: 3000, dataStatus: 300,
  };
  for (const [key, max] of Object.entries(textKeys)) {
    if (b[key] === undefined) continue;
    if (b[key] !== null && typeof b[key] !== 'string') return { error: `Polje "${key}" mora biti tekst` };
    const v = b[key] === null ? '' : str(b[key], max);
    if (v === '') unset[key] = ''; else set[key] = v;
  }
  if (set.name === undefined && b.name !== undefined) return { error: 'Naziv je obavezan' };

  if (b.contactEmail !== undefined) {
    const v = b.contactEmail === null ? '' : str(b.contactEmail, 120);
    if (v === undefined) return { error: 'E-mail mora biti tekst' };
    if (v === '') unset.contactEmail = '';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)) return { error: 'E-mail nije ispravan' };
    else set.contactEmail = v;
  }
  if (b.sourceUrl !== undefined) {
    const v = b.sourceUrl === null ? '' : str(b.sourceUrl, 500);
    if (v === undefined) return { error: 'Link izvora mora biti tekst' };
    if (v === '') unset.sourceUrl = '';
    else if (!/^https?:\/\//i.test(v)) return { error: 'Link izvora mora početi sa http:// ili https://' };
    else set.sourceUrl = v;
  }

  if (b.sports !== undefined) {
    if (!Array.isArray(b.sports)) return { error: 'Igre moraju biti lista' };
    set.sports = sanitizeGameIds(b.sports);
  }

  for (const key of ['lat', 'lng']) {
    if (b[key] === undefined) continue;
    if (b[key] === null || b[key] === '') {
      unset[key] = '';
      continue;
    }
    const n = Number(b[key]);
    const max = key === 'lat' ? 90 : 180;
    if (!Number.isFinite(n) || Math.abs(n) > max) return { error: `Neispravna vrednost za ${key}` };
    set[key] = n;
  }

  if (b.price !== undefined) {
    if (b.price === null || b.price === '') unset.price = '';
    else {
      const n = Number(b.price);
      if (!Number.isFinite(n) || n < 0 || n > 1000000) return { error: 'Cena nije ispravna' };
      set.price = n;
    }
  }

  if (b.listingOnly !== undefined) {
    if (typeof b.listingOnly !== 'boolean') return { error: 'listingOnly mora biti true/false' };
    if (b.listingOnly && current && current.courtOwner) {
      return { error: 'Teren sa vlasnikom ne može biti označen kao "samo prikaz"' };
    }
    set.listingOnly = b.listingOnly;
  }
  if (b.published !== undefined) {
    if (typeof b.published !== 'boolean') return { error: 'published mora biti true/false' };
    set.published = b.published;
  }

  // Publishing requires a complete record.
  const finalPublished = set.published !== undefined ? set.published : current ? current.published !== false : false;
  if (finalPublished) {
    const pick = (k) => (k in unset ? undefined : k in set ? set[k] : current ? current[k] : undefined);
    if (!pick('name')) return { error: 'Za objavu je potreban naziv' };
    const sports = pick('sports');
    if (!Array.isArray(sports) || sports.length === 0) return { error: 'Za objavu izaberi bar jednu igru' };
    if (typeof pick('lat') !== 'number' || typeof pick('lng') !== 'number') {
      return { error: 'Za objavu postavi lokaciju na mapi (lat/lng)' };
    }
  }

  return { set, unset };
}

router.get('/fields', async (req, res) => {
  try {
    const { search, status } = req.query;
    const q = {};
    if (typeof search === 'string' && search.trim()) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i');
      q.$or = [{ name: rx }, { address: rx }, { contactPhone: rx }];
    }
    if (status === 'published') q.published = { $ne: false };
    else if (status === 'hidden') q.published = false;
    else if (status === 'listing') q.listingOnly = true;
    else if (status === 'partner') q.listingOnly = { $ne: true };

    const fields = await Field.find(q)
      .select('+adminNotes +dataStatus')
      .populate('courtOwner', 'name email')
      .sort({ published: 1, name: 1 })
      .limit(500);
    res.json(fields);
  } catch (e) {
    console.error('Admin list fields error:', e);
    res.status(500).json({ message: 'Greška servera' });
  }
});

router.post('/fields', async (req, res) => {
  try {
    const body = { ...(req.body || {}), listingOnly: true };
    if (body.published === undefined) body.published = false;
    const { set, error } = buildFieldUpdate(body, null);
    if (error) return res.status(400).json({ message: error });
    if (!set.name) return res.status(400).json({ message: 'Naziv je obavezan' });
    const field = await Field.create({ ...set, registrationDeadlineHours: 0 });
    res.status(201).json(await Field.findById(field._id).select('+adminNotes +dataStatus'));
  } catch (e) {
    console.error('Admin create field error:', e);
    res.status(500).json({ message: 'Greška servera' });
  }
});

router.put('/fields/:id', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: 'Neispravan ID' });
    const current = await Field.findById(req.params.id).select('+adminNotes +dataStatus');
    if (!current) return res.status(404).json({ message: 'Mesto nije pronađeno' });
    const { set, unset, error } = buildFieldUpdate(req.body, current);
    if (error) return res.status(400).json({ message: error });
    const update = {};
    if (Object.keys(set).length) update.$set = set;
    if (Object.keys(unset).length) update.$unset = unset;
    if (Object.keys(update).length) {
      await Field.updateOne({ _id: current._id }, update, { runValidators: false });
    }
    const fresh = await Field.findById(current._id)
      .select('+adminNotes +dataStatus')
      .populate('courtOwner', 'name email');
    res.json(fresh);
  } catch (e) {
    console.error('Admin update field error:', e);
    res.status(500).json({ message: 'Greška servera' });
  }
});

router.delete('/fields/:id', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: 'Neispravan ID' });
    const field = await Field.findById(req.params.id);
    if (!field) return res.status(404).json({ message: 'Mesto nije pronađeno' });
    if (!field.listingOnly || field.courtOwner) {
      return res.status(400).json({ message: 'Moguće je obrisati samo mesta bez vlasnika (samo prikaz)' });
    }
    const used = await Match.countDocuments({ fieldId: field._id });
    if (used > 0) {
      return res.status(400).json({ message: `Mesto ima ${used} meč(eva). Umesto brisanja ga sakrij.` });
    }
    await Field.deleteOne({ _id: field._id });
    res.json({ ok: true });
  } catch (e) {
    console.error('Admin delete field error:', e);
    res.status(500).json({ message: 'Greška servera' });
  }
});

// ---------- Users ----------
router.get('/users', async (req, res) => {
  try {
    const q = {};
    const { search, role } = req.query;
    if (typeof search === 'string' && search.trim()) {
      const rx = new RegExp(escapeRegex(search.trim()), 'i');
      q.$or = [{ name: rx }, { email: rx }];
    }
    if (role === 'player' || role === 'court') q.role = role;
    const limit = clampInt(req.query.limit, 1, 200, 100);
    const users = await User.find(q)
      .select('name email role provider emailVerified createdAt ratingAvg ratingsCount reliabilityScore level')
      .sort({ createdAt: -1 })
      .limit(limit)
      .lean();
    res.json(users);
  } catch (e) {
    console.error('Admin list users error:', e);
    res.status(500).json({ message: 'Greška servera' });
  }
});

router.post('/users/:id/verify-email', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: 'Neispravan ID' });
    const r = await User.updateOne({ _id: req.params.id }, { $set: { emailVerified: true } });
    if (!r.matchedCount) return res.status(404).json({ message: 'Korisnik nije pronađen' });
    res.json({ ok: true });
  } catch (e) {
    console.error('Admin verify email error:', e);
    res.status(500).json({ message: 'Greška servera' });
  }
});

// ---------- Matches ----------
router.get('/matches', async (req, res) => {
  try {
    const q = {};
    const allowed = ['open', 'full', 'completed', 'failed', 'otkazano'];
    if (allowed.includes(req.query.status)) q.status = req.query.status;
    const limit = clampInt(req.query.limit, 1, 200, 100);
    const matches = await Match.find(q)
      .select('sport dateTime status courtApproval isInformal informalLocation minPlayers maxPlayers players fieldId createdBy')
      .populate('fieldId', 'name listingOnly')
      .populate('createdBy', 'name email')
      .sort({ dateTime: -1 })
      .limit(limit)
      .lean();
    res.json(matches.map((m) => ({ ...m, playersCount: (m.players || []).length, players: undefined })));
  } catch (e) {
    console.error('Admin list matches error:', e);
    res.status(500).json({ message: 'Greška servera' });
  }
});

router.post('/matches/:id/cancel', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: 'Neispravan ID' });
    const match = await Match.findById(req.params.id);
    if (!match) return res.status(404).json({ message: 'Meč nije pronađen' });
    if (['completed', 'otkazano'].includes(match.status)) {
      return res.status(400).json({ message: 'Meč je već završen ili otkazan' });
    }
    match.status = 'otkazano';
    await match.save();
    const io = req.app.get('io');
    if (io) io.to(`match:${match._id.toString()}`).emit('match_updated', match);
    res.json({ ok: true, status: match.status });
  } catch (e) {
    console.error('Admin cancel match error:', e);
    res.status(500).json({ message: 'Greška servera' });
  }
});

module.exports = router;
