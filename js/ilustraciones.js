/* Ilustraciones referenciales de plagas, enfermedades y malezas.
   Se muestran solo cuando el tema NO tiene fotos cargadas; al subir una foto desde el panel admin, la foto las reemplaza.
   Son dibujos esquemáticos hechos en código (no son fotos reales). */
(function () {
  "use strict";
  let uid = 0;
  const sin = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  const rng = (s) => { let a = 0; for (const c of String(s)) a = (a * 31 + c.charCodeAt(0)) | 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const n1 = (n) => Math.round(n * 10) / 10;
  const G = (t, x) => `<g transform="${t}">${x}</g>`;
  const blob = (cx, cy, r, R, k = 9) => { let d = ""; for (let i = 0; i < k; i++) { const a = (i / k) * 6.283, rr = r * (0.65 + R() * 0.55); d += (i ? "L" : "M") + n1(cx + Math.cos(a) * rr) + " " + n1(cy + Math.sin(a) * rr * 0.8); } return d + "Z"; };

  // ---------- hojas ----------
  const HOJAS = {
    cacao: { d: "M25 220C85 95 255 55 378 92C335 205 170 265 25 220Z", a: [25, 220], b: [378, 92], w: 42, c: "#5e9a4a" },
    maiz: { d: "M8 252C110 236 270 170 394 38C346 172 200 276 8 252Z", a: [8, 252], b: [394, 38], w: 34, c: "#6aa83f" },
    malanga: { d: "M200 252C180 278 90 272 55 192C28 112 100 35 200 32C300 35 372 112 345 192C310 272 220 278 200 252Z", a: [200, 252], b: [200, 38], w: 118, c: "#4e9444" },
    otra: { d: "M25 220C85 95 255 55 378 92C335 205 170 265 25 220Z", a: [25, 220], b: [378, 92], w: 42, c: "#5e9a4a" },
  };
  function hoja(kind, les, R, extra = "") {
    const H = HOJAS[kind] || HOJAS.otra, id = "c" + (++uid);
    const [ax, ay] = H.a, [bx, by] = H.b, dx = bx - ax, dy = by - ay, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
    let venas = "";
    for (let i = 1; i <= 7; i++) { const t = i / 8, x = ax + dx * t, y = ay + dy * t, w = H.w * (kind === "malanga" ? 0.9 : 1) * (1 - Math.abs(t - 0.45) * 0.9); for (const s of [-1, 1]) venas += `<path d="M${n1(x)} ${n1(y)}L${n1(x + nx * w * s + dx / L * 22)} ${n1(y + ny * w * s + dy / L * 22)}" stroke="#2f6b2a" stroke-opacity=".35" stroke-width="1.6" fill="none"/>`; }
    if (kind === "maiz") { venas = ""; for (let k = -3; k <= 3; k++) venas += `<path d="M${ax} ${ay + k * 3}C120 ${240 + k * 3} 262 ${175 + k * 3} ${bx} ${by + k * 3}" stroke="#2f6b2a" stroke-opacity=".3" stroke-width="1.2" fill="none"/>`; }
    let L2 = "";
    const pos = () => { const t = 0.12 + R() * 0.76, o = (R() * 2 - 1) * H.w * 0.7; return [ax + dx * t + nx * o, ay + dy * t + ny * o, Math.atan2(dy, dx) * 57.3]; };
    const n = les.n ?? 8;
    for (let i = 0; i < n; i++) { const [x, y, a] = pos(); L2 += lesion(les.t, x, y, (les.s || 1) * (kind === "maiz" ? 2.3 : 1) * (0.7 + R() * 0.7), R, a, les); }
    return `<defs><clipPath id="${id}"><path d="${H.d}"/></clipPath></defs><path d="${H.d}" fill="${les.base || H.c}"/><g clip-path="url(#${id})"><path d="${H.d}" fill="#fff" opacity=".07"/>${venas}<path d="M${ax} ${ay}L${bx} ${by}" stroke="#d9e6a8" stroke-width="3" opacity=".8"/>${L2}${les.borde ? `<path d="${H.d}" fill="none" stroke="${les.borde}" stroke-width="14" opacity=".75"/>` : ""}${extra}</g><path d="${H.d}" fill="none" stroke="#2c5a28" stroke-opacity=".5" stroke-width="2"/>`;
  }
  function lesion(t, x, y, s, R, a, o) {
    x = n1(x); y = n1(y);
    switch (t) {
      case "manchas": return `<ellipse cx="${x}" cy="${y}" rx="${n1(17 * s)}" ry="${n1(13 * s)}" fill="#e3d26a" opacity=".75"/><ellipse cx="${x}" cy="${y}" rx="${n1(10 * s)}" ry="${n1(7.5 * s)}" fill="${o.col || "#7a5530"}" stroke="#4a3018" stroke-width="1.2"/>`;
      case "anillos": return `<ellipse cx="${x}" cy="${y}" rx="${n1(24 * s)}" ry="${n1(19 * s)}" fill="#e0cf6a" opacity=".7"/>` + [[16, "#7a5a2a"], [12, "#cdb078"], [8, "#6e4e24"], [4, "#b99a5e"]].map(([r, c]) => `<ellipse cx="${x}" cy="${y}" rx="${n1(r * s * 1.15)}" ry="${n1(r * s)}" fill="${c}"/>`).join("");
      case "lanchas": return `<path d="${blob(x, y, 42 * s, R)}" fill="#e6df9a" opacity=".6"/><path d="${blob(x, y, 30 * s, R)}" fill="#3d4a22"/><path d="${blob(x, y, 30 * s, R)}" fill="none" stroke="#f1f1e4" stroke-width="3" opacity=".7" stroke-dasharray="2 3"/><path d="${blob(x + 3, y + 2, 14 * s, R)}" fill="#252d12"/>`;
      case "pustulas": { let p = ""; for (let i = 0; i < 9; i++) { const px = x + (R() - 0.5) * 36, py = y + (R() - 0.5) * 22; p += `<circle cx="${n1(px)}" cy="${n1(py)}" r="${n1(3 * s)}" fill="#c4622d" stroke="#8c3d17" stroke-width=".8"/><circle cx="${n1(px - 0.8)}" cy="${n1(py - 0.8)}" r="1" fill="#f0b27c"/>`; } return p; }
      case "asfalto": return `<circle cx="${x}" cy="${y}" r="${n1(15 * s)}" fill="#e6d96e" opacity=".55"/>` + [0, 1, 2].map(() => `<path d="${blob(x + (R() - 0.5) * 16, y + (R() - 0.5) * 10, 6 * s, R, 7)}" fill="#151515"/>`).join("") + `<circle cx="${x - 2}" cy="${y - 2}" r="1.4" fill="#777"/>`;
      case "cigarro": return G(`rotate(${n1(a - 8 + (R() - 0.5) * 14)} ${x} ${y})`, `<ellipse cx="${x}" cy="${y}" rx="${n1(30 * s)}" ry="${n1(8 * s)}" fill="#8a9663"/><ellipse cx="${x}" cy="${y}" rx="${n1(25 * s)}" ry="${n1(5.5 * s)}" fill="#c3ad74" stroke="#6b5a32" stroke-width="1"/>`);
      case "rect": return G(`rotate(${n1(a - 8)} ${x} ${y})`, `<rect x="${n1(x - 20 * s)}" y="${n1(y - 5 * s)}" width="${n1(40 * s)}" height="${n1(10 * s)}" fill="#a3a38c" stroke="#5f5a45" stroke-width="1.4"/>`);
      case "puntos": return `<circle cx="${x}" cy="${y}" r="${n1(9 * s)}" fill="#e0d06a" opacity=".7"/><circle cx="${x}" cy="${y}" r="${n1(4.5 * s)}" fill="${o.col || "#6e4a25"}"/>`;
      case "estipulado": { let p = ""; for (let i = 0; i < 14; i++) p += `<circle cx="${n1(x + (R() - 0.5) * 48)}" cy="${n1(y + (R() - 0.5) * 36)}" r="1.7" fill="#e8e29a"/>`; return p; }
      default: return "";
    }
  }
  // ---------- insectos (miran a la derecha, ~60 de largo) ----------
  const patas = (n, c, len, sp) => { let p = ""; for (let i = 0; i < n; i++) { const x = (i - (n - 1) / 2) * sp; p += `<path d="M${x} 0l${-len * 0.4} ${len}M${x} 0l${-len * 0.4} ${-len}" stroke="${c}" stroke-width="1.6" fill="none"/>`; } return p; };
  const INS = {
    oruga: (c = "#8a9a4a", c2 = "#6f7f36") => { let s = ""; for (let i = 8; i >= 0; i--) s += `<circle cx="${i * 10 - 40}" cy="${n1(Math.sin(i * 0.8) * 3)}" r="${n1(9 - i * 0.2)}" fill="${i % 2 ? c : c2}" stroke="#3f4a1c" stroke-width="1"/>`; return s + `<circle cx="50" cy="0" r="9" fill="#6b3d1c"/><path d="M47 -4l3 4l3 -4M50 0v6" stroke="#e8d9a0" stroke-width="1.6" fill="none"/><path d="M-30 -9v-0M-20 -8l4 -4M-5 -9l4 -4M10 -9l4 -4" stroke="#3a3a1a" stroke-width="1.4"/><circle cx="-38" cy="-4" r="1.6" fill="#222"/><circle cx="-30" cy="-4" r="1.6" fill="#222"/>`; },
    medidor: () => `<path d="M-40 6C-30 -40 10 -40 20 6" stroke="#8c9a52" stroke-width="13" stroke-linecap="round" fill="none"/><path d="M-40 6C-30 -40 10 -40 20 6" stroke="#6a7838" stroke-width="2" stroke-dasharray="3 6" fill="none"/><circle cx="26" cy="6" r="8" fill="#5b3a1a"/><path d="M-44 6h14M20 6h12" stroke="#6a7838" stroke-width="5" stroke-linecap="round"/>`,
    grub: () => `<path d="M-30 -22C-60 -10 -50 36 -6 34C30 34 44 4 24 -10" stroke="#efe6c4" stroke-width="22" stroke-linecap="round" fill="none"/><path d="M-30 -22C-60 -10 -50 36 -6 34C30 34 44 4 24 -10" stroke="#c9bd94" stroke-width="2" stroke-dasharray="3 9" fill="none"/><circle cx="26" cy="-14" r="13" fill="#a8602c"/><circle cx="30" cy="-18" r="2" fill="#222"/>`,
    chinche: (c = "#8a5a2c") => `${patas(3, "#4b3318", 20, 14)}<path d="M-30 0C-26 -18 22 -18 30 0C22 18 -26 18 -30 0Z" fill="${c}" stroke="#3b2612" stroke-width="1.4"/><path d="M-8 -14L8 -14L0 14Z" fill="#d9b36a" opacity=".6"/><path d="M30 0l22 -9M30 0l22 9" stroke="#3b2612" stroke-width="1.6"/><ellipse cx="34" cy="0" rx="6" ry="7" fill="${c}" stroke="#3b2612"/>`,
    hormiga: (c = "#3c2a1c", hoja) => `${patas(3, c, 22, 12)}<ellipse cx="-24" cy="0" rx="19" ry="13" fill="${c}"/><ellipse cx="4" cy="0" rx="8" ry="6" fill="${c}"/><circle cx="24" cy="0" r="9" fill="${c}"/><path d="M30 -5l16 -12M30 5l16 12" stroke="${c}" stroke-width="1.8" fill="none"/><circle cx="26" cy="-4" r="1.6" fill="#ddd"/>${hoja ? `<path d="M30 -2C42 -34 70 -26 58 -2C50 8 38 6 30 -2Z" fill="#5e9a4a" stroke="#2f6b2a"/>` : ""}`,
    acaro: () => `${patas(4, "#7a1c14", 15, 8)}<ellipse cx="0" cy="0" rx="17" ry="13" fill="#c8332a" stroke="#7a1c14" stroke-width="1.2"/><circle cx="-6" cy="-3" r="2.6" fill="#7a1c14" opacity=".55"/><circle cx="7" cy="4" r="2.2" fill="#7a1c14" opacity=".55"/>`,
    pulgon: (c = "#6aa23a") => `${patas(3, "#2a3a14", 14, 9)}<path d="M-20 0C-20 -16 20 -16 22 0C20 16 -20 16 -20 0Z" fill="${c}" stroke="#2a3a14" stroke-width="1.2"/><path d="M-18 -10l-7 -8M-18 10l-7 8" stroke="#2a3a14" stroke-width="2"/><circle cx="26" cy="0" r="6" fill="${c}" stroke="#2a3a14"/><path d="M30 -3l12 -9M30 3l12 9" stroke="#2a3a14" stroke-width="1.2"/>`,
    mosca: (c = "#6b4a18", band) => `<path d="M-6 -4C-24 -42 4 -52 20 -10Z" fill="#dfe9ee" opacity=".75" stroke="#7b8a92"/><path d="M-4 4C-22 42 6 52 22 10Z" fill="#dfe9ee" opacity=".75" stroke="#7b8a92"/>${band ? `<path d="M-6 -30l20 14M-4 30l20 -14" stroke="#8a5a18" stroke-width="3"/>` : ""}${patas(3, "#2a1d0a", 18, 10)}<ellipse cx="-14" cy="0" rx="22" ry="10" fill="${c}" stroke="#2a1d0a"/><ellipse cx="12" cy="0" rx="9" ry="8" fill="#3b2a10"/><circle cx="26" cy="0" r="8" fill="#b9892a"/><circle cx="29" cy="-4" r="3.5" fill="#b3261e"/><circle cx="29" cy="4" r="3.5" fill="#b3261e"/>`,
    trips: () => `<path d="M-30 -2L30 -10M-30 2L30 10" stroke="#d8d8c8" stroke-width="3"/><ellipse cx="0" cy="0" rx="32" ry="4.5" fill="#8a6a22" stroke="#3a2a0a"/><circle cx="34" cy="0" r="4.5" fill="#6a4a14"/>${patas(3, "#3a2a0a", 10, 12)}`,
    vaquita: (c = "#b9c43a") => `${patas(3, "#2a2a12", 18, 12)}<ellipse cx="0" cy="0" rx="26" ry="19" fill="${c}" stroke="#3b4010" stroke-width="1.4"/><path d="M0 -19V19" stroke="#3b4010" stroke-width="1.4"/>${[[-12, -8], [-12, 8], [10, -8], [10, 8], [-1, 0]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4.2" fill="#1d1d0a"/>`).join("")}<circle cx="30" cy="0" r="8" fill="#3b4010"/>`,
    chicharrita: (c = "#d8d18a") => `<path d="M-30 0C-10 -16 20 -14 36 0C20 14 -10 16 -30 0Z" fill="${c}" stroke="#5c5628" stroke-width="1.3"/><path d="M-26 0C-6 -8 16 -6 30 0" stroke="#fff" stroke-opacity=".55" stroke-width="3" fill="none"/>${patas(2, "#5c5628", 14, 16)}<path d="M36 0l-7 -10M36 0l-7 10" stroke="#5c5628" stroke-width="1.4"/><circle cx="34" cy="-3" r="2.2" fill="#222"/>`,
    avispa: () => `<path d="M-2 -6C-14 -48 22 -52 26 -12Z" fill="#e4dcc0" opacity=".7" stroke="#8a7a50"/>${patas(3, "#2a1d0a", 20, 8)}<ellipse cx="-30" cy="0" rx="22" ry="12" fill="#e0a820" stroke="#2a1d0a" stroke-width="1.4"/><path d="M-40 -11v22M-30 -12v24M-20 -11v22" stroke="#1d1608" stroke-width="5"/><path d="M-8 0h8" stroke="#2a1d0a" stroke-width="3"/><ellipse cx="10" cy="0" rx="9" ry="8" fill="#2a1d0a"/><circle cx="28" cy="0" r="8" fill="#e0a820" stroke="#2a1d0a"/><circle cx="31" cy="-3" r="2.2" fill="#222"/><path d="M34 -4l14 -10M34 2l14 10" stroke="#2a1d0a" stroke-width="1.5"/>`,
    cochinilla: () => { let s = ""; for (let i = 0; i < 6; i++) s += `<ellipse cx="${i * 17 - 40}" cy="${i % 2 ? 6 : -4}" rx="15" ry="10" fill="#f6f4ea" stroke="#c9c2a4" stroke-width="1.2"/><path d="M${i * 17 - 52} ${i % 2 ? 6 : -4}h24" stroke="#d9d2b4" stroke-width="1"/>` + [-1, 1].map((k) => `<path d="M${i * 17 - 40} ${(i % 2 ? 6 : -4) + 10 * k}l0 ${6 * k}" stroke="#fff" stroke-width="3"/>`).join(""); return s; },
    babosa: () => `<path d="M-60 16C-30 6 -10 -6 28 -2C50 0 58 -4 54 8C40 22 -30 24 -60 16Z" fill="#a89a82" stroke="#5a4e3a" stroke-width="1.2"/><path d="M40 -2l8 -22M52 0l12 -16" stroke="#5a4e3a" stroke-width="2"/><circle cx="48" cy="-24" r="2.6" fill="#222"/><circle cx="64" cy="-16" r="2.6" fill="#222"/><circle cx="-6" cy="6" r="3" fill="#6b604a" opacity=".6"/><circle cx="14" cy="4" r="2.4" fill="#6b604a" opacity=".6"/>`,
    caracol: () => `<path d="M-50 22C-20 18 10 12 40 12C56 14 60 4 54 -2C40 4 -20 6 -50 22Z" fill="#a89a82" stroke="#5a4e3a"/><circle cx="-6" cy="-4" r="26" fill="#b88a4a" stroke="#6a4a1c" stroke-width="1.4"/><path d="M-6 -4m-18 0a18 18 0 1 0 36 0a12 12 0 1 0 -24 0a7 7 0 1 0 14 0" stroke="#6a4a1c" stroke-width="2.4" fill="none"/><path d="M48 6l6 -20M56 8l12 -14" stroke="#5a4e3a" stroke-width="2"/>`,
    barrenador: () => `<ellipse cx="0" cy="0" rx="22" ry="8" fill="#5a3a20" stroke="#2a1a0a"/><circle cx="24" cy="0" r="6.5" fill="#3a2410"/>${patas(3, "#2a1a0a", 10, 10)}`,
    termita: () => `${patas(3, "#7a6a4a", 14, 8)}<ellipse cx="-14" cy="0" rx="20" ry="10" fill="#efe2b8" stroke="#a8946a" stroke-width="1.2"/><ellipse cx="14" cy="0" rx="9" ry="7" fill="#efe2b8" stroke="#a8946a"/><circle cx="28" cy="0" r="8" fill="#c9a050"/>`,
  };
  const ins = (k, x, y, s, rot = 0, ...a) => G(`translate(${x} ${y}) rotate(${rot}) scale(${s})`, INS[k](...a));

  // ---------- escenas ----------
  const marco = (bg, cuerpo, etiqueta) => { const id = "g" + (++uid); return `<svg class="ilus" viewBox="0 0 400 300" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${etiqueta}" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${bg[0]}"/><stop offset="1" stop-color="${bg[1]}"/></linearGradient></defs><rect width="400" height="300" fill="url(#${id})"/>${cuerpo}</svg>`; };
  const BG = { hoja: ["#dfeacb", "#c4d8a6"], suelo: ["#d9c9aa", "#a88a5e"], fruto: ["#ece6d0", "#d6ccae"], tallo: ["#e2ebd2", "#c5d6aa"], cielo: ["#e4eed4", "#cfe0b6"] };

  const cladodio = (R, o = {}) => { // tallo de pitahaya con 3 costillas, vertical
    const id = "t" + (++uid), d = "M150 12C175 4 225 4 250 12C262 60 240 90 256 140C240 190 262 230 250 290L150 290C138 230 160 190 144 140C160 90 138 60 150 12Z";
    let l = ""; const n = o.n || 8;
    for (let i = 0; i < n; i++) { const x = 160 + R() * 80, y = 30 + R() * 240; l += tl(o.t, x, y, R, o); }
    const are = [[152, 40], [248, 40], [152, 100], [248, 100], [152, 160], [248, 160], [152, 220], [248, 220], [152, 270], [248, 270]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="2.4" fill="#f1e9c2"/><path d="M${x} ${y}l${x < 200 ? -11 : 11} -5M${x} ${y}l${x < 200 ? -12 : 12} 1M${x} ${y}l${x < 200 ? -10 : 10} 7" stroke="#7c6a3a" stroke-width="1.7" stroke-linecap="round"/>`).join("");
    return `<defs><clipPath id="${id}"><path d="${d}"/></clipPath></defs><path d="${d}" fill="${o.base || "#4a9a46"}"/><g clip-path="url(#${id})"><path d="M200 0V300" stroke="#2f6e36" stroke-width="3" opacity=".55"/><path d="M175 0V300M225 0V300" stroke="#2f6e36" stroke-width="1.6" opacity=".25"/>${l}${o.extra || ""}</g>${are}<path d="${d}" fill="none" stroke="#1f4d26" stroke-opacity=".5" stroke-width="2"/>`;
  };
  function tl(t, x, y, R, o) {
    x = n1(x); y = n1(y);
    switch (t) {
      case "cancer": { let p = `<ellipse cx="${x}" cy="${y}" rx="20" ry="16" fill="#d8c070" opacity=".85"/><ellipse cx="${x}" cy="${y}" rx="14" ry="11" fill="#9a6a26"/>`; for (let i = 0; i < 9; i++) p += `<circle cx="${n1(x + (R() - 0.5) * 22)}" cy="${n1(y + (R() - 0.5) * 16)}" r="2.2" fill="#e87a1c" stroke="#8a3a0a" stroke-width=".6"/>`; return p; }
      case "antracnosis": return `<ellipse cx="${x}" cy="${y}" rx="17" ry="14" fill="#6a4a2a"/><ellipse cx="${x}" cy="${y}" rx="11" ry="8" fill="#3a2a16"/><circle cx="${x - 3}" cy="${y - 1}" r="2" fill="#f0a060"/><circle cx="${x + 4}" cy="${y + 2}" r="2" fill="#f0a060"/>`;
      case "anillos": return `<ellipse cx="${x}" cy="${y}" rx="22" ry="18" fill="#d8c070" opacity=".6"/>` + [[16, "#5a3a1a"], [11, "#b99a5e"], [7, "#4a2e14"], [3, "#a8885a"]].map(([r, c]) => `<ellipse cx="${x}" cy="${y}" rx="${r * 1.1}" ry="${r}" fill="${c}"/>`).join("");
      case "bacteria": return `<path d="${blob(x, y, 28, R)}" fill="#cfc067" opacity=".9"/><path d="${blob(x, y, 18, R)}" fill="#a98f3d"/><path d="M${x} ${y + 12}C${x - 4} ${y + 40} ${x + 4} ${y + 60} ${x} ${y + 80}" stroke="#bfae58" stroke-width="6" stroke-linecap="round" opacity=".8" fill="none"/>`;
      case "fusarioz": return `<path d="${blob(x, y, 26, R)}" fill="#c98b3a" opacity=".85"/><path d="${blob(x, y, 15, R)}" fill="#7a4a1a"/>`;
      default: return "";
    }
  }
  const cormo = (tipo, R) => {
    const d = "M200 40C285 40 345 105 340 175C335 245 275 280 200 280C125 280 65 245 60 175C55 105 115 40 200 40Z", id = "m" + (++uid);
    let x = `<defs><clipPath id="${id}"><path d="${d}"/></clipPath></defs><path d="${d}" fill="#f1e6c8" stroke="#7a5a2c" stroke-width="3"/><g clip-path="url(#${id})">`;
    if (tipo === "humeda") x += `<path d="${blob(210, 190, 105, R, 11)}" fill="#a98c52" opacity=".9"/><path d="${blob(205, 195, 70, R, 11)}" fill="#7a5a2c"/><path d="${blob(200, 200, 34, R, 9)}" fill="#4a3418"/>`;
    if (tipo === "seca") { x += `<path d="M60 60L340 60L340 150C280 120 120 130 60 160Z" fill="#c9a96b" opacity=".8"/><path d="${blob(200, 110, 80, R, 12)}" fill="#fbfaf2" opacity=".95"/>`; for (let i = 0; i < 26; i++) x += `<circle cx="${n1(120 + R() * 160)}" cy="${n1(70 + R() * 80)}" r="${n1(3 + R() * 3)}" fill="#9a5a24" stroke="#5a2e0e" stroke-width="1"/>`; }
    if (tipo === "bacteria") x += `<path d="${blob(200, 170, 90, R, 11)}" fill="#d9cfa0"/><path d="${blob(200, 190, 60, R, 11)}" fill="#a9976a"/><path d="M200 250C196 280 204 300 200 330" stroke="#c9ba85" stroke-width="12" stroke-linecap="round" fill="none"/>`;
    if (tipo === "cochinilla") x += "";
    return x + "</g>";
  };
  const fruta = (kind, R, o = {}) => { // pitahaya (fruto o botón) o mazorca de cacao o mazorca de maíz
    if (kind === "pit") { // pitahaya amarilla: cáscara amarilla con tubérculos y manojos de espinas cortas (sin escamas verdes)
      const id = "p" + (++uid), d = "M200 42C252 42 290 92 288 152C286 214 250 260 200 260C150 260 114 214 112 152C110 92 148 42 200 42Z";
      let t = ""; for (let r = 0; r < 8; r++) for (let c = 0; c < (r % 2 ? 6 : 7); c++) { const x = (r % 2 ? 140 : 128) + c * 24, y = 66 + r * 24; if (Math.pow((x - 200) / 92, 2) + Math.pow((y - 152) / 112, 2) > 1.02) continue;
        t += `<circle cx="${x}" cy="${y}" r="9" fill="#f6d65a" stroke="#c99a14" stroke-width="1.3"/><path d="M${x} ${y}m0 0l0 -6M${x} ${y}l-5 -3M${x} ${y}l5 -3M${x} ${y}l-5 3M${x} ${y}l5 3" stroke="#7a4a10" stroke-width="1.5" stroke-linecap="round"/><circle cx="${x}" cy="${y}" r="1.8" fill="#5a3408"/>`; }
      return `<defs><clipPath id="${id}"><path d="${d}"/></clipPath></defs><path d="${d}" fill="${o.base || "#f2c230"}"/><g clip-path="url(#${id})">${t}<ellipse cx="160" cy="110" rx="26" ry="52" fill="#fff" opacity=".18" transform="rotate(-18 160 110)"/>${o.lesion || ""}</g><path d="${d}" fill="none" stroke="#a97c0a" stroke-width="3"/><path d="M200 42C192 30 186 24 176 20M200 42C208 30 216 24 226 22" stroke="#7a5a14" stroke-width="4" stroke-linecap="round" fill="none"/>`; }
    return "";
  };
  const mazorcaCacao = (tipo, R) => {
    const d = "M200 14C250 30 290 100 286 160C282 230 240 282 200 288C160 282 118 230 114 160C110 100 150 30 200 14Z", id = "z" + (++uid);
    const base = tipo === "monilia" ? "#c9a73a" : "#d6a62a";
    let l = "", s = `<defs><clipPath id="${id}"><path d="${d}"/></clipPath></defs><path d="${d}" fill="${base}"/><g clip-path="url(#${id})"><path d="M200 10V292M158 22C146 100 146 220 168 286M242 22C254 100 254 220 232 286" stroke="#a87c14" stroke-width="5" opacity=".45" fill="none"/><path d="M110 40C140 20 170 60 200 40" stroke="#fff" opacity=".12" stroke-width="20" fill="none"/>`;
    if (tipo === "negra") l = `<path d="${blob(205, 175, 105, R, 12)}" fill="#6a4a22" opacity=".85"/><path d="${blob(205, 190, 80, R, 12)}" fill="#2e2012"/><path d="${blob(210, 200, 38, R, 10)}" fill="#14100a"/>`;
    if (tipo === "monilia") { l = `<path d="${blob(180, 120, 52, R, 11)}" fill="#4a3018" opacity=".8"/><path d="${blob(230, 200, 44, R, 11)}" fill="#4a3018" opacity=".8"/><path d="${blob(200, 160, 88, R, 12)}" fill="#fbfaf0" opacity=".92"/>`; for (let i = 0; i < 30; i++) l += `<circle cx="${n1(130 + R() * 140)}" cy="${n1(80 + R() * 160)}" r="${n1(1.5 + R() * 2.6)}" fill="#fff" opacity=".95"/>`; l += `<path d="M150 90C170 70 230 70 250 90" stroke="#5a3a18" stroke-width="5" fill="none" opacity=".6"/>`; }
    if (tipo === "chinche") for (let i = 0; i < 26; i++) { const x = 130 + R() * 140, y = 40 + R() * 220; l += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(4 + R() * 3)}" fill="#6a3a14" opacity=".9"/><circle cx="${n1(x)}" cy="${n1(y)}" r="1.8" fill="#1d1008"/>`; }
    if (tipo === "pudricion") { l = `<path d="${blob(200, 150, 112, R, 12)}" fill="#7a6a58" opacity=".9"/><path d="${blob(205, 170, 78, R, 12)}" fill="#3a3028"/>`; for (let i = 0; i < 22; i++) l += `<circle cx="${n1(150 + R() * 100)}" cy="${n1(100 + R() * 120)}" r="2.6" fill="#0f0f0a"/>`; }
    return s + l + `</g><path d="${d}" fill="none" stroke="#7a5a0e" stroke-width="3"/><path d="M200 14V-4" stroke="#6a4a1a" stroke-width="9"/>`;
  };
  const mazorcaMaiz = (tipo, R) => {
    const d = "M200 38C250 50 276 130 274 190C272 250 236 286 200 288C164 286 128 250 126 190C124 130 150 50 200 38Z", id = "x" + (++uid);
    let s = `<defs><clipPath id="${id}"><path d="${d}"/></clipPath></defs><path d="M120 300C100 190 130 70 200 10C270 70 300 190 280 300Z" fill="#8cb350" stroke="#4a7a28" stroke-width="3"/><path d="M200 10C150 110 140 220 150 300M200 10C250 110 260 220 250 300" stroke="#4a7a28" stroke-width="2" fill="none" opacity=".6"/><path d="${d}" fill="#f1c93a"/><g clip-path="url(#${id})">`;
    for (let r = 0; r < 10; r++) for (let c = 0; c < 7; c++) s += `<ellipse cx="${n1(150 + c * 17 + (r % 2) * 8)}" cy="${n1(52 + r * 23)}" rx="8" ry="10" fill="#f4d450" stroke="#c99a14" stroke-width="1"/>`;
    if (tipo === "rosada") { s += `<path d="${blob(200, 90, 62, R, 12)}" fill="#f4e9ec" opacity=".92"/><path d="${blob(200, 90, 44, R, 12)}" fill="#e8aab9" opacity=".95"/><path d="${blob(190, 220, 36, R, 10)}" fill="#e8b0bc" opacity=".8"/>`; }
    if (tipo === "carbon") for (let i = 0; i < 6; i++) { const x = 160 + R() * 80, y = 70 + R() * 170; s += `<circle cx="${n1(x)}" cy="${n1(y)}" r="${n1(24 + R() * 16)}" fill="#cfd0c2" stroke="#8a8c78" stroke-width="2"/><circle cx="${n1(x + 5)}" cy="${n1(y + 5)}" r="${n1(12)}" fill="#2a2a24" opacity=".8"/>`; }
    if (tipo === "gusano") s += `<path d="${blob(200, 60, 52, R, 10)}" fill="#6a4a1c" opacity=".85"/><path d="${blob(200, 56, 30, R, 10)}" fill="#2a1d0c"/>`;
    return s + `</g><path d="${d}" fill="none" stroke="#a87c14" stroke-width="2.4"/>` + (tipo === "gusano" ? ins("oruga", 200, 60, 1.1, 20, "#8a9a4a", "#6f7f36") : "");
  };
  const tronco = (tipo, R) => { // rama o tronco cortado
    if (tipo === "machete") return `<circle cx="200" cy="150" r="110" fill="#d8bb88" stroke="#6a4a22" stroke-width="5"/><circle cx="200" cy="150" r="70" fill="#e7d4a8"/>` + [0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => { const a = i * 0.7; return `<path d="M${n1(200 + Math.cos(a) * 24)} ${n1(150 + Math.sin(a) * 24)}L${n1(200 + Math.cos(a) * 98)} ${n1(150 + Math.sin(a) * 98)}" stroke="#2e2012" stroke-width="${5 + (i % 3) * 3}" opacity=".85"/>`; }).join("") + `<circle cx="200" cy="150" r="14" fill="#9a8a6a"/>`;
    if (tipo === "regresiva") { let s = `<path d="M60 280C120 200 160 170 220 120C260 90 300 60 340 30" stroke="#5a4028" stroke-width="22" stroke-linecap="round" fill="none"/><path d="M220 120C250 130 300 130 350 110" stroke="#5a4028" stroke-width="12" stroke-linecap="round" fill="none"/><path d="M230 126C262 138 308 150 350 140" stroke="#7a5a32" stroke-width="10" stroke-linecap="round" fill="none" opacity="0"/>`; for (let i = 0; i < 7; i++) { const x = 255 + R() * 90, y = 20 + R() * 130; s += G(`translate(${n1(x)} ${n1(y)}) rotate(${n1(R() * 120 - 60)})`, `<path d="M0 0C14 -16 30 -10 40 0C26 12 10 10 0 0Z" fill="#b8a05a" stroke="#6a5a2a"/>`); } return s + `<path d="M60 280C120 200 160 170 220 120" stroke="#3c8a3a" stroke-width="10" stroke-linecap="round" fill="none" opacity=".35"/>`; }
    return "";
  };
  const raiz = (tipo, R) => {
    let s = `<path d="M0 90H400" stroke="#4a8a3a" stroke-width="3"/><path d="M200 90V140" stroke="#4e9a3e" stroke-width="12"/><path d="M200 90C160 20 120 40 90 20M200 90C240 20 280 40 310 20" stroke="#4e9a3e" stroke-width="7" fill="none" stroke-linecap="round"/>`;
    const rutas = [[200, 140, 120, 280], [200, 150, 200, 290], [200, 140, 290, 270], [190, 140, 60, 220], [210, 140, 350, 215]];
    for (const [x, y, ex, ey] of rutas) {
      s += `<path d="M${x} ${y}Q${n1((x + ex) / 2 + 14)} ${n1((y + ey) / 2)} ${ex} ${ey}" stroke="${tipo === "nematodo" ? "#c9b27c" : "#8a5a30"}" stroke-width="7" fill="none" stroke-linecap="round"/>`;
      if (tipo === "nematodo") for (let k = 0; k < 3; k++) { const t = 0.35 + k * 0.22; s += `<circle cx="${n1(x + (ex - x) * t + 6)}" cy="${n1(y + (ey - y) * t)}" r="${n1(8 + R() * 6)}" fill="#bfa466" stroke="#7a5a2a" stroke-width="1.4"/>`; }
      if (tipo === "fusarium") s += `<path d="M${x} ${y}L${n1(x + (ex - x) * 0.6)} ${n1(y + (ey - y) * 0.6)}" stroke="#3a2412" stroke-width="8" stroke-linecap="round"/>`;
    }
    if (tipo === "nematodo") s += `<g transform="translate(330 100) scale(1.2)"><circle r="40" fill="#f6f2e2" stroke="#7a5a2a" stroke-width="2"/><path d="M-26 8C-14 -20 6 22 26 -8" stroke="#efe6cc" stroke-width="9" stroke-linecap="round" fill="none"/><path d="M-26 8C-14 -20 6 22 26 -8" stroke="#8a7a4a" stroke-width="1.5" fill="none"/></g>`;
    return s;
  };
  const maleza = (tipo, R) => {
    let s = `<path d="M0 262C100 250 300 250 400 262V300H0Z" fill="#8a6a42"/>`;
    const ancha = (x, h, c) => { let p = `<path d="M${x} 262V${262 - h}" stroke="#3f7a30" stroke-width="5"/>`; for (let i = 0; i < 4; i++) { const y = 262 - 30 - i * (h / 4.5), k = i % 2 ? 1 : -1; p += G(`translate(${x} ${y}) rotate(${k * 32 - 90 + 90})`, `<path d="M0 0C${k * 18} -22 ${k * 52} -18 ${k * 56} 2C${k * 40} 20 ${k * 14} 18 0 0Z" fill="${c}" stroke="#2f6b2a"/><path d="M0 0L${k * 46} 0" stroke="#2f6b2a" opacity=".5"/>`); } return p + `<circle cx="${x}" cy="${262 - h}" r="6" fill="#f4e24a"/>`; };
    const grama = (x, h) => { let p = ""; for (let i = -4; i <= 4; i++) p += `<path d="M${x + i * 4} 262Q${x + i * 11} ${262 - h * 0.6} ${x + i * 22} ${262 - h}" stroke="${i % 2 ? "#6aa83f" : "#4f8a30"}" stroke-width="4" fill="none" stroke-linecap="round"/>`; return p + `<path d="M${x} 262V${262 - h - 22}" stroke="#b9a85a" stroke-width="3"/><ellipse cx="${x}" cy="${262 - h - 34}" rx="6" ry="20" fill="#cdb96a" stroke="#8a7a3a"/>`; };
    if (tipo === "ancha") return s + ancha(110, 190, "#5ea84a") + ancha(220, 150, "#6bb356") + ancha(310, 175, "#4f9a40");
    if (tipo === "grama") return s + grama(90, 170) + grama(200, 200) + grama(310, 160);
    return s + grama(80, 150) + ancha(180, 170, "#5ea84a") + grama(280, 190) + ancha(350, 120, "#6bb356");
  };
  // plaga con insecto grande sobre un contexto
  const plaga = (ctx, R, lista, o = {}) => {
    let c = "";
    if (ctx === "hoja") { c = hoja(o.hoja || "cacao", { t: o.dano || "puntos", n: o.n ?? 5, s: 0.9, col: "#7a5530" }, R) + (o.bocados ? [[120, 170, 22], [200, 140, 18], [280, 118, 20]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#dce8c4"/>`).join("") : ""); }
    if (ctx === "tallo") c = G("translate(0 0)", cladodio(R, { n: 0 }));
    if (ctx === "fruto") c = fruta("pit", R);
    if (ctx === "cacao") c = G("translate(0 0) scale(1)", mazorcaCacao("sana", R));
    if (ctx === "suelo") c = `<path d="M0 150H400V300H0Z" fill="#a8845a"/><path d="M0 150C100 140 300 140 400 150" stroke="#7a5a34" stroke-width="3" fill="none"/>` + [...Array(18)].map(() => `<circle cx="${n1(R() * 400)}" cy="${n1(160 + R() * 130)}" r="${n1(2 + R() * 4)}" fill="#7a5a34" opacity=".6"/>`).join("") + `<path d="M200 150V60M200 100C170 80 150 80 130 60M200 90C230 70 250 70 270 50" stroke="#4e9a3e" stroke-width="7" fill="none" stroke-linecap="round"/>`;
    return c + lista.map(([k, x, y, s, rot, ...a]) => ins(k, x, y, s, rot, ...a)).join("");
  };

  // ---------- reglas por nombre ----------
  const sc = (bg, fn) => (R, p) => { const x = fn(R, p); return x.startsWith("<svg") ? x : marco(BG[bg] || bg, x, ""); };
  const RULES = [
    [/avisp|muruja/, sc("fruto", (R) => plaga("fruto", R, [["avispa", 210, 70, 1.7, 20], ["avispa", 110, 230, 0.9, -30], ["avispa", 300, 215, 0.9, 25]]))],
    [/arriera/, sc("hoja", (R) => plaga("hoja", R, [["hormiga", 170, 120, 1.6, -25, "#7a3a1c", true], ["hormiga", 290, 190, 1.1, 20, "#7a3a1c", true]], { hoja: "otra", bocados: true }))],
    [/hormiga|comejen/, sc("tallo", (R) => plaga("tallo", R, [["hormiga", 130, 90, 1.4, -70], ["hormiga", 270, 180, 1.4, 80], ["hormiga", 205, 250, 1.1, -100], ["termita", 320, 60, 0.9, 20]]))],
    [/chinche.*(mazorca|leptoglossus|guayaquila)|leptoglossus/, sc("fruto", (R) => plaga("cacao", R, [["chinche", 205, 120, 1.5, -20, "#7a5a2c"], ["chinche", 290, 220, 1, 30, "#6a4a22"]]))],
    [/chinche.*cacao|monalonion/, sc("fruto", (R) => plaga("cacao", R, [["chinche", 205, 130, 1.5, -15, "#a8442a"], ["chinche", 300, 70, 0.9, 40, "#a8442a"]]))],
    [/chinche/, sc("tallo", (R) => plaga("tallo", R, [["chinche", 205, 110, 1.5, -80, "#8a5a2c"], ["chinche", 215, 220, 1.1, 80, "#7a4a22"]]))],
    [/acaro|arana/, sc("hoja", (R) => hoja("cacao", { t: "estipulado", n: 9, base: "#7fa84e" }, R, [...Array(5)].map((_, i) => ins("acaro", 90 + i * 55, 150 - (i % 3) * 22, 0.8, i * 40)).join("")))],
    [/babosa|caracol/, sc("hoja", (R) => hoja("malanga", { t: "x", n: 0 }, R, `<circle cx="140" cy="130" r="22" fill="#dce8c4"/><circle cx="260" cy="180" r="18" fill="#dce8c4"/>`) + ins("babosa", 200, 150, 1.5, -10) + ins("caracol", 300, 90, 0.7, 0))],
    [/nematod/, sc("suelo", (R) => raiz("nematodo", R))],
    [/pulgon/, sc("hoja", (R) => hoja("maiz", { t: "x", n: 0 }, R, [...Array(11)].map((_, i) => ins("pulgon", 90 + i * 26, 220 - i * 14 + (i % 3) * 6, 1.1 + (i % 3) * 0.15, -35, i % 4 ? "#5e9a2e" : "#2a3a14")).join("")))],
    [/mosca.*boton|dasiops/, sc("fruto", (R) => plaga("fruto", R, [["mosca", 205, 60, 1.5, 15, "#4a3a18"], ["mosca", 90, 230, 0.8, -20, "#4a3a18"]]))],
    [/mosca.*fruta|anastrepha/, sc("fruto", (R) => plaga("fruto", R, [["mosca", 130, 70, 1.7, 15, "#c28a28", true], ["mosca", 300, 230, 1, -25, "#c28a28", true]]))],
    [/trips.*banda|selenothrips/, sc("hoja", (R) => hoja("cacao", { t: "estipulado", n: 10, base: "#a7a368" }, R, [...Array(4)].map((_, i) => ins("trips", 110 + i * 60, 170 - i * 20, 0.8, -20 + i * 10)).join("")))],
    [/trips/, sc("tallo", (R) => plaga("tallo", R, [["trips", 205, 80, 1.5, -80], ["trips", 160, 160, 1.2, 70], ["trips", 240, 220, 1.2, -60]]))],
    [/cogollero|spodoptera|defoliador/, sc("hoja", (R, p) => plaga("hoja", R, [["oruga", 190, 150, 1.3, -25, "#8a9a4a", "#6f7f36"]], { hoja: /maiz/.test(sin(p.cultivo_id)) ? "maiz" : "malanga", bocados: true, n: 0 }))],
    [/barrenador.*tallo|diatraea/, sc("tallo", (R) => `<rect x="150" y="10" width="100" height="285" fill="#c9d47a" stroke="#6b7a2a" stroke-width="3"/><path d="M150 100h100M150 200h100" stroke="#8a9a3a" stroke-width="4"/><path d="M200 20C190 90 215 150 200 270" stroke="#7a4a1c" stroke-width="22" stroke-linecap="round" opacity=".85" fill="none"/>` + ins("oruga", 200, 160, 0.9, 90, "#e8d9a0", "#d8c690"))],
    [/xyleborus|barrenadores del tronco/, sc("tallo", (R) => `<rect x="120" y="0" width="160" height="300" fill="#8a6a42" stroke="#4a3418" stroke-width="3"/><path d="M130 0V300M170 0V300M230 0V300M270 0V300" stroke="#5a4226" stroke-width="2" opacity=".5"/>` + [[170, 90], [230, 160], [180, 230]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="9" fill="#14100a"/><path d="M${x - 12} ${y + 14}l8 12M${x} ${y + 14}v14M${x + 12} ${y + 14}l-8 12" stroke="#e8d9a0" stroke-width="3"/>`).join("") + ins("barrenador", 230, 60, 1.2, -60))],
    [/helicoverpa|gusano de la mazorca/, sc("fruto", (R) => mazorcaMaiz("gusano", R))],
    [/trozador|gallina ciega/, sc("suelo", (R) => plaga("suelo", R, [["grub", 120, 235, 0.9, 0], ["oruga", 290, 215, 0.9, 10, "#8a7a62", "#6f6552"]]))],
    [/chicharrita|dalbulus/, sc("hoja", (R) => hoja("maiz", { t: "estipulado", n: 8, base: "#7fb04a" }, R, ins("chicharrita", 250, 120, 3, -30) + ins("chicharrita", 120, 220, 1.8, -25)))],
    [/crisomelid|vaquita|diabrotica/, sc("hoja", (R) => plaga("hoja", R, [["vaquita", 190, 150, 1.6, -20], ["vaquita", 290, 190, 0.9, 30, "#c9c04a"]], { hoja: "cacao", bocados: true, n: 0 }))],
    [/falso medidor|mocis/, sc("hoja", (R) => plaga("hoja", R, [["medidor", 190, 150, 1.6, -10]], { hoja: "maiz", bocados: true, n: 0 }))],
    [/cochinilla/, sc("tallo", (R, p) => /malanga/.test(p.cultivo_id) ? raiz("x", R) + ins("cochinilla", 200, 40, 1.1, 0) : plaga("tallo", R, [["cochinilla", 200, 110, 1.4, 0], ["cochinilla", 200, 230, 1.4, 0]]))],
    [/monilia/, sc("fruto", (R) => mazorcaCacao("monilia", R))],
    [/escoba/, sc("hoja", (R) => `<path d="M60 280C140 200 200 160 260 110" stroke="#6a4a2a" stroke-width="20" stroke-linecap="round" fill="none"/><path d="M200 150C210 120 200 90 210 70" stroke="#6a4a2a" stroke-width="22" stroke-linecap="round" fill="none"/>` + [...Array(14)].map((_, i) => `<path d="M210 70Q${n1(130 + R() * 160)} ${n1(10 + R() * 40)} ${n1(120 + R() * 180)} ${n1(10 + R() * 60)}" stroke="#5a3a1a" stroke-width="4" fill="none" stroke-linecap="round"/>`).join("") + [...Array(10)].map(() => G(`translate(${n1(110 + R() * 200)} ${n1(20 + R() * 60)}) rotate(${n1(R() * 360)})`, `<path d="M0 0C8 -10 20 -6 26 0C18 8 6 6 0 0Z" fill="#b8a05a" stroke="#6a5a2a"/>`)).join("") + `<path d="M120 260C120 230 140 220 150 190" stroke="#6a4a2a" stroke-width="2" fill="none"/>`)],
    [/mazorca negra/, sc("fruto", (R) => mazorcaCacao("negra", R))],
    [/muerte regresiva|lasiodiplodia/, sc("tallo", (R) => tronco("regresiva", R))],
    [/machete|ceratocystis/, sc("tallo", (R) => tronco("machete", R))],
    [/tizon.*(colocasiae|phytophthora)/, sc("hoja", (R) => hoja("malanga", { t: "lanchas", n: 3, s: 1.1 }, R))],
    [/pudricion.*(mazorca|stenocarpella)|fusarium.*mazorca|pudricion de mazorca y tallo/, sc("fruto", (R, p) => /cacao/.test(p.cultivo_id) ? mazorcaCacao("pudricion", R) : mazorcaMaiz("rosada", R))],
    [/necrosis vascular|acremonium|pudricion bacteriana del tallo/, sc("tallo", (R) => `<rect x="140" y="0" width="120" height="300" fill="#c9d47a" stroke="#6b7a2a" stroke-width="3"/><path d="M140 100h120M140 200h120" stroke="#8a9a3a" stroke-width="5"/><path d="${blob(200, 160, 62, R, 11)}" fill="#8a6a32" opacity=".9"/><path d="${blob(200, 170, 36, R, 10)}" fill="#4a3418"/><path d="M215 220C220 260 210 280 218 300" stroke="#b9a85a" stroke-width="8" stroke-linecap="round" fill="none" opacity=".8"/>`)],
    [/pudricion bacteriana|erwinia|pectobacterium/, sc("fruto", (R) => cormo("bacteria", R))],
    [/bacteriosis|pudricion blanda/, sc("tallo", (R) => cladodio(R, { t: "bacteria", n: 2 }))],
    [/pythium|pudricion del cormo/, sc("fruto", (R) => cormo("humeda", R))],
    [/sclerotium|pudricion seca/, sc("fruto", (R) => cormo("seca", R))],
    [/fusarium.*flor|punto rojo/, sc("fruto", (R) => fruta("pit", R, { base: "#e6b624", lesion: [...Array(14)].map(() => `<circle cx="${n1(140 + R() * 120)}" cy="${n1(80 + R() * 140)}" r="4" fill="#8a2a10" stroke="#3a1006"/>`).join("") }))],
    [/fusarium.*raiz|hongos del suelo|desinfeccion/, sc("suelo", (R) => raiz("fusarium", R))],
    [/alternaria/, sc("tallo", (R) => cladodio(R, { t: "anillos", n: 6 }))],
    [/cancer|neoscytalidium/, sc("tallo", (R) => cladodio(R, { t: "cancer", n: 5 }))],
    [/antracnosis/, sc("hoja", (R, p) => /pitahaya/.test(p.cultivo_id) ? cladodio(R, { t: "antracnosis", n: 7 }) : hoja("cacao", { t: "manchas", n: 9, s: 1 }, R))],
    [/corynespora/, sc("hoja", (R) => hoja("cacao", { t: "anillos", n: 8, s: 0.9 }, R))],
    [/asfalto|phyllachora/, sc("hoja", (R) => hoja("maiz", { t: "asfalto", n: 12, s: 1 }, R))],
    [/exserohilum|tizon foliar/, sc("hoja", (R) => hoja("maiz", { t: "cigarro", n: 6, s: 1.1 }, R))],
    [/roya|puccinia/, sc("hoja", (R) => hoja("maiz", { t: "pustulas", n: 14, s: 1 }, R))],
    [/carbon|ustilago/, sc("fruto", (R) => mazorcaMaiz("carbon", R))],
    [/mancha gris|cercospora/, sc("hoja", (R) => hoja("maiz", { t: "rect", n: 14, s: 1 }, R))],
    [/curvularia/, sc("hoja", (R) => hoja("maiz", { t: "puntos", n: 22, s: 1.1 }, R))],
    [/cladosporium|phyllosticta|mancha foliar/, sc("hoja", (R, p) => hoja(/malanga/.test(p.cultivo_id) ? "malanga" : "otra", { t: "anillos", n: 9, s: 0.8 }, R))],
    [/prevencion|amplio espectro/, sc("hoja", (R) => hoja("otra", { t: "manchas", n: 7 }, R))],
    [/gramine|pastos/, sc("cielo", (R) => maleza("grama", R))],
    [/hoja ancha/, sc("cielo", (R) => maleza("ancha", R))],
    [/maleza/, sc("cielo", (R) => maleza("mezcla", R))],
  ];
  const generica = { plaga: (R) => marco(BG.hoja, plaga("hoja", R, [["oruga", 190, 150, 1.3, -20]], { hoja: "otra", bocados: true, n: 0 }), ""), enfermedad: (R) => marco(BG.hoja, hoja("otra", { t: "manchas", n: 8 }, R), ""), maleza: (R) => marco(BG.cielo, maleza("mezcla", R), "") };

  // dibujos de Nutrición (uno por necesidad o deficiencia)
  const NUTRI = [
    [/brotacion/, "<svg viewBox=\"0 0 100 100\" class=\"ilus\" role=\"img\" aria-label=\"Dibujo: Brotación y floración pareja\"><rect width=\"100\" height=\"100\" rx=\"18\" fill=\"#f1f5ec\"/><g transform=\"translate(30 38) scale(0.8)\"><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(0)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(60)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(120)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(180)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(240)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(300)\"/><circle r=\"10\" fill=\"#f0b81e\"/></g><g transform=\"translate(70 38) scale(0.8)\"><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(0)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(60)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(120)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(180)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(240)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(300)\"/><circle r=\"10\" fill=\"#f0b81e\"/></g><g transform=\"translate(50 70) scale(0.8)\"><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(0)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(60)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(120)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(180)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(240)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(300)\"/><circle r=\"10\" fill=\"#f0b81e\"/></g></svg>"],
    [/engrose/, "<svg viewBox=\"0 0 100 100\" class=\"ilus\" role=\"img\" aria-label=\"Dibujo: Engrose de fruto\"><rect width=\"100\" height=\"100\" rx=\"18\" fill=\"#f1f5ec\"/><ellipse cx=\"50\" cy=\"50\" rx=\"24\" ry=\"32\" fill=\"#f0b81e\" stroke=\"#9a6a10\" stroke-width=\"3\"/><path d=\"M38 28l8 10M60 26l-6 12M34 52l12 6M66 50l-12 8M48 66l4 10\" stroke=\"#5f8a2a\" stroke-width=\"5\" stroke-linecap=\"round\"/><path d=\"M20 50H6m0 0l7-7m-7 7l7 7M80 50h14m0 0l-7-7m7 7l-7 7\" stroke=\"#1f5c3c\" stroke-width=\"5\" fill=\"none\" stroke-linecap=\"round\"/></svg>"],
    [/enraizamiento/, "<svg viewBox=\"0 0 100 100\" class=\"ilus\" role=\"img\" aria-label=\"Dibujo: Enraizamiento\"><rect width=\"100\" height=\"100\" rx=\"18\" fill=\"#f1f5ec\"/><rect y=\"52\" width=\"100\" height=\"48\" fill=\"#9a6a3c\"/><circle cx=\"12\" cy=\"62\" r=\"2.5\" fill=\"#6f4a26\"/><circle cx=\"30\" cy=\"90\" r=\"2.5\" fill=\"#6f4a26\"/><circle cx=\"78\" cy=\"64\" r=\"2.5\" fill=\"#6f4a26\"/><circle cx=\"90\" cy=\"86\" r=\"2.5\" fill=\"#6f4a26\"/><circle cx=\"60\" cy=\"94\" r=\"2.5\" fill=\"#6f4a26\"/><circle cx=\"15\" cy=\"82\" r=\"2.5\" fill=\"#6f4a26\"/><path d=\"M50 52V22\" stroke=\"#4d7a2a\" stroke-width=\"5\"/><path d=\"M50 36C36 36 28 28 28 18C40 18 50 24 50 36ZM50 30C62 30 72 22 72 12C60 12 50 18 50 30Z\" fill=\"#6a9a36\"/><path d=\"M50 52V92M50 58C36 64 30 76 22 86M50 62C64 68 72 78 80 86M50 72C42 80 40 88 36 95M50 70C58 80 60 86 66 94\" stroke=\"#fff3d6\" stroke-width=\"4\" fill=\"none\" stroke-linecap=\"round\"/></svg>"],
    [/estres/, "<svg viewBox=\"0 0 100 100\" class=\"ilus\" role=\"img\" aria-label=\"Dibujo: Estrés de la planta\"><rect width=\"100\" height=\"100\" rx=\"18\" fill=\"#f1f5ec\"/><circle cx=\"76\" cy=\"24\" r=\"13\" fill=\"#f59e1b\"/><path d=\"M76 3v5M97 24h-5M91 9l-4 4M61 9l4 4\" stroke=\"#f59e1b\" stroke-width=\"4\"/><path d=\"M45 92V45C45 34 36 30 26 40\" stroke=\"#8a8a2a\" stroke-width=\"6\" fill=\"none\" stroke-linecap=\"round\"/><path d=\"M26 40C14 44 10 58 14 70C26 64 30 52 26 40ZM45 62C58 56 70 64 70 80C58 80 48 74 45 62Z\" fill=\"#c9b23a\"/><path d=\"M15 93h60\" stroke=\"#9a6a3c\" stroke-width=\"7\"/></svg>"],
    [/cadmio/, "<svg viewBox=\"0 0 100 100\" class=\"ilus\" role=\"img\" aria-label=\"Dibujo: Cadmio en el suelo y la almendra\"><rect width=\"100\" height=\"100\" rx=\"18\" fill=\"#f1f5ec\"/><rect y=\"52\" width=\"100\" height=\"48\" fill=\"#9a6a3c\"/><ellipse cx=\"50\" cy=\"30\" rx=\"17\" ry=\"25\" fill=\"#c46a2a\" stroke=\"#6f3a14\" stroke-width=\"3\"/><path d=\"M50 7V53M39 12C34 26 34 36 39 48M61 12C66 26 66 36 61 48\" stroke=\"#6f3a14\" stroke-width=\"2.5\" fill=\"none\"/><rect x=\"20\" y=\"62\" width=\"60\" height=\"28\" rx=\"9\" fill=\"#fff\" stroke=\"#5a2a7a\" stroke-width=\"3\"/><text x=\"50\" y=\"82\" font-family=\"Arial\" font-weight=\"bold\" font-size=\"20\" fill=\"#5a2a7a\" text-anchor=\"middle\">Cd</text></svg>"],
    [/boro/, "<svg viewBox=\"0 0 100 100\" class=\"ilus\" role=\"img\" aria-label=\"Dibujo: Deficiencia de boro y zinc\"><rect width=\"100\" height=\"100\" rx=\"18\" fill=\"#f1f5ec\"/><path d=\"M50 94V44\" stroke=\"#6a4a2a\" stroke-width=\"6\"/><path d=\"M50 60C30 62 14 50 18 34C30 40 24 50 50 60ZM50 50C70 52 88 40 80 22C74 36 80 40 50 50ZM50 46C40 34 42 20 54 10C62 22 46 30 50 46Z\" fill=\"#c2cf4a\" stroke=\"#6b7a2a\" stroke-width=\"2.5\"/></svg>"],
    [/floracion y cuajado/, "<svg viewBox=\"0 0 100 100\" class=\"ilus\" role=\"img\" aria-label=\"Dibujo: Floración y cuajado\"><rect width=\"100\" height=\"100\" rx=\"18\" fill=\"#f1f5ec\"/><g transform=\"translate(33 36) scale(0.9)\"><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(0)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(60)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(120)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(180)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(240)\"/><ellipse cy=\"-19\" rx=\"11\" ry=\"19\" fill=\"#fffdf2\" stroke=\"#b9a44a\" stroke-width=\"2\" transform=\"rotate(300)\"/><circle r=\"10\" fill=\"#f0b81e\"/></g><ellipse cx=\"68\" cy=\"68\" rx=\"14\" ry=\"22\" fill=\"#8fae3a\" stroke=\"#4d6b25\" stroke-width=\"3\" transform=\"rotate(-20 68 68)\"/></svg>"],
    [/acidez|suelo acido/, "<svg viewBox=\"0 0 100 100\" class=\"ilus\" role=\"img\" aria-label=\"Dibujo: Suelo ácido (pH bajo)\"><rect width=\"100\" height=\"100\" rx=\"18\" fill=\"#f1f5ec\"/><rect y=\"52\" width=\"100\" height=\"48\" fill=\"#9a6a3c\"/><circle cx=\"12\" cy=\"62\" r=\"2.5\" fill=\"#6f4a26\"/><circle cx=\"30\" cy=\"90\" r=\"2.5\" fill=\"#6f4a26\"/><circle cx=\"78\" cy=\"64\" r=\"2.5\" fill=\"#6f4a26\"/><circle cx=\"90\" cy=\"86\" r=\"2.5\" fill=\"#6f4a26\"/><circle cx=\"60\" cy=\"94\" r=\"2.5\" fill=\"#6f4a26\"/><circle cx=\"15\" cy=\"82\" r=\"2.5\" fill=\"#6f4a26\"/><path d=\"M50 52V22\" stroke=\"#4d7a2a\" stroke-width=\"5\"/><path d=\"M50 36C36 36 28 28 28 18C40 18 50 24 50 36ZM50 30C62 30 72 22 72 12C60 12 50 18 50 30Z\" fill=\"#6a9a36\"/><rect x=\"20\" y=\"62\" width=\"60\" height=\"28\" rx=\"9\" fill=\"#fff\" stroke=\"#b3261e\" stroke-width=\"3\"/><text x=\"50\" y=\"82\" font-family=\"Arial\" font-weight=\"bold\" font-size=\"20\" fill=\"#b3261e\" text-anchor=\"middle\">pH</text></svg>"],
    [/nitrogeno/, "<svg viewBox=\"0 0 100 100\" class=\"ilus\" role=\"img\" aria-label=\"Dibujo: Deficiencia de nitrógeno\"><rect width=\"100\" height=\"100\" rx=\"18\" fill=\"#f1f5ec\"/><defs><clipPath id=\"nut8\"><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\"/></clipPath></defs><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\" fill=\"#5f9234\"/><g clip-path=\"url(#nut8)\"><path d=\"M50 100L24 40C36 10 64 10 76 40Z\" fill=\"#f2d42e\"/></g><path d=\"M50 10V94\" stroke=\"#4d6b25\" stroke-width=\"3\"/><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\" fill=\"none\" stroke=\"#4d6b25\" stroke-width=\"2.5\"/></svg>"],
    [/fosforo/, "<svg viewBox=\"0 0 100 100\" class=\"ilus\" role=\"img\" aria-label=\"Dibujo: Deficiencia de fósforo\"><rect width=\"100\" height=\"100\" rx=\"18\" fill=\"#f1f5ec\"/><defs><clipPath id=\"nut9\"><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\"/></clipPath></defs><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\" fill=\"#4f7a3a\"/><g clip-path=\"url(#nut9)\"><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\" fill=\"none\" stroke=\"#7b2d7a\" stroke-width=\"24\"/></g><path d=\"M50 10V94\" stroke=\"#4d6b25\" stroke-width=\"3\"/><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\" fill=\"none\" stroke=\"#4d6b25\" stroke-width=\"2.5\"/></svg>"],
    [/potasio/, "<svg viewBox=\"0 0 100 100\" class=\"ilus\" role=\"img\" aria-label=\"Dibujo: Deficiencia de potasio\"><rect width=\"100\" height=\"100\" rx=\"18\" fill=\"#f1f5ec\"/><defs><clipPath id=\"nut10\"><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\"/></clipPath></defs><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\" fill=\"#5f9234\"/><g clip-path=\"url(#nut10)\"><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\" fill=\"none\" stroke=\"#e7c22c\" stroke-width=\"30\"/><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\" fill=\"none\" stroke=\"#8a4a1c\" stroke-width=\"15\"/></g><path d=\"M50 10V94\" stroke=\"#4d6b25\" stroke-width=\"3\"/><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\" fill=\"none\" stroke=\"#4d6b25\" stroke-width=\"2.5\"/></svg>"],
    [/magnesio/, "<svg viewBox=\"0 0 100 100\" class=\"ilus\" role=\"img\" aria-label=\"Dibujo: Deficiencia de magnesio\"><rect width=\"100\" height=\"100\" rx=\"18\" fill=\"#f1f5ec\"/><defs><clipPath id=\"nut11\"><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\"/></clipPath></defs><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\" fill=\"#e9d94a\"/><g clip-path=\"url(#nut11)\"><path d=\"M30 0V100\" stroke=\"#4f8a30\" stroke-width=\"5\"/><path d=\"M40 0V100\" stroke=\"#4f8a30\" stroke-width=\"5\"/><path d=\"M60 0V100\" stroke=\"#4f8a30\" stroke-width=\"5\"/><path d=\"M70 0V100\" stroke=\"#4f8a30\" stroke-width=\"5\"/></g><path d=\"M50 10V94\" stroke=\"#4d6b25\" stroke-width=\"3\"/><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\" fill=\"none\" stroke=\"#4d6b25\" stroke-width=\"2.5\"/></svg>"],
    [/zinc/, "<svg viewBox=\"0 0 100 100\" class=\"ilus\" role=\"img\" aria-label=\"Dibujo: Deficiencia de zinc\"><rect width=\"100\" height=\"100\" rx=\"18\" fill=\"#f1f5ec\"/><defs><clipPath id=\"nut12\"><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\"/></clipPath></defs><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\" fill=\"#5f9234\"/><g clip-path=\"url(#nut12)\"><path d=\"M38 45V100M62 45V100\" stroke=\"#fbf6cf\" stroke-width=\"13\"/></g><path d=\"M50 10V94\" stroke=\"#4d6b25\" stroke-width=\"3\"/><path d=\"M50 6C78 26 84 62 50 94C16 62 22 26 50 6Z\" fill=\"none\" stroke=\"#4d6b25\" stroke-width=\"2.5\"/></svg>"],
  ];
  window.Ilus = {
    para(p) {
      if (p && p.tipo === "nutricion") return (NUTRI.find(([re]) => re.test(sin(p.nombre))) || ["", ""])[1];
      if (!p || !/^(plaga|enfermedad|maleza)$/.test(p.tipo)) return "";
      const nombre = sin(p.nombre), R = rng(p.id || nombre), pr = { cultivo_id: sin(p.cultivo_id), tipo: p.tipo };
      let hit = null;
      for (const [re, fn] of RULES) if (re.test(nombre)) { hit = fn; break; }
      const fn = hit || generica[p.tipo]; if (!fn) return "";
      try { return fn(R, pr).replace('role="img" aria-label=""', `role="img" aria-label="Ilustración referencial: ${String(p.nombre).replace(/[<>"&]/g, "")}"`); } catch (e) { return ""; }
    },
  };
})();
