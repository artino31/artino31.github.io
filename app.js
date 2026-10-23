/* Hatay Hasar · sidan. Olycksskadade (ibland motorskadade) bilar köps från försäkringsbolagen, lagas och säljs under
   marknadspriset; sidan hjälper till med varje steg på svenska och turkiska: budtaket före budet, sökningar hos alla källor
   (lägsta pris först där sajten tillåter det) för bilar, delar och marknadspris, verkstäder på kartan, en färdig delförfrågan och
   annonstext på turkiska, kalkylen med riskbuffert, känslighet och vinst per månad, och bilregistret med vad som lönar sig.
   Sidan söker inte själv på andra sajter: den bygger länkar som öppnas i webbläsaren. Källorna, avgifterna och reglerna läses ur
   data/sources.json, de elva lönsammaste matchningarna ur data/matches.json, växelkursen ur data/kur.xml (TCMB, hämtas dagligen av Serenity). Bilarna sparas i webbläsarens lagring. */
"use strict";
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  let lang = localStorage.getItem("hb-lang") || "tr";
  const t = (k, vars) => { let s = (I18N[lang] && I18N[lang][k]) || I18N.sv[k] || k; if (vars) for (const [a, b] of Object.entries(vars)) s = s.split("{" + a + "}").join(b); return s; };
  // A text from the data: a plain string, or { sv, tr }
  const tx = (v) => (v == null ? "" : typeof v === "string" ? v : v[lang] || v.sv || v.tr || "");
  const loc = () => (lang === "tr" ? "tr-TR" : "sv-SE");
  const nf = (v, d) => new Intl.NumberFormat(loc(), { maximumFractionDigits: d || 0, minimumFractionDigits: d || 0 }).format(v);
  const tl = (v) => (v == null || !isFinite(v) ? "–" : nf(Math.round(v)) + " ₺");
  const trTL = (v) => new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 0 }).format(Math.round(v)) + " TL";
  const pct = (v) => (v == null || !isFinite(v) ? "–" : lang === "tr" ? "%" + nf(v, 1) : nf(v, 1) + " %");
  const n = (x) => { const v = Number(String(x == null ? "" : x).replace(/\s/g, "").replace(",", ".")); return isFinite(v) ? v : 0; };
  let SRC = null, FX = null, SEED = null, MATCH = null, PARTS = null;

  const VIEWS = ["kopa", "delar", "verkstad", "salja", "kalkyl", "bilar", "regler"];
  const BUILD = { kopa: vKopa, delar: vDelar, verkstad: vVerkstad, salja: vSalja, kalkyl: vKalkyl, bilar: vBilar, regler: vRegler };

  /* ---------- Data ---------- */
  async function getText(f) { try { const r = await fetch("data/" + f, { cache: "no-store" }); return r.ok ? await r.text() : null; } catch (_) { return null; } }
  async function load() {
    const [s, x, seed, mt, pj] = await Promise.all([getText("sources.json"), getText("kur.xml"), getText("cars-seed.json"), getText("matches.json"), getText("parts.json")]);
    try { PARTS = pj ? JSON.parse(pj) : null; } catch (_) { PARTS = null; }
    try { SRC = s ? JSON.parse(s) : null; } catch (_) { SRC = null; }
    try { MATCH = mt ? JSON.parse(mt) : null; } catch (_) { MATCH = null; }
    try { SEED = seed ? JSON.parse(seed) : null; } catch (_) { SEED = null; }
    // TCMB: <Tarih_Date Tarih="22.10.2026"> … <Currency CurrencyCode="SEK"><Unit>1</Unit><ForexBuying>…</ForexBuying><ForexSelling>…
    if (x) {
      try {
        const d = new DOMParser().parseFromString(x, "application/xml"), c = d.querySelector('Currency[CurrencyCode="SEK"]');
        const num = (k) => { const e = c && c.querySelector(k); return e && e.textContent.trim() ? Number(e.textContent.trim()) : null; };
        const unit = num("Unit") || 1, sell = num("ForexSelling") || num("BanknoteSelling");
        const root = d.querySelector("Tarih_Date");
        if (sell) FX = { rate: sell / unit, date: root ? root.getAttribute("Tarih") || root.getAttribute("Date") : "" };
      } catch (_) { FX = null; }
    }
    // The first time: the example car from the user's own description goes into Mina bilar
    if (SEED && Array.isArray(SEED.cars) && !localStorage.getItem("hb-seeded")) {
      if (!cars().length) setCars(SEED.cars);
      localStorage.setItem("hb-seeded", "1");
    }
  }
  const sekOf = (v) => (FX && v != null && isFinite(v) ? v / FX.rate : null);

  /* ---------- Sökningar ----------
     A source's search: { pattern, cities?, sortAsc? }. Placeholders: {q} (encoded), {q+} (spaces as +), {make} {model} {damage}
     (encoded), {make-} {model-} (slugs: lower case, Turkish letters plain, hyphens), {yearMin} {yearMax} {maxPrice} {city}. A part in
     [square brackets] is left out when a placeholder in it has no value. */
  const TRMAP = { ç: "c", ğ: "g", ı: "i", İ: "i", ö: "o", ş: "s", ü: "u", Ç: "c", Ğ: "g", Ö: "o", Ş: "s", Ü: "u", â: "a", å: "a", ä: "a", ë: "e" };
  const slug = (s) => String(s || "").replace(/[çğıİöşüÇĞÖŞÜâåäë]/g, (c) => TRMAP[c] || c).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
  function fill(pattern, v) {
    const val = (k) => {
      const m = /^(\w+)([+!-]?)$/.exec(k);
      if (!m) return "";
      const raw = v[m[1]];
      if (raw == null || raw === "") return "";
      // ({x!}: as it is, for values the page builds itself, such as several city parameters joined)
      return m[2] === "-" ? slug(raw) : m[2] === "!" ? String(raw) : m[2] === "+" ? encodeURIComponent(String(raw)).replace(/%20/g, "+") : encodeURIComponent(String(raw));
    };
    let out = String(pattern).replace(/\[([^\]]*)\]/g, (all, seg) => { const keys = Array.from(seg.matchAll(/\{([\w+!-]+)\}/g), (m) => m[1]); return keys.every((k) => val(k)) ? seg : ""; });
    return out.replace(/\{([\w+!-]+)\}/g, (all, k) => val(k));
  }
  const NEAR = ["hatay", "adana", "osmaniye", "gaziantep", "kahramanmaras"];
  const TOWN = { hatay: "Hatay", adana: "Adana", osmaniye: "Osmaniye", gaziantep: "Gaziantep", kahramanmaras: "Kahramanmaraş" };
  // Every search for a list of sources: one per source (one per city for "Hatay and its neighbours" when the source takes a city)
  function searches(list, v, region) {
    const out = [];
    for (const s of list) {
      if (!s.search || !s.search.pattern) continue;
      // (a search only for some kinds of damage: motor-damaged cars that are listed among ordinary cars)
      if (s.search.when && !s.search.when.includes(v.damageKind)) continue;
      const takesCity = /\{city!?\}/.test(s.search.pattern), cities = s.search.cities || (SRC && SRC.cityCodes) || {};
      // A source that takes several cities in one address (cityJoin) gets one link for Hatay and its neighbours together
      if (takesCity && region === "near" && s.search.cityJoin) {
        const url = fill(s.search.pattern, Object.assign({}, v, { city: NEAR.map((k) => cities[k]).filter(Boolean).join(s.search.cityJoin) }));
        if (/^https:\/\//.test(url)) out.push({ s, url, town: null, sorted: s.search.sortAsc !== false });
        continue;
      }
      const towns = !takesCity || region === "all" ? [null] : region === "near" ? NEAR : ["hatay"];
      for (const town of towns) {
        const url = fill(s.search.pattern, Object.assign({}, v, { city: town ? cities[town] || "" : "" }));
        if (/^https:\/\//.test(url)) out.push({ s, url, town, sorted: s.search.sortAsc !== false });
      }
    }
    return out;
  }
  // (adressen läsbar: å, ı, ğ och mellanslag i klartext i stället för %-koder)
  const plainUrl = (u) => { let s = u.replace(/^https:\/\/(www\.)?/, ""); try { s = decodeURIComponent(s.replace(/\+/g, " ")); } catch (_) {} return s; };
  function linkList(host, groups) {
    host.textContent = "";
    const all = [];
    for (const [title, items] of groups) {
      if (!items.length) continue;
      const g = el("div", "group");
      g.append(el("h4", "", title));
      const ul = el("div", "links");
      for (const it of items) {
        all.push(it.url);
        const row = el("div", "link"), info = el("div");
        info.append(el("b", "", it.s.name + (it.town ? " · " + (TOWN[it.town] || it.town) : "")), el("small", "", (it.sorted ? t("sortCheap") : t("noSort")) + " · " + plainUrl(it.url)));
        row.append(info, extLink(t("open"), it.url, "btn small"));
        ul.append(row);
      }
      g.append(ul);
      host.append(g);
    }
    if (!all.length) { host.append(el("p", "empty", SRC ? t("scan.empty") : t("noData"))); return; }
    const row = el("div", "row");
    row.append(copyButton(t("copy"), () => all.join("\n")));
    host.prepend(row);
  }

  /* ---------- Byggstenar ---------- */
  function head(v, k) { const h = el("header", "view-h"); const h2 = el("h2", "", t(k + ".t")); h2.id = "h-" + v.dataset.v; h.append(h2, el("p", "", t(k + ".s"))); v.append(h); }
  function card(parent, w, title, sub) { const c = el("article", "card " + (w || "w12")); if (title) c.append(el("h3", "", title)); if (sub) c.append(el("p", "s", sub)); parent.append(c); return c; }
  function grid(v) { const g = el("div", "grid"); v.append(g); return g; }
  function field(label, inp, wide) { const f = el("label", "field" + (wide ? " wide" : "")); f.append(el("span", "", label), inp); return f; }
  function button(label, cls, fn) { const b = el("button", cls, label); b.type = "button"; b.addEventListener("click", fn); return b; }
  function extLink(label, url, cls) { const a = el("a", cls || "", label); a.href = url; a.target = "_blank"; a.rel = "noopener noreferrer"; return a; }
  function copyButton(label, get) { const b = button(label, "btn ghost", async () => { try { await navigator.clipboard.writeText(get()); b.textContent = t("copied"); setTimeout(() => (b.textContent = label), 1600); } catch (_) {} }); return b; }
  const waUrl = (text) => "https://wa.me/?text=" + encodeURIComponent(text);
  function input(type, key, store, attrs, after) {
    const i = el("input");
    i.type = type;
    i.value = store[key] != null ? store[key] : "";
    for (const [a, b] of Object.entries(attrs || {})) i.setAttribute(a, b);
    i.addEventListener("input", () => { store[key] = i.value; save(); if (after) after(); });
    return i;
  }
  function select(key, store, options, onChange) {
    const s = el("select");
    for (const [v, label] of options) { const o = el("option", "", label); o.value = v; s.append(o); }
    s.value = store[key] != null && options.some((o) => o[0] === store[key]) ? store[key] : options[0][0];
    s.addEventListener("change", () => { store[key] = s.value; save(); if (onChange) onChange(s.value); });
    return s;
  }
  function checkbox(key, store, label, after) {
    const l = el("label", "check"), i = el("input");
    i.type = "checkbox";
    i.checked = !!store[key];
    i.addEventListener("change", () => { store[key] = i.checked; save(); if (after) after(); });
    l.append(i, document.createTextNode(label));
    return l;
  }
  function chanCard(s) {
    const c = el("div", "chan"), h = el("div", "chan-h");
    h.append(el("b", "", s.name));
    c.append(h);
    const tags = el("div", "tags");
    if (s.public != null) tags.append(el("span", "tag" + (s.public ? " ok" : " warn"), s.public ? t("public") : t("login")));
    if (s.verified != null) tags.append(el("span", "tag" + (s.verified ? " ok" : ""), (s.verified ? t("verified") : t("unverified")) + (s.checked ? " " + s.checked : "")));
    c.append(tags);
    for (const [k, label] of [["where", "where"], ["who", "who"], ["fees", "fees"], ["howto", "howto"], ["shipping", "fees"], ["note", "note"]]) {
      const v = tx(s[k]);
      if (!v) continue;
      const p = el("p");
      p.append(el("em", "", t(label) + ": "), document.createTextNode(v));
      c.append(p);
    }
    if (s.url) c.append(extLink(t("open") + " ↗", s.url, "btn small ghost go"));
    return c;
  }
  const MAKES = ["Fiat", "Renault", "Volkswagen", "Toyota", "Hyundai", "Ford", "Opel", "Peugeot", "Dacia", "Honda", "Citroën", "Kia", "Mercedes-Benz", "BMW", "Audi", "Skoda", "Nissan", "Seat", "Togg", "Chery", "BYD", "Volvo", "Mitsubishi", "Suzuki", "Mazda"];
  function makeList() { const d = el("datalist"); d.id = "makes"; for (const m of MAKES) { const o = el("option"); o.value = m; d.append(o); } return d; }
  // (the damaged-car categories already hold the accident-damaged cars; motor damage needs its word, also among ordinary cars)
  const DAMAGE_Q = { kaza: "", motor: "motor arızalı", both: "motor arızalı", any: "", other: "" };
  const damageOptions = () => ["kaza", "motor", "both", "any"].map((k) => [k, t("dmg." + k)]);

  /* ---------- Sparat i webbläsaren ---------- */
  const ST = (() => { try { return JSON.parse(localStorage.getItem("hb-state") || "{}"); } catch (_) { return {}; } })();
  ST.scan = ST.scan || { region: "hatay", damage: "kaza" };
  ST.part = ST.part || { kind: "both" };
  ST.verk = ST.verk || { job: "kaporta", place: "Antakya" };
  ST.bud = ST.bud || { discount: 20, buffer: 10, months: 1, damage: "kaza" };
  ST.ad = ST.ad || { neg: 5, min: "" };
  function save() { try { localStorage.setItem("hb-state", JSON.stringify(ST)); } catch (_) {} }
  function cars() { try { return JSON.parse(localStorage.getItem("hb-cars") || "[]"); } catch (_) { return []; } }
  function setCars(list) { localStorage.setItem("hb-cars", JSON.stringify(list)); }

  /* ---------- Räkningen ---------- */
  function blankCalc() {
    const d = (SRC && SRC.defaults) || {};
    return { name: "", plate: "", status: "bevakar", damage: ST.bud.damage || "kaza", year: "", km: "", heavy: false, market: "", months: 1, rate: d.depositRateMonthly != null ? d.depositRateMonthly : "", deadline: "",
      bid: "", commission: d.commissionPct != null ? d.commissionPct : "", vat: d.vatSalvagePct != null ? d.vatSalvagePct : 20, vatIncl: false, tow: "", ekspertizBuy: d.ekspertiz || "",
      parts: [{ n: "", p: "" }], labor: "", paint: "", other: "", notaryBuy: d.notarySale || "", inspection: d.inspection || "", insurance: "", mtv: "", storage: "", listing: d.listing || "", notarySell: "", ekspertizSell: "", salePrice: "",
      taxMode: "handlare", saleVat: 20, fixVatIn: true, fixedYear: d.fixedYear || 40000, carsYear: 12 };
  }
  // Inkomstskatt 2026 (GİB:s tariff, ticari kazanç): 15 % till 190 000, 20 % till 400 000, 27 % till 1 000 000, 35 % till 5 300 000, sedan 40 %
  const TAX_2026 = [[190000, 15], [400000, 20], [1000000, 27], [5300000, 35], [Infinity, 40]];
  function incomeTax(y) { let tax = 0, low = 0; for (const [top, p] of TAX_2026) { if (y <= low) break; tax += ((Math.min(y, top) - low) * p) / 100; low = top; } return tax; }
  function totals(c) {
    const bid = n(c.bid), com = (bid * n(c.commission)) / 100, base = bid + com, vat = c.vatIncl ? 0 : (base * n(c.vat)) / 100;
    const buy = base + vat + n(c.tow) + n(c.ekspertizBuy);
    const parts = (c.parts || []).reduce((a, p) => a + n(p.p), 0);
    const fix = parts + n(c.labor) + n(c.paint) + n(c.other);
    const run = n(c.notaryBuy) + n(c.inspection) + n(c.insurance) + n(c.mtv) + n(c.storage);
    const sellCost = n(c.listing) + n(c.notarySell) + n(c.ekspertizSell);
    const cost = buy + fix + run + sellCost, sale = n(c.salePrice), months = Math.max(0.25, n(c.months) || 1);
    const profit = sale ? sale - cost : null;
    // Som handlare (fler än tre bilar per år): moms på hela försäljningspriset minus ingående moms på köpet och, med faktura, på
    // delar och arbete; de fasta årskostnaderna delade på årets bilar; inkomstskatten efter årets vinst (effektiv sats)
    let dealer = null;
    if (c.taxMode === "handlare" && sale) {
      const v = n(c.vat), sv = n(c.saleVat);
      const outVat = (sale * sv) / (100 + sv), inBuy = c.vatIncl ? (base * v) / (100 + v) : vat, inFix = c.fixVatIn ? (fix * 20) / 120 : 0;
      const vatPay = outVat - inBuy - inFix, fixedShare = n(c.fixedYear) / Math.max(1, n(c.carsYear) || 1);
      const preTax = sale - cost - vatPay - fixedShare, year = preTax * Math.max(1, n(c.carsYear) || 1);
      const eff = year > 0 ? incomeTax(year) / year : 0, tax = preTax > 0 ? preTax * eff : 0;
      dealer = { outVat, inVat: inBuy + inFix, vatPay, fixedShare, preTax, eff: eff * 100, tax, net: preTax - tax };
    }
    const take = (p, d) => (d ? d.net : p); // what is left in hand: after VAT and tax for a dealer
    const left = sale ? take(profit, dealer) : null;
    // Om det går sämre: reparationen 20 % dyrare, priset 5 % lägre, eller båda (räknat om hela vägen, moms och skatt med)
    const again = (o) => totals(Object.assign({}, c, o, { _inner: true }));
    const worse = sale && !c._inner ? {
      rep: again({ other: String(n(c.other) + 0.2 * fix) }).left,
      price: again({ salePrice: String(sale * 0.95) }).left,
      both: again({ other: String(n(c.other) + 0.2 * fix), salePrice: String(sale * 0.95) }).left,
    } : null;
    const capital = (cost * n(c.rate) * months) / 100;
    const r = { buy, fix, run, sellCost, cost, sale, profit, dealer, left, months, worse, capital,
      margin: sale && left != null ? (left / sale) * 100 : null, roi: cost && left != null ? (left / cost) * 100 : null, breakeven: cost,
      perMonth: left != null ? left / months : null, under: n(c.market) && sale ? ((n(c.market) - sale) / n(c.market)) * 100 : null };
    r.score = left == null || !worse ? "" : left <= 0 || (worse.both < 0 && r.margin < 8) ? "bad" : r.margin >= 12 && worse.both >= 0 ? "good" : "ok";
    return r;
  }
  /* Budtaket: det högsta klubbade priset där det som blir kvar (som handlare: efter moms och skatt) når målvinsten, med samma
     avgifter som kalkylen och reparationen plus bufferten för dolda skador; hittat genom att halvera intervallet tills det sitter */
  function maxBid(b, c) {
    const sale = n(b.market) * (1 - n(b.discount) / 100), repair = n(b.repairEst) * (1 + n(b.buffer) / 100);
    const fees = n(c.tow) + n(c.ekspertizBuy) + n(c.notaryBuy) + n(c.inspection) + n(c.insurance) + n(c.mtv) + n(c.storage) + n(c.listing) + n(c.notarySell) + n(c.ekspertizSell);
    const at = (hammer, s, rep) => totals(Object.assign({}, c, { bid: String(hammer), salePrice: String(s), parts: [], labor: String(rep), paint: "", other: "", months: b.months || c.months }));
    if (!(sale > 0)) return { sale, repair, fees, hammer: 0, ok: false };
    let lo = 0, hi = sale;
    if (at(0, sale, repair).left < n(b.target)) return { sale, repair, fees, hammer: 0, ok: false };
    for (let i = 0; i < 48; i++) { const mid = (lo + hi) / 2; if (at(mid, sale, repair).left >= n(b.target)) lo = mid; else hi = mid; }
    const r = at(lo, sale, repair);
    return { sale, repair, fees, hammer: lo, allIn: r.buy - n(c.tow) - n(c.ekspertizBuy), dealer: r.dealer, worst: at(lo, sale * 0.95, repair * 1.2).left, ok: lo > 0 };
  }

  /* ---------- De 11 lönsammaste matchningarna ----------
     Varje bil i data/matches.json mot varje skada: vrakpriset (en typisk andel av marknadspriset), delarna (çıkma, efter bilens
     klass), arbetet och lacken med bufferten för dolda skador, och avgifterna, räknat med samma kalkyl som Kalkyl. Ordnade efter
     vinsten per bil, högst två per modell i varje omgång. Ladda nya läser databasen igen och tar
     nästa elva som inte visats än (runt till början när alla visats); Ångra går tillbaka till förra omgången. */
  const TOPN = 11;
  const TP = (() => { try { return JSON.parse(localStorage.getItem("hb-topp") || "{}"); } catch (_) { return {}; } })();
  function saveTopp() { try { localStorage.setItem("hb-topp", JSON.stringify(TP)); } catch (_) {} }
  // Egna marknadspriser (från riktiga annonser du sett): sparas bara i den här webbläsaren och går före databasens uppskattning
  const PR = (() => { try { return JSON.parse(localStorage.getItem("hb-prices") || "{}"); } catch (_) { return {}; } })();
  function savePrices() { try { localStorage.setItem("hb-prices", JSON.stringify(PR)); } catch (_) {} }
  const priced = (m) => (PR[m.id] && PR[m.id].market > 0 ? Object.assign({}, m, { market: PR[m.id].market, own: PR[m.id] }) : m);
  const ageDays = (s) => { const t0 = Date.parse(s); return isFinite(t0) ? Math.floor((Date.now() - t0) / 864e5) : null; };
  // Huvuddelen i varje skada och dess riktiga çıkma-annonser (data/parts.json): medianpriset går in i kalkylen
  const LEAD_PART = { front: "ön tampon", airbag: "sürücü airbag", rear: "arka tampon", side: "ön kapı", engine: "motor", hail: "ön cam (muadil)" };
  function partEv(m, d) {
    const r = PARTS && PARTS.m && PARTS.m[m.id] && PARTS.m[m.id][d.id];
    if (!r) return null;
    const a = (PARTS.ads || {})[r[2]];
    return { med: r[0], n: r[1], min: r[3], max: r[4], yr: !!r[5], src: PARTS.src || "otocikma", date: PARTS.date, ad: a ? { title: a[0], url: a[1], img: a[2], price: a[3], date: a[4], city: a[5] } : null };
  }
  function deal(m, d) {
    const cls = (MATCH.classes || {})[m.class] || { parts: 1, labor: 1 }, f = MATCH.fees || {};
    const pe = partEv(m, d);
    const parts = d.parts.map(([tr, sv, p]) => {
      const lead = pe && (p === "motor" ? d.id === "engine" : tr === LEAD_PART[d.id]);
      return { tr: p === "motor" ? "çıkma " + m.engine + " komple motor" : tr, sv, p: lead ? pe.med : p === "motor" ? m.motor : Math.round((p * cls.parts) / 100) * 100, ev: lead ? pe : null };
    });
    const partsSum = parts.reduce((a, p) => a + p.p, 0), labor = Math.round((d.labor * cls.labor) / 100) * 100, paint = Math.round((d.paint * cls.labor) / 100) * 100;
    const buffer = Math.round(((partsSum + labor + paint) * d.buffer) / 10000) * 100;
    const base = n(ST.bud.discount) || 20, disc = d.discount != null ? Math.min(d.discount, base) : base;
    // (moms på vrakfakturan: 1 % på personbilar, 20 % på lätta lastbilar och pickuper, enligt AXA:s villkor)
    const vat = m.body === "van" || m.body === "pickup" ? 20 : 1, months = Math.round((d.months + m.sell) * 10) / 10;
    const c = Object.assign(blankCalc(), {
      name: m.make + " " + m.model + " " + m.engine, year: String(m.year), damage: d.kind, market: String(m.market), months, status: "bevakar",
      bid: String(Math.round((m.market * d.salvage) / 1000) * 1000), commission: "0", vat, vatIncl: true,
      tow: String(f.tow || ""), ekspertizBuy: String(f.ekspertizBuy || ""), notaryBuy: String(f.notaryBuy || ""), inspection: String(f.inspection || ""), insurance: String(f.insurance || ""), mtv: String(f.mtv || ""),
      listing: String(f.listing || ""), notarySell: String(f.notarySell || ""), ekspertizSell: String(f.ekspertizSell || ""),
      parts: parts.map((p) => ({ n: p.tr + " (" + p.sv + ")", p: String(p.p) })), labor: String(labor), paint: String(paint), other: String(buffer),
      salePrice: String(Math.round((m.market * (1 - disc / 100)) / 1000) * 1000), taxMode: "privat",
    });
    const r = totals(c), dealer = totals(Object.assign({}, c, { taxMode: "handlare" }));
    return { id: m.id + "/" + d.id, m, d, c, r, net: dealer.left, parts, pe, partsSum, labor, paint, buffer, disc, vat, months, capital: r.cost - r.sellCost };
  }
  function ranked() {
    if (!MATCH || !Array.isArray(MATCH.models) || !Array.isArray(MATCH.damages)) return [];
    const all = [];
    for (const m0 of MATCH.models) for (const d of MATCH.damages) { const x = deal(priced(m0), d); if (x.r.left > 0) all.push(x); }
    return all.sort((a, b) => b.r.left - a.r.left);
  }
  // (bara alternativ inom vald insats)
  // (från början högst 1 000 000 ₺ i insats, ungefär din storlek på affär; Alla visar allt)
  if (TP.max == null) TP.max = 1000000;
  const pool = () => { const mx = n(TP.max); return mx > 0 ? ranked().filter((x) => x.capital <= mx) : ranked(); };
  const MAXES = [0, 400000, 600000, 800000, 1000000, 1500000, 2000000, 3000000];
  // The next eleven not yet shown, at most two of one model (filled up past that rule only when too few are left)
  function nextPage(list) {
    let seen = new Set(TP.seen || []);
    if (list.filter((x) => !seen.has(x.id)).length < TOPN) seen = new Set();
    const pool = list.filter((x) => !seen.has(x.id)), page = [], per = {};
    const key = (x) => x.m.make + " " + x.m.model;
    for (const x of pool) { if (page.length >= TOPN) break; if ((per[key(x)] || 0) >= 2) continue; per[key(x)] = (per[key(x)] || 0) + 1; page.push(x); }
    for (const x of pool) { if (page.length >= TOPN) break; if (!page.includes(x)) page.push(x); }
    for (const x of page) seen.add(x.id);
    TP.seen = [...seen];
    return page.map((x) => x.id);
  }

  // Bilden av bilen (från sidan, fronten åt höger) med skadan markerad, och bilden av delarna
  const SVGNS = "http://www.w3.org/2000/svg";
  function svg(box, html) { const s = document.createElementNS(SVGNS, "svg"); s.setAttribute("viewBox", box); s.setAttribute("aria-hidden", "true"); s.innerHTML = html; return s; }
  const BODY = {
    sedan: ["M10 62 L10 50 Q12 43 30 42 L52 41 L74 23 Q80 19 92 19 L124 19 Q134 19 141 26 L156 40 L184 44 Q194 46 194 54 L194 62 Z", "M60 40 L77 25 Q82 22 92 22 L104 22 L104 40 Z M108 22 L123 22 Q131 22 137 28 L149 40 L108 40 Z"],
    hatch: ["M12 62 L12 36 Q13 24 30 22 L112 20 Q124 20 134 30 L150 42 L184 46 Q194 48 194 56 L194 62 Z", "M20 38 L22 28 Q24 25 32 25 L70 24 L70 38 Z M74 24 L110 23 Q120 23 128 31 L137 40 L74 40 Z"],
    suv: ["M12 64 L12 30 Q14 17 30 16 L122 15 Q132 15 140 25 L152 38 L184 42 Q194 44 194 54 L194 64 Z", "M20 36 L22 23 Q24 19 32 19 L76 18 L76 36 Z M80 18 L120 18 Q129 18 135 26 L144 37 L80 37 Z"],
    van: ["M10 64 L10 15 Q10 10 16 10 L128 10 Q138 10 144 20 L156 36 L186 40 Q194 42 194 52 L194 64 Z", "M16 16 L60 16 L60 32 L16 32 Z M66 16 L104 16 L104 32 L66 32 Z M110 16 L128 16 Q135 16 139 23 L146 34 L110 34 Z"],
    pickup: ["M10 62 L10 38 L72 38 L74 22 Q76 18 86 18 L124 18 Q132 18 138 26 L150 38 L184 42 Q194 44 194 52 L194 62 Z", "M80 36 L81 24 Q82 21 88 21 L104 21 L104 36 Z M108 21 L123 21 Q130 21 134 27 L142 36 L108 36 Z"],
  };
  const ZONE = {
    front: '<circle class="hit" cx="186" cy="48" r="20"/><path class="crack" d="M194 40 L182 47 L188 51 L176 56 M184 44 L176 40"/>',
    rear: '<circle class="hit" cx="16" cy="46" r="19"/><path class="crack" d="M10 38 L20 45 L14 49 L25 54 M18 42 L26 38"/>',
    side: '<ellipse class="hit" cx="100" cy="47" rx="34" ry="16"/><path class="crack" d="M78 40 L92 48 L86 52 L104 55 M98 44 L112 41 L120 50"/>',
    engine: '<circle class="hit" cx="170" cy="40" r="17"/><path class="smoke" d="M166 32 Q160 24 168 18 Q176 12 170 4 M176 32 Q172 26 178 20"/>',
    hail: [[40, 30], [62, 22], [84, 17], [100, 24], [118, 18], [132, 27], [150, 40], [166, 44], [30, 40], [74, 30], [110, 32], [180, 47]].map(([x, y]) => '<circle class="dent" cx="' + x + '" cy="' + y + '" r="2.6"/>').join(""),
  };
  function carSvg(m, d) {
    const [body, win] = BODY[m.body] || BODY.sedan, tall = m.body === "suv" || m.body === "van", wy = tall ? 66 : 64, wr = tall ? 15 : 13;
    const h = m.hue || 210, g = "g" + m.id;
    return svg("0 0 204 84", '<defs><linearGradient id="' + g + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="hsl(' + h + ' 32% 64%)"/><stop offset="1" stop-color="hsl(' + h + ' 30% 34%)"/></linearGradient></defs>' +
      '<ellipse cx="102" cy="' + (wy + wr - 1) + '" rx="92" ry="4" fill="rgba(0,0,0,.45)"/>' +
      '<path d="' + body + '" fill="url(#' + g + ')" stroke="rgba(255,255,255,.18)"/><path d="' + win + '" fill="rgba(170,200,230,.35)"/>' +
      [44, 160].map((x) => '<circle cx="' + x + '" cy="' + wy + '" r="' + wr + '" fill="#111318"/><circle cx="' + x + '" cy="' + wy + '" r="' + (wr - 6) + '" fill="#5a606c"/>').join("") +
      '<g class="zone">' + (ZONE[d.zone] || "") + "</g>");
  }
  const PART = {
    front: '<path class="p" d="M10 56 Q10 42 28 40 L92 40 Q110 42 110 56 L110 64 Q110 72 100 72 L20 72 Q10 72 10 64 Z"/><path class="l" d="M24 58 L96 58 M30 64 L90 64"/><path class="p2" d="M18 22 Q20 12 40 12 L58 14 Q66 16 64 26 Q60 34 40 33 L26 32 Q16 30 18 22 Z"/><circle class="glow" cx="34" cy="22" r="6"/><rect class="p" x="72" y="12" width="36" height="22" rx="3"/><path class="l" d="M76 17 L104 17 M76 23 L104 23 M76 29 L104 29"/>',
    airbag: '<circle class="p" cx="60" cy="44" r="30" fill="none" stroke-width="7"/><circle class="p2" cx="60" cy="44" r="9"/><path class="bag" d="M36 30 Q30 10 52 12 Q60 2 72 12 Q92 8 88 30 Q100 44 86 56 Q90 74 70 70 Q60 82 48 70 Q28 74 32 56 Q20 44 36 30 Z"/>',
    rear: '<path class="p" d="M14 22 L106 22 Q112 22 112 30 L112 62 Q112 70 104 70 L16 70 Q8 70 8 62 L8 30 Q8 22 14 22 Z"/><rect class="tail" x="14" y="30" width="22" height="14" rx="3"/><rect class="tail" x="84" y="30" width="22" height="14" rx="3"/><path class="l" d="M44 52 L76 52"/>',
    side: '<path class="p" d="M14 16 L80 16 Q100 16 106 36 L106 74 L14 74 Z"/><path class="win" d="M22 22 L78 22 Q92 22 97 40 L22 40 Z"/><rect class="p2" x="78" y="48" width="16" height="5" rx="2"/>',
    engine: '<rect class="p" x="22" y="30" width="72" height="40" rx="5"/><rect class="p2" x="30" y="16" width="56" height="16" rx="3"/><path class="l" d="M38 16 L38 32 M52 16 L52 32 M66 16 L66 32 M80 16 L80 32"/><circle class="p2" cx="104" cy="50" r="12"/><path class="l" d="M104 40 L104 60 M94 50 L114 50"/><rect class="p2" x="8" y="42" width="14" height="16" rx="3"/>',
    hail: '<path class="win" d="M14 70 L28 20 L92 20 L106 70 Z"/><path class="l" d="M28 20 L92 20"/>' + [[34, 34], [56, 28], [78, 36], [46, 50], [70, 54], [88, 60], [30, 60]].map(([x, y]) => '<circle class="dent" cx="' + x + '" cy="' + y + '" r="3"/>').join(""),
  };
  const partSvg = (d) => svg("0 0 120 84", '<g class="part">' + (PART[d.id] || PART[d.zone] || PART.front) + "</g>");

  // Gå till en vy och visa den (den byggs om med det nya läget)
  function go(k) {
    if (location.hash === "#" + k) rebuild(k); else location.hash = "#" + k;
    setTimeout(() => window.scrollTo({ top: mainTop(), behavior: "smooth" }), 60);
  }
  function toCar(x) {
    Object.assign(ST.scan, { make: x.m.make, model: x.m.model, yearMin: String(x.m.year - 1), yearMax: String(x.m.year + 1), damage: x.d.kind, maxPrice: "" });
    save();
    go("kopa");
  }
  function toParts(x) {
    const free = x.d.id === "engine" ? x.m.engine + " " + x.d.search : x.d.search;
    Object.assign(ST.part, { make: x.m.make, model: x.m.model, year: String(x.m.year), pick: "", free, kind: "used", list: x.parts.map((p) => p.tr), listFor: free });
    save();
    go("delar");
  }
  function toCalc(x) {
    const mode = (ST.calc && ST.calc.taxMode) || "handlare";
    ST.calc = Object.assign(JSON.parse(JSON.stringify(x.c)), { taxMode: mode, parts: x.parts.map((p) => ({ n: partLabel([p.tr, p.sv]), p: String(p.p) })) });
    Object.assign(ST.bud, { market: String(x.m.market), discount: x.disc, repairEst: String(x.partsSum + x.labor + x.paint), buffer: x.d.buffer, months: x.months, damage: x.d.kind });
    save();
    go("kalkyl");
  }
  const carName = (m) => m.make + " " + m.model + " " + m.year;

  // Annonsens egen bild (länkad från annonsen, inte kopierad hit); faller tillbaka på ritningen om den inte går att visa
  // (ett tryck på bilden öppnar just den annonsen; resten av rutan söker som förut)
  function photo(img, src, alt, fallback, url) {
    if (!img) return fallback();
    const f = el("figure", "m-photo" + (url ? " m-link" : "")), i = el("img");
    i.src = img; i.alt = alt; i.loading = "lazy"; i.decoding = "async"; i.referrerPolicy = "no-referrer";
    i.addEventListener("error", () => f.replaceWith(fallback()));
    f.append(i, el("figcaption", "", src + (url ? " ↗" : "")));
    f.title = url ? t("topp.photoOpen", { s: src }) : t("topp.photo", { s: src });
    if (url) f.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); window.open(url, "_blank", "noopener"); });
    return f;
  }
  const carPhoto = (x) => photo(x.m.check && x.m.check.img, x.m.check && x.m.check.src, carName(x.m), () => carSvg(x.m, x.d), x.m.check && x.m.check.url);
  const partPhoto = (x) => photo(x.pe && x.pe.ad && x.pe.ad.img, x.pe && x.pe.src, x.pe && x.pe.ad ? x.pe.ad.title : "", () => partSvg(x.d), x.pe && x.pe.ad && x.pe.ad.url);
  // Stor bild med länk till annonsen, i belägget
  function evPhoto(img, url, alt, src) {
    const pa = Object.assign(el("a", "m-ev-ph"), { href: url, target: "_blank", rel: "noopener noreferrer" }), pi = el("img");
    pi.src = img; pi.alt = alt; pi.decoding = "async"; pi.referrerPolicy = "no-referrer";
    pi.addEventListener("error", () => pa.remove());
    pa.append(pi, el("span", "", t("topp.photo", { s: src })));
    return pa;
  }
  // Hela alternativet: kalkylen rad för rad
  function showDeal(x) {
    let dlg = $("#mDlg");
    if (!dlg) {
      dlg = el("dialog", "m-dlg");
      dlg.id = "mDlg";
      dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
      document.body.append(dlg);
    }
    dlg.textContent = "";
    const r = x.r, head = el("div", "m-dlg-h");
    const ttl = el("div");
    ttl.append(el("h3", "", carName(x.m) + " · " + x.m.engine), el("p", "", tx(x.d) + " · " + tx(x.d.what)));
    head.append(ttl, button("×", "m-x", () => dlg.close()));
    head.lastChild.setAttribute("aria-label", t("topp.d.close"));
    const pics = el("div", "m-dlg-pics");
    const pc = el("button", "m-sub m-car"), pp = el("button", "m-sub m-part");
    pc.type = pp.type = "button";
    pc.append(carPhoto(x), el("span", "", t("topp.d.car")));
    pp.append(partPhoto(x), el("span", "", t("topp.d.part")));
    pc.addEventListener("click", () => { dlg.close(); toCar(x); });
    pp.addEventListener("click", () => { dlg.close(); toParts(x); });
    pics.append(pc, pp);
    const tb = el("table", "m-tb"), body = el("tbody");
    const line = (k, v, cls) => { const tr = el("tr", cls || ""); tr.append(el("td", "", k), el("td", "", v)); body.append(tr); };
    line(t("topp.d.buy", { p: pct(x.vat) }), tl(n(x.c.bid)));
    for (const p of x.parts) line("· " + (lang === "tr" ? p.tr : p.tr + " (" + p.sv + ")") + (p.ev ? " · " + t("topp.ev.real") : ""), tl(p.p), "m-r-sub" + (p.ev ? " m-r-ev" : ""));
    line(t("topp.d.parts"), tl(x.partsSum));
    line(t("topp.d.labor"), tl(x.labor));
    if (x.paint) line(t("topp.d.paint"), tl(x.paint));
    line(t("topp.d.buffer", { p: pct(x.d.buffer) }), tl(x.buffer));
    line(t("topp.d.fees"), tl(r.run + r.sellCost + n(x.c.tow) + n(x.c.ekspertizBuy)));
    line(t("topp.d.sale", { p: pct(x.disc), m: tl(x.m.market) }), tl(r.sale), "m-r-sum");
    line(t("topp.d.profit"), tl(r.left), "m-r-big");
    line(t("topp.d.capital"), tl(x.capital));
    line(t("topp.d.net"), tl(x.net));
    if (r.worse) line(t("topp.d.worst"), tl(r.worse.both), r.worse.both < 0 ? "m-r-neg" : "");
    tb.append(body);
    const row = el("div", "row");
    row.append(button(t("topp.d.calc"), "btn", () => { dlg.close(); toCalc(x); }), button(t("topp.d.car"), "btn ghost", () => { dlg.close(); toCar(x); }), button(t("topp.d.part"), "btn ghost", () => { dlg.close(); toParts(x); }));
    // (belägg: vad som är jämfört med en riktig annons och vad som är uppskattning)
    const ev = el("div", "m-ev"), ck = x.m.check, cq = x.m.make + " " + x.m.model + " " + x.m.year;
    const evl = (a) => { a.target = "_blank"; a.rel = "noopener noreferrer"; return a; };
    const row1 = el("p", ck ? "m-ev-ok" : "m-ev-no");
    if (ck) {
      const k = ck.n > 1 ? "topp.ev.med" : ck.n === 1 ? "topp.ev.one" : "topp.ev.ok";
      row1.append(document.createTextNode(t(k, { v: tl(x.m.market), p: tl(ck.price), d: ck.desc, s: ck.src, n: ck.n, lo: tl(ck.min), hi: tl(ck.max), dt: ck.date }) + " "), evl(Object.assign(el("a", "", t("topp.ev.ad")), { href: ck.url })));
    } else row1.textContent = t("topp.ev.no", { v: tl(x.m.market) });
    const own = x.m.own, ag = ck ? ageDays(ck.date) : null;
    if (own) row1.textContent = t("topp.ev.own", { v: tl(own.market), d: own.date });
    else if (ck && ag != null && ag > 30) row1.append(document.createTextNode(" " + t("topp.ev.old", { n: ag })));
    // (delen: riktiga çıkma-annonser för den här bilen och årsmodellen)
    const pe = x.pe, lp = x.parts.find((p) => p.ev), pn = lp ? (lang === "tr" ? lp.tr : lp.sv) : "";
    const prow = el("p", pe ? "m-ev-ok" : "m-ev-no");
    if (pe && pe.ad) {
      prow.append(document.createTextNode(t(pe.n > 1 ? "topp.ev.part" : "topp.ev.part1", { fit: t(pe.yr ? "topp.ev.fitY" : "topp.ev.fitN"), part: pn, v: tl(pe.med), n: pe.n, lo: tl(pe.min), hi: tl(pe.max), d: pe.ad.title, p: tl(pe.ad.price), c: pe.ad.city, s: pe.src }) + " "), evl(Object.assign(el("a", "", t("topp.ev.ad")), { href: pe.ad.url })));
    } else prow.textContent = t("topp.ev.partNo");
    const row2 = el("p", "m-ev-no", t(pe ? "topp.ev.rest2" : "topp.ev.rest"));
    const fm = el("form", "m-ev-f"), inp = el("input");
    inp.type = "text"; inp.inputMode = "numeric"; inp.placeholder = t("topp.ev.ph"); inp.setAttribute("aria-label", t("topp.ev.set"));
    const sv = button(t("topp.ev.save"), "btn", () => {});
    sv.type = "submit";
    fm.append(inp, sv);
    if (own) fm.append(button(t("topp.ev.reset"), "btn ghost", () => { delete PR[x.m.id]; savePrices(); dlg.close(); drawTopp(true); }));
    fm.addEventListener("submit", (e) => {
      e.preventDefault();
      const v = n(inp.value.replace(/\D/g, ""));
      if (!(v >= 50000)) { inp.focus(); return; }
      PR[x.m.id] = { market: v, date: new Date().toISOString().slice(0, 10) };
      savePrices(); dlg.close(); drawTopp(true);
    });
    const ls = el("p", "m-ev-l");
    ls.append(evl(Object.assign(el("a", "", t("topp.ev.market")), { href: "https://www.sahibinden.com/arama?query_text=" + encodeURIComponent(cq) })), evl(Object.assign(el("a", "", t("topp.ev.salv")), { href: "https://www.arabam.com/ikinci-el/hasarli-araclar-hatay?sort=price.asc" })), evl(Object.assign(el("a", "", t("topp.ev.parts")), { href: "https://www.otocikma.com/cikma-parca-ilan-ara?kelime=" + encodeURIComponent(x.m.make + " " + x.m.model) + "&order=priceAsc" })));
    ev.append(el("h4", "", t("topp.ev.h")));
    const phs = el("div", "m-ev-phs");
    if (ck && ck.img) phs.append(evPhoto(ck.img, ck.url, carName(x.m), ck.src));
    if (pe && pe.ad && pe.ad.img) phs.append(evPhoto(pe.ad.img.replace("/thumbs/", "/view/"), pe.ad.url, pe.ad.title, pe.src));
    if (phs.childNodes.length) ev.append(phs);
    ev.append(row1, prow, row2, ls, fm);
    dlg.append(head, pics, tb, ev, row, el("p", "note", t("topp.d.est")));
    dlg.showModal();
  }

  function matchCard(x, i) {
    const li = el("li", "match");
    li.style.setProperty("--i", i);
    const all = el("button", "m-all");
    all.type = "button";
    all.setAttribute("aria-label", t("topp.all", { v: carName(x.m) + ", " + tx(x.d) }));
    all.addEventListener("click", () => showDeal(x));
    const head = el("div", "m-head"), nm = el("div", "m-name"), pr = el("div", "m-profit");
    nm.append(el("b", "", carName(x.m)), el("small", "", tx(x.d)));
    pr.append(el("b", "", tl(x.r.left)), el("small", "", t("topp.profit")));
    head.append(el("span", "m-rank", String(i + 1)), nm, pr);
    const pair = el("div", "m-pair");
    const car = el("button", "m-sub m-car"), part = el("button", "m-sub m-part");
    car.type = part.type = "button";
    car.setAttribute("aria-label", t("topp.d.car") + ": " + carName(x.m));
    part.setAttribute("aria-label", t("topp.d.part") + ": " + x.parts.map((p) => p.tr).join(", "));
    const cap = (k, v, s) => { const d = el("div", "m-cap"); d.append(el("span", "", k), el("b", "", v), el("small", "", s)); return d; };
    car.append(carPhoto(x), cap(t("topp.car"), t("topp.salvage", { v: tl(n(x.c.bid)) }), x.m.engine));
    const names = x.parts.map((p) => p.tr), more = names.length > 2 ? " " + t("topp.moreN", { n: names.length - 2 }) : "";
    part.append(partPhoto(x), cap(t("topp.part"), "çıkma " + tl(x.partsSum), names.slice(0, 2).join(", ") + more));
    car.addEventListener("click", () => toCar(x));
    part.addEventListener("click", () => toParts(x));
    pair.append(car, el("span", "m-plus", "+"), part);
    // (fler bilder finns på annonssidorna: länkar dit, inget kopieras hit)
    const lk = (txt, q, img) => { const a = el("a", "", txt); a.href = img ? "https://www.google.com/search?tbm=isch&q=" + encodeURIComponent(q) : "https://www.sahibinden.com/arama?query_text=" + encodeURIComponent(q); a.target = "_blank"; a.rel = "noopener noreferrer"; return a; };
    const cq = x.m.make + " " + x.m.model + " " + x.m.year, pq = (x.parts[0] ? x.parts[0].tr : "çıkma") + " " + x.m.make + " " + x.m.model;
    const links = el("div", "m-links"), l1 = el("span"), l2 = el("span");
    l1.append(lk(t("topp.photos"), cq + " " + tx(x.d), true), lk(t("topp.ads"), cq));
    l2.append(lk(t("topp.photos"), pq, true), lk(t("topp.ads"), pq));
    links.append(l1, el("i"), l2);
    const foot = el("div", "m-foot");
    foot.append(el("span", "", t("topp.sale", { v: tl(x.r.sale) })), el("span", "", t("topp.capital", { v: tl(x.capital) })), el("span", "", t("topp.months", { v: nf(x.months, 1) })), el("span", "", t("topp.net", { v: tl(x.net) })));
    li.append(all, head, pair, links, foot);
    return li;
  }
  function drawTopp(fresh) {
    const box = $("#topp");
    if (!box) return;
    box.textContent = "";
    const inner = el("div", "topp-in"), bar = el("div", "topp-bar"), info = el("div");
    const h = el("h2", "", t("topp.t"));
    h.id = "toppT";
    const list = pool(), byId = new Map(list.map((x) => [x.id, x]));
    if (!list.length) { info.append(h, el("p", "", t("topp.none"))); bar.append(info); inner.append(bar); box.append(inner); return; }
    // (the page as it was left; a new set when the database changed under it)
    if (!Array.isArray(TP.cur) || !TP.cur.length || TP.cur.some((id) => !byId.has(id))) { TP.seen = []; TP.hist = []; TP.round = 1; TP.cur = nextPage(list); saveTopp(); }
    const nm = MATCH.models.length, nd = MATCH.damages.length;
    info.append(h, el("p", "", t("topp.s", { cars: nm, dmg: nd, all: nm * nd })), el("p", "topp-round", t("topp.round", { r: TP.round || 1, seen: (TP.seen || []).length, all: list.length, d: MATCH.updated || "" })));
    const acts = el("div", "topp-acts");
    const more = button(t("topp.more"), "btn", async () => {
      more.disabled = true;
      // (the database read again, so a change to it shows at once)
      const mt = await getText("matches.json");
      try { if (mt) MATCH = JSON.parse(mt); } catch (_) {}
      const pj = await getText("parts.json");
      try { if (pj) PARTS = JSON.parse(pj); } catch (_) {}
      const now = pool();
      TP.hist = (TP.hist || []).concat([TP.cur]).slice(-30);
      TP.cur = nextPage(now);
      TP.round = (TP.round || 1) + 1;
      saveTopp();
      drawTopp(true);
    });
    const undo = button(t("topp.undo"), "btn ghost", () => {
      if (!(TP.hist || []).length) return;
      TP.cur = TP.hist.pop();
      TP.round = Math.max(1, (TP.round || 1) - 1);
      saveTopp();
      drawTopp(true);
    });
    undo.disabled = !(TP.hist || []).length;
    const mx = el("label", "topp-max"), ms = el("select");
    for (const v of MAXES) { const o = el("option", "", v ? tl(v) : t("topp.maxAll")); o.value = String(v); ms.append(o); }
    ms.value = String(n(TP.max) || 0);
    ms.addEventListener("change", () => { TP.max = n(ms.value); TP.cur = []; saveTopp(); drawTopp(true); });
    mx.append(el("span", "", t("topp.max")), ms);
    acts.append(mx, more, undo);
    bar.append(info, acts);
    const ol = el("ol", "topp-grid" + (fresh ? " fresh" : ""));
    TP.cur.map((id) => byId.get(id)).filter(Boolean).sort((a, b) => b.r.left - a.r.left).forEach((x, i) => ol.append(matchCard(x, i)));
    inner.append(bar, ol, el("p", "note", tx(MATCH.about)));
    if (PARTS && PARTS.m) inner.append(el("p", "note", t("topp.partsAbout", { n: Object.keys(PARTS.m).length, a: Object.keys(PARTS.ads || {}).length, d: PARTS.date || "" })));
    box.append(inner);
  }

  /* ---------- Köpa ---------- */
  function vKopa(v) {
    head(v, "kopa");
    const g = grid(v), sc = ST.scan;
    const c = card(g, "w12", t("scan.t"), t("scan.s"));
    const f = el("div", "form");
    f.append(makeList(),
      field(t("make"), input("text", "make", sc, { list: "makes", placeholder: "Opel" })),
      field(t("model"), input("text", "model", sc, { placeholder: "Corsa" })),
      field(t("yearMin"), input("number", "yearMin", sc, { min: "1990", max: "2027", placeholder: "2014" })),
      field(t("yearMax"), input("number", "yearMax", sc, { min: "1990", max: "2027" })),
      field(t("maxPrice"), input("number", "maxPrice", sc, { min: "0", step: "10000" })),
      field(t("damage"), select("damage", sc, damageOptions())),
      field(t("region"), select("region", sc, [["hatay", t("region.hatay")], ["near", t("region.near")], ["all", t("region.all")]])));
    const res = el("div", "results");
    const run = () => {
      if (!SRC) { res.textContent = t("noData"); return; }
      const base = [sc.make, sc.model].filter(Boolean).join(" ");
      if (!base) { linkList(res, []); return; }
      const dq = DAMAGE_Q[sc.damage] || "";
      const vals = { make: sc.make, model: sc.model, damage: dq, damageKind: sc.damage, q: [base, dq].filter(Boolean).join(" "), yearMin: sc.yearMin, yearMax: sc.yearMax, maxPrice: sc.maxPrice };
      linkList(res, ["insurer", "aggregator", "marketplace", "private"].map((k) => [t("kind." + k), searches((SRC.buy || []).filter((s) => s.kind === k), vals, sc.region)]));
    };
    f.append(button(t("search"), "btn", run));
    f.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
    const toBid = el("a", "", t("scan.toBid"));
    toBid.href = "#kalkyl";
    c.append(f, res, el("p", "note"));
    c.lastChild.append(toBid);
    if (sc.make || sc.model) run();
    channels(g, SRC && SRC.buy, ["insurer", "aggregator", "marketplace", "private"], t("kopa.channels"));
  }
  function channels(g, list, kinds, title) {
    if (!list || !list.length) { card(g, "w12", title, t("noData")); return; }
    const c = card(g, "w12", title);
    for (const k of kinds) {
      const items = list.filter((s) => s.kind === k);
      if (!items.length) continue;
      c.append(el("h4", "", t("kind." + k)));
      const box = el("div", "chans");
      for (const s of items) box.append(chanCard(s));
      c.append(box);
    }
  }

  /* ---------- Delar ---------- */
  // Delar som brukar behövas för en typisk skada (turkiska namnen som i annonserna, svenska bredvid)
  const PACKS = {
    front: [["ön tampon", "främre stötfångare"], ["ön tampon demiri", "stötfångarbalk fram"], ["ön panel", "frontpanel"], ["kaput", "motorhuv"], ["sol far", "vänster strålkastare"], ["sağ far", "höger strålkastare"], ["radyatör", "kylare"], ["klima radyatörü (kondenser)", "AC-kondensor"], ["fan motoru", "kylfläkt"], ["panjur", "grill"], ["sol ön çamurluk", "vänster framskärm"], ["sağ ön çamurluk", "höger framskärm"]],
    rear: [["arka tampon", "bakre stötfångare"], ["arka tampon demiri", "stötfångarbalk bak"], ["bagaj kapağı", "baklucka"], ["sol stop lambası", "vänster baklykta"], ["sağ stop lambası", "höger baklykta"], ["arka panel", "bakpanel"]],
    side: [["ön kapı", "framdörr"], ["arka kapı", "bakdörr"], ["çamurluk", "skärm"], ["marşpiyel", "tröskel"], ["yan ayna", "sidospegel"], ["kapı camı", "sidoruta"]],
    airbag: [["sürücü airbag", "förarens krockkudde"], ["yolcu airbag", "passagerarens krockkudde"], ["airbag beyni", "krockkuddestyrenhet"], ["emniyet kemeri", "säkerhetsbälte"], ["torpido", "instrumentbräda"]],
    engine: [["çıkma motor (komple)", "begagnad motor (komplett)"], ["motor rektefiye", "motorrenovering"], ["silindir kapak contası", "topplockspackning"], ["triger seti", "kamremssats"], ["motor yağı ve filtre", "motorolja och filter"], ["su pompası", "vattenpump"]],
  };
  const partLabel = ([tr, sv]) => (lang === "tr" ? tr : tr + " (" + sv + ")");
  const trPart = (s) => String(s || "").replace(/\s*\([^)]*\)\s*$/, "").trim();
  function partOptions() { const gl = (SRC && SRC.glossary) || []; return [["", "—"], ...gl.map((x, i) => [String(i), x.sv + " · " + x.tr])]; }
  function vDelar(v) {
    head(v, "delar");
    const g = grid(v), p = ST.part;
    const c = card(g, "w12", t("scan.t"), t("delar.tip"));
    const f = el("div", "form");
    f.append(makeList(),
      field(t("make"), input("text", "make", p, { list: "makes", placeholder: "Opel" })),
      field(t("model"), input("text", "model", p, { placeholder: "Corsa" })),
      field(t("year"), input("number", "year", p, { min: "1990", max: "2027", placeholder: "2016" })),
      field(t("part"), select("pick", p, partOptions()), true),
      field(t("partFree"), input("text", "free", p, { placeholder: "ön tampon" })));
    const kind = el("div", "toggle");
    const res = el("div", "results");
    const run = () => {
      if (!SRC) { res.textContent = t("noData"); return; }
      const gl = SRC.glossary || [], pick = gl[Number(p.pick)];
      const part = (p.free || "").trim() || (pick ? pick.tr : "");
      if (!part && !p.make) { linkList(res, []); return; }
      const vals = { q: [p.make, p.model, p.year, part].filter(Boolean).join(" "), make: p.make, model: p.model, part, yearMin: p.year, damageKind: /motor/i.test(part) ? "engine" : "parts" };
      const kinds = p.kind === "used" ? ["used", "local"] : p.kind === "new" ? ["compare", "new"] : ["used", "compare", "new", "local"];
      linkList(res, kinds.map((k) => [t("kind." + k), searches((SRC.parts || []).filter((s) => s.kind === k), vals, "hatay")]));
      askFill();
    };
    for (const [k, label] of [["both", t("used") + " + " + t("newp")], ["used", t("used")], ["new", t("newp")]]) {
      const b = button(label, "", () => { p.kind = k; save(); for (const x of kind.children) x.setAttribute("aria-pressed", String(x === b)); run(); });
      b.setAttribute("aria-pressed", String(p.kind === k));
      kind.append(b);
    }
    f.append(field(" ", kind), button(t("search"), "btn", run));
    f.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
    c.append(f, res);
    // Ett meddelande till flera çıkmacı på en gång, med bilen och delarna från kalkylen
    const a = card(g, "w12", t("ask.t"), t("ask.s"));
    const ta = el("textarea", "msg");
    ta.rows = 9;
    const row = el("div", "row");
    // The car and the parts: the calculation's parts when it has some, else the part searched for here (left as typed once edited)
    function askFill() {
      if (ta.dataset.edited) return;
      const calc = ST.calc || {}, gl = (SRC && SRC.glossary) || [], pick = gl[Number(p.pick)];
      // (a match's parts, when the part search came from one of the eleven matches and still asks for its part)
      let wanted = p.list && p.listFor === p.free ? p.list.slice() : (calc.parts || []).map((x) => trPart(x.n)).filter(Boolean);
      if (!wanted.length) wanted = [(p.free || "").trim() || (pick ? pick.tr : "")].filter(Boolean);
      const carName = [[p.make, p.model].filter(Boolean).join(" ") || calc.name || "", p.year || calc.year || ""].filter(Boolean).join(" ");
      ta.value = "Merhaba, " + (carName || "aracım") + " için aşağıdaki parçalara ihtiyacım var:\n" + (wanted.length ? wanted : ["…"]).map((x) => "- " + x).join("\n") +
        "\n\nÇıkma ve muadil fiyatlarınızı, parçaların durumunu ve Hatay'a kargo/teslim ücretini yazar mısınız? Şasi numarasını gönderebilirim. Teşekkürler.";
      if (row.lastChild) row.lastChild.href = waUrl(ta.value);
    }
    row.append(copyButton(t("copyText"), () => ta.value), extLink(t("whatsapp"), "https://wa.me/", "btn"));
    askFill();
    ta.addEventListener("input", () => { ta.dataset.edited = "1"; row.lastChild.href = waUrl(ta.value); });
    a.append(ta, row);
    if (p.pick || p.free) run();
    channels(g, SRC && SRC.parts, ["used", "compare", "new", "local"], t("kopa.channels"));
    const gl = (SRC && SRC.glossary) || [];
    if (gl.length) {
      const c2 = card(g, "w12", t("delar.gloss"));
      const q = el("input");
      q.type = "search";
      q.placeholder = t("delar.filter");
      const wrap = el("div", "tb-wrap");
      const draw = () => {
        const s = q.value.trim().toLowerCase();
        const tb = el("table"), th = el("thead"), tr = el("tr"), body = el("tbody");
        for (const h of ["Svenska", "Türkçe", "English"]) tr.append(el("th", "", h));
        th.append(tr);
        for (const x of gl.filter((x) => !s || (x.sv + " " + x.tr + " " + (x.en || "")).toLowerCase().includes(s))) { const r = el("tr"); r.append(el("td", "", x.sv), el("td", "", x.tr), el("td", "", x.en || "")); body.append(r); }
        tb.append(th, body);
        wrap.textContent = "";
        wrap.append(tb);
      };
      q.addEventListener("input", draw);
      c2.append(field(t("delar.filter"), q), wrap);
      draw();
    }
  }

  /* ---------- Verkstad ---------- */
  const JOBS = { kaporta: "kaporta", boya: "oto boya", mekanik: "oto tamir", motor: "motor rektefiye", cikmamotor: "çıkma motor", elektrik: "oto elektrik", airbag: "airbag tamiri", sasi: "şasi düzeltme", cam: "oto cam", lastik: "lastikçi", cikma: "çıkma parça", ekspertiz: "oto ekspertiz", cekici: "oto çekici" };
  // Hatays 15 distrikt (ilçe), Antakya först och resten i turkisk bokstavsordning
  const PLACES = ["Antakya", "Altınözü", "Arsuz", "Belen", "Defne", "Dörtyol", "Erzin", "Hassa", "İskenderun", "Kırıkhan", "Kumlu", "Payas", "Reyhanlı", "Samandağ", "Yayladağı"];
  function vVerkstad(v) {
    head(v, "verk");
    const g = grid(v), w = ST.verk;
    const c = card(g, "w12", t("verk.map"));
    const f = el("div", "form");
    const res = el("div", "results");
    if (!PLACES.includes(w.place)) w.place = PLACES[0];
    if (!JOBS[w.job]) w.job = Object.keys(JOBS)[0];
    const maps = (q) => "https://www.google.com/maps/search/?api=1&query=" + encodeURIComponent(q);
    const run = () => {
      const q = JOBS[w.job] + " " + w.place + ", Hatay";
      linkList(res, [[t("job." + w.job) + " · " + w.place, [
        { s: { name: "Google Maps" }, url: maps(q), sorted: false },
        { s: { name: "Google Maps · " + t("verk.sanayi") }, url: maps(w.place + " sanayi sitesi, Hatay"), sorted: false },
        { s: { name: "Yandex Haritalar" }, url: "https://yandex.com.tr/harita/?text=" + encodeURIComponent(q), sorted: false },
      ]]]);
      drawLocal();
    };
    f.append(field(t("job"), select("job", w, Object.keys(JOBS).map((k) => [k, t("job." + k)]), run)), field(t("place"), select("place", w, PLACES.map((p) => [p, p]), run)), button(t("search"), "btn", run));
    c.append(f, res);
    // Industriområdena på den valda orten först, sedan de som gäller hela Hatay
    const rep = (SRC && SRC.repair) || [];
    const c2 = rep.length ? card(g, "w12", t("verk.local")) : null, box = el("div", "chans");
    if (c2) c2.append(box);
    function drawLocal() {
      if (!c2) return;
      box.textContent = "";
      const here = rep.filter((r) => tx(r.district).includes(w.place)), all = rep.filter((r) => !PLACES.some((p) => tx(r.district).includes(p)));
      if (!here.length) box.append(el("p", "empty", t("verk.none", { p: w.place })));
      for (const r of here.concat(all)) box.append(chanCard(Object.assign({}, r, { url: r.maps || r.url, where: r.district })));
      c2.querySelector("h3, h2") && (c2.querySelector("h3, h2").textContent = t("verk.local") + " · " + w.place);
    }
    run();
    const pr = (SRC && SRC.repairPrices) || [];
    if (pr.length) {
      const c3 = card(g, "w12", t("verk.prices"));
      const wrap = el("div", "tb-wrap"), tb = el("table"), th = el("thead"), tr = el("tr"), body = el("tbody");
      for (const h of [t("verk.price.job"), t("verk.price.price"), t("verk.price.src")]) tr.append(el("th", "", h));
      th.append(tr);
      for (const r of pr) {
        const row = el("tr"), src = el("td");
        if (r.url) src.append(extLink(r.src || r.url, r.url)); else src.textContent = r.src || "";
        if (r.date) src.append(document.createTextNode(" · " + r.date));
        row.append(el("td", "", lang === "sv" ? r.sv || r.job : r.job), el("td", typeof r.price === "string" ? "num" : "", tx(r.price)), src);
        body.append(row);
      }
      tb.append(th, body);
      wrap.append(tb);
      c3.append(wrap);
    }
  }

  /* ---------- Sälja ---------- */
  function adText(car, price) {
    const dmg = car.damage === "motor" ? "Motoru yenilenmiş/onarılmıştır." : car.damage === "both" ? "Kaza sonrası kaporta ve motor onarımı yapılmıştır." : "Kaza sonrası onarımı yapılmıştır.";
    const lines = [
      [car.name, car.year, car.km ? new Intl.NumberFormat("tr-TR").format(n(car.km)) + " km" : ""].filter(Boolean).join(" · "),
      "",
      "Satılık " + (car.name || "araç") + (car.year ? " (" + car.year + ")" : "") + ". " + dmg + " Değişen ve boyanan parçalar, hasar kaydı (TRAMER) ve onarım fotoğrafları paylaşılır; dilediğiniz ekspertize açıktır.",
      car.heavy ? "Not: Araç ağır hasar kayıtlıdır." : "",
      "",
      "Fiyat: " + trTL(price) + " · Pazarlık payı vardır.",
      "Konum: Hatay",
    ];
    return lines.filter((l, i) => l !== "" || (i > 0 && lines[i - 1] !== "")).join("\n").trim();
  }
  function vSalja(v) {
    head(v, "salja");
    const g = grid(v), sc = ST.scan;
    // Annons och pris för en av bilarna
    const ad = card(g, "w12", t("ad.t"), t("ad.s"));
    const list = cars().filter((x) => x.status !== "sald" || ST.ad.car === x.id);
    if (!list.length) ad.append(el("p", "empty", t("ad.none")));
    else {
      const a = ST.ad;
      if (!list.some((x) => x.id === a.car)) a.car = list[0].id;
      const f = el("div", "form");
      const out = el("div", "adout");
      const draw = () => {
        const car = cars().find((x) => x.id === a.car) || list[0], r = totals(car);
        const sale = r.sale || n(car.market) * 0.8, listP = Math.ceil((sale * (1 + n(a.neg) / 100)) / 5000) * 5000;
        const min = a.min !== "" && a.min != null ? n(a.min) : r.profit != null ? Math.round(r.profit * 0.5) : 0;
        out.textContent = "";
        const tiles = el("div", "mini");
        const tile = (k, val, sub) => { const d = el("div", "mt"); d.append(el("div", "k", k), el("div", "v", tl(val))); if (sub) d.append(el("div", "x", sub)); tiles.append(d); };
        tile(t("listPrice"), listP, n(car.market) ? pct(((n(car.market) - listP) / n(car.market)) * 100) + " " + t("underMarket") : "");
        tile(t("salePrice"), sale, r.profit != null ? t("profit") + " " + tl(sale - r.cost) : "");
        tile(t("walkAway", { p: tl(min) }), r.cost + min, "");
        const ta = el("textarea", "msg");
        ta.rows = 9;
        ta.value = adText(car, listP);
        const row = el("div", "row");
        row.append(copyButton(t("copyText"), () => ta.value), extLink(t("whatsapp"), waUrl(ta.value), "btn"));
        ta.addEventListener("input", () => { row.lastChild.href = waUrl(ta.value); });
        out.append(tiles, ta, row);
      };
      f.append(field(t("ad.car"), select("car", a, list.map((x) => [x.id, x.name || x.plate || "?"]), draw), true), field(t("negotiation"), input("number", "neg", a, { min: "0", max: "30" }, draw)), field(t("minProfit"), input("number", "min", a, { min: "0", step: "5000" }, draw)));
      ad.append(f, out);
      draw();
    }
    const c = card(g, "w12", t("salja.compare"), t("salja.compareS"));
    const f = el("div", "form");
    const res = el("div", "results");
    const run = () => {
      if (!SRC) { res.textContent = t("noData"); return; }
      const vals = { make: sc.make, model: sc.model, q: [sc.make, sc.model].filter(Boolean).join(" "), yearMin: sc.yearMin, yearMax: sc.yearMax };
      if (!vals.q) { linkList(res, []); return; }
      const sell = (SRC.sell || []).filter((s) => s.compare && s.compare.pattern).map((s) => Object.assign({}, s, { search: s.compare }));
      linkList(res, [[t("salja.channels"), searches(sell, vals, sc.region)]]);
    };
    f.append(makeList(),
      field(t("make"), input("text", "make", sc, { list: "makes", placeholder: "Opel" })),
      field(t("model"), input("text", "model", sc, { placeholder: "Corsa" })),
      field(t("yearMin"), input("number", "yearMin", sc, { min: "1990", max: "2027" })),
      field(t("yearMax"), input("number", "yearMax", sc, { min: "1990", max: "2027" })),
      field(t("region"), select("region", sc, [["hatay", t("region.hatay")], ["near", t("region.near")], ["all", t("region.all")]])),
      button(t("search"), "btn", run));
    c.append(f, res);
    if (sc.make || sc.model) run();
    const sell = (SRC && SRC.sell) || [];
    if (sell.length) { const c2 = card(g, "w12", t("salja.channels")); const box = el("div", "chans"); for (const s of sell) box.append(chanCard(s)); c2.append(box); }
    const c3 = card(g, "w12", t("salja.check"));
    const ul = el("ul");
    for (const k of ["check.1", "check.2", "check.3", "check.4"]) ul.append(el("li", "", t(k)));
    c3.append(ul);
  }

  /* ---------- Kalkyl ---------- */
  function vKalkyl(v) {
    head(v, "kalk");
    if (!ST.calc) ST.calc = blankCalc();
    const c = ST.calc, b = ST.bud;
    if (!c.taxMode) Object.assign(c, { taxMode: "handlare", saleVat: 20, fixVatIn: true, fixedYear: 40000, carsYear: 12 });
    // 1. Budtaket
    const bc = card(v, "w12 bud", t("bud.t"), t("bud.s"));
    const bf = el("div", "form");
    const bres = el("div", "bud-res");
    const drawBud = () => {
      const r = maxBid(b, c);
      bres.textContent = "";
      const big = el("div", "bud-big");
      big.append(el("div", "k", t("maxBid")), el("div", "v", r.ok ? tl(Math.floor(r.hammer / 1000) * 1000) : "–"), el("div", "x", r.ok ? t("maxBidS") + (sekOf(r.hammer) ? " · " + t("inSek", { v: nf(Math.round(sekOf(r.hammer))) }) : "") : n(b.market) ? t("noBid") : ""));
      const parts = el("div", "bud-parts");
      const kv = (k, val) => { const d = el("div"); d.append(el("span", "", k), el("b", "", tl(val))); parts.append(d); };
      const dealer = c.taxMode === "handlare";
      kv(t("expSale"), r.sale); kv(t("repairEst") + " + " + pct(n(b.buffer)), r.repair); kv(t("feesEst"), r.fees); kv(t(dealer ? "target.net" : "target"), n(b.target));
      if (r.ok) kv(t("allIn"), r.allIn);
      if (r.ok && r.dealer) { kv(t("vatPay"), r.dealer.vatPay); kv(t("fixedShare"), r.dealer.fixedShare); kv(t("incomeTax", { p: pct(r.dealer.eff) }), r.dealer.tax); }
      bres.append(big, parts);
      if (r.ok) bres.append(el("p", "note", t("worst", { v: tl(r.worst) })));
      bres.append(el("p", "note", t(dealer ? "bud.dealer" : "bud.privat")));
      const to = button(t("toCalc"), "btn ghost small", () => {
        if (!r.ok) return;
        Object.assign(c, { bid: String(Math.floor(r.hammer / 1000) * 1000), market: b.market, salePrice: String(Math.round(r.sale / 1000) * 1000), months: b.months, damage: b.damage });
        if (!n(c.labor) && !n(c.paint) && !(c.parts || []).some((p) => n(p.p))) c.labor = String(Math.round(r.repair));
        save();
        rebuild("kalkyl");
      });
      bres.append(to);
    };
    const bnum = (k, attrs) => input("number", k, b, Object.assign({ min: "0" }, attrs || {}), drawBud);
    bf.append(field(t("damage"), select("damage", b, damageOptions().filter((o) => o[0] !== "any"), (d) => { b.buffer = d === "motor" ? 25 : d === "both" ? 25 : 10; save(); rebuild("kalkyl"); })),
      field(t("market"), bnum("market", { step: "10000", placeholder: "1000000" })),
      field(t("discount"), bnum("discount", { max: "60" })),
      field(t("repairEst"), bnum("repairEst", { step: "5000", placeholder: "160000" })),
      field(t("buffer"), bnum("buffer", { max: "100" })),
      field(t(c.taxMode === "handlare" ? "target.net" : "target"), bnum("target", { step: "5000", placeholder: "100000" })),
      field(t("months"), bnum("months", { step: "0.5" })));
    bc.append(bf, bres, el("p", "note", t("bud.from")));
    drawBud();
    // 2. Hela kalkylen
    const wrap = el("div", "calc");
    const form = el("div");
    const num = (k) => input("number", k, c, { min: "0", step: "100", inputmode: "decimal" });
    const fs = (legend, fields) => { const f = el("fieldset"); f.append(el("legend", "", legend)); const box = el("div", "form"); for (const x of fields) box.append(x); f.append(box); form.append(f); return f; };
    fs(t("kalk.car"), [field(t("name"), input("text", "name", c, { placeholder: "Opel Corsa 1.6" }), true), field(t("plate"), input("text", "plate", c, { placeholder: "31 ABC 123" })),
      field(t("status"), select("status", c, ["bevakar", "kopt", "lagas", "salu", "sald"].map((s) => [s, t("st." + s)]))), field(t("damage"), select("damage", c, damageOptions().filter((o) => o[0] !== "any"))),
      field(t("year"), input("number", "year", c, { min: "1990", max: "2027" })), field(t("km"), num("km")), field(t("market"), num("market")), field(t("deadline"), input("date", "deadline", c)),
      checkbox("heavy", c, t("heavy"))]);
    fs(t("kalk.buy"), [field(t("bid"), num("bid")), field(t("commission"), num("commission")), field(t("vat"), num("vat")), checkbox("vatIncl", c, t("vatIncl"), () => recalc()), field(t("tow"), num("tow")), field(t("ekspertizBuy"), num("ekspertizBuy"))]);
    const fix = fs(t("kalk.fix"), [field(t("labor"), num("labor")), field(t("paint"), num("paint")), field(t("other"), num("other"))]);
    fix.append(el("h4", "", t("partsList")));
    const plist = el("div", "parts");
    const drawParts = () => {
      plist.textContent = "";
      c.parts.forEach((p, i) => {
        const r = el("div", "prow");
        const a = el("input"); a.value = p.n || ""; a.placeholder = t("partName"); a.setAttribute("list", "partnames");
        const pr = el("input"); pr.type = "number"; pr.min = "0"; pr.step = "100"; pr.value = p.p || ""; pr.placeholder = t("partPrice");
        const x = button("×", "", () => { c.parts.splice(i, 1); if (!c.parts.length) c.parts.push({ n: "", p: "" }); save(); drawParts(); recalc(); });
        x.setAttribute("aria-label", t("remove"));
        a.addEventListener("input", () => { p.n = a.value; save(); });
        pr.addEventListener("input", () => { p.p = pr.value; save(); recalc(); });
        r.append(a, pr, x);
        plist.append(r);
      });
    };
    const dl = el("datalist");
    dl.id = "partnames";
    for (const x of (SRC && SRC.glossary) || []) { const o = el("option"); o.value = lang === "tr" ? x.tr : x.tr + " (" + x.sv + ")"; dl.append(o); }
    // Snabbval: delarna för en typisk skada på en gång
    const pk = el("div", "pkgs");
    pk.append(el("span", "", t("pkg.t") + ":"));
    for (const k of Object.keys(PACKS)) pk.append(button("+ " + t("pkg." + k), "btn ghost small", () => {
      c.parts = c.parts.filter((p) => p.n || p.p);
      for (const pr of PACKS[k]) if (!c.parts.some((p) => trPart(p.n) === pr[0])) c.parts.push({ n: partLabel(pr), p: "" });
      save(); drawParts(); recalc();
    }));
    fix.append(dl, pk, plist, button("+ " + t("addPart"), "btn ghost small", () => { c.parts.push({ n: "", p: "" }); save(); drawParts(); }));
    drawParts();
    fs(t("kalk.run"), [field(t("notaryBuy"), num("notaryBuy")), field(t("inspection"), num("inspection")), field(t("insurance"), num("insurance")), field(t("mtv"), num("mtv")), field(t("storage"), num("storage"))]);
    fs(t("kalk.sell"), [field(t("listing"), num("listing")), field(t("notarySell"), num("notarySell")), field(t("ekspertizSell"), num("ekspertizSell")), field(t("salePrice"), num("salePrice")), field(t("months"), num("months")), field(t("rate"), num("rate"))]);
    // Skatt: som handlare (det man är vid fler än tre bilar per år) eller som privatperson
    const taxFs = fs(t("kalk.tax"), [field(t("taxMode"), select("taxMode", c, [["handlare", t("mode.handlare")], ["privat", t("mode.privat")]], () => rebuild("kalkyl")), true)]);
    if (c.taxMode === "handlare") {
      const box = taxFs.querySelector(".form");
      box.append(field(t("saleVat"), num("saleVat")), field(t("fixedYear"), num("fixedYear"), true), field(t("carsYear"), num("carsYear")), checkbox("fixVatIn", c, t("fixVatIn"), () => recalc()));
      taxFs.append(el("p", "note", t("dealerNote")));
    } else taxFs.append(el("p", "note", t("privatNote")));
    form.append(el("p", "note", t("kalk.defaults")));
    const sum = el("aside", "sum");
    sum.setAttribute("aria-live", "polite");
    wrap.append(form, sum);
    v.append(wrap);
    function recalc() {
      const r = totals(c);
      sum.textContent = "";
      const line = (k, val, cls, sign) => { const d = el("div"); d.append(el("div", "k", k)); const x = el("div", "v" + (cls ? " " + cls : ""), tl(val)); if (sign) x.dataset.sign = sign; d.append(x); const s = sekOf(val); if (s != null && val) d.append(el("div", "x", t("inSek", { v: nf(Math.round(s)) }))); sum.append(d); return d; };
      if (r.score) { const s = el("div", "score", t("score." + r.score)); s.dataset.s = r.score; s.title = t("score.help"); sum.append(s); }
      line(t("totalCost"), r.cost, "big");
      const segs = [[t("kalk.buy"), r.buy, "#ffb340"], [t("kalk.fix"), r.fix, "#6aa8ff"], [t("kalk.run"), r.run, "#3fbf6a"], [t("kalk.sell"), r.sellCost, "#e87ba4"]];
      if (r.cost > 0) {
        const bar = el("div", "bar"), lg = el("div", "legend");
        for (const [name, val, col] of segs) {
          if (val <= 0) continue;
          const i = el("i"); i.style.setProperty("--c", col); i.style.width = ((val / r.cost) * 100).toFixed(2) + "%"; bar.append(i);
          const s = el("span"), k = el("i"); k.style.setProperty("--c", col); s.append(k, document.createTextNode(name + " " + tl(val))); lg.append(s);
        }
        sum.append(bar, lg);
      }
      sum.append(el("hr"));
      if (r.profit != null) {
        if (r.dealer) {
          // Som handlare: vinsten före skatt, momsen, de fasta kostnaderna och skatten, och det som blir kvar
          line(t("profit.gross"), r.profit, "", r.profit < 0 ? "neg" : "");
          const tx2 = el("div", "sens");
          for (const [k, val] of [[t("vatPay"), -r.dealer.vatPay], [t("fixedShare"), -r.dealer.fixedShare], [t("incomeTax", { p: pct(r.dealer.eff) }), -r.dealer.tax]]) { const d = el("div"); d.append(el("span", "", k), el("b", val < 0 ? "neg" : "", tl(val))); tx2.append(d); }
          sum.append(tx2);
        }
        line(t(r.dealer ? "net" : "profit"), r.left, "big", r.left < 0 ? "neg" : "pos");
        sum.append(el("div", "x", t("margin") + " " + pct(r.margin) + " · " + t("roi") + " " + pct(r.roi) + (r.under != null ? " · " + pct(r.under) + " " + t("underMarket") : "")));
        const pm = line(t("profitMonth"), r.perMonth, "", r.perMonth < 0 ? "neg" : "pos");
        if (r.capital) pm.append(el("div", "x", t("afterCapital", { v: tl(r.left - r.capital) })));
        const sens = el("div", "sens");
        sens.append(el("div", "k", t("sens")));
        for (const [k, val] of [["sens.rep", r.worse.rep], ["sens.price", r.worse.price], ["sens.both", r.worse.both]]) { const d = el("div"); d.append(el("span", "", t(k)), el("b", val < 0 ? "neg" : "", tl(val))); sens.append(d); }
        sum.append(sens);
      }
      line(t("breakeven"), r.breakeven);
      const row = el("div", "row");
      const sv = button(t("kalk.save"), "btn", () => {
        const list = cars(), car = Object.assign(JSON.parse(JSON.stringify(c)), { id: c.id || "c" + Date.now().toString(36), updated: new Date().toISOString() });
        c.id = car.id;
        const i = list.findIndex((x) => x.id === car.id);
        if (i >= 0) list[i] = car; else list.unshift(car);
        setCars(list);
        save();
        sv.textContent = t("kalk.saved");
        setTimeout(() => (sv.textContent = t("kalk.save")), 1800);
      });
      row.append(sv, button(t("kalk.reset"), "btn ghost", () => { ST.calc = blankCalc(); save(); rebuild("kalkyl"); }));
      sum.append(row);
    }
    form.addEventListener("input", () => { recalc(); drawBud(); });
    form.addEventListener("change", () => { recalc(); drawBud(); });
    recalc();
  }

  /* ---------- Mina bilar ---------- */
  function vBilar(v) {
    head(v, "bilar");
    const list = cars(), g = grid(v);
    const all = list.map((x) => ({ x, r: totals(x) }));
    // Nyckeltalen
    const sold = all.filter((a) => a.x.status === "sald" && a.r.left != null), stock = all.filter((a) => ["kopt", "lagas", "salu"].includes(a.x.status)), forSale = all.filter((a) => a.x.status === "salu" && a.r.left != null);
    const sumP = sold.reduce((s, a) => s + a.r.left, 0), sumM = sold.reduce((s, a) => s + a.r.months, 0);
    const k = el("div", "kpis w12");
    const kpi = (label, val, sub) => { const d = el("div", "kpi"); d.append(el("div", "k", label), el("div", "v", val)); if (sub) d.append(el("div", "x", sub)); k.append(d); };
    kpi(t("kpi.cars"), String(list.length), ["bevakar", "kopt", "lagas", "salu", "sald"].map((s) => all.filter((a) => a.x.status === s).length + " " + t("st." + s).toLowerCase()).join(" · "));
    kpi(t("kpi.stock"), tl(stock.reduce((s, a) => s + a.r.cost, 0)));
    kpi(t("kpi.planned"), tl(forSale.reduce((s, a) => s + a.r.left, 0)));
    kpi(t("kpi.profit"), tl(sumP), sold.length ? t("kpi.avg") + " " + tl(sumP / sold.length) : "");
    kpi(t("kpi.month"), sold.length ? tl(sumP / Math.max(1, sumM)) : "–");
    g.append(k);
    const c = card(g, "w12");
    const row = el("div", "row");
    row.append(
      button("+ " + t("bilar.new"), "btn", () => { ST.calc = blankCalc(); save(); built.delete("kalkyl"); location.hash = "#kalkyl"; }),
      button(t("bilar.export"), "btn ghost", () => download("bilar-" + new Date().toISOString().slice(0, 10) + ".json", JSON.stringify(cars(), null, 1), "application/json")),
      button(t("bilar.csv"), "btn ghost", () => {
        const rows = [[t("name"), t("plate"), t("status"), t("damage"), t("year"), t("market"), t("bid"), t("totalCost"), t("salePrice"), t("profit"), t("months"), t("profitMonth")]];
        for (const x of cars()) { const r = totals(x); rows.push([x.name, x.plate, t("st." + x.status), t("dmg." + (x.damage || "kaza")), x.year || "", n(x.market) || "", n(x.bid), Math.round(r.cost), r.sale || "", r.left != null ? Math.round(r.left) : "", r.months, r.perMonth != null ? Math.round(r.perMonth) : ""]); }
        download("bilar.csv", "﻿" + rows.map((r) => r.map((x) => '"' + String(x).replace(/"/g, '""') + '"').join(";")).join("\r\n"), "text/csv");
      }));
    const im = el("label", "btn ghost"), file = el("input");
    file.type = "file";
    file.accept = "application/json,.json";
    file.hidden = true;
    file.addEventListener("change", async () => { try { const arr = JSON.parse(await file.files[0].text()); if (Array.isArray(arr)) { setCars(arr); rebuild("bilar"); } } catch (_) {} });
    im.append(document.createTextNode(t("bilar.import")), file);
    row.append(im);
    c.append(row);
    if (!list.length) c.append(el("p", "empty", t("bilar.empty")));
    else {
      const box = el("div", "cars");
      const head2 = el("div", "car head");
      for (const h of [t("name"), t("status"), t("bid"), t("cost"), t("sold"), t("profit"), ""]) head2.append(el("div", h && h !== t("name") && h !== t("status") ? "num" : "", h));
      box.append(head2);
      // Bevakade bilar med sista budtid först, sedan resten
      const order = all.slice().sort((a, b) => (a.x.status === "bevakar" && b.x.status !== "bevakar" ? -1 : b.x.status === "bevakar" && a.x.status !== "bevakar" ? 1 : String(a.x.deadline || "9").localeCompare(String(b.x.deadline || "9"))));
      for (const { x, r } of order) {
        const it = el("div", "car");
        const nm = el("div");
        nm.append(el("b", "", x.name || "—"));
        const sub = [x.plate, x.year, x.damage ? t("dmg." + x.damage) : ""].filter(Boolean).join(" · ");
        if (sub) nm.append(el("div", "x", sub));
        if (x.example) nm.append(el("span", "tag warn", t("example")));
        if (x.status === "bevakar" && x.deadline) {
          const days = Math.ceil((new Date(x.deadline + "T23:59:59") - Date.now()) / 864e5);
          nm.append(el("div", "x" + (days <= 1 ? " hot" : ""), t("deadline") + ": " + (days < 0 ? t("passed") : days === 0 ? t("today") : t("daysLeft", { n: days }))));
        }
        const stSel = el("select");
        for (const s of ["bevakar", "kopt", "lagas", "salu", "sald"]) { const o = el("option", "", t("st." + s)); o.value = s; stSel.append(o); }
        stSel.value = x.status || "kopt";
        stSel.setAttribute("aria-label", t("status"));
        stSel.addEventListener("change", () => { const l = cars(), i = l.findIndex((y) => y.id === x.id); if (i >= 0) { l[i].status = stSel.value; setCars(l); rebuild("bilar"); } });
        const pf = el("div", "num " + (r.left == null ? "" : r.left < 0 ? "neg" : "pos"));
        pf.append(document.createTextNode(r.left == null ? "–" : tl(r.left)));
        if (r.dealer) pf.append(el("div", "x", t("afterTax")));
        if (r.perMonth != null) pf.append(el("div", "x", tl(r.perMonth) + " / " + (lang === "tr" ? "ay" : "mån")));
        const acts = el("div", "acts");
        acts.append(
          button(t("edit"), "btn ghost small", () => { ST.calc = JSON.parse(JSON.stringify(x)); save(); built.delete("kalkyl"); location.hash = "#kalkyl"; }),
          button(t("remove"), "btn ghost small", () => { if (confirm(t("removeQ", { n: x.name || "?" }))) { setCars(cars().filter((y) => y.id !== x.id)); rebuild("bilar"); } }));
        it.append(nm, stSel, el("div", "num", n(x.bid) ? tl(n(x.bid)) : "–"), el("div", "num", tl(r.cost)), el("div", "num", r.sale ? tl(r.sale) : "–"), pf, acts);
        if (x.example || x.note) it.append(el("p", "note full", x.example ? t("ex.note") : x.note));
        box.append(it);
      }
      c.append(box);
    }
    // Vad som lönar sig: per modell (bilens namn utan årtal och motor)
    const groups = new Map();
    for (const a of all) {
      if (a.r.left == null || !["sald", "salu"].includes(a.x.status)) continue;
      const key = String(a.x.name || "?").replace(/\b(19|20)\d{2}\b/g, "").replace(/\b\d\.\d\b.*$/, "").trim().split(/\s+/).slice(0, 2).join(" ") || "?";
      const o = groups.get(key) || { n: 0, p: 0, m: 0, u: [], sold: 0 };
      o.n++; o.p += a.r.left; o.m += a.r.months; if (a.r.under != null) o.u.push(a.r.under); if (a.x.status === "sald") o.sold++;
      groups.set(key, o);
    }
    if (groups.size) {
      const b2 = card(g, "w12", t("best.t"), t("best.s"));
      const wrap = el("div", "tb-wrap"), tb = el("table"), th = el("thead"), tr = el("tr"), body = el("tbody");
      [[t("best.model"), ""], [t("best.n"), "num"], [t("profit") + " / " + t("name").toLowerCase(), "num"], [t("best.pm"), "num"], [t("best.under"), "num"]].forEach(([h, cls]) => tr.append(el("th", cls, h)));
      th.append(tr);
      for (const [key, o] of Array.from(groups).sort((a, b) => b[1].p / b[1].m - a[1].p / a[1].m)) {
        const r = el("tr");
        r.append(el("td", "", key), el("td", "num", o.n + (o.sold < o.n ? " (" + o.sold + " " + t("st.sald").toLowerCase() + ")" : "")), el("td", "num", tl(o.p / o.n)), el("td", "num", tl(o.p / Math.max(0.25, o.m))), el("td", "num", o.u.length ? pct(o.u.reduce((s, x) => s + x, 0) / o.u.length) : "–"));
        body.append(r);
      }
      tb.append(th, body);
      wrap.append(tb);
      b2.append(wrap);
    }
    const gal = card(g, "w12", t("bilar.gallery"));
    const gb = el("div", "gallery");
    for (const f of ["ford-1.jpg", "kia.jpg", "mercedes.jpg", "ford-2.jpg"]) { const i = el("img"); i.src = "images/" + f; i.alt = ""; i.loading = "lazy"; gb.append(i); }
    gal.append(gb);
  }
  function download(name, text, type) {
    const a = el("a");
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* ---------- Regler ---------- */
  const GROUPS = { handel: { sv: "Handel med bilar", tr: "Araç ticareti" }, pert: { sv: "Pert och svårt skadade bilar", tr: "Pert ve ağır hasarlı araçlar" }, kostnad: { sv: "Kostnader per affär", tr: "İşlem başına masraflar" }, skatt: { sv: "Skatter", tr: "Vergiler" }, kontroll: { sv: "Kontroller", tr: "Kontroller" } };
  function vRegler(v) {
    head(v, "regler");
    const rules = (SRC && SRC.rules) || [];
    const g = grid(v);
    if (!rules.length) { card(g, "w12", "", t("noData")); return; }
    for (const [k, name] of Object.entries(GROUPS)) {
      const items = rules.filter((r) => (GROUPS[r.group] ? r.group : "kontroll") === k);
      if (!items.length) continue;
      const c = card(g, "w12", tx(name));
      const box = el("div", "rules");
      for (const r of items) {
        const d = el("div", "rule");
        d.append(el("b", "", tx(r.topic) + (tx(r.value) ? " · " + tx(r.value) : "")), el("p", "", lang === "tr" ? r.tr || r.sv : r.sv || r.tr));
        const s = el("small");
        if (r.url) s.append(document.createTextNode(t("src") + ": "), extLink(r.src || r.url, r.url)); else if (r.src) s.append(document.createTextNode(t("src") + ": " + r.src));
        if (r.date) s.append(document.createTextNode(" · " + r.date));
        if (r.verified === false) s.append(document.createTextNode(" · " + t("unverified")));
        d.append(s);
        box.append(d);
      }
      c.append(box);
    }
  }

  /* ---------- Sidan ---------- */
  const built = new Set();
  function rebuild(k) { built.delete(k); const s = document.querySelector('.view[data-v="' + k + '"]'); if (s) { s.textContent = ""; if (s.dataset.on === "true") { built.add(k); BUILD[k](s); } } }
  function route() {
    const want = (location.hash || "").slice(1).toLowerCase();
    const k = VIEWS.includes(want) ? want : "kopa";
    for (const s of document.querySelectorAll(".view")) {
      const on = s.dataset.v === k;
      s.dataset.on = String(on);
      // (a view is built afresh each time it comes on show, so it reflects the cars and the calculation as they are now)
      if (on) { built.add(k); s.textContent = ""; try { BUILD[k](s); } catch (e) { console.error(e); s.append(el("p", "note", String(e.message))); } }
    }
    { const tp = $("#topp"); if (tp) tp.hidden = k !== "kopa"; }
    for (const a of document.querySelectorAll("#tabs a")) { if (a.dataset.v === k) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current"); }
    document.title = t("nav." + k) + " · " + t("brand");
  }
  function chrome() {
    document.documentElement.lang = lang;
    const tabs = $("#tabs");
    tabs.textContent = "";
    for (const k of VIEWS) { const a = el("a", "", t("nav." + k)); a.href = "#" + k; a.dataset.v = k; tabs.append(a); }
    for (const b of document.querySelectorAll(".lang button")) b.setAttribute("aria-pressed", String(b.dataset.lang === lang));
    for (const e of document.querySelectorAll("[data-t]")) e.textContent = t(e.dataset.t);
    const fx = $("#fx");
    fx.textContent = "";
    if (FX) fx.append(el("b", "", t("fx", { v: nf(FX.rate, 2) })), document.createTextNode(" · " + t("fxDate", { d: FX.date }))); else fx.textContent = t("fxNone");
    drawTopp();
    $("#foot").textContent = t("foot");
    const main = $("#main");
    main.textContent = "";
    for (const k of VIEWS) { const s = el("section", "view"); s.dataset.v = k; s.setAttribute("aria-labelledby", "h-" + k); main.append(s); }
    built.clear();
    route();
  }
  // Toppbilden: bilarna som gjorts, en i taget
  function hero() {
    const box = $("#heroImg"), files = ["ford-1.jpg", "kia.jpg", "mercedes.jpg", "ford-2.jpg"];
    const els = files.map((f) => { const i = el("i"); i.style.backgroundImage = 'url("images/' + f + '")'; box.append(i); return i; });
    let k = 0;
    els[0].dataset.on = "true";
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setInterval(() => { els[k].dataset.on = "false"; k = (k + 1) % els.length; els[k].dataset.on = "true"; }, 7000);
  }
  for (const b of document.querySelectorAll(".lang button")) b.addEventListener("click", () => { lang = b.dataset.lang; localStorage.setItem("hb-lang", lang); chrome(); });
  const mainTop = () => $("#main").offsetTop - $(".top").offsetHeight;
  window.addEventListener("hashchange", () => { route(); window.scrollTo({ top: Math.min(window.scrollY, mainTop()) }); });
  load().then(() => { chrome(); });
})();
