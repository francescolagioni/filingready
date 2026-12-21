// Free e-filing pre-check for FilingReady.
// Runs only in this browser: the file is read into memory and parsed by a
// local copy of pdf.js. Nothing is sent anywhere.
import * as pdfjsLib from "./pdfjs/pdf.mjs";

const BASE = new URL("./pdfjs/", import.meta.url).href;
pdfjsLib.GlobalWorkerOptions.workerSrc = BASE + "pdf.worker.mjs";

const PAGE_LIMIT = 10;
const SIZE_LIMIT = 50 * 1000 * 1000;
const LETTER = [612, 792];   // points
const TOL = 2;               // points, the same tolerance the app uses
const NEAR = 18;             // points (0.25 in): close to Letter, as scans are
const NAMED = [["A4", 595.28, 841.89], ["Legal", 612, 1008]];

const root = document.getElementById("ck");
const STORE = root.dataset.store;
const input = root.querySelector("input[type=file]");
const drop = root.querySelector(".drop");
const fileLine = root.querySelector(".drop-file");
const result = root.querySelector(".ck-result");
const live = root.querySelector(".ck-live");

function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
// 1 MB = 1,000,000 bytes, the strictest count, as in the app.
function mb(bytes) { const v = bytes / 1e6; return (v < 10 ? v.toFixed(2) : v.toFixed(1)) + " MB"; }
function plural(n, one, many) { return n === 1 ? one : many; }
// [1,2,3,5,7,8] -> "1–3, 5, 7 and 8"
function pagesPhrase(list) {
  const runs = [];
  for (const p of list) { const r = runs[runs.length - 1]; if (r && p === r[1] + 1) r[1] = p; else runs.push([p, p]); }
  const parts = runs.flatMap(([a, b]) => a === b ? [String(a)] : b === a + 1 ? [String(a), String(b)] : [a + "–" + b]);
  return parts.length === 1 ? parts[0] : parts.slice(0, -1).join(", ") + " and " + parts[parts.length - 1];
}
function pagesWord(list) { return (list.length === 1 ? "page " : "pages ") + pagesPhrase(list); }
// As FilingChecker.isNearLetter: within a quarter inch on both sides,
// measured to the hundredth of an inch shown. A4 and Legal are not near.
function isNearLetter(w, h) {
  const s = Math.min(w, h), l = Math.max(w, h);
  const within = (v, t) => Math.round(Math.abs(v - t) / 72 * 100) <= Math.round(NEAR / 72 * 100);
  return within(s, LETTER[0]) && within(l, LETTER[1]);
}
function sizeName(w, h) {
  const s = Math.min(w, h), l = Math.max(w, h);
  const near = (a, b) => Math.abs(s - a) <= TOL && Math.abs(l - b) <= TOL;
  if (near(LETTER[0], LETTER[1])) return "Letter";
  const named = NAMED.find(([, a, b]) => near(a, b));
  const inches = (w / 72).toFixed(2) + " × " + (h / 72).toFixed(2) + " in";
  return named ? named[0] + ", " + inches : inches;
}

function problem(title, text, cls) {
  const d = el("div", cls || "ck-bad");
  d.append(el("p", "ck-bad-h", title), el("p", "ck-bad-p", text));
  return d;
}

function show(file, facts) {
  result.replaceChildren();
  const head = el("p", "ck-file");
  head.append(el("span", "ck-name", file.name), el("span", null, (facts.numPages ? " · " + facts.numPages + plural(facts.numPages, " page", " pages") : "") + " · " + mb(file.size)));
  result.append(head);

  const bad = [], warn = [], fine = [];
  if (facts.locked) {
    bad.push(problem("It needs a password to open.",
      "A password is one of the reasons e-filed documents come back: the portal and the clerk cannot open the file either. Nothing else could be checked here."));
  } else {
    const n = facts.checked;
    if (facts.noText.length) {
      bad.push(problem("No text on " + pagesWord(facts.noText) + ".",
        (facts.noText.length === 1 ? "This page has no text: it is a scan, a picture or a blank page. A search finds nothing on it." : "These pages have no text: each is a scan, a picture or a blank page. A search finds nothing on them.") + " Courts that require searchable text see the same thing." +
        (facts.noText.length === n ? "" : " The other " + plural(n - facts.noText.length, "page has", "pages have") + " text.")));
    } else fine.push(n === 1 ? "the page has text" : (n === 2 ? "both pages have text" : "all " + n + " pages have text"));

    if (facts.offSize.length) {
      const groups = new Map();
      for (const [p, name] of facts.offSize) { if (!groups.has(name)) groups.set(name, []); groups.get(name).push(p); }
      const lines = [...groups].map(([name, ps]) => (ps.length === 1 ? "Page " : "Pages ") + pagesPhrase(ps) + ": " + name + ".");
      bad.push(problem("Not US Letter: " + pagesWord(facts.offSize.map(x => x[0])) + ".",
        lines.join(" ") + " Letter is 8.5 × 11 in, upright or turned sideways."));
    }
    if (facts.near.length) {
      // As the app: one group, with the range of sizes, since scans vary a little from page to page.
      const range = (vals) => { const lo = (Math.min(...vals) / 72).toFixed(2), hi = (Math.max(...vals) / 72).toFixed(2); return lo === hi ? lo : lo + "–" + hi; };
      const shorts = facts.near.map(x => Math.min(x[1], x[2])), longs = facts.near.map(x => Math.max(x[1], x[2]));
      warn.push(problem("Close to US Letter, typical of scans (" + range(shorts) + " × " + range(longs) + " in): " + pagesWord(facts.near.map(x => x[0])) + ".",
        (facts.near.length === 1 ? "This page is" : "These pages are") + " within 0.25 in of US Letter, as scans often are. A court that checks the exact size may still reject " + (facts.near.length === 1 ? "it." : "them."), "ck-bad ck-warn"));
    }
    if (!facts.offSize.length && !facts.near.length) fine.push(n === 1 ? "the page is US Letter" : "every page is US Letter");

    if (facts.encrypted) bad.push(problem("It is encrypted, though it opens without a password.",
      "Some courts reject any encrypted file, for example New York’s NYSCEF."));
    else fine.push("it opens without a password");
  }

  const count = (k, one, many) => k === 1 ? "1 " + one : k + " " + many;
  const heads = [];
  if (bad.length) heads.push(count(bad.length, "problem", "problems"));
  if (warn.length) heads.push(count(warn.length, "warning", "warnings"));
  if (heads.length) result.append(el("p", bad.length ? "ck-k" : "ck-k ck-k-warn", heads.join(", ")), ...bad, ...warn);
  else result.append(el("p", "ck-k ck-k-ok", "No problems found"));
  if (fine.length) { const f = el("p", "ck-fine"); f.append(el("strong", null, "Fine: "), fine.join("; ") + "."); result.append(f); }

  const size = el("p", "ck-size");
  size.append(el("strong", null, "Size: " + mb(file.size) + ". "),
    "Limits vary by court, and some also cap the whole submission. Compare it with your court's limit. Here 1 MB is 1,000,000 bytes, the stricter of the two ways courts count.");
  result.append(size);

  if (facts.numPages > PAGE_LIMIT) result.append(el("p", "ck-note", "Checked the first " + PAGE_LIMIT + " pages of " + facts.numPages + "."));

  const end = el("p", "ck-end");
  const a = el("a", null, bad.length || warn.length
    ? "FilingReady for Mac checks every page against your court’s rules; FilingReady Pro fixes these in one click."
    : "FilingReady for Mac checks every page against your court’s rules."); a.href = STORE;
  end.append(a);
  result.append(end);

  live.textContent = (heads.length ? heads.join(", ") + ": " + [...bad, ...warn].map(b => b.firstChild.textContent).join(" ") : "No problems found.") + " Size " + mb(file.size) + ".";
  result.focus({ preventScroll: true });
}

function refuse(file, msg) {
  result.replaceChildren();
  const head = el("p", "ck-file");
  head.append(el("span", "ck-name", file.name), el("span", null, " · " + mb(file.size)));
  result.append(head, el("p", "ck-refuse", msg));
  live.textContent = msg;
  drop.classList.add("bad");
}

let gen = 0;
async function check(file) {
  const tok = ++gen;
  result.replaceChildren(); drop.classList.remove("bad");
  if (!file) return;
  fileLine.textContent = file.name;
  if (file.size === 0) return refuse(file, "This file is empty: 0 bytes. Save or export the PDF again.");
  if (file.size > SIZE_LIMIT) return refuse(file, "This file is " + mb(file.size) + ", over the 50 MB this browser tool opens, so its pages were not checked. Limits vary by court: compare the size with yours.");
  live.textContent = "Reading…"; fileLine.textContent = file.name + " · reading…";
  const buf = new Uint8Array(await file.arrayBuffer());
  if (tok !== gen) return;
  const head = new TextDecoder("latin1").decode(buf.subarray(0, 1024));
  if (head.indexOf("%PDF-") < 0) { fileLine.textContent = file.name; return refuse(file, "This is not a PDF. Courts take PDF files: export or print it to PDF first."); }
  let task;
  const facts = { numPages: 0, checked: 0, noText: [], offSize: [], near: [], locked: false, encrypted: false };
  try {
    task = pdfjsLib.getDocument({ data: buf, cMapUrl: BASE + "cmaps/", cMapPacked: true,
      standardFontDataUrl: BASE + "standard_fonts/", isEvalSupported: false, disableFontFace: true, useSystemFonts: false });
    const doc = await task.promise;
    facts.numPages = doc.numPages;
    try { const meta = await doc.getMetadata(); facts.encrypted = !!(meta && meta.info && meta.info.EncryptFilterName); } catch (e) {}
    const n = Math.min(doc.numPages, PAGE_LIMIT);
    for (let p = 1; p <= n; p++) {
      const page = await doc.getPage(p);
      const [x0, y0, x1, y1] = page.view;
      const w = Math.abs(x1 - x0), h = Math.abs(y1 - y0);
      const name = sizeName(w, h);
      if (name !== "Letter" && isNearLetter(w, h)) facts.near.push([p, w, h]);
      else if (name !== "Letter") {
        // shown as the reader sees it, after the page's own rotation
        const turned = page.rotate % 180 !== 0;
        facts.offSize.push([p, sizeName(turned ? h : w, turned ? w : h)]);
      }
      const tc = await page.getTextContent();
      if (!tc.items.some(it => "str" in it && /\S/.test(it.str))) facts.noText.push(p);
      page.cleanup();
      if (tok !== gen) { task.destroy(); return; }
    }
    facts.checked = n;
    await task.destroy();
  } catch (e) {
    if (task) task.destroy();
    if (tok !== gen) return;
    fileLine.textContent = file.name;
    if (e && e.name === "PasswordException") { facts.locked = true; return show(file, facts); }
    return refuse(file, "This PDF could not be read: it may be damaged or cut short. Courts reject files that do not open, so save or export it again and check the new copy.");
  }
  if (tok !== gen) return;
  fileLine.textContent = file.name;
  show(file, facts);
}

input.addEventListener("change", () => { check(input.files[0]); input.value = ""; });
drop.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
drop.addEventListener("dragleave", () => drop.classList.remove("over"));
drop.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); const f = e.dataTransfer.files[0]; if (f) check(f); });
// keep the browser from opening a PDF dropped just outside the box
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());
root.classList.add("ready");
