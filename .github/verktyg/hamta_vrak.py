#!/usr/bin/env python3
"""Hämtar nya vrak från nätet till data/wrecks.json, så att sidan alltid har dagens alternativ.

Körs av GitHub (.github/workflows/vrak.yml) var tredje timme och går också att köra här på datorn. Källorna är de som
tillåter automatisk hämtning (robots.txt spärrar inte sidorna), i lugn takt:
  Pert Dünyası: pågående auktioner (försäkringsbolagens vrak via ENKA, Autogong och e-Sovtaj) och Doğrudan satış (fast pris).
  otocikma.com: kategorin Hasarlı Araç (skadade bilar från privatpersoner och çıkmacı, med pris).
sahibinden och arabam förbjuder automatisk hämtning och tas inte med; sidan länkar dit i stället.

Bara hela bilar som går att registrera igen tas med (inte hurda belgeli, delbilar, brand eller översvämning), och bara de som
finns i marknadsdatan (data/matches.json: märke, modell, årsmodell, bränsle), så att vinst och budtak går att räkna. Skadan
läses ur annonsens text. Det som granskats för hand tidigare (skadan i korthet och de exakta delarna) behålls för vrak som
finns kvar. Detaljsidorna hämtas en gång per vrak: uppgifterna sparas i datan, och vrak som sorterats bort efter detaljsidan
står i "skip" så att de inte hämtas igen. Om en källa inte svarar behålls dess vrak från förra hämtningen (de som inte slutat).

Användning: python3 -I .github/verktyg/hamta_vrak.py [sidans mapp] [--max-detaljer N]
"""
import collections
import datetime
import gzip
import html
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

try:
    sys.stdout.reconfigure(encoding="utf-8")
except Exception:
    pass

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
ROOT = os.path.abspath(ARGS[0] if ARGS else os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
DATA = os.path.join(ROOT, "data")
MAX_DETAILS = int(next((a.split("=", 1)[1] for a in sys.argv[1:] if a.startswith("--max-detaljer=")), "400"))
UA = "Mozilla/5.0 (compatible; HatayHasar/1.0; +https://artino31.github.io)"
PD = "https://www.pertdunyasi.com"
OC = "https://www.otocikma.com"
PACE = 1.3  # sekunder mellan två anrop till samma sajt
UTC = datetime.timezone.utc
NOW = datetime.datetime.now(UTC)
TR_NOW = NOW + datetime.timedelta(hours=3)  # (Turkiet: UTC+3 hela året)
TODAY = TR_NOW.date().isoformat()


def log(*a):
    print(*a, flush=True)


_last = {}


def get(url, xhr=False, data=None, tries=3):
    host = url.split("/")[2]
    for k in range(tries):
        wait = PACE - (time.time() - _last.get(host, 0))
        if wait > 0:
            time.sleep(wait)
        h = {"User-Agent": UA, "Accept-Language": "tr-TR,tr;q=0.9", "Accept-Encoding": "gzip"}
        if xhr:
            h["X-Requested-With"] = "XMLHttpRequest"
        if data is not None:
            h["Content-Type"] = "application/x-www-form-urlencoded"
        req = urllib.request.Request(url, data=data.encode() if data is not None else None, headers=h)
        try:
            with urllib.request.urlopen(req, timeout=45) as r:
                raw = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    raw = gzip.decompress(raw)
                _last[host] = time.time()
                return raw.decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            _last[host] = time.time()
            if e.code < 500 or k == tries - 1:
                raise
        except Exception:
            _last[host] = time.time()
            if k == tries - 1:
                raise
        time.sleep(5 * (k + 1))


def text(s):
    s = re.sub(r"<script.*?</script>|<style.*?</style>", " ", s, flags=re.S)
    s = html.unescape(re.sub(r"<[^>]+>", " ", s))
    return re.sub(r"\s+", " ", s).strip()


def num(s):
    m = re.match(r"([\d.]+)(?:,(\d+))?", str(s or "").strip())
    return int(m.group(1).replace(".", "")) if m and m.group(1).replace(".", "") else None


# (telefonnummer i säljarens text visas inte på sidan)
PHONE = re.compile(r"(?:\+?90[\s.-]?)?\(?0?5\d\d\)?[\s.-]?\d{3}[\s.-]?\d{2}[\s.-]?\d{2}")


def clean(s, n):
    return PHONE.sub("…", re.sub(r"\s+", " ", s or "").strip())[:n]


def end_of(s):
    """Sluttiden som "ÅÅÅÅ-MM-DD TT:MM" (turkisk tid); listan skriver den utan nollor ("2026-12-3 10:29:0")."""
    m = re.match(r"(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{1,2})", s or "")
    return "%s-%02d-%02d %02d:%02d" % (m.group(1), int(m.group(2)), int(m.group(3)), int(m.group(4)), int(m.group(5))) if m else ""


# ---------- Matchning mot marknadsdatan (som i scratch/tr-tools/build_wrecks.py) ----------
TR = str.maketrans({"ç": "c", "ğ": "g", "ı": "i", "İ": "i", "ö": "o", "ş": "s", "ü": "u", "Ç": "c", "Ğ": "g", "Ö": "o", "Ş": "s", "Ü": "u", "â": "a"})


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", str(s or "").translate(TR).lower()).strip("-")


MAKE = {"mercedes": "mercedes-benz", "tofas-fiat": "fiat", "tofas": "fiat", "renault-oyak": "renault", "ford-otosan": "ford", "land": "land-rover", "alfa": "alfa-romeo", "ds": "ds-automobiles"}
TWO = {"land rover": "land-rover", "alfa romeo": "alfa-romeo", "ds automobiles": "ds-automobiles"}
STRIP = re.compile(r"par[çc]a par[çc]a|par[çc]alar[ıi] sat|par[çc]a olarak|par[çc]a halinde|[çc]o[ğg]u par[çc]as[ıi]|yedek par[çc]a niyetine|"
                   r"motor [şs]anz[ıi]man (vs )?bo[şs]|bo[şs] kabin|sadece kasa|komple satılık değil|hurda", re.I)
# (säljer bilen som delar: bara i rubriken, eftersom çıkmacıernas presentation i annonstexten säger att de säljer delar)
STRIP_TITLE = re.compile(r"[çc][ıi]kma par[çc]a|par[çc]alar[ıi] mevcut|par[çc]a sat[ıi]|parca temin|par[çc]a temin", re.I)
FIRE = re.compile(r"yanma|yan[ıi]k|yang[ıi]n|yand[ıi]", re.I)
FLOOD = re.compile(r"\bsel\b|sel hasar|sel[- ]?su|su bask[ıi]n|suya girmi", re.I)
HEAVY = re.compile(r"a[ğg][ıi]r hasar|\bpert\b|takla|devril|tavan hasar|[şs]a[sş]i|podye|[çc]ekme belgeli", re.I)
DMG = [("engine", re.compile(r"motor (ar[ıi]zal|hasarl|kitle|yatak|yok|[çc]al[ıi][şs]m[ıi]yor)|motoru (yok|ar[ıi]zal|kitle|yatak)|yatak sar|silindir kapak|conta yan[ıi]k|motorsuz|motor kitledi", re.I)),
       ("airbag", re.compile(r"airbag|hava yast", re.I)),
       ("hail", re.compile(r"dolu hasar", re.I)),
       ("rear", re.compile(r"arka(dan| hasar| taraf| k[ıi]s[ıi]m)|arkadan", re.I)),
       ("side", re.compile(r"\byan(dan| hasar| taraf)|sa[ğg] taraf|sol taraf|kap[ıi]lar[ıi]? hasar|tek tarafl", re.I)),
       ("front", re.compile(r"[öo]n(den| hasar| taraf| k[ıi]s[ıi]m| tampon| panel)|kafadan|[çc]ap[ıi]ndan", re.I))]
DIESEL = re.compile(r"\b(tdi|cdti|hdi|bluehdi|e-hdi|dci|crdi|tdci|m\.?jet|multijet|jtd|d-4d|cdi|dizel|diesel|ddis|\d{3}d)\b|\b\d{3} d\b", re.I)
NOT_CAR = re.compile(r"motos[iı]klet|motorsiklet|yedek par[çc]a|scooter|traktör|forklift|i[şs] makines", re.I)


def fuel_of(w):
    t = (w.get("title") or "").replace("İ", "i")
    if re.search(r"hybrid|hibrit", t, re.I):
        return "hibrit"
    if DIESEL.search(t):
        return "dizel"
    f = (w.get("fuel") or "").lower()
    return "dizel" if "dizel" in f else "hibrit" if ("hibrit" in f or "hybrid" in f) else "elektrik" if "elektr" in f else "benzin"


def year_of(w):
    t = re.search(r"\b((?:19|20)\d\d)\b", w.get("title") or "")
    if t:
        return int(t.group(1))
    d = re.search(r"\b((?:19|20)\d\d)\s*(?:model|mod\.|y[ıi]l)", w.get("desc") or "", re.I)
    if d:
        return int(d.group(1))
    yf = str(w.get("yearField") or w.get("year") or "")
    # (otocikmas fält Model Yılı står på ett av de senaste åren när säljaren inte fyllt i det: då är årsmodellen okänd)
    if w.get("src") == "otocikma" and yf.isdigit() and int(yf) >= TR_NOW.year - 2:
        return None
    return int(yf) if yf.isdigit() else None


def make_serial(w, keys):
    if w["src"] == "otocikma":
        bs = slug(w.get("make"))
        bs = MAKE.get(bs, bs)
        ser = slug(w.get("serial"))
        cands = [ser, ser.replace("-serisi", ""), ser.replace("-class", ""), ser.split("-")[0], ser.replace("-", "")]
    else:
        t = slug(w.get("title"))
        low = (w.get("title") or "").lower()
        bs = next((v for k, v in TWO.items() if low.startswith(k)), None) or MAKE.get(t.split("-")[0], t.split("-")[0])
        rest = t.split("-")[2:] if bs in TWO.values() else t.split("-")[1:]
        cands = ["-".join(rest[:2]), rest[0] if rest else "", (rest[0] + "-serisi") if rest else ""]
        if bs == "bmw" and rest and re.fullmatch(r"\d{3}[a-z]*", rest[0]):
            cands.append(rest[0][0] + "-serisi")
    have = keys.get(bs, set())
    for c in cands:
        if c and c in have:
            return bs, c
    for c in cands:
        longer = sorted(h for h in have if c and h.startswith(c + "-"))
        if longer:
            return bs, longer[0]
    for c in cands:
        m = re.fullmatch(r"([a-z]{1,3})-?\d{2,3}[a-z]*", c or "")
        if m and m.group(1) in have:
            return bs, m.group(1)
        m = re.fullmatch(r"(\d)\d{2}[a-z]*", c or "")
        if bs == "bmw" and m and m.group(1) + "-serisi" in have:
            return bs, m.group(1) + "-serisi"
    return bs, None


# ---------- Pert Dünyası ----------
def pd_items(h, showcase):
    out = []
    for blk in re.split(r'id="divAdvertItem', h)[1:]:
        m = re.match(r"(\d+)", blk)
        ttl = re.search(r'<h6 class="(title titleCustom|titlePassive[^"]*)"[^>]*>([^<]*)</h6>', blk)
        if not (m and ttl):
            continue
        img = re.search(r'<img class="img-fluid" src="([^"]+)"', blk)
        prof = re.search(r"<b>Profil:</b></td>\s*<td>\s*<span[^>]*>([^<]*)</span>", blk)
        city = re.search(r"<b>Şehir:</b></td>\s*<td>([^<]*)</td>", blk)
        tag = re.search(r'<div class="tag">([^<]*)</div>', blk)
        end = re.search(r'data-date="([^"]+)"', blk)
        pr = re.search(r"Satış Fiyatı</span>\s*<h6[^>]*>\s*([\d.]+)", blk)
        foot = [html.unescape(f).strip() for f in re.findall(r'<li class="list-inline-item"><span class="flaticon-[^"]*"></span>([^<]*)</li>', blk)]
        t = re.sub(r"\s+", " ", html.unescape(ttl.group(2))).strip()
        y = re.match(r"((?:19|20)\d\d)\s*-\s*(.*)", t)
        c = html.unescape(city.group(1)).strip() if city else ""
        x = {"src": "pertdunyasi", "id": ("pda" if showcase == 0 else "pd") + m.group(1), "aid": m.group(1), "sc": showcase,
             "url": PD + "/advertDetail?showcaseType=%d&id=%s" % (showcase, m.group(1)),
             "title": y.group(2) if y else t, "year": int(y.group(1)) if y else None,
             "img": img.group(1) if img and "noAdvertImage" not in img.group(1) else None,
             "profile": html.unescape(prof.group(1)).strip() if prof else "", "city": "" if c == "Bilinmiyor" else c,
             "tag": html.unescape(tag.group(1)).strip() if tag else "", "passive": ttl.group(1).startswith("titlePassive"),
             "km": next((num(f) for f in foot if re.fullmatch(r"[\d.]+", f)), None),
             "fuel": next((f for f in foot if re.search(r"benzin|dizel|hibrit|hybrid|elektrik|lpg", f, re.I)), ""),
             "gear": next((f for f in foot if re.search(r"manuel|otomatik|yar[ıi]", f, re.I)), ""),
             "date": TODAY}
        if showcase == 0:
            x["kind"] = "auction"
            x["end"] = end_of(end.group(1) if end else "")
            x["price"] = None
        else:
            x["price"] = num(pr.group(1)) if pr else None
        out.append(x)
    return out


def pd_list(showcase):
    out, seen = [], set()
    for pg in range(1, 41):
        url = PD + "/Advert/FilterProducts?page=%d&showcaseType=%d&advertListShowType=0&isMobileList=0&ownerMemberId=0&getFilterForm=0&buttonFilterType=0&onlySearchKeyword=0" % (pg, showcase)
        try:
            d = json.loads(get(url, xhr=True))
        except urllib.error.HTTPError as e:
            # (Pert Dünyası svarar med ett serverfel på en sida efter listans slut)
            if pg > 1 and e.code >= 500:
                break
            raise
        items = pd_items(d.get("html", ""), showcase)
        got = [x for x in items if x["id"] not in seen]
        for x in got:
            seen.add(x["id"])
        out += got
        log("pertdunyasi", "auktioner" if showcase == 0 else "fast pris", "sida", pg, len(got), "totalt", len(out))
        # (en sida har 100 annonser: en kortare sida är den sista)
        if not got or len(items) < 100:
            break
    return out


def pd_detail(w):
    s = text(get(w["url"]))
    if re.search(r"sayfa bulunamad", s, re.I) or "Araç Kodu" not in s:
        return None
    x = {}
    c = re.search(r"Bulunduğu İl (.*?) (?:Vites Tipi|Yakıt Tipi|Hasar Durumu|İhale|Yayın)", s)
    if c and c.group(1).strip() not in ("", "Bilinmiyor"):
        x["city"] = c.group(1).strip()
    hd = re.search(r"Hasar Durumu (.*?) (?:İhale|Yayın|Önemli|Servis)", s)
    x["damage"] = hd.group(1).strip()[:120] if hd else ""
    warn = re.search(r"Önemli Uyarı (.*?) (?:Servis|Notlar|Hasar Detay|Açıklamalar)", s)
    x["warn"] = warn.group(1).strip()[:200] if warn else ""
    nt = re.search(r"Notlar (.*?) (?:Hasar Detayları|Dikkat Gereken)", s)
    hdet = re.search(r"Hasar Detayları / Tramer (.*?) Dikkat Gereken", s)
    ex = re.search(r"Açıklamalar (.*?)(?: Teklif Giriş yaptıktan| VERİLECEK TEKLİF| Dikkat Gereken)", s)
    x["desc"] = clean(((nt.group(1).strip() + " · ") if nt else "") + (hdet.group(1).strip() if hdet else "") + ((" · " + ex.group(1).strip()) if ex else ""), 900).strip(" ·")
    x["tramer"] = [[a, b.strip()[:60], num(c2)] for a, b, c2 in re.findall(r"(\d\d[-./]\d\d[-./]\d{4}) (.{2,60}?) ([\d.]+,\d\d)\s*(?:TL|₺)", s)][:8]
    fee = re.search(r"PD Hizmet Bedeli ([\d.]+)", s)
    dos = re.search(r"Dosya Masrafı ([\d.]+)", s)
    x["fees"] = {"pd": num(fee.group(1)) if fee else None, "file": num(dos.group(1)) if dos else None}
    until = re.search(r"Yayın Bitiş Zamanı (\d\d\.\d\d\.\d{4})", s)
    if until:
        x["until"] = until.group(1)
    return x


def pd_gallery(w):
    """Galleriet: alla bilder som besökare ser (bara för vrak som kommer med)."""
    try:
        g = get(PD + "/Advert/GetAdvertItemImagePartial", xhr=True, data="advertorDirectlySaleId=%s&showcaseType=%d&partialName=Advert/_AdvertItemImages" % (w["aid"], w["sc"]))
    except Exception as e:
        log("galleri", w["id"], e)
        return []
    imgs = []
    for u in re.findall(r"https://admin\.pertdunyasi\.com/upload/[^\"' )]+", g):
        if u not in imgs and "Screenshot" not in u:
            imgs.append(u)
    return imgs[:8]


# ---------- otocikma ----------
def oc_items(page):
    out = []
    for blk in re.split(r'<article class="oc-lp-item"[^>]*?data-id="', page)[1:]:
        m = re.match(r"(\d+)", blk)
        a = re.search(r'href="(https://www\.otocikma\.com/ilan/[^"]+)"', blk)
        if not (m and a):
            continue
        ttl = re.search(r'<h3 class="oc-lp-item__title">\s*<a[^>]*?title="([^"]*)"', blk) or re.search(r'class="oc-lp-item__img titleLink"[^>]*?title="([^"]*)"', blk) \
            or re.search(r'<h3 class="oc-lp-item__title">\s*<a[^>]*>([^<]*)</a>', blk)
        img = re.search(r'<img src="(https://[^"]+)"', blk)
        rows = {html.unescape(k).strip(): html.unescape(v).strip() for k, v in re.findall(r"<dt>([^<]*)</dt>\s*<dd>([^<]*)</dd>", blk)}
        pr = re.search(r'oc-lp-item__price">\s*([\d.]+)\s*TL', blk)
        dt = re.match(r"(\d\d)/(\d\d)/(\d{4})", rows.get("İlan Tarihi", ""))
        out.append({"src": "otocikma", "id": "oc" + m.group(1), "url": a.group(1), "title": re.sub(r"\s+", " ", html.unescape(ttl.group(1))).strip() if ttl else "",
                    "img": img.group(1) if img and "noimage" not in img.group(1).lower() else None, "price": num(pr.group(1)) if pr else None,
                    "make": rows.get("Araç Markası", ""), "serial": rows.get("Araç Serisi", ""), "city": rows.get("İl İlçe", ""),
                    "date": "%s-%s-%s" % (dt.group(3), dt.group(2), dt.group(1)) if dt else TODAY})
    return out


def oc_list():
    out, seen = [], set()
    for p in range(1, 16):
        s = get(OC + "/hasarli-arac" + ("?page=%d" % p if p > 1 else ""))
        got = [x for x in oc_items(s) if x["id"] not in seen]
        for x in got:
            seen.add(x["id"])
        out += got
        log("otocikma sida", p, len(got), "totalt", len(out))
        if not got or "page=%d" % (p + 1) not in s:
            break
    return out


def oc_detail(w):
    raw = get(w["url"])
    s = text(raw)
    if "İlan No" not in s:
        return None
    f = lambda k, nxt: (re.search(re.escape(k) + r" (.*?) " + nxt, s) or [None, ""])[1].strip()
    x = {"yearField": f("Model Yılı", "Araç Markası"), "gear": f("Vites Tipi", "Plaka"), "km": num(f("Kilometre", "Kasa Tipi")),
         "body": f("Kasa Tipi", "Yakıt"), "fuel": f("Yakıt", "Motor")}
    # (säljarens text: rutan description, fram till Konum eller Benzer İlanlar)
    d0 = raw.find('class="description uyeIcerigi"')
    seg = raw[raw.find(">", d0) + 1:] if d0 >= 0 else ""
    cut = [i for i in (seg.find('<section class="oc-pd-card oc-similar"'), seg.find('id="ocPdLoc"'), seg.find("Benzer İlanları İnceleyin")) if i >= 0]
    x["desc"] = clean(text(seg[:min(cut)] if cut else seg[:6000]), 1500)
    x["imgs"] = sorted(set(re.findall(r"https://assets\.otocikma\.com/imageUploads/\d+/view/[^\"' )]+", raw)))[:8]
    return x


# ---------- Bygget ----------
def entry(w, byid, keys):
    """(vraket i sidans format, None) eller (None, skälet till att det inte kommer med)."""
    txt = " ".join([w.get("title") or "", w.get("desc") or "", w.get("damage") or "", w.get("profile") or "", w.get("warn") or ""] + [t[1] for t in w.get("tramer") or []])
    auction = w.get("kind") == "auction"
    price = w.get("price") or 0
    if not price and not auction:
        return None, "utan pris"
    if "hurda" in (w.get("profile") or "").lower() or re.search(r"hurda belge", txt, re.I):
        return None, "hurda belgeli"
    if STRIP.search(txt) or STRIP_TITLE.search(w.get("title") or ""):
        return None, "delbil eller delarna sålda"
    if FIRE.search(txt):
        return None, "brand"
    if FLOOD.search(txt):
        return None, "översvämning"
    y = year_of(w)
    if not y:
        return None, "årsmodell okänd"
    if y < 2005:
        return None, "äldre än 2005"
    if y >= TR_NOW.year - 4 and (w.get("km") or 0) > 120000:
        return None, "årsmodell och mil stämmer inte"
    fu = fuel_of(w)
    bs, ss = make_serial(w, keys)
    if not ss:
        return None, "modellen saknas i marknadsdatan"
    cand = [byid.get("%s-%s-%d-%s" % (bs, ss, y, fu))] + [byid.get("%s-%s-%d-%s" % (bs, ss, y + dy, fu)) for dy in (-1, 1, -2, 2)]
    cand += [byid.get("%s-%s-%d-%s" % (bs, ss, y, f2)) for f2 in ("benzin", "dizel", "hibrit") if f2 != fu]
    m = next((c for c in cand if c), None)
    if not m:
        return None, "årsmodellen saknas i marknadsdatan"
    share = price / m["market"] if price else None
    if share is not None and share < 0.08:
        return None, "priset under 8 % av marknadspriset"
    if share is not None and share > 0.95:
        return None, "priset nära marknadspriset"
    dmg = next((k for k, rx in DMG if rx.search(txt)), None)
    ins = [t for t in (w.get("tramer") or []) if t[2]]
    e = {"id": w["id"], "src": w["src"], "url": w["url"], "title": re.sub(r"\s+", " ", w.get("title") or "").strip()[:90], "price": price or None, "year": y,
         "km": w.get("km") if (w.get("km") or 0) > 100 else None, "fuel": fu, "city": w.get("city") or "", "date": w.get("date") or TODAY,
         "img": w.get("img") or (w.get("imgs") or [None])[0], "imgs": (w.get("imgs") or [])[:8], "model": m["id"], "key": m["key"], "exact": m["year"] == y,
         "dmg": dmg or "front", "dmgKnown": bool(dmg), "heavy": bool(HEAVY.search(txt)), "profile": w.get("profile") or "",
         "damage": (w.get("damage") or "").strip(), "desc": clean(w.get("desc"), 420)}
    if ins:
        e["insured"] = max(t[2] for t in ins); e["tramer"] = ins[:6]
    if w.get("fees") and any((w.get("fees") or {}).values()):
        e["fees"] = w["fees"]
    if w.get("until"):
        e["until"] = w["until"]
    if auction:
        e["auction"] = True; e["price"] = None; e["end"] = w.get("end") or ""; e["tag"] = w.get("tag") or ""
    return e, "auktion" if auction else "med pris"


# (det som granskats för hand: skadan i korthet och de exakta delarna, med det skadan räknas som)
REVIEWED = ("sum", "conf", "need", "nodmg", "dmg", "dmgKnown", "heavy", "ok")


def main():
    M = json.load(open(os.path.join(DATA, "matches.json"), encoding="utf-8"))
    byid = {m["id"]: m for m in M["models"]}
    keys = collections.defaultdict(set)
    for m in M["models"]:
        b, s = m["key"].split("/")
        keys[b].add(s)
    prevf = os.path.join(DATA, "wrecks.json")
    prev = json.load(open(prevf, encoding="utf-8")) if os.path.exists(prevf) else {}
    P = {w["id"]: w for w in prev.get("wrecks", [])}
    skip0 = prev.get("skip") or {}
    status, raw = {}, []
    for name, fn in (("pertdunyasi", lambda: pd_list(0)), ("pertdunyasi-fast", lambda: pd_list(1)), ("otocikma", oc_list)):
        try:
            got = fn()
            raw += got
            status[name] = {"ok": True, "n": len(got)}
        except Exception as e:
            log(name, "svarade inte:", e)
            status[name] = {"ok": False, "why": str(e)[:160]}
    now_end = (TR_NOW + datetime.timedelta(minutes=30)).strftime("%Y-%m-%d %H:%M")
    why, notyet, out, skip, details = collections.Counter(), 0, [], {}, 0
    for w in raw:
        if w["src"] == "pertdunyasi" and (not w.get("year") or NOT_CAR.search(w.get("title") or "")):
            why["inte en bil"] += 1; continue
        if "hurda" in (w.get("profile") or "").lower():
            why["hurda belgeli"] += 1; continue
        if w.get("passive"):
            notyet += 1; continue
        if w.get("kind") == "auction" and (not w.get("end") or w["end"] < now_end):
            why["auktionen slutar strax"] += 1; continue
        # (bortsorterad efter detaljsidan en tidigare gång, till samma pris: skälet står kvar och sidan hämtas inte igen)
        sk = skip0.get(w["id"])
        if isinstance(sk, list) and len(sk) == 2 and sk[1] == w.get("price"):
            skip[w["id"]] = sk; why[sk[0]] += 1; continue
        # (förhandskontroll på listans uppgifter, så att detaljsidan bara hämtas för bilar som kan bli med)
        if w["src"] == "otocikma" and not w.get("price"):
            why["utan pris"] += 1; continue
        if not make_serial(w, keys)[1]:
            why["modellen saknas i marknadsdatan"] += 1; continue
        old = P.get(w["id"])
        fresh = False
        if old and old.get("det"):
            for k in ("city", "damage", "warn", "desc", "tramer", "fees", "until", "imgs", "yearField", "km", "fuel", "gear", "body"):
                if old.get(k) not in (None, "", [], {}) and not (k == "city" and w.get("city") and w["src"] == "otocikma"):
                    w[k] = old[k]
        elif details < MAX_DETAILS:
            details += 1
            fresh = True
            try:
                x = pd_detail(w) if w["src"] == "pertdunyasi" else oc_detail(w)
            except Exception as e:
                log("detaljsidan", w["id"], e); x = None
            if x is None:
                why["annonsen går inte att öppna"] += 1; continue
            for k, v in x.items():
                if v not in (None, "", [], {}) and not (k == "city" and w.get("city") and w["src"] == "otocikma"):
                    w[k] = v
            log("detalj", details, w["id"], w.get("year") or w.get("yearField"), (w.get("title") or "")[:40], w.get("city"), (w.get("damage") or "")[:30])
        else:
            why["väntar på nästa hämtning"] += 1; continue
        e, reason = entry(w, byid, keys)
        why[reason] += 1
        if not e:
            skip[w["id"]] = [reason, w.get("price")]
            continue
        if fresh and w["src"] == "pertdunyasi" and len(w.get("imgs") or []) < 2:
            e["imgs"] = pd_gallery(w)
            e["img"] = e["img"] or (e["imgs"] or [None])[0]
        e["det"] = 1
        for k in ("warn", "yearField", "gear", "body"):
            if w.get(k):
                e[k] = w[k]
        if old:
            if old.get("sum"):
                for k in REVIEWED:
                    if k in old:
                        e[k] = old[k]
            e["first"] = old.get("first") or old.get("date") or TODAY
        else:
            e["first"] = NOW.strftime("%Y-%m-%dT%H:%MZ")
        out.append(e)
    # (en källa som inte svarade: dess vrak från förra hämtningen, de som inte har slutat)
    kind = {"pertdunyasi": lambda w: w.get("src") == "pertdunyasi" and w.get("auction"), "pertdunyasi-fast": lambda w: w.get("src") == "pertdunyasi" and not w.get("auction"),
            "otocikma": lambda w: w.get("src") == "otocikma"}
    for name, st in status.items():
        if st["ok"]:
            continue
        for w in prev.get("wrecks", []):
            if kind[name](w) and (not w.get("auction") or end_of(w.get("end")) >= now_end):
                out.append(w)
    out.sort(key=lambda e: (1, e.get("end") or "") if e.get("auction") else (0, str(e.get("price") or 0).zfill(12)))
    res = {
        "date": TODAY,
        "fetched": NOW.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "every": 3,
        # (den första hämtningen: vrak som kommer med senare märks "Ny" på sidan i ett och ett halvt dygn)
        "since": prev.get("since") or NOW.strftime("%Y-%m-%dT%H:%MZ"),
        "about": {
            "sv": "Riktiga vrak, hämtade från nätet var tredje timme: Pert Dünyasıs pågående auktioner och fasta priser (försäkringsbolagens vrak) och otocikmas kategori Hasarlı Araç. Bara hela bilar som går att registrera igen och finns i marknadsdatan; delbilar, hurda belgeli, brand och översvämning är bortsorterade. Skadan läses ur annonsens text, så kontrollera bilderna före bud.",
            "tr": "Gerçek hasarlı araçlar, her üç saatte bir internetten alınır: Pert Dünyası'nın devam eden ihaleleri ve sabit fiyatlı satışları (sigorta şirketlerinin hasarlı araçları) ve otocikma'nın Hasarlı Araç kategorisi. Sadece yeniden tescil edilebilen ve piyasa verisi olan tam araçlar; parça araçlar, hurda belgeliler, yanık ve sel hasarlılar ayıklandı. Hasar ilan metninden okunur, teklif vermeden önce fotoğrafları kontrol edin."},
        "sources": {"otocikma": {"name": "otocikma.com", "url": OC + "/hasarli-arac"}, "pertdunyasi": {"name": "Pert Dünyası", "url": PD + "/advert/Index?showcaseType=0"}},
        "status": status, "counts": dict(why), "seen": len(raw), "notyet": notyet, "wrecks": out, "skip": skip,
    }
    tmp = prevf + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(res, f, ensure_ascii=False, separators=(",", ":"))
    os.replace(tmp, prevf)
    log("klart:", len(out), "vrak (", sum(1 for e in out if e.get("auction")), "auktioner ),", notyet, "kommande,", details, "detaljsidor,", dict(why))
    if not any(st["ok"] for st in status.values()):
        sys.exit(1)


if __name__ == "__main__":
    main()
