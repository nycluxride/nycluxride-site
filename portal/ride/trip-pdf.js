(() => {
"use strict";

const PAGE = [612, 792];
const MARGIN = 54;
const LABELS = 150;
const LEAD = 1.25;
const FOOT = 8;
const SIZES = [11, 10.5, 10, 9.5, 9, 8.5, 8, 7.5, 7];
const WIN = { 338: 140, 339: 156, 352: 138, 353: 154, 376: 159, 381: 142, 382: 158, 402: 131, 710: 136, 732: 152, 8211: 150, 8212: 151, 8216: 145, 8217: 146, 8218: 130, 8220: 147, 8221: 148, 8222: 132, 8224: 134, 8225: 135, 8226: 149, 8230: 133, 8240: 137, 8249: 139, 8250: 155, 8364: 128, 8482: 153 };
const PLAIN = { "Ł": "L", "ł": "l", "Đ": "D", "đ": "d", "ı": "i", "Ħ": "H", "ħ": "h", "Ŧ": "T", "ŧ": "t", "Ə": "E", "ə": "e", "ʻ": "'", "ʼ": "'" };
const REGULAR = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556,
  556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 0,
  744, 0, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0,
  0, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 0, 500, 667,
  278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556, 584, 333, 737, 333,
  400, 584, 333, 333, 333, 576, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611,
  667, 667, 667, 667, 667, 667, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
  722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
  556, 556, 556, 556, 556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500,
];
const BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611,
  975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778,
  667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556,
  333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611,
  611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 0,
  744, 0, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 0, 611, 0,
  0, 278, 278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 0, 500, 667,
  278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556, 584, 333, 737, 333,
  400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611,
  722, 722, 722, 722, 722, 722, 1000, 722, 667, 667, 667, 667, 278, 278, 278, 278,
  722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611,
  556, 556, 556, 556, 556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278,
  611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556,
];
const STRONG = /(?:^|[-_])(?:key|place|term)\b/;

const clean = (text) => String(text || "").replace(/\u00ad/g, "").replace(/\s+/g, " ").trim();
const code = (ch) => {
  const n = ch.codePointAt(0);
  return (n > 31 && n < 127) || (n > 159 && n < 256) ? n : WIN[n];
};
const codes = (text) => (clean(text).normalize("NFC").match(/\P{M}\p{M}*/gu) || []).map((letter) => {
  const [ch] = letter;
  return code(ch) || code(PLAIN[ch] || [...ch.normalize("NFD")][0]) || 63;
});
const width = (list, bold, size) => (list.reduce((sum, n) => sum + (bold ? BOLD : REGULAR)[n - 32], 0) * size) / 1000;
const num = (n) => String(Math.round(n * 100) / 100);
const literal = (list) => `(${list.map((n) => (n === 40 || n === 41 || n === 92 ? `\\${String.fromCharCode(n)}` : n > 126 ? `\\${n.toString(8)}` : String.fromCharCode(n))).join("")})`;
const classOf = (el) => el.getAttribute("class") || "";

function wrap(list, bold, size, room) {
  const fits = (part) => width(part, bold, size) <= room;
  const words = [[]];
  for (const n of list) {
    if (n === 32) words.push([]);
    else words[words.length - 1].push(n);
  }
  const lines = [];
  let line = [];
  for (const word of words) {
    const joined = line.length ? [...line, 32, ...word] : word;
    if (fits(joined)) {
      line = joined;
      continue;
    }
    if (line.length) lines.push(line);
    line = word;
    while (line.length > 1 && !fits(line)) {
      let cut = line.length - 1;
      while (cut > 1 && !fits(line.slice(0, cut))) cut -= 1;
      lines.push(line.slice(0, cut));
      line = line.slice(cut);
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

function valueLines(dd) {
  const strong = STRONG.test(classOf(dd));
  const out = [];
  let words = "";
  const flush = () => {
    if (words) out.push({ text: words, bold: strong });
    words = "";
  };
  for (const node of dd.childNodes) {
    if (node.nodeType === 1 && node.classList.contains("rd-tag")) continue;
    const text = clean(node.textContent);
    if (!text) continue;
    if (node.nodeType === 1 && getComputedStyle(node).display === "block") {
      flush();
      out.push({ text, bold: strong || STRONG.test(classOf(node)) });
    } else words = words ? `${words} ${text}` : text;
  }
  flush();
  return out;
}

function read(sheet) {
  const head = sheet.querySelector("header");
  const textOf = (el) => clean(el ? el.textContent : "");
  return {
    head: head ? [...head.children].filter((el) => !el.hasAttribute("data-unlocked")).map((el, i) => ({ text: textOf(el), kind: i === 0 ? "kicker" : /^H\d$/.test(el.tagName) ? "title" : "line" })).filter((item) => item.text) : [],
    boxes: [...sheet.querySelectorAll("section:not([data-unlocked])")].map((box) => ({
      title: textOf(box.querySelector("h1, h2, h3, h4")),
      rows: [...box.querySelectorAll("dl > div")].map((row) => ({ label: textOf(row.querySelector("dt")), values: [...row.querySelectorAll("dd")].flatMap(valueLines) })),
    })),
  };
}

function layout(sheet, foot, size) {
  const ops = [];
  const room = PAGE[0] - 2 * MARGIN;
  let y = PAGE[1] - MARGIN;
  const write = (text, { x = MARGIN, at = size, bold = false, gray = 0, wide = room, top = y } = {}) => {
    let down = top;
    for (const line of wrap(codes(text), bold, at, wide)) {
      ops.push({ x, y: down - at, size: at, bold, gray, line });
      down -= at * LEAD;
    }
    return down;
  };
  const rule = (weight, gray) => ops.push({ rule: true, y, weight, gray });
  for (const item of sheet.head) y = write(item.text, item.kind === "kicker" ? { at: size * 0.8, bold: true, gray: 0.35 } : item.kind === "title" ? { at: size * 1.75, bold: true } : { at: size * 0.9 });
  y -= size * 0.4;
  rule(1.5, 0);
  y -= size * 1.1;
  for (const box of sheet.boxes) {
    y = write(box.title, { at: size * 0.95, bold: true });
    y -= size * 0.25;
    rule(0.75, 0.2);
    y -= size * 0.45;
    box.rows.forEach((row, i) => {
      const top = y;
      const left = write(row.label, { at: size * 0.8, bold: true, gray: 0.35, wide: LABELS - 12, top: top - size * 0.2 });
      let right = top;
      for (const value of row.values) right = write(value.text, { x: MARGIN + LABELS, bold: value.bold, wide: room - LABELS, top: right });
      y = Math.min(left, right) - size * 0.3;
      if (i < box.rows.length - 1) {
        rule(0.5, 0.82);
        y -= size * 0.45;
      }
    });
    y -= size * 1.1;
  }
  ops.push({ x: MARGIN, y: MARGIN, size: FOOT, bold: false, gray: 0.35, line: codes(foot) });
  return { ops, fits: y >= MARGIN + FOOT * 2.5 };
}

function fit(sheet, foot) {
  let made = null;
  for (const size of SIZES) {
    made = layout(sheet, foot, size);
    if (made.fits) break;
  }
  return made.ops;
}

const stream = (ops) => ops.map((op) => (op.rule
  ? `${num(op.gray)} G ${num(op.weight)} w ${MARGIN} ${num(op.y)} m ${PAGE[0] - MARGIN} ${num(op.y)} l S`
  : `${num(op.gray)} g BT /F${op.bold ? 2 : 1} ${num(op.size)} Tf ${num(op.x)} ${num(op.y)} Td ${literal(op.line)} Tj ET`)).join("\n");

function file(content, title) {
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE.join(" ")}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    `<< /Title ${literal(codes(title))} >>`,
  ];
  let out = "%PDF-1.4\n";
  const at = [];
  objects.forEach((body, i) => {
    at.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  return `${out}xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
}

window.tripPdf = (sheet, name, foot) => {
  const url = URL.createObjectURL(new Blob([file(stream(fit(read(sheet), foot)), name)], { type: "application/pdf" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${name}.pdf`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
};
})();
