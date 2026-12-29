"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { categories, categoryIds, categoryNames, cities, cityIds } from "./directory-data";
import type { Category, CityId, CityShop } from "./directory-data";
import DirectoryMap, { tagsFor } from "./directory-map";

type Selections = Record<Category, string[]>;
const noSelections: Selections = { selection: [], atmosphere: [], experience: [], practical: [] };
const noShops: CityShop[] = [];

function initialSelections(tags: string[]): Selections {
  return Object.fromEntries(categoryIds.map(category => [
    category, tags.filter(tag => categories[category].some(item => item.id === tag)),
  ])) as Selections;
}

export default function Directory({
  initialCity, initialSearch, initialTags, children,
}: { initialCity: CityId | null; initialSearch: string; initialTags: string[]; children: ReactNode }) {
  const [city, setCity] = useState(initialCity);
  const [requestId, setRequestId] = useState(0);
  const [query, setQuery] = useState(initialCity ? initialSearch : "");
  const [selected, setSelected] = useState(() => initialCity ? initialSelections(initialTags) : noSelections);
  const [activeCategory, setActiveCategory] = useState<Category>("selection");
  const [shops, setShops] = useState<CityShop[]>(noShops);
  const [loading, setLoading] = useState(Boolean(initialCity));
  const [loadError, setLoadError] = useState(false);
  const [activeShop, setActiveShop] = useState<string | null>(null);
  const [focusRequest, setFocusRequest] = useState<{ id: string } | null>(null);
  const [mapUnavailable, setMapUnavailable] = useState(false);
  const explorer = useRef<HTMLElement>(null);
  const citySection = useRef<HTMLElement>(null);
  const tabs = useRef<Partial<Record<Category, HTMLButtonElement | null>>>({});
  const scrollNext = useRef(false);

  useEffect(() => {
    if (!city) return;
    const chosenCity = city;
    const request = new AbortController();

    async function load() {
      try {
        const response = await fetch(`/api/bookstores?city=${encodeURIComponent(chosenCity)}`, { signal: request.signal });
        if (!response.ok) throw new Error("Directory unavailable");
        const results: CityShop[] = await response.json();
        if (!request.signal.aborted) setShops(results);
      } catch {
        if (!request.signal.aborted) setLoadError(true);
      } finally {
        if (!request.signal.aborted) setLoading(false);
      }
    }

    void load();
    return () => request.abort();
  }, [city, requestId]);

  useEffect(() => {
    if (!scrollNext.current) return;
    scrollNext.current = false;
    explorer.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [city, requestId]);

  useEffect(() => {
    const url = new URL(window.location.href);
    for (const key of ["city", "q", "tag"]) url.searchParams.delete(key);
    if (city) {
      url.searchParams.set("city", city);
      if (query.trim()) url.searchParams.set("q", query.trim());
      for (const category of categoryIds) {
        for (const tag of selected[category]) url.searchParams.append("tag", tag);
      }
    }
    if (url.href !== window.location.href) window.history.replaceState(null, "", url);
  }, [city, query, selected]);

  const matchingShops = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    return shops.filter(shop => {
      if (shop.city !== city) return false;
      if (normalized && !`${shop.name} ${shop.address} ${shop.neighborhood}`.toLocaleLowerCase().includes(normalized)) return false;
      return categoryIds.every(category => !selected[category].length ||
        selected[category].some(tag => shop.tags[category]?.includes(tag)));
    });
  }, [city, query, selected, shops]);

  const liveListings = shops.some(shop => !shop.sample);
  const sample = !liveListings && shops.length > 0;
  const hasFilters = Boolean(query.trim()) || categoryIds.some(category => selected[category].length);
  const filtered = categoryIds.flatMap(category => selected[category].flatMap(id => {
    const tag = categories[category].find(item => item.id === id);
    return tag ? [{ category, tag }] : [];
  }));

  const count = !city ? "Choose a city to get started" : loading ? "Finding sample bookshops…" : loadError ? "" : !sample
    ? `${matchingShops.length}${hasFilters ? ` of ${shops.length}` : ""} bookshops`
    : hasFilters ? `${matchingShops.length} of ${shops.length} sample bookshops` : `${shops.length} sample bookshops to explore`;
  const status = loadError ? "Couldn’t load bookshops. Select the city again to retry." : loading || !city ? ""
    : sample ? (matchingShops.length ? "Demo matches only — sample shops and vibe tags aren’t real listings."
      : "No sample shops match those vibes. Try another combo or clear your filters.")
    : matchingShops.length ? "" : "No bookshops match. Try another combo or clear your filters.";

  const markMapUnavailable = useCallback(() => setMapUnavailable(true), []);

  function resetFocus() {
    setActiveShop(null);
    setFocusRequest(null);
  }

  function clearFilters() {
    setSelected(noSelections);
    setQuery("");
    resetFocus();
  }

  function chooseCity(id: CityId) {
    scrollNext.current = true;
    setShops(noShops);
    setLoadError(false);
    setLoading(true);
    setCity(id);
    setRequestId(previous => previous + 1);
    setActiveCategory("selection");
    clearFilters();
  }

  function changeCity() {
    setCity(null);
    setShops(noShops);
    setLoadError(false);
    setLoading(false);
    setMapUnavailable(false);
    clearFilters();
    citySection.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function toggleTag(category: Category, tag: string) {
    setSelected(previous => ({
      ...previous,
      [category]: previous[category].includes(tag)
        ? previous[category].filter(id => id !== tag)
        : [...previous[category], tag],
    }));
    resetFocus();
  }

  function onCategoryKey(event: KeyboardEvent, index: number) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? 0 : event.key === "End" ? categoryIds.length - 1
      : (index + (event.key === "ArrowRight" ? 1 : -1) + categoryIds.length) % categoryIds.length;
    const category = categoryIds[next];
    tabs.current[category]?.focus();
    setActiveCategory(category);
  }

  function focusShop(shop: CityShop) {
    if (mapUnavailable || shop.location.some(value => value === null)) {
      window.location.assign(shop.href);
      return;
    }
    setActiveShop(shop.id);
    setFocusRequest({ id: shop.id });
  }

  return <>
    <aside className="prototype-banner" aria-label="Prototype data notice">
      <span className="prototype-badge">Prototype</span>
      <span>{liveListings ? "Listings marked as samples and the prototype events are fictional."
        : "Sample bookstores and events are fictional examples for trying the filters."}</span>
    </aside>

    {children}

    <section className="city-section" id="cities" aria-labelledby="city-heading" ref={citySection}>
      <div className="section-heading">
        <div>
          <p className="eyebrow">Pick a place to start</p>
          <h2 id="city-heading">Choose a city.</h2>
        </div>
        <p className="city-hint">Three cities, lots to discover <span aria-hidden="true">↘</span></p>
      </div>
      <div className="city-list" role="group" aria-label="Pilot cities">
        {cityIds.map(id => <button key={id} className="city-card" type="button" data-city={id} aria-pressed={city === id} onClick={() => chooseCity(id)}>
          <span className="city-card-top"><span className="city-index">{cities[id].code}</span></span>
          <span className="city-card-bottom"><span><span className="city-name">{cities[id].name}</span><span className="city-caption">{cities[id].caption}</span></span></span>
        </button>)}
      </div>
    </section>

    <section className="explorer" id="explorer" aria-labelledby="explorer-title" hidden={!city} ref={explorer}>
      <div className="explorer-heading">
        <div>
          <p className="eyebrow">A shop for your mood</p>
          <h2 id="explorer-title">{city ? `Bookshops in ${cities[city].name}` : "Bookshops to browse"}</h2>
        </div>
        <button className="change-city" type="button" id="change-city" onClick={changeCity}>← Change city</button>
      </div>
      <section className="vibe-finder" aria-labelledby="vibe-heading">
        <div className="vibe-heading-row">
          <div>
            <p className="eyebrow">Your kind of bookshop</p>
            <h3 id="vibe-heading">Pick your bookshop vibe.</h3>
          </div>
          <button className="clear-filters" type="button" id="clear-filters" onClick={clearFilters}>Clear all</button>
        </div>
        <div className="vibe-tabs" role="tablist" aria-label="Bookshop vibe categories">
          {categoryIds.map((category, index) => <button key={category} className="vibe-tab" id={`tab-${category}`} type="button"
            role="tab" aria-selected={activeCategory === category} aria-controls="vibe-options"
            data-category={category} tabIndex={activeCategory === category ? 0 : -1}
            ref={node => { tabs.current[category] = node; }}
            onClick={() => setActiveCategory(category)} onKeyDown={event => onCategoryKey(event, index)}>
            {categoryNames[category]}
          </button>)}
        </div>
        <div className="vibe-options" id="vibe-options" role="tabpanel" aria-labelledby={`tab-${activeCategory}`}>
          {categories[activeCategory].map(tag => {
            const pressed = selected[activeCategory].includes(tag.id);
            return <button key={tag.id} className="vibe-chip" type="button" data-tag={tag.id} aria-pressed={pressed}
              onClick={() => toggleTag(activeCategory, tag.id)}>
              <span aria-hidden="true">{tag.emoji}</span> {tag.label}<span className="chip-check" aria-hidden="true">{pressed ? "✓" : "+"}</span>
            </button>;
          })}
        </div>
        <div className="selected-vibes" id="selected-vibes" aria-label="Selected vibes">
          {filtered.length ? filtered.map(({ category, tag }) => <button key={`${category}:${tag.id}`} className="selected-chip" type="button"
            aria-label={`Remove ${tag.label} filter`} onClick={() => toggleTag(category, tag.id)}>
            {tag.emoji} {tag.label} <span aria-hidden="true">×</span>
          </button>) : <span className="selected-prompt">Your picks will show up here</span>}
        </div>
        <p className="filter-hint">Pick a few: match any vibe in a category, and we’ll match every category you choose.</p>
      </section>
      <div className="explorer-layout">
        <aside className="results-panel" aria-label="Bookstore results">
          <div className="results-topline">
            <p id="results-count" aria-live="polite">{count}</p>
            <label className="search-box">
              <span className="visually-hidden">Search bookstores</span>
              <span aria-hidden="true">⌕</span>
              <input id="search" type="search" placeholder="Try a shop name or neighborhood" autoComplete="off" disabled={!city}
                value={query} onChange={event => { setQuery(event.target.value); resetFocus(); }} />
            </label>
          </div>
          <div id="status" className="status-message" role="status" aria-live="polite">{status}</div>
          <ol className="store-list" id="store-list">
            {matchingShops.map(shop => <li key={shop.id} className="store-item">
              <button className="store-button" type="button" data-store-id={shop.id}
                aria-current={activeShop === shop.id ? "true" : undefined} onClick={() => focusShop(shop)}>
                <span className="store-card-heading"><span className="store-name">{shop.name}</span>{shop.sample && <span className="sample-stamp">SAMPLE</span>}</span>
                <span className="store-address">{shop.sample ? `${shop.neighborhood} · sample neighborhood` : shop.address || shop.neighborhood}</span>
                <span className="store-tags">{tagsFor(shop).slice(0, 3).map(tag => <span key={tag.id} className="store-tag">{tag.emoji} {tag.label}</span>)}</span>
              </button>
            </li>)}
          </ol>
          <p className="data-credit">{liveListings ? "Listings marked as samples are fictional."
            : "Fictional prototype listings. Store tags are examples, not verified details."}</p>
        </aside>
        <div className="map-frame">
          {city ? <DirectoryMap city={city} shops={matchingShops} focusRequest={focusRequest}
            onSelect={setActiveShop} onUnavailable={markMapUnavailable} sample={!liveListings} />
            : <div id="map" role="region" aria-label="Map of sample bookstores" />}
          <p className="map-note">Map tiles © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>{!liveListings && " · sample pins"}</p>
        </div>
      </div>
    </section>

    <section className="about" id="about">
      <div>
        <p className="eyebrow">A small start, with a big love of bookshops</p>
        <p className="about-copy">This prototype uses fictional sample bookstore listings and example vibe tags to demonstrate how discovery could work in Singapore, New York City, and Chicago. Real bookstore information, tags, and event listings still need to be sourced and verified.</p>
      </div>
    </section>
  </>;
}
