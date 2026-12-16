(function () {
  const fare = window.AlMedioFare;
  const SETTINGS_KEY = "al-medio-settings-v1";
  const DRAFT_KEY = "al-medio-draft-v1";
  const HISTORY_KEY = "al-medio-history-v1";
  const MAX_STOPS = 8;

  const PLACES = [
    { name: "Pocitos", label: "Pocitos, Montevideo", lat: -34.9168, lon: -56.1556 },
    { name: "Centro", label: "Plaza Independencia, Montevideo", lat: -34.9064, lon: -56.1997 },
    { name: "Ciudad Vieja", label: "Puerta de la Ciudadela, Montevideo", lat: -34.9072, lon: -56.2034 },
    { name: "Tres Cruces", label: "Terminal Tres Cruces, Montevideo", lat: -34.8938, lon: -56.1664 },
    { name: "Aeropuerto", label: "Aeropuerto de Carrasco, Ruta 101", lat: -34.8378754, lon: -56.0154309 },
    { name: "Costa", label: "Costa Urbana, Ciudad de la Costa", lat: -34.8557, lon: -56.0115 },
    { name: "Punta del Este", label: "Gorlero y 20, Punta del Este", lat: -34.9654, lon: -54.9502 },
    { name: "Colonia", label: "Puerto de Colonia del Sacramento", lat: -34.4728, lon: -57.8436 },
  ];

  const TOLLS = [
    { label: "+ Telepeaje $ 181", amount: 181 },
    { label: "+ Básica $ 213", amount: 213 },
    { label: "+ Sucive $ 232", amount: 232 },
    { label: "Limpiar peaje", amount: 0, clear: true },
  ];

  const $ = (id) => document.getElementById(id);
  let map = null;
  let tiles = null;
  let line = null;
  const markers = [];
  let filling = false;
  let routeToken = 0;
  let toastTimer = 0;
  const typeTimers = new Map();
  const geoCache = new Map();

  const state = {
    stops: [],
    route: null,
    routedAt: 0,
    routeError: "",
    seenUber: null,
    seenCabify: null,
    aimMode: "middle",
    aim: 50,
    customPrice: null,
    waitMin: 0,
    toll: 0,
    extraBags: 0,
    surcharge: false,
    overrideKm: null,
    overrideMin: null,
    demandUber: 1,
    demandCabify: 1,
    settings: fare.defaultSettings(),
  };

  function uid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "s" + Math.random().toString(16).slice(2);
  }

  function blankStop() {
    return { id: uid(), query: "", label: "", lat: null, lon: null };
  }

  function cloneStop(stop) {
    return {
      id: uid(),
      query: stop.query || "",
      label: stop.label || "",
      lat: stop.lat,
      lon: stop.lon,
    };
  }

  function loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
      if (!saved) return;
      state.settings = Object.assign(fare.defaultSettings(), saved);
      state.settings.rates = Object.assign(fare.defaultRates(), saved.rates || {});
      ["economico", "confort"].forEach((cat) => {
        const base = fare.PRESETS[cat];
        const got = (saved.rates && saved.rates[cat]) || {};
        state.settings.rates[cat] = {
          uber: Object.assign({}, base.uber, got.uber || {}),
          cabify: Object.assign({}, base.cabify, got.cabify || {}),
        };
      });
    } catch (err) {
      state.settings = fare.defaultSettings();
    }
  }

  function saveSettings() {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(state.settings));
  }

  function loadDraft() {
    let draft = null;
    try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"); } catch (err) { draft = null; }
    if (!draft || !Array.isArray(draft.stops) || draft.stops.length < 2) {
      state.stops = [blankStop(), blankStop()];
      state.surcharge = autoSurcharge();
      return;
    }
    state.stops = draft.stops.slice(0, MAX_STOPS).map((stop) => ({
      id: stop.id || uid(),
      query: stop.query || "",
      label: stop.label || stop.query || "",
      lat: typeof stop.lat === "number" ? stop.lat : null,
      lon: typeof stop.lon === "number" ? stop.lon : null,
    }));
    state.seenUber = numberOrNull(draft.seenUber);
    state.seenCabify = numberOrNull(draft.seenCabify);
    state.aimMode = draft.aimMode || "middle";
    state.aim = Number.isFinite(draft.aim) ? draft.aim : 50;
    state.customPrice = numberOrNull(draft.customPrice);
    state.waitMin = Number(draft.waitMin) || 0;
    state.toll = Number(draft.toll) || 0;
    state.extraBags = Number(draft.extraBags) || 0;
    state.surcharge = typeof draft.surcharge === "boolean" ? draft.surcharge : autoSurcharge();
    state.overrideKm = numberOrNull(draft.overrideKm);
    state.overrideMin = numberOrNull(draft.overrideMin);
    state.demandUber = clamp(Number(draft.demandUber) || 1, 0.5, 5);
    state.demandCabify = clamp(Number(draft.demandCabify) || 1, 0.5, 5);
    $("note").value = draft.note || "";
  }

  function saveDraft() {
    const draft = {
      stops: state.stops,
      seenUber: state.seenUber,
      seenCabify: state.seenCabify,
      aimMode: state.aimMode,
      aim: state.aim,
      customPrice: state.customPrice,
      waitMin: state.waitMin,
      toll: state.toll,
      extraBags: state.extraBags,
      surcharge: state.surcharge,
      overrideKm: state.overrideKm,
      overrideMin: state.overrideMin,
      demandUber: state.demandUber,
      demandCabify: state.demandCabify,
      note: $("note").value,
    };
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  }

  function numberOrNull(value) {
    return typeof value === "number" && isFinite(value) ? value : null;
  }

  function clamp(n, min, max) {
    return Math.min(max, Math.max(min, n));
  }

  function autoSurcharge() {
    const now = new Date();
    const hour = now.getHours();
    return hour >= 22 || hour < 6 || now.getDay() === 0;
  }

  function formatRate(n) {
    return new Intl.NumberFormat("es-UY", { maximumFractionDigits: 2 }).format(n);
  }

  function formatCents(n) {
    if (n == null || !isFinite(n)) return "—";
    return "$ " + new Intl.NumberFormat("es-UY", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  }

  function toast(message) {
    const el = $("toast");
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  function applyTheme(theme) {
    const hour = new Date().getHours();
    const night = theme === "night" || (theme !== "day" && (hour >= 20 || hour < 7));
    document.documentElement.dataset.theme = night ? "night" : "day";
    $("theme-color").setAttribute("content", night ? "#10120f" : "#efe7da");
    $("btn-theme").textContent = night ? "Ver de día" : "Ver de noche";
    refreshTiles();
  }

  function tripMetrics() {
    const km = state.overrideKm != null ? state.overrideKm : (state.route ? state.route.meters / 1000 : null);
    const minutes = state.overrideMin != null ? state.overrideMin : (state.route ? state.route.seconds / 60 : null);
    return { km, minutes };
  }

  function currentRates() {
    return state.settings.rates[state.settings.category] || state.settings.rates.economico;
  }

  function estimates() {
    const { km, minutes } = tripMetrics();
    if (km == null || minutes == null) return null;
    const rates = currentRates();
    return {
      uber: fare.appFareDetail(rates.uber, km, minutes, state.demandUber),
      cabify: fare.appFareDetail(rates.cabify, km, minutes, state.demandCabify),
    };
  }

  function activeQuotes(est) {
    const estimate = est === undefined ? estimates() : est;
    return {
      uber: state.seenUber != null ? state.seenUber : (estimate ? estimate.uber.total : null),
      cabify: state.seenCabify != null ? state.seenCabify : (estimate ? estimate.cabify.total : null),
      uberLive: state.seenUber != null,
      cabifyLive: state.seenCabify != null,
      est: estimate,
    };
  }

  function extrasAmount() {
    const zone = fare.TAXI_ZONES[state.settings.zone] || fare.TAXI_ZONES.montevideo;
    const wait = fare.cents((Math.max(0, state.waitMin) / 60) * zone.hour);
    const bags = fare.cents(Math.max(0, state.extraBags) * zone.bag);
    const toll = fare.cents(Math.max(0, state.toll));
    return { wait, bags, toll, total: fare.cents(wait + bags + toll), zone };
  }

  function taxiNow() {
    const { km } = tripMetrics();
    if (km == null) return null;
    return fare.taxiFare({
      meters: km * 1000,
      waitMin: state.waitMin,
      extraBags: state.extraBags,
      surcharge: state.surcharge,
      zone: state.settings.zone,
    });
  }

  function compute() {
    const est = estimates();
    const quotes = activeQuotes(est);
    const aimed = fare.aimPrice({
      uber: quotes.uber,
      cabify: quotes.cabify,
      mode: state.aimMode,
      slider: state.aim,
      custom: state.customPrice,
    });
    const extra = extrasAmount();
    const raw = aimed == null ? null : aimed + extra.total;
    const total = fare.roundMoney(raw, state.settings.roundStep);
    return { quotes, aimed, extra, raw, total, taxi: taxiNow() };
  }

  function roleName(index, total) {
    if (index === 0) return "¿De dónde sale?";
    if (index === total - 1) return "¿A dónde va?";
    return "Parada " + index;
  }

  function renderStops() {
    const list = $("stops");
    list.innerHTML = "";
    state.stops.forEach((stop, index) => {
      const row = document.createElement("div");
      row.className = "stop";

      const indexEl = document.createElement("div");
      indexEl.className = "stop-index";
      indexEl.textContent = String(index + 1);

      const main = document.createElement("div");
      main.className = "stop-main";
      const role = document.createElement("span");
      role.className = "stop-role";
      role.textContent = roleName(index, state.stops.length);
      const input = document.createElement("input");
      input.value = stop.query || "";
      input.placeholder = "Calle, esquina o barrio";
      input.autocomplete = "off";
      input.spellcheck = false;
      input.setAttribute("aria-label", role.textContent);
      const box = document.createElement("div");
      box.className = "suggest";
      box.hidden = true;
      const field = document.createElement("div");
      field.className = "field";
      field.append(input, box);
      const leg = document.createElement("div");
      leg.className = "leg";
      leg.dataset.leg = String(index);
      main.append(role, field, leg);

      const actions = document.createElement("div");
      actions.className = "stop-actions";
      actions.append(iconButton("Usar donde estoy", "Usar mi ubicación en esta parada", () => useHere(stop)));
      if (state.stops.length > 2) {
        if (index > 0) actions.append(iconButton("Subir", "Subir parada", () => moveStop(index, -1)));
        if (index < state.stops.length - 1) actions.append(iconButton("Bajar", "Bajar parada", () => moveStop(index, 1)));
        actions.append(iconButton("Sacar", "Quitar parada", () => removeStop(index)));
      }

      input.addEventListener("input", () => onType(stop, input, box));
      input.addEventListener("keydown", (event) => {
        if (event.key === "Escape") box.hidden = true;
        if (event.key === "Enter") {
          const first = box.querySelector("button");
          if (first) {
            event.preventDefault();
            first.click();
          }
        }
      });

      row.append(indexEl, main, actions);
      list.appendChild(row);
    });
    renderLegs();
    $("btn-add-stop").disabled = state.stops.length >= MAX_STOPS;
  }

  function iconButton(text, label, onClick, disabled) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = text;
    button.setAttribute("aria-label", label);
    button.disabled = Boolean(disabled);
    button.addEventListener("click", onClick);
    return button;
  }

  function onType(stop, input, box) {
    const hadPoint = stop.lat != null;
    stop.query = input.value;
    stop.label = input.value;
    stop.lat = null;
    stop.lon = null;
    const query = input.value.trim();
    clearTimeout(typeTimers.get(stop.id));
    if (query.length < 3) {
      box.hidden = true;
      if (hadPoint) calculateRoute();
      else saveDraft();
      return;
    }
    saveDraft();
    typeTimers.set(stop.id, setTimeout(async () => {
      try {
        const results = await searchPlaces(query);
        if (input.value.trim() !== query) return;
        showSuggest(box, stop, input, results);
      } catch (err) {
        box.hidden = true;
      }
    }, 320));
    if (hadPoint) calculateRoute();
  }

  function showSuggest(box, stop, input, results) {
    box.innerHTML = "";
    if (!results.length) {
      box.hidden = true;
      return;
    }
    results.forEach((result) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = result.label;
      button.addEventListener("click", () => {
        stop.lat = result.lat;
        stop.lon = result.lon;
        stop.label = result.label;
        stop.query = result.label;
        input.value = result.label;
        box.hidden = true;
        calculateRoute();
      });
      box.appendChild(button);
    });
    box.hidden = false;
  }

  function moveStop(index, delta) {
    const next = index + delta;
    if (next < 0 || next >= state.stops.length) return;
    const copy = state.stops.slice();
    const [item] = copy.splice(index, 1);
    copy.splice(next, 0, item);
    state.stops = copy;
    renderStops();
    calculateRoute();
  }

  function removeStop(index) {
    if (state.stops.length <= 2) return;
    state.stops.splice(index, 1);
    renderStops();
    calculateRoute();
  }

  function addStop() {
    if (state.stops.length >= MAX_STOPS) {
      toast("El viaje acepta hasta 8 puntos.");
      return;
    }
    state.stops.push(blankStop());
    renderStops();
    const inputs = document.querySelectorAll(".stop input");
    const last = inputs[inputs.length - 1];
    if (last) last.focus();
    saveDraft();
  }

  function useHere(stop) {
    if (!navigator.geolocation) {
      toast("Este navegador no entrega la ubicación.");
      return;
    }
    toast("Buscando dónde estás…");
    navigator.geolocation.getCurrentPosition(async (pos) => {
      const lat = pos.coords.latitude;
      const lon = pos.coords.longitude;
      const label = await reverseLabel(lat, lon);
      stop.lat = lat;
      stop.lon = lon;
      stop.label = label;
      stop.query = label;
      renderStops();
      calculateRoute();
    }, () => {
      toast("No pude leer la ubicación. Revisá el permiso del navegador.");
    }, { enableHighAccuracy: true, timeout: 12000, maximumAge: 15000 });
  }

  async function reverseLabel(lat, lon) {
    try {
      const data = await fetchJson("https://photon.komoot.io/reverse?lat=" + lat + "&lon=" + lon);
      const feature = data.features && data.features[0];
      if (feature) return labelFromPhoton(feature.properties);
    } catch (err) { /* sigue el otro geocodificador */ }
    try {
      const data = await fetchJson("https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=" + lat + "&lon=" + lon + "&accept-language=es");
      if (data.display_name) return data.display_name.split(",").slice(0, 3).join(",").trim();
    } catch (err) { /* queda el texto genérico */ }
    return "Mi ubicación";
  }

  function labelFromPhoton(props) {
    const number = props.housenumber ? " " + props.housenumber : "";
    let head = props.name || "Punto";
    if (props.street && props.name && props.street !== props.name) head = props.name + ", " + props.street + number;
    else if (props.street) head = props.street + number;
    const city = props.city || props.town || props.village || props.county || props.state || "";
    return city ? head + ", " + city : head;
  }

  async function searchPlaces(query) {
    const key = query.trim().toLowerCase();
    if (geoCache.has(key)) return geoCache.get(key);
    let results = [];
    try { results = await searchPhoton(query); } catch (err) { results = []; }
    if (!results.length) {
      try { results = await searchNominatim(query); } catch (err) { results = []; }
    }
    if (results.length) geoCache.set(key, results);
    return results;
  }

  async function searchPhoton(query) {
    const url = "https://photon.komoot.io/api/?q=" + encodeURIComponent(query) + "&lat=-34.905&lon=-56.164&limit=6";
    const data = await fetchJson(url);
    return (data.features || []).filter((feature) => {
      const props = feature.properties || {};
      const code = String(props.countrycode || "").toUpperCase();
      const country = String(props.country || "").toLowerCase();
      return code === "UY" || country.indexOf("uruguay") !== -1;
    }).map((feature) => ({
      label: labelFromPhoton(feature.properties || {}),
      lat: feature.geometry.coordinates[1],
      lon: feature.geometry.coordinates[0],
    }));
  }

  async function searchNominatim(query) {
    const url = "https://nominatim.openstreetmap.org/search?q=" + encodeURIComponent(query) + "&countrycodes=uy&format=jsonv2&limit=5&accept-language=es";
    const data = await fetchJson(url);
    return (data || []).map((item) => ({
      label: String(item.display_name || "").split(",").slice(0, 3).join(",").trim(),
      lat: Number(item.lat),
      lon: Number(item.lon),
    })).filter((item) => isFinite(item.lat) && isFinite(item.lon));
  }

  async function fetchJson(url) {
    const response = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }

  function renderPlaces() {
    const wrap = $("places");
    wrap.innerHTML = "";
    PLACES.forEach((place) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = place.name;
      button.addEventListener("click", () => addPlace(place));
      wrap.appendChild(button);
    });
  }

  function addPlace(place) {
    const empty = state.stops.find((stop) => stop.lat == null);
    if (empty) {
      empty.lat = place.lat;
      empty.lon = place.lon;
      empty.label = place.label;
      empty.query = place.label;
    } else if (state.stops.length < MAX_STOPS) {
      const stop = blankStop();
      stop.lat = place.lat;
      stop.lon = place.lon;
      stop.label = place.label;
      stop.query = place.label;
      state.stops.push(stop);
    } else {
      toast("El viaje ya tiene 8 puntos.");
      return;
    }
    renderStops();
    calculateRoute();
  }

  function setExample() {
    state.stops = [
      Object.assign(blankStop(), PLACES[0]),
      Object.assign(blankStop(), PLACES[4]),
    ];
    state.stops[0].query = PLACES[0].label;
    state.stops[1].query = PLACES[4].label;
    renderStops();
    calculateRoute();
  }

  function roundTrip() {
    if (state.stops.length < 2) return;
    const first = state.stops[0];
    const last = state.stops[state.stops.length - 1];
    if (first.lat != null && last.lat === first.lat && last.lon === first.lon) {
      toast("El viaje ya vuelve al origen.");
      return;
    }
    const back = state.stops.slice(0, -1).reverse().map(cloneStop);
    if (state.stops.length + back.length > MAX_STOPS) {
      toast("La ida y vuelta no entra en 8 puntos. Sacá alguna parada.");
      return;
    }
    state.stops = state.stops.concat(back);
    renderStops();
    calculateRoute();
  }

  async function calculateRoute(quiet) {
    const token = ++routeToken;
    const missing = state.stops.some((stop) => stop.lat == null);
    const points = state.stops.filter((stop) => stop.lat != null);
    if (missing || points.length < 2) {
      state.route = null;
      state.routedAt = 0;
      const typed = state.stops.some((stop) => stop.query && stop.lat == null);
      state.routeError = typed
        ? "Tocá una dirección de la lista para elegirla."
        : "Escribí de dónde sale y a dónde va.";
      syncMetrics();
      syncMap();
      renderLegs();
      renderPrice();
      return;
    }
    state.routeError = "";
    if (!quiet) setStatus("Armando el recorrido…");
    try {
      const route = await routePoints(points);
      if (token !== routeToken) return;
      state.route = {
        meters: route.distance,
        seconds: route.duration,
        legs: (route.legs || []).map((leg) => ({ distance: leg.distance, duration: leg.duration })),
        geometry: route.geometry,
      };
      state.routedAt = Date.now();
      state.routeError = "";
    } catch (err) {
      if (token !== routeToken) return;
      if (quiet && state.route) return;
      state.route = null;
      state.routeError = "No pude armar el recorrido. En Más opciones podés escribir los kilómetros.";
    }
    syncMetrics();
    syncMap();
    renderLegs();
    renderPrice();
    $("boot").textContent = state.route
      ? "ruta " + Math.round(state.route.meters)
      : "sin-ruta";
  }

  async function routePoints(points) {
    const path = points.map((point) => point.lon + "," + point.lat).join(";");
    const query = "overview=full&geometries=geojson&steps=false";
    const urls = [
      "https://router.project-osrm.org/route/v1/driving/" + path + "?" + query,
      "https://routing.openstreetmap.de/routed-car/route/v1/driving/" + path + "?" + query,
    ];
    let lastError = null;
    for (const url of urls) {
      try {
        const data = await fetchJson(url);
        if (data.code === "Ok" && data.routes && data.routes[0]) return data.routes[0];
        lastError = new Error(data.code || "sin ruta");
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error("sin ruta");
  }

  function setStatus(text) {
    $("route-status").textContent = text;
  }

  function renderLegs() {
    document.querySelectorAll("[data-leg]").forEach((el) => {
      const index = Number(el.dataset.leg);
      const leg = state.route && state.route.legs ? state.route.legs[index - 1] : null;
      el.textContent = !leg || index === 0
        ? ""
        : "Tramo: " + fare.formatKm(leg.distance / 1000) + " · " + fare.formatMin(leg.duration / 60);
    });
  }

  function syncMetrics() {
    const { km, minutes } = tripMetrics();
    filling = true;
    $("km").value = km == null ? "" : String(Math.round(km * 10) / 10).replace(".", ",");
    $("minutes").value = minutes == null ? "" : String(Math.round(minutes));
    filling = false;
    $("use-route").hidden = state.overrideKm == null && state.overrideMin == null;
    if (state.route) {
      const legs = state.stops.length - 1;
    setStatus(fare.formatKm(state.route.meters / 1000) + " · " + fare.formatMin(state.route.seconds / 60) + " · " + legs + (legs === 1 ? " tramo" : " tramos"));
    } else if (state.routeError) {
      setStatus(state.routeError);
    }
  }

  function initMap() {
    if (!window.L) {
      $("map-fallback").hidden = false;
      return;
    }
    map = L.map("map", { zoomControl: true, attributionControl: true }).setView([-34.9, -56.17], 12);
    refreshTiles();
    setTimeout(() => { if (map) map.invalidateSize(); }, 250);
  }

  function refreshTiles() {
    if (!map || !window.L) return;
    const night = document.documentElement.dataset.theme === "night";
    const url = night
      ? "https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png"
      : "https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png";
    if (tiles) map.removeLayer(tiles);
    tiles = L.tileLayer(url, {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap &copy; CARTO",
    }).addTo(map);
    syncMap();
  }

  function syncMap() {
    if (!map || !window.L) return;
    markers.splice(0).forEach((marker) => marker.remove());
    state.stops.forEach((stop, index) => {
      if (stop.lat == null) return;
      const icon = L.divIcon({
        className: "pin",
        html: String(index + 1),
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      markers.push(L.marker([stop.lat, stop.lon], { icon, title: stop.label || "" }).addTo(map));
    });
    if (line) {
      map.removeLayer(line);
      line = null;
    }
    if (state.route && state.route.geometry) {
      try {
        line = L.geoJSON(state.route.geometry, {
          style: { color: "#e07a14", weight: 5, opacity: 0.95 },
        }).addTo(map);
        const bounds = line.getBounds();
        if (bounds.isValid()) map.fitBounds(bounds.pad(0.18));
      } catch (err) {
        line = null;
      }
    }
    if (!line) {
      const points = state.stops.filter((stop) => stop.lat != null);
      if (points.length === 1) map.setView([points[0].lat, points[0].lon], 14);
      else if (points.length > 1) map.fitBounds(L.latLngBounds(points.map((stop) => [stop.lat, stop.lon])).pad(0.25));
    }
  }

  function renderPrice() {
    const result = compute();
    const quotes = result.quotes;
    const kicker = priceKicker(quotes);
    $("price-kicker").textContent = kicker;
    $("dock-kicker").textContent = kicker;
    $("hero-price").textContent = fare.formatMoney(result.total);
    $("dock-price").textContent = fare.formatMoney(result.total);
    $("hero-note").textContent = priceNote(quotes);
    renderLiveQuotes(quotes);
    renderCompare(result);
    renderEstimateHints(quotes);
    renderAim(quotes);
    renderPresets();
    renderReceipt(result);
    renderEstimateDetail(quotes);
    saveDraft();
  }

  function priceKicker(quotes) {
    if (quotes.uber == null && quotes.cabify == null) return "Todavía sin precio";
    const names = {
      middle: "El del medio",
      uber: "Igual que Uber",
      cabify: "Igual que Cabify",
      undercut: "Un poco más barato",
      custom: "El precio que escribiste",
      slider: "Entre los dos",
    };
    return names[state.aimMode] || "Tu precio";
  }

  function priceNote(quotes) {
    if (quotes.uber == null && quotes.cabify == null) return "Primero escribí de dónde sale y a dónde va.";
    if (quotes.uberLive && quotes.cabifyLive) return "Este es el precio para decirle al pasajero.";
    if (quotes.uberLive) return "Uber quedó con el número que escribiste. Cabify sigue el recorrido.";
    if (quotes.cabifyLive) return "Cabify quedó con el número que escribiste. Uber sigue el recorrido.";
    return "Uber y Cabify se actualizan con los kilómetros y los minutos de este viaje.";
  }

  function renderLiveQuotes(quotes) {
    setLiveQuote("uber", quotes.uber, quotes.uberLive, Boolean(quotes.est));
    setLiveQuote("cabify", quotes.cabify, quotes.cabifyLive, Boolean(quotes.est));
  }

  function setLiveQuote(which, amount, typed, ready) {
    const price = $("quote-" + which);
    const caption = $("quote-" + which + "-cap");
    if (!price || !caption) return;
    price.textContent = amount == null ? "—" : fare.formatMoney(amount);
    if (amount == null) {
      price.dataset.source = "wait";
      caption.textContent = "Esperando el recorrido";
      return;
    }
    if (typed) {
      price.dataset.source = "typed";
      caption.textContent = "Número que escribiste";
      return;
    }
    price.dataset.source = ready ? "auto" : "wait";
    caption.textContent = "Se actualiza con el recorrido";
  }

  function renderCompare(result) {
    const box = $("compare");
    box.innerHTML = "";
    if (result.total == null) return;
    [diffPhrase(result.total, result.quotes.uber, "Uber"), diffPhrase(result.total, result.quotes.cabify, "Cabify")]
      .filter(Boolean)
      .forEach((text) => {
        const span = document.createElement("span");
        span.textContent = text;
        box.appendChild(span);
      });
  }

  function diffPhrase(total, other, name) {
    if (other == null) return "";
    const delta = Math.round(total - other);
    if (Math.abs(delta) < 1) return "Igual que " + name;
    if (delta < 0) return fare.formatMoney(Math.abs(delta)) + " menos que " + name;
    return fare.formatMoney(delta) + " más que " + name;
  }

  function renderEstimateHints(quotes) {
    const uberHint = $("est-uber");
    const cabifyHint = $("est-cabify");
    uberHint.hidden = !(quotes.est && quotes.uberLive);
    cabifyHint.hidden = !(quotes.est && quotes.cabifyLive);
    if (quotes.est && quotes.uberLive) uberHint.textContent = "Volver a actualizar Uber con el recorrido";
    if (quotes.est && quotes.cabifyLive) cabifyHint.textContent = "Volver a actualizar Cabify con el recorrido";
  }

  function renderAim(quotes) {
    const two = quotes.uber != null && quotes.cabify != null;
    const slider = $("aim");
    slider.disabled = !two;
    if (state.aimMode === "uber") state.aim = 0;
    if (state.aimMode === "cabify") state.aim = 100;
    if (state.aimMode === "middle") state.aim = 50;
    if (state.aimMode === "slider" || state.aimMode === "uber" || state.aimMode === "cabify" || state.aimMode === "middle") {
      slider.value = String(state.aim);
    } else if (two && resultAmount(quotes) != null) {
      const span = quotes.cabify - quotes.uber;
      const visual = span === 0 ? 50 : Math.round(((resultAmount(quotes) - quotes.uber) / span) * 100);
      slider.value = String(clamp(visual, 0, 100));
    }
    $("aim-left").textContent = quotes.uber == null ? "Uber" : "Uber " + fare.formatMoney(quotes.uber);
    $("aim-right").textContent = quotes.cabify == null ? "Cabify" : "Cabify " + fare.formatMoney(quotes.cabify);
  }

  function resultAmount(quotes) {
    return fare.aimPrice({
      uber: quotes.uber,
      cabify: quotes.cabify,
      mode: state.aimMode,
      slider: state.aim,
      custom: state.customPrice,
    });
  }

  function releaseQuote(which) {
    if (which === "uber") {
      state.seenUber = null;
      $("seen-uber").value = "";
      toast("Uber vuelve a actualizarse con el recorrido.");
    } else {
      state.seenCabify = null;
      $("seen-cabify").value = "";
      toast("Cabify vuelve a actualizarse con el recorrido.");
    }
    renderPrice();
  }

  function renderPresets() {
    document.querySelectorAll("button[data-mode]").forEach((button) => {
      button.setAttribute("aria-pressed", button.dataset.mode === state.aimMode ? "true" : "false");
    });
    document.querySelectorAll("#round-chips button").forEach((button) => {
      button.setAttribute("aria-pressed", Number(button.dataset.step) === Number(state.settings.roundStep) ? "true" : "false");
    });
  }

  function renderReceipt(result) {
    const box = $("receipt");
    box.innerHTML = "";
    const quotes = result.quotes;
    if (quotes.uber != null) {
      addRow(box, (quotes.uberLive ? "Uber, el número que escribiste" : "Uber según el recorrido"), fare.formatMoney(quotes.uber));
    }
    if (quotes.cabify != null) {
      addRow(box, (quotes.cabifyLive ? "Cabify, el número que escribiste" : "Cabify según el recorrido"), fare.formatMoney(quotes.cabify));
    }
    if (result.aimed != null) addRow(box, "Precio apuntado", fare.formatMoney(result.aimed));
    if (result.extra.wait > 0) addRow(box, "Espera " + state.waitMin + " min", fare.formatMoney(result.extra.wait));
    if (result.extra.toll > 0) addRow(box, "Peaje", fare.formatMoney(result.extra.toll));
    if (result.extra.bags > 0) addRow(box, "Valijas extra", fare.formatMoney(result.extra.bags));
    if (result.raw != null && result.total != null && Math.round(result.raw) !== result.total) {
      addRow(box, "Redondeo", fare.formatMoney(result.total - result.raw));
    }
    addRow(box, "A cobrar", fare.formatMoney(result.total), true);

    if (result.taxi) {
      const title = document.createElement("div");
      title.className = "section";
      title.textContent = "Taxímetro " + result.taxi.zone.name;
      box.appendChild(title);
      addRow(box, "Bajada (" + result.taxi.zone.includedM + " m)", formatCents(result.taxi.zone.flag));
      if (result.taxi.fichas) {
        addRow(box, result.taxi.fichas + " fichas × $ " + formatRate(result.taxi.zone.ficha), formatCents(result.taxi.distanceFare - result.taxi.zone.flag));
      }
      if (result.taxi.waitFare) addRow(box, "Espera", formatCents(result.taxi.waitFare));
      if (result.taxi.bagFare) addRow(box, "Valijas", formatCents(result.taxi.bagFare));
      if (result.taxi.surchargeAmount) addRow(box, "Recargo 20%", formatCents(result.taxi.surchargeAmount));
      addRow(box, "Total taxímetro", formatCents(result.taxi.total), true);
    }

    const keep = clamp(Number(state.settings.platformKeep) || 0, 0, 100);
    const take = document.createElement("div");
    take.className = "section";
    take.textContent = "Lo que te queda";
    box.appendChild(take);
    addTake(box, "Cobro directo", result.total);
    if (quotes.uber != null) addTake(box, (quotes.uberLive ? "Por Uber" : "Por la estimación Uber") + " al " + keep + "%", quotes.uber * keep / 100);
    if (quotes.cabify != null) addTake(box, (quotes.cabifyLive ? "Por Cabify" : "Por la estimación Cabify") + " al " + keep + "%", quotes.cabify * keep / 100);
  }

  function addRow(parent, label, value, strong) {
    const row = document.createElement("div");
    row.className = strong ? "row strong" : "row";
    const a = document.createElement("span");
    a.textContent = label;
    const b = document.createElement("span");
    b.textContent = value;
    row.append(a, b);
    parent.appendChild(row);
  }

  function addTake(parent, label, amount) {
    const row = document.createElement("div");
    row.className = "take";
    const a = document.createElement("span");
    a.textContent = label;
    const b = document.createElement("span");
    b.textContent = fare.formatMoney(amount);
    row.append(a, b);
    parent.appendChild(row);
  }

  function renderEstimateDetail(quotes) {
    const box = $("estimate-detail");
    box.innerHTML = "";
    if (!quotes.est) {
      const p = document.createElement("p");
      p.className = "hint";
      p.textContent = "Cuando haya kilómetros y minutos, ves el desglose.";
      box.appendChild(p);
      return;
    }
    detailBlock(box, "Uber", quotes.est.uber);
    detailBlock(box, "Cabify", quotes.est.cabify);
  }

  function detailBlock(parent, name, detail) {
    const title = document.createElement("div");
    title.className = "section";
    title.textContent = name;
    parent.appendChild(title);
    addRow(parent, "Bajada", fare.formatMoney(detail.base));
    addRow(parent, "Kilómetros", fare.formatMoney(detail.kmCost));
    addRow(parent, "Minutos", fare.formatMoney(detail.minCost));
    if (detail.appliedMinimum) addRow(parent, "Mínimo aplicado", fare.formatMoney(detail.minimum));
    if (detail.demand !== 1) addRow(parent, "Demanda × " + formatRate(detail.demand), "");
    addRow(parent, "Estimación", fare.formatMoney(detail.total), true);
    const use = document.createElement("button");
    use.type = "button";
    use.className = "text-btn";
    use.textContent = "Dejar fijo " + fare.formatMoney(detail.total) + " en " + name;
    use.addEventListener("click", () => {
      if (name === "Uber") {
        state.seenUber = detail.total;
        $("seen-uber").value = String(Math.round(detail.total));
      } else {
        state.seenCabify = detail.total;
        $("seen-cabify").value = String(Math.round(detail.total));
      }
      renderPrice();
      toast(name + " queda fijo en ese número.");
    });
    parent.appendChild(use);
  }

  function quoteText(result) {
    const lines = [];
    const name = state.settings.driverName.trim();
    if (name) lines.push(name);
    lines.push("Viaje");
    lines.push("");
    state.stops.forEach((stop, index) => {
      lines.push((index + 1) + ". " + (stop.label || stop.query || "Sin definir"));
    });
    const metrics = tripMetrics();
    if (metrics.km != null && metrics.minutes != null) {
      lines.push("");
      lines.push(fare.formatKm(metrics.km) + " · " + fare.formatMin(metrics.minutes));
    }
    if (result.total != null) {
      lines.push("");
      lines.push("Precio: " + fare.formatMoney(result.total));
    }
    if (state.toll > 0) lines.push("Incluye peaje " + fare.formatMoney(state.toll) + ".");
    if (state.waitMin > 0) lines.push("Incluye " + state.waitMin + " min de espera.");
    const note = $("note").value.trim();
    if (note) {
      lines.push("");
      lines.push(note);
    }
    return lines.join("\n");
  }

  async function copyQuote() {
    const result = compute();
    if (result.total == null) {
      toast("Todavía no hay un precio para copiar.");
      return;
    }
    const text = quoteText(result);
    const ok = await copyText(text);
    toast(ok ? "Mensaje copiado." : "No pude copiar. Seleccioná el texto a mano.");
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (err) {
      const area = document.createElement("textarea");
      area.value = text;
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      area.remove();
      return ok;
    }
  }

  function openWhatsApp() {
    const result = compute();
    if (result.total == null) {
      toast("Todavía no hay un precio para enviar.");
      return;
    }
    const url = "https://wa.me/?text=" + encodeURIComponent(quoteText(result));
    const opened = window.open(url, "_blank", "noopener");
    if (!opened) toast("El navegador bloqueó WhatsApp. Copiá el mensaje y pegalo.");
  }

  function saveHistory() {
    const result = compute();
    if (result.total == null) {
      toast("Todavía no hay un precio para guardar.");
      return;
    }
    const item = {
      id: uid(),
      at: new Date().toISOString(),
      total: result.total,
      from: state.stops[0].label || state.stops[0].query || "Origen",
      to: state.stops[state.stops.length - 1].label || state.stops[state.stops.length - 1].query || "Destino",
      draft: JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}"),
    };
    const history = loadHistory();
    history.unshift(item);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 40)));
    toast("Viaje guardado.");
  }

  function loadHistory() {
    try {
      const items = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      return Array.isArray(items) ? items : [];
    } catch (err) {
      return [];
    }
  }

  function renderHistory() {
    const list = $("history-list");
    list.innerHTML = "";
    const items = loadHistory();
    if (!items.length) {
      const p = document.createElement("p");
      p.className = "hint";
      p.textContent = "Cuando guardes un viaje, queda en este teléfono.";
      list.appendChild(p);
      return;
    }
    items.forEach((item) => {
      const row = document.createElement("div");
      row.className = "hist-item";
      const open = document.createElement("button");
      open.type = "button";
      open.className = "open";
      const title = document.createElement("strong");
      title.textContent = item.from + " → " + item.to;
      const meta = document.createElement("small");
      const when = new Date(item.at);
      meta.textContent = when.toLocaleString("es-UY", { dateStyle: "short", timeStyle: "short" });
      open.append(title, meta);
      open.addEventListener("click", () => restoreHistory(item));
      const side = document.createElement("div");
      const price = document.createElement("div");
      price.className = "hist-price";
      price.textContent = fare.formatMoney(item.total);
      const del = document.createElement("button");
      del.type = "button";
      del.className = "text-btn";
      del.textContent = "Borrar";
      del.addEventListener("click", () => {
        const next = loadHistory().filter((entry) => entry.id !== item.id);
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
        renderHistory();
      });
      side.append(price, del);
      row.append(open, side);
      list.appendChild(row);
    });
  }

  function restoreHistory(item) {
    if (!item.draft) return;
    localStorage.setItem(DRAFT_KEY, JSON.stringify(item.draft));
    loadDraft();
    fillControlsFromState();
    renderStops();
    $("history").close();
    calculateRoute();
    toast("Viaje cargado.");
  }

  function fillControlsFromState() {
    filling = true;
    $("seen-uber").value = state.seenUber == null ? "" : String(Math.round(state.seenUber));
    $("seen-cabify").value = state.seenCabify == null ? "" : String(Math.round(state.seenCabify));
    $("custom-price").value = state.customPrice == null ? "" : String(Math.round(state.customPrice));
    $("aim").value = String(state.aim);
    $("wait").value = String(state.waitMin || 0);
    $("toll").value = state.toll ? String(state.toll).replace(".", ",") : "0";
    $("bags").value = String(state.extraBags || 0);
    $("surcharge").checked = state.surcharge;
    $("demand-uber").value = String(state.demandUber);
    $("demand-cabify").value = String(state.demandCabify);
    $("category").value = state.settings.category;
    $("zone").value = state.settings.zone;
    filling = false;
  }

  function newTrip() {
    const dirty = state.stops.some((stop) => stop.query) || state.seenUber != null || state.seenCabify != null;
    if (dirty && !window.confirm("¿Empezar un viaje nuevo?")) return;
    state.stops = [blankStop(), blankStop()];
    state.route = null;
    state.routeError = "";
    state.seenUber = null;
    state.seenCabify = null;
    state.aimMode = "middle";
    state.aim = 50;
    state.customPrice = null;
    state.waitMin = 0;
    state.toll = 0;
    state.extraBags = 0;
    state.surcharge = autoSurcharge();
    state.overrideKm = null;
    state.overrideMin = null;
    $("note").value = "";
    fillControlsFromState();
    renderStops();
    syncMap();
    syncMetrics();
    renderPrice();
  }

  function pointsReady() {
    return state.stops.length >= 2 && state.stops.every((stop) => stop.lat != null);
  }

  function openUber() {
    if (!pointsReady()) {
      toast("Primero ubicá origen y destino.");
      return;
    }
    const origin = state.stops[0];
    const dest = state.stops[state.stops.length - 1];
    const pairs = [
      ["action", "setPickup"],
      ["pickup[latitude]", String(origin.lat)],
      ["pickup[longitude]", String(origin.lon)],
      ["pickup[nickname]", origin.label || "Origen"],
      ["dropoff[latitude]", String(dest.lat)],
      ["dropoff[longitude]", String(dest.lon)],
      ["dropoff[nickname]", dest.label || "Destino"],
    ];
    state.stops.slice(1, -1).forEach((stop, index) => {
      pairs.push(["waypoint[" + index + "][latitude]", String(stop.lat)]);
      pairs.push(["waypoint[" + index + "][longitude]", String(stop.lon)]);
      pairs.push(["waypoint[" + index + "][nickname]", stop.label || "Parada"]);
    });
    const query = pairs.map(([key, value]) => key + "=" + encodeURIComponent(value)).join("&");
    window.open("https://m.uber.com/ul/?" + query, "_blank", "noopener");
  }

  async function copyForCabify() {
    const lines = state.stops.map((stop, index) => (index + 1) + ". " + (stop.label || stop.query || "Sin ubicar"));
    const ok = await copyText(lines.join("\n"));
    if (ok) toast("Paradas copiadas. Pegálas en Cabify.");
    window.open("https://cabify.com/uy", "_blank", "noopener");
  }

  function openGoogleMaps() {
    const points = state.stops.filter((stop) => stop.lat != null);
    if (points.length < 2) {
      toast("Ubicá al menos origen y destino.");
      return;
    }
    const origin = points[0];
    const dest = points[points.length - 1];
    const mids = points.slice(1, -1).map((stop) => stop.lat + "," + stop.lon).join("|");
    let url = "https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=" + origin.lat + "," + origin.lon + "&destination=" + dest.lat + "," + dest.lon;
    if (mids) url += "&waypoints=" + encodeURIComponent(mids);
    window.open(url, "_blank", "noopener");
  }

  function fillSelects() {
    const category = $("category");
    category.innerHTML = "";
    [["economico", "Económico"], ["confort", "Confort"]].forEach(([value, label]) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = label;
      category.appendChild(option);
    });
    const zone = $("zone");
    zone.innerHTML = "";
    Object.keys(fare.TAXI_ZONES).forEach((key) => {
      const option = document.createElement("option");
      option.value = key;
      option.textContent = fare.TAXI_ZONES[key].name;
      zone.appendChild(option);
    });
    const tolls = $("toll-chips");
    tolls.innerHTML = "";
    TOLLS.forEach((toll) => {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = toll.label;
      button.addEventListener("click", () => {
        state.toll = toll.clear ? 0 : fare.cents(state.toll + toll.amount);
        $("toll").value = String(state.toll).replace(".", ",");
        renderPrice();
      });
      tolls.appendChild(button);
    });
  }

  function fillSettingsForm() {
    const cat = state.settings.category;
    const rates = state.settings.rates[cat];
    $("set-cat-title").textContent = cat === "confort" ? "Categoría Confort" : "Categoría Económico";
    $("set-name").value = state.settings.driverName || "";
    $("set-theme").value = state.settings.theme || "auto";
    $("set-keep").value = String(state.settings.platformKeep);
    writeRate("uber", rates.uber);
    writeRate("cabify", rates.cabify);
    $("cal-msg").textContent = "";
  }

  function writeRate(name, rate) {
    $("set-" + name + "-base").value = String(rate.base);
    $("set-" + name + "-km").value = String(rate.perKm);
    $("set-" + name + "-min").value = String(rate.perMin);
    $("set-" + name + "-minimum").value = String(rate.minimum);
  }

  function readRate(name, previous) {
    return {
      base: readNum("set-" + name + "-base", previous.base),
      perKm: readNum("set-" + name + "-km", previous.perKm),
      perMin: readNum("set-" + name + "-min", previous.perMin),
      minimum: readNum("set-" + name + "-minimum", previous.minimum),
    };
  }

  function readNum(id, fallback) {
    const value = fare.parseMoney($(id).value);
    return value == null ? fallback : value;
  }

  function saveSettingsForm() {
    const cat = state.settings.category;
    const rates = state.settings.rates[cat];
    rates.uber = readRate("uber", rates.uber);
    rates.cabify = readRate("cabify", rates.cabify);
    state.settings.driverName = $("set-name").value.trim().slice(0, 40);
    state.settings.theme = $("set-theme").value;
    const keep = fare.parseMoney($("set-keep").value);
    state.settings.platformKeep = keep == null ? 64 : clamp(keep, 0, 100);
    saveSettings();
    applyTheme(state.settings.theme);
    renderPrice();
    $("settings").close();
    toast("Tarifas guardadas.");
  }

  function calibrate(which) {
    const cat = state.settings.category;
    const edited = readRate(which, state.settings.rates[cat][which]);
    const demand = which === "uber" ? state.demandUber : state.demandCabify;
    const result = fare.calibratePerKm(
      edited,
      fare.parseMoney($("cal-" + which + "-km").value),
      fare.parseMoney($("cal-" + which + "-min").value) || 0,
      fare.parseMoney($("cal-" + which + "-price").value),
      demand
    );
    if (!result.ok) {
      $("cal-msg").textContent = result.reason;
      return;
    }
    edited.perKm = result.perKm;
    state.settings.rates[cat][which] = edited;
    $("set-" + which + "-km").value = String(result.perKm);
    saveSettings();
    renderPrice();
    $("cal-msg").textContent = "Quedó en $ " + formatRate(result.perKm) + " por km y ya quedó guardado.";
  }

  function bind() {
    $("btn-add-stop").addEventListener("click", addStop);
    $("btn-example").addEventListener("click", setExample);
    $("btn-return").addEventListener("click", roundTrip);
    $("btn-gmaps").addEventListener("click", openGoogleMaps);
    $("btn-uber").addEventListener("click", openUber);
    $("btn-cabify").addEventListener("click", copyForCabify);
    $("btn-copy").addEventListener("click", copyQuote);
    $("dock-copy").addEventListener("click", openWhatsApp);
    $("est-uber").addEventListener("click", () => releaseQuote("uber"));
    $("est-cabify").addEventListener("click", () => releaseQuote("cabify"));
    $("btn-wa").addEventListener("click", openWhatsApp);
    $("btn-save").addEventListener("click", saveHistory);
    $("btn-new").addEventListener("click", newTrip);
    $("use-route").addEventListener("click", () => {
      state.overrideKm = null;
      state.overrideMin = null;
      syncMetrics();
      renderPrice();
    });
    $("btn-theme").addEventListener("click", () => {
      const night = document.documentElement.dataset.theme === "night";
      state.settings.theme = night ? "day" : "night";
      saveSettings();
      applyTheme(state.settings.theme);
    });
    $("btn-settings").addEventListener("click", () => {
      fillSettingsForm();
      $("settings").showModal();
    });
    $("set-close").addEventListener("click", () => $("settings").close());
    $("set-save").addEventListener("click", saveSettingsForm);
    $("set-reset").addEventListener("click", () => {
      if (!window.confirm("¿Volver a los valores de ejemplo de Uber y Cabify?")) return;
      state.settings.rates = fare.defaultRates();
      fillSettingsForm();
      saveSettings();
      renderPrice();
      toast("Volvieron los valores de ejemplo.");
    });
    $("cal-uber").addEventListener("click", () => calibrate("uber"));
    $("cal-cabify").addEventListener("click", () => calibrate("cabify"));
    $("btn-history").addEventListener("click", () => {
      renderHistory();
      $("history").showModal();
    });
    $("hist-close").addEventListener("click", () => $("history").close());
    $("hist-clear").addEventListener("click", () => {
      if (!loadHistory().length) return;
      if (!window.confirm("¿Borrar todos los viajes guardados?")) return;
      localStorage.removeItem(HISTORY_KEY);
      renderHistory();
    });

    $("seen-uber").addEventListener("input", () => {
      state.seenUber = fare.parseMoney($("seen-uber").value);
      renderPrice();
    });
    $("seen-cabify").addEventListener("input", () => {
      state.seenCabify = fare.parseMoney($("seen-cabify").value);
      renderPrice();
    });
    $("custom-price").addEventListener("input", () => {
      state.customPrice = fare.parseMoney($("custom-price").value);
      state.aimMode = state.customPrice == null ? "slider" : "custom";
      renderPrice();
    });
    $("aim").addEventListener("input", () => {
      state.aimMode = "slider";
      state.aim = Number($("aim").value);
      state.customPrice = null;
      $("custom-price").value = "";
      renderPrice();
    });
    document.querySelectorAll("button[data-mode]").forEach((button) => {
      button.addEventListener("click", () => {
        state.aimMode = button.dataset.mode;
        if (state.aimMode !== "custom") {
          state.customPrice = null;
          $("custom-price").value = "";
        } else {
          $("custom-price").focus();
        }
        renderPrice();
      });
    });
    document.querySelectorAll("#round-chips button").forEach((button) => {
      button.addEventListener("click", () => {
        state.settings.roundStep = Number(button.dataset.step);
        saveSettings();
        renderPrice();
      });
    });
    $("wait").addEventListener("input", () => {
      state.waitMin = Math.max(0, Math.round(fare.parseMoney($("wait").value) || 0));
      renderPrice();
    });
    $("toll").addEventListener("input", () => {
      state.toll = fare.parseMoney($("toll").value) || 0;
      renderPrice();
    });
    $("bags").addEventListener("input", () => {
      state.extraBags = Math.max(0, Math.round(fare.parseMoney($("bags").value) || 0));
      renderPrice();
    });
    $("surcharge").addEventListener("change", () => {
      state.surcharge = $("surcharge").checked;
      renderPrice();
    });
    $("km").addEventListener("input", () => {
      if (filling) return;
      state.overrideKm = fare.parseMoney($("km").value);
      $("use-route").hidden = false;
      renderPrice();
    });
    $("minutes").addEventListener("input", () => {
      if (filling) return;
      state.overrideMin = fare.parseMoney($("minutes").value);
      $("use-route").hidden = false;
      renderPrice();
    });
    $("km").addEventListener("blur", () => { if (state.overrideKm == null) syncMetrics(); });
    $("minutes").addEventListener("blur", () => { if (state.overrideMin == null) syncMetrics(); });
    $("category").addEventListener("change", () => {
      state.settings.category = $("category").value;
      saveSettings();
      renderPrice();
    });
    $("zone").addEventListener("change", () => {
      state.settings.zone = $("zone").value;
      saveSettings();
      renderPrice();
    });
    $("demand-uber").addEventListener("input", () => {
      state.demandUber = clamp(Number($("demand-uber").value) || 1, 0.5, 5);
      renderPrice();
    });
    $("demand-cabify").addEventListener("input", () => {
      state.demandCabify = clamp(Number($("demand-cabify").value) || 1, 0.5, 5);
      renderPrice();
    });
    $("note").addEventListener("input", saveDraft);
    document.addEventListener("click", (event) => {
      if (!event.target.closest(".stop")) {
        document.querySelectorAll(".suggest").forEach((box) => { box.hidden = true; });
      }
    });
    $("settings-form").addEventListener("submit", (event) => event.preventDefault());
  }

  function boot() {
    loadSettings();
    if (location.protocol === "file:") $("file-banner").hidden = false;
    fillSelects();
    loadDraft();
    fillControlsFromState();
    applyTheme(state.settings.theme);
    renderPlaces();
    renderStops();
    initMap();
    bind();
    const demo = new URLSearchParams(location.search).get("demo") === "1";
    const located = state.stops.every((stop) => stop.lat != null) && state.stops.filter((stop) => stop.lat != null).length >= 2;
    if (demo) setExample();
    else if (located) calculateRoute();
    else {
      syncMetrics();
      renderPrice();
      $("boot").textContent = "listo";
    }
    if ("serviceWorker" in navigator && location.protocol !== "file:") {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }
    showPhoneLink();
    setInterval(refreshRouteIfDue, 120000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) refreshRouteIfDue();
    });
  }

  function refreshRouteIfDue() {
    if (document.hidden) return;
    if (state.overrideKm != null || state.overrideMin != null) return;
    const ready = state.stops.length >= 2 && state.stops.every((stop) => stop.lat != null);
    if (!ready) return;
    if (state.routedAt && Date.now() - state.routedAt < 90000) return;
    calculateRoute(true);
  }

  async function showPhoneLink() {
    const host = location.hostname;
    if (host !== "127.0.0.1" && host !== "localhost") return;
    const banner = $("phone-banner");
    if (!banner) return;
    try {
      const data = await fetchJson("/red");
      const url = data.urls && data.urls[0];
      if (!url) return;
      banner.hidden = false;
      banner.textContent = "";
      const title = document.createElement("strong");
      title.textContent = "En el celular";
      const line = document.createElement("span");
      line.textContent = "Conectate al mismo Wi-Fi y abrí " + url;
      banner.append(title, line);
    } catch (err) {
      banner.hidden = true;
    }
  }

  boot();
})();
