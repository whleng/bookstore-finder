import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  applyUpdatesByIndex,
  auditBookstores,
  buildUpdateSql,
  distanceMeters,
  evaluatePlacesResponse,
  mapsCoordinatesLink,
  mapsSearchLink,
  nameMatches,
  parseCsv,
  planBackfill,
  requestPlacesLink,
  toCsv,
  validCoordinates,
} from "../scripts/lib/google-maps-links.mjs";
import { applySupabaseUpdates } from "../scripts/backfill-google-maps-links.mjs";
import { parseMapsUrl } from "../lib/google-maps.ts";

const scriptPath = fileURLToPath(new URL("../scripts/backfill-google-maps-links.mjs", import.meta.url));

function fakeClient(rows) {
  return {
    from() {
      let values = null;
      const filters = [];
      const builder = {
        update(next) { values = next; return builder; },
        eq(column, value) { filters.push(row => row[column] === value); return builder; },
        is(column, value) { filters.push(row => row[column] === value); return builder; },
        select() {
          const data = [];
          for (const row of rows) {
            if (!filters.every(match => match(row))) continue;
            Object.assign(row, values);
            data.push({ id: row.id });
          }
          return Promise.resolve({ data, error: null });
        },
      };
      return builder;
    },
  };
}

const rows = [
  { id: "a", name: "Good Books", address: "1 Main St", city: "Chicago", latitude: 41.9, longitude: -87.6, google_maps_url: "https://www.google.com/maps/search/?api=1&query=Good+Books", publication_status: "published" },
  { id: "b", name: "No Link Books", address: "2 Main St", city: "Chicago", latitude: 41.91, longitude: -87.61, google_maps_url: "", publication_status: "published" },
  { id: "c", name: "Bad Link Books", address: "3 Main St", city: "Chicago", latitude: 41.92, longitude: -87.62, google_maps_url: "https://example.com/maps", publication_status: "draft" },
  { id: "d", name: "No Pin Books", address: "4 Main St", city: "Chicago", latitude: null, longitude: null, google_maps_url: "", publication_status: "draft" },
  { id: "e", name: "Duplicate Books", address: "5 Main St", city: "Chicago", latitude: 41.93, longitude: -87.63, google_maps_url: "https://www.google.com/maps/search/?api=1&query=Shared+Place", publication_status: "published" },
  { id: "f", name: "Other Duplicate Books", address: "6 Main St", city: "Chicago", latitude: 41.94, longitude: -87.64, google_maps_url: "https://www.google.com/maps/search/?api=1&query=Shared+Place", publication_status: "published" },
];

test("builds an official Google Maps search link from the store name and address", () => {
  const link = mapsSearchLink({
    name: "The Paper Garden", address: "56 Eng Hoon St", city: "Singapore", latitude: 1.2847, longitude: 103.8318,
  });
  assert.equal(link, "https://www.google.com/maps/search/?api=1&query=The+Paper+Garden%2C+56+Eng+Hoon+St%2C+Singapore");
  assert.ok(parseMapsUrl(link));

  const withCityInAddress = mapsSearchLink({
    name: "57th Street Books", address: "1301 E 57th St, Chicago, IL 60637", city: "Chicago",
  });
  assert.equal(new URL(withCityInAddress).searchParams.get("query"), "57th Street Books, 1301 E 57th St, Chicago, IL 60637");

  const coordinatesOnly = mapsSearchLink({ name: "Orbit & Oak", latitude: 40.6892, longitude: -73.9798 });
  assert.equal(new URL(coordinatesOnly).searchParams.get("query"), "40.6892,-73.9798");

  assert.equal(mapsSearchLink({ name: "", latitude: null, longitude: null }), null);
});

test("reads directory-style columns (lat, lon, street, unit, state)", () => {
  const directoryRows = [
    { id: "osm-node-1", name: "Forget-Me-Not Books", street: "517 Gaffney Road", unit: "Suite 2", city: "Fairbanks", state: "AK", postcode: "99701", lat: "64.836731", lon: "-147.716389", google_maps_url: "" },
    { id: "overture-1", name: "Bosco's", city: "Anchorage", state: "AK", lat: 61.19, lon: -149.9, is_indie: "0" },
    { id: "overture-2", name: "State Only Books", state: "AK", lat: 58.3, lon: -134.4 },
    { id: "row-3", name: "No State Books", city: "Anchorage, AK", lat: 61.2, lon: -149.8 },
  ];
  const auditBefore = auditBookstores(directoryRows);
  assert.equal(auditBefore.total, 4);
  assert.equal(auditBefore.counts.missing_link, 4);
  const plan = planBackfill(directoryRows);
  assert.equal(plan.updates.length, 4);
  assert.deepEqual(plan.skipped, []);
  const query = (id) => new URL(plan.updates.find(update => update.id === id).google_maps_url).searchParams.get("query");
  assert.equal(query("osm-node-1"), "Forget-Me-Not Books, 517 Gaffney Road, Suite 2, Fairbanks, AK");
  assert.equal(query("overture-1"), "Bosco's, Anchorage, AK");
  assert.equal(query("overture-2"), "State Only Books, AK");
  assert.equal(query("row-3"), "No State Books, Anchorage, AK");
  const auditAfter = auditBookstores(applyUpdatesByIndex(directoryRows, plan.updates));
  assert.equal(auditAfter.okCount, 4);
});

test("validates coordinates and matches Google place names", () => {
  assert.equal(validCoordinates("1.2847", "103.8318"), true);
  assert.equal(validCoordinates("", "103.8318"), false);
  assert.equal(validCoordinates(null, null), false);
  assert.equal(validCoordinates(91, 0), false);

  assert.equal(nameMatches("The Paper Garden (sample)", "The Paper Garden"), true);
  assert.equal(nameMatches("Orbit & Oak", "Orbit and Oak"), true);
  assert.equal(nameMatches("Strand Book Store", "Strand Bookstore"), true);
  assert.equal(nameMatches("57th Street Books", "Barnes & Noble"), false);
  assert.equal(nameMatches("Books", "Chicago Books"), false);

  const oneDegree = distanceMeters(0, 0, 0.001, 0);
  assert.ok(oneDegree > 110 && oneDegree < 113, `Unexpected distance ${oneDegree}`);
});

test("audits links and flags missing, invalid, duplicate and coordinate gaps", () => {
  const audit = auditBookstores(rows);
  assert.equal(audit.total, 6);
  assert.equal(audit.results[0].ok, true);
  assert.deepEqual(audit.results[1].issues, ["missing_link"]);
  assert.deepEqual(audit.results[2].issues, ["invalid_link"]);
  assert.deepEqual(audit.results[3].issues, ["missing_coordinates", "missing_link"]);
  assert.deepEqual(audit.results[4].issues, ["duplicate_link"]);
  assert.deepEqual(audit.results[5].issues, ["duplicate_link"]);
  assert.equal(audit.counts.missing_link, 2);
  assert.equal(audit.counts.duplicate_link, 2);
  assert.equal(audit.gaps.length, 5);
  assert.equal(audit.okCount, 1);
  // Rows b, e and f are published, so they gate a backfill result.
  assert.deepEqual(audit.gatingGaps.map(({ row }) => row.id), ["b", "e", "f"]);
});

test("plans links only for rows that need one and keeps valid links", () => {
  const plan = planBackfill(rows);
  assert.deepEqual(plan.updates.map(update => update.id), ["b", "c"]);
  assert.equal(plan.updates[0].google_maps_url, "https://www.google.com/maps/search/?api=1&query=No+Link+Books%2C+2+Main+St%2C+Chicago");
  assert.equal(plan.updates[0].previous_link, null);
  assert.equal(plan.updates[1].previous_link, "https://example.com/maps");
  assert.deepEqual(plan.skipped.map(item => [item.id, item.reason]), [["d", "missing_coordinates"]]);

  const overwrite = planBackfill(rows, { overwrite: true });
  assert.deepEqual(overwrite.updates.map(update => update.id), ["a", "b", "c", "e", "f"]);
  assert.equal(overwrite.updates[0].previous_link, rows[0].google_maps_url);
});

test("uses exact-coordinate links when search links would repeat", () => {
  const colliding = [
    { id: "a", name: "Bosco's", address: "", city: "Anchorage, AK", latitude: 61.199917, longitude: -149.906404, google_maps_url: "", publication_status: "published" },
    { id: "b", name: "Bosco's", address: "", city: "Anchorage, AK", latitude: 61.142136, longitude: -149.867288, google_maps_url: "", publication_status: "published" },
    { id: "c", name: "Unique Books", address: "", city: "Juneau, AK", latitude: 58.3, longitude: -134.4, google_maps_url: "", publication_status: "published" },
    { id: "d", name: "Kept Books", address: "", city: "Anchorage, AK", latitude: 61.1, longitude: -149.8, google_maps_url: "https://www.google.com/maps/search/?api=1&query=Kept+Books%2C+Anchorage%2C+AK", publication_status: "published" },
    { id: "e", name: "Kept Books", address: "", city: "Anchorage, AK", latitude: 61.2, longitude: -149.9, google_maps_url: "", publication_status: "published" },
  ];
  assert.equal(mapsCoordinatesLink(61.199917, -149.906404), "https://www.google.com/maps/search/?api=1&query=61.199917%2C-149.906404");
  assert.equal(mapsCoordinatesLink(null, -149.9), null);

  const plan = planBackfill(colliding);
  assert.deepEqual(plan.updates.map(update => update.id), ["a", "b", "c", "e"]);
  assert.deepEqual(plan.skipped, []);
  const query = (id) => new URL(plan.updates.find(update => update.id === id).google_maps_url).searchParams.get("query");
  assert.equal(query("a"), "61.199917,-149.906404");
  assert.equal(query("b"), "61.142136,-149.867288");
  assert.equal(query("c"), "Unique Books, Juneau, AK");
  // Row d keeps its existing link, so the new row with the same search text uses its pin.
  assert.equal(query("e"), "61.2,-149.9");
  assert.ok(plan.updates.every(update => parseMapsUrl(update.google_maps_url)));
  const audit = auditBookstores(applyUpdatesByIndex(colliding, plan.updates));
  assert.equal(audit.okCount, 5);
  assert.equal(audit.gaps.length, 0);

  // Two rows with the same name, city and exact pin cannot get unique links.
  const samePin = planBackfill([
    { id: "1", name: "Twin Books", city: "Chicago", latitude: 41.9, longitude: -87.6, google_maps_url: "", publication_status: "published" },
    { id: "2", name: "Twin Books", city: "Chicago", latitude: 41.9, longitude: -87.6, google_maps_url: "", publication_status: "published" },
  ]);
  assert.deepEqual(samePin.updates.map(update => update.id), ["1"]);
  assert.deepEqual(samePin.skipped.map(item => [item.id, item.reason]), [["2", "duplicate_link"]]);
});

test("accepts a Google place only when the name matches and it is near the saved pin", () => {
  const pin = { name: "The Paper Garden", latitude: 1.2847, longitude: 103.8318 };
  const place = {
    displayName: { text: "The Paper Garden" },
    location: { latitude: 1.2848, longitude: 103.8319 },
    googleMapsUri: "https://maps.google.com/?cid=123",
  };
  const accepted = evaluatePlacesResponse(pin, [place]);
  assert.equal(accepted.status, "resolved");
  assert.equal(accepted.link, "https://maps.google.com/?cid=123");
  assert.ok(accepted.distanceMeters <= 300);
  assert.ok(parseMapsUrl(accepted.link));

  const far = evaluatePlacesResponse(pin, [{ ...place, location: { latitude: 1.3, longitude: 103.85 } }]);
  assert.equal(far.status, "mismatch");
  assert.match(far.reason, /m from the saved coordinates/);

  const wrongName = evaluatePlacesResponse(pin, [{ ...place, displayName: { text: "Another Shop" } }]);
  assert.equal(wrongName.status, "mismatch");

  assert.equal(evaluatePlacesResponse(pin, []).status, "not_found");
  assert.equal(evaluatePlacesResponse(pin, [{ ...place, googleMapsUri: "https://example.com/place" }]).status, "not_found");
});

test("requests Google Places with a server-side key, field mask and location bias", async () => {
  let captured;
  const result = await requestPlacesLink({
    name: "The Paper Garden", address: "56 Eng Hoon St", city: "Singapore", latitude: 1.2847, longitude: 103.8318,
  }, {
    apiKey: "test-key",
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return new Response(JSON.stringify({ places: [{
        displayName: { text: "The Paper Garden" },
        location: { latitude: 1.2848, longitude: 103.8319 },
        googleMapsUri: "https://maps.google.com/?cid=42",
      }] }), { status: 200, headers: { "content-type": "application/json" } });
    },
  });
  assert.equal(result.status, "resolved");
  assert.equal(captured.url, "https://places.googleapis.com/v1/places:searchText");
  assert.equal(captured.init.method, "POST");
  assert.equal(captured.init.headers["X-Goog-Api-Key"], "test-key");
  assert.match(captured.init.headers["X-Goog-FieldMask"], /places\.googleMapsUri/);
  const body = JSON.parse(captured.init.body);
  assert.equal(body.textQuery, "The Paper Garden, 56 Eng Hoon St, Singapore");
  assert.equal(body.locationBias.circle.center.latitude, 1.2847);
  assert.equal(body.locationBias.circle.radius, 1000);
});

test("reads and writes quoted CSV", () => {
  const csv = 'id,name,address,city,latitude,longitude,google_maps_url,publication_status\r\n'
    + '1,"The Paper Garden, Books","56 ""Hoon"" St",Singapore,1.28,103.83,,published\r\n'
    + "2,Orbit & Oak,,,40.6,-73.9,,draft\r\n";
  const parsed = parseCsv(csv);
  assert.deepEqual(parsed.headers, ["id", "name", "address", "city", "latitude", "longitude", "google_maps_url", "publication_status"]);
  assert.equal(parsed.records.length, 2);
  assert.equal(parsed.records[0].name, "The Paper Garden, Books");
  assert.equal(parsed.records[0].address, '56 "Hoon" St');
  assert.deepEqual(parseCsv(toCsv(parsed.headers, parsed.records)).records, parsed.records);
});

test("builds compare-and-set SQL updates with escaped values", () => {
  const sql = buildUpdateSql([
    { index: 1, id: "11111111-1111-4111-8111-111111111111", previous_link: null, google_maps_url: "https://www.google.com/maps/search/?api=1&query=O'Brien%2C+1+Main+St" },
    { index: 2, id: "22222222-2222-4222-8222-222222222222", previous_link: "https://example.com/bad'link", google_maps_url: "https://www.google.com/maps/search/?api=1&query=Good" },
    { index: 3, id: "not-a-uuid", previous_link: null, google_maps_url: "https://www.google.com/maps/search/?api=1&query=Skip" },
  ]);
  assert.ok(sql.includes("update public.bookstores set google_maps_url = 'https://www.google.com/maps/search/?api=1&query=O''Brien%2C+1+Main+St' where id = '11111111-1111-4111-8111-111111111111' and coalesce(google_maps_url, '') = '';"));
  assert.ok(sql.includes("where id = '22222222-2222-4222-8222-222222222222' and google_maps_url = 'https://example.com/bad''link';"));
  assert.ok(!sql.includes("Skip"));
});

test("backfills an export, writes review CSV, SQL and report, and verifies gaps", async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), "bookloop-maps-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const input = path.join(dir, "bookstores.csv");
  await writeFile(input, [
    "id,name,address,city,latitude,longitude,google_maps_url,publication_status",
    "11111111-1111-4111-8111-111111111111,The Paper Garden,56 Eng Hoon St,Singapore,1.2847,103.8318,,published",
    "22222222-2222-4222-8222-222222222222,Orbit & Oak,12 Main St,Chicago,41.9,-87.6,https://www.google.com/maps/place/Orbit/data=!3d41.9!4d-87.6,published",
    "33333333-3333-4333-8333-333333333333,No Pin Shop,1 Road,Chicago,,,,draft",
  ].join("\n") + "\n");

  const stdout = execFileSync(process.execPath, [scriptPath, "--input", input, "--out", dir], { encoding: "utf8" });
  assert.match(stdout, /Filled 1 Google Maps link/);
  assert.match(stdout, /Verified Google Maps links with coordinates: 2 of 3/);

  const review = parseCsv(await readFile(path.join(dir, "bookstores.with-maps-links.csv"), "utf8"));
  const garden = review.records.find(record => record.name === "The Paper Garden");
  assert.equal(garden.google_maps_url, "https://www.google.com/maps/search/?api=1&query=The+Paper+Garden%2C+56+Eng+Hoon+St%2C+Singapore");
  assert.equal(garden.maps_link_status, "ok");
  assert.equal(review.records.find(record => record.name === "Orbit & Oak").google_maps_url,
    "https://www.google.com/maps/place/Orbit/data=!3d41.9!4d-87.6");
  assert.equal(review.records.find(record => record.name === "No Pin Shop").maps_link_status, "missing_coordinates; missing_link");

  const sql = await readFile(path.join(dir, "bookstores.maps-links.sql"), "utf8");
  assert.ok(sql.includes("update public.bookstores set google_maps_url = 'https://www.google.com/maps/search/?api=1&query=The+Paper+Garden%2C+56+Eng+Hoon+St%2C+Singapore' where id = '11111111-1111-4111-8111-111111111111' and coalesce(google_maps_url, '') = '';"));
  assert.ok(!sql.includes("22222222-2222"));

  const report = JSON.parse(await readFile(path.join(dir, "bookstores.maps-links-report.json"), "utf8"));
  assert.equal(report.summary.total, 3);
  assert.equal(report.summary.plannedUpdates, 1);
  assert.equal(report.summary.verified, 2);
  assert.equal(report.summary.publishedGaps, 0);
  assert.equal(report.gaps[0].issues.join(","), "missing_coordinates,missing_link");

  // The draft row without coordinates is a gap for --verify but does not fail the backfill.
  const verify = spawnSync(process.execPath, [scriptPath, "--input", path.join(dir, "bookstores.with-maps-links.csv"), "--verify"], { encoding: "utf8" });
  assert.equal(verify.status, 1);
  assert.match(verify.stdout, /Verified Google Maps links with coordinates: 2 of 3/);

  const okInput = path.join(dir, "ready.csv");
  await writeFile(okInput, [
    "id,name,address,city,latitude,longitude,google_maps_url,publication_status",
    "11111111-1111-4111-8111-111111111111,The Paper Garden,56 Eng Hoon St,Singapore,1.2847,103.8318,https://www.google.com/maps/search/?api=1&query=The+Paper+Garden,published",
  ].join("\n") + "\n");
  const ready = spawnSync(process.execPath, [scriptPath, "--input", okInput, "--verify"], { encoding: "utf8" });
  assert.equal(ready.status, 0);
  assert.match(ready.stdout, /Verified Google Maps links with coordinates: 1 of 1/);
});

test("updates Supabase rows that have a NULL or empty string link and guards concurrent edits", async () => {
  const first = "11111111-1111-4111-8111-111111111111";
  const second = "22222222-2222-4222-8222-222222222222";
  const third = "33333333-3333-4333-8333-333333333333";
  const rows = [
    { id: first, google_maps_url: null },
    { id: second, google_maps_url: "" },
    { id: third, google_maps_url: "https://example.com/old" },
  ];
  const updates = [
    { index: 0, id: first, name: "First", previous_link: null, google_maps_url: "https://maps.google.com/?cid=1" },
    { index: 1, id: second, name: "Second", previous_link: null, google_maps_url: "https://maps.google.com/?cid=2" },
    { index: 2, id: third, name: "Third", previous_link: "https://example.com/old", google_maps_url: "https://maps.google.com/?cid=3" },
  ];
  const result = await applySupabaseUpdates(fakeClient(rows), updates);
  assert.equal(result.failures.length, 0);
  assert.deepEqual(result.applied.map(update => update.id), [first, second, third]);
  assert.equal(rows[0].google_maps_url, "https://maps.google.com/?cid=1");
  assert.equal(rows[1].google_maps_url, "https://maps.google.com/?cid=2");
  assert.equal(rows[2].google_maps_url, "https://maps.google.com/?cid=3");

  const locked = await applySupabaseUpdates(fakeClient([{ id: first, google_maps_url: "https://example.com/edited" }]), [
    { index: 0, id: first, name: "First", previous_link: null, google_maps_url: "https://maps.google.com/?cid=1" },
  ]);
  assert.equal(locked.applied.length, 0);
  assert.match(locked.failures[0].reason, /changed during the backfill/);
});
