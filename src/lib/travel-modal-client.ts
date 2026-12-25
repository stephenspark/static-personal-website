import {
  buildFlightArcs,
  computeContinentBreakdown,
  computeTagBreakdown,
  computeTravelStats,
  computeYearTimeline,
  filterTravels,
  findHomeBase,
  formatPlaceLocation,
  haversineKm,
  type TravelContinent,
  type TravelFilters,
  type TravelPlace,
  type TravelStatusFilter,
  type TravelTag,
} from "./travels";

type ViewMode = "world" | "globe" | "us" | "charts" | "list";
type DotSizeMode = "uniform" | "visits" | "days";

interface GlobePreset {
  id: string;
  label: string;
  rotate: [number, number];
}

const GLOBE_PRESETS: readonly GlobePreset[] = [
  { id: "home", label: "Pacific / Home", rotate: [125, -28] },
  { id: "americas", label: "Americas", rotate: [95, -18] },
  { id: "europe", label: "Europe", rotate: [-10, -48] },
  { id: "asia", label: "Asia", rotate: [-126, -28] },
  { id: "oceania", label: "Oceania", rotate: [-155, 28] },
];

async function loadMapDeps() {
  const [Plot, topojson, worldAtlas, usAtlas] = await Promise.all([
    import("@observablehq/plot"),
    import("topojson-client"),
    import("world-atlas/countries-110m.json"),
    import("us-atlas/states-10m.json"),
  ]);

  type TopologyArg = Parameters<typeof topojson.feature>[0];
  type ObjectArg = Parameters<typeof topojson.feature>[1];

  const worldTopo = worldAtlas.default as unknown as TopologyArg & {
    objects: { countries: ObjectArg; land: ObjectArg };
  };
  const usTopo = usAtlas.default as unknown as TopologyArg & {
    objects: { states: ObjectArg; nation: ObjectArg };
  };

  const countries = topojson.feature(worldTopo, worldTopo.objects.countries) as {
    type: string;
    features: Array<{ id?: string | number; properties?: { name?: string } }>;
  };
  const land = topojson.feature(worldTopo, worldTopo.objects.land);
  const usStates = topojson.feature(usTopo, usTopo.objects.states);
  const usNation = topojson.feature(usTopo, usTopo.objects.nation);

  return { Plot, countries, land, usStates, usNation };
}

type MapDeps = Awaited<ReturnType<typeof loadMapDeps>>;

let initialized = false;
let dialogRef: HTMLDialogElement | null = null;
let openHandler: (() => void) | null = null;

function createTopLayerHelpers(dialog: HTMLDialogElement) {
  let supportsDisplayTransition: boolean | undefined;

  const canTransitionDisplay = (): boolean => {
    if (supportsDisplayTransition !== undefined) {
      return supportsDisplayTransition;
    }
    if (!window.CSS?.supports?.("transition-behavior", "allow-discrete") || !document.body) {
      return false;
    }
    const probe = document.createElement("div");
    probe.style.cssText = "transition: display 1s allow-discrete !important; display: block;";
    document.body.appendChild(probe);
    const initialDisplay = getComputedStyle(probe).display;
    probe.style.display = "none";
    supportsDisplayTransition =
      initialDisplay === "block" && getComputedStyle(probe).display === "block";
    probe.remove();
    return supportsDisplayTransition;
  };

  const supportsTopLayerExit = (): boolean =>
    Boolean(window.CSS?.supports?.("overlay", "auto")) && canTransitionDisplay();

  const closeDialog = async (): Promise<void> => {
    if (!dialog.open) return;
    if (!supportsTopLayerExit()) {
      dialog.setAttribute("data-closing", "");
      const animations = dialog.getAnimations({ subtree: true });
      if (animations.length > 0) {
        await Promise.race([
          Promise.allSettled(animations.map((a) => a.finished)),
          new Promise((r) => setTimeout(r, 400)),
        ]);
      }
      if (!dialog.hasAttribute("data-closing")) return;
      dialog.removeAttribute("data-closing");
    }
    dialog.close();
  };

  return { supportsTopLayerExit, closeDialog };
}

function formatTooltip(place: TravelPlace, home: TravelPlace | undefined): string {
  const statusLabel =
    place.status === "home" ? "Home base" : place.status === "lived" ? "Lived" : "Visited";
  const yearsLabel =
    place.years.length > 2
      ? `${place.years[0]}–${place.years[place.years.length - 1]}`
      : place.years.join(", ");
  const distKm =
    home && place.id !== home.id ? haversineKm(home.lat, home.lon, place.lat, place.lon) : 0;
  const distLine = distKm > 0 ? ` · ${distKm.toLocaleString("en-US")} km from ${home?.city}` : "";
  const lines = [
    `${formatPlaceLocation(place)}${place.favorite ? " ★" : ""}`,
    `${statusLabel} · ${yearsLabel} · ${place.visits} ${place.visits === 1 ? "visit" : "visits"} · ${place.days}d${distLine}`,
    place.tags.map((t) => `#${t}`).join(" "),
    place.highlight,
  ];
  if (place.camera) {
    lines.push(`Kit: ${place.camera}`);
  }
  return lines.join("\n");
}

function getDotRadius(place: TravelPlace, mode: DotSizeMode, compact: boolean): number {
  const base = compact ? 2.6 : 3.4;
  if (mode === "uniform") {
    return place.status === "home" ? base + 1.4 : place.favorite ? base + 0.6 : base;
  }
  if (mode === "visits") {
    return Math.min(9.5, base - 0.6 + Math.sqrt(place.visits) * (compact ? 1.8 : 2.2));
  }
  // Log scale for days so long stays don't dwarf weekend stops
  return Math.min(11, base - 0.8 + Math.log2(Math.max(2, place.days)) * (compact ? 0.75 : 0.95));
}

function getDotColor(place: TravelPlace): string {
  if (place.status === "home") return "var(--color-accent)";
  if (place.status === "lived") return "var(--color-secondary)";
  return "var(--color-primary)";
}

function initTravelModal(): void {
  if (initialized) return;
  const dialog = document.getElementById("travel-map-dialog") as HTMLDialogElement | null;
  const dataEl = document.getElementById("travel-places-data");
  const stageEl = document.getElementById("travel-viz-stage");
  const globePresetsBar = document.getElementById("travel-globe-presets");
  const mapOptionsBar = document.getElementById("travel-map-options");
  const statusLiveEl = document.getElementById("travel-filter-live");
  const closeBtn = document.getElementById("travel-modal-close");
  const resetBtn = document.getElementById("travel-reset-filters") as HTMLButtonElement | null;
  const arcsBtn = document.getElementById("travel-toggle-arcs") as HTMLButtonElement | null;

  if (!dialog || !dataEl || !stageEl) return;
  initialized = true;
  dialogRef = dialog;

  const allPlaces = JSON.parse(dataEl.textContent || "[]") as TravelPlace[];
  const homeBase = findHomeBase(allPlaces);
  const { supportsTopLayerExit, closeDialog } = createTopLayerHelpers(dialog);

  let depsPromise: Promise<MapDeps> | undefined;
  let deps: MapDeps | null = null;

  let activeView: ViewMode = "world";
  let showArcs = false;
  let dotSizeMode: DotSizeMode = "visits";
  let globeRotate: [number, number] = [125, -28];
  const filters: TravelFilters = {
    continent: "all",
    status: "all",
    tag: "all",
  };

  const kpiCities = document.getElementById("travel-kpi-cities");
  const kpiCountries = document.getElementById("travel-kpi-countries");
  const kpiContinents = document.getElementById("travel-kpi-continents");
  const kpiVisits = document.getElementById("travel-kpi-visits");
  const kpiDays = document.getElementById("travel-kpi-days");
  const kpiFarthest = document.getElementById("travel-kpi-farthest");

  const viewButtons = Array.from(
    dialog.querySelectorAll<HTMLButtonElement>("button[data-travel-view]"),
  );
  const continentButtons = Array.from(
    dialog.querySelectorAll<HTMLButtonElement>("button[data-travel-continent]"),
  );
  const statusButtons = Array.from(
    dialog.querySelectorAll<HTMLButtonElement>("button[data-travel-status]"),
  );
  const tagButtons = Array.from(
    dialog.querySelectorAll<HTMLButtonElement>("button[data-travel-tag]"),
  );
  const sizeButtons = Array.from(
    dialog.querySelectorAll<HTMLButtonElement>("button[data-travel-size]"),
  );

  // Build globe rotation preset buttons
  if (globePresetsBar) {
    globePresetsBar.replaceChildren();
    for (const preset of GLOBE_PRESETS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.globePreset = preset.id;
      btn.textContent = preset.label;
      btn.className =
        "cursor-pointer rounded-md border border-base-content/12 px-2 py-1 font-mono text-[11px] text-base-content/70 transition-colors hover:border-primary/40 hover:text-base-content focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
      btn.addEventListener("click", () => {
        globeRotate = [...preset.rotate];
        renderCurrentView();
      });
      globePresetsBar.appendChild(btn);
    }
  }

  function hasActiveFilters(): boolean {
    return filters.continent !== "all" || filters.status !== "all" || filters.tag !== "all";
  }

  function syncControlStates(): void {
    for (const btn of viewButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.travelView === activeView ? "true" : "false");
    }
    for (const btn of continentButtons) {
      btn.setAttribute(
        "aria-pressed",
        (btn.dataset.travelContinent ?? "all") === filters.continent ? "true" : "false",
      );
    }
    for (const btn of statusButtons) {
      btn.setAttribute(
        "aria-pressed",
        (btn.dataset.travelStatus ?? "all") === filters.status ? "true" : "false",
      );
    }
    for (const btn of tagButtons) {
      btn.setAttribute(
        "aria-pressed",
        (btn.dataset.travelTag ?? "all") === filters.tag ? "true" : "false",
      );
    }
    for (const btn of sizeButtons) {
      btn.setAttribute(
        "aria-pressed",
        (btn.dataset.travelSize ?? "visits") === dotSizeMode ? "true" : "false",
      );
    }
    if (arcsBtn) {
      arcsBtn.setAttribute("aria-pressed", showArcs ? "true" : "false");
    }
    if (resetBtn) {
      resetBtn.hidden = !hasActiveFilters();
    }
    const isMapView = activeView === "world" || activeView === "globe" || activeView === "us";
    if (mapOptionsBar) {
      mapOptionsBar.hidden = !isMapView;
    }
    if (globePresetsBar) {
      globePresetsBar.hidden = activeView !== "globe";
    }
  }

  function updateKpis(filtered: readonly TravelPlace[]): void {
    const stats = computeTravelStats(filtered, homeBase);
    if (kpiCities) kpiCities.textContent = String(stats.cities);
    if (kpiCountries) kpiCountries.textContent = String(stats.countries);
    if (kpiContinents) kpiContinents.textContent = String(stats.continents);
    if (kpiVisits) kpiVisits.textContent = String(stats.totalVisits);
    if (kpiDays) kpiDays.textContent = stats.totalDays.toLocaleString("en-US");
    if (kpiFarthest) {
      kpiFarthest.textContent =
        stats.farthestKm > 0 ? `${stats.farthestKm.toLocaleString("en-US")} km` : "—";
      kpiFarthest.title = stats.farthestCity ? `Farthest stop: ${stats.farthestCity}` : "";
    }
    if (statusLiveEl) {
      statusLiveEl.textContent = `Showing ${stats.cities} ${stats.cities === 1 ? "city" : "cities"} across ${stats.countries} ${stats.countries === 1 ? "country" : "countries"}.`;
    }
  }

  function renderEmptyState(message: string): void {
    if (!stageEl) return;
    const wrap = document.createElement("div");
    wrap.className =
      "flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-base-content/15 p-8 text-center";
    const p = document.createElement("p");
    p.className = "text-sm text-base-content/65";
    p.textContent = message;
    wrap.appendChild(p);

    if (hasActiveFilters()) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = "Reset filters";
      btn.className =
        "cursor-pointer rounded-lg bg-primary/14 px-3 py-1.5 font-mono text-xs font-medium text-primary transition-colors hover:bg-primary/22";
      btn.addEventListener("click", resetFilters);
      wrap.appendChild(btn);
    }
    stageEl.replaceChildren(wrap);
  }

  function renderWorldOrGlobe(filtered: readonly TravelPlace[], isGlobe: boolean): void {
    if (!stageEl || !deps) return;
    const { Plot, countries } = deps;
    const width = Math.max(300, Math.round(stageEl.clientWidth || 760));
    const compact = width < 480;
    const height = isGlobe
      ? Math.min(compact ? 340 : 440, Math.round(width * 0.72))
      : Math.round(width * 0.52);

    const visitedIsos = new Set(filtered.map((p) => p.countryIso.padStart(3, "0")));
    const arcs = showArcs ? buildFlightArcs(filtered, homeBase) : [];

    const visitedFeatures = {
      type: "FeatureCollection",
      features: countries.features.filter((f) =>
        visitedIsos.has(String(f.id ?? "").padStart(3, "0")),
      ),
    };

    const svg = Plot.plot({
      width,
      height,
      margin: isGlobe ? 10 : 6,
      projection: isGlobe ? { type: "orthographic", rotate: globeRotate } : { type: "equal-earth" },
      style: {
        background: "transparent",
        color: "var(--color-base-content)",
        fontFamily: "var(--font-mono)",
        fontSize: "11px",
        overflow: "visible",
      },
      marks: [
        Plot.sphere({
          fill: "var(--color-base-200)",
          fillOpacity: isGlobe ? 0.65 : 0.45,
          stroke: "var(--color-base-content)",
          strokeOpacity: 0.18,
          strokeWidth: 1,
        }),
        Plot.graticule({
          stroke: "var(--color-base-content)",
          strokeOpacity: 0.08,
          strokeWidth: 0.6,
        }),
        Plot.geo(countries, {
          fill: "var(--color-base-100)",
          fillOpacity: 0.85,
          stroke: "var(--color-base-content)",
          strokeOpacity: 0.16,
          strokeWidth: 0.55,
        }),
        ...(visitedFeatures.features.length > 0
          ? [
              Plot.geo(visitedFeatures, {
                fill: "var(--color-primary)",
                fillOpacity: 0.24,
                stroke: "var(--color-primary)",
                strokeOpacity: 0.52,
                strokeWidth: 0.8,
              }),
            ]
          : []),
        ...(arcs.length > 0
          ? [
              Plot.link(arcs, {
                x1: "fromLon",
                y1: "fromLat",
                x2: "toLon",
                y2: "toLat",
                stroke: "var(--color-primary)",
                strokeOpacity: 0.22,
                strokeWidth: 1,
                strokeDasharray: "3,3",
              }),
            ]
          : []),
        // Outer soft halo
        Plot.dot(filtered, {
          x: "lon",
          y: "lat",
          r: (d: TravelPlace) => getDotRadius(d, dotSizeMode, compact) + 4.5,
          fill: (d: TravelPlace) => getDotColor(d),
          fillOpacity: 0.18,
          stroke: "none",
        }),
        // Main stop marker
        Plot.dot(filtered, {
          x: "lon",
          y: "lat",
          r: (d: TravelPlace) => getDotRadius(d, dotSizeMode, compact),
          fill: (d: TravelPlace) => getDotColor(d),
          fillOpacity: 0.92,
          stroke: "var(--color-base-100)",
          strokeWidth: 1.25,
        }),
        // Subtle favorite ring
        Plot.dot(
          filtered.filter((d) => d.favorite && d.status !== "home"),
          {
            x: "lon",
            y: "lat",
            r: (d: TravelPlace) => getDotRadius(d, dotSizeMode, compact) + 2.6,
            fill: "none",
            stroke: "var(--color-primary)",
            strokeOpacity: 0.65,
            strokeWidth: 1,
          },
        ),
        // Hover ring
        Plot.dot(
          filtered,
          Plot.pointer({
            x: "lon",
            y: "lat",
            maxRadius: 28,
            r: 7,
            fill: (d: TravelPlace) => getDotColor(d),
            stroke: "var(--color-base-100)",
            strokeWidth: 2,
          }),
        ),
        // Hover / tap tooltip
        Plot.tip(
          filtered,
          Plot.pointer({
            x: "lon",
            y: "lat",
            maxRadius: 28,
            fill: "var(--color-base-100)",
            stroke: "var(--color-primary)",
            strokeWidth: 1.25,
            title: (d: TravelPlace) => formatTooltip(d, homeBase),
          }),
        ),
      ],
    });

    const container = document.createElement("div");
    container.className = isGlobe
      ? "relative cursor-grab active:cursor-grabbing select-none touch-none"
      : "relative";
    container.appendChild(svg);

    if (isGlobe) {
      const hint = document.createElement("p");
      hint.className = "mt-2 text-center font-mono text-[11px] text-base-content/50";
      hint.textContent = "Drag globe to spin or pick a region preset above.";
      container.appendChild(hint);

      let dragging = false;
      let startX = 0;
      let startY = 0;
      let startRotate: [number, number] = [...globeRotate];
      let rafId = 0;

      container.addEventListener("pointerdown", (e) => {
        dragging = true;
        startX = e.clientX;
        startY = e.clientY;
        startRotate = [...globeRotate];
        container.setPointerCapture(e.pointerId);
      });

      container.addEventListener("pointermove", (e) => {
        if (!dragging) return;
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        const nextLon = startRotate[0] + dx * 0.45;
        const nextLat = Math.max(-75, Math.min(75, startRotate[1] - dy * 0.35));
        globeRotate = [nextLon, nextLat];
        if (!rafId) {
          rafId = requestAnimationFrame(() => {
            rafId = 0;
            renderWorldOrGlobe(filtered, true);
          });
        }
      });

      const stopDrag = (): void => {
        dragging = false;
      };
      container.addEventListener("pointerup", stopDrag);
      container.addEventListener("pointercancel", stopDrag);
    }

    stageEl.replaceChildren(container);
  }

  function renderUsMap(filtered: readonly TravelPlace[]): void {
    if (!stageEl || !deps) return;
    const usPlaces = filtered.filter((p) => p.countryIso === "840");
    if (usPlaces.length === 0) {
      renderEmptyState("No U.S. stops match the current filters.");
      return;
    }

    const { Plot, usStates, usNation } = deps;
    const width = Math.max(300, Math.round(stageEl.clientWidth || 760));
    const compact = width < 480;
    const height = Math.round(width * 0.56);
    const arcs = showArcs ? buildFlightArcs(usPlaces, homeBase) : [];

    const svg = Plot.plot({
      width,
      height,
      projection: "albers-usa",
      style: {
        background: "transparent",
        color: "var(--color-base-content)",
        fontFamily: "var(--font-mono)",
        fontSize: "11px",
        overflow: "visible",
      },
      marks: [
        Plot.geo(usStates, {
          fill: "var(--color-base-200)",
          fillOpacity: 0.65,
          stroke: "var(--color-base-content)",
          strokeOpacity: 0.2,
          strokeWidth: 0.75,
        }),
        Plot.geo(usNation, {
          fill: "none",
          stroke: "var(--color-base-content)",
          strokeOpacity: 0.35,
          strokeWidth: 1,
        }),
        ...(arcs.length > 0
          ? [
              Plot.link(arcs, {
                x1: "fromLon",
                y1: "fromLat",
                x2: "toLon",
                y2: "toLat",
                stroke: "var(--color-primary)",
                strokeOpacity: 0.24,
                strokeWidth: 1.1,
                strokeDasharray: "4,4",
              }),
            ]
          : []),
        Plot.dot(usPlaces, {
          x: "lon",
          y: "lat",
          r: (d: TravelPlace) => getDotRadius(d, dotSizeMode, compact) + 4.5,
          fill: (d: TravelPlace) => getDotColor(d),
          fillOpacity: 0.2,
          stroke: "none",
        }),
        Plot.dot(usPlaces, {
          x: "lon",
          y: "lat",
          r: (d: TravelPlace) => getDotRadius(d, dotSizeMode, compact) + 0.6,
          fill: (d: TravelPlace) => getDotColor(d),
          fillOpacity: 0.94,
          stroke: "var(--color-base-100)",
          strokeWidth: 1.4,
        }),
        Plot.text(
          usPlaces.length <= 12
            ? usPlaces
            : usPlaces.filter((d) => d.status === "home" || d.favorite),
          {
            x: "lon",
            y: "lat",
            text: (d: TravelPlace) => d.city,
            dy: -11,
            fill: "var(--color-base-content)",
            fontSize: compact ? 10 : 11,
            fontWeight: 500,
            stroke: "var(--color-base-100)",
            strokeWidth: 3,
          },
        ),
        Plot.tip(
          usPlaces,
          Plot.pointer({
            x: "lon",
            y: "lat",
            maxRadius: 32,
            fill: "var(--color-base-100)",
            stroke: "var(--color-primary)",
            strokeWidth: 1.25,
            title: (d: TravelPlace) => formatTooltip(d, homeBase),
          }),
        ),
      ],
    });

    stageEl.replaceChildren(svg);
  }

  function renderCharts(filtered: readonly TravelPlace[]): void {
    if (!stageEl || !deps) return;
    const { Plot } = deps;
    const containerWidth = Math.max(300, Math.round(stageEl.clientWidth || 760));
    const twoCol = containerWidth >= 660;
    const halfWidth = twoCol ? Math.floor((containerWidth - 16) / 2) : containerWidth;

    const continents = computeContinentBreakdown(filtered);
    const timeline = computeYearTimeline(filtered);
    const tags = computeTagBreakdown(filtered);

    const grid = document.createElement("div");
    grid.className = "grid grid-cols-1 gap-4 md:grid-cols-2";

    const makeCard = (heading: string, sublabel: string, fullSpan = false) => {
      const card = document.createElement("section");
      card.className = `rounded-xl border border-base-content/10 bg-base-200/40 p-4 ${fullSpan ? "md:col-span-2" : ""}`;
      const header = document.createElement("div");
      header.className = "mb-2.5 flex items-baseline justify-between gap-2";
      const h3 = document.createElement("h3");
      h3.className = "text-xs font-semibold text-base-content";
      h3.textContent = heading;
      const sub = document.createElement("span");
      sub.className = "font-mono text-[11px] text-primary";
      sub.textContent = sublabel;
      header.append(h3, sub);
      card.appendChild(header);
      return card;
    };

    // 1. Cities by Continent
    const continentCard = makeCard(
      "Stops by Continent",
      `${continents.length} ${continents.length === 1 ? "region" : "regions"}`,
    );
    const continentSvg = Plot.plot({
      width: Math.max(240, halfWidth - 32),
      height: Math.max(130, continents.length * 32 + 32),
      marginLeft: 102,
      marginRight: 36,
      marginTop: 8,
      marginBottom: 24,
      style: {
        background: "transparent",
        color: "var(--color-base-content)",
        fontFamily: "var(--font-mono)",
        fontSize: "10.5px",
        overflow: "visible",
      },
      x: { label: null, ticks: 4 },
      y: { label: null, domain: continents.map((c) => c.label), padding: 0.28 },
      marks: [
        Plot.barX(continents, {
          x: "cities",
          y: "label",
          rx: 4,
          fill: "var(--color-primary)",
          fillOpacity: 0.82,
        }),
        Plot.text(continents, {
          x: "cities",
          y: "label",
          text: (d: (typeof continents)[number]) => `${d.cities}`,
          dx: 7,
          textAnchor: "start",
          fill: "var(--color-base-content)",
          fontWeight: 500,
        }),
        Plot.tip(
          continents,
          Plot.pointerY({
            x: "cities",
            y: "label",
            fill: "var(--color-base-100)",
            stroke: "var(--color-primary)",
            title: (d: (typeof continents)[number]) =>
              `${d.label}\n${d.cities} cities · ${d.visits} visits · ${d.days.toLocaleString("en-US")} days`,
          }),
        ),
      ],
    });
    continentCard.appendChild(continentSvg);
    grid.appendChild(continentCard);

    // 2. Trip Vibes / Tags
    const tagCard = makeCard("Trip Themes", `${tags.length} tags`);
    const tagSvg = Plot.plot({
      width: Math.max(240, halfWidth - 32),
      height: Math.max(130, tags.length * 28 + 32),
      marginLeft: 92,
      marginRight: 36,
      marginTop: 8,
      marginBottom: 24,
      style: {
        background: "transparent",
        color: "var(--color-base-content)",
        fontFamily: "var(--font-mono)",
        fontSize: "10.5px",
        overflow: "visible",
      },
      x: { label: null, ticks: 4 },
      y: { label: null, domain: tags.map((t) => t.tag), padding: 0.28 },
      marks: [
        Plot.barX(tags, {
          x: "count",
          y: "tag",
          rx: 4,
          fill: "var(--color-accent)",
          fillOpacity: 0.8,
        }),
        Plot.text(tags, {
          x: "count",
          y: "tag",
          text: (d: (typeof tags)[number]) => `${d.count}`,
          dx: 7,
          textAnchor: "start",
          fill: "var(--color-base-content)",
          fontWeight: 500,
        }),
        Plot.tip(
          tags,
          Plot.pointerY({
            x: "count",
            y: "tag",
            fill: "var(--color-base-100)",
            stroke: "var(--color-accent)",
            title: (d: (typeof tags)[number]) => `#${d.tag}: ${d.count} places`,
          }),
        ),
      ],
    });
    tagCard.appendChild(tagSvg);
    grid.appendChild(tagCard);

    // 3. Timeline by Year (full width)
    const yearCard = makeCard(
      "Places Visited by Year",
      timeline.length > 0 ? `${timeline[0]?.year}–${timeline[timeline.length - 1]?.year}` : "",
      true,
    );
    const yearSvg = Plot.plot({
      width: Math.max(260, containerWidth - 32),
      height: 180,
      marginTop: 18,
      marginRight: 16,
      marginBottom: 28,
      marginLeft: 32,
      style: {
        background: "transparent",
        color: "var(--color-base-content)",
        fontFamily: "var(--font-mono)",
        fontSize: "10.5px",
        overflow: "visible",
      },
      x: {
        label: null,
        type: "band",
        tickFormat: (d: number) => String(d),
      },
      y: { label: null, ticks: 4 },
      marks: [
        Plot.gridY({
          ticks: 4,
          stroke: "var(--color-base-content)",
          strokeOpacity: 0.1,
          strokeDasharray: "3,4",
        }),
        Plot.barY(timeline, {
          x: "year",
          y: "stops",
          rx: 4,
          fill: "var(--color-primary)",
          fillOpacity: 0.82,
        }),
        Plot.text(timeline, {
          x: "year",
          y: "stops",
          text: (d: (typeof timeline)[number]) => `${d.stops}`,
          dy: -8,
          fill: "var(--color-base-content)",
          fontWeight: 500,
        }),
        Plot.tip(
          timeline,
          Plot.pointerX({
            x: "year",
            y: "stops",
            fill: "var(--color-base-100)",
            stroke: "var(--color-primary)",
            title: (d: (typeof timeline)[number]) =>
              `${d.year}\n${d.stops} stops · ${d.countries} ${d.countries === 1 ? "country" : "countries"}`,
          }),
        ),
      ],
    });
    yearCard.appendChild(yearSvg);
    grid.appendChild(yearCard);

    stageEl.replaceChildren(grid);
  }

  function renderPlacesList(filtered: readonly TravelPlace[]): void {
    if (!stageEl) return;
    const sorted = filtered.toSorted(
      (a, b) =>
        (a.status === "home" ? -2 : a.status === "lived" ? -1 : 0) -
          (b.status === "home" ? -2 : b.status === "lived" ? -1 : 0) ||
        Number(b.favorite) - Number(a.favorite) ||
        b.visits - a.visits ||
        a.city.localeCompare(b.city),
    );

    const grid = document.createElement("div");
    grid.className = "grid grid-cols-1 gap-2.5 sm:grid-cols-2";

    for (const place of sorted) {
      const card = document.createElement("article");
      card.className =
        "rounded-xl border border-base-content/10 bg-base-200/40 p-3.5 text-left transition-colors hover:border-base-content/20";

      const topRow = document.createElement("div");
      topRow.className = "flex items-start justify-between gap-2";

      const titleWrap = document.createElement("div");
      const h3 = document.createElement("h3");
      h3.className = "text-sm font-semibold text-base-content";
      h3.textContent = `${formatPlaceLocation(place)}${place.favorite ? " ★" : ""}`;
      const sub = document.createElement("p");
      sub.className = "font-mono text-[11px] text-base-content/50";
      const dist =
        homeBase && place.id !== homeBase.id
          ? ` · ${haversineKm(homeBase.lat, homeBase.lon, place.lat, place.lon).toLocaleString("en-US")} km`
          : "";
      sub.textContent = `${place.country} · ${place.continent}${dist}`;
      titleWrap.append(h3, sub);

      const badge = document.createElement("span");
      badge.className =
        place.status === "home"
          ? "shrink-0 rounded-md bg-accent/18 px-1.5 py-0.5 font-mono text-[10px] font-medium text-accent uppercase"
          : place.status === "lived"
            ? "shrink-0 rounded-md bg-secondary/18 px-1.5 py-0.5 font-mono text-[10px] font-medium text-secondary uppercase"
            : "shrink-0 rounded-md bg-primary/14 px-1.5 py-0.5 font-mono text-[10px] font-medium text-primary uppercase";
      badge.textContent = place.status;
      topRow.append(titleWrap, badge);

      const highlight = document.createElement("p");
      highlight.className = "mt-2 text-xs leading-relaxed text-base-content/75";
      highlight.textContent = place.highlight;

      const meta = document.createElement("p");
      meta.className = "mt-2 font-mono text-[11px] text-base-content/55";
      const yearsLabel =
        place.years.length > 2
          ? `${place.years[0]}–${place.years[place.years.length - 1]}`
          : place.years.join(", ");
      meta.textContent = `${yearsLabel} · ${place.visits}× · ${place.days}d · ${place.season}${place.camera ? ` · ${place.camera}` : ""}`;

      const tagsRow = document.createElement("div");
      tagsRow.className = "mt-2 flex flex-wrap gap-1";
      for (const tag of place.tags) {
        const chip = document.createElement("span");
        chip.className =
          "rounded bg-base-content/6 px-1.5 py-0.5 font-mono text-[10px] text-base-content/65";
        chip.textContent = `#${tag}`;
        tagsRow.appendChild(chip);
      }

      card.append(topRow, highlight, meta, tagsRow);
      grid.appendChild(card);
    }

    stageEl.replaceChildren(grid);
  }

  function renderCurrentView(): void {
    syncControlStates();
    const filtered = filterTravels(allPlaces, filters);
    updateKpis(filtered);

    if (filtered.length === 0) {
      renderEmptyState("No places match the current filters.");
      return;
    }

    if (activeView === "list") {
      renderPlacesList(filtered);
      return;
    }

    if (!deps) {
      if (stageEl) {
        const loading = document.createElement("div");
        loading.className =
          "flex min-h-[280px] items-center justify-center font-mono text-xs text-base-content/55";
        loading.textContent = "Loading map & charts…";
        stageEl.replaceChildren(loading);
      }
      depsPromise ??= loadMapDeps();
      void depsPromise.then((loaded) => {
        deps = loaded;
        if (dialog?.open) {
          renderCurrentView();
        }
      });
      return;
    }

    if (activeView === "world") {
      renderWorldOrGlobe(filtered, false);
    } else if (activeView === "globe") {
      renderWorldOrGlobe(filtered, true);
    } else if (activeView === "us") {
      renderUsMap(filtered);
    } else {
      renderCharts(filtered);
    }
  }

  function resetFilters(): void {
    filters.continent = "all";
    filters.status = "all";
    filters.tag = "all";
    renderCurrentView();
  }

  for (const btn of viewButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.travelView as ViewMode | undefined;
      if (!next || next === activeView) return;
      activeView = next;
      renderCurrentView();
    });
  }

  for (const btn of continentButtons) {
    btn.addEventListener("click", () => {
      const next = (btn.dataset.travelContinent ?? "all") as "all" | TravelContinent;
      filters.continent = filters.continent === next && next !== "all" ? "all" : next;
      renderCurrentView();
    });
  }

  for (const btn of statusButtons) {
    btn.addEventListener("click", () => {
      const next = (btn.dataset.travelStatus ?? "all") as TravelStatusFilter;
      filters.status = filters.status === next && next !== "all" ? "all" : next;
      renderCurrentView();
    });
  }

  for (const btn of tagButtons) {
    btn.addEventListener("click", () => {
      const next = (btn.dataset.travelTag ?? "all") as "all" | TravelTag;
      filters.tag = filters.tag === next && next !== "all" ? "all" : next;
      renderCurrentView();
    });
  }

  for (const btn of sizeButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.travelSize as DotSizeMode | undefined;
      if (!next || next === dotSizeMode) return;
      dotSizeMode = next;
      renderCurrentView();
    });
  }

  arcsBtn?.addEventListener("click", () => {
    showArcs = !showArcs;
    renderCurrentView();
  });

  resetBtn?.addEventListener("click", resetFilters);

  closeBtn?.addEventListener("click", () => {
    void closeDialog();
  });

  dialog.addEventListener("cancel", (event) => {
    if (!supportsTopLayerExit()) {
      event.preventDefault();
      void closeDialog();
    }
  });

  dialog.addEventListener("close", () => {
    dialog.returnValue = "";
  });

  // Safari fallback for closedby="any"
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const isOutside = (e: PointerEvent): boolean => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    dialog.addEventListener("pointerdown", (e) => {
      pressedOutside = isOutside(e);
    });
    dialog.addEventListener("pointerup", (e) => {
      if (pressedOutside && isOutside(e)) {
        void closeDialog();
      }
      pressedOutside = false;
    });
  }

  if (typeof ResizeObserver !== "undefined") {
    let lastWidth = 0;
    let rafId = 0;
    const observer = new ResizeObserver(() => {
      if (!dialog.open || activeView === "list") return;
      const nextWidth = Math.round(stageEl.clientWidth);
      if (nextWidth === 0 || nextWidth === lastWidth) return;
      lastWidth = nextWidth;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        renderCurrentView();
      });
    });
    observer.observe(stageEl);
  }

  openHandler = () => {
    dialog.removeAttribute("data-closing");
    if (!dialog.open) {
      dialog.showModal();
    }
    requestAnimationFrame(() => {
      renderCurrentView();
    });
  };
}

export function openTravelModal(): void {
  initTravelModal();
  if (openHandler) {
    openHandler();
  } else if (dialogRef && !dialogRef.open) {
    dialogRef.showModal();
  }
}
