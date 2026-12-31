// Dealer warranty program (e.g. Lifetime Limited Powertrain Warranty): which cars mention it, which already have
// it on their Buyers Guide, and which carry older terms. Pure functions, shared by Settings, the vehicle page,
// the vehicles list, the dealer sticker and the tests.

// Starting point for New Smyrna Beach Chevrolet's program (form TWS-LW-AMSI F 06/24). The covered-systems wording
// is a proposed plain-language summary of typical manufacturer powertrain coverage; the dealership confirms it
// with its administrator (Total Warranty Services) or compliance before applying it to cars.
// NSB descriptions advertise "Lifetime Warranty - Unlimited Time & Miles": the form sets no mileage limit and runs for as
// long as the buyer owns the car, so the Buyers Guide says so, along with the limits the form actually has.
// Who qualifies (NSB, Dec 2026): model year 2018 or newer, under 100,000 miles, any brand except European ones.
// The oldest year is a number the dealership updates in Settings each year.
export const EUROPEAN_MAKES = ['Alfa Romeo', 'Aston Martin', 'Audi', 'Bentley', 'BMW', 'Bugatti', 'Ferrari', 'Fiat', 'Jaguar', 'Lamborghini',
  'Land Rover', 'Lotus', 'Maserati', 'Maybach', 'McLaren', 'Mercedes-Benz', 'MINI', 'Peugeot', 'Polestar', 'Porsche', 'Rolls-Royce', 'Saab',
  'smart', 'Volkswagen', 'Volvo'];
const DURATION = 'For as long as the original purchaser owns the vehicle, with no mileage limit (not transferable), subject to the maintenance and inspection requirements in the warranty';
export const DEFAULT_PROGRAM = {
  name: 'Lifetime Limited Powertrain Warranty',
  match: 'lifetime warranty',
  labor_pct: 100,
  parts_pct: 100,
  deductible: 'A $100 deductible applies to each covered repair',
  systems: [
    { system: 'Engine: cylinder block, cylinder heads and internal lubricated parts', duration: DURATION },
    { system: 'Transmission or transaxle: case and internal parts, torque converter', duration: DURATION },
    { system: 'Drive axles: axle housings and internal parts, axle shafts, constant-velocity joints', duration: DURATION },
  ],
  sticker_line: 'Lifetime Limited Powertrain Warranty – unlimited time & miles while you own it',
  banner_text: 'LIFETIME WARRANTY',
  banner_note: 'Limited powertrain · see Buyers Guide',
  min_model_year: 2018,
  max_miles: 100000,          // mileage must be under this
  excluded_makes: EUROPEAN_MAKES,
};

const makeKey = (m) => String(m || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const ALIASES = { mercedes: 'mercedesbenz', benz: 'mercedesbenz', vw: 'volkswagen', rangerover: 'landrover', mercedesamg: 'mercedesbenz' };
const keyOf = (m) => ALIASES[makeKey(m)] || makeKey(m);
/** True when the program has eligibility rules (year, miles or brands) instead of relying on description wording. */
export const hasRules = (p) => !!p && (p.min_model_year != null || p.max_miles != null || (p.excluded_makes || []).length > 0);

/** { ok, reasons[] } for a car against the program's rules, or null when the program has no rules. */
export function programEligibility(v, p) {
  if (!hasRules(p)) return null;
  const reasons = [];
  const year = Number(v.year);
  if (p.min_model_year != null) {
    if (!year) reasons.push('model year unknown');
    else if (year < Number(p.min_model_year)) reasons.push(`${year} is older than ${p.min_model_year}`);
  }
  if (p.max_miles != null) {
    const miles = v.mileage == null || v.mileage === '' ? null : Number(v.mileage);
    if (miles == null || Number.isNaN(miles)) reasons.push('mileage unknown');
    else if (miles >= Number(p.max_miles)) reasons.push(`${miles.toLocaleString('en-US')} miles (must be under ${Number(p.max_miles).toLocaleString('en-US')})`);
  }
  const excluded = new Set((p.excluded_makes || []).map(keyOf));
  if (excluded.size && excluded.has(keyOf(v.make))) reasons.push(`${v.make} isn't covered`);
  return { ok: reasons.length === 0, reasons };
}

/** Plain-language summary of who qualifies, for Settings and the review list. */
export function rulesSummary(p) {
  if (!hasRules(p)) return '';
  const bits = [];
  if (p.min_model_year != null) bits.push(`${p.min_model_year} or newer`);
  if (p.max_miles != null) bits.push(`under ${Number(p.max_miles).toLocaleString('en-US')} miles`);
  if ((p.excluded_makes || []).length) bits.push(`not ${p.excluded_makes.length > 6 ? 'European brands' : p.excluded_makes.join(', ')}`);
  return bits.join(', ');
}

// "Lifetime Limited Power-Train Warranty", "lifetime powertrain warranties" and "LIFETIME WARRANTY (powertrain)" all
// count; words are matched in any order, ignoring "limited", punctuation and case.
const norm = (t) => ` ${String(t || '').toLowerCase().replace(/power[\s-]*train/g, 'powertrain').replace(/warranties/g, 'warranty').replace(/[^a-z0-9]+/g, ' ')} `;
export function mentionsProgram(description, match) {
  const words = norm(match).trim().split(' ').filter((w) => w && w !== 'limited');
  if (!words.length) return false;
  const d = norm(description);
  return words.every((w) => d.includes(` ${w} `));
}

const used = (v) => v.condition === 'used' || v.condition === 'certified';
const sameTerms = (v, p) => v.bg_warranty === 'dealer_warranty' && v.bg_warranty_type === 'limited'
  && Number(v.bg_labor_pct) === Number(p.labor_pct) && Number(v.bg_parts_pct) === Number(p.parts_pct)
  && (v.bg_deductible || '') === (p.deductible || '')
  && JSON.stringify((v.bg_systems || []).map((s) => [s.system, s.duration])) === JSON.stringify((p.systems || []).map((s) => [s.system, s.duration]));

/**
 * Where a vehicle stands with the program:
 *  'applied'  – its Buyers Guide carries the program's current terms
 *  'outdated' – it carries the program, but the terms have changed since
 *  'missing'  – it should have the program but its Buyers Guide doesn't: it qualifies under the program's rules,
 *               or (a program without rules) its description mentions it  ← a real FTC risk when advertised
 *  'ineligible' – it doesn't qualify under the rules, but its description advertises the program or its Buyers
 *               Guide already carries it
 *  'none'     – not mentioned and not applied (or not a used vehicle)
 */
export function programStatus(v, p) {
  if (!p || !used(v)) return 'none';
  const elig = programEligibility(v, p);
  if (v.bg_program === p.name) {
    if (elig && !elig.ok) return 'ineligible';
    return sameTerms(v, p) ? 'applied' : 'outdated';
  }
  if (elig) return elig.ok ? 'missing' : (mentionsProgram(v.description, p.match) ? 'ineligible' : 'none');
  return mentionsProgram(v.description, p.match) ? 'missing' : 'none';
}

/** The line for the dealer window sticker, only when the car's Buyers Guide really has the program. */
export function programStickerLine(v, p) {
  if (!p || v.bg_warranty !== 'dealer_warranty' || v.bg_program !== p.name) return null;
  return p.sticker_line || p.name;
}

/**
 * The banner on a qualifying car's first photo (customer page, inventory grid). Same rule as the sticker line:
 * only when the car's Buyers Guide really carries the program, so an ad can never promise more than the window.
 */
export function programBanner(v, p) {
  if (!programStickerLine(v, p)) return null;
  const text = (p.banner_text ?? DEFAULT_PROGRAM.banner_text).trim();
  if (!text) return null; // the dealership turned the banner off
  return { text, note: (p.banner_note ?? DEFAULT_PROGRAM.banner_note).trim() || null };
}
