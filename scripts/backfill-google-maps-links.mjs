#!/usr/bin/env node
// Add and verify Google Maps links for existing bookstore locations (BOOK-30).
//
// Sources:
//   --input <file>   a CSV export or JSON array of bookstores
//   --supabase       the project at SUPABASE_URL, updated with a server-only
//                    SUPABASE_SERVICE_ROLE_KEY
//
// Link sources:
//   default          an official Google Maps search link for the store name and
//                    address (or its coordinates when no address is known).
//                    No API key and no scraping.
//   --places         the Google place resolved with the Places API (New).
//                    A place is accepted only when its name matches and it is
//                    within 300 m of the saved coordinates.
//
// Pure link, CSV and SQL rules live in ./lib/google-maps-links.mjs.

import { createClient } from "@supabase/supabase-js";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  applyUpdatesByIndex,
  auditBookstores,
  buildReviewCsv,
  buildUpdateSql,
  isUuid,
  parseCsv,
  placesCandidates,
  planBackfill,
  requestPlacesLink,
} from "./lib/google-maps-links.mjs";

const PAGE_SIZE = 1000;
const CONCURRENCY = 4;

async function forEachLimited(items, limit, worker) {
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      await worker(items[index]);
    }
  });
  await Promise.all(runners);
}

async function resolvePlaces(candidates, { apiKey, fetchImpl = fetch } = {}) {
  const updates = [];
  const review = [];
  let failedRequests = 0;
  let fatal = null;
  await forEachLimited(candidates, CONCURRENCY, async ({ index, row }) => {
    if (fatal) return;
    try {
      const result = await requestPlacesLink(row, { apiKey, fetchImpl });
      if (result.status === "resolved") {
        updates.push({
          index, id: row.id, name: row.name,
          previous_link: row.google_maps_url || null,
          google_maps_url: result.link,
          source: "places",
          place_name: result.placeName,
          distance_meters: result.distanceMeters,
        });
      } else {
        review.push({ index, id: row.id, name: row.name, reason: result.reason });
      }
    } catch (error) {
      if (error?.fatal) fatal = error;
      else {
        failedRequests += 1;
        review.push({ index, id: row.id, name: row.name, reason: error instanceof Error ? error.message : String(error) });
      }
    }
  });
  if (fatal) throw fatal;
  updates.sort((a, b) => a.index - b.index);
  review.sort((a, b) => a.index - b.index);
  return { updates, review, failedRequests };
}

function supabaseAdmin(env) {
  const url = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error("Set SUPABASE_URL (or NEXT_PUBLIC_SUPABASE_URL) and SUPABASE_SERVICE_ROLE_KEY to use --supabase. Keep the service role key server-side and never commit it.");
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

async function loadSupabaseBookstores(client) {
  const rows = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await client.from("bookstores")
      .select("id,name,address,latitude,longitude,google_maps_url,publication_status,city:cities(name)")
      .order("id")
      .range(from, from + PAGE_SIZE - 1);
    if (error) {
      const hint = /google_maps_url/.test(error.message)
        ? " Apply supabase/migrations/20261208000000_bookstore_google_maps_url.sql first."
        : "";
      throw new Error(`Could not load bookstores: ${error.message}.${hint}`);
    }
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

function updateBookstore(client, update) {
  return client.from("bookstores").update({ google_maps_url: update.google_maps_url }).eq("id", update.id);
}

// Compare-and-set guard that matches the generated SQL: a missing previous link
// can be either NULL or an empty string, and a concurrent edit fails the update.
export async function applySupabaseUpdates(client, updates) {
  const applied = [];
  const failures = [];
  await forEachLimited(updates, CONCURRENCY, async (update) => {
    if (!isUuid(update.id)) {
      failures.push({ ...update, reason: "The row has no UUID id." });
      return;
    }
    let result;
    if (update.previous_link) {
      result = await updateBookstore(client, update).eq("google_maps_url", update.previous_link).select("id");
    } else {
      result = await updateBookstore(client, update).is("google_maps_url", null).select("id");
      if (!result.error && !result.data?.length) {
        result = await updateBookstore(client, update).eq("google_maps_url", "").select("id");
      }
    }
    const { data, error } = result;
    if (error) failures.push({ index: update.index, id: update.id, name: update.name, reason: error.message });
    else if (!data?.length) failures.push({ index: update.index, id: update.id, name: update.name, reason: "The row changed during the backfill. Run the command again." });
    else applied.push(update);
  });
  applied.sort((a, b) => a.index - b.index);
  failures.sort((a, b) => a.index - b.index);
  return { applied, failures };
}

function buildReport({ input, mode, updates, review, audit }) {
  return {
    generatedAt: new Date().toISOString(),
    input,
    mode,
    summary: {
      total: audit.total,
      verified: audit.okCount,
      gaps: audit.gaps.length,
      publishedGaps: audit.gatingGaps.length,
      issues: audit.counts,
      plannedUpdates: updates.length,
    },
    updates: updates.map(({ id, name, google_maps_url, source, place_name, distance_meters }) => ({
      id, name, google_maps_url, source,
      ...(place_name ? { placeName: place_name } : {}),
      ...(distance_meters === undefined ? {} : { distanceMeters: distance_meters }),
    })),
    needsReview: review,
    gaps: audit.gaps.map(({ row, issues }) => ({
      id: row.id, name: row.name, publication_status: row.publication_status, issues,
    })),
  };
}

function printReport(log, audit, heading) {
  log(heading);
  log(`- Bookstores: ${audit.total}`);
  log(`- Verified Google Maps links with coordinates: ${audit.okCount} of ${audit.total}`);
  const issueEntries = Object.entries(audit.counts).filter(([, count]) => count > 0);
  if (issueEntries.length) {
    log(`- Open issues: ${issueEntries.map(([issue, count]) => `${count} ${issue.replaceAll("_", " ")}`).join(", ")}`);
  }
  if (audit.gaps.length) {
    log("- Needs attention:");
    for (const { row, issues } of audit.gaps.slice(0, 25)) {
      log(`  - ${row.id || "(no id)"} ${row.name || "(no name)"}: ${issues.join(", ")}`);
    }
    if (audit.gaps.length > 25) log(`  - ... and ${audit.gaps.length - 25} more in the report file.`);
  }
}

async function readRows(input) {
  const raw = await readFile(input, "utf8");
  if (input.toLowerCase().endsWith(".json")) {
    const parsed = JSON.parse(raw);
    const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.bookstores) ? parsed.bookstores : null;
    if (!rows) throw new Error("The JSON file must be an array of bookstores, or an object with a bookstores array.");
    return rows;
  }
  return parseCsv(raw).records;
}

async function runOffline(options, { log, fetchImpl, apiKey }) {
  const rows = await readRows(options.input);
  if (!rows.length) throw new Error(`No bookstore rows found in ${options.input}.`);
  if (options.verify) {
    const audit = auditBookstores(rows);
    printReport(log, audit, `Verified ${options.input}`);
    return audit.gaps.length ? 1 : 0;
  }

  let updates = [];
  let review = [];
  let failedRequests = 0;
  if (options.places) {
    const candidates = placesCandidates(rows, { overwrite: options.overwrite });
    const resolved = await resolvePlaces(candidates, { apiKey, fetchImpl });
    updates = resolved.updates;
    review = resolved.review;
    failedRequests = resolved.failedRequests;
  } else {
    const plan = planBackfill(rows, { overwrite: options.overwrite });
    updates = plan.updates;
    review = plan.skipped.filter(item => item.reason !== "missing_coordinates");
  }

  const updatedRows = applyUpdatesByIndex(rows, updates);
  const audit = auditBookstores(updatedRows);
  const outDir = options.out ? path.resolve(options.out) : path.dirname(path.resolve(options.input));
  const base = path.basename(options.input).replace(/\.(csv|json)$/i, "");
  await mkdir(outDir, { recursive: true });
  const reviewFile = path.join(outDir, `${base}.with-maps-links.csv`);
  const sqlFile = path.join(outDir, `${base}.maps-links.sql`);
  const reportFile = path.join(outDir, `${base}.maps-links-report.json`);
  await writeFile(reviewFile, buildReviewCsv(updatedRows, audit));
  await writeFile(sqlFile, buildUpdateSql(updates));
  await writeFile(reportFile, JSON.stringify(buildReport({
    input: options.input,
    mode: options.places ? "places" : "search",
    updates, review, audit,
  }), null, 2) + "\n");

  log(`Bookstores: ${rows.length}`);
  log(updates.length
    ? `Filled ${updates.length} Google Maps link${updates.length === 1 ? "" : "s"} (${options.places ? "Google Places links" : "Maps search links"}).`
    : "No Google Maps links to fill.");
  printReport(log, audit, "Verification after backfill");
  if (review.length) {
    log("Needs manual review:");
    for (const item of review) log(`- ${item.id || "(no id)"} ${item.name || "(no name)"}: ${item.reason}`);
  }
  log(`Wrote ${reviewFile}`);
  log(`Wrote ${sqlFile}`);
  log(`Wrote ${reportFile}`);
  return audit.gatingGaps.length || failedRequests ? 1 : 0;
}

async function runSupabase(options, { log, fetchImpl, apiKey, env }) {
  const client = supabaseAdmin(env);
  const rows = await loadSupabaseBookstores(client);
  if (!rows.length) {
    log("No bookstores found in the database.");
    return 0;
  }
  if (options.verify) {
    const audit = auditBookstores(rows);
    printReport(log, audit, "Verified hosted bookstores");
    return audit.gaps.length ? 1 : 0;
  }

  let updates = [];
  let review = [];
  let failedRequests = 0;
  if (options.places) {
    const candidates = placesCandidates(rows, { overwrite: options.overwrite });
    const resolved = await resolvePlaces(candidates, { apiKey, fetchImpl });
    updates = resolved.updates;
    review = resolved.review;
    failedRequests = resolved.failedRequests;
  } else {
    const plan = planBackfill(rows, { overwrite: options.overwrite });
    updates = plan.updates;
    review = plan.skipped.filter(item => item.reason !== "missing_coordinates");
  }

  const { applied, failures } = await applySupabaseUpdates(client, updates);
  const updatedRows = applyUpdatesByIndex(rows, applied);
  const audit = auditBookstores(updatedRows);
  log(`Bookstores: ${rows.length}`);
  log(applied.length
    ? `Filled ${applied.length} Google Maps link${applied.length === 1 ? "" : "s"} in Supabase.`
    : "No Google Maps links to fill.");
  printReport(log, audit, "Verification after backfill");
  if (failures.length) {
    log("Updates that failed:");
    for (const failure of failures) log(`- ${failure.id || "(no id)"} ${failure.name || "(no name)"}: ${failure.reason}`);
  }
  if (review.length) {
    log("Needs manual review:");
    for (const item of review) log(`- ${item.id || "(no id)"} ${item.name || "(no name)"}: ${item.reason}`);
  }
  if (options.out) {
    const outDir = path.resolve(options.out);
    await mkdir(outDir, { recursive: true });
    const reportFile = path.join(outDir, "supabase-maps-links-report.json");
    await writeFile(reportFile, JSON.stringify(buildReport({
      input: "supabase",
      mode: options.places ? "places" : "search",
      updates: applied, review, audit,
    }), null, 2) + "\n");
    log(`Wrote ${reportFile}`);
  }
  return audit.gatingGaps.length || failures.length || failedRequests ? 1 : 0;
}

function parseArgs(argv) {
  const options = { input: null, out: null, supabase: false, places: false, overwrite: false, verify: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--input" || arg === "-i") {
      options.input = argv[++index];
      if (!options.input) throw new Error("--input needs a file path.");
    } else if (arg === "--out" || arg === "-o") {
      options.out = argv[++index];
      if (!options.out) throw new Error("--out needs a folder path.");
    } else if (arg === "--supabase") options.supabase = true;
    else if (arg === "--places") options.places = true;
    else if (arg === "--overwrite") options.overwrite = true;
    else if (arg === "--verify") options.verify = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else throw new Error(`Unknown option: ${arg}. Run with --help for usage.`);
  }
  if (!options.help && Boolean(options.input) === options.supabase) {
    throw new Error("Use either --input <file> or --supabase.");
  }
  if (options.verify && options.places) {
    throw new Error("--verify checks stored links only. Run it without --places.");
  }
  return options;
}

function helpText() {
  return [
    "Usage:",
    "  node scripts/backfill-google-maps-links.mjs --input <bookstores.csv|json> [options]",
    "  node scripts/backfill-google-maps-links.mjs --supabase [options]",
    "",
    "Options:",
    "  --input, -i <file>   CSV export or JSON array of bookstores. Columns: id, name,",
    "                       address (or street and unit), city (or city_name and state), latitude",
    "                       (or lat), longitude (or lon), google_maps_url, publication_status",
    "  --supabase           Read and update SUPABASE_URL with SUPABASE_SERVICE_ROLE_KEY",
    "  --places             Resolve the real Google place with GOOGLE_MAPS_API_KEY (Places API New).",
    "                       Without it, build official Google Maps search links from name and address.",
    "                       A search link that would repeat uses the exact coordinates instead.",
    "                       If that link is also taken, the row is listed for manual review",
    "  --overwrite          Replace existing valid links (default: only missing or invalid links are filled)",
    "  --verify             Check stored links and coordinates only. Exit 1 when any row has a gap",
    "  --out, -o <dir>      Folder for the review CSV, SQL file and JSON report (default: next to the input file)",
    "  --help, -h           Show this help",
    "",
    "Rows without coordinates are reported as gaps. Add coordinates in the bookstore editor first.",
    "The SQL file includes only rows with UUID ids; the review CSV lists every row.",
    "The --supabase mode needs a server-only service role key. Never commit it.",
  ].join("\n");
}

export async function main(argv = process.argv.slice(2), { log = console.log, fetchImpl = fetch, env = process.env } = {}) {
  const options = parseArgs(argv);
  if (options.help) {
    log(helpText());
    return 0;
  }
  const apiKey = env.GOOGLE_MAPS_API_KEY;
  if (options.places && !apiKey) throw new Error("Set GOOGLE_MAPS_API_KEY to use --places.");
  return options.supabase
    ? runSupabase(options, { log, fetchImpl, apiKey, env })
    : runOffline(options, { log, fetchImpl, apiKey });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(code => {
    process.exitCode = code;
  }).catch(error => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
