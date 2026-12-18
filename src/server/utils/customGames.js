const CustomGame = require('../models/CustomGame');
const constants = require('../constants/games');

const TTL_MS = 30 * 1000;
let loadedAt = 0;
let inflight = null;
const applied = new Set(); // ids currently merged into GAME_TYPES

function slugify(name) {
  const base = String(name)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'dj')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
  return `custom_${base || 'igra'}`;
}

async function load() {
  const approved = await CustomGame.find({ status: 'approved' }).lean();
  const ids = new Set(approved.map((g) => g.gameId));
  for (const id of applied) {
    if (!ids.has(id)) {
      delete constants.GAME_TYPES[id];
      applied.delete(id);
    }
  }
  for (const g of approved) {
    // Never shadow a built-in game.
    if (constants.GAME_TYPES[g.gameId] && !applied.has(g.gameId)) continue;
    constants.GAME_TYPES[g.gameId] = {
      id: g.gameId,
      name: g.name,
      category: g.category,
      defaultMinPlayers: g.defaultMinPlayers,
      defaultMaxPlayers: g.defaultMaxPlayers,
      minPlayers: g.defaultMinPlayers,
      maxPlayers: g.defaultMaxPlayers,
    };
    applied.add(g.gameId);
  }
  loadedAt = Date.now();
}

// Merges approved custom games into the in-memory catalog (cached ~30s per instance).
async function refreshCustomGames(force = false) {
  if (!force && Date.now() - loadedAt < TTL_MS) return;
  if (!inflight) inflight = load().finally(() => { inflight = null; });
  try {
    await inflight;
  } catch (err) {
    console.error('refreshCustomGames failed:', err.message);
  }
}

module.exports = { refreshCustomGames, slugify };
