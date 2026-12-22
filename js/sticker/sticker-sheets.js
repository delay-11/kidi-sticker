/* =========================================================
 * UV DTF 스티커 시안 - 여러 장 주문 (용지별 수량 / 같은 시안 · 전체 다른 시안)
 * - stickerState.order: 용지별 수량 + 시안 방식
 * - stickerState.sheets: 실제로 편집하는 시안 목록 (같은 시안이면 1개, 다른 시안이면 장 수만큼)
 * - 지금 편집 중인 시안은 stickerState.paper / objects / fill 에 펼쳐두고,
 *   다른 장으로 바꿀 때 sheets에 되돌려 저장 (편집 / 렌더 코드는 그대로 현재 장 기준)
========================================================= */
stickerState.order = {
  qty: Object.fromEntries(Object.keys(STICKER_PAPERS).map((k) => [k, 0])),
  // 시안 방식은 하나만 고르고, 주문한 모든 상품에 똑같이 적용
  mode: "same",
};
stickerState.sheets = [];
stickerState.sheetIndex = 0;

function isCardPaper(key = stickerState.paper) {
  return !!STICKER_PAPERS[key]?.card;
}

function getGroupPapers(group) {
  return Object.keys(STICKER_PAPERS).filter((key) => STICKER_PAPERS[key].group === group);
}

// 실제 제작 개수 (마그넷 / 포토카드는 1세트 = 4개)
function getPieces(key, qty = stickerState.order.qty) {
  return (Number(qty[key]) || 0) * STICKER_PAPERS[key].pack;
}

function getGroupPieces(group, qty = stickerState.order.qty) {
  return getGroupPapers(group).reduce((sum, key) => sum + getPieces(key, qty), 0);
}

function getTotalQty() {
  return STICKER_GROUPS.reduce((sum, g) => sum + getGroupPieces(g), 0);
}

function getPaperKinds() {
  return Object.keys(STICKER_PAPERS).filter((key) => stickerState.order.qty[key] > 0);
}

function hasCardOrder() {
  return getPaperKinds().some(isCardPaper);
}

// 같은 시안을 여러 장에 쓸 수 있는지 (묶음 안에서 한 종류로만 2장 이상)
function canUseSameDesign(group, qty = stickerState.order.qty) {
  return getGroupPieces(group, qty) > 1 && getGroupPapers(group).filter((key) => qty[key] > 0).length === 1;
}

// 실제 시안 방식 - 1장이거나 용지가 섞여 있으면 장마다 따로
function isSameDesign(group, qty = stickerState.order.qty, mode = stickerState.order.mode) {
  return canUseSameDesign(group, qty) && mode === "same";
}

// 편집할 시안 목록 - 각 시안의 상품과 인쇄 개수 [{ paper, copies }]
function getDesigns() {
  return STICKER_GROUPS.flatMap((group) => {
    const kinds = getGroupPapers(group).filter((key) => getPieces(key) > 0);
    if (isSameDesign(group)) return [{ paper: kinds[0], copies: getPieces(kinds[0]) }];
    return kinds.flatMap((paper) => Array.from({ length: getPieces(paper) }, () => ({ paper, copies: 1 })));
  });
}

// 시안 하나가 몇 장으로 인쇄되는지
function getSheetCopies(index = stickerState.sheetIndex) {
  return getDesigns()[index]?.copies || 1;
}

// 이 수량 / 시안 방식으로 주문할 수 있는지
// - 같은 시안: 수량 제한 없음
// - 스티커 전체 다른 시안(용지 섞임 포함): 최대 STICKER_MAX_SHEETS장
// - 마그넷 / 포토카드 전체 다른 시안: 합쳐서 최대 STICKER_MAX_CARD_DESIGNS개
function isOrderQtyAllowed(qty, mode) {
  let cards = 0;
  for (const group of STICKER_GROUPS) {
    if (isSameDesign(group, qty, mode)) continue;
    const pieces = getGroupPieces(group, qty);
    if (group === "sticker") {
      if (pieces > STICKER_MAX_SHEETS) return false;
    } else cards += pieces;
  }
  return cards <= STICKER_MAX_CARD_DESIGNS;
}

function sheetHasStickers(sheet) {
  return !!sheet?.objects?.length;
}

/* =========================================================
 * 현재 장 <-> sheets
========================================================= */
function commitCurrentSheet() {
  const sheet = stickerState.sheets[stickerState.sheetIndex];
  if (!sheet) return;
  sheet.paper = stickerState.paper;
  sheet.objects = stickerState.objects;
  sheet.fill = stickerState.fill;
}

function loadSheet(index) {
  const sheet = stickerState.sheets[index];
  stickerState.sheetIndex = sheet ? index : 0;
  stickerState.paper = sheet?.paper || "";
  stickerState.objects = sheet?.objects || [];
  stickerState.fill = sheet?.fill || null;
}

// 저장된 다른 장을 잠깐 현재 장처럼 펼쳐서 그릴 때 (동기 함수 안에서만)
function withSheet(sheet, fn) {
  const prev = { paper: stickerState.paper, objects: stickerState.objects, fill: stickerState.fill };
  stickerState.paper = sheet.paper;
  stickerState.objects = sheet.objects;
  stickerState.fill = sheet.fill;
  try {
    return fn();
  } finally {
    Object.assign(stickerState, prev);
  }
}

function getAllSheets() {
  commitCurrentSheet();
  return stickerState.sheets;
}

// 용지가 바뀐 장은 스티커를 용지 중앙 기준으로 같은 상대 위치에 둠
function moveSheetToPaper(sheet, key) {
  const prev = STICKER_PAPERS[sheet.paper];
  const next = STICKER_PAPERS[key];
  if (prev && next && prev.key !== next.key) {
    const dx = (next.w - prev.w) / 2;
    const dy = (next.h - prev.h) / 2;
    sheet.objects = sheet.objects.map((o) => ({ ...o, cx: o.cx + dx, cy: o.cy + dy }));
  }
  sheet.paper = key;
}

/* =========================================================
 * 수량 / 시안 방식이 바뀌면 시안 목록을 다시 맞춤 (planSheets)
 * - 기존 시안은 최대한 이어받고, 늘어난 장은 빈 용지
 * - 같은 시안 → 전체 다른 시안: 지금 시안을 모든 장에 복사해서 시작
========================================================= */
function cloneSheet(sheet, paper = sheet.paper) {
  const copy = { paper: sheet.paper, objects: sheet.objects.map((o) => ({ ...o })), fill: sheet.fill ? { ...sheet.fill } : null };
  moveSheetToPaper(copy, paper);
  return copy;
}

// 새 시안 목록에 기존 시안을 맞춰 넣음 (상품 묶음끼리만 - 스티커 시안이 마그넷으로 넘어가지 않게)
// - 같은 용지끼리 순서대로 이어받음 (A4를 한 장 줄여도 A5 시안은 그대로)
// - 같은 시안 하나만 있던 경우는 용지가 바뀌어도 이어받음
// - 같은 시안 → 전체 다른 시안: 그 시안을 모든 장에 복사해서 시작
// - wasSame: 바꾸기 전에 같은 시안이던 묶음 목록
function planSheets(wasSame) {
  const old = getAllSheets();
  const designs = getDesigns();

  // 수량을 모두 0으로 줄인 동안에는 시안을 그대로 보관 (다른 용지로 바꾸는 중일 수 있음)
  if (!designs.length) return { sheets: old, lost: 0 };

  const sheets = [];
  let lost = 0;
  STICKER_GROUPS.forEach((group) => {
    const inGroup = (item) => STICKER_PAPERS[item.paper]?.group === group;
    const result = planGroupSheets(
      old.filter(inGroup),
      designs.filter(inGroup).map((d) => d.paper),
      wasSame.includes(group) && !isSameDesign(group),
    );
    sheets.push(...result.sheets);
    lost += result.lost;
  });
  return { sheets, lost };
}

function planGroupSheets(old, papers, leftSame) {
  if (leftSame && papers.length && old.length === 1 && sheetHasStickers(old[0])) {
    return { sheets: papers.map((paper, i) => (i ? cloneSheet(old[0], paper) : (moveSheetToPaper(old[0], paper), old[0]))), lost: 0 };
  }

  const pool = old.slice();
  const sheets = papers.map((paper) => {
    const i = pool.findIndex((s) => s.paper === paper);
    return i >= 0 ? pool.splice(i, 1)[0] : null;
  });

  // 용지가 맞는 시안이 없거나 빈 시안인 자리는, 남은 시안 중 스티커가 있는 것을 먼저 이어받음
  // (용지 중앙 기준으로 옮김 - 예: A4 1장 → A5 1장으로 바꿔도 시안 유지)
  papers.forEach((paper, i) => {
    if (sheetHasStickers(sheets[i])) return;
    const j = pool.findIndex(sheetHasStickers);
    if (j >= 0) {
      if (sheets[i]) pool.push(sheets[i]);
      sheets[i] = pool.splice(j, 1)[0];
      moveSheetToPaper(sheets[i], paper);
    } else if (!sheets[i]) {
      sheets[i] = { paper, objects: [], fill: null };
    }
  });

  return { sheets, lost: pool.filter(sheetHasStickers).length };
}

function getSameGroups() {
  return STICKER_GROUPS.filter((g) => isSameDesign(g));
}

// 바꾸면 사라지는 시안 수 (스티커가 있는 시안만) - 지금 order 기준으로 계산만 함
function countSheetsLost(wasSame) {
  const backup = getAllSheets().map((s) => ({ paper: s.paper, objects: s.objects, fill: s.fill }));
  const { lost } = planSheets(wasSame);
  // planSheets가 용지를 옮길 수 있어서 원래대로 되돌림
  stickerState.sheets.forEach((s, i) => Object.assign(s, backup[i]));
  return lost;
}

function rebuildSheets({ wasSame = [] } = {}) {
  const current = stickerState.sheets[stickerState.sheetIndex];
  stickerState.sheets = planSheets(wasSame).sheets;
  const keep = stickerState.sheets.indexOf(current);
  loadSheet(keep >= 0 ? keep : 0);
}

/* =========================================================
 * 표시용 문구
========================================================= */
// 개수 단위 (스티커 = 장, 마그넷 / 포토카드 = 개)
function getPieceUnit(key) {
  return isCardPaper(key) ? "개" : "장";
}

// 같은 묶음 안에서 몇 번째 시안인지 / 묶음의 시안 수
function getSheetOrder(index) {
  const group = STICKER_PAPERS[stickerState.sheets[index]?.paper]?.group;
  const inGroup = (s) => STICKER_PAPERS[s.paper]?.group === group;
  return {
    no: stickerState.sheets.slice(0, index + 1).filter(inGroup).length,
    count: stickerState.sheets.filter(inGroup).length,
  };
}

// 예: "A4 × 3장", "2장 · A4", "마그넷 × 4개", "마그넷 2번"
function getSheetLabel(index) {
  const sheet = stickerState.sheets[index];
  if (!sheet) return "-";
  const { name } = getPaper(sheet.paper);
  const copies = getSheetCopies(index);
  if (copies > 1) return `${name} × ${copies}${getPieceUnit(sheet.paper)}`;
  const { no } = getSheetOrder(index);
  return isCardPaper(sheet.paper) ? `${name} ${no}번` : `${no}장 · ${name}`;
}

// 예: "A4 × 2장, 마그넷 1세트(4개)"
function getQtySummary() {
  return getPaperKinds()
    .map((key) => {
      const { name, pack } = STICKER_PAPERS[key];
      const n = stickerState.order.qty[key];
      return pack > 1 ? `${name} ${n}세트(${getPieces(key)}개)` : `${name} × ${n}장`;
    })
    .join(", ");
}

function getTotalQtyText() {
  return `${getTotalQty()}${hasCardOrder() ? "개" : "장"}`;
}

// 시안이 여러 개로 나뉘는 방식 (예: "전체 다른 시안", "전체 같은 시안")
function getDesignModeText() {
  const groups = STICKER_GROUPS.filter((g) => getGroupPieces(g) > 1);
  if (groups.every((g) => isSameDesign(g))) return "전체 같은 시안";
  if (groups.every((g) => !isSameDesign(g))) return "전체 다른 시안";
  // 스티커 용지만 섞여서 장마다 따로 만드는 경우
  return groups
    .map((g) => `${STICKER_GROUP_NAMES[g]} ${isSameDesign(g) ? "전체 같은 시안" : "전체 다른 시안"}`)
    .join(", ");
}

const STICKER_GROUP_NAMES = Object.fromEntries(
  STICKER_GROUPS.map((g) => [g, g === "sticker" ? "스티커" : STICKER_PAPERS[getGroupPapers(g)[0]].name]),
);
