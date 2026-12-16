/* Tarifas para Al Medio.
   Taxímetro: Resolución del MEF N.º 111/026, 30 de junio de 2026.
   Uber y Cabify no publican una tarifa fija: PRESETS es un modelo editable. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.AlMedioFare = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const TAXI_ZONES = {
    montevideo: {
      id: "montevideo",
      name: "Montevideo",
      flag: 70.95,
      includedM: 100,
      ficha: 4.13,
      fichaM: 100,
      hour: 632.97,
      bag: 29.04,
    },
    maldonado: {
      id: "maldonado",
      name: "Maldonado",
      flag: 90.45,
      includedM: 700,
      ficha: 13,
      fichaM: 140,
      hour: 700.58,
      bag: 32.28,
    },
    carrasco: {
      id: "carrasco",
      name: "Aeropuerto de Carrasco",
      flag: 75.26,
      includedM: 700,
      ficha: 12.6,
      fichaM: 110,
      hour: 701.33,
      bag: 32.28,
    },
    canelones: {
      id: "canelones",
      name: "Canelones, Colonia y San José",
      flag: 81.11,
      includedM: 700,
      ficha: 11.67,
      fichaM: 140,
      hour: 627.89,
      bag: 28.89,
    },
    salto: {
      id: "salto",
      name: "Salto",
      flag: 99.63,
      includedM: 250,
      ficha: 5.76,
      fichaM: 100,
      hour: 624.27,
      bag: 28.62,
    },
    tacuarembo: {
      id: "tacuarembo",
      name: "Tacuarembó",
      flag: 85.47,
      includedM: 700,
      ficha: 9.56,
      fichaM: 140,
      hour: 658.17,
      bag: 29.27,
    },
    interior: {
      id: "interior",
      name: "Resto del país",
      flag: 71.57,
      includedM: 250,
      ficha: 4.19,
      fichaM: 100,
      hour: 638.36,
      bag: 29.27,
    },
  };

  const PRESETS = {
    economico: {
      uber: { base: 75, perKm: 28, perMin: 5.5, minimum: 180 },
      cabify: { base: 90, perKm: 36, perMin: 0, minimum: 190 },
    },
    confort: {
      uber: { base: 110, perKm: 38, perMin: 7.5, minimum: 260 },
      cabify: { base: 130, perKm: 46, perMin: 0, minimum: 280 },
    },
  };

  function cents(n) {
    return Math.round((n + Number.EPSILON) * 100) / 100;
  }

  function defaultRates() {
    return JSON.parse(JSON.stringify(PRESETS));
  }

  function defaultSettings() {
    return {
      theme: "auto",
      zone: "montevideo",
      category: "economico",
      roundStep: 10,
      platformKeep: 64,
      driverName: "",
      rates: defaultRates(),
    };
  }

  function taxiFare({ meters, waitMin = 0, extraBags = 0, surcharge = false, zone }) {
    const z = TAXI_ZONES[zone] || TAXI_ZONES.montevideo;
    const distance = Math.max(0, Number(meters) || 0);
    const extraM = Math.max(0, distance - z.includedM);
    const fichas = extraM === 0 ? 0 : Math.ceil(extraM / z.fichaM - 1e-9);
    const distanceFare = cents(z.flag + fichas * z.ficha);
    const waitFare = cents((Math.max(0, Number(waitMin) || 0) / 60) * z.hour);
    const bagFare = cents(Math.max(0, Number(extraBags) || 0) * z.bag);
    const sub = cents(distanceFare + waitFare + bagFare);
    const total = surcharge ? cents(sub * 1.2) : sub;
    return {
      zone: z,
      fichas,
      distanceFare,
      waitFare,
      bagFare,
      sub,
      surchargeAmount: cents(total - sub),
      total,
    };
  }

  function appFareDetail(rate, km, minutes, demand) {
    const d = demand > 0 ? Number(demand) : 1;
    const distance = Math.max(0, Number(km) || 0);
    const mins = Math.max(0, Number(minutes) || 0);
    const base = Number(rate.base) || 0;
    const kmCost = cents(distance * (Number(rate.perKm) || 0));
    const minCost = cents(mins * (Number(rate.perMin) || 0));
    const variable = cents(base + kmCost + minCost);
    const minimum = Number(rate.minimum) || 0;
    const appliedMinimum = variable < minimum;
    const beforeDemand = appliedMinimum ? minimum : variable;
    return {
      base,
      kmCost,
      minCost,
      variable,
      minimum,
      appliedMinimum,
      beforeDemand,
      demand: d,
      total: cents(beforeDemand * d),
    };
  }

  function aimPrice({ uber, cabify, mode, slider, custom, undercutRatio = 0.9 }) {
    const hasUber = uber != null && isFinite(uber);
    const hasCabify = cabify != null && isFinite(cabify);
    if (!hasUber && !hasCabify) return null;
    if (mode === "uber" && hasUber) return uber;
    if (mode === "cabify" && hasCabify) return cabify;
    if (mode === "undercut") {
      const vals = [];
      if (hasUber) vals.push(uber);
      if (hasCabify) vals.push(cabify);
      return Math.min.apply(null, vals) * undercutRatio;
    }
    if (mode === "custom" && custom != null && isFinite(custom) && custom >= 0) return custom;
    if (!hasUber) return cabify;
    if (!hasCabify) return uber;
    const t = Math.min(100, Math.max(0, Number(slider) || 0)) / 100;
    return uber + (cabify - uber) * t;
  }

  function roundMoney(value, step) {
    if (value == null || !isFinite(value)) return null;
    const s = step > 0 ? step : 1;
    return Math.round(value / s) * s;
  }

  function parseMoney(raw) {
    if (raw == null) return null;
    let s = String(raw).trim().toLowerCase();
    if (!s) return null;
    s = s.replace(/\s/g, "").replace(/\$/g, "").replace(/uyu/g, "").replace(/pesos?/g, "");
    if (!s) return null;
    if (s.includes(",") && s.includes(".")) {
      if (s.lastIndexOf(",") > s.lastIndexOf(".")) s = s.replace(/\./g, "").replace(",", ".");
      else s = s.replace(/,/g, "");
    } else if (s.includes(",")) {
      const parts = s.split(",");
      if (parts.length === 2 && parts[1].length <= 2) s = parts[0].replace(/\./g, "") + "." + parts[1];
      else s = s.replace(/,/g, "");
    } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
      s = s.replace(/\./g, "");
    }
    const n = Number(s);
    if (!Number.isFinite(n) || n < 0) return null;
    return n;
  }

  function calibratePerKm(rate, km, minutes, price, demand) {
    const distance = Number(km);
    const mins = Number(minutes) || 0;
    const seen = Number(price);
    if (!(distance > 0) || !(seen > 0)) {
      return { ok: false, reason: "Poné los kilómetros y el precio que mostró la app." };
    }
    const d = demand > 0 ? Number(demand) : 1;
    const target = seen / d;
    const perKm = (target - (Number(rate.base) || 0) - mins * (Number(rate.perMin) || 0)) / distance;
    if (!isFinite(perKm) || perKm < 0) {
      return {
        ok: false,
        reason: "Con esa bajada de bandera el precio no cierra. Bajá la base o revisá el viaje.",
      };
    }
    return { ok: true, perKm: Math.round(perKm * 100) / 100 };
  }

  function formatMoney(n) {
    if (n == null || !isFinite(n)) return "—";
    const body = new Intl.NumberFormat("es-UY", { maximumFractionDigits: 0 }).format(Math.round(n));
    return "$ " + body;
  }

  function formatKm(km) {
    if (km == null || !isFinite(km)) return "—";
    return new Intl.NumberFormat("es-UY", {
      minimumFractionDigits: 1,
      maximumFractionDigits: 1,
    }).format(km) + " km";
  }

  function formatMin(min) {
    if (min == null || !isFinite(min)) return "—";
    const m = Math.max(0, Math.round(min));
    if (m < 60) return m + " min";
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? h + " h " + r + " min" : h + " h";
  }

  return {
    TAXI_ZONES,
    PRESETS,
    defaultRates,
    defaultSettings,
    cents,
    taxiFare,
    appFareDetail,
    aimPrice,
    roundMoney,
    parseMoney,
    calibratePerKm,
    formatMoney,
    formatKm,
    formatMin,
  };
});
