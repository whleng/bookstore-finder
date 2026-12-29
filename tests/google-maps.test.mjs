import assert from "node:assert/strict";
import test from "node:test";
import { googleDirectionsLink, resolveMapsLink } from "../lib/google-maps.ts";

const place = "https://www.google.com/maps/place/Branch/@1,2,15z/data=!4m6!3m5!1s0x1:0x2!8m2!3d1.291!4d103.851!16sfixture";

test("uses the branch pin rather than its viewport center", async () => {
  assert.deepEqual(await resolveMapsLink(place), { latitude: 1.291, longitude: 103.851, link: place });
  assert.deepEqual(await resolveMapsLink("https://www.google.com/maps/search/?api=1&query=-3%2C0"), {
    latitude: -3, longitude: 0, link: "https://www.google.com/maps/search/?api=1&query=-3%2C0",
  });
});

test("expands modern and legacy share links without fetching the place page", async () => {
  for (const short of ["https://maps.app.goo.gl/example", "https://goo.gl/maps/example"]) {
    const visited = [];
    const result = await resolveMapsLink(short, async (url, options) => {
      visited.push(String(url));
      assert.equal(options?.redirect, "manual");
      return Response.redirect(place);
    });
    assert.deepEqual(visited, [short]);
    assert.deepEqual(result, { latitude: 1.291, longitude: 103.851, link: place });
  }
});

test("does not make a request to a disallowed redirect destination", async () => {
  let requestCount = 0;
  const result = await resolveMapsLink("https://maps.app.goo.gl/example", async () => {
    requestCount++;
    return Response.redirect("https://example.com/maps/place/Branch");
  });
  assert.equal(requestCount, 1);
  assert.match("error" in result ? result.error : "", /Could not open/);
});

test("explains invalid, viewport-only, unresolved and ambiguous links", async () => {
  for (const [input, message] of [
    ["https://www.google.com.example.com/maps/place/Branch", /valid HTTPS/],
    ["https://www.google.com/maps/place/Branch/@1,2,15z", /exact pin/],
    ["https://www.google.com/maps/place/Branch/data=!3d91!4d103", /exact pin/],
    [place + "!3d2!4d104", /more than one/],
  ]) {
    const result = await resolveMapsLink(input);
    assert.match("error" in result ? result.error : "", message);
  }
  const result = await resolveMapsLink("https://maps.app.goo.gl/expired", async () => new Response(null, { status: 404 }));
  assert.match("error" in result ? result.error : "", /Could not open/);
});

test("retains a directions link and otherwise uses the confirmed coordinates", () => {
  const directions = "https://www.google.com/maps/dir/?api=1&destination=1.291%2C103.851";
  assert.equal(googleDirectionsLink(directions, 1.291, 103.851), directions);
  assert.equal(googleDirectionsLink(place, 1.291, 103.851), directions);
  assert.equal(googleDirectionsLink(null, 1.291, 103.851), directions);
  assert.equal(googleDirectionsLink(null, null, null), undefined);
});
