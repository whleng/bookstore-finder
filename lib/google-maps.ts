export const mapsLinkLimit = 4096;

export function isShortMapsUrl(url: URL) {
  return (url.hostname === "maps.app.goo.gl" && /^\/[\w-]+\/?$/.test(url.pathname))
    || (url.hostname === "goo.gl" && /^\/maps\/[\w-]+\/?$/.test(url.pathname));
}

export function parseMapsUrl(input: string): URL | null {
  if (input.length > mapsLinkLimit) return null;
  try {
    const url = new URL(input);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return null;
    const google = /^(?:(?:www|maps)\.)?google\.(?:com|sg|com\.sg|co\.uk|ca|com\.au|co\.in|co\.jp|de|fr)$/.test(url.hostname);
    if (isShortMapsUrl(url) || (google && (/^\/maps(?:\/|$)/.test(url.pathname)
      || (url.hostname.startsWith("maps.") && url.pathname === "/")))) {
      return url.href.length <= mapsLinkLimit ? url : null;
    }
  } catch {
    // Invalid absolute URL.
  }
  return null;
}

type Coordinates = { latitude: number; longitude: number };
const decimal = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)";
const pair = new RegExp(`^\\s*(${decimal})\\s*,\\s*(${decimal})\\s*$`);

function placeCoordinates(url: URL): Coordinates[] {
  const points = new Map<string, Coordinates>();
  const add = (lat: string, lng: string) => {
    const latitude = Number(lat);
    const longitude = Number(lng);
    if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180) {
      points.set(`${latitude},${longitude}`, { latitude, longitude });
    }
  };
  const addPair = (value: string) => {
    const match = pair.exec(value);
    if (match) add(match[1], match[2]);
  };

  if (url.pathname.startsWith("/maps/place/")) {
    // Shared place URLs encode the actual pin in the data segment. The @lat,lng
    // segment is the viewport, which can be far away from the pin.
    const data = url.pathname.split("/").find(part => part.startsWith("data="));
    const decoded = data ? decodeURIComponent(data) : "";
    for (const match of decoded.matchAll(new RegExp(`!3d(${decimal})!4d(${decimal})(?=!|$)`, "g"))) {
      add(match[1], match[2]);
    }
    const place = url.pathname.split("/")[3];
    if (place) addPair(decodeURIComponent(place));
  } else if (/^\/maps\/dir\/?$/.test(url.pathname)) {
    for (const destination of url.searchParams.getAll("destination")) addPair(destination);
  } else if (/^(?:\/maps(?:\/search)?)?\/?$/.test(url.pathname)) {
    for (const key of ["q", "query"]) {
      for (const query of url.searchParams.getAll(key)) addPair(query);
    }
  }
  return [...points.values()];
}

export type MapsImportResult = { error: string } | (Coordinates & { link: string });

export async function resolveMapsLink(input: string, fetchRedirect = fetch): Promise<MapsImportResult> {
  let url = parseMapsUrl(input.trim());
  if (!url) return { error: "Enter a valid HTTPS Google Maps link." };
  const signal = AbortSignal.timeout(5_000);
  try {
    // Only request allowlisted short-link URLs. Never automatically follow a
    // redirect or load an arbitrary destination page from the server.
    for (let hop = 0; isShortMapsUrl(url); hop++) {
      if (hop === 4) throw new Error("Too many redirects");
      const response = await fetchRedirect(url, { redirect: "manual", cache: "no-store", signal });
      const location = response.headers.get("location");
      await response.body?.cancel();
      if (![301, 302, 303, 307, 308].includes(response.status) || !location) throw new Error("No redirect");
      const next = parseMapsUrl(new URL(location, url).href);
      if (!next) throw new Error("Not a Google Maps redirect");
      url = next;
    }
  } catch {
    return { error: "Could not open this Google Maps share link. Try the full place link, or enter coordinates manually." };
  }
  let points: Coordinates[];
  try {
    points = placeCoordinates(url);
  } catch {
    return { error: "This Google Maps link is malformed. Try copying it again, or enter coordinates manually." };
  }
  if (points.length > 1) {
    return { error: "This link contains more than one possible location. Copy the link for a single branch, or enter coordinates manually." };
  }
  if (!points.length) {
    return { error: "This link does not identify an exact pin. Copy the link for the bookstore’s place pin, or enter coordinates manually." };
  }
  return { ...points[0], link: url.href };
}

export function googleDirectionsLink(link: string | null, latitude: number | null, longitude: number | null) {
  const saved = link ? parseMapsUrl(link) : null;
  const destination = saved?.searchParams.get("destination")?.trim();
  if (saved && /^\/maps\/dir\/?$/.test(saved.pathname) && saved.searchParams.get("api") === "1" && destination) {
    const pin = pair.exec(destination);
    if (!pin || (Number(pin[1]) === latitude && Number(pin[2]) === longitude)) return saved.href;
  }
  if (latitude === null || longitude === null) return undefined;
  const directions = new URL("https://www.google.com/maps/dir/");
  directions.searchParams.set("api", "1");
  directions.searchParams.set("destination", `${latitude},${longitude}`);
  return directions.href;
}
