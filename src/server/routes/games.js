const express = require('express');
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const User = require('../models/User');
const Field = require('../models/Field');
const CustomGame = require('../models/CustomGame');
const { GAME_TYPES } = require('../constants/games');
const { slugify } = require('../utils/customGames');

const router = express.Router();
const CATEGORIES = ['sport', 'tabletop', 'pub', 'esports'];
const MAX_PENDING_PER_USER = 5;

const norm = (s) => String(s).trim().toLowerCase();

// Approved custom games (the client merges them into its catalog).
router.get('/custom', async (req, res) => {
  try {
    const list = await CustomGame.find({ status: 'approved' })
      .select('gameId name category defaultMinPlayers defaultMaxPlayers')
      .lean();
    res.json(list.map((g) => ({
      id: g.gameId,
      name: g.name,
      category: g.category,
      defaultMinPlayers: g.defaultMinPlayers,
      defaultMaxPlayers: g.defaultMaxPlayers,
    })));
  } catch (err) {
    res.status(500).json({ message: 'Greška servera' });
  }
});

// Court owner asks for a new game/sport; an admin has to approve it.
router.post('/requests', auth(true), async (req, res) => {
  try {
    const user = await User.findById(req.user.id).select('role');
    if (!user || user.role !== 'court') {
      return res.status(403).json({ message: 'Samo vlasnici mesta mogu da predlože novu igru' });
    }
    const { name, category, fieldId, defaultMinPlayers, defaultMaxPlayers } = req.body || {};
    if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 60) {
      return res.status(400).json({ message: 'Naziv igre mora imati 2–60 karaktera' });
    }
    if (!CATEGORIES.includes(category)) {
      return res.status(400).json({ message: 'Izaberi kategoriju igre' });
    }
    const cleanName = name.trim();
    const lower = norm(cleanName);
    if (Object.values(GAME_TYPES).some((g) => norm(g.name) === lower)) {
      return res.status(409).json({ message: 'Ta igra već postoji na listi' });
    }
    const existing = await CustomGame.findOne({ name: new RegExp(`^${cleanName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i'), status: { $in: ['pending', 'approved'] } });
    if (existing) {
      return res.status(409).json({ message: existing.status === 'pending' ? 'Ta igra je već predložena i čeka odobrenje' : 'Ta igra već postoji na listi' });
    }
    const pendingCount = await CustomGame.countDocuments({ requestedBy: user._id, status: 'pending' });
    if (pendingCount >= MAX_PENDING_PER_USER) {
      return res.status(429).json({ message: 'Imaš previše predloga koji čekaju odobrenje' });
    }
    let forField;
    if (fieldId !== undefined && fieldId !== null && fieldId !== '') {
      if (typeof fieldId !== 'string' || !mongoose.Types.ObjectId.isValid(fieldId)) {
        return res.status(400).json({ message: 'Neispravno mesto' });
      }
      const field = await Field.findOne({ _id: fieldId, courtOwner: user._id }).select('_id');
      if (!field) return res.status(404).json({ message: 'Mesto nije pronađeno' });
      forField = field._id;
    }
    const num = (v, d) => {
      const n = parseInt(v, 10);
      return Number.isFinite(n) ? Math.min(99, Math.max(1, n)) : d;
    };
    const min = num(defaultMinPlayers, 2);
    const max = Math.max(min, num(defaultMaxPlayers, Math.max(min, 10)));

    let gameId = slugify(cleanName);
    if (GAME_TYPES[gameId] || (await CustomGame.exists({ gameId }))) {
      gameId = `${gameId}_${Date.now().toString(36)}`;
    }
    const game = await CustomGame.create({
      gameId, name: cleanName, category,
      defaultMinPlayers: min, defaultMaxPlayers: max,
      status: 'pending', requestedBy: user._id, requestedForField: forField,
    });
    res.status(201).json({ _id: game._id, name: game.name, category: game.category, status: game.status });
  } catch (err) {
    console.error('game request failed:', err);
    res.status(500).json({ message: 'Greška servera' });
  }
});

// Own requests (so the owner can see what is still waiting).
router.get('/requests/mine', auth(true), async (req, res) => {
  try {
    const list = await CustomGame.find({ requestedBy: req.user.id })
      .select('name category status adminNote createdAt')
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ message: 'Greška servera' });
  }
});

module.exports = router;
