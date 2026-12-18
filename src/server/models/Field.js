const mongoose = require('mongoose');

const fieldSchema = new mongoose.Schema(
  {
    name: { type: String, required: true },
    sports: [{ type: String, required: true }], // Array of sports - one field can have multiple sports
    // Listing-only drafts may exist without coordinates until the admin sets them.
    lat: { type: Number, required: function requiredLat() { return !this.listingOnly; } },
    lng: { type: Number, required: function requiredLng() { return !this.listingOnly; } },
    courtOwner: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, // Court that owns this field
    price: { type: Number}, // Price per appointment for this field
    // Listing-only venues: shown in the app but not (yet) partners. No owner, no reservations via Plejko.
    // false = hidden from players (admin approval pending). Missing = visible (legacy partner fields).
    published: { type: Boolean, default: true, index: true },
    // Internal admin-only data; never returned unless explicitly selected.
    adminNotes: { type: String, trim: true, select: false },
    dataStatus: { type: String, trim: true, select: false },
    listingOnly: { type: Boolean, default: false, index: true },
    contactPhone: { type: String, trim: true },
    contactEmail: { type: String, trim: true },
    contactLabel: { type: String, trim: true }, // e.g. "Opština Gračanica"
    address: { type: String, trim: true },
    description: { type: String, trim: true }, // what the venue offers (shown to players)
    source: { type: String, trim: true },
    sourceUrl: { type: String, trim: true },
    registrationDeadlineHours: { type: Number, default: 0 }, // Hours before match when registration closes (0 = until kickoff)

    workingHours: {
      monday: { start: String, end: String, closed: { type: Boolean, default: false } },
      tuesday: { start: String, end: String, closed: { type: Boolean, default: false } },
      wednesday: { start: String, end: String, closed: { type: Boolean, default: false } },
      thursday: { start: String, end: String, closed: { type: Boolean, default: false } },
      friday: { start: String, end: String, closed: { type: Boolean, default: false } },
      saturday: { start: String, end: String, closed: { type: Boolean, default: false } },
      sunday: { start: String, end: String, closed: { type: Boolean, default: false } }
    }
  },
  { timestamps: true }
);

module.exports = mongoose.models.Field || mongoose.model('Field', fieldSchema);


