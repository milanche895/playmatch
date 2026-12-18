/**
 * Imports "listing-only" venues (not Plejko partners yet): shown on the map and in
 * match creation with a note that players must contact the venue to reserve.
 *
 *   node scripts/import-listed-fields.js            # dry run (prints what would happen)
 *   node scripts/import-listed-fields.js --apply    # writes to the DB from MONGO_URI
 *
 * Idempotent: venues are upserted by (name, listingOnly:true). When a venue becomes a
 * partner, set courtOwner and listingOnly:false on it (no match history is lost).
 * Data source: Plejko_lokacije_Gracanica_i_okolina.xlsx (only verified rows).
 */
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env') });
const mongoose = require('mongoose');
const Field = require('../src/server/models/Field');

// ---- Open Location Code (Plus Code) decoding of "short" codes ----
const ALPHABET = '23456789CFGHJMPQRVWX';
function decodeFull(code) {
  const c = code.replace('+', '');
  let lat = -90, lng = -180, size = 20;
  for (let i = 0; i < 10; i += 2) {
    lat += ALPHABET.indexOf(c[i]) * size;
    lng += ALPHABET.indexOf(c[i + 1]) * size;
    if (i < 8) size /= 20;
  }
  // after the 10 pair digits `size` is 0.000125 (cell size of the last pair)
  let latSize = size, lngSize = size;
  if (c.length > 10) {
    const g = ALPHABET.indexOf(c[10]);
    latSize = size / 5; lngSize = size / 4;
    lat += Math.floor(g / 4) * latSize;
    lng += (g % 4) * lngSize;
  }
  return { lat: lat + latSize / 2, lng: lng + lngSize / 2 };
}
function recoverShort(shortCode, refLat, refLng) {
  const prefix = (() => {
    let lat = refLat + 90, lng = refLng + 180, out = '';
    for (const size of [20, 1]) {
      const a = Math.floor(lat / size), b = Math.floor(lng / size);
      out += ALPHABET[a] + ALPHABET[b];
      lat -= a * size; lng -= b * size;
    }
    return out;
  })();
  const p = decodeFull(prefix + shortCode);
  // the short code is ambiguous within +-0.5 degree of the reference
  if (p.lat - refLat > 0.5) p.lat -= 1; else if (p.lat - refLat < -0.5) p.lat += 1;
  if (p.lng - refLng > 0.5) p.lng -= 1; else if (p.lng - refLng < -0.5) p.lng += 1;
  return p;
}
const REF = { lat: 42.6, lng: 21.19 }; // Gračanica
const pc = (code) => recoverShort(code, REF.lat, REF.lng);

const OPSTINA = {
  contactLabel: 'Opština Gračanica (opšti kontakt)',
  contactPhone: '+383 38 776 561',
  contactEmail: 'opstinagracanica@gmail.com',
};

const MUNI_SRC = 'https://gracanica.rks-gov.net/sq/rinine-sportin/';

const VENUES = [
  {
    name: 'Sportski centar Gračanica',
    sports: ['football', 'basketball', 'volleyball', 'tennis'],
    ...pc('H6W5+234'), address: 'Gračanica (H6W5+234)', ...OPSTINA,
    source: 'Opština Gračanica', sourceUrl: MUNI_SRC,
  },
  {
    name: 'Fudbalski stadion Gračanica',
    sports: ['football'],
    ...pc('H6V4+RXP'), address: 'Gračanica (H6V4+RXP)',
    // Phone from a business directory is unverified -> intentionally not published.
    source: 'Mape / imenik', sourceUrl: 'https://www.google.com/maps/search/?api=1&query=H6V4%2BRXP%20Gracanica',
  },
  {
    name: 'Sportska hala Laplje Selo',
    sports: ['football', 'basketball', 'volleyball', 'handball'],
    ...pc('H5J3+XW5'), address: 'Laplje Selo (H5J3+XW5)', ...OPSTINA,
    source: 'Opština Gračanica / mape', sourceUrl: 'https://www.google.com/maps/search/?api=1&query=Sportska+Hala+Laplje+Selo',
  },
  {
    name: 'Teniski teren Gračanica',
    sports: ['tennis'],
    ...pc('H6W4+5XM'), address: 'Gračanica (H6W4+5XM)', ...OPSTINA,
    source: 'Opština Gračanica / mape', sourceUrl: 'https://www.google.com/maps/search/?api=1&query=H6W4%2B5XM%20Gracanica',
  },
  {
    name: 'Fudbalski teren Donja Gušterica',
    sports: ['football'],
    ...pc('G5WJ+582'), address: 'Donja Gušterica (G5WJ+582)', ...OPSTINA,
    source: 'Opština Gračanica / mape', sourceUrl: 'https://www.google.com/maps/search/?api=1&query=G5WJ%2B582%20Donja%20Gusterica',
  },
  {
    name: 'BO Bowling — Albi Mall',
    sports: ['bowling', 'billiards', 'darts', 'table_tennis'],
    lat: 42.6326452, lng: 21.15228, // OpenStreetMap (Nominatim), Albi Mall, Veternik
    address: 'Albi Mall, Veternik, Priština',
    contactLabel: 'BO Bowling', contactPhone: '+383 49 241 251', contactEmail: 'info@bobowling.com',
    source: 'bobowling.com (zvanični sajt)', sourceUrl: 'https://bobowling.com/contact/',
  },
];

(async () => {
  const apply = process.argv.includes('--apply');
  for (const v of VENUES) {
    if (Math.abs(v.lat - REF.lat) > 0.3 || Math.abs(v.lng - REF.lng) > 0.3) {
      throw new Error(`Coordinates for "${v.name}" look wrong: ${v.lat},${v.lng}`);
    }
  }
  if (!apply) {
    VENUES.forEach((v) => console.log(`${v.name.padEnd(36)} ${v.lat.toFixed(5)},${v.lng.toFixed(5)}  ${v.sports.join('/')}  ${v.contactPhone || '(bez telefona)'}`));
    console.log('\nDry run. Add --apply to write to the database.');
    return;
  }
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set');
  await mongoose.connect(process.env.MONGO_URI);
  console.log('DB:', mongoose.connection.name);
  for (const v of VENUES) {
    const res = await Field.updateOne(
      { name: v.name, listingOnly: true },
      { $set: { ...v, listingOnly: true, registrationDeadlineHours: 0 }, $unset: { courtOwner: '' } },
      { upsert: true }
    );
    console.log(res.upsertedCount ? 'created' : 'updated', v.name);
  }
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
