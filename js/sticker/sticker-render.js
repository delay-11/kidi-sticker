/* =========================================================
 * UV DTF 스티커 시안 - 상태 / 기하 계산 / 렌더링
 * - 모든 좌표와 크기는 mm 단위 (용지 왼쪽 위 = 0,0)
 * - 같은 렌더 함수를 제작 캔버스 / 확인 미리보기 / 메일 첨부에 공용으로 사용
========================================================= */

/* =========================================================
 * 시안 상태
 * - sources: 이미지 원본 (복사/채우기로 여러 개를 배치해도 원본은 1개)
 * - objects: 용지 위에 배치된 스티커 (중심 cx/cy, 크기 w/h, 회전 rot(rad))
========================================================= */
const stickerState = {
  paper: "",
  sources: new Map(),
  objects: [],
  selectedId: null,
  // 드래그로 여러 개 선택했을 때 (2개 이상)
  multiIds: [],
  // 드래그 선택 중인 영역 (mm)
  marquee: null,
  // 끌고 있는 스티커 id (주변 간격 표시용, 드래그 중에만)
  gapFocusIds: null,
  // 자동 배치 설정 - 배치한 뒤에도 크기/여백을 바꾸면 다시 배치하기 위해 보관
  fill: null,
  locked: false,
};

let stickerIdSeq = 0;

function nextStickerId(prefix = "obj") {
  stickerIdSeq += 1;
  return `${prefix}_${Date.now().toString(36)}_${stickerIdSeq}`;
}

/* =========================================================
 * 용지 / 안전선
========================================================= */
function getPaper(key = stickerState.paper) {
  return STICKER_PAPERS[key] || STICKER_PAPERS.A4;
}

function getSafeRect(key = stickerState.paper) {
  const paper = getPaper(key);
  const m = paper.safe;
  return { x: m, y: m, w: paper.w - m * 2, h: paper.h - m * 2 };
}

// 화면에 보여줄 범위 (mm, 인쇄영역 왼쪽 위 = 0,0) - 보통은 용지 그대로, frame이 있으면 상품 전체
function getViewRect(paper = getPaper()) {
  if (!paper.frame) return { x: 0, y: 0, w: paper.w, h: paper.h };
  return { x: 0, y: -paper.frame.top, w: paper.w, h: paper.frame.h };
}

function mmToCmText(mm, digits = 1) {
  return (Math.round((mm / 10) * 10 ** digits) / 10 ** digits).toFixed(digits);
}

function getPaperLabel(key = stickerState.paper) {
  if (!STICKER_PAPERS[key]) return "-";
  const paper = getPaper(key);
  return `${paper.name} (${getPaperSizeText(paper)})`;
}

// 스티커 용지는 cm, 마그넷 / 포토카드는 mm로 표시
function getPaperSizeText(paper) {
  if (paper.frame) return `전체 ${paper.frame.w} × ${paper.frame.h}mm, 인쇄영역 ${paper.w} × ${paper.h}mm`;
  return paper.card ? `${paper.w} × ${paper.h}mm` : `${mmToCmText(paper.w)} × ${mmToCmText(paper.h)}cm`;
}

// 지금 편집 중인 상품의 크기 표시 단위 (mm: 1단위가 몇 mm인지)
function getSizeUnit() {
  return getPaper().card ? { name: "mm", mm: 1 } : { name: "cm", mm: 10 };
}

function mmToUnitText(mm) {
  const text = (mm / getSizeUnit().mm).toFixed(1);
  // mm는 숫자가 길어서 끝의 .0은 뺌 (좁은 모바일 칸에서 잘리지 않게)
  return getPaper().card ? text.replace(/\.0$/, "") : text;
}

/* =========================================================
 * 스티커 기하 계산
========================================================= */
function getObjectCorners(obj) {
  const cos = Math.cos(obj.rot || 0);
  const sin = Math.sin(obj.rot || 0);
  const hw = obj.w / 2;
  const hh = obj.h / 2;

  return [
    [-hw, -hh],
    [hw, -hh],
    [hw, hh],
    [-hw, hh],
  ].map(([x, y]) => ({
    x: obj.cx + x * cos - y * sin,
    y: obj.cy + x * sin + y * cos,
  }));
}

// 점(mm)을 스티커 기준 로컬 좌표(회전 해제)로 변환
function toObjectLocal(obj, x, y) {
  const dx = x - obj.cx;
  const dy = y - obj.cy;
  const cos = Math.cos(-(obj.rot || 0));
  const sin = Math.sin(-(obj.rot || 0));
  return { x: dx * cos - dy * sin, y: dx * sin + dy * cos };
}

function isPointInObject(obj, x, y) {
  const p = toObjectLocal(obj, x, y);
  return Math.abs(p.x) <= obj.w / 2 && Math.abs(p.y) <= obj.h / 2;
}

// 스티커가 인쇄 안전선 안에 완전히 들어있는지 (회전 포함)
function isObjectInsideSafe(obj, key = stickerState.paper) {
  const safe = getSafeRect(key);
  const eps = 0.01;
  return getObjectCorners(obj).every(
    (p) =>
      p.x >= safe.x - eps &&
      p.y >= safe.y - eps &&
      p.x <= safe.x + safe.w + eps &&
      p.y <= safe.y + safe.h + eps,
  );
}

// 마그넷 / 포토카드는 가장자리까지 채우는 상품이라, 완전히 밖으로 나가 안 보이는 것만 찾음
function getOutOfSafeObjects() {
  const paper = getPaper();
  if (paper.card) {
    return stickerState.objects.filter((obj) => {
      const b = getObjectBounds(obj);
      return b.maxX <= 0 || b.maxY <= 0 || b.minX >= paper.w || b.minY >= paper.h;
    });
  }
  return stickerState.objects.filter((obj) => !isObjectInsideSafe(obj));
}

function getObjectBounds(obj) {
  const pts = getObjectCorners(obj);
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  return {
    minX: Math.min(...xs),
    minY: Math.min(...ys),
    maxX: Math.max(...xs),
    maxY: Math.max(...ys),
  };
}

// 회전한 스티커가 안전선 밖으로 나가지 않도록 위치만 안쪽으로 밀어 넣음
function nudgeObjectIntoSafe(obj) {
  const paper = getPaper();
  const safe = paper.card ? { x: 0, y: 0, w: paper.w, h: paper.h } : getSafeRect();
  const b = getObjectBounds(obj);
  const bw = b.maxX - b.minX;
  const bh = b.maxY - b.minY;

  if (bw <= safe.w) {
    if (b.minX < safe.x) obj.cx += safe.x - b.minX;
    else if (b.maxX > safe.x + safe.w) obj.cx -= b.maxX - (safe.x + safe.w);
  }

  if (bh <= safe.h) {
    if (b.minY < safe.y) obj.cy += safe.y - b.minY;
    else if (b.maxY > safe.y + safe.h) obj.cy -= b.maxY - (safe.y + safe.h);
  }
}

/* =========================================================
 * 스티커 사이 간격 (최소 STICKER_MIN_GAP_MM)
 * - 회전까지 반영한 스티커 사각형끼리의 가장 가까운 거리
 * - 겹치면 거리 0
========================================================= */
function closestPointOnSegment(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2)) : 0;
  return { x: a.x + t * dx, y: a.y + t * dy };
}

// 볼록 사각형 두 개가 겹치는지 (분리축 검사)
function polygonsOverlap(a, b) {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i += 1) {
      const p1 = poly[i];
      const p2 = poly[(i + 1) % poly.length];
      const nx = p2.y - p1.y;
      const ny = p1.x - p2.x;
      const project = (pts) => pts.map((p) => p.x * nx + p.y * ny);
      const pa = project(a);
      const pb = project(b);
      if (Math.max(...pa) < Math.min(...pb) || Math.max(...pb) < Math.min(...pa)) return false;
    }
  }
  return true;
}

// 두 스티커 사이 가장 가까운 거리(mm)와 그 두 점
function getObjectGap(objA, objB) {
  const a = getObjectCorners(objA);
  const b = getObjectCorners(objB);

  if (polygonsOverlap(a, b)) {
    const mid = { x: (objA.cx + objB.cx) / 2, y: (objA.cy + objB.cy) / 2 };
    return { dist: 0, p1: mid, p2: mid };
  }

  let best = { dist: Infinity, p1: null, p2: null };
  const check = (pts, poly, flip) => {
    pts.forEach((p) => {
      for (let i = 0; i < poly.length; i += 1) {
        const q = closestPointOnSegment(p, poly[i], poly[(i + 1) % poly.length]);
        const d = Math.hypot(p.x - q.x, p.y - q.y);
        if (d < best.dist) best = flip ? { dist: d, p1: q, p2: p } : { dist: d, p1: p, p2: q };
      }
    });
  };
  check(a, b, false);
  check(b, a, true);

  // 둘 다 똑바로(0/90/180/270도) 놓였고 서로 마주 보면, 거리선을 모서리 대신
  // 마주 보는 구간 가운데에 그림 (모서리의 선택 핸들에 가려지지 않게)
  const straight = (o) => Math.abs(Math.sin(2 * (o.rot || 0))) < 0.01;
  if (straight(objA) && straight(objB) && best.dist > 0) {
    const ba = getObjectBounds(objA);
    const bb = getObjectBounds(objB);
    const overlapY = [Math.max(ba.minY, bb.minY), Math.min(ba.maxY, bb.maxY)];
    const overlapX = [Math.max(ba.minX, bb.minX), Math.min(ba.maxX, bb.maxX)];
    if (overlapY[0] < overlapY[1] && (ba.maxX <= bb.minX || bb.maxX <= ba.minX)) {
      const y = (overlapY[0] + overlapY[1]) / 2;
      const left = ba.maxX <= bb.minX;
      best = { dist: best.dist, p1: { x: left ? ba.maxX : ba.minX, y }, p2: { x: left ? bb.minX : bb.maxX, y } };
    } else if (overlapX[0] < overlapX[1] && (ba.maxY <= bb.minY || bb.maxY <= ba.minY)) {
      const x = (overlapX[0] + overlapX[1]) / 2;
      const top = ba.maxY <= bb.minY;
      best = { dist: best.dist, p1: { x, y: top ? ba.maxY : ba.minY }, p2: { x, y: top ? bb.minY : bb.maxY } };
    }
  }
  return best;
}

// 간격이 기준보다 가까운 스티커 쌍 목록 [{ a, b, dist, p1, p2 }]
// - near: 이 거리(mm)보다 가까운 쌍을 모두 (기본은 최소 간격 위반만)
function getGapPairs(objects = stickerState.objects, near = STICKER_MIN_GAP_MM, onlyIds = null) {
  const eps = 0.05;
  const boxes = objects.map(getObjectBounds);
  const pairs = [];

  for (let i = 0; i < objects.length; i += 1) {
    for (let j = i + 1; j < objects.length; j += 1) {
      if (onlyIds && !onlyIds.has(objects[i].id) && !onlyIds.has(objects[j].id)) continue;
      const bi = boxes[i];
      const bj = boxes[j];
      // 바깥 상자끼리 이미 충분히 멀면 계산 생략
      if (bi.minX - bj.maxX >= near || bj.minX - bi.maxX >= near || bi.minY - bj.maxY >= near || bj.minY - bi.maxY >= near) continue;

      const gap = getObjectGap(objects[i], objects[j]);
      if (gap.dist < near - eps) pairs.push({ a: objects[i], b: objects[j], ...gap });
    }
  }
  return pairs;
}

function getGapViolations(objects = stickerState.objects) {
  // 마그넷 / 포토카드는 그림을 겹쳐서 꾸미므로 간격 제한 없음
  if (getPaper().card) return [];
  return getGapPairs(objects, STICKER_MIN_GAP_MM);
}

function getTooCloseObjectIds(objects = stickerState.objects) {
  const ids = new Set();
  getGapViolations(objects).forEach((v) => {
    ids.add(v.a.id);
    ids.add(v.b.id);
  });
  return ids;
}

/* =========================================================
 * 투명 영역 체크무늬 패턴
========================================================= */
let checkerPatternCanvas = null;

function getCheckerPattern(targetCtx, cell = 8) {
  if (!checkerPatternCanvas || checkerPatternCanvas.width !== cell * 2) {
    checkerPatternCanvas = document.createElement("canvas");
    checkerPatternCanvas.width = cell * 2;
    checkerPatternCanvas.height = cell * 2;
    const c = checkerPatternCanvas.getContext("2d");
    c.fillStyle = "#ffffff";
    c.fillRect(0, 0, cell * 2, cell * 2);
    c.fillStyle = "#e9ecf2";
    c.fillRect(0, 0, cell, cell);
    c.fillRect(cell, cell, cell, cell);
  }
  return targetCtx.createPattern(checkerPatternCanvas, "repeat");
}

/* =========================================================
 * 용지 렌더링
 * - pxPerMm: 1mm당 픽셀 수
 * - opts.checker: 투명 영역 체크무늬 표시 (화면 / 메일 미리보기용)
 * - opts.background: 단색 바탕
 * - opts.guides: 용지 외곽 / 인쇄 안전선 표시
 * - opts.selection: 선택 박스 / 핸들 표시 (제작 화면 전용)
 * - 첨부(인쇄용)는 옵션 없이 호출해서 완전 투명 배경으로 만든다
========================================================= */
function renderStickerSheet(targetCtx, pxPerMm, opts = {}) {
  const paper = getPaper();
  const pw = paper.w * pxPerMm;
  const ph = paper.h * pxPerMm;

  // 화면 / 미리보기에서만 상품 전체를 표시 (첨부 파일은 인쇄영역만)
  const framed = !!(opts.guides && paper.frame);

  targetCtx.save();
  if (framed) {
    const view = getViewRect(paper);
    targetCtx.clearRect(0, 0, view.w * pxPerMm, view.h * pxPerMm);
    targetCtx.translate(-view.x * pxPerMm, -view.y * pxPerMm);
    drawCardFrame(targetCtx, pxPerMm, paper);
    // 인쇄영역 밖으로 넘친 그림은 인쇄되지 않으므로 보이지 않게
    targetCtx.save();
    targetCtx.beginPath();
    targetCtx.rect(0, 0, pw, ph);
    targetCtx.clip();
  }
  targetCtx.clearRect(0, 0, pw, ph);

  if (opts.background) {
    targetCtx.fillStyle = opts.background;
    targetCtx.fillRect(0, 0, pw, ph);
  } else if (opts.checker) {
    targetCtx.fillStyle = getCheckerPattern(targetCtx);
    targetCtx.fillRect(0, 0, pw, ph);
  }

  targetCtx.imageSmoothingEnabled = true;
  targetCtx.imageSmoothingQuality = "high";

  stickerState.objects.forEach((obj) => {
    const src = stickerState.sources.get(obj.sourceId);
    if (!src?.img) return;

    targetCtx.save();
    targetCtx.translate(obj.cx * pxPerMm, obj.cy * pxPerMm);
    targetCtx.rotate(obj.rot || 0);
    targetCtx.drawImage(
      src.img,
      (-obj.w / 2) * pxPerMm,
      (-obj.h / 2) * pxPerMm,
      obj.w * pxPerMm,
      obj.h * pxPerMm,
    );
    targetCtx.restore();
  });

  if (framed) targetCtx.restore();
  if (opts.guides) drawSheetGuides(targetCtx, pxPerMm, opts);
  if (opts.selection) drawSelection(targetCtx, pxPerMm, opts);
  // 간격 표시는 선택 핸들 위에 (거리 숫자가 가려지지 않게)
  if (opts.gaps) drawGapGuides(targetCtx, pxPerMm, opts);

  targetCtx.restore();
}

// 상품에서 인쇄 안 되는 부분 (회색 빗금 + 안내 글씨)
function drawCardFrame(targetCtx, pxPerMm, paper) {
  const view = getViewRect(paper);
  const x = view.x * pxPerMm;
  const y = view.y * pxPerMm;
  const w = view.w * pxPerMm;
  const h = view.h * pxPerMm;

  targetCtx.save();
  targetCtx.beginPath();
  if (typeof targetCtx.roundRect === "function") targetCtx.roundRect(x, y, w, h, 4 * pxPerMm);
  else targetCtx.rect(x, y, w, h);
  targetCtx.clip();
  targetCtx.fillStyle = "#e3e5ea";
  targetCtx.fillRect(x, y, w, h);

  targetCtx.strokeStyle = "#d3d6de";
  targetCtx.lineWidth = 0.5 * pxPerMm;
  targetCtx.beginPath();
  for (let d = -h; d < w; d += 3 * pxPerMm) {
    targetCtx.moveTo(x + d, y + h);
    targetCtx.lineTo(x + d + h, y);
  }
  targetCtx.stroke();

  targetCtx.font = `700 ${3.4 * pxPerMm}px Pretendard, system-ui, sans-serif`;
  targetCtx.textAlign = "center";
  targetCtx.textBaseline = "middle";
  targetCtx.lineJoin = "round";
  targetCtx.lineWidth = 1.2 * pxPerMm;
  targetCtx.strokeStyle = "#e3e5ea";
  targetCtx.fillStyle = "#5b6170";
  const bottomH = view.y + view.h - paper.h;
  [view.y / 2, paper.h + bottomH / 2].forEach((cy) => {
    targetCtx.strokeText("인쇄 안 되는 부분", x + w / 2, cy * pxPerMm);
    targetCtx.fillText("인쇄 안 되는 부분", x + w / 2, cy * pxPerMm);
  });
  targetCtx.restore();
}

function drawSheetGuides(targetCtx, pxPerMm, opts = {}) {
  const paper = getPaper();
  const safe = getSafeRect();
  const lw = opts.lineScale || 1;

  // 안전선 밖으로 나간 스티커는 빨간 외곽선으로 표시
  if (opts.highlightOutOfSafe) {
    targetCtx.save();
    targetCtx.strokeStyle = "rgba(217, 45, 32, 0.9)";
    targetCtx.lineWidth = 2 * lw;
    getOutOfSafeObjects().forEach((obj) => {
      const pts = getObjectCorners(obj);
      targetCtx.beginPath();
      pts.forEach((p, i) => {
        const fn = i ? "lineTo" : "moveTo";
        targetCtx[fn](p.x * pxPerMm, p.y * pxPerMm);
      });
      targetCtx.closePath();
      targetCtx.stroke();
    });
    targetCtx.restore();
  }

  targetCtx.save();
  // 상품보다 인쇄영역이 작으면 인쇄영역을 분홍 선으로 강조
  const edge = paper.frame ? 2 * lw : 1 * lw;
  targetCtx.strokeStyle = paper.frame ? "#ff2d8d" : "#c5cad6";
  targetCtx.lineWidth = edge;
  targetCtx.strokeRect(edge / 2, edge / 2, paper.w * pxPerMm - edge, paper.h * pxPerMm - edge);

  // 마그넷 / 포토카드는 가장자리까지 인쇄하므로 안전선 없음
  if (paper.card) {
    targetCtx.restore();
    return;
  }

  targetCtx.strokeStyle = "#e5484d";
  targetCtx.lineWidth = 1.5 * lw;
  targetCtx.setLineDash([6 * lw, 4 * lw]);
  targetCtx.strokeRect(
    safe.x * pxPerMm,
    safe.y * pxPerMm,
    safe.w * pxPerMm,
    safe.h * pxPerMm,
  );
  targetCtx.setLineDash([]);

  if (opts.guideLabel) {
    // 안전선 위쪽 여백 안에 표시 (스티커와 겹치지 않게, 여백 높이에 맞춰 글자 크기 조절)
    const marginPx = safe.y * pxPerMm;
    const fontPx = Math.max(8 * lw, Math.min(11 * lw, marginPx * 0.8));
    targetCtx.fillStyle = "#e5484d";
    targetCtx.font = `600 ${fontPx}px Pretendard, system-ui, sans-serif`;
    targetCtx.textBaseline = "middle";
    targetCtx.fillText("인쇄 안전선", safe.x * pxPerMm + 4 * lw, marginPx / 2);
  }
  targetCtx.restore();
}

/* =========================================================
 * 간격 표시 (제작 화면 전용)
 * - 최소 간격(1cm)보다 가까운 스티커: 빨간 점선 테두리 + 거리 표시 (항상)
 * - 끌고 있는 스티커(stickerState.gapFocusIds): 주변 2cm 안 스티커까지의 거리를
 *   파란 선으로 표시 (1cm 미만이면 빨간색)
========================================================= */
const GAP_OK_COLOR = "#2563eb";
const GAP_BAD_COLOR = "#d92d20";

function drawGapLabel(targetCtx, x, y, text, color, lw) {
  targetCtx.save();
  targetCtx.font = `700 ${11 * lw}px Pretendard, system-ui, sans-serif`;
  const tw = targetCtx.measureText(text).width;
  const padX = 5 * lw;
  const h = 17 * lw;
  const bx = x - tw / 2 - padX;
  const by = y - h / 2;
  targetCtx.fillStyle = color;
  if (typeof targetCtx.roundRect === "function") {
    targetCtx.beginPath();
    targetCtx.roundRect(bx, by, tw + padX * 2, h, 5 * lw);
    targetCtx.fill();
  } else {
    targetCtx.fillRect(bx, by, tw + padX * 2, h);
  }
  targetCtx.fillStyle = "#ffffff";
  targetCtx.textBaseline = "middle";
  targetCtx.fillText(text, bx + padX, y + 0.5 * lw);
  targetCtx.restore();
}

function drawGapLine(targetCtx, pxPerMm, pair, color, lw) {
  const x1 = pair.p1.x * pxPerMm;
  const y1 = pair.p1.y * pxPerMm;
  const x2 = pair.p2.x * pxPerMm;
  const y2 = pair.p2.y * pxPerMm;

  targetCtx.save();
  targetCtx.strokeStyle = color;
  targetCtx.fillStyle = color;
  targetCtx.lineWidth = 1.5 * lw;
  if (pair.dist > 0) {
    targetCtx.beginPath();
    targetCtx.moveTo(x1, y1);
    targetCtx.lineTo(x2, y2);
    targetCtx.stroke();
    [[x1, y1], [x2, y2]].forEach(([x, y]) => {
      targetCtx.beginPath();
      targetCtx.arc(x, y, 2.5 * lw, 0, Math.PI * 2);
      targetCtx.fill();
    });
  }
  targetCtx.restore();

  const text = pair.dist > 0 ? `${mmToCmText(pair.dist)}cm` : "겹침";
  drawGapLabel(targetCtx, (x1 + x2) / 2, (y1 + y2) / 2, text, color, lw);
}

function drawGapGuides(targetCtx, pxPerMm, opts = {}) {
  if (getPaper().card) return;
  const lw = opts.lineScale || 1;
  const violations = getGapViolations();
  const tooClose = new Set();
  violations.forEach((v) => {
    tooClose.add(v.a);
    tooClose.add(v.b);
  });

  // 너무 가까운 스티커 테두리
  if (tooClose.size) {
    targetCtx.save();
    targetCtx.strokeStyle = GAP_BAD_COLOR;
    targetCtx.lineWidth = 2 * lw;
    targetCtx.setLineDash([5 * lw, 3 * lw]);
    tooClose.forEach((obj) => {
      const pts = getObjectCorners(obj);
      targetCtx.beginPath();
      pts.forEach((p, i) => targetCtx[i ? "lineTo" : "moveTo"](p.x * pxPerMm, p.y * pxPerMm));
      targetCtx.closePath();
      targetCtx.stroke();
    });
    targetCtx.restore();
  }

  // 끌고 있는 스티커 주변 거리 (1cm 이상이면 파란색)
  const focus = stickerState.gapFocusIds;
  if (focus?.size) {
    getGapPairs(stickerState.objects, STICKER_MIN_GAP_MM * 2, focus)
      .filter((pair) => pair.dist >= STICKER_MIN_GAP_MM - 0.05)
      // 같이 끌고 있는 스티커끼리는 간격이 안 바뀌므로 생략
      .filter((pair) => !(focus.has(pair.a.id) && focus.has(pair.b.id)))
      .forEach((pair) => drawGapLine(targetCtx, pxPerMm, pair, GAP_OK_COLOR, lw));
  }

  violations.forEach((pair) => drawGapLine(targetCtx, pxPerMm, pair, GAP_BAD_COLOR, lw));
}

/* =========================================================
 * 선택 박스 / 핸들 (화면 픽셀 기준 크기)
========================================================= */
const SELECTION_HANDLE_PX = 12;
const SELECTION_ROTATE_OFFSET_PX = 28;
const SELECTION_DELETE_PX = 22;

function getSelectedObject() {
  return stickerState.objects.find((obj) => obj.id === stickerState.selectedId) || null;
}

// 선택 핸들 위치 (mm, 스티커 로컬 좌표)
function getHandleLocalPositions(obj, pxPerMm) {
  const hw = obj.w / 2;
  const hh = obj.h / 2;
  const rotOffset = SELECTION_ROTATE_OFFSET_PX / pxPerMm;
  const delOffset = (SELECTION_DELETE_PX * 0.9) / pxPerMm;

  return {
    nw: { x: -hw, y: -hh },
    ne: { x: hw, y: -hh },
    se: { x: hw, y: hh },
    sw: { x: -hw, y: hh },
    rot: { x: 0, y: -hh - rotOffset },
    del: { x: hw + delOffset, y: -hh - delOffset },
  };
}

function drawMultiSelection(targetCtx, pxPerMm, lw = 1) {
  const ids = new Set(stickerState.multiIds);

  targetCtx.save();
  targetCtx.strokeStyle = "#2563eb";
  targetCtx.lineWidth = 1.5 * lw;
  stickerState.objects.forEach((obj) => {
    if (!ids.has(obj.id)) return;
    const pts = getObjectCorners(obj);
    targetCtx.beginPath();
    pts.forEach((p, i) => targetCtx[i ? "lineTo" : "moveTo"](p.x * pxPerMm, p.y * pxPerMm));
    targetCtx.closePath();
    targetCtx.stroke();
  });

  const m = stickerState.marquee;
  if (m) {
    const x = Math.min(m.x1, m.x2) * pxPerMm;
    const y = Math.min(m.y1, m.y2) * pxPerMm;
    const w = Math.abs(m.x2 - m.x1) * pxPerMm;
    const h = Math.abs(m.y2 - m.y1) * pxPerMm;
    targetCtx.fillStyle = "rgba(37, 99, 235, 0.08)";
    targetCtx.fillRect(x, y, w, h);
    targetCtx.setLineDash([4 * lw, 3 * lw]);
    targetCtx.lineWidth = 1 * lw;
    targetCtx.strokeRect(x, y, w, h);
  }
  targetCtx.restore();
}

function drawSelection(targetCtx, pxPerMm, opts = {}) {
  drawMultiSelection(targetCtx, pxPerMm, opts.lineScale || 1);

  const obj = getSelectedObject();
  if (!obj) return;

  const lw = opts.lineScale || 1;
  const handles = getHandleLocalPositions(obj, pxPerMm / lw);
  const s = pxPerMm;

  targetCtx.save();
  targetCtx.translate(obj.cx * s, obj.cy * s);
  targetCtx.rotate(obj.rot || 0);

  targetCtx.strokeStyle = "#2563eb";
  targetCtx.lineWidth = 1.5 * lw;
  targetCtx.strokeRect((-obj.w / 2) * s, (-obj.h / 2) * s, obj.w * s, obj.h * s);

  // 회전 핸들 연결선
  targetCtx.beginPath();
  targetCtx.moveTo(0, (-obj.h / 2) * s);
  targetCtx.lineTo(0, handles.rot.y * s);
  targetCtx.stroke();

  const hs = SELECTION_HANDLE_PX * lw;
  targetCtx.fillStyle = "#ffffff";
  ["nw", "ne", "se", "sw"].forEach((key) => {
    const h = handles[key];
    targetCtx.fillRect(h.x * s - hs / 2, h.y * s - hs / 2, hs, hs);
    targetCtx.strokeRect(h.x * s - hs / 2, h.y * s - hs / 2, hs, hs);
  });

  // 회전 핸들
  targetCtx.beginPath();
  targetCtx.arc(handles.rot.x * s, handles.rot.y * s, hs * 0.65, 0, Math.PI * 2);
  targetCtx.fillStyle = "#2563eb";
  targetCtx.fill();

  // 삭제 핸들
  const dr = (SELECTION_DELETE_PX / 2) * lw;
  const dx = handles.del.x * s;
  const dy = handles.del.y * s;
  targetCtx.beginPath();
  targetCtx.arc(dx, dy, dr, 0, Math.PI * 2);
  targetCtx.fillStyle = "#d92d20";
  targetCtx.fill();
  targetCtx.strokeStyle = "#ffffff";
  targetCtx.lineWidth = 2 * lw;
  const x = dr * 0.42;
  targetCtx.beginPath();
  targetCtx.moveTo(dx - x, dy - x);
  targetCtx.lineTo(dx + x, dy + x);
  targetCtx.moveTo(dx + x, dy - x);
  targetCtx.lineTo(dx - x, dy + x);
  targetCtx.stroke();

  targetCtx.restore();

  // 크기 라벨 (회전과 무관하게 항상 수평으로, 스티커 아래쪽에 표시)
  const b = getObjectBounds(obj);
  const label = `${mmToUnitText(obj.w)} × ${mmToUnitText(obj.h)} ${getSizeUnit().name}`;
  targetCtx.save();
  targetCtx.font = `700 ${12 * lw}px Pretendard, system-ui, sans-serif`;
  const tw = targetCtx.measureText(label).width;
  const padX = 7 * lw;
  const boxH = 20 * lw;
  const paperPxW = getPaper().w * s;
  const paperPxH = getPaper().h * s;
  let lx = ((b.minX + b.maxX) / 2) * s - tw / 2 - padX;
  let ly = b.maxY * s + 8 * lw;
  if (ly + boxH > paperPxH) ly = b.minY * s - boxH - 8 * lw;
  // 위아래 모두 자리가 없으면(꽉 채운 이미지) 아래쪽 안에 표시 - 위쪽 안내 문구와 겹치지 않게
  if (ly < 0) ly = paperPxH;
  lx = clamp(lx, 2 * lw, paperPxW - tw - padX * 2 - 2 * lw);
  ly = clamp(ly, 2 * lw, paperPxH - boxH - 2 * lw);

  targetCtx.fillStyle = "rgba(17, 24, 39, 0.88)";
  if (typeof targetCtx.roundRect === "function") {
    targetCtx.beginPath();
    targetCtx.roundRect(lx, ly, tw + padX * 2, boxH, 6 * lw);
    targetCtx.fill();
  } else {
    targetCtx.fillRect(lx, ly, tw + padX * 2, boxH);
  }
  targetCtx.fillStyle = "#ffffff";
  targetCtx.textBaseline = "middle";
  targetCtx.fillText(label, lx + padX, ly + boxH / 2 + 0.5 * lw);
  targetCtx.restore();
}
