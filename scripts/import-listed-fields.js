/**
 * Imports the venues from Plejko_lokacije_Gracanica_i_okolina.xlsx as DRAFTS:
 * listingOnly:true, published:false (hidden from players until approved in /admin).
 *
 *   node scripts/import-listed-fields.js            # dry run
 *   node scripts/import-listed-fields.js --apply    # writes to the DB from MONGO_URI
 *
 * Safe to re-run: venues are matched by (name, listingOnly:true) and only created when
 * missing, so edits made in the admin panel are never overwritten.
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
  let lat = refLat + 90, lng = refLng + 180, prefix = '';
  for (const size of [20, 1]) {
    const a = Math.floor(lat / size), b = Math.floor(lng / size);
    prefix += ALPHABET[a] + ALPHABET[b];
    lat -= a * size; lng -= b * size;
  }
  const p = decodeFull(prefix + shortCode);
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
const MUNI_URL = 'https://gracanica.rks-gov.net/sq/rinine-sportin/';
const gmaps = (q) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;

// adminNotes/dataStatus are internal (admin only); description is what players see.
const VENUES = [
  {
    name: 'Sportski centar Gračanica',
    sports: ['football', 'basketball', 'volleyball', 'tennis'],
    ...pc('H6W5+234'), address: 'Gračanica (H6W5+234)', ...OPSTINA,
    description: 'Fudbal, košarka, odbojka i tenis u okviru sportskog kompleksa (ranije Dragan Džajić).',
    source: 'Opština Gračanica', sourceUrl: MUNI_URL,
    dataStatus: 'Potvrđena lokacija; detalje korišćenja proveriti. Telefon je kontakt opštine, nije direktan broj objekta.',
    adminNotes: 'Prioritet: visok. Opštinsko odeljenje za omladinu i sport nadgleda objekte; opštinski dokument navodi cene zakupa pojedinih terena. Proveriti dostupnost pojedinačnih terena.',
  },
  {
    name: 'Fudbalski stadion Gračanica',
    sports: ['football'],
    ...pc('H6V4+RXP'), address: 'Gračanica (H6V4+RXP)',
    contactPhone: '+386 49 785 930',
    source: 'Mape / poslovni imenik', sourceUrl: gmaps('H6V4+RXP Gracanica'),
    dataStatus: 'Lokacija i telefon pronađeni; broj iz poslovnog/map imenika, proveriti pre objave.',
    adminNotes: 'Prioritet: visok. PAŽNJA: prefiks +386 je slovenački — broj je verovatno pogrešan, proveriti. Proveriti da li se teren iznajmljuje za rekreativne utakmice.',
  },
  {
    name: 'Sportska hala Laplje Selo',
    sports: ['football', 'basketball', 'volleyball', 'handball'],
    ...pc('H5J3+XW5'), address: 'Laplje Selo (H5J3+XW5)', ...OPSTINA,
    description: 'Zatvorena sportska hala: mali fudbal, košarka, odbojka, rukomet, treninzi i događaji.',
    source: 'Opština Gračanica / mape', sourceUrl: gmaps('Sportska Hala Laplje Selo'),
    dataStatus: 'Lokacija i namena pronađene; direktan broj hale nije pronađen, kontakt preko opštine.',
    adminNotes: 'Prioritet: visok. Potvrditi termine, uslove zakupa i odgovorno lice.',
  },
  {
    name: 'Teniski teren Gračanica',
    sports: ['tennis'],
    ...pc('H6W4+5XM'), address: 'Gračanica (H6W4+5XM)', ...OPSTINA,
    source: 'Opština Gračanica / mape', sourceUrl: gmaps('H6W4+5XM Gracanica'),
    dataStatus: 'Mapirana lokacija; direktan broj nije pronađen; detalji i stanje terena proveriti.',
    adminNotes: 'Prioritet: srednji. Proveriti podlogu, dostupnost, osvetljenje i mogućnost rezervacije.',
  },
  {
    name: 'Fudbalski teren Donja Gušterica',
    sports: ['football'],
    ...pc('G5WJ+582'), address: 'Donja Gušterica (G5WJ+582)', ...OPSTINA,
    source: 'Opština Gračanica / mape', sourceUrl: gmaps('G5WJ+582 Donja Gusterica'),
    dataStatus: 'Lokacija mapirana; uslove korišćenja proveriti; direktan broj nije pronađen.',
    adminNotes: 'Prioritet: srednji. Proveriti da li postoji upravljač ili mogućnost organizovanja termina.',
  },
  {
    name: 'Sportski poligon Dobratin',
    sports: [],
    ...pc('G5HQ+QG2'), address: 'Dobratin (G5HQ+QG2)', ...OPSTINA,
    source: 'Opština Gračanica / mape', sourceUrl: gmaps('G5HQ+QG2 Dobratin'),
    dataStatus: 'Lokacija mapirana; sadržaji nisu detaljno potvrđeni.',
    adminNotes: 'Prioritet: srednji. Aktivnosti u izvoru: rekreativni sport, vežbanje, igre sa loptom (tačnu opremu proveriti). Izaberi igre pre objave.',
  },
  {
    name: 'Novi sportski teren Sušica',
    sports: ['football', 'basketball'],
    address: 'Sušica, opština Gračanica', ...OPSTINA,
    description: 'Novi višenamenski otvoreni teren sa tribinama, golovima, koševima, ogradom i reflektorima.',
    source: 'Kosovo Online (30.07.2025)',
    sourceUrl: 'https://www.kosovo-online.com/vesti/drustvo/gujon-novi-sportski-teren-za-decu-iz-enklava-prostor-gde-se-stvaraju-prijateljstva-30',
    dataStatus: 'Otvaranje i oprema potvrđeni iz vesti iz jula 2025; tačna adresa/GPS nije potvrđena.',
    adminNotes: 'Prioritet: visok. Postavi tačnu lokaciju na mapi pre objave.',
  },
  {
    name: 'Školski teren Kišnica',
    sports: ['basketball', 'football'],
    address: 'Kišnica, opština Gračanica', ...OPSTINA,
    source: 'Kosovo Online (28.07.2022)',
    sourceUrl: 'https://www.kosovo-online.com/vesti/lokal/gracanica-uredjen-skolski-teren-u-kisnici-28-7-2022',
    dataStatus: 'Uređenje terena dokumentovano 2022; trenutno stanje proveriti; tačna adresa/GPS nije potvrđena.',
    adminNotes: 'Prioritet: srednji. Izvor navodi novu košarkašku tablu i sanaciju ograde. Proveriti postojeću opremu i dostupnost.',
  },
  {
    name: 'Stonoteniski klub „Pristina“',
    sports: ['table_tennis'],
    address: 'Gračanica bb', contactPhone: '+381 66 855 2034',
    source: 'D&B poslovni imenik',
    sourceUrl: 'https://www.dnb.com/business-directory/company-profiles/stonoteniski-klub-pristina.abd835a14c21c154b18f4aead279f6ac',
    dataStatus: 'Naziv, lokacija i broj iz poslovnog imenika; proveriti aktivnost kluba i kontakt.',
    adminNotes: 'Prioritet: visok. Proveriti da li klub prima rekreativne igrače i da li se termini mogu zakazivati. Tačna lokacija nije poznata.',
  },
  {
    name: 'BO Bowling — Albi Mall',
    sports: ['bowling', 'billiards', 'darts', 'table_tennis'],
    lat: 42.6326452, lng: 21.15228, // OpenStreetMap (Nominatim)
    address: 'Albi Mall, Veternik, Priština',
    contactLabel: 'BO Bowling', contactPhone: '+383 49 241 251', contactEmail: 'info@bobowling.com',
    description: 'Kuglanje, bilijar, pikado, stoni tenis i karaoke.',
    source: 'bobowling.com (zvanični sajt)', sourceUrl: 'https://bobowling.com/contact/',
    dataStatus: 'Aktivnosti i kontakt potvrđeni na zvaničnom sajtu. Koordinate iz OpenStreetMap-a — proveriti na mapi.',
    adminNotes: 'Prioritet: visok. Zvanična stranica za rezervacije: https://bobowling.com/reservation-prishtina/',
  },
  {
    name: 'BO Bowling — Galaxy Mall, Kosovo Polje',
    sports: ['bowling', 'billiards', 'darts', 'table_tennis'],
    address: 'Galaxy Mall, Elez Berisha, Kosovo Polje',
    contactLabel: 'BO Bowling', contactPhone: '+383 46 241 251', contactEmail: 'fushekosove@bobowling.com',
    description: 'Kuglanje, bilijar, pikado, stoni tenis i karaoke.',
    source: 'bobowling.com (zvanični sajt)', sourceUrl: 'https://bobowling.com/reservation-fk/',
    dataStatus: 'Aktivnosti i kontakt potvrđeni na zvaničnom sajtu. Lokacija nije u OpenStreetMap-u — postavi je ručno na mapi.',
    adminNotes: 'Prioritet: visok.',
  },
  {
    name: 'Ordo Draconis',
    sports: ['archery', 'medieval_games'],
    address: '21 Vajzat e Kosovës, Gračanica 10500 (u blizini manastira)',
    contactPhone: '+383 48 806 699', contactEmail: 'ordodraconisgracanica@gmail.com',
    description: 'Streličarstvo, srednjovekovne interaktivne aktivnosti i ugostiteljski sadržaj.',
    source: 'Wanderlog / putnički imenik', sourceUrl: 'https://wanderlog.com/place/details/7568728/ordo-draconis',
    dataStatus: 'Lokacija, kontakt i streličarstvo navedeni u izvorima; kontakt potvrditi direktno. Lokacija nije u OpenStreetMap-u — postavi je ručno na mapi.',
    adminNotes: 'Prioritet: srednji. Drugi telefon: +381 66 800 5522. Nije klasičan kafić za pikado/bilijar; uključeno zbog streličarstva i interaktivnih aktivnosti.',
  },
  {
    name: 'Empire Gaming Center',
    sports: [],
    address: 'Xhemail Mustafa, Kosovo Polje (nije nezavisno potvrđeno)', contactPhone: '+383 45 503 997',
    dataStatus: 'Nedovoljno potvrđeno; OBAVEZNA provera pre objave.',
    adminNotes: 'Kandidat iz prethodne liste, ne tretirati kao verifikovan objekat. Prethodno navedeno: gaming, bilijar (potvrditi).',
  },
  {
    name: 'Shooters Billiards and Sports Bar',
    sports: [],
    address: 'Priština (tačna adresa nije potvrđena)',
    dataStatus: 'Nedovoljno potvrđeno; kontakt i tačnu lokaciju tek treba pronaći.',
    adminNotes: 'Kandidat iz prethodne liste; ne objavljivati dok se ne potvrdi. Prethodno navedeno: bilijar, pikado (potvrditi).',
  },
  {
    name: 'Hotel Gračanica — prostor za igre',
    sports: [],
    address: 'Dragana Ristića bb, Gračanica', contactPhone: '+383 38 729 888',
    dataStatus: 'Nedovoljno potvrđeno; OBAVEZNA provera aktivnosti i kontakta.',
    adminNotes: 'Kandidat. Prethodno navedeno: bilijar i stoni tenis (nije potvrđeno). Ne prikazivati kao potvrđenu lokaciju.',
  },
];

(async () => {
  const apply = process.argv.includes('--apply');
  for (const v of VENUES) {
    if (v.lat != null && (Math.abs(v.lat - REF.lat) > 0.3 || Math.abs(v.lng - REF.lng) > 0.3)) {
      throw new Error(`Coordinates for "${v.name}" look wrong: ${v.lat},${v.lng}`);
    }
  }
  if (!apply) {
    VENUES.forEach((v) => console.log(
      `${v.name.padEnd(42)} ${v.lat != null ? v.lat.toFixed(5) + ',' + v.lng.toFixed(5) : '(bez lokacije)'}  ${v.sports.join('/') || '(bez igara)'}`
    ));
    console.log(`\n${VENUES.length} venues. Dry run. Add --apply to write to the database.`);
    return;
  }
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is not set');
  await mongoose.connect(process.env.MONGO_URI);
  console.log('DB:', mongoose.connection.name);
  for (const v of VENUES) {
    const doc = { ...v, listingOnly: true, published: false, registrationDeadlineHours: 0 };
    const res = await Field.updateOne({ name: v.name, listingOnly: true }, { $setOnInsert: doc }, { upsert: true });
    console.log(res.upsertedCount ? 'created (hidden)' : 'exists, untouched', '-', v.name);
  }
  await mongoose.disconnect();
})().catch((e) => { console.error(e); process.exit(1); });
