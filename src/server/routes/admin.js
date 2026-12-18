const express = require('express');
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const { requireAdmin } = require('../utils/admin');
const Field = require('../models/Field');
const User = require('../models/User');
const Match = require('../models/Match');
const { sanitizeGameIds, GAME_TYPES } = require('../constants/games');
const CustomGame = require('../models/CustomGame');
const { refreshCustomGames, slugify } = require('../utils/customGames');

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
      pendingApproval, pendingGames,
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
      CustomGame.countDocuments({ status: 'pending' }),
    ]);
    res.json({
      users: { total: users, players, courts, unverified },
      fields: { total: fieldsTotal, published: fieldsPublished, hidden: fieldsHidden, listing: fieldsListing, partner: fieldsPartner },
      matches: {
        total: matchesTotal, open: matchesOpen, full: matchesFull, completed: matchesCompleted,
        failed: matchesFailed, cancelled: matchesCancelled, pendingCourtApproval: pendingApproval,
      },
      games: { pending: pendingGames },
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
    const detaching = b.detachOwner === true && current && current.courtOwner;
    if (b.listingOnly && current && current.courtOwner && !detaching) {
      return { error: 'Teren sa vlasnikom ne može biti označen kao "samo prikaz"' };
    }
    set.listingOnly = b.listingOnly;
  }
  if (b.detachOwner === true && current && current.courtOwner) {
    unset.courtOwner = '';
    if (b.listingOnly === undefined) set.listingOnly = true;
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
    if (unset.courtOwner !== undefined) {
      // No owner left to approve reservations: pending matches on this venue are auto-approved.
      await Match.updateMany({ fieldId: current._id, courtApproval: 'pending' }, { $set: { courtApproval: 'approved' } });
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

// ---------- Games / sports catalog ----------
const GAME_CATEGORIES = ['sport', 'tabletop', 'pub', 'esports'];
const GAME_STATUSES = ['pending', 'approved', 'rejected'];

router.get('/games', async (req, res) => {
  try {
    const q = {};
    if (GAME_STATUSES.includes(req.query.status)) q.status = req.query.status;
    const list = await CustomGame.find(q)
      .populate('requestedBy', 'name email')
      .populate('requestedForField', 'name')
      .sort({ status: 1, createdAt: -1 })
      .limit(300)
      .lean();
    res.json(list);
  } catch (e) {
    console.error('Admin games list error:', e);
    res.status(500).json({ message: 'Greška servera' });
  }
});

function readGameBody(b, partial) {
  const out = {};
  if (b.name !== undefined || !partial) {
    if (typeof b.name !== 'string' || b.name.trim().length < 2 || b.name.trim().length > 60) {
      return { error: 'Naziv igre mora imati 2–60 karaktera' };
    }
    out.name = b.name.trim();
  }
  if (b.category !== undefined || !partial) {
    if (!GAME_CATEGORIES.includes(b.category)) return { error: 'Neispravna kategorija' };
    out.category = b.category;
  }
  for (const k of ['defaultMinPlayers', 'defaultMaxPlayers']) {
    if (b[k] !== undefined || !partial) {
      const n = parseInt(b[k], 10);
      if (!Number.isFinite(n) || n < 1 || n > 99) return { error: 'Broj igrača mora biti od 1 do 99' };
      out[k] = n;
    }
  }
  if (out.defaultMinPlayers && out.defaultMaxPlayers && out.defaultMinPlayers > out.defaultMaxPlayers) {
    return { error: 'Minimum igrača ne može biti veći od maksimuma' };
  }
  if (b.adminNote !== undefined) out.adminNote = typeof b.adminNote === 'string' ? b.adminNote.trim().slice(0, 300) : '';
  return { set: out };
}

router.post('/games', async (req, res) => {
  try {
    const { set, error } = readGameBody(req.body || {}, false);
    if (error) return res.status(400).json({ message: error });
    const lower = set.name.toLowerCase();
    if (Object.values(GAME_TYPES).some((g) => String(g.name).toLowerCase() === lower)) {
      return res.status(409).json({ message: 'Ta igra već postoji na listi' });
    }
    let gameId = slugify(set.name);
    if (GAME_TYPES[gameId] || (await CustomGame.exists({ gameId }))) gameId = `${gameId}_${Date.now().toString(36)}`;
    const game = await CustomGame.create({ ...set, gameId, status: 'approved' });
    await refreshCustomGames(true);
    res.status(201).json(game);
  } catch (e) {
    console.error('Admin create game error:', e);
    res.status(500).json({ message: 'Greška servera' });
  }
});

router.put('/games/:id', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: 'Neispravan ID' });
    const game = await CustomGame.findById(req.params.id);
    if (!game) return res.status(404).json({ message: 'Igra nije pronađena' });
    const b = req.body || {};
    const { set, error } = readGameBody(b, true);
    if (error) return res.status(400).json({ message: error });
    if (set.name && set.name.toLowerCase() !== game.name.toLowerCase()) {
      const lower = set.name.toLowerCase();
      if (Object.values(GAME_TYPES).some((g) => g.id !== game.gameId && String(g.name).toLowerCase() === lower)) {
        return res.status(409).json({ message: 'Ta igra već postoji na listi' });
      }
    }
    if (b.status !== undefined) {
      if (!GAME_STATUSES.includes(b.status)) return res.status(400).json({ message: 'Neispravan status' });
      set.status = b.status;
    }
    const wasApproved = game.status === 'approved';
    if (set.status === 'rejected' || set.status === 'pending') {
      if (wasApproved && (await Field.exists({ sports: game.gameId }))) {
        return res.status(400).json({ message: 'Igru koriste mesta, ne može se povući. Prvo je ukloni sa tih mesta.' });
      }
    }
    Object.assign(game, set);
    await game.save();
    if (!wasApproved && game.status === 'approved' && game.requestedForField) {
      await Field.updateOne({ _id: game.requestedForField }, { $addToSet: { sports: game.gameId } });
    }
    await refreshCustomGames(true);
    res.json(game);
  } catch (e) {
    console.error('Admin update game error:', e);
    res.status(500).json({ message: 'Greška servera' });
  }
});

router.delete('/games/:id', async (req, res) => {
  try {
    if (!isValidId(req.params.id)) return res.status(400).json({ message: 'Neispravan ID' });
    const game = await CustomGame.findById(req.params.id);
    if (!game) return res.status(404).json({ message: 'Igra nije pronađena' });
    if ((await Field.exists({ sports: game.gameId })) || (await Match.exists({ sport: game.gameId })) || (await User.exists({ preferredSports: game.gameId }))) {
      return res.status(400).json({ message: 'Igru neko koristi (mesto, meč ili omiljene igre), ne može se obrisati' });
    }
    await game.deleteOne();
    await refreshCustomGames(true);
    res.json({ ok: true });
  } catch (e) {
    console.error('Admin delete game error:', e);
    res.status(500).json({ message: 'Greška servera' });
  }
});

module.exports = router;
