// Finns annonsen kvar? Sidan frågar här innan den öppnar en annons, så att ett klick aldrig landar på en tom sida eller 404
// (en avslutad auktion hos Pert Dünyası visar till exempel "Aradığınız sayfa bulunamadı"). Bara för sajterna sidan länkar till.
// Svar: { ok: true } annonsen finns, { ok: false } den är borta, { ok: null } gick inte att avgöra (då öppnar sidan ändå).
const HOSTS = { "www.otocikma.com": "oc", "www.pertdunyasi.com": "pd", "www.otosor.com.tr": "os" };
const UA = "Mozilla/5.0 (compatible; HatayHasar-lankkontroll/1.0)";
const reply = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "public, max-age=300" } });

export default async (req) => {
  const u = new URL(req.url).searchParams.get("u") || "";
  let target;
  try { target = new URL(u); } catch { return reply({ ok: null, why: "adress" }, 400); }
  const kind = target.protocol === "https:" && HOSTS[target.host];
  if (!kind) return reply({ ok: null, why: "sajt" }, 400);
  const id = (target.pathname.match(/-(\d+)$/) || [])[1] || target.searchParams.get("id") || "";
  try {
    const r = await fetch(target, { headers: { "User-Agent": UA, "Accept-Language": "tr" }, redirect: "follow", signal: AbortSignal.timeout(6000) });
    const s = r.ok ? await r.text() : "";
    let ok = r.ok && s.length > 500;
    if (kind === "oc") ok = ok && !!id && r.url.includes(id) && s.includes("İlan No");
    else if (kind === "pd") ok = ok && s.includes("Araç Kodu") && !/sayfa bulunamad/i.test(s);
    else if (kind === "os") {
      const m = s.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
      let pp = {};
      try { pp = JSON.parse(m[1]).props.pageProps || {}; } catch { pp = {}; }
      ok = ok && !!m && !pp.notFound && !pp.isVehiclePage404 && !!id && JSON.stringify(pp.vehicleDetail || {}).includes(id);
    }
    return reply({ ok, status: r.status });
  } catch {
    return reply({ ok: null, why: "nät" });
  }
};
