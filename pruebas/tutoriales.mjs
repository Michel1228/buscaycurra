// LOS TUTORIALES EN VÍDEO SE ENCUENTRAN Y SE VEN (30 dic 2026, Michel: «no he visto ni un
// solo vídeo… no los veo»). Estaban hechos desde el 18 dic, pero solo los enlazaba el pie.
//
// Se entra como una persona: portada en ordenador y en móvil, los dos menús, y dentro de
// «Mi CV» y «Entrevistas». Un vídeo vale si avanza solo y tiene sonido, no si existe.
import path from "node:path";
import { createRequire } from "node:module";
import { WEB, sesion, cookies } from "./web-pruebas.mjs";

const req = createRequire(path.join(process.cwd(), "package.json"));
const { chromium } = req("playwright");

/** En la página: ¿el vídeo anda? Devuelve cuánto dura, cuánto ha avanzado y si lleva sonido. */
const anda = (v) => v.evaluate(async (e) => {
  e.muted = false; try { await e.play(); } catch { e.muted = true; await e.play(); }
  const de = e.currentTime; await new Promise((ok) => setTimeout(ok, 1500));
  const r = { dura: Math.round(e.duration), avanza: e.currentTime - de, audio: (e.webkitAudioDecodedByteCount ?? 0) > 0 }; e.pause(); return r;
});
const bien = (r, dura) => r.avanza > 0.5 && r.audio && Math.abs(r.dura - dura) <= 1;

export async function probarTutoriales({ apunta, carpeta }) {
  const G = "tutoriales", nav = await chromium.launch({ channel: "msedge", args: ["--autoplay-policy=no-user-gesture-required"] });
  const foto = (pg, n) => pg.screenshot({ path: path.join(carpeta, "capturas", `tutoriales-${n}.png`) });
  const abre = async (o, cuenta) => {
    const ctx = await nav.newContext(o);
    await ctx.addInitScript(() => localStorage.setItem("cookie-consent", "accepted"));
    // Abrir el currículum lo guarda solo: aquí no se guarda nada.
    await ctx.route("**/api/gusi/cv", (r) => (r.request().method() === "GET" ? r.continue() : r.fulfill({ status: 200, contentType: "application/json", body: "{}" })));
    if (cuenta) await ctx.addCookies(cookies(await sesion(cuenta)));
    return ctx.newPage();
  };
  const ve = async (pg, ruta) => { await pg.goto(WEB + ruta, { waitUntil: "load", timeout: 120000 }); await pg.waitForTimeout(1500); };
  try {
    // La portada, en ordenador
    const pc = await abre({ viewport: { width: 1366, height: 800 } });
    await ve(pc, "/");
    const arriba = pc.locator('header a[href="/tutoriales"], nav a[href="/tutoriales"]').first();
    await arriba.waitFor({ state: "visible", timeout: 30000 });
    const cabe = [];
    for (const width of [1366, 1024, 768]) { await pc.setViewportSize({ width, height: 800 }); await pc.waitForTimeout(250); cabe.push(await pc.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll("header a, nav a")].filter((x) => x.offsetParent).every((x) => x.getClientRects().length === 1 && x.getBoundingClientRect().height < 50))); }
    await foto(pc, "portada-tableta"); await pc.setViewportSize({ width: 1366, height: 800 });
    apunta(G, "«Tutoriales» está en el menú de arriba y no lo descuadra (1366, 1024 y 768)", cabe.every(Boolean), cabe.join(", "));
    // Quien llega con el enlace directo a los vídeos se queda en los vídeos.
    await ve(pc, "/#videos"); apunta(G, "el enlace directo a los vídeos no vuelve al principio", await pc.locator("#videos").evaluate((s) => Math.abs(s.getBoundingClientRect().top) < 200)); await ve(pc, "/");
    await pc.locator('a[href="#videos"]').click(); await pc.waitForTimeout(900);
    const videos = pc.locator("#videos video"), n = await videos.count();
    apunta(G, "la portada enseña los vídeos y el botón de arriba lleva a ellos", n === 4 && (await pc.locator("#videos").evaluate((s) => Math.abs(s.getBoundingClientRect().top) < 200)), `${n} vídeos`);
    await foto(pc, "portada-ordenador");
    const a = await anda(videos.nth(1)); apunta(G, "el vídeo del CV se ve y se oye en la portada", bien(a, 33), JSON.stringify(a));

    // La portada, en móvil: caben de lado sin mover la página, y el menú los lleva
    const mv = await abre({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await ve(mv, "/"); await mv.locator("#videos").scrollIntoViewIfNeeded(); await mv.waitForTimeout(700);
    apunta(G, "en el móvil la portada no se sale de ancho", await mv.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    await foto(mv, "portada-movil");
    await ve(mv, "/tutoriales"); const cinco = await mv.locator("video").count();
    apunta(G, "/tutoriales tiene los cinco vídeos", cinco === 5, String(cinco));

    // Dentro de la aplicación
    const ap = await abre({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }, "cand-esencial@example.com");
    for (const [ruta, dura, id] of [["/app/curriculum", 33, "cv-en-un-minuto"], ["/app/entrevistas", 33, "ensaya-tu-entrevista"]]) {
      await ve(ap, ruta);
      const b = ap.getByRole("button", { name: /Míralo en vídeo/ }); await b.waitFor({ state: "visible", timeout: 90000 }); await ap.waitForTimeout(1200);
      await b.click(); const d = ap.getByRole("dialog", { name: /Míralo en vídeo/ }), v = d.locator("video"); await v.waitFor({ state: "visible" });
      const r = await anda(v), suyo = (await v.getAttribute("src")).includes(id), cabe = await v.evaluate((e) => { const q = e.getBoundingClientRect(); return q.top >= 0 && q.left >= 0 && q.bottom <= innerHeight && q.right <= innerWidth; });
      await foto(ap, id); await ap.keyboard.press("Escape"); await ap.waitForTimeout(300);
      apunta(G, `${ruta}: «Míralo en vídeo» abre el suyo, cabe entero, suena y se cierra`, bien(r, dura) && suyo && cabe && (await d.count()) === 0, JSON.stringify({ ...r, suyo, cabe }));
    }
    await ap.getByRole("button", { name: /menú|más/i }).first().click(); await ap.waitForTimeout(600);
    apunta(G, "«Tutoriales en vídeo» está en el menú de la aplicación", (await ap.getByRole("dialog", { name: "Menú" }).locator('a[href="/tutoriales"]').count()) === 1);
    await ap.getByRole("dialog", { name: "Menú" }).locator('a[href="/tutoriales"]').scrollIntoViewIfNeeded().catch(() => {}); await foto(ap, "menu");
  } finally { await nav.close(); }
}
