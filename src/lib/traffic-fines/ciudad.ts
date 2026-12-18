import type { PlateParts } from "@/lib/traffic-fines/plate";
import { parseCiudadResults, type ParsedFine } from "@/lib/traffic-fines/ciudad-parse";

/**
 * Consulta de actas del juzgado de tránsito de Ciudad de Mendoza (v251).
 * Es el formulario público de su autogestión (Oracle APEX 18.2, app 204,
 * página 4000), sin captcha: se abre la página, se envía la patente como lo
 * hace el botón «Consultar» (`wwv_flow.accept` con `p_json`) y se lee la
 * página 4010 a la que redirige. Probado contra el portal real con una
 * patente inexistente ("No se encontraron datos"); la lectura de un acta
 * real está SIN VERIFICAR.
 */

const BASE = "https://apex.ciudaddemendoza.gov.ar/apex/produccion/";
const START = `${BASE}f?p=204:4000`;
const USER_AGENT = "Mozilla/5.0 (compatible; Andes/1.0)";
const TIMEOUT_MS = 30_000;

class CookieJar {
  private cookies = new Map<string, string>();
  store(res: Response) {
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const eq = pair.indexOf("=");
      if (eq > 0) this.cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim());
    }
  }
  header(): string {
    return [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
  }
}

async function request(jar: CookieJar, url: string, init: RequestInit = {}): Promise<Response> {
  const res = await fetch(url, {
    ...init,
    redirect: "manual",
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { "User-Agent": USER_AGENT, Cookie: jar.header(), ...(init.headers ?? {}) },
  });
  jar.store(res);
  return res;
}

/** GET siguiendo redirecciones a mano, para no perder las cookies de cada salto. */
async function getFollowing(jar: CookieJar, url: string): Promise<{ html: string; url: string }> {
  let current = url;
  for (let i = 0; i < 5; i++) {
    const res = await request(jar, current);
    const location = res.headers.get("location");
    if (res.status >= 300 && res.status < 400 && location) {
      current = new URL(location, current).toString();
      continue;
    }
    if (!res.ok) throw new Error(`Ciudad respondió ${res.status}`);
    return { html: await res.text(), url: current };
  }
  throw new Error("Ciudad: demasiadas redirecciones");
}

function attr(html: string, re: RegExp, what: string): string {
  const m = re.exec(html);
  if (!m) throw new Error(`Ciudad: no se encontró ${what} en el formulario`);
  return m[1];
}

function plateItems(plate: PlateParts): Record<string, string> {
  return plate.format === "old"
    ? { P4000_MZA_LETRAS: plate.letters, P4000_MZA_NUMEROS: plate.numbers }
    : { P4000_MZA_PRIMER_LETRA: plate.first, P4000_MZA_NUM_INTER: plate.numbers, P4000_MZA_ULT_LETRA: plate.last };
}

export async function queryCiudadByPlate(plate: PlateParts): Promise<ParsedFine[]> {
  const jar = new CookieJar();
  const { html } = await getFollowing(jar, START);

  const hidden = (name: string) => attr(html, new RegExp(`name="${name}" value="([^"]*)"`), name);
  const salt = attr(html, /value="([^"]*)" id="pSalt"/, "pSalt");
  const protectedItems = attr(html, /id="pPageItemsProtected" value="([^"]*)"/, "pPageItemsProtected");
  const checksums = Object.fromEntries([...html.matchAll(/data-for="([^"]+)" value="([^"]*)"/g)].map((m) => [m[1], m[2]]));
  const itemNames = [...new Set([...html.matchAll(/name="(P4000_[A-Z0-9_]+)"/g)].map((m) => m[1]))].sort();

  const values = plateItems(plate);
  for (const name of Object.keys(values)) {
    if (!itemNames.includes(name)) throw new Error(`Ciudad cambió el formulario: falta el campo ${name}`);
  }
  const itemsToSubmit = itemNames.map((n) => ({ n, v: values[n] ?? "", ...(checksums[n] ? { ck: checksums[n] } : {}) }));

  const body = new URLSearchParams({
    p_flow_id: hidden("p_flow_id"),
    p_flow_step_id: hidden("p_flow_step_id"),
    p_instance: hidden("p_instance"),
    p_debug: "",
    p_request: "SUBMIT_MZA",
    p_reload_on_submit: "A",
    p_page_submission_id: hidden("p_page_submission_id"),
    p_json: JSON.stringify({ pageItems: { itemsToSubmit, protected: protectedItems, rowVersion: "" }, salt }),
  });
  const post = await request(jar, `${BASE}wwv_flow.accept`, {
    method: "POST",
    body,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  const location = post.headers.get("location");
  const result = location
    ? await getFollowing(jar, new URL(location, BASE).toString())
    : { html: await post.text(), url: `${BASE}wwv_flow.accept` };

  // Si vuelve al formulario (página 4000), la consulta no se aceptó.
  if (!/f\?p=204:4010/.test(result.url) && !/Consulta de Actas/i.test(result.html)) {
    const msg = /success_msg=|Debe Ingresar/i.test(result.url + result.html) ? "el portal no aceptó la patente" : "respuesta inesperada";
    throw new Error(`Ciudad: ${msg}`);
  }
  return parseCiudadResults(result.html);
}
