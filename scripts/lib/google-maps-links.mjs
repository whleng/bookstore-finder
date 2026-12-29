// Pure rules for BOOK-30: build, audit and verify Google Maps links for bookstores.
// The CLI in ../backfill-google-maps-links.mjs handles files, Supabase and output.

import { isShortMapsUrl, parseMapsUrl } from "../../lib/google-maps.ts";

const MAPS_SEARCH_URL = "https://www.google.com/maps/search/";
const PLACES_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";
const PLACES_FIELD_MASK = "places.displayName,places.location,places.googleMapsUri";
export const placesMatchRadiusMeters = 300;
const nameStopWords = new Set(["the", "a", "an", "and", "of", "at", "inc", "ltd", "llc", "co", "corp", "company"]);
const genericNameWords = new Set(["book", "books", "bookstore", "bookstores", "bookshop", "bookshops", "store", "shop", "cafe", "publishing", "press"]);
const reviewColumns = ["id", "name", "address", "city", "latitude", "longitude", "google_maps_url", "maps_link_status", "publication_status"];

const clean = (value) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

function text(value) {
  if (typeof value === "number") return String(value);
  return clean(value);
}

function numeric(value) {
  if (typeof value === "number") return value;
  if (typeof value !== "string" || !value.trim()) return NaN;
  return Number(value);
}

export function validCoordinates(latitude, longitude) {
  const lat = numeric(latitude);
  const lng = numeric(longitude);
  return Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
}

export function normalizeText(value) {
  return String(value ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function compact(value) {
  return normalizeText(value).replaceAll(" ", "");
}

function nameTokens(value) {
  return normalizeText(value).split(" ").filter(token => token && !nameStopWords.has(token));
}

// Accepts a Google place name when it is the same store name, or a close variant
// such as "Orbit & Oak" versus "Orbit and Oak" or a name with extra branch words.
export function nameMatches(expected, candidate) {
  const a = normalizeText(expected);
  const b = normalizeText(candidate);
  if (!a || !b) return false;
  if (a === b) return true;
  const compactA = compact(expected);
  const compactB = compact(candidate);
  if (Math.min(compactA.length, compactB.length) >= 6 && (compactA.includes(compactB) || compactB.includes(compactA))) return true;
  const tokensA = nameTokens(expected);
  const tokensB = nameTokens(candidate);
  const meaningful = tokensA.filter(token => !genericNameWords.has(token));
  if (!meaningful.length || !tokensB.length) return false;
  const hits = meaningful.filter(token => tokensB.includes(token)).length;
  return hits / meaningful.length >= 0.75 && hits / Math.min(tokensA.length, tokensB.length) >= 0.5;
}

export function distanceMeters(latitudeA, longitudeA, latitudeB, longitudeB) {
  const toRadians = (degrees) => (degrees * Math.PI) / 180;
  const earthRadiusMeters = 6371000;
  const deltaLatitude = toRadians(latitudeB - latitudeA);
  const deltaLongitude = toRadians(longitudeB - longitudeA);
  const halfChord = Math.sin(deltaLatitude / 2) ** 2
    + Math.cos(toRadians(latitudeA)) * Math.cos(toRadians(latitudeB)) * Math.sin(deltaLongitude / 2) ** 2;
  return 2 * earthRadiusMeters * Math.asin(Math.min(1, Math.sqrt(halfChord)));
}

function hasWord(value, word) {
  const haystack = normalizeText(value);
  const needle = normalizeText(word);
  return Boolean(needle) && ` ${haystack} `.includes(` ${needle} `);
}

// Accepts the Supabase export columns and the US directory CSV columns
// (lat, lon, street, unit, city, state), so either file can be used directly.
export function normalizeBookstoreRow(row = {}) {
  const cityValue = row.city_name ?? row.cityName ?? (row.city && typeof row.city === "object" ? row.city.name : row.city);
  const town = text(cityValue);
  const state = text(row.state ?? row.state_code ?? row.stateCode);
  const city = town && state && !hasWord(town, state) ? `${town}, ${state}` : town || state;
  const address = text(row.address) || [text(row.street), text(row.unit)].filter(Boolean).join(", ");
  return {
    id: text(row.id),
    name: text(row.name),
    address,
    city,
    latitude: row.latitude ?? row.lat ?? null,
    longitude: row.longitude ?? row.lon ?? row.lng ?? null,
    google_maps_url: text(row.google_maps_url ?? row.googleMapsUrl),
    publication_status: clean(row.publication_status).toLowerCase(),
  };
}

// Official Google Maps URL for a place search. It works without an API key and
// opens the matching place in Google Maps on desktop and mobile.
export function mapsSearchLink({ name, address, city, latitude, longitude }) {
  const store = clean(name);
  const street = clean(address);
  const town = clean(city);
  let query = "";
  if (store && (street || town)) {
    const parts = [store, street];
    const townKey = normalizeText(town);
    if (town && !(townKey && normalizeText(street).includes(townKey))) parts.push(town);
    query = parts.filter(Boolean).join(", ");
  } else if (validCoordinates(latitude, longitude)) {
    query = `${numeric(latitude)},${numeric(longitude)}`;
  }
  if (!query) return null;
  const url = new URL(MAPS_SEARCH_URL);
  url.searchParams.set("api", "1");
  url.searchParams.set("query", query);
  return url.href;
}

// Official Google Maps link for exact coordinates. It is unique per location and
// needs no API key. Used when a name-and-address search link would repeat.
export function mapsCoordinatesLink(latitude, longitude) {
  if (!validCoordinates(latitude, longitude)) return null;
  const url = new URL(MAPS_SEARCH_URL);
  url.searchParams.set("api", "1");
  url.searchParams.set("query", `${numeric(latitude)},${numeric(longitude)}`);
  return url.href;
}

export function linkKind(link) {
  const url = parseMapsUrl(link);
  if (!url) return null;
  if (isShortMapsUrl(url)) return "short";
  if (/^\/maps\/dir\/?$/.test(url.pathname)) return "directions";
  if (url.pathname.startsWith("/maps/place/")) return "place";
  if (/^\/maps(?:\/search)?\/?$/.test(url.pathname) && (url.searchParams.has("query") || url.searchParams.has("q"))) return "search";
  if (url.pathname === "/" && url.searchParams.has("cid")) return "place";
  return "maps";
}

// Checks every row with the same Google Maps parser the bookstore editor uses.
// A row is verified when it has coordinates (the app stores a Maps link only
// with coordinates) and a valid, unique Google Maps link.
export function auditBookstores(inputRows) {
  const rows = inputRows.map(row => normalizeBookstoreRow(row));
  const linkCounts = new Map();
  for (const row of rows) {
    const parsed = row.google_maps_url ? parseMapsUrl(row.google_maps_url) : null;
    if (parsed) linkCounts.set(parsed.href, (linkCounts.get(parsed.href) ?? 0) + 1);
  }
  const results = rows.map((row, index) => {
    const issues = [];
    const parsed = row.google_maps_url ? parseMapsUrl(row.google_maps_url) : null;
    if (!validCoordinates(row.latitude, row.longitude)) issues.push("missing_coordinates");
    if (!row.google_maps_url) issues.push("missing_link");
    else if (!parsed) issues.push("invalid_link");
    if (parsed && (linkCounts.get(parsed.href) ?? 0) > 1) issues.push("duplicate_link");
    return { index, row, issues, ok: issues.length === 0, kind: parsed ? linkKind(parsed.href) : null };
  });
  const counts = {};
  for (const result of results) for (const issue of result.issues) counts[issue] = (counts[issue] ?? 0) + 1;
  const gaps = results.filter(result => !result.ok);
  // Rows with no publication status are treated as published, so a CSV without
  // a status column still fails when a store has no link.
  const gatingGaps = gaps.filter(({ row }) => row.publication_status === "published" || row.publication_status === "");
  return { results, counts, gaps, gatingGaps, total: results.length, okCount: results.length - gaps.length };
}

// Plans the free search-link backfill. Valid links are kept unless overwrite is
// set. Missing or invalid links are replaced when the row has coordinates.
// When a name-and-address search link would repeat (for example, two branches
// without a street address in the same city), each colliding row gets its own
// exact-coordinate link so every store keeps a unique link.
export function planBackfill(inputRows, { overwrite = false } = {}) {
  const skipped = [];
  const candidates = [];
  const keptLinks = new Set();
  const linkCounts = new Map();
  inputRows.forEach((input, index) => {
    const row = normalizeBookstoreRow(input);
    const existing = row.google_maps_url ? parseMapsUrl(row.google_maps_url) : null;
    if (existing && !overwrite) {
      keptLinks.add(existing.href);
      linkCounts.set(existing.href, (linkCounts.get(existing.href) ?? 0) + 1);
      return;
    }
    if (!validCoordinates(row.latitude, row.longitude)) {
      if (!existing || overwrite) skipped.push({ index, id: row.id, name: row.name, reason: "missing_coordinates" });
      return;
    }
    const link = mapsSearchLink(row);
    if (!link) {
      skipped.push({ index, id: row.id, name: row.name, reason: "missing_name_and_address" });
      return;
    }
    candidates.push({ index, row, link });
    linkCounts.set(link, (linkCounts.get(link) ?? 0) + 1);
  });

  // Links that will stay in place: kept links plus search links that no other
  // row uses. A search link that would repeat is replaced for every row that
  // planned it, so none of those rows keeps it.
  const usedLinks = new Set(keptLinks);
  for (const { link } of candidates) {
    if ((linkCounts.get(link) ?? 0) === 1) usedLinks.add(link);
  }

  const updates = [];
  for (const { index, row, link: plannedLink } of candidates) {
    let link = plannedLink;
    if ((linkCounts.get(plannedLink) ?? 0) > 1) {
      const coordinatesLink = mapsCoordinatesLink(row.latitude, row.longitude);
      if (!coordinatesLink || usedLinks.has(coordinatesLink)) {
        skipped.push({ index, id: row.id, name: row.name, reason: "duplicate_link" });
        continue;
      }
      link = coordinatesLink;
    }
    usedLinks.add(link);
    updates.push({
      index, id: row.id, name: row.name,
      previous_link: row.google_maps_url || null,
      google_maps_url: link,
      source: "search",
    });
  }
  return { updates, skipped };
}

export function placesCandidates(inputRows, { overwrite = false } = {}) {
  const candidates = [];
  inputRows.forEach((input, index) => {
    const row = normalizeBookstoreRow(input);
    const existing = row.google_maps_url ? parseMapsUrl(row.google_maps_url) : null;
    if (existing && !overwrite) return;
    if (!validCoordinates(row.latitude, row.longitude)) return;
    if (!row.name && !row.address) return;
    candidates.push({ index, row });
  });
  return candidates;
}

export function placesRequestBody(input) {
  const row = normalizeBookstoreRow(input);
  const body = { textQuery: [row.name, row.address, row.city].filter(Boolean).join(", "), maxResultCount: 5 };
  if (validCoordinates(row.latitude, row.longitude)) {
    body.locationBias = { circle: { center: { latitude: numeric(row.latitude), longitude: numeric(row.longitude) }, radius: 1000 } };
  }
  return body;
}

export function evaluatePlacesResponse(input, places, { radius = placesMatchRadiusMeters } = {}) {
  const row = normalizeBookstoreRow(input);
  const hasPin = validCoordinates(row.latitude, row.longitude);
  const candidates = (Array.isArray(places) ? places : []).flatMap(place => {
    const parsed = typeof place?.googleMapsUri === "string" ? parseMapsUrl(place.googleMapsUri) : null;
    if (!parsed) return [];
    const placeLatitude = numeric(place?.location?.latitude);
    const placeLongitude = numeric(place?.location?.longitude);
    const distance = hasPin && validCoordinates(placeLatitude, placeLongitude)
      ? distanceMeters(numeric(row.latitude), numeric(row.longitude), placeLatitude, placeLongitude)
      : null;
    const placeName = typeof place?.displayName?.text === "string" ? place.displayName.text : "";
    return [{ link: parsed.href, placeName, distance, matchesName: nameMatches(row.name, placeName) }];
  });
  if (!candidates.length) return { status: "not_found", reason: "Google Places returned no usable place link." };
  const accepted = candidates.filter(candidate => candidate.matchesName && (candidate.distance === null || candidate.distance <= radius));
  if (accepted.length) {
    accepted.sort((a, b) => (a.distance ?? Infinity) - (b.distance ?? Infinity));
    const best = accepted[0];
    return {
      status: "resolved",
      link: best.link,
      placeName: best.placeName,
      distanceMeters: best.distance === null ? null : Math.round(best.distance),
    };
  }
  const named = candidates.find(candidate => candidate.matchesName);
  if (named) {
    return { status: "mismatch", reason: `The closest name match is ${Math.round(named.distance ?? Infinity)} m from the saved coordinates.` };
  }
  return { status: "mismatch", reason: "No returned Google place has a matching name." };
}

export async function requestPlacesLink(input, { apiKey, fetchImpl = fetch, radius = placesMatchRadiusMeters } = {}) {
  if (!apiKey) throw new Error("Set GOOGLE_MAPS_API_KEY to resolve Google Places links.");
  const row = normalizeBookstoreRow(input);
  const body = placesRequestBody(row);
  if (!body.textQuery) throw new Error("The bookstore needs a name or address for a Google Places search.");
  const response = await fetchImpl(PLACES_SEARCH_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": PLACES_FIELD_MASK,
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const fatal = [400, 401, 403].includes(response.status);
    const error = new Error(fatal
      ? `Google Places search failed with HTTP ${response.status}. Check GOOGLE_MAPS_API_KEY and that the Places API (New) is enabled for the project.`
      : `Google Places search failed with HTTP ${response.status}.`);
    error.fatal = fatal;
    throw error;
  }
  const data = await response.json();
  return evaluatePlacesResponse(row, data.places, { radius });
}

export function parseCsv(input) {
  const source = String(input ?? "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === "\"") {
        if (source[index + 1] === "\"") {
          field += "\"";
          index += 1;
        } else {
          quoted = false;
        }
      } else {
        field += char;
      }
    } else if (char === "\"") {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(field);
      field = "";
      rows.push(row);
      row = [];
    } else {
      field += char;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  const meaningful = rows.filter(cells => cells.some(cell => cell.trim() !== ""));
  if (!meaningful.length) return { headers: [], records: [] };
  const headers = meaningful[0].map(header => header.trim());
  const records = meaningful.slice(1).map(cells => Object.fromEntries(headers.map((header, index) => [header, cells[index] ?? ""])));
  return { headers, records };
}

export function toCsv(headers, records) {
  const escape = (value) => {
    const textValue = value === null || value === undefined ? "" : String(value);
    return /[",\r\n]/.test(textValue) ? `"${textValue.replaceAll("\"", "\"\"")}"` : textValue;
  };
  const lines = [headers, ...records.map(record => headers.map(header => record[header] ?? ""))];
  return lines.map(cells => cells.map(escape).join(",")).join("\r\n") + "\r\n";
}

export function isUuid(value) {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function sqlLiteral(value) {
  return `'${String(value).replaceAll("'", "''")}'`;
}

// Generates compare-and-set updates so applying the SQL never overwrites a link
// that an editor changed after the export was taken.
export function buildUpdateSql(updates) {
  const statements = updates.filter(update => isUuid(update.id)).map(update => {
    const guard = update.previous_link
      ? `google_maps_url = ${sqlLiteral(update.previous_link)}`
      : "coalesce(google_maps_url, '') = ''";
    return `update public.bookstores set google_maps_url = ${sqlLiteral(update.google_maps_url)} where id = ${sqlLiteral(update.id)} and ${guard};`;
  });
  return [
    "-- Generated by scripts/backfill-google-maps-links.mjs. Run in the Supabase SQL editor.",
    ...statements,
    "",
  ].join("\n");
}

export function applyUpdatesByIndex(rows, updates) {
  const updated = rows.slice();
  for (const update of updates) {
    if (!Number.isInteger(update.index) || update.index < 0 || update.index >= updated.length) continue;
    updated[update.index] = { ...updated[update.index], google_maps_url: update.google_maps_url };
  }
  return updated;
}

export function buildReviewCsv(rows, audit) {
  const records = rows.map((input, index) => {
    const row = normalizeBookstoreRow(input);
    const result = audit.results[index];
    return {
      id: row.id,
      name: row.name,
      address: row.address,
      city: row.city,
      latitude: row.latitude ?? "",
      longitude: row.longitude ?? "",
      google_maps_url: row.google_maps_url,
      maps_link_status: result.issues.length ? result.issues.join("; ") : "ok",
      publication_status: row.publication_status,
    };
  });
  return toCsv(reviewColumns, records);
}
