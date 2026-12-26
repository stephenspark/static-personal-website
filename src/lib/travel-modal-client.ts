import {
  computeCountryBreakdown,
  computeRegionBreakdown,
  computeTravelStats,
  filterTravels,
  formatPlaceLocation,
  type TravelContinent,
  type TravelFilters,
  type TravelPlace,
  type TravelStatusFilter,
} from "./travels";

type ViewMode = "world" | "region" | "charts";

interface RegionViewport {
  bounds: [[number, number], [number, number]];
  aspect: number;
  showUsStates?: boolean;
}

const REGION_VIEWPORTS: Record<TravelContinent, RegionViewport> = {
  "North America": {
    bounds: [
      [-168, 15],
      [-52, 71],
    ],
    aspect: 0.62,
    showUsStates: true,
  },
  Europe: {
    bounds: [
      [-24, 35],
      [42, 70],
    ],
    aspect: 0.62,
  },
  Asia: {
    bounds: [
      [58, -8],
      [152, 56],
    ],
    aspect: 0.6,
  },
  "South America": {
    bounds: [
      [-84, -56],
      [-33, 14],
    ],
    aspect: 0.68,
  },
  Africa: {
    bounds: [
      [-20, -36],
      [54, 38],
    ],
    aspect: 0.66,
  },
  Oceania: {
    bounds: [
      [110, -48],
      [180, 2],
    ],
    aspect: 0.58,
  },
};

function makeBoundsDomain(bounds: [[number, number], [number, number]]) {
  const [[west, south], [east, north]] = bounds;
  const midLon = (west + east) / 2;
  const midLat = (south + north) / 2;
  return {
    type: "MultiPoint",
    coordinates: [
      [west, south],
      [west, north],
      [east, south],
      [east, north],
      [midLon, north],
      [midLon, south],
      [west, midLat],
      [east, midLat],
    ],
  };
}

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
  const usStates = topojson.feature(usTopo, usTopo.objects.states);

  return { Plot, countries, usStates };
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

function formatTooltip(place: TravelPlace): string {
  const statusLabel = place.status === "planned" ? "Planned" : "Visited";
  const lines = [formatPlaceLocation(place), statusLabel];
  if (place.highlight) {
    lines.push(place.highlight);
  }
  return lines.join("\n");
}

function getDotColor(place: TravelPlace): string {
  return place.status === "planned" ? "var(--color-accent)" : "var(--color-primary)";
}

function initTravelModal(): void {
  if (initialized) return;
  const dialog = document.getElementById("travel-map-dialog") as HTMLDialogElement | null;
  const dataEl = document.getElementById("travel-places-data");
  const stageEl = document.getElementById("travel-viz-stage");
  const allRegionBtn = document.querySelector<HTMLButtonElement>(
    'button[data-travel-continent="all"]',
  );
  const statusLiveEl = document.getElementById("travel-filter-live");
  const closeBtn = document.getElementById("travel-modal-close");
  const resetBtn = document.getElementById("travel-reset-filters") as HTMLButtonElement | null;

  if (!dialog || !dataEl || !stageEl) return;
  initialized = true;
  dialogRef = dialog;

  const allPlaces = JSON.parse(dataEl.textContent || "[]") as TravelPlace[];
  const { supportsTopLayerExit, closeDialog } = createTopLayerHelpers(dialog);

  let depsPromise: Promise<MapDeps> | undefined;
  let deps: MapDeps | null = null;

  let activeView: ViewMode = "world";
  let activeRegion: TravelContinent = "North America";
  const filters: TravelFilters = {
    continent: "all",
    status: "all",
  };

  const kpiCities = document.getElementById("travel-kpi-cities");
  const kpiCountries = document.getElementById("travel-kpi-countries");
  const kpiContinents = document.getElementById("travel-kpi-continents");

  const viewButtons = Array.from(
    dialog.querySelectorAll<HTMLButtonElement>("button[data-travel-view]"),
  );
  const continentButtons = Array.from(
    dialog.querySelectorAll<HTMLButtonElement>("button[data-travel-continent]"),
  );
  const statusButtons = Array.from(
    dialog.querySelectorAll<HTMLButtonElement>("button[data-travel-status]"),
  );

  function effectiveContinent(): "all" | TravelContinent {
    return activeView === "region" ? activeRegion : filters.continent;
  }

  function hasActiveFilters(): boolean {
    if (activeView === "region") {
      return filters.status !== "all" || activeRegion !== "North America";
    }
    return filters.continent !== "all" || filters.status !== "all";
  }

  function syncControlStates(): void {
    const selectedRegion = effectiveContinent();
    for (const btn of viewButtons) {
      btn.setAttribute("aria-pressed", btn.dataset.travelView === activeView ? "true" : "false");
    }
    if (allRegionBtn) {
      allRegionBtn.hidden = activeView === "region";
    }
    for (const btn of continentButtons) {
      btn.setAttribute(
        "aria-pressed",
        (btn.dataset.travelContinent ?? "all") === selectedRegion ? "true" : "false",
      );
    }
    for (const btn of statusButtons) {
      btn.setAttribute(
        "aria-pressed",
        (btn.dataset.travelStatus ?? "all") === filters.status ? "true" : "false",
      );
    }
    if (resetBtn) {
      resetBtn.hidden = !hasActiveFilters();
    }
  }

  function updateKpis(filtered: readonly TravelPlace[]): void {
    const stats = computeTravelStats(filtered);
    if (kpiCities) kpiCities.textContent = String(stats.cities);
    if (kpiCountries) kpiCountries.textContent = String(stats.countries);
    if (kpiContinents) kpiContinents.textContent = `${stats.continents} / 6`;
    if (statusLiveEl) {
      statusLiveEl.textContent = `Showing ${stats.cities} ${stats.cities === 1 ? "place" : "places"} across ${stats.countries} ${stats.countries === 1 ? "country" : "countries"}.`;
    }
  }

  function buildCountryStatusLayers(filtered: readonly TravelPlace[]) {
    const visitedIsos = new Set<string>();
    const plannedOnlyIsos = new Set<string>();

    for (const place of filtered) {
      const iso = place.countryIso.padStart(3, "0");
      if (place.status === "visited") {
        visitedIsos.add(iso);
      } else {
        plannedOnlyIsos.add(iso);
      }
    }
    for (const iso of visitedIsos) {
      plannedOnlyIsos.delete(iso);
    }

    return { visitedIsos, plannedOnlyIsos };
  }

  function renderMapPlot(
    filtered: readonly TravelPlace[],
    mode: "world" | "region",
    region: TravelContinent,
  ): void {
    if (!stageEl || !deps) return;
    const { Plot, countries, usStates } = deps;
    const width = Math.max(300, Math.round(stageEl.clientWidth || 760));
    const compact = width < 480;
    const viewport = REGION_VIEWPORTS[region];
    const height =
      mode === "world" ? Math.round(width * 0.52) : Math.round(width * viewport.aspect);

    const { visitedIsos, plannedOnlyIsos } = buildCountryStatusLayers(filtered);
    const visitedFeatures = {
      type: "FeatureCollection",
      features: countries.features.filter((f) =>
        visitedIsos.has(String(f.id ?? "").padStart(3, "0")),
      ),
    };
    const plannedFeatures = {
      type: "FeatureCollection",
      features: countries.features.filter((f) =>
        plannedOnlyIsos.has(String(f.id ?? "").padStart(3, "0")),
      ),
    };

    const visitedPlaces = filtered.filter((p) => p.status === "visited");
    const plannedPlaces = filtered.filter((p) => p.status === "planned");
    const dotRadius = mode === "region" ? (compact ? 3.2 : 4) : compact ? 2.6 : 3.3;

    const projection =
      mode === "world"
        ? ({ type: "equal-earth" } as const)
        : ({
            type: "mercator",
            domain: makeBoundsDomain(viewport.bounds),
          } as const);

    const svg = Plot.plot({
      width,
      height,
      margin: 6,
      clip: mode === "region",
      projection,
      style: {
        background: "transparent",
        color: "var(--color-base-content)",
        fontFamily: "var(--font-mono)",
        fontSize: "11px",
        overflow: "visible",
      },
      marks: [
        ...(mode === "world"
          ? [
              Plot.sphere({
                fill: "var(--color-base-200)",
                fillOpacity: 0.45,
                stroke: "var(--color-base-content)",
                strokeOpacity: 0.18,
                strokeWidth: 1,
              }),
            ]
          : []),
        Plot.graticule({
          stroke: "var(--color-base-content)",
          strokeOpacity: 0.08,
          strokeWidth: 0.6,
        }),
        Plot.geo(countries, {
          fill: "var(--color-base-100)",
          fillOpacity: 0.85,
          stroke: "var(--color-base-content)",
          strokeOpacity: 0.18,
          strokeWidth: 0.6,
        }),
        ...(mode === "region" && viewport.showUsStates
          ? [
              Plot.geo(usStates, {
                fill: "none",
                stroke: "var(--color-base-content)",
                strokeOpacity: 0.14,
                strokeWidth: 0.5,
              }),
            ]
          : []),
        ...(visitedFeatures.features.length > 0
          ? [
              Plot.geo(visitedFeatures, {
                fill: "var(--color-primary)",
                fillOpacity: 0.22,
                stroke: "var(--color-primary)",
                strokeOpacity: 0.5,
                strokeWidth: 0.8,
              }),
            ]
          : []),
        ...(plannedFeatures.features.length > 0
          ? [
              Plot.geo(plannedFeatures, {
                fill: "var(--color-accent)",
                fillOpacity: 0.22,
                stroke: "var(--color-accent)",
                strokeOpacity: 0.55,
                strokeWidth: 0.8,
              }),
            ]
          : []),
        ...(visitedPlaces.length > 0
          ? [
              Plot.dot(visitedPlaces, {
                x: "lon",
                y: "lat",
                r: dotRadius + 3.5,
                fill: "var(--color-primary)",
                fillOpacity: 0.18,
                stroke: "none",
              }),
              Plot.dot(visitedPlaces, {
                x: "lon",
                y: "lat",
                r: dotRadius,
                fill: "var(--color-primary)",
                fillOpacity: 0.92,
                stroke: "var(--color-base-100)",
                strokeWidth: 1.2,
              }),
            ]
          : []),
        ...(plannedPlaces.length > 0
          ? [
              Plot.dot(plannedPlaces, {
                x: "lon",
                y: "lat",
                r: dotRadius + 3.5,
                fill: "var(--color-accent)",
                fillOpacity: 0.22,
                stroke: "none",
              }),
              Plot.dot(plannedPlaces, {
                x: "lon",
                y: "lat",
                r: dotRadius + 0.5,
                fill: "var(--color-base-100)",
                stroke: "var(--color-accent)",
                strokeWidth: 2,
              }),
            ]
          : []),
        ...(mode === "region" && filtered.length > 0 && filtered.length <= 12
          ? [
              Plot.text(filtered, {
                x: "lon",
                y: "lat",
                text: (d: TravelPlace) => d.city,
                dy: -11,
                fill: "var(--color-base-content)",
                fontSize: compact ? 10 : 11,
                fontWeight: 500,
                stroke: "var(--color-base-100)",
                strokeWidth: 3,
              }),
            ]
          : []),
        ...(filtered.length > 0
          ? [
              Plot.dot(
                filtered,
                Plot.pointer({
                  x: "lon",
                  y: "lat",
                  maxRadius: 28,
                  r: 6.5,
                  fill: (d: TravelPlace) => getDotColor(d),
                  stroke: "var(--color-base-100)",
                  strokeWidth: 2,
                }),
              ),
              Plot.tip(
                filtered,
                Plot.pointer({
                  x: "lon",
                  y: "lat",
                  maxRadius: 28,
                  fill: "var(--color-base-100)",
                  stroke: (d: TravelPlace) => getDotColor(d),
                  strokeWidth: 1.25,
                  title: (d: TravelPlace) => formatTooltip(d),
                }),
              ),
            ]
          : []),
      ],
    });

    const wrap = document.createElement("div");
    wrap.className = "relative";
    wrap.appendChild(svg);

    if (filtered.length === 0) {
      const badge = document.createElement("p");
      badge.className = "mt-2 text-center font-mono text-[11px] text-base-content/50";
      badge.textContent =
        mode === "region"
          ? `No ${filters.status === "all" ? "" : `${filters.status} `}places logged in ${region} yet.`
          : "No places match the current filters.";
      wrap.appendChild(badge);
    }

    stageEl.replaceChildren(wrap);
  }

  function renderCharts(filtered: readonly TravelPlace[]): void {
    if (!stageEl || !deps) return;
    const { Plot } = deps;
    const containerWidth = Math.max(300, Math.round(stageEl.clientWidth || 760));
    const twoCol = containerWidth >= 660;
    const halfWidth = twoCol ? Math.floor((containerWidth - 16) / 2) : containerWidth;

    const regions = computeRegionBreakdown(filtered, filters.continent === "all");
    const countries = computeCountryBreakdown(filtered);

    const grid = document.createElement("div");
    grid.className = "grid grid-cols-1 gap-4 md:grid-cols-2";

    const makeCard = (heading: string, sublabel: string) => {
      const card = document.createElement("section");
      card.className = "rounded-xl border border-base-content/10 bg-base-200/40 p-4";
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

    const visitedRegionsCount = regions.filter((r) => r.cities > 0).length;
    const regionCard = makeCard("Places by Region", `${visitedRegionsCount} / 6 regions`);
    const regionMax = Math.max(1, ...regions.map((r) => r.cities));
    const regionSvg = Plot.plot({
      width: Math.max(240, halfWidth - 32),
      height: Math.max(160, regions.length * 32 + 32),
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
      x: { label: null, domain: [0, Math.ceil(regionMax * 1.15)], ticks: 4 },
      y: { label: null, domain: regions.map((r) => r.region), padding: 0.28 },
      marks: [
        Plot.barX(regions, {
          x: "cities",
          y: "region",
          rx: 4,
          fill: (d: (typeof regions)[number]) =>
            d.cities > 0 ? "var(--color-primary)" : "var(--color-base-content)",
          fillOpacity: (d: (typeof regions)[number]) => (d.cities > 0 ? 0.82 : 0.14),
        }),
        Plot.text(regions, {
          x: "cities",
          y: "region",
          text: (d: (typeof regions)[number]) => `${d.cities}`,
          dx: 7,
          textAnchor: "start",
          fill: (d: (typeof regions)[number]) =>
            d.cities > 0 ? "var(--color-base-content)" : "var(--color-base-content)",
          fillOpacity: (d: (typeof regions)[number]) => (d.cities > 0 ? 1 : 0.45),
          fontWeight: 500,
        }),
        Plot.tip(
          regions,
          Plot.pointerY({
            x: "cities",
            y: "region",
            fill: "var(--color-base-100)",
            stroke: "var(--color-primary)",
            title: (d: (typeof regions)[number]) =>
              d.cities === 0
                ? `${d.region}\nUnvisited`
                : `${d.region}\n${d.visited} visited${d.planned > 0 ? ` · ${d.planned} planned` : ""} · ${d.countries} ${d.countries === 1 ? "country" : "countries"}`,
          }),
        ),
      ],
    });
    regionCard.appendChild(regionSvg);
    grid.appendChild(regionCard);

    const countryCard = makeCard(
      "Places by Country",
      `${countries.length} ${countries.length === 1 ? "country" : "countries"}`,
    );
    if (countries.length === 0) {
      const empty = document.createElement("p");
      empty.className = "py-10 text-center font-mono text-xs text-base-content/50";
      empty.textContent = "No places in this filter yet.";
      countryCard.appendChild(empty);
    } else {
      const countryMax = Math.max(1, ...countries.map((c) => c.cities));
      const countrySvg = Plot.plot({
        width: Math.max(240, halfWidth - 32),
        height: Math.max(160, countries.length * 30 + 32),
        marginLeft: 108,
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
        x: { label: null, domain: [0, Math.ceil(countryMax * 1.15)], ticks: 4 },
        y: { label: null, domain: countries.map((c) => c.country), padding: 0.28 },
        marks: [
          Plot.barX(countries, {
            x: "cities",
            y: "country",
            rx: 4,
            fill: (d: (typeof countries)[number]) =>
              d.visited === 0 && d.planned > 0 ? "var(--color-accent)" : "var(--color-primary)",
            fillOpacity: 0.82,
          }),
          Plot.text(countries, {
            x: "cities",
            y: "country",
            text: (d: (typeof countries)[number]) => `${d.cities}`,
            dx: 7,
            textAnchor: "start",
            fill: "var(--color-base-content)",
            fontWeight: 500,
          }),
          Plot.tip(
            countries,
            Plot.pointerY({
              x: "cities",
              y: "country",
              fill: "var(--color-base-100)",
              stroke: "var(--color-primary)",
              title: (d: (typeof countries)[number]) =>
                `${d.country}\n${d.visited} visited${d.planned > 0 ? ` · ${d.planned} planned` : ""}`,
            }),
          ),
        ],
      });
      countryCard.appendChild(countrySvg);
    }
    grid.appendChild(countryCard);

    stageEl.replaceChildren(grid);
  }

  function renderCurrentView(): void {
    syncControlStates();
    const filtered = filterTravels(allPlaces, {
      continent: effectiveContinent(),
      status: filters.status,
    });
    updateKpis(filtered);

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
      renderMapPlot(filtered, "world", activeRegion);
    } else if (activeView === "region") {
      renderMapPlot(filtered, "region", activeRegion);
    } else {
      renderCharts(filtered);
    }
  }

  function resetFilters(): void {
    filters.continent = "all";
    filters.status = "all";
    activeRegion = "North America";
    renderCurrentView();
  }

  for (const btn of viewButtons) {
    btn.addEventListener("click", () => {
      const next = btn.dataset.travelView as ViewMode | undefined;
      if (!next || next === activeView) return;
      if (next === "region" && filters.continent !== "all") {
        activeRegion = filters.continent;
      }
      activeView = next;
      renderCurrentView();
    });
  }

  for (const btn of continentButtons) {
    btn.addEventListener("click", () => {
      const next = (btn.dataset.travelContinent ?? "all") as "all" | TravelContinent;
      if (activeView === "region") {
        if (next === "all") return;
        activeRegion = next;
        filters.continent = next;
      } else {
        filters.continent = filters.continent === next && next !== "all" ? "all" : next;
        if (filters.continent !== "all") {
          activeRegion = filters.continent;
        }
      }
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
      if (!dialog.open) return;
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
