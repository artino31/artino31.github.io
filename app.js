/* Hatay Hasar · sidan. Olycksskadade (ibland motorskadade) bilar köps från försäkringsbolagen, lagas och säljs under
   marknadspriset; sidan hjälper till med varje steg på svenska och turkiska: budtaket före budet, sökningar hos alla källor
   (lägsta pris först där sajten tillåter det) för bilar, delar och marknadspris, verkstäder på kartan, en färdig delförfrågan och
   annonstext på turkiska, kalkylen med riskbuffert, känslighet och vinst per månad, och bilregistret med vad som lönar sig.
   Sidan söker inte själv på andra sajter: den bygger länkar som öppnas i webbläsaren. Källorna, avgifterna och reglerna läses ur
   data/sources.json, riktiga vrak ur data/wrecks.json och uppgraderingar ur data/upgrades.json (marknadspriserna ur data/matches.json), växelkursen ur data/kur.xml (TCMB, hämtas dagligen av Serenity). Bilarna sparas i webbläsarens lagring. */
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
  let SRC = null, FX = null, SEED = null, MATCH = null, PARTS = null, WRECKS = null, UPG = null, COMPS = null;

  const VIEWS = ["kopa", "delar", "verkstad", "salja", "kalkyl", "bilar", "regler"];
  const BUILD = { kopa: vKopa, delar: vDelar, verkstad: vVerkstad, salja: vSalja, kalkyl: vKalkyl, bilar: vBilar, regler: vRegler };

  /* ---------- Data ---------- */
  async function getText(f) { try { const r = await fetch("data/" + f, { cache: "no-store" }); return r.ok ? await r.text() : null; } catch (_) { return null; } }
  async function load() {
    const [s, x, seed, mt, pj, wj, uj, cj] = await Promise.all([getText("sources.json"), getText("kur.xml"), getText("cars-seed.json"), getText("matches.json"), getText("parts.json"), getText("wrecks.json"), getText("upgrades.json"), getText("comps.json")]);
    try { PARTS = pj ? JSON.parse(pj) : null; } catch (_) { PARTS = null; }
    try { COMPS = cj ? JSON.parse(cj) : null; } catch (_) { COMPS = null; }
    try { WRECKS = wj ? JSON.parse(wj) : null; } catch (_) { WRECKS = null; }
    try { UPG = uj ? JSON.parse(uj) : null; } catch (_) { UPG = null; }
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

  /* ---------- Finns annonsen kvar? ----------
     Ett klick på en annons (otocikma, Pert Dünyası, otosor) frågar först länkkontrollen på servern (netlify/functions/check.mjs)
     om annonsen finns kvar. Är den borta öppnas ingenting: sidan säger det, länken stryks och annonsen göms i fortsättningen.
     Svarar kontrollen inte inom tre sekunder (eller sidan körs utan den, här på datorn) öppnas annonsen som förut; alla länkar
     är dessutom kontrollerade när datan byggdes (tiden står i belägget). */
  const AD_HOST = /^https:\/\/www\.(otocikma\.com|pertdunyasi\.com|otosor\.com\.tr)\//;
  const DEAD = (() => { try { return JSON.parse(localStorage.getItem("hb-dead") || "{}"); } catch (_) { return {}; } })();
  function notice(msg) {
    let n = $("#hbNotice");
    if (!n) { n = el("div", "hb-notice"); n.id = "hbNotice"; n.setAttribute("role", "status"); document.body.append(n); }
    n.textContent = msg;
    n.dataset.on = "true";
    clearTimeout(notice.t);
    notice.t = setTimeout(() => { n.dataset.on = "false"; }, 4200);
  }
  async function openAd(url, from) {
    if (DEAD[url]) { notice(t("ad.gone")); return; }
    // (fönstret öppnas direkt vid klicket, så att webbläsaren inte stoppar det efter kontrollen)
    const win = window.open("", "_blank");
    if (from) from.classList.add("ad-checking");
    let ok = null;
    try {
      const r = await fetch("/.netlify/functions/check?u=" + encodeURIComponent(url), { signal: AbortSignal.timeout(3000) });
      if (r.ok) ok = (await r.json()).ok;
    } catch (_) {}
    if (from) from.classList.remove("ad-checking");
    if (ok === false) {
      DEAD[url] = Date.now();
      try { localStorage.setItem("hb-dead", JSON.stringify(DEAD)); } catch (_) {}
      if (from) from.classList.add("ad-dead");
      notice(t("ad.gone"));
      if (win) win.close();
      return;
    }
    if (win) { try { win.opener = null; } catch (_) {} win.location.href = url; } else window.open(url, "_blank", "noopener");
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("a[href]");
    if (!a || !AD_HOST.test(a.href) || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    openAd(a.href, a);
  }, true);

  /* ---------- Riktiga vrak, sida för sida ----------
     Bara riktiga bilar ur data/wrecks.json: vrak med pris i annonsen (otocikma, Pert Dünyasıs Hemen Al) räknas med just det priset,
     Pert Dünyasıs auktioner (budet syns bara för medlemmar) med budtaket: det högsta bud som ändå lämnar målvinsten från Kalkyl.
     Marknadspriset är medianen av riktiga annonser för modellen och årsmodellen, huvuddelen i skadan riktiga çıkma-annonser;
     arbete, lack, buffert, transport och avgifter är uppskattningar. En tung skada (çekme belgeli, ağır hasar) räknas till minst
     hälften av försäkringens skadebelopp, eller utan belopp till minst 30 % av marknadspriset. Elva per sida, högst två av samma
     modell på en sida. ‹ › eller ett svep i sidled (två fingrar på pekplattan, fingret på en pekskärm, piltangenterna) bläddrar;
     Ladda nya läser datan igen och går vidare en sida; Ångra tar tillbaka det senaste steget. Uppgraderingar, till höger om Ångra,
     visar riktiga bilar där ett utseendepaket höjer priset, med delarna och prisskillnaden ur riktiga annonser (data/upgrades.json). */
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
  /* En bil med en skada, räknad som i Kalkyl. o: bid (vrakpriset), year, vat / vatIncl, fees (Pert Dünyasıs avgifter vid fast pris),
     storage (deras avgifter vid auktion), tow (transport hit), floor (lägsta reparation vid tung skada), buffer */
  function deal(m, d, o) {
    o = o || {};
    const cls = (MATCH.classes || {})[m.class] || { parts: 1, labor: 1 }, f = MATCH.fees || {};
    const r100 = (v) => Math.round(v / 100) * 100;
    let pe = partEv(m, d), parts, labor, paint;
    if (Array.isArray(o.need) && o.need.length) {
      // Vrakets egna delar (ur skadebeskrivningen): var och en med sitt pris ur riktiga annonser som passar bilen exakt, annars
      // uppskattad efter bilens klass; arbete och lack per del
      parts = o.need.map((q) => {
        const ev = q.price != null && q.ad ? { med: q.price, n: q.n, min: q.min, max: q.max, yr: true, src: "otocikma", date: q.date, ad: q.ad } : null;
        return { tr: q.tr, sv: q.sv, k: q.k, p: q.price != null ? q.price : q.k === "motor" ? m.motor : r100(q.est * cls.parts), ev, est: q.price == null };
      });
      labor = r100(o.need.reduce((a, q) => a + (q.lab || 0), 0) * cls.labor);
      paint = r100(o.need.reduce((a, q) => a + (q.paint || 0), 0) * cls.labor);
      const withAd = parts.filter((p) => p.ev).sort((a, b) => b.p - a.p);
      pe = withAd.length ? withAd[0].ev : null;
    } else {
      parts = d.parts.map(([tr, sv, p]) => {
        const lead = pe && (p === "motor" ? d.id === "engine" : tr === LEAD_PART[d.id]);
        return { tr: p === "motor" ? "çıkma " + m.engine + " komple motor" : tr, sv, p: lead ? pe.med : p === "motor" ? m.motor : r100(p * cls.parts), ev: lead ? pe : null };
      });
      labor = r100(d.labor * cls.labor);
      paint = r100(d.paint * cls.labor);
    }
    const partsSum = parts.reduce((a, p) => a + p.p, 0);
    // (en tung skada: minst golvet, hälften av försäkringens skadebelopp eller 30 % av marknadspriset)
    const work = partsSum + labor + paint, extra = o.floor > work ? Math.round((o.floor - work) / 1000) * 1000 : 0;
    const bufPct = o.buffer != null ? o.buffer : d.buffer, buffer = Math.round(((work + extra) * bufPct) / 10000) * 100;
    const base = n(ST.bud.discount) || 20, disc = d.discount != null ? Math.min(d.discount, base) : base;
    // (moms på vrakfakturan: 1 % på personbilar, 20 % på lätta lastbilar och pickuper, enligt AXA:s villkor; privat säljare: ingen)
    const vat = o.vat != null ? o.vat : m.body === "van" || m.body === "pickup" ? 20 : 1, months = Math.round((d.months + m.sell) * 10) / 10;
    const bid = o.bid != null ? o.bid : Math.round((m.market * d.salvage) / 1000) * 1000;
    const c = Object.assign(blankCalc(), {
      name: m.make + " " + m.model + " " + m.engine, year: String(o.year || m.year), damage: d.kind, market: String(m.market), months, status: "bevakar",
      bid: String(bid), commission: o.fees && bid ? String((o.fees / bid) * 100) : "0", vat, vatIncl: o.vatIncl != null ? o.vatIncl : true,
      tow: String(o.tow != null ? o.tow : f.tow || ""), ekspertizBuy: String(f.ekspertizBuy || ""), notaryBuy: String(f.notaryBuy || ""), inspection: String(f.inspection || ""), insurance: String(f.insurance || ""), mtv: String(f.mtv || ""),
      storage: String(o.storage || ""), listing: String(f.listing || ""), notarySell: String(f.notarySell || ""), ekspertizSell: String(f.ekspertizSell || ""),
      parts: parts.map((p) => ({ n: p.tr + " (" + p.sv + ")", p: String(p.p) })), labor: String(labor), paint: String(paint), other: String(buffer + extra),
      salePrice: String(Math.round((m.market * (1 - disc / 100)) / 1000) * 1000), taxMode: "privat",
    });
    const r = totals(c), dealer = totals(Object.assign({}, c, { taxMode: "handlare" }));
    return { id: m.id + "/" + d.id, m, d, c, r, net: dealer.left, parts, pe, partsSum, labor, paint, buffer, bufPct, extra, disc, vat, months, capital: r.cost - r.sellCost };
  }
  let MODELS = null, WBYID = null;
  function modelOf(id) {
    if (!MATCH || !Array.isArray(MATCH.models)) return null;
    if (!MODELS || MODELS.of !== MATCH) MODELS = { of: MATCH, map: new Map(MATCH.models.map((m) => [m.id, m])) };
    return MODELS.map.get(id) || null;
  }
  const damageOf = (id) => ((MATCH && MATCH.damages) || []).find((d) => d.id === id) || null;
  const wrecksAll = () => (WRECKS && Array.isArray(WRECKS.wrecks) ? WRECKS.wrecks : []);
  function wreckById(id) { if (!WBYID || WBYID.of !== WRECKS) WBYID = { of: WRECKS, map: new Map(wrecksAll().map((w) => [w.id, w])) }; return WBYID.map.get(id) || null; }
  // Långt bort (inte Hatay eller grannarna): biltransport hit i stället för en vanlig bärgning (uppskattning)
  const NEAR_CITY = /hatay|antakya|iskenderun|defne|kırıkhan|adana|osmaniye|gaziantep|kahramanmaraş|mersin|kilis/i;
  const LONG_TOW = 25000;
  // (Pert Dünyasıs tjänsteavgift och akt vid auktion, som på auktionssidorna: 4 625 + 4 500 ₺ för ett litet bud, mer för ett stort)
  const PD_FEES = 12000;
  const goal = () => n(ST.bud && ST.bud.target) || 100000;
  const SRCN = { otocikma: "otocikma", pertdunyasi: "Pert Dünyası", otosor: "otosor" };
  // (sluttiden i turkisk tid, "2026-12-03 10:29"; äldre data skriver den utan nollor, "2026-12-3 10:29:0")
  const endsAt = (w) => { const m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{1,2})/.exec(w.end || ""); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4] - 3, +m[5]) : NaN; };
  const live = (w) => !w.auction || endsAt(w) > Date.now();
  // Nytt i den senaste hämtningen från nätet (data/wrecks.json: first, när vraket kom med; since, den första hämtningen)
  const isNew = (w) => !!(w && w.first && WRECKS && WRECKS.since && w.first > WRECKS.since && Date.now() - Date.parse(w.first) < 36 * 36e5);
  const nameOf = (x) => carName(x.m, x.w ? x.w.year : x.upg ? x.u.year : null);
  // (annonsen säger inte var skadan sitter: då står det så, fast den räknas som en frontskada)
  const dmgLabel = (x) => (x.w && !x.w.dmgKnown ? t("topp.dmgUnknown") : x.w && x.w.sum ? t("zone." + (x.w.nodmg ? "none" : x.w.dmg)) : tx(x.d));
  const endText = (w) => { const d = new Date(endsAt(w)); return isFinite(d) ? d.toLocaleString(loc(), { timeZone: "Europe/Istanbul", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : w.end || ""; };
  function wreckDeal(w) {
    const m0 = modelOf(w.model), d = damageOf(w.dmg) || damageOf("front");
    if (!m0 || !d) return null;
    const m = priced(m0), heavy = !!w.heavy;
    const o = { year: w.year, need: w.need, floor: w.insured ? w.insured * 0.5 : heavy ? m.market * 0.3 : 0, buffer: heavy ? Math.max(d.buffer, 20) : d.buffer, tow: NEAR_CITY.test(w.city || "") ? undefined : LONG_TOW };
    if (w.src === "pertdunyasi") o.vatIncl = false; else o.vat = 0;
    if (!w.auction) {
      if (!(w.price > 0)) return null;
      return Object.assign(deal(m, d, Object.assign(o, { bid: w.price, fees: w.fees ? n(w.fees.pd) + n(w.fees.file) : 0 })), { id: "w:" + w.id, w, heavy });
    }
    // En auktion: budtaket, det högsta klubbade priset som ändå lämnar målvinsten (samma räkning som Budtak under Kalkyl)
    o.storage = PD_FEES;
    const x0 = deal(m, d, Object.assign({}, o, { bid: 0 }));
    const b = maxBid({ market: m.market, discount: x0.disc, repairEst: x0.partsSum + x0.labor + x0.paint + x0.extra, buffer: x0.bufPct, months: x0.months, target: goal() }, x0.c);
    if (!b.ok) return null;
    const ceil = Math.floor(b.hammer / 1000) * 1000;
    return Object.assign(deal(m, d, Object.assign(o, { bid: ceil })), { id: "w:" + w.id, w, heavy, ceil, auction: true });
  }
  let WSTAT = { priced: 0, loss: 0, auct: 0, gone: 0 };
  function wreckList() {
    const sold = [], auct = [];
    WSTAT = { priced: 0, loss: 0, auct: 0, gone: 0 };
    for (const w of wrecksAll()) {
      if (!live(w) || DEAD[w.url]) { WSTAT.gone++; continue; }
      const x = wreckDeal(w);
      if (!x) continue;
      if (x.auction) { auct.push(x); WSTAT.auct++; } else { WSTAT.priced++; if (x.r.left > 0) sold.push(x); else WSTAT.loss++; }
    }
    sold.sort((a, b) => b.r.left - a.r.left);
    // (auktionerna: mest utrymme först, budtaket som andel av marknadspriset)
    auct.sort((a, b) => b.ceil / b.m.market - a.ceil / a.m.market);
    return sold.concat(auct);
  }
  /* ---------- Uppgraderingar ----------
     En riktig bil (en annons på otosor utan paketet, eller ett av vraken med pris) plus paketets delar (riktiga annonser på
     otocikma som passar årsmodellen), sålda för så mycket mer som paketbilarna kostar i riktiga annonser för samma modell,
     årsmodell och bränsle. Montering och lack per del är uppskattningar ur verkstadspriserna (stötfångarlack 5 000–15 000 ₺). */
  const FIT = { body: 30000, front: 12000, rear: 12000, grill: 1500 };
  function upgDeal(u) {
    const pk = UPG && UPG.packs && UPG.packs[u.key];
    if (!pk || !Array.isArray(u.kit) || !u.kit.length || !MATCH) return null;
    const f = MATCH.fees || {}, kit = u.kit.map((k) => Object.assign({ p: k.price }, k));
    const fit = kit.reduce((a, k) => a + (FIT[k.part] || 5000), 0), kitSum = kit.reduce((a, k) => a + k.p, 0);
    const line = (k) => ({ n: (lang === "tr" ? k.tr : k.tr + " (" + k.sv + ")") + " · " + pk.name, p: String(k.p) });
    let c, base = null, credit = 0, from;
    if (u.kind === "wreck") {
      const w = wreckById(u.wreck);
      base = w && live(w) ? wreckDeal(w) : null;
      if (!base || base.auction) return null;
      // (stötfångaren som skadan ändå byter: dess vanliga pris dras av från paketets)
      const swap = { front: "front", rear: "rear" }[base.d.id];
      if (swap && kit.some((k) => k.part === swap || k.part === "body")) { const old = base.parts.find((p) => p.tr === LEAD_PART[base.d.id]); credit = old ? old.p : 0; }
      c = JSON.parse(JSON.stringify(base.c));
      c.parts = c.parts.concat(kit.map(line), credit ? [{ n: t("upg.d.credit"), p: String(-credit) }] : []);
      c.labor = String(n(c.labor) + fit);
      from = n(base.c.salePrice);
    } else {
      const a = u.ad;
      if (!a || !(a.price > 0)) return null;
      from = a.price;
      c = Object.assign(blankCalc(), { name: u.make + " " + u.name + " " + u.year, year: String(u.year), damage: "kaza", months: 1, status: "bevakar",
        bid: String(a.price), commission: "0", vat: 0, vatIncl: true, tow: NEAR_CITY.test(a.city || "") ? "0" : String(f.tow || ""), ekspertizBuy: String(f.ekspertizBuy || ""),
        notaryBuy: String(f.notaryBuy || ""), inspection: "0", insurance: String(f.insurance || ""), mtv: "0", storage: "0", listing: String(f.listing || ""),
        notarySell: String(f.notarySell || ""), ekspertizSell: String(f.ekspertizSell || ""), parts: kit.map(line), labor: String(fit), paint: "0", other: "0", taxMode: "privat" });
    }
    const sale = Math.round((from * (1 + u.premium)) / 1000) * 1000;
    c.salePrice = String(sale);
    c.market = String(sale);
    const r = totals(c), dealer = totals(Object.assign({}, c, { taxMode: "handlare" }));
    const careful = totals(Object.assign({}, c, { salePrice: String(Math.round((from * (1 + u.premium / 2)) / 1000) * 1000) })).left;
    const m = modelOf(u.model) || { id: u.model, make: u.make, model: u.name, year: u.year, engine: "", market: sale, check: null };
    return { id: "u:" + u.id, upg: true, u, pk, m, w: base && base.w, base, c, r, net: dealer.left, careful, kit, kitSum, fit, credit, from, sale, capital: r.cost - r.sellCost, months: n(c.months) || 1 };
  }
  function upgList() {
    const out = [];
    for (const u of UPG && Array.isArray(UPG.cars) ? UPG.cars : []) { const x = upgDeal(u); if (x && x.r.left > 0) out.push(x); }
    // (ordnade efter den försiktiga vinsten: om köparna bara betalar halva premien)
    return out.sort((a, b) => b.careful - a.careful);
  }
  // (bara alternativ inom vald insats; från början högst 1 000 000 ₺, ungefär din storlek på affär; Alla visar allt)
  if (TP.max == null) TP.max = 1000000;
  const toppMode = () => (TP.mode === "upg" ? "upg" : "vrak");
  // (insatsen väljs för varje läge för sig: uppgraderingarna börjar med Alla, eftersom bilarna där är hela bilar i trafik)
  const maxOf = (mode) => n(mode === "upg" ? TP.maxU : TP.max);
  /* Sökningen i listan: varje ord ska finnas hos bilen (märke, modell, motor, stad, annonsens titel, källan, skadan); ett årtal
     som 2016 eller ett spann som 2014-2017 jämförs med årsmodellen. Stora och små bokstäver och turkiska tecken räknas lika. */
  const fold = (s) => String(s == null ? "" : s).toLocaleLowerCase("tr").replace(/[çğıöşüâåäë]/g, (c) => TRMAP[c] || c);
  const YR = /^((?:19|20)\d\d)(?:-((?:19|20)\d\d))?$/;
  function hayOf(x) {
    const w = x.w || {}, a = x.upg && x.u.ad ? x.u.ad : {};
    return fold([x.m.make, x.m.model, x.m.engine, w.city, w.title, w.src && (SRCN[w.src] || w.src), w.tag, x.d ? tx(x.d) : "", x.upg ? x.pk.name : "", a.city, a.title, x.heavy ? t("topp.heavy") : ""].filter(Boolean).join(" "));
  }
  function matchQ(x, q) {
    const ws = fold(q).split(/[\s,;]+/).filter(Boolean);
    if (!ws.length) return true;
    const y = x.w ? x.w.year : x.upg ? x.u.year : x.m.year;
    let h = null;
    return ws.every((wd) => {
      const r = YR.exec(wd);
      if (r) return r[2] ? y >= +r[1] && y <= +r[2] : y === +r[1];
      if (h == null) h = hayOf(x);
      return h.includes(wd);
    });
  }
  const pool = (mode) => { const all = mode === "upg" ? upgList() : wreckList(), mx = maxOf(mode), q = TP.q || ""; return all.filter((x) => (!(mx > 0) || x.capital <= mx) && matchQ(x, q)); };
  // Samma sökning hos alla källor (Köpa): märket och modellen ur rutan, ett årtal som årsmodell
  function toScanQ(q) {
    const ws = String(q || "").trim().split(/\s+/).filter(Boolean), yr = ws.map((w) => YR.exec(w)).find(Boolean), rest = ws.filter((w) => !YR.test(w));
    const models = (MATCH && MATCH.models) || [], makes = new Map(models.map((m) => [fold(m.make), m.make]));
    let make = "", i0 = 0;
    if (rest.length > 1 && makes.has(fold(rest[0] + " " + rest[1]))) { make = makes.get(fold(rest[0] + " " + rest[1])); i0 = 2; }
    else if (rest.length && makes.has(fold(rest[0]))) { make = makes.get(fold(rest[0])); i0 = 1; }
    const model = rest.slice(i0).join(" ");
    // (bara en modell: märket ur marknadsdatan)
    if (!make && model) { const m = models.find((m) => fold(m.model).split(/\s+/)[0] === fold(rest[0])); if (m) make = m.make; }
    Object.assign(ST.scan, { make, model, yearMin: yr ? yr[1] : "", yearMax: yr ? yr[2] || yr[1] : "", maxPrice: "" });
    save();
    go("kopa");
  }
  const MAXES = [0, 400000, 600000, 800000, 1000000, 1500000, 2000000, 3000000];
  // Sidorna: elva i taget i rangordning, högst två av samma märke och modell på en sida (en tredje flyttar till nästa sida med plats)
  function paginate(list) {
    // (när du söker visas alla träffar i rangordning, utan gränsen per modell)
    const pages = [], key = (x) => x.m.make + " " + x.m.model, per = (TP.q || "").trim() ? TOPN : 2;
    for (const x of list) {
      let p = pages.find((pg) => pg.length < TOPN && pg.filter((y) => key(y) === key(x)).length < per);
      if (!p) { p = []; pages.push(p); }
      p.push(x);
    }
    return pages;
  }

  // Ingen riktig bild: märket på en bricka med sidans logga (aldrig en ritad bil)
  function logoTile(make, sub) {
    const f = el("figure", "m-photo m-logo");
    f.append(el("span", "mark"), el("b", "", make || "—"));
    if (sub) f.append(el("small", "", sub));
    return f;
  }

  // Gå till en vy och visa den (den byggs om med det nya läget)
  function go(k) {
    if (location.hash === "#" + k) rebuild(k); else location.hash = "#" + k;
    setTimeout(() => window.scrollTo({ top: mainTop(), behavior: "smooth" }), 60);
  }
  function toCar(x) {
    const y = x.w ? x.w.year : x.m.year;
    Object.assign(ST.scan, { make: x.m.make, model: x.m.model, yearMin: String(y - 1), yearMax: String(y + 1), damage: x.d ? x.d.kind : "kaza", maxPrice: "" });
    save();
    go("kopa");
  }
  function toParts(x) {
    if (x.upg) {
      Object.assign(ST.part, { make: x.m.make, model: x.m.model, year: String(x.u.year), pick: "", free: x.pk.name + " tampon", kind: "used", list: x.kit.map((k) => k.tr + " " + x.pk.name), listFor: x.pk.name });
      save(); go("delar"); return;
    }
    const free = x.d.id === "engine" ? x.m.engine + " " + x.d.search : x.d.search;
    Object.assign(ST.part, { make: x.m.make, model: x.m.model, year: String(x.w ? x.w.year : x.m.year), pick: "", free, kind: "used", list: x.parts.map((p) => p.tr), listFor: free });
    save();
    go("delar");
  }
  function toCalc(x) {
    const mode = (ST.calc && ST.calc.taxMode) || "handlare";
    ST.calc = Object.assign(JSON.parse(JSON.stringify(x.c)), { taxMode: mode });
    if (!x.upg) ST.calc.parts = x.parts.map((p) => ({ n: partLabel([p.tr, p.sv]), p: String(p.p) }));
    if (x.d) Object.assign(ST.bud, { market: String(x.m.market), discount: x.disc, repairEst: String(x.partsSum + x.labor + x.paint + (x.extra || 0)), buffer: x.bufPct != null ? x.bufPct : x.d.buffer, months: x.months, damage: x.d.kind });
    save();
    go("kalkyl");
  }
  const carName = (m, y) => m.make + " " + m.model + " " + (y || m.year);

  // Annonsens egen bild (länkad från annonsen, inte kopierad hit); utan bild sidans logga med märket
  // (ett tryck på bilden öppnar just den annonsen; resten av rutan söker som förut)
  function photo(img, src, alt, fallback, url) {
    if (!img) return fallback();
    const f = el("figure", "m-photo" + (url ? " m-link" : "")), i = el("img");
    i.src = img; i.alt = alt; i.loading = "lazy"; i.decoding = "async"; i.referrerPolicy = "no-referrer";
    i.addEventListener("error", () => f.replaceWith(fallback()));
    f.append(i, el("figcaption", "", src + (url ? " ↗" : "")));
    f.title = url ? t("topp.photoOpen", { s: src }) : t("topp.photo", { s: src });
    if (url) f.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); openAd(url, f); });
    if (url && DEAD[url]) f.classList.add("ad-dead");
    return f;
  }
  function carPhoto(x) {
    if (x.upg && x.u.kind === "ad") return photo(x.u.ad.img, "otosor", x.u.ad.title, () => logoTile(x.m.make, x.m.model), x.u.ad.url);
    const w = x.w;
    if (w) return photo(w.img || (w.imgs || [])[0], SRCN[w.src] || w.src, w.title, () => logoTile(x.m.make, x.m.model), w.url);
    return photo(x.m.check && x.m.check.img, x.m.check && x.m.check.src, nameOf(x), () => logoTile(x.m.make, x.m.model), x.m.check && x.m.check.url);
  }
  function partPhoto(x) {
    if (x.upg) {
      const k = x.kit.find((k) => k.ad && k.ad.img) || x.kit[0];
      return photo(k && k.ad && k.ad.img, "otocikma", k && k.ad ? k.ad.title : "", () => logoTile(x.m.make, x.pk.name), k && k.ad && k.ad.url);
    }
    return photo(x.pe && x.pe.ad && x.pe.ad.img, x.pe && x.pe.src, x.pe && x.pe.ad ? x.pe.ad.title : "", () => logoTile(x.m.make, tx(x.d)), x.pe && x.pe.ad && x.pe.ad.url);
  }
  // Stor bild med länk till annonsen, i belägget
  function evPhoto(img, url, alt, src) {
    const pa = Object.assign(el("a", "m-ev-ph"), { href: url, target: "_blank", rel: "noopener noreferrer" }), pi = el("img");
    pi.src = img; pi.alt = alt; pi.decoding = "async"; pi.referrerPolicy = "no-referrer";
    pi.addEventListener("error", () => pa.remove());
    pa.append(pi, el("span", "", t("topp.photo", { s: src })));
    return pa;
  }
  const evl = (a) => { a.target = "_blank"; a.rel = "noopener noreferrer"; return a; };
  const adLink = (url, label) => { const a = evl(Object.assign(el("a", "", label || t("topp.ev.ad")), { href: url })); if (DEAD[url]) { a.classList.add("ad-dead"); a.title = t("ad.gone"); } return a; };
  const upFirst = (v) => (v ? v.charAt(0).toLocaleUpperCase(lang === "tr" ? "tr" : "sv") + v.slice(1) : v);
  const adThumb = (ad, alt) => { if (!ad || !ad.img) return null; const a = adLink(ad.url, ""); a.textContent = ""; a.className = "pt-thumb"; const im = el("img"); im.src = ad.img.replace("/thumbs/", "/view/"); const t0 = ad.img; im.addEventListener("error", () => { if (im.src !== t0) im.src = t0; else a.remove(); }, { once: false }); im.alt = alt || ""; im.loading = "lazy"; im.decoding = "async"; im.referrerPolicy = "no-referrer"; a.append(im); return a; };
  function dialog() {
    let dlg = $("#mDlg");
    if (!dlg) {
      dlg = el("dialog", "m-dlg");
      dlg.id = "mDlg";
      dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
      document.body.append(dlg);
    }
    dlg.textContent = "";
    return dlg;
  }
  // Hela alternativet: kalkylen rad för rad, och vad som är riktiga annonser och vad som är uppskattning
  function showDeal(x) {
    if (x.upg) { showUpg(x); return; }
    const dlg = dialog(), w = x.w;
    const r = x.r, head = el("div", "m-dlg-h");
    const ttl = el("div");
    ttl.append(el("h3", "", nameOf(x) + " · " + x.m.engine), el("p", "", dmgLabel(x) + (x.heavy ? " · " + t("topp.heavy") : "") + (w && w.city ? " · " + w.city : "") + (w && !w.dmgKnown ? "" : " · " + tx(x.d.what))));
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
    const com = (n(x.c.bid) * n(x.c.commission)) / 100;
    line(t(x.auction ? "topp.d.ceil" : w ? "topp.d.buyAd" : "topp.d.buy", { p: pct(x.vat) }), tl(n(x.c.bid)), x.auction ? "" : "m-r-ev");
    if (com) line(t("topp.d.pdfees"), tl(com));
    for (const p of x.parts) line("· " + (lang === "tr" ? p.tr : p.tr + " (" + p.sv + ")") + (p.ev ? " · " + t("topp.ev.real") : ""), tl(p.p), "m-r-sub" + (p.ev ? " m-r-ev" : ""));
    line(t("topp.d.parts"), tl(x.partsSum));
    line(t("topp.d.labor"), tl(x.labor));
    if (x.paint) line(t("topp.d.paint"), tl(x.paint));
    if (x.extra) line(t("topp.d.extra"), tl(x.extra));
    line(t("topp.d.buffer", { p: pct(x.bufPct) }), tl(x.buffer));
    line(t(x.auction ? "topp.d.fees2" : "topp.d.fees"), tl(r.run + r.sellCost + n(x.c.tow) + n(x.c.ekspertizBuy)));
    line(t("topp.d.sale", { p: pct(x.disc), m: tl(x.m.market) }), tl(r.sale), "m-r-sum");
    line(t(x.auction ? "topp.d.profitAt" : "topp.d.profit"), tl(r.left), "m-r-big");
    line(t("topp.d.capital"), tl(x.capital));
    line(t("topp.d.net"), tl(x.net));
    if (r.worse) line(t("topp.d.worst"), tl(r.worse.both), r.worse.both < 0 ? "m-r-neg" : "");
    tb.append(body);
    const row = el("div", "row");
    row.append(button(t("topp.d.calc"), "btn", () => { dlg.close(); toCalc(x); }), button(t("topp.d.car"), "btn ghost", () => { dlg.close(); toCar(x); }), button(t("topp.d.part"), "btn ghost", () => { dlg.close(); toParts(x); }));
    // (belägg: vad som är riktiga annonser och vad som är uppskattning)
    const ev = el("div", "m-ev"), ck = x.m.check, cq = x.m.make + " " + x.m.model + " " + (w ? w.year : x.m.year);
    const rows = [];
    if (w) {
      const r0 = el("p", "m-ev-ok");
      const date = w.date || (WRECKS && WRECKS.date) || "";
      if (x.auction) r0.append(document.createTextNode(t("topp.ev.auct", { s: SRCN[w.src] || w.src, e: endText(w), v: tl(x.ceil), g: tl(goal()) }) + " "), adLink(w.url));
      else r0.append(document.createTextNode(t("topp.ev.wreck", { p: tl(w.price), s: SRCN[w.src] || w.src, d: w.title, c: w.city || "–", dt: date }) + " "), adLink(w.url));
      if (w.ok) r0.append(el("small", "m-okat", " " + t("ad.okAt", { v: when(w.ok) })));
      rows.push(r0);
      if (w.insured) rows.push(el("p", "m-ev-ok", t("topp.ev.ins", { v: tl(w.insured), f: tl(Math.round(w.insured * 0.5)) })));
      else if (x.heavy) rows.push(el("p", "m-ev-no", t("topp.ev.heavyNo", { f: tl(Math.round(x.m.market * 0.3)) })));
      if (w.sum) rows.push(el("p", "m-ev-ok", t("topp.ev.sum", { v: tx(w.sum) })));
      else if (!w.dmgKnown) rows.push(el("p", "m-ev-no", t("topp.ev.dmgGuess")));
      if (w.desc) rows.push(el("p", "m-ev-q", "“" + w.desc + "”"));
    }
    const row1 = el("p", ck ? "m-ev-ok" : "m-ev-no");
    if (ck) {
      const k = ck.n > 1 ? "topp.ev.med" : ck.n === 1 ? "topp.ev.one" : "topp.ev.ok";
      row1.append(document.createTextNode(t(k, { v: tl(x.m.market), p: tl(ck.price), d: ck.desc, s: ck.src, n: ck.n, lo: tl(ck.min), hi: tl(ck.max), dt: ck.date }) + " "), adLink(ck.url));
    } else row1.textContent = t("topp.ev.no", { v: tl(x.m.market) });
    const own = x.m.own, ag = ck ? ageDays(ck.date) : null;
    if (own) row1.textContent = t("topp.ev.own", { v: tl(own.market), d: own.date });
    else if (ck && ag != null && ag > 30) row1.append(document.createTextNode(" " + t("topp.ev.old", { n: ag })));
    if (w && !w.exact) row1.append(document.createTextNode(" " + t("topp.ev.near", { y: x.m.year })));
    // (delen: riktiga çıkma-annonser för den här bilen och årsmodellen)
    const pe = x.pe, lp = x.parts.find((p) => p.ev), pn = lp ? (lang === "tr" ? lp.tr : lp.sv) : "";
    const prow = el("p", pe ? "m-ev-ok" : "m-ev-no");
    if (w && w.need && w.need.length) {
      // (varje del som skadan kräver: den riktiga annonsen som passar bilen exakt, eller att ingen sådan hittades)
      prow.className = "m-ev-ok";
      prow.append(el("b", "", t("topp.ev.need", { n: x.parts.length })));
      const ul = el("ul", "m-ev-parts");
      for (const p of x.parts) {
        const li2 = el("li", p.ev ? "" : "m-ev-no"), nm2 = lang === "tr" ? p.tr : p.sv + " (" + p.tr + ")";
        if (p.ev && p.ev.ad) {
          li2.className = "pc";
          const ad = p.ev.ad, th = adThumb(ad, nm2), tx2 = el("div", "pc-t");
          const hd = el("div", "pc-h"); hd.append(el("span", "pc-n", upFirst(lang === "tr" ? p.tr : p.sv)), el("b", "pc-p", tl(p.p)));
          const meta = el("div", "pc-m", (p.ev.n > 1 ? t("topp.ev.cm", { n: p.ev.n, lo: tl(p.ev.min), hi: tl(p.ev.max) }) : t("topp.ev.c1")) + " · " + (ad.city || "–"));
          const ttl = el("div", "pc-d", ad.title);
          tx2.append(hd, meta, ttl);
          const ft = el("div", "pc-f"); ft.append(adLink(ad.url, t("topp.ev.ad") + " ↗"), ...(ad.ok ? [el("small", "m-okat", t("ad.okAt", { v: when(ad.ok) }))] : []));
          tx2.append(ft);
          li2.append(...[th].filter(Boolean), tx2);
        }
        else li2.textContent = t("topp.ev.needNo", { part: nm2, v: tl(p.p) });
        ul.append(li2);
      }
      prow.append(ul);
    } else if (pe && pe.ad) {
      prow.append(document.createTextNode(t(pe.n > 1 ? "topp.ev.part" : "topp.ev.part1", { fit: t(pe.yr ? "topp.ev.fitY" : "topp.ev.fitN"), part: pn, v: tl(pe.med), n: pe.n, lo: tl(pe.min), hi: tl(pe.max), d: pe.ad.title, p: tl(pe.ad.price), c: pe.ad.city, s: pe.src }) + " "), adLink(pe.ad.url));
    } else prow.textContent = t("topp.ev.partNo");
    const row2 = el("p", "m-ev-no", t(w ? "topp.ev.rest3" : pe ? "topp.ev.rest2" : "topp.ev.rest"));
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
    ls.append(adLink("https://www.sahibinden.com/arama?query_text=" + encodeURIComponent(cq), t("topp.ev.market")), adLink("https://www.arabam.com/ikinci-el/hasarli-araclar-hatay?sort=price.asc", t("topp.ev.salv")), adLink("https://www.otocikma.com/cikma-parca-ilan-ara?kelime=" + encodeURIComponent(x.m.make + " " + x.m.model) + "&order=priceAsc", t("topp.ev.parts")));
    ev.append(el("h4", "", t("topp.ev.h")));
    const phs = el("div", "m-ev-phs");
    if (w) for (const im of (w.imgs && w.imgs.length ? w.imgs : w.img ? [w.img] : []).slice(0, 2)) phs.append(evPhoto(im, w.url, w.title, SRCN[w.src] || w.src));
    if (ck && ck.img) phs.append(evPhoto(ck.img, ck.url, carName(x.m), ck.src));
    if (pe && pe.ad && pe.ad.img) phs.append(evPhoto(pe.ad.img.replace("/thumbs/", "/view/"), pe.ad.url, pe.ad.title, pe.src));
    if (phs.childNodes.length) ev.append(phs);
    ev.append(...rows, row1, prow, row2, ls, fm);
    dlg.append(head, pics, tb, ev, row, el("p", "note", t(w ? "topp.d.est2" : "topp.d.est")));
    dlg.showModal();
  }
  // En uppgradering: bilen, paketets delar och vad paketbilarna kostar i riktiga annonser
  function showUpg(x) {
    const dlg = dialog(), u = x.u, pk = x.pk, r = x.r, head = el("div", "m-dlg-h"), ttl = el("div");
    ttl.append(el("h3", "", nameOf(x) + " → " + t("upg.look", { p: pk.name })), el("p", "", t(u.kind === "ad" ? "upg.fromAd" : "upg.fromWreck") + (u.ad && u.ad.city ? " · " + u.ad.city : x.w && x.w.city ? " · " + x.w.city : "")));
    head.append(ttl, button("×", "m-x", () => dlg.close()));
    head.lastChild.setAttribute("aria-label", t("topp.d.close"));
    const pics = el("div", "m-dlg-pics");
    const pc = el("div", "m-sub m-car"), pp = el("div", "m-sub m-part");
    pc.append(carPhoto(x), el("span", "", t("upg.car")));
    pp.append(partPhoto(x), el("span", "", t("upg.parts", { p: pk.name })));
    pics.append(pc, pp);
    const tb = el("table", "m-tb"), body = el("tbody");
    const line = (k, v, cls) => { const tr = el("tr", cls || ""); tr.append(el("td", "", k), el("td", "", v)); body.append(tr); };
    // (ett vrak: vrakpriset och lagningen som i vrakets egen kalkyl, i en rad)
    if (x.base) line(t("upg.d.wreck", { p: tl(x.w.price) }), tl(x.base.r.buy + x.base.r.fix), "m-r-ev");
    else line(t("upg.d.car"), tl(x.from), "m-r-ev");
    for (const k of x.kit) line("· " + (lang === "tr" ? k.tr : k.tr + " (" + k.sv + ")") + " · " + pk.name + " · " + t("topp.ev.real"), tl(k.p), "m-r-sub m-r-ev");
    if (x.credit) line("· " + t("upg.d.credit"), tl(-x.credit), "m-r-sub");
    line(t("upg.d.fit"), tl(x.fit));
    line(t("topp.d.fees"), tl(r.run + r.sellCost + (x.base ? 0 : n(x.c.tow) + n(x.c.ekspertizBuy))));
    line(t("upg.d.sale", { p: pct(u.premium * 100) }), tl(r.sale), "m-r-sum");
    line(t("topp.d.profit"), tl(r.left), "m-r-big");
    line(t("upg.d.careful"), tl(x.careful), x.careful < 0 ? "m-r-neg" : "");
    line(t("topp.d.capital"), tl(x.capital));
    line(t("topp.d.net"), tl(x.net));
    tb.append(body);
    const ev = el("div", "m-ev");
    ev.append(el("h4", "", t("topp.ev.h")));
    const phs = el("div", "m-ev-phs");
    const ex = (pk.pairs || []).find((p) => p.img && p.url);
    if (ex) phs.append(evPhoto(ex.img, ex.url, ex.title, "otosor"));
    for (const k of x.kit.slice(0, 2)) if (k.ad && k.ad.img) phs.append(evPhoto(k.ad.img.replace("/thumbs/", "/view/"), k.ad.url, k.ad.title, "otocikma"));
    if (phs.childNodes.length) ev.append(phs);
    ev.append(el("p", "m-ev-ok", t("upg.ev.prem", { p: pk.name, n: u.pn, v: pct(u.premium * 100), nb: pk.nb, all: pct(pk.premium * 100), m: pk.n })));
    for (const p of (pk.pairs || []).slice(0, 3)) {
      const q = el("p", "m-ev-ok");
      q.append(document.createTextNode("· " + t("upg.ev.pair", { t: p.title, a: tl(p.pack), b: tl(p.base), nb: p.nb, y: p.year, c: p.city || "–" }) + " "));
      if (p.url) q.append(adLink(p.url));
      ev.append(q);
    }
    for (const k of x.kit) {
      const q = el("p", k.fit ? "m-ev-ok" : "m-ev-no");
      q.append(document.createTextNode(t(k.n > 1 ? "upg.ev.part" : "upg.ev.part1", { part: lang === "tr" ? k.tr : k.sv, p: pk.name, v: tl(k.price), n: k.n, lo: tl(k.min), hi: tl(k.max), d: k.ad.title, c: k.ad.city || "–", fit: t(k.fit ? "topp.ev.fitY" : "topp.ev.fitN") }) + " "), adLink(k.ad.url));
      ev.append(q);
    }
    if (u.ad) { const q = el("p", "m-ev-ok"); q.append(document.createTextNode(t("upg.ev.car", { d: u.ad.title, p: tl(u.ad.price), km: u.ad.km ? nf(u.ad.km) : "–", c: u.ad.city || "–" }) + " "), adLink(u.ad.url)); ev.append(q); }
    ev.append(el("p", "m-ev-no", t("upg.ev.rest")), el("p", "m-ev-warn", t("upg.honest", { p: pk.name })));
    const row = el("div", "row");
    row.append(button(t("topp.d.calc"), "btn", () => { dlg.close(); toCalc(x); }), button(t("upg.d.parts"), "btn ghost", () => { dlg.close(); toParts(x); }));
    dlg.append(head, pics, tb, ev, row, el("p", "note", t("upg.d.est")));
    dlg.showModal();
  }

  /* ---------- Jämför: riktiga exempel för just den bilen ----------
     Knappen Jämför på kortet visar riktiga annonser på otosor för samma märke, modell, årsmodell och bränsle (de närmaste
     årsmodellerna när de är få), med alla specifikationer, ordnade efter hur lika de är bilen på kortet (motor, hästkrafter,
     utrustning, växellåda, årsmodell), och annonser som försvunnit sedan förra hämtningen: troligen sålda, till ungefär sitt
     sista pris (slutpriser publiceras inte). Varje annons är kontrollerad (finns kvar, eller är verkligen borta) med tiden. */
  const compsOf = (x) => (COMPS && COMPS.models && COMPS.models[x.upg ? x.u.model : x.m.id]) || null;
  function specOf(title) {
    const s = String(title || "").toUpperCase().replace(/İ/g, "I");
    const cc = s.match(/\b(\d)\.(\d)\b/), hp = s.match(/\((\d{2,3})\)|\b(\d{2,3})\s*(?:HP|PS|BG)\b/);
    const auto = /\b(DSG|OTOMATIK|OTM|TIPTRONIC|EDC|EAT\d?|CVT|AT\d|S[ -]?TRONIC|STEPTRONIC|POWERSHIFT|DCT|ECVT|AMT)\b/.test(s);
    const manual = /\b(MANUEL|\dMT)\b/.test(s);
    return { cc: cc ? Number(cc[1] + cc[2]) * 100 : null, hp: hp ? Number(hp[1] || hp[2]) : null, gear: auto ? "Otomatik" : manual ? "Manuel" : "", words: s.split(/[^A-Z0-9]+/).filter((w) => w.length >= 3 && !/^\d+$/.test(w)) };
  }
  function closeness(me, a, year) {
    let sc = 0;
    if (a.y === year) sc += 3;
    if (me.cc && a.cc && Math.abs(a.cc - me.cc) <= 60) sc += 3;
    if (me.hp && a.hp && Math.abs(a.hp - me.hp) <= 8) sc += 2;
    if (me.gear && a.g && a.g.startsWith(me.gear)) sc += 1;
    const tw = String(a.t || "").toUpperCase().replace(/İ/g, "I");
    for (const w of me.words) if (tw.includes(w)) sc += 0.5;
    return sc;
  }
  const median = (v) => { const s = v.slice().sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
  const when = (iso) => { const d = new Date(iso); return isFinite(d) ? d.toLocaleString(loc(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : iso || ""; };
  function compRow(a, me, year, gone) {
    const li = el("li", "cmp-row"), ph = el("a", "cmp-ph");
    ph.href = a.url; ph.target = "_blank"; ph.rel = "noopener noreferrer";
    if (a.img) { const i = el("img"); i.src = a.img; i.alt = a.t; i.loading = "lazy"; i.referrerPolicy = "no-referrer"; i.addEventListener("error", () => i.remove()); ph.append(i); }
    const body = el("div", "cmp-b"), head = el("div", "cmp-h");
    const sc = closeness(me, a, year), exact = a.y === year && sc >= 6;
    head.append(el("b", "", a.t || "–"), el("span", "cmp-tag" + (exact ? " on" : ""), t(exact ? "cmp.exact" : "cmp.like")));
    const chips = el("div", "cmp-chips");
    // (ur annonssidan vid kontrollen: lackerade och bytta delar, och hur länge annonsen legat ute)
    const body2 = a.paint != null ? (a.paint || a.repl ? t("cmp.paint", { p: a.paint, r: a.repl }) : t("cmp.orig")) : "";
    const days = a.since ? Math.max(0, Math.round((Date.now() - Date.parse(a.since)) / 864e5)) : null;
    for (const c of [String(a.y), a.km != null ? nf(a.km) + " km" : "", a.cc ? nf(a.cc) + " cm³" : "", a.hp ? a.hp + " hk" : "", a.g, a.f, a.col, a.dr, a.c, body2, a.severe ? t("cmp.severe") : "", days != null ? t("cmp.since", { n: days }) : "", a.w ? t("cmp.warranty") : ""]) if (c) chips.append(el("span", "", c));
    const foot = el("div", "cmp-f");
    const price = el("b", "cmp-p", tl(a.p));
    foot.append(price);
    if (a.was) foot.append(el("small", "", t("cmp.was", { v: tl(a.was) })));
    foot.append(el("small", "cmp-ok", gone ? t("cmp.goneAt", { v: when(a.gone) }) : t("cmp.okAt", { v: when(a.ok) })));
    if (!gone) foot.append(adLink(a.url, t("topp.toAd")));
    body.append(head, chips, foot);
    li.append(ph, body);
    return li;
  }
  function showComps(x) {
    const c = compsOf(x);
    if (!c) return;
    const dlg = dialog(), head = el("div", "m-dlg-h"), ttl = el("div");
    const year = x.w ? x.w.year : x.upg ? x.u.year : x.m.year, src = x.w ? x.w.title : x.upg && x.u.ad ? x.u.ad.title : x.m.engine;
    const me = specOf(src + " " + (x.m.engine || ""));
    ttl.append(el("h3", "", t("cmp.t", { car: x.m.make + " " + x.m.model + " " + year })), el("p", "", t("cmp.mine", { v: src + (x.w && x.w.km ? ", " + nf(x.w.km) + " km" : "") })));
    head.append(ttl, button("×", "m-x", () => dlg.close()));
    head.lastChild.setAttribute("aria-label", t("topp.d.close"));
    const sorted = (l) => l.slice().sort((a, b) => closeness(me, b, year) - closeness(me, a, year) || Math.abs(a.y - year) - Math.abs(b.y - year) || a.p - b.p);
    const act = sorted(c.act || []), gone = sorted(c.gone || []);
    const box = el("div", "cmp");
    const same = act.filter((a) => a.y === year);
    box.append(el("h4", "", t("cmp.now", { n: act.length })));
    if (act.length) {
      box.append(el("p", "m-ev-ok", t("cmp.med", { v: tl(median((same.length ? same : act).map((a) => a.p))), n: (same.length ? same : act).length, y: same.length ? year : year + " ±1" })));
      const ul = el("ul", "cmp-list");
      for (const a of act) ul.append(compRow(a, me, year, false));
      box.append(ul);
    } else box.append(el("p", "m-ev-no", t("cmp.noneNow")));
    box.append(el("h4", "", t("cmp.sold", { n: gone.length })));
    if (gone.length) {
      box.append(el("p", "m-ev-ok", t("cmp.soldMed", { v: tl(median(gone.map((a) => a.p))), n: gone.length })));
      const ul = el("ul", "cmp-list");
      for (const a of gone) ul.append(compRow(a, me, year, true));
      box.append(ul);
    } else box.append(el("p", "m-ev-no", t("cmp.noneSold", { a: when(COMPS.before), b: when(COMPS.after) })));
    dlg.append(head, box, el("p", "note", t("cmp.note", { a: when(COMPS.before), b: when(COMPS.after) })));
    dlg.showModal();
  }
  function compButton(x) {
    const c = compsOf(x), n = c ? (c.act || []).length + (c.gone || []).length : 0;
    if (!n) return null;
    const b = button(t("cmp.btn", { n }), "m-cmp", (e) => { e.stopPropagation(); showComps(x); });
    b.title = t("cmp.btnTitle");
    return b;
  }

  function cardShell(x, i, label) {
    const li = el("li", "match" + (x.auction ? " m-auct" : "") + (x.upg ? " m-upg" : ""));
    li.style.setProperty("--i", i);
    const all = el("button", "m-all");
    all.type = "button";
    all.setAttribute("aria-label", t("topp.all", { v: label }));
    all.addEventListener("click", () => showDeal(x));
    li.append(all);
    return li;
  }
  const cap = (k, v, s) => { const d = el("div", "m-cap"); d.append(el("span", "", k), el("b", "", v), el("small", "", s)); return d; };
  function matchCard(x, i, rank) {
    const w = x.w, li = cardShell(x, i, nameOf(x) + ", " + dmgLabel(x));
    const head = el("div", "m-head"), nm = el("div", "m-name"), pr = el("div", "m-profit");
    const b0 = el("b", "", nameOf(x));
    if (isNew(w)) { const nw = el("span", "m-new", t("topp.new")); nw.title = t("topp.newTitle"); b0.append(nw); }
    nm.append(b0, el("small", "", dmgLabel(x) + (x.heavy ? " · " + t("topp.heavy") : "") + (w && w.city ? " · " + w.city.split(" / ")[0] : "")));
    if (x.auction) pr.append(el("b", "", tl(x.ceil)), el("small", "", t("topp.ceil")));
    else pr.append(el("b", "", tl(x.r.left)), el("small", "", t("topp.profit")));
    head.append(el("span", "m-rank", String(rank)), nm, pr);
    const pair = el("div", "m-pair");
    const car = el("button", "m-sub m-car"), part = el("button", "m-sub m-part");
    car.type = part.type = "button";
    car.setAttribute("aria-label", t("topp.d.car") + ": " + nameOf(x));
    part.setAttribute("aria-label", t("topp.d.part") + ": " + x.parts.map((p) => p.tr).join(", "));
    car.append(carPhoto(x), cap(t(x.auction ? "topp.auctCar" : "topp.car"), x.auction ? t("topp.ends", { v: endText(w) }) : t("topp.salvage", { v: tl(n(x.c.bid)) }), (SRCN[w.src] || w.src) + " · " + x.m.engine));
    const names = x.parts.map((p) => p.tr), more = names.length > 2 ? " " + t("topp.moreN", { n: names.length - 2 }) : "";
    part.append(partPhoto(x), cap(t("topp.part"), "çıkma " + tl(x.partsSum), names.slice(0, 2).join(", ") + more));
    car.addEventListener("click", () => toCar(x));
    part.addEventListener("click", () => toParts(x));
    pair.append(car, el("span", "m-plus", "+"), part);
    // (skadan i korthet, ur annonsen och bilderna, och varje del den kräver med sin egen annons)
    const sum = w.sum ? el("p", "m-dmg", tx(w.sum)) : null;
    let plist = null;
    if (w.need && w.need.length) {
      plist = el("ul", "m-parts");
      for (const p of x.parts) {
        const li2 = el("li", p.ev ? "" : "m-est"), nm2 = upFirst(lang === "tr" ? p.tr : p.sv) + " " + tl(p.p);
        if (p.ev && p.ev.ad) li2.append(...[adThumb(p.ev.ad, nm2)].filter(Boolean), adLink(p.ev.ad.url, nm2 + " ↗")); else li2.append(el("span", "", nm2 + " · " + t("topp.estShort")));
        plist.append(li2);
      }
    }
    const links = el("div", "m-links"), l1 = el("span"), l2 = el("span");
    l1.append(adLink(w.url, t(x.auction ? "topp.toAuct" : "topp.toAd")));
    const cb = compButton(x);
    if (cb) l1.append(cb);
    const pq = (x.parts[0] ? x.parts[0].tr : "çıkma") + " " + x.m.make + " " + x.m.model;
    l2.append(adLink("https://www.otocikma.com/cikma-parca-ilan-ara?kelime=" + encodeURIComponent(pq) + "&order=priceAsc", t("topp.ads")));
    links.append(l1, el("i"), l2);
    const foot = el("div", "m-foot");
    if (x.auction) foot.append(el("span", "", t("topp.goal", { v: tl(x.r.left) })), el("span", "", t("topp.sale", { v: tl(x.r.sale) })), el("span", "", t("topp.capital", { v: tl(x.capital) })), el("span", "", t("topp.months", { v: nf(x.months, 1) })));
    else foot.append(el("span", "", t("topp.sale", { v: tl(x.r.sale) })), el("span", "", t("topp.capital", { v: tl(x.capital) })), el("span", "", t("topp.months", { v: nf(x.months, 1) })), el("span", "", t("topp.net", { v: tl(x.net) })));
    li.append(...[head, sum, pair, plist, links, foot].filter(Boolean));
    return li;
  }
  function upgCard(x, i, rank) {
    const u = x.u, pk = x.pk, li = cardShell(x, i, nameOf(x) + " → " + t("upg.look", { p: pk.name }));
    const head = el("div", "m-head"), nm = el("div", "m-name"), pr = el("div", "m-profit");
    nm.append(el("b", "", nameOf(x)), el("small", "", "→ " + t("upg.look", { p: pk.name }) + " · " + t(u.kind === "ad" ? "upg.ad" : "upg.wreck")));
    pr.append(el("b", "", tl(x.r.left)), el("small", "", t("topp.profit")));
    head.append(el("span", "m-rank", String(rank)), nm, pr);
    const pair = el("div", "m-pair"), car = el("div", "m-sub m-car"), part = el("div", "m-sub m-part");
    car.append(carPhoto(x), cap(t("upg.car"), u.kind === "ad" ? tl(u.ad.price) : t("topp.salvage", { v: tl(x.w.price) }), u.kind === "ad" ? (u.ad.city || "") + (u.ad.km ? " · " + nf(u.ad.km) + " km" : "") : (x.w.city || "")));
    const names = x.kit.map((k) => k.tr);
    part.append(partPhoto(x), cap(t("upg.parts", { p: pk.name }), tl(x.kitSum), names.join(", ")));
    pair.append(car, el("span", "m-plus", "+"), part);
    const links = el("div", "m-links"), l1 = el("span"), l2 = el("span");
    l1.append(adLink(u.kind === "ad" ? u.ad.url : x.w.url, t("topp.toAd")));
    const cb = compButton(x);
    if (cb) l1.append(cb);
    const k0 = x.kit.find((k) => k.ad && k.ad.url);
    if (k0) l2.append(adLink(k0.ad.url, t("upg.partAd")));
    links.append(l1, el("i"), l2);
    const foot = el("div", "m-foot");
    foot.append(el("span", "", t("upg.prem", { v: pct(u.premium * 100), n: u.pn })), el("span", "", t("topp.sale", { v: tl(x.r.sale) })), el("span", "", t("topp.capital", { v: tl(x.capital) })), el("span", "", t("upg.careful", { v: tl(x.careful) })));
    li.append(head, pair, links, foot);
    return li;
  }

  // Ett steg i topplistan som Ångra kan ta tillbaka: läget, sidan i varje läge och insatsen
  function pushTopp() {
    TP.hist = (TP.hist || []).concat([JSON.stringify({ mode: toppMode(), pg: TP.pg || {}, max: TP.max, maxU: TP.maxU })]).slice(-30);
  }
  // Bläddra en sida (d = 1 framåt, -1 bakåt); vid första eller sista sidan gungar listan bara till
  function turn(d) {
    const mode = toppMode(), count = Math.max(1, paginate(pool(mode)).length);
    TP.pg = TP.pg || {};
    const at = Math.min(Math.max(0, TP.pg[mode] | 0), count - 1), to = at + d;
    if (to < 0 || to >= count) {
      const g = $("#topp .topp-grid");
      if (g) { g.classList.remove("edge-next", "edge-prev"); void g.offsetWidth; g.classList.add(d > 0 ? "edge-next" : "edge-prev"); }
      return false;
    }
    pushTopp();
    TP.pg[mode] = to;
    saveTopp();
    drawTopp(false, d);
    return true;
  }
  /* Svep i sidled över topplistan: två fingrar på pekplattan (eller musens sidhjul) eller fingret på en pekskärm bläddrar en sida
     per svep; piltangenterna gör detsamma när listan har fokus. Det lodräta scrollet är som vanligt, och webbläsaren går inte
     bakåt eller framåt i historiken av svepet över listan. */
  function toppSwipe(box) {
    if (box.dataset.swipe) return;
    box.dataset.swipe = "1";
    let acc = 0, last = 0, lock = false;
    box.addEventListener("wheel", (e) => {
      if (e.ctrlKey) return;
      const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1, dx = e.deltaX * k, dy = e.deltaY * k;
      if (Math.abs(dx) <= Math.abs(dy)) return;
      if (e.target.closest && e.target.closest("dialog, select")) return;
      e.preventDefault();
      const now = performance.now();
      if (now - last > 350) { acc = 0; lock = false; }
      last = now;
      if (lock) return; // (en sida per svep: pekplattans utrullning bläddrar inte vidare)
      acc += dx;
      if (Math.abs(acc) >= 80) { lock = true; turn(acc > 0 ? 1 : -1); acc = 0; }
    }, { passive: false });
    let sx = 0, sy = 0, on = false;
    box.addEventListener("touchstart", (e) => { if (e.touches.length !== 1) { on = false; return; } sx = e.touches[0].clientX; sy = e.touches[0].clientY; on = true; }, { passive: true });
    box.addEventListener("touchend", (e) => {
      const c = e.changedTouches[0];
      if (!on || !c) return;
      on = false;
      const dx = c.clientX - sx, dy = c.clientY - sy;
      if (Math.abs(dx) > 60 && Math.abs(dx) > 1.6 * Math.abs(dy)) turn(dx < 0 ? 1 : -1);
    }, { passive: true });
    box.addEventListener("keydown", (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey || (e.target.closest && e.target.closest("input, select, textarea, dialog"))) return;
      if (e.key === "ArrowRight") { e.preventDefault(); turn(1); } else if (e.key === "ArrowLeft") { e.preventDefault(); turn(-1); }
    });
  }
  function drawTopp(fresh, dir) {
    const box = $("#topp");
    if (!box) return;
    toppSwipe(box);
    box.textContent = "";
    const mode = toppMode(), upg = mode === "upg";
    const inner = el("div", "topp-in"), bar = el("div", "topp-bar"), info = el("div");
    const h = el("h2", "", t(upg ? "upg.t" : "topp.t"));
    h.id = "toppT";
    const list = MATCH ? pool(mode) : [], pages = paginate(list), count = Math.max(1, pages.length);
    TP.pg = TP.pg || {};
    const at = Math.min(Math.max(0, TP.pg[mode] | 0), count - 1);
    TP.pg[mode] = at;
    const date = upg ? (UPG && UPG.date) || "" : (WRECKS && (WRECKS.fetched ? when(WRECKS.fetched) : WRECKS.date)) || "";
    if (upg) info.append(h, el("p", "", t("upg.s", { n: list.length })));
    else info.append(h, el("p", "", t("topp.s", { n: WSTAT.priced + WSTAT.auct, p: WSTAT.priced, a: WSTAT.auct, d: date, g: tl(goal()) })));
    info.append(el("p", "topp-round", t("topp.page", { p: at + 1, n: count, all: list.length, d: date })));
    const acts = el("div", "topp-acts");
    const mx = el("label", "topp-max"), ms = el("select");
    for (const v of MAXES) { const o = el("option", "", v ? tl(v) : t("topp.maxAll")); o.value = String(v); ms.append(o); }
    ms.value = String(maxOf(mode) || 0);
    ms.addEventListener("change", () => { pushTopp(); if (upg) TP.maxU = n(ms.value); else TP.max = n(ms.value); TP.pg[mode] = 0; saveTopp(); drawTopp(true); });
    mx.append(el("span", "", t("topp.max")), ms);
    // ‹ Sida 2 / 6 ›
    const nav = el("div", "topp-nav"), prev = button("‹", "btn ghost", () => turn(-1)), next = button("›", "btn ghost", () => turn(1));
    prev.setAttribute("aria-label", t("topp.prev")); prev.title = t("topp.prev");
    next.setAttribute("aria-label", t("topp.next")); next.title = t("topp.next");
    prev.disabled = at <= 0; next.disabled = at >= count - 1;
    nav.append(prev, el("span", "topp-pn", (at + 1) + " / " + count), next);
    const more = button(t("topp.more"), "btn", async () => {
      more.disabled = true;
      // (datan läses igen: har hämtningen från nätet gett nya vrak sägs det och listan börjar om, annars nästa sida, runt till den första)
      const before = WRECKS && WRECKS.fetched, had = new Set(wrecksAll().map((w) => w.id));
      const [mt, pj, wj, uj, cj] = await Promise.all([getText("matches.json"), getText("parts.json"), getText("wrecks.json"), getText("upgrades.json"), getText("comps.json")]);
      try { if (cj) COMPS = JSON.parse(cj); } catch (_) {}
      try { if (mt) MATCH = JSON.parse(mt); } catch (_) {}
      try { if (pj) PARTS = JSON.parse(pj); } catch (_) {}
      try { if (wj) WRECKS = JSON.parse(wj); } catch (_) {}
      try { if (uj) UPG = JSON.parse(uj); } catch (_) {}
      const c2 = Math.max(1, paginate(pool(mode)).length), got = WRECKS && WRECKS.fetched;
      pushTopp();
      if (!upg && got && got !== before) {
        const nn = wreckList().filter((x) => !had.has(x.w.id)).length;
        TP.pg[mode] = 0;
        notice(nn ? t(nn === 1 ? "topp.newN1" : "topp.newN", { n: nn, v: when(got) }) : t("topp.noNewIn", { v: when(got) }));
      } else {
        TP.pg[mode] = ((TP.pg[mode] | 0) + 1) % c2;
        if (!upg && got) notice(t("topp.noNew", { v: when(got) }));
      }
      saveTopp();
      drawTopp(false, 1);
    });
    const undo = button(t("topp.undo"), "btn ghost", () => {
      if (!(TP.hist || []).length) return;
      try { const s = JSON.parse(TP.hist.pop()); TP.mode = s.mode; TP.pg = s.pg || {}; TP.max = s.max; TP.maxU = s.maxU; } catch (_) {}
      saveTopp();
      drawTopp(true);
    });
    undo.disabled = !(TP.hist || []).length;
    // Uppgraderingar: till höger om Ångra, växlar mellan vraken och bilarna där paketdelar höjer priset
    const up = button(t("upg.btn"), "btn ghost topp-upg", () => { pushTopp(); TP.mode = upg ? "vrak" : "upg"; saveTopp(); drawTopp(true); });
    up.setAttribute("aria-pressed", String(upg));
    up.title = t(upg ? "upg.off" : "upg.on");
    acts.append(mx, nav, more, undo, up);
    bar.append(info, acts);
    if (WRECKS && WRECKS.fetched) more.title = t("topp.fresh", { v: when(WRECKS.fetched) });
    // Sök i listan (märke, modell, år, stad …): listan följer rutan medan du skriver; tom ruta visar allt
    const qrow = el("div", "topp-q"), qi = el("input"), q = (TP.q || "").trim();
    qi.type = "search"; qi.id = "toppQ"; qi.value = TP.q || ""; qi.placeholder = t("topp.q.ph"); qi.autocomplete = "off"; qi.spellcheck = false;
    qi.setAttribute("aria-label", t("topp.q"));
    qi.addEventListener("input", () => {
      clearTimeout(drawTopp.qt);
      drawTopp.qt = setTimeout(() => {
        const pos = qi.selectionStart;
        TP.q = qi.value; TP.pg = TP.pg || {}; TP.pg[mode] = 0; saveTopp(); drawTopp(false);
        const q2 = $("#toppQ");
        if (q2) { q2.focus(); try { q2.setSelectionRange(pos, pos); } catch (_) {} }
      }, 220);
    });
    qrow.append(qi);
    if (q) {
      qrow.append(el("span", "topp-q-n", list.length ? t("topp.q.hits", { n: list.length, q }) : t("topp.q.none", { q })));
      if (!upg) qrow.append(button(t("topp.q.web", { q }), "btn ghost small", () => toScanQ(q)));
    }
    const ol = el("ol", "topp-grid" + (dir > 0 ? " go-next" : dir < 0 ? " go-prev" : fresh ? " fresh" : ""));
    ol.tabIndex = 0;
    ol.setAttribute("aria-label", t("topp.swipe"));
    const page = pages[at] || [];
    page.forEach((x, i) => ol.append((upg ? upgCard : matchCard)(x, i, at * TOPN + i + 1)));
    inner.append(bar, qrow);
    if (!page.length) inner.append(el("p", "empty", t(!MATCH ? "topp.none" : upg ? "upg.none" : "topp.none2")));
    else inner.append(ol);
    // Prickarna under listan: en per sida, ett tryck går dit
    if (count > 1) {
      // (många sidor: ett fönster av prickar kring sidan du är på)
      const dots = el("div", "topp-dots"), lo = Math.max(0, Math.min(at - 6, count - 13)), hi = Math.min(count, lo + 13);
      for (let k = lo; k < hi; k++) {
        const b = button("", "topp-dot" + (k === at ? " on" : ""), () => { if (k !== at) { pushTopp(); TP.pg[mode] = k; saveTopp(); drawTopp(false, k > at ? 1 : -1); } });
        b.setAttribute("aria-label", t("topp.pageN", { p: k + 1 }));
        if (k === at) b.setAttribute("aria-current", "page");
        dots.append(b);
      }
      inner.append(dots);
    }
    inner.append(el("p", "note", t("topp.swipeHint")));
    if (upg) inner.append(el("p", "note", tx(UPG && UPG.about)));
    else {
      inner.append(el("p", "note", tx(WRECKS && WRECKS.about) + (WRECKS && WRECKS.seen ? " " + t("topp.sorted", { seen: WRECKS.seen, ok: wrecksAll().length }) : "") + (WSTAT.loss ? " " + t("topp.lossN", { n: WSTAT.loss }) : "") + (WSTAT.gone ? " " + t("topp.goneN", { n: WSTAT.gone }) : "") + (WRECKS && WRECKS.notyet ? " " + t("topp.notyet", { n: WRECKS.notyet }) : "") + (WRECKS && WRECKS.checked ? " " + t("topp.checked", { v: when(WRECKS.checked) }) : "")));
      if (PARTS && PARTS.m) inner.append(el("p", "note", t("topp.partsAbout", { n: Object.keys(PARTS.m).length, a: Object.keys(PARTS.ads || {}).length, d: PARTS.date || "" })));
    }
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
      kopaHits(res, sc, base);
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
  // Vraken i listan som hämtas från nätet och passar sökningen (märke, modell, år, pris): ett tryck visar dem i topplistan
  function kopaHits(host, sc, base) {
    if (!MATCH || !WRECKS) return;
    const y0 = n(sc.yearMin), y1 = n(sc.yearMax), mp = n(sc.maxPrice), mx = maxOf("vrak");
    const hits = wreckList().filter((x) => matchQ(x, base) && (!y0 || x.w.year >= y0) && (!y1 || x.w.year <= y1) && (!mp || n(x.c.bid) <= mp) && (!(mx > 0) || x.capital <= mx));
    const p = el("p", "kopa-hits");
    if (!hits.length) p.textContent = t("kopa.hits0", { v: WRECKS.fetched ? when(WRECKS.fetched) : WRECKS.date || "" });
    else {
      p.append(el("span", "", t(hits.length === 1 ? "kopa.hits1" : "kopa.hits", { n: hits.length })));
      p.append(button(t("kopa.showHits"), "btn small", () => {
        pushTopp(); TP.mode = "vrak"; TP.q = base; TP.pg = TP.pg || {}; TP.pg.vrak = 0; saveTopp(); drawTopp(true);
        const b = $("#topp"); if (b) b.scrollIntoView({ behavior: "smooth", block: "start" });
      }));
    }
    host.prepend(p);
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
