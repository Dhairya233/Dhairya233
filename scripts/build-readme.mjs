// build-readme.mjs: writes README.md, the typed terminal (dark SVG)
// from profile-data.json plus public GitHub data. No third-party services.
// Usage: node scripts/build-readme.mjs [--fixture f.json]
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";

const here = (p) => new URL("../" + p, import.meta.url);
const data = JSON.parse(readFileSync(here("profile-data.json"), "utf8"));
const fixtureArg = process.argv.indexOf("--fixture");
const fixture = fixtureArg > -1 ? JSON.parse(readFileSync(process.argv[fixtureArg + 1], "utf8")) : null;
const headers = { "user-agent": "profile-readme", accept: "application/vnd.github+json" };
if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;

async function api(path) {
  if (fixture) return fixture[path] ?? null;
  const res = await fetch("https://api.github.com" + path, { headers, signal: AbortSignal.timeout(15000) });
  if (res.status === 404) return { __missing: true };
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return res.json();
}

// ---- repo visibility for the featured projects ----
async function isPublic(repo) {
  try {
    const j = await api(`/repos/${repo}`);
    if (!j) return true;                 // no fixture entry: assume public
    if (j.__missing) return false;       // private, renamed or deleted
    return j.private === false && !j.archived;
  } catch { return true; }               // outage or rate limit: keep the link
}

// ---- the terminal: each line is revealed one character step at a time, once; the cursor keeps blinking ----
const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
function terminalSvg(lines, animated) {
  const W = 720, H = 286, X = 28, SPEED = 0.028;
  let t = 0.3, out = "", y = 0;
  lines.forEach(([text, color, size], i) => {
    y += size > 20 ? 56 : 40;
    const w = text.length * size * 0.6, dur = text.length * SPEED;
    let clip = "";
    if (animated) {
      const end = t + dur;
      out += `<clipPath id="c${i}"><rect x="${X}" y="${y - size}" width="${w + 4}" height="${size * 1.4}"><animate attributeName="width" values="0;0;${w + 4}" keyTimes="0;${(t / end).toFixed(4)};1" dur="${end.toFixed(2)}s" fill="freeze"/></rect></clipPath>`;
      clip = ` clip-path="url(#c${i})"`; t = end + 0.12;
    }
    out += `<text x="${X}" y="${y}" fill="${color}" font-size="${size}" textLength="${w}" lengthAdjust="spacingAndGlyphs" xml:space="preserve"${size > 20 ? ' font-weight="700"' : ""}${clip}>${esc(text)}</text>`;
  });
  const [last, , size] = lines[lines.length - 1], cx = X + last.length * size * 0.6 + 8;
  out += `<rect x="${cx}" y="${y - size + 3}" width="11" height="${size}" fill="#3fb950"${animated ? ' opacity="0"' : ""}>${animated ? `<animate attributeName="opacity" values="1;0" calcMode="discrete" begin="${t.toFixed(2)}s" dur="1s" repeatCount="indefinite"/>` : ""}</rect>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" role="img" aria-label="${esc(lines.map((l) => l[0]).join(". "))}" font-family="ui-monospace,SFMono-Regular,Consolas,Menlo,monospace"><rect x="1" y="1" width="${W - 2}" height="${H - 2}" rx="10" fill="#010409" stroke="#30363d"/>${out}</svg>\n`;
}

// ---- build ----
const count = data.levels.reduce((a, l) => a + l.projects.length, 0);
const G = "#3fb950", Y = "#e3b341", T = "#e6edf3";
const lines = [["dhairya@lab:~$ ./start_game", G, 20], ["I TEST IT BEFORE I TRUST IT.", T, 32], ["PLAYER  Dhairya Shah, CSE 3rd year", T, 20],
  [`SCORE   ${count} projects, ${data.checks} tests and checks`, T, 20], ["LEVELS  ML, Web, Systems", Y, 20], ["PRESS START BELOW", G, 20]];
mkdirSync(here("assets"), { recursive: true });
writeFileSync(here("assets/terminal.svg"), terminalSvg(lines, true));
writeFileSync(here("assets/terminal-still.svg"), terminalSvg(lines, false));

// ---- one large stage card per project; the whole card links to the code ----
const wrap = (t, n) => t.split(" ").reduce((a, w) => {
  if (a.length && (a[a.length - 1] + " " + w).length <= n) a[a.length - 1] += " " + w; else a.push(w);
  return a;
}, []);
const COLORS = ["#3fb950", "#7aa2ff", "#e3b341"];
function cardSvg(p, stage, color, link) {
  const [title, sub = ""] = p.name.split(": "), proof = wrap(p.proof, 50);
  const top = sub ? 158 : 130, H = top + proof.length * 32 + 92;
  const text = (x, y, size, fill, t, extra = "") => `<text x="${x}" y="${y}" font-size="${size}" fill="${fill}"${extra}>${esc(t)}</text>`;
  const body = text(36, 44, 18, color, "STAGE " + stage, ' font-weight="700"') + text(36, 88, 32, "#e6edf3", title, ' font-weight="700"') +
    (sub ? text(36, 120, 19, "#9198a1", sub) : "") + proof.map((l, i) => text(36, top + i * 32, 22, "#e6edf3", l)).join("") +
    text(36, H - 56, 17, "#9198a1", p.stack) + (link ? text(36, H - 24, 17, color, link + "  ▶") : "");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 ${H}" width="720" role="img" aria-label="${esc(p.name)}" font-family="ui-monospace,SFMono-Regular,Consolas,Menlo,monospace"><rect x="2" y="2" width="716" height="${H - 4}" rx="12" fill="#010409" stroke="${color}" stroke-width="2"/><rect x="2" y="18" width="10" height="${H - 36}" fill="${color}"/>${body}</svg>\n`;
}

const levels = [];
for (const [i, level] of data.levels.entries()) {
  const cards = [];
  for (const [n, p] of level.projects.entries()) {
    const open = await isPublic(p.repo), file = `assets/stage-${i + 1}-${n + 1}.svg`;
    writeFileSync(here(file), cardSvg(p, `${i + 1}-${n + 1}`, COLORS[i % 3], open ? `github.com/${p.repo}` : ""));
    const img = `<img src="${file}" alt="${esc(p.name + ". " + p.proof)}" width="720">`;
    cards.push(open ? `<a href="https://github.com/${p.repo}">${img}</a>` : img);
  }
  levels.push(`<details${i === 0 ? " open" : ""}>\n<summary><h3>LEVEL ${i + 1} · ${level.name} (${level.projects.length} stages)</h3></summary>\n\n<div align="center">\n\n${cards.join("\n\n")}\n\n</div>\n</details>`);
}

const picture = (name, alt) => `<picture>\n  <source media="(prefers-reduced-motion: reduce)" srcset="assets/${name}-still.svg">\n  <img src="assets/${name}.svg" alt="${alt}" width="720">\n</picture>`;
const md = `<!-- The terminal and project list are built by scripts/build-readme.mjs from profile-data.json. -->
<div align="center">

${picture("terminal", esc(lines.map((l) => l[0].replace(/\s+/g, " ").replace(/\.$/, "")).slice(1, 5).join(". ")))}

${data.links.map((u) => `[${u.replace(/^(https:\/\/|mailto:)(www\.)?/, "")}](${u})`).join(" · ")}

</div>

<details>
<summary><h2>▶&nbsp; <kbd>&nbsp;START GAME&nbsp;</kbd>&nbsp; click here</h2></summary>

${levels.join("\n\n")}

</details>
`;
writeFileSync(here("README.md"), md);
console.log("README.md written,", count, "projects");
