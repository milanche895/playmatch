const mongoose = require('mongoose');

// Games/sports added on top of the built-in catalog (src/server/constants/games.js).
// Court owners can only request one (status "pending"); an admin approves it.
const customGameSchema = new mongoose.Schema(
  {
    gameId: { type: String, required: true, unique: true, index: true }, // e.g. "custom_laser_tag"
    name: { type: String, required: true, trim: true, maxlength: 60 },
    category: { type: String, enum: ['sport', 'tabletop', 'pub', 'esports'], required: true },
    defaultMinPlayers: { type: Number, min: 1, max: 99, default: 2 },
    defaultMaxPlayers: { type: Number, min: 1, max: 99, default: 10 },
    status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'approved', index: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    requestedForField: { type: mongoose.Schema.Types.ObjectId, ref: 'Field' },
    adminNote: { type: String, maxlength: 300 },
  },
  { timestamps: true }
);

module.exports = mongoose.models.CustomGame || mongoose.model('CustomGame', customGameSchema);
