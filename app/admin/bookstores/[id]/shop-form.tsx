"use client";

import { BookloopButton } from "@/app/components/bookloop-action";
import { useMemo, useState, useTransition } from "react";
import BookMap from "@/app/components/leaflet-map";
import { importGoogleMapsLink } from "@/app/admin/actions";
import { mapsLinkLimit, type MapsImportResult } from "@/lib/google-maps";
import { operatingStatuses } from "@/lib/admin-fields";
import type { City, Shop, Tag } from "@/lib/models";

type EditableShop = Shop & { published_at: string | null };
function lines(values: Record<string, string> | null | undefined) {
  return Object.entries(values ?? {}).map(([key, value]) => `${key} = ${value}`).join("\n");
}
export default function ShopForm({ action, cities, tags, shop }: {
  action: (form: FormData) => Promise<void>;
  cities: City[];
  tags: Tag[];
  shop?: EditableShop;
}) {
  const [lat, setLat] = useState(String(shop?.latitude ?? ""));
  const [lng, setLng] = useState(String(shop?.longitude ?? ""));
  const [mapsInput, setMapsInput] = useState("");
  const [mapsLink, setMapsLink] = useState(shop?.google_maps_url ?? "");
  const [mapsResult, setMapsResult] = useState<MapsImportResult | null>(null);
  const [resolving, startResolve] = useTransition();
  function resolveLink() {
    setMapsResult(null);
    startResolve(async () => {
      try {
        setMapsResult(await importGoogleMapsLink(mapsInput));
      } catch {
        setMapsResult({ error: "Could not check the link. Try again or enter coordinates manually." });
      }
    });
  }
  const points = useMemo(() => lat && lng && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng))
    && Math.abs(Number(lat)) <= 90 && Math.abs(Number(lng)) <= 180 ? [
      { id: "draft", name: "Bookstore location", lat: Number(lat), lng: Number(lng) },
    ] : [], [lat, lng]);
  const selectedTags = new Set(shop?.bookstore_tags.flatMap(({ tag }) => tag ? [tag.id] : []));
  return <form className="bl-panel bl-form" action={action}>
    <div className="bl-form-row">
      <label className="bl-field">Name<input name="name" defaultValue={shop?.name} maxLength={150} required /></label>
      <label className="bl-field">City
        <select name="city_id" defaultValue={shop?.city_id ?? cities[0]?.id} disabled={!!shop?.published_at} required>
          {cities.map(city => <option key={city.id} value={city.id}>{city.name}</option>)}
        </select>
        {shop?.published_at && <input type="hidden" name="city_id" value={shop.city_id} />}
      </label>
    </div>
    <div className="bl-form-row">
      <label className="bl-field">Slug (optional)
        <input name="slug" defaultValue={shop?.slug} readOnly={!!shop?.published_at}
          maxLength={120} placeholder="Generated from the name if left blank" />
      </label>
      <label className="bl-field">Operating status
        <select name="operating_status" defaultValue={shop?.operating_status ?? "open"}>
          {operatingStatuses.map(status => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
        </select>
      </label>
    </div>
    <div className="bl-form-row">
      <label className="bl-field">Address<input name="address" defaultValue={shop?.address ?? ""} maxLength={400} /></label>
      <label className="bl-field">Neighborhood<input name="neighborhood" defaultValue={shop?.neighborhood ?? ""} maxLength={150} /></label>
    </div>
    <fieldset>
      <legend>Import location from Google Maps</legend>
      <label className="bl-field">Google Maps link
        <input value={mapsInput} placeholder="https://maps.app.goo.gl/…" maxLength={mapsLinkLimit}
          inputMode="url" disabled={resolving} onChange={event => {
            setMapsInput(event.target.value);
            setMapsResult(null);
          }} />
      </label>
      <div className="bl-actions">
        <BookloopButton type="button" onClick={resolveLink} disabled={resolving || !mapsInput.trim()}>
          {resolving ? "Looking up coordinates…" : "Look up coordinates"}
        </BookloopButton>
      </div>
      <div role="status">
        {mapsResult && ("error" in mapsResult ? <p>{mapsResult.error} Your current location hasn’t changed.</p> : <>
          <p>Found latitude {mapsResult.latitude}, longitude {mapsResult.longitude}. Check that this is the correct branch.</p>
          <BookloopButton type="button" onClick={() => {
            setLat(String(mapsResult.latitude));
            setLng(String(mapsResult.longitude));
            setMapsLink(mapsResult.link);
            setMapsInput("");
            setMapsResult(null);
          }}>Use these coordinates</BookloopButton>
        </>)}
      </div>
      <input type="hidden" name="google_maps_url" value={mapsLink} />
      {mapsLink && <p className="bl-actions">
        <a href={mapsLink} target="_blank" rel="noreferrer">Open linked place in Google Maps</a>
        <BookloopButton type="button" onClick={() => setMapsLink("")}>Remove Maps link</BookloopButton>
      </p>}
    </fieldset>
    <div className="bl-form-row">
      <label className="bl-field">Latitude<input name="latitude" type="number" step="any" min={-90} max={90}
        value={lat} onChange={event => setLat(event.target.value)} /></label>
      <label className="bl-field">Longitude<input name="longitude" type="number" step="any" min={-180} max={180}
        value={lng} onChange={event => setLng(event.target.value)} /></label>
    </div>
    <p>Click the map or drag the shop pin to adjust the location.</p>
    <BookMap points={points} picker onPick={(latitude, longitude) => {
      setLat(latitude.toFixed(6)); setLng(longitude.toFixed(6));
    }} />
    <label className="bl-field">Description<textarea name="description" defaultValue={shop?.description ?? ""} rows={5} maxLength={12000} /></label>
    <label className="bl-field">Website<input name="website_url" type="url" defaultValue={shop?.website_url ?? ""} maxLength={500} /></label>
    <div className="bl-form-row">
      <label className="bl-field">Opening hours
        <textarea name="opening_hours" rows={4} maxLength={3000}
          placeholder="Tuesday = 10 AM – 7 PM" defaultValue={lines(shop?.opening_hours)} />
      </label>
      <label className="bl-field">Social links
        <textarea name="social_links" rows={4} maxLength={3000}
          placeholder="Instagram = https://…" defaultValue={lines(shop?.social_links)} />
      </label>
    </div>
    <div className="bl-form-row">
      <label className="bl-field">Verification source
        <input name="public_source_url" type="url" defaultValue={shop?.public_source_url ?? ""} maxLength={500} />
      </label>
      <label className="bl-field">Last verified date
        <input name="last_verified_at" type="date" defaultValue={shop?.last_verified_at?.slice(0, 10) ?? ""} />
      </label>
    </div>
    {tags.length > 0 && <fieldset><legend>Vibe tags</legend><div className="bl-checks">
      {tags.map(tag => <label key={tag.id}>
        <input type="checkbox" name="tags" value={tag.id} defaultChecked={selectedTags.has(tag.id)} />
        {tag.emoji ? ` ${tag.emoji} ` : " "}{tag.label}
      </label>)}
    </div></fieldset>}
    <div className="bl-actions"><BookloopButton type="submit">{shop ? "Save changes" : "Create draft"}</BookloopButton></div>
  </form>;
}
