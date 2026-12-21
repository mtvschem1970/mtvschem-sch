// ตารางแผนงาน (Schedule Plan): วาดลง canvas ใช้ทั้งแสดงบนจอ ไฟล์ PDF และรูปสำหรับแชร์
// แถว: { t: รายละเอียด, note: หมายเหตุตัวแดง, s: ช่องเริ่ม, e: ช่องจบ, ts/te: เวลาเริ่ม/จบ, k: "work"|"travel" }  (s,e นับวันละ 2 ครึ่ง · มีเวลาแล้วใช้เวลาวาดแถบ)
const FONT = "Sarabun, sans-serif";
const COLORS = { work: "#00a64f", travel: "#ffc000" };
const TEAM_COLORS = { A: "#2563eb", B: "#9333ea", C: "#e8590c" };   // งานที่แยกทีมใช้สีประจำทีม (เดินทางยังเป็นสีเหลือง)
const barColor = (r) => (r.k === "travel" ? COLORS.travel : TEAM_COLORS[r.team] || COLORS.work);

function wrap(ctx, text, width) {
  const seg = window.Intl && Intl.Segmenter ? new Intl.Segmenter("th", { granularity: "word" }) : null;
  const lines = [];
  String(text || "").split("\n").forEach((para) => {
    const words = seg ? [...seg.segment(para)].map((x) => x.segment) : para.split(/(\s+)/);
    let line = "";
    words.forEach((w) => {
      if (line && ctx.measureText(line + w).width > width) { lines.push(line); line = w.trimStart(); }
      else line += w;
      while (ctx.measureText(line).width > width && line.length > 1) {   // คำยาวเกินช่อง ตัดตามตัวอักษร
        let n = line.length - 1;
        while (n > 1 && ctx.measureText(line.slice(0, n)).width > width) n--;
        lines.push(line.slice(0, n)); line = line.slice(n);
      }
    });
    lines.push(line);
  });
  return lines;
}

let logo = null;   // โลโก้บริษัทที่หัวตาราง
export async function loadFonts() {
  if (!logo) {
    const img = new Image();
    img.src = "icons/vschem-logo.png";
    try { await img.decode(); logo = img; } catch { /* ไม่มีรูปก็ใช้ตัวอักษรแทน */ }
  }
  try { await Promise.all([document.fonts.load("16px Sarabun", "ก"), document.fonts.load("bold 16px Sarabun", "ก")]); } catch { /* ใช้ฟอนต์สำรอง */ }
}

// opt: { title, customer, rows, days, dates: ["1 ก.พ.", ...] }
export function drawSchedule({ title, customer, rows, days, dates, legend = [], note = "" }) {
  const W_NO = 52, W_TASK = 360, W_DATE = 86, W_DAY = 70, PAD = 24;
  const left = W_NO + W_TASK + W_DATE * 2;
  const width = Math.max(left + W_DAY * days, 900) + PAD * 2;
  const dayW = days ? (width - PAD * 2 - left) / days : W_DAY;
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  const font = (px, bold) => (ctx.font = `${bold ? "bold " : ""}${px}px ${FONT}`);

  font(15);
  const body = rows.map((r) => {
    const main = wrap(ctx, (r.team ? `[ทีม ${r.team}] ` : "") + r.t, W_TASK - 16).map((s) => [s, "#000"]);
    const note = r.note ? wrap(ctx, r.note, W_TASK - 16).map((s) => [s, "#d40000"]) : [];
    const lines = [...main, ...note];
    return { r, lines, h: Math.max(r.ts || r.te ? 40 : 28, lines.length * 21 + 8) };
  });
  font(22, true);
  const titleLines = wrap(ctx, title, width - PAD * 2);
  font(17);
  const custLines = wrap(ctx, customer, width - PAD * 2);
  const top = PAD + 46 + 36 + titleLines.length * 30 + custLines.length * 24 + 16;
  const headH = 46;
  font(14);
  const keys = legend.flatMap(({ k, text }) => wrap(ctx, text, width - PAD * 2 - 24).map((line, n) => ({ line, color: n ? null : TEAM_COLORS[k] || COLORS.work })));
  const noteLines = note.trim() ? wrap(ctx, `หมายเหตุ : ${note.trim()}`, width - PAD * 2) : [];
  const legendH = (keys.length || noteLines.length ? 10 : 0) + (keys.length + noteLines.length) * 22;
  const height = top + headH + body.reduce((n, b) => n + b.h, 0) + legendH + PAD;

  const scale = Math.min(2, 4096 / width);
  canvas.width = Math.round(width * scale); canvas.height = Math.round(height * scale);
  ctx.scale(scale, scale);
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, width, height);
  ctx.textBaseline = "middle";
  const text = (s, x, y, color = "#000", align = "left") => { ctx.fillStyle = color; ctx.textAlign = align; ctx.fillText(s, x, y); };
  const box = (x, y, w, h, fill) => { if (fill) { ctx.fillStyle = fill; ctx.fillRect(x, y, w, h); } ctx.strokeStyle = "#000"; ctx.lineWidth = 1; ctx.strokeRect(x, y, w, h); };

  let y = PAD + 14;
  if (logo) ctx.drawImage(logo, PAD, PAD, (64 * logo.naturalWidth) / logo.naturalHeight, 64);
  else { font(24, true); text("VS Chem", PAD, y, "#1f3a8a"); }
  y += 48; font(26, true); text("Schedule Plan", width / 2, y, "#000", "center");
  y += 34; font(22, true); titleLines.forEach((l) => { text(l, width / 2, y, "#000", "center"); y += 30; });
  font(17); custLines.forEach((l) => { text(l, width / 2, y, "#000", "center"); y += 24; });

  const xTask = PAD + W_NO, xStart = xTask + W_TASK, xEnd = xStart + W_DATE, xDay = xEnd + W_DATE;
  [[PAD, W_NO, "ลำดับ"], [xTask, W_TASK, "รายละเอียดงาน"], [xStart, W_DATE, "วันที่เริ่ม"], [xEnd, W_DATE, "วันที่จบ"]].forEach(([x, w, s]) => {
    box(x, top, w, headH); font(15, true); text(s, x + w / 2, top + headH / 2, "#000", "center");
  });
  for (let d = 0; d < days; d++) {
    const x = xDay + d * dayW;
    box(x, top, dayW, headH);
    font(14, true); text(`วันที่${d + 1}`, x + dayW / 2, top + 14, "#000", "center");
    font(12); text(dates[d] || "", x + dayW / 2, top + 33, "#444", "center");
  }
  y = top + headH;
  // แถบสียาวตามเวลาจริง: 1 ช่องวัน = ช่วง 08:00–17:00 (ขยายออกถ้ามีเวลาเช้ากว่า/ดึกกว่านั้น) · ไม่ระบุเวลา = เต็มวัน
  const mins = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
  const all = rows.flatMap((r) => [r.ts, r.te]).filter(Boolean).map(mins);
  const lo = Math.min(8 * 60, ...all), hi = Math.max(17 * 60, ...all);
  const at = (t) => (mins(t) - lo) / (hi - lo);
  body.forEach(({ r, lines, h }, i) => {
    box(PAD, y, W_NO, h); box(xTask, y, W_TASK, h); box(xStart, y, W_DATE, h); box(xEnd, y, W_DATE, h);
    font(15); text(String(i + 1), PAD + W_NO - 8, y + h / 2, "#000", "right");
    lines.forEach(([s, color], n) => text(s, xTask + 8, y + h / 2 + (n - (lines.length - 1) / 2) * 21, color));
    font(13);
    [[xStart, r.s, r.ts], [xEnd, r.e, r.te]].forEach(([x, slot, time]) => {
      font(13); text(dates[Math.floor(slot / 2)] || "", x + W_DATE / 2, y + h / 2 - (time ? 8 : 0), "#000", "center");
      if (time) { font(12); text(`${time} น.`, x + W_DATE / 2, y + h / 2 + 9, "#1f3a8a", "center"); }
    });
    const from = Math.floor(r.s / 2) + (r.ts ? at(r.ts) : (r.s % 2) / 2);
    const to = Math.floor(r.e / 2) + (r.te ? at(r.te) : r.e % 2 ? 1 : 0.5);
    ctx.fillStyle = barColor(r);
    const barW = Math.max((to - from) * dayW, 5);
    ctx.fillRect(Math.min(xDay + from * dayW, xDay + days * dayW - barW), y, barW, h);
    for (let d = 0; d < days; d++) box(xDay + d * dayW, y, dayW, h);
    y += h;
  });
  y += 18;
  font(14);
  keys.forEach(({ line, color }) => { if (color) { ctx.fillStyle = color; ctx.fillRect(PAD, y - 7, 14, 14); } text(line, PAD + 22, y); y += 22; });
  noteLines.forEach((line) => { text(line, PAD, y, "#d40000"); y += 22; });
  return canvas;
}

const bytes = (dataUrl) => Uint8Array.from(atob(dataUrl.split(",")[1]), (c) => c.charCodeAt(0));
export const pngBlob = (canvas) => new Blob([bytes(canvas.toDataURL("image/png"))], { type: "image/png" });

// PDF หนึ่งหน้า A4 (แนวนอน/แนวตั้งตามรูปร่างตาราง) ฝังภาพ JPEG — ไม่ต้องใช้ไลบรารี
export function pdfBlob(canvas) {
  const jpg = bytes(canvas.toDataURL("image/jpeg", 0.94));
  const land = canvas.width >= canvas.height, PW = land ? 842 : 595, PH = land ? 595 : 842, M = 18;
  const k = Math.min((PW - M * 2) / canvas.width, (PH - M * 2) / canvas.height);
  const w = canvas.width * k, h = canvas.height * k;
  const content = `q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${((PW - w) / 2).toFixed(2)} ${(PH - M - h).toFixed(2)} cm /Im0 Do Q`;
  const enc = new TextEncoder(), parts = [], offsets = [];
  let size = 0;
  const put = (x) => { const b = typeof x === "string" ? enc.encode(x) : x; parts.push(b); size += b.length; };
  const obj = (n, ...chunks) => { offsets[n] = size; put(`${n} 0 obj\n`); chunks.forEach(put); put("\nendobj\n"); };
  put("%PDF-1.4\n");
  obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
  obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PW} ${PH}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, `<< /Type /XObject /Subtype /Image /Width ${canvas.width} /Height ${canvas.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpg.length} >>\nstream\n`, jpg, "\nendstream");
  obj(5, `<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  const xref = size;
  put(`xref\n0 6\n0000000000 65535 f \n${offsets.slice(1).map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: "application/pdf" });
}