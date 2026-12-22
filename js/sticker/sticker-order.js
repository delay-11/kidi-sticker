/* =========================================================
 * UV DTF 스티커 시안 - 주문정보 / 용지 선택 / 단계 이동
========================================================= */
function byId(id) {
  return document.getElementById(id);
}

/* =========================================================
 * 주문자 정보
========================================================= */
const nameEl = byId("name");
const phoneEl = byId("phone");
const orderEl = byId("orderNo");
const emailEl = byId("email");
const paperOptionsEl = byId("paperOptions");
const paperErrEl = byId("paperErr");

// js/utils.js 공용 함수(setFormNotice / setCanvasNotice / setMsg)가 참조하는 요소
const formNoticeEl = byId("formNotice");
const canvasNoticeEl = null;
const msgEl = null;
const okEl = null;

const formReadyBoxEl = byId("formReadyBox");
const formReadyTitleEl = byId("formReadyTitle");
const formReadyDescEl = byId("formReadyDesc");

/* =========================================================
 * 상단 오더바 / 단계 버튼
========================================================= */
const orderBarNoEl = byId("orderBarNo");
const draftPaperEl = byId("draftPaper");
const btnGoEditorEl = byId("btnGoEditor");
const btnGoEditorBottomEl = byId("btnGoEditorBottom");
const btnBackInfoEl = byId("btnBackInfo");
const btnGoConfirmEl = byId("btnGoConfirm");
const btnBackEditorEl = byId("btnBackEditor");
const btnConfirmEl = byId("btnConfirm");
const stepChipEls = Array.from(document.querySelectorAll("[data-step-chip]"));

let currentStep = "info";

/* =========================================================
 * URL 주문번호 고정 (?order=123)
========================================================= */
function getOrderFromUrl() {
  try {
    const sp = new URLSearchParams(location.search);
    return safeTrim(sp.get("order") || "").replace(/[^0-9]/g, "");
  } catch {
    return "";
  }
}

function getOrderNo() {
  return safeTrim(orderEl?.value);
}

/* =========================================================
 * 용지별 수량 (- / + 버튼) + 시안 방식(같은 시안 / 전체 다른 시안)
========================================================= */
const designModeBoxEl = byId("designModeBox");
const designModeNoteEl = byId("designModeNote");

function renderPaperOptions(containerEl) {
  if (!containerEl) return;

  containerEl.innerHTML = Object.values(STICKER_PAPERS)
    .map(
      (paper) => `
        <div class="stkPaperOption${paper.card ? " is-card" : ""}" data-paper="${paper.key}">
          <span class="stkPaperShape" aria-hidden="true" style="aspect-ratio:${(paper.frame || paper).w} / ${(paper.frame || paper).h};"></span>
          <span class="stkPaperText">
            <b>${paper.name}${paper.pack > 1 ? ` <span class="stkPackBadge">${paper.pack}개 1세트</span>` : ""}</b>
            <small>${getPaperSizeText(paper).replace(", ", "<br />")}</small>
          </span>
          <div class="stkQty">
            <button aria-label="${paper.name} ${paper.card ? "한 세트" : "한 장"} 빼기" class="stkQtyBtn" data-qty-step="-1" type="button">−</button>
            <input aria-label="${paper.name} ${paper.card ? "세트 " : ""}수량" autocomplete="off" class="stkQtyNum" data-qty-input
              enterkeyhint="done" inputmode="numeric" maxlength="5" pattern="[0-9]*" type="text" value="0" />
            <button aria-label="${paper.name} ${paper.card ? "한 세트" : "한 장"} 더하기" class="stkQtyBtn" data-qty-step="1" type="button">+</button>
          </div>
        </div>
      `,
    )
    .join("");
}

// 시안 방식 선택 문구 (스티커만 주문 / 포토마그넷 · 포토카드가 있을 때)
function getDesignModeTexts() {
  if (!hasCardOrder()) {
    return {
      same: ["전체 같은 시안", "시안 1개를 만들어 모든 장에 똑같이 인쇄해요."],
      each: ["전체 다른 시안", "장마다 따로 만들어요. 위쪽 탭으로 장을 바꿔가며 편집해요."],
    };
  }
  return {
    same: [
      "전체 같은 시안",
      getPaperKinds().length > 1 ? "상품마다 시안 1개를 만들어 똑같이 인쇄해요." : "시안 1개를 만들어 모두 똑같이 인쇄해요.",
    ],
    each: ["전체 다른 시안", "1개씩 따로 만들어요. 위쪽 탭으로 바꿔가며 편집해요."],
  };
}

function syncPaperOptions() {
  paperOptionsEl?.querySelectorAll("[data-paper]").forEach((el) => {
    const n = stickerState.order.qty[el.dataset.paper] || 0;
    el.classList.toggle("is-on", n > 0);
    const input = el.querySelector(".stkQtyNum");
    input.value = n;
    input.disabled = stickerState.locked;
    el.querySelector('[data-qty-step="-1"]').disabled = stickerState.locked || n <= 0;
    el.querySelector('[data-qty-step="1"]').disabled = stickerState.locked;
  });

  syncDesignMode();
}

// 같은 상품이 2장(개) 이상이면 시안 방식 선택 표시 (포토마그넷 / 포토카드는 1세트가 4개라 바로 표시)
function syncDesignMode() {
  if (!designModeBoxEl) return;

  const { qty } = stickerState.order;
  const groups = STICKER_GROUPS.filter((g) => getGroupPieces(g) > 1);
  // 용지가 섞이면 전체 다른 시안만 가능, 한도를 넘으면 같은 시안만 가능
  const sameOk = groups.some((g) => canUseSameDesign(g));
  const eachOk = isOrderQtyAllowed(qty, "each");
  const isSame = groups.some((g) => isSameDesign(g));
  const texts = getDesignModeTexts();

  designModeBoxEl.hidden = !groups.length;
  designModeBoxEl.querySelectorAll("input[name=designMode]").forEach((input) => {
    input.checked = input.value === (isSame ? "same" : "each");
    input.disabled = stickerState.locked || !(input.value === "same" ? sameOk : eachOk);
    const label = input.closest(".stkModeOption");
    [label.querySelector("b").textContent, label.querySelector("small").textContent] = texts[input.value];
  });

  const notes = [];
  if (groups.some((g) => !canUseSameDesign(g))) {
    notes.push(
      hasCardOrder()
        ? "스티커는 용지 사이즈가 서로 달라서 장마다 따로 만들어요."
        : "용지 사이즈가 서로 달라서 장마다 따로 만들어요.",
    );
  }
  if (!eachOk) {
    notes.push(
      getGroupPieces("sticker") > STICKER_MAX_SHEETS
        ? `스티커가 ${STICKER_MAX_SHEETS}장을 넘으면 같은 시안으로만 만들 수 있어요.`
        : `포토마그넷과 포토카드를 합쳐 ${STICKER_MAX_CARD_DESIGNS}개를 넘으면 같은 시안으로만 만들 수 있어요.`,
    );
  }
  designModeNoteEl.hidden = !notes.length;
  designModeNoteEl.textContent = notes.join(" ");
}

// 수량 / 시안 방식을 바꾸고 시안 목록을 다시 맞춤 (확인이 필요하면 묻고 진행)
function changeOrderOptions(nextQty, nextMode) {
  if (stickerState.locked) return;

  const prev = { ...stickerState.order };
  const wasSame = getSameGroups();

  stickerState.order.qty = nextQty;
  stickerState.order.mode = nextMode;
  const lost = countSheetsLost(wasSame);
  stickerState.order.qty = prev.qty;
  stickerState.order.mode = prev.mode;

  const run = () => {
    stickerState.order.qty = nextQty;
    stickerState.order.mode = nextMode;
    rebuildSheets({ wasSame });
    onOrderOptionsChanged();
  };

  if (!lost) {
    run();
    return;
  }

  askConfirm(`스티커를 배치한 시안 ${lost}개가 지워집니다. 계속할까요?`, "수량 변경").then((ok) => {
    if (ok) run();
    else syncPaperOptions();
  });
}

function showQtyLimitToast(key) {
  showToast(
    isCardPaper(key)
      ? `전체 다른 시안은 포토마그넷과 포토카드를 합쳐 최대 ${STICKER_MAX_CARD_DESIGNS}개까지예요. '전체 같은 시안'이면 수량 제한 없이 주문할 수 있어요.`
      : `전체 다른 시안(또는 용지 섞임)은 최대 ${STICKER_MAX_SHEETS}장까지예요. 한 종류 용지에 '전체 같은 시안'이면 수량 제한 없이 주문할 수 있어요.`,
    "warn",
    3200,
  );
}

function stepPaperQty(key, step) {
  const qty = { ...stickerState.order.qty };
  const next = Math.max(0, (qty[key] || 0) + step);
  qty[key] = next;
  if (step > 0 && !isOrderQtyAllowed(qty, stickerState.order.mode)) {
    showQtyLimitToast(key);
    return;
  }
  changeOrderOptions(qty, stickerState.order.mode);
}

// 수량 칸에 직접 입력한 값 적용 (안 되는 수량이면 안내 후 원래 값으로)
function setPaperQty(key, value) {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  if (n === (stickerState.order.qty[key] || 0)) {
    syncPaperOptions();
    return;
  }
  const qty = { ...stickerState.order.qty, [key]: n };
  if (!isOrderQtyAllowed(qty, stickerState.order.mode)) {
    // 같은 시안으로 바꾸면 되는 수량이면 바꿔서 적용
    if (isOrderQtyAllowed(qty, "same")) {
      showToast(
        isCardPaper(key)
          ? `다른 시안으로 만들 수 있는 ${STICKER_MAX_CARD_DESIGNS}개를 넘어서 '전체 같은 시안'으로 바꿨어요.`
          : `${STICKER_MAX_SHEETS}장을 넘어서 '전체 같은 시안'으로 바꿨어요.`,
        "info",
        2800,
      );
      changeOrderOptions(qty, "same");
      return;
    }
    showQtyLimitToast(key);
    syncPaperOptions();
    return;
  }
  changeOrderOptions(qty, stickerState.order.mode);
}

// 새로고침 복원용 - 묻지 않고 바로 적용
function applyOrderOptions(qty, mode) {
  const { order } = stickerState;
  Object.keys(order.qty).forEach((key) => {
    order.qty[key] = Math.max(0, Math.floor(Number(qty?.[key]) || 0));
  });
  order.mode = mode === "each" ? "each" : "same";
  // 저장값이 한도를 넘으면 같은 시안으로, 그래도 넘으면 수량 초기화
  if (!isOrderQtyAllowed(order.qty, order.mode)) order.mode = "same";
  if (!isOrderQtyAllowed(order.qty, order.mode)) Object.keys(order.qty).forEach((key) => (order.qty[key] = 0));
  rebuildSheets();
  onOrderOptionsChanged();
}

function onOrderOptionsChanged() {
  setPaperError("");
  syncPaperOptions();
  updateDraftInfo();
  updateFormReadyState();
  onSheetsChanged?.();
  updateStepButtons();
  saveOrderInfo();
}

function setPaperError(message = "") {
  if (!paperErrEl) return;
  paperErrEl.textContent = message;
  paperErrEl.classList.toggle("show", !!message);
  paperOptionsEl?.classList.toggle("isInvalid", !!message);
}

/* =========================================================
 * 필드 에러 표시 (키캡 페이지와 같은 .fieldErr 스타일)
========================================================= */
function ensureFieldErrorBox(inputEl, key) {
  const wrap = inputEl?.parentElement;
  if (!wrap) return null;

  let box = wrap.querySelector(`.fieldErr[data-err="${key}"]`);
  if (box) return box;

  box = document.createElement("div");
  box.className = "fieldErr";
  box.dataset.err = key;
  wrap.appendChild(box);
  return box;
}

const orderFields = {
  name: nameEl,
  phone: phoneEl,
  order: orderEl,
  email: emailEl,
};

const fieldErrBoxes = Object.fromEntries(
  Object.entries(orderFields).map(([key, el]) => [key, ensureFieldErrorBox(el, key)]),
);

function setFieldError(key, message) {
  const box = fieldErrBoxes[key];
  const inputEl = orderFields[key];
  if (!box) return;

  box.textContent = message || "";
  box.classList.toggle("show", !!message);
  inputEl?.classList.toggle("inputInvalid", !!message);
}

/* =========================================================
 * 주문정보 검증
========================================================= */
function validateCustomerInfo(showMessage = false) {
  const name = safeTrim(nameEl?.value);
  const phone = safeTrim(phoneEl?.value);
  const orderNo = getOrderNo();
  const email = safeTrim(emailEl?.value);

  const errors = {
    name: name ? "" : "주문자명을 입력해주세요.",
    phone: PHONE_RE.test(phone) ? "" : "핸드폰 번호 형식이 올바르지 않습니다. (예: 01012345678)",
    order: orderNo ? "" : "주문번호를 입력해주세요.",
    email: EMAIL_RE.test(email) ? "" : "이메일 형식이 올바르지 않습니다.",
  };

  const ok = Object.values(errors).every((v) => !v);

  if (showMessage) {
    Object.entries(errors).forEach(([key, message]) => setFieldError(key, message));
  }

  return ok;
}

function validateOrderInfo(showMessage = false) {
  const customerOk = validateCustomerInfo(showMessage);
  const paperOk = getTotalQty() > 0;

  if (showMessage) {
    setPaperError(paperOk ? "" : "상품과 수량을 선택해주세요.");
    setFormNotice(customerOk && paperOk ? "" : "필수 정보를 입력해주세요.", customerOk && paperOk ? "" : "error");
  }

  return customerOk && paperOk;
}

/* =========================================================
 * 안내 박스 / 오더바 갱신
========================================================= */
function updateFormReadyState() {
  if (!formReadyBoxEl || !formReadyTitleEl || !formReadyDescEl) return;

  const customerOk = validateCustomerInfo(false);
  const paperOk = getTotalQty() > 0;
  const ready = customerOk && paperOk;

  formReadyBoxEl.classList.toggle("is-ready", ready);

  if (!customerOk) {
    formReadyTitleEl.textContent = "주문자 정보 입력이 필요합니다.";
    formReadyDescEl.textContent = "주문자명, 연락처, 주문번호, 이메일을 모두 입력해주세요.";
  } else if (!paperOk) {
    formReadyTitleEl.textContent = "구매하신 상품과 수량을 선택하세요";
    formReadyDescEl.textContent = "";
  } else {
    formReadyTitleEl.textContent = "다음을 눌러 시안을 제작해 주세요";
    formReadyDescEl.textContent = "";
  }
}

function updateDraftInfo() {
  if (orderBarNoEl) orderBarNoEl.textContent = getOrderNo() || "-";
  if (draftPaperEl) {
    draftPaperEl.textContent = getTotalQty() ? `${hasCardOrder() ? "상품" : "용지"} ${getQtySummary()}` : "상품 미선택";
  }
}

/* =========================================================
 * 단계 이동
========================================================= */
function hasAnySticker() {
  return getAllSheets().some(sheetHasStickers);
}

function updateStepButtons() {
  const infoOk = validateOrderInfo(false);
  if (btnGoEditorEl) btnGoEditorEl.disabled = stickerState.locked || !infoOk;
  if (btnGoEditorBottomEl) btnGoEditorBottomEl.disabled = stickerState.locked || !infoOk;
  if (btnGoConfirmEl) {
    btnGoConfirmEl.disabled = stickerState.locked || !hasAnySticker();
    btnGoConfirmEl.textContent = getNextEmptySheet() >= 0 ? "다음 시안" : "다음";
  }
  if (btnBackInfoEl) btnBackInfoEl.textContent = stickerState.sheetIndex > 0 ? "이전 시안" : "이전";
  if (btnConfirmEl) btnConfirmEl.disabled = stickerState.locked || !hasAnySticker() || !infoOk;
}

// 시안 확인 단계로 넘어갈 수 있는지 (스티커 1개 이상 + 전부 안전선 안)
function validateCanConfirm(showMessage = false) {
  if (!validateOrderInfo(showMessage)) {
    if (showMessage) setDesignStep("info");
    return false;
  }

  return getAllSheets().every((_, i) => validateSheet(i, showMessage));
}

// 시안 1개 검사 - 스티커 1개 이상 + 전부 안전선 안 + 간격 (문제가 있는 장으로 바로 이동해서 안내)
function validateSheet(i, showMessage = false) {
  const sheets = getAllSheets();
  const multi = sheets.length > 1;
  const where = multi ? `${isCardPaper(sheets[i].paper) ? getSheetLabel(i) : `${getSheetOrder(i).no}장(${sheets[i].paper})`}에 ` : "";

  if (!sheetHasStickers(sheets[i])) {
    if (showMessage) {
      if (multi) switchSheet(i);
      showToast(`${where}스티커를 1개 이상 배치해주세요.`, "warn");
    }
    return false;
  }

  const outCount = withSheet(sheets[i], () => getOutOfSafeObjects().length);
  if (outCount) {
    if (showMessage) {
      if (multi) switchSheet(i);
      showToast(
        isCardPaper(sheets[i].paper)
          ? `${where}화면 밖으로 완전히 나가서 인쇄되지 않는 그림이 ${outCount}개 있어요. 뒤로가기로 되돌리거나 다시 넣어주세요.`
          : `${where}인쇄 안전선 밖으로 나간 스티커가 ${outCount}개 있어요. 빨간 테두리 스티커를 안쪽으로 옮겨주세요.`,
        "warn",
        3200,
      );
    }
    return false;
  }

  // 스티커끼리 최소 간격(1cm) - 제작상 반드시 필요
  const closeCount = withSheet(sheets[i], () => getGapViolations().length);
  if (closeCount) {
    if (showMessage) {
      if (multi) switchSheet(i);
      showToast(
        `${where}스티커 사이 간격이 ${mmToCmText(STICKER_MIN_GAP_MM)}cm보다 가까운 곳이 ${closeCount}곳 있어요. 빨간 점선 스티커를 ${mmToCmText(STICKER_MIN_GAP_MM)}cm 이상 띄워주세요.`,
        "warn",
        3600,
      );
    }
    return false;
  }

  return true;
}

/* =========================================================
 * 시안이 여러 개일 때 '다음' - 지금 시안을 검사하고 아직 안 만든 시안으로 넘어감
 * - 지금 시안 뒤쪽부터 찾고, 없으면 앞쪽에서 찾음 / 모두 만들었으면 시안 확인 단계로
========================================================= */
function getNextEmptySheet() {
  const sheets = getAllSheets();
  const cur = stickerState.sheetIndex;
  for (let n = 1; n < sheets.length; n += 1) {
    const i = (cur + n) % sheets.length;
    if (!sheetHasStickers(sheets[i])) return i;
  }
  return -1;
}

function goNextSheetOrConfirm() {
  if (stickerState.locked) return;
  const next = getNextEmptySheet();
  if (next < 0) {
    goToStep("confirm");
    return;
  }

  const done = stickerState.sheetIndex;
  if (!validateSheet(done, true)) return;

  switchSheet(next);
  // 새 시안은 이미지 업로드부터 시작
  setToolPanelCollapsed(false);
  setActiveToolTab("toolUpload");
  window.scrollTo({ top: 0, behavior: "smooth" });
  showToast(`${getSheetLabel(done)} 완료! 다음은 ${getSheetLabel(next)}이에요.`, "ok", 2000);
}

// '이전' - 바로 앞 시안으로 (첫 번째 시안이면 주문정보 단계로)
function goPrevSheetOrInfo() {
  const prev = stickerState.sheetIndex - 1;
  if (prev < 0) {
    goToStep("info");
    return;
  }
  switchSheet(prev);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

/* =========================================================
 * 브라우저 뒤로가기 = 이전 단계
 * - 방문 기록을 [주문정보, 시안 제작, 시안 확정] 순서로 쌓아서
 *   뒤로가기를 누르면 사이트를 떠나지 않고 한 단계 앞으로 돌아감 (1단계에서만 사이트를 떠남)
 * - 주소(?order=)는 그대로 유지
========================================================= */
const STEP_ORDER = ["info", "editor", "confirm"];

function syncStepHistory(nextStep) {
  try {
    const cur = history.state?.stickerStep;
    const nextIdx = STEP_ORDER.indexOf(nextStep);

    if (!cur) {
      history.replaceState({ stickerStep: "info" }, "");
      for (let i = 1; i <= nextIdx; i++) history.pushState({ stickerStep: STEP_ORDER[i] }, "");
      return;
    }

    const curIdx = STEP_ORDER.indexOf(cur);
    if (curIdx === nextIdx) return;

    if (nextIdx > curIdx) {
      for (let i = curIdx + 1; i <= nextIdx; i++) history.pushState({ stickerStep: STEP_ORDER[i] }, "");
    } else {
      // 화면의 '이전' 버튼도 방문 기록을 같이 되돌림 (앞으로 가기 기록이 꼬이지 않게)
      history.go(nextIdx - curIdx);
    }
  } catch {
    // 방문 기록을 못 바꾸는 환경이면 화면 단계만 바꿈
  }
}

function onStepPopState(e) {
  const step = e.state?.stickerStep;
  if (!step || step === currentStep) return;
  if (stickerState.locked) return;

  if (step === "info") {
    setDesignStep("info", { fromHistory: true });
    return;
  }
  // 앞으로 가기로 들어왔는데 아직 갈 수 없는 단계면 갈 수 있는 곳까지만
  if (!validateOrderInfo(false)) {
    setDesignStep("info");
    return;
  }
  if (step === "confirm" && !validateCanConfirm(false)) {
    setDesignStep("editor");
    return;
  }
  stickerState.selectedId = null;
  setDesignStep(step, { fromHistory: true });
}

// 새로고침 후 복원이 끝났을 때 방문 기록의 단계를 화면 단계와 맞춤
function reconcileStepHistory() {
  try {
    if (history.state?.stickerStep === currentStep) return;
    if (!history.state?.stickerStep) {
      syncStepHistory(currentStep);
      return;
    }
    history.replaceState({ stickerStep: currentStep }, "");
  } catch {
    // 무시
  }
}

function setDesignStep(step, { fromHistory = false } = {}) {
  const nextStep = ["info", "editor", "confirm"].includes(step) ? step : "info";
  currentStep = nextStep;
  document.body.dataset.step = nextStep;
  saveDraftStep(nextStep);
  if (!fromHistory) syncStepHistory(nextStep);

  stepChipEls.forEach((chip) => {
    chip.classList.toggle("is-active", chip.dataset.stepChip === nextStep);
  });

  window.scrollTo({ top: 0, behavior: "smooth" });

  if (nextStep === "editor") onEditorShown?.();
  if (nextStep === "confirm") renderConfirmStep?.();

  updateStepButtons();
}

function goToStep(step) {
  if (stickerState.locked) return;

  if (step === "info") {
    setDesignStep("info");
    return;
  }

  if (!validateOrderInfo(true)) {
    setDesignStep("info");
    return;
  }

  if (step === "editor") {
    setDesignStep("editor");
    return;
  }

  if (step === "confirm" && validateCanConfirm(true)) {
    stickerState.selectedId = null;
    setDesignStep("confirm");
  }
}

function bindStepEvents() {
  window.addEventListener("popstate", onStepPopState);
  btnGoEditorEl?.addEventListener("click", () => goToStep("editor"));
  btnGoEditorBottomEl?.addEventListener("click", () => goToStep("editor"));
  btnBackInfoEl?.addEventListener("click", goPrevSheetOrInfo);
  btnGoConfirmEl?.addEventListener("click", goNextSheetOrConfirm);
  btnBackEditorEl?.addEventListener("click", () => goToStep("editor"));

  stepChipEls.forEach((chip) => {
    chip.addEventListener("click", () => goToStep(chip.dataset.stepChip));
  });

  bindStickyStepBar();
}

/* =========================================================
 * 이전 / 다음 단계 바 - 상단에 붙었을 때만 배경 표시
 * (평소에는 페이지 배경 그대로 두어 박스가 떠 보이지 않게)
========================================================= */
const stepBarEls = Array.from(document.querySelectorAll(".stepPageHeader"));

function syncStickyStepBar() {
  const scrolled = window.scrollY > 0;
  stepBarEls.forEach((el) => {
    el.classList.toggle("is-stuck", scrolled && el.getBoundingClientRect().top <= 0.5);
  });
}

function bindStickyStepBar() {
  window.addEventListener("scroll", syncStickyStepBar, { passive: true });
  window.addEventListener("resize", syncStickyStepBar);
  syncStickyStepBar();
}

/* =========================================================
 * 이메일 도메인 추천 (@naver.com, @hanmail.net ...)
 * - 아이디만 입력해도 목록이 뜨고, @ 뒤를 일부 입력하면 맞는 도메인만 표시
========================================================= */
const emailSuggestEl = byId("emailSuggest");
let emailSuggestItems = [];
let emailSuggestIndex = -1;

function getEmailSuggestions(value) {
  const v = safeTrim(value);
  const at = v.indexOf("@");
  const local = at < 0 ? v : v.slice(0, at);
  const typed = at < 0 ? "" : v.slice(at + 1).toLowerCase();
  if (!local || /\s/.test(v) || typed.includes("@")) return [];

  return STICKER_EMAIL_DOMAINS.filter((d) => d.startsWith(typed) && d !== typed).map((d) => `${local}@${d}`);
}

function hideEmailSuggest() {
  emailSuggestItems = [];
  emailSuggestIndex = -1;
  if (emailSuggestEl) {
    emailSuggestEl.hidden = true;
    emailSuggestEl.innerHTML = "";
  }
  emailEl?.removeAttribute("aria-activedescendant");
}

function renderEmailSuggest() {
  if (!emailSuggestEl || !emailEl || stickerState.locked) return;

  emailSuggestItems = getEmailSuggestions(emailEl.value);
  emailSuggestIndex = -1;
  if (!emailSuggestItems.length || document.activeElement !== emailEl) {
    hideEmailSuggest();
    return;
  }

  emailSuggestEl.innerHTML = emailSuggestItems
    .map((item, i) => {
      const [local, domain] = item.split("@");
      return `<button class="stkEmailOption" data-index="${i}" id="emailSuggest_${i}" role="option" tabindex="-1" type="button">${escapeHtml(local)}<b>@${escapeHtml(domain)}</b></button>`;
    })
    .join("");
  emailSuggestEl.hidden = false;
}

function highlightEmailSuggest(index) {
  emailSuggestIndex = index;
  emailSuggestEl?.querySelectorAll(".stkEmailOption").forEach((el, i) => {
    el.classList.toggle("is-active", i === index);
    el.setAttribute("aria-selected", String(i === index));
  });
  if (index >= 0) emailEl?.setAttribute("aria-activedescendant", `emailSuggest_${index}`);
}

function applyEmailSuggest(index) {
  const value = emailSuggestItems[index];
  if (!value || !emailEl) return;
  emailEl.value = value;
  hideEmailSuggest();
  emailEl.dispatchEvent(new Event("input", { bubbles: true }));
}

function bindEmailSuggest() {
  if (!emailEl || !emailSuggestEl) return;

  emailEl.addEventListener("input", renderEmailSuggest);
  emailEl.addEventListener("focus", renderEmailSuggest);
  emailEl.addEventListener("blur", hideEmailSuggest);

  emailEl.addEventListener("keydown", (e) => {
    if (emailSuggestEl.hidden) return;
    const n = emailSuggestItems.length;

    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const step = e.key === "ArrowDown" ? 1 : -1;
      highlightEmailSuggest((emailSuggestIndex + step + n) % n);
    } else if (e.key === "Enter" && emailSuggestIndex >= 0) {
      e.preventDefault();
      applyEmailSuggest(emailSuggestIndex);
    } else if (e.key === "Escape") {
      hideEmailSuggest();
    }
  });

  // 목록을 눌러도 입력칸 포커스가 빠지지 않게 (blur로 목록이 먼저 닫히는 것 방지)
  emailSuggestEl.addEventListener("mousedown", (e) => e.preventDefault());
  emailSuggestEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-index]");
    if (btn) applyEmailSuggest(Number(btn.dataset.index));
  });
}

/* =========================================================
 * 입력 이벤트
========================================================= */
function bindOrderEvents() {
  orderEl?.addEventListener("input", () => {
    if (orderEl.readOnly) return;
    orderEl.value = orderEl.value.replace(/[^0-9]/g, "");
  });

  phoneEl?.addEventListener("input", () => {
    phoneEl.value = phoneEl.value.replace(/[^0-9]/g, "").slice(0, 11);
  });

  Object.entries(orderFields).forEach(([key, el]) => {
    el?.addEventListener("input", () => {
      if (stickerState.locked && el !== orderEl) return;
      setFieldError(key, "");
      clearFormNotice();
      updateFormReadyState();
      updateDraftInfo();
      updateStepButtons();
      saveOrderInfo();
    });

    // 입력한 값이 있을 때만 형식 오류를 바로 보여줌 (빈 칸은 다음 버튼에서 안내)
    el?.addEventListener("blur", () => {
      if (el === orderEl && !applyConfirmedLockIfNeeded(true)) offerResumeSavedOrder();
      if (!safeTrim(el.value)) return;

      if (key === "phone" && !PHONE_RE.test(safeTrim(el.value))) {
        setFieldError(key, "핸드폰 번호 형식이 올바르지 않습니다. (예: 01012345678)");
      }
      if (key === "email" && !EMAIL_RE.test(safeTrim(el.value))) {
        setFieldError(key, "이메일 형식이 올바르지 않습니다.");
      }
    });
  });

  paperOptionsEl?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-qty-step]");
    if (!btn || stickerState.locked) return;
    stepPaperQty(btn.closest("[data-paper]").dataset.paper, Number(btn.dataset.qtyStep));
  });

  // 수량 직접 입력 - 숫자만 받고, 칸을 벗어나거나 Enter를 누르면 적용
  paperOptionsEl?.addEventListener("input", (e) => {
    if (!e.target.matches("[data-qty-input]")) return;
    const digits = e.target.value.replace(/\D/g, "").replace(/^0+(?=\d)/, "");
    if (digits !== e.target.value) e.target.value = digits;
  });
  paperOptionsEl?.addEventListener("change", (e) => {
    if (!e.target.matches("[data-qty-input]") || stickerState.locked) return;
    setPaperQty(e.target.closest("[data-paper]").dataset.paper, e.target.value);
  });
  paperOptionsEl?.addEventListener("focusin", (e) => {
    if (e.target.matches("[data-qty-input]")) e.target.select();
  });
  paperOptionsEl?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && e.target.matches("[data-qty-input]")) e.target.blur();
  });

  designModeBoxEl?.addEventListener("change", (e) => {
    if (e.target.name !== "designMode" || stickerState.locked) return;
    changeOrderOptions({ ...stickerState.order.qty }, e.target.value);
  });

  bindEmailSuggest();
}

/* =========================================================
 * 주문정보 임시 저장 - 새로고침해도 입력한 주문정보 / 용지가 유지되도록
 * - sessionStorage라 탭을 닫으면 사라짐 (같은 기기의 다른 손님에게 남지 않게)
 * - 링크로 받은 주문번호(?order=)가 저장된 주문번호와 다르면 복원하지 않음
========================================================= */
const STICKER_ORDER_INFO_KEY = "sticker_order_info";

/* =========================================================
 * 주문번호 기준 저장 (localStorage) - 창을 닫거나 링크를 다시 열어도 이어서 작업
 * - 주문정보와 용지가 모두 입력된 뒤에만 저장 (입력 중인 번호로 다른 주문을 덮어쓰지 않게)
 * - 배치한 스티커 / 이미지는 같은 주문번호로 IndexedDB에 저장 (sticker-draft.js)
 * - 2일이 지나면 정리
========================================================= */
const STICKER_ORDER_SAVE_PREFIX = "sticker_order_save:";

function orderSaveKey(orderNo) {
  return `${STICKER_ORDER_SAVE_PREFIX}${orderNo}`;
}

function readOrderRecord(orderNo) {
  if (!orderNo) return null;
  try {
    const rec = JSON.parse(localStorage.getItem(orderSaveKey(orderNo)) || "null");
    if (!rec || Date.now() - (rec.savedAt || 0) > STICKER_DRAFT_MAX_AGE_MS) return null;
    return rec;
  } catch {
    return null;
  }
}

function saveOrderRecord() {
  const orderNo = getOrderNo();
  if (!orderNo || stickerState.locked || !validateOrderInfo(false)) return;
  try {
    localStorage.setItem(
      orderSaveKey(orderNo),
      JSON.stringify({
        name: nameEl?.value || "",
        phone: phoneEl?.value || "",
        orderNo,
        email: emailEl?.value || "",
        qty: stickerState.order.qty,
        mode: stickerState.order.mode,
        step: currentStep,
        savedAt: Date.now(),
      }),
    );
  } catch {
    // 저장 공간이 없거나 사생활 보호 모드면 무시 (탭 안에서는 계속 유지됨)
  }
}

function cleanupOldOrderRecords() {
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key?.startsWith(STICKER_ORDER_SAVE_PREFIX)) continue;
      if (!readOrderRecord(key.slice(STICKER_ORDER_SAVE_PREFIX.length))) localStorage.removeItem(key);
    }
  } catch {
    // 무시
  }
}

function saveOrderInfo() {
  saveOrderRecord();
  try {
    sessionStorage.setItem(
      STICKER_ORDER_INFO_KEY,
      JSON.stringify({
        name: nameEl?.value || "",
        phone: phoneEl?.value || "",
        orderNo: orderEl?.value || "",
        email: emailEl?.value || "",
        qty: stickerState.order.qty,
        mode: stickerState.order.mode,
      }),
    );
  } catch {
    // 저장 실패(사생활 보호 모드 등)는 무시
  }
}

function restoreOrderInfo(orderFromUrl) {
  let saved = null;
  try {
    saved = JSON.parse(sessionStorage.getItem(STICKER_ORDER_INFO_KEY) || "null");
  } catch {
    saved = null;
  }
  // 이 탭에 저장된 게 없거나 다른 주문이면, 링크의 주문번호로 저장해 둔 작업을 불러옴
  if (orderFromUrl && (!saved || (saved.orderNo && saved.orderNo !== orderFromUrl))) {
    saved = readOrderRecord(orderFromUrl);
    // 보고 있던 단계는 복원 중에 덮어써지기 전에 따로 기억 (sticker-draft.js에서 사용)
    if (saved?.step) pendingResumeStep = saved.step;
  }
  if (!saved) return;
  applySavedOrderInfo(saved, orderFromUrl);
}

function applySavedOrderInfo(saved, orderFromUrl = "") {
  if (nameEl && saved.name) nameEl.value = saved.name;
  if (phoneEl && saved.phone) phoneEl.value = saved.phone;
  if (emailEl && saved.email) emailEl.value = saved.email;
  if (orderEl && !orderFromUrl && saved.orderNo) orderEl.value = String(saved.orderNo);
  // 예전 저장 형식(용지 1개)도 1장으로 복원
  if (saved.qty) applyOrderOptions(saved.qty, saved.mode);
  else if (STICKER_PAPERS[saved.paper]) applyOrderOptions({ [saved.paper]: 1 }, "same");
}

/* =========================================================
 * 주문번호를 직접 입력했을 때 저장된 작업이 있으면 이어서 할지 물어봄
========================================================= */
let resumeOfferedFor = "";

async function offerResumeSavedOrder() {
  const orderNo = getOrderNo();
  if (!orderNo || orderEl?.readOnly || stickerState.locked || resumeOfferedFor === orderNo) return;
  const rec = readOrderRecord(orderNo);
  if (!rec) return;
  // 이 탭에서 이미 시안을 만들고 있으면 묻지 않음
  if (getAllSheets().some(sheetHasStickers)) return;

  resumeOfferedFor = orderNo;
  const ok = await askConfirm("이 주문번호로 작업하던 시안이 있어요.\n이어서 작업할까요?", "이어서 작업");
  if (!ok || getOrderNo() !== orderNo) return;

  applySavedOrderInfo(rec);
  syncPaperOptions();
  updateFormReadyState();
  updateDraftInfo();
  updateStepButtons();
  saveOrderInfo();
  restoreDraft(rec.step);
}

/* =========================================================
 * 접수 완료 주문 잠금 (주문번호 기준, 키캡 시안과 별도 저장)
========================================================= */
function stickerConfirmKey(orderNo) {
  return STICKER_CONFIRM_KEY_PREFIX + safeTrim(orderNo);
}

function isStickerOrderConfirmed(orderNo) {
  if (!safeTrim(orderNo)) return false;
  try {
    return localStorage.getItem(stickerConfirmKey(orderNo)) === "true";
  } catch {
    return false;
  }
}

function markStickerOrderConfirmed(orderNo) {
  if (!safeTrim(orderNo)) return;
  try {
    localStorage.setItem(stickerConfirmKey(orderNo), "true");
  } catch {
    // 저장 실패는 접수 자체에는 영향 없음
  }
}

function setAllLocked(locked) {
  stickerState.locked = !!locked;
  document.body.classList.toggle("isStickerLocked", stickerState.locked);

  document
    .querySelectorAll(".stickerPage input, .stickerPage textarea, .stickerPage .stkEditorCard button, .stkQtyBtn, #btnGoEditor, #btnGoEditorBottom, #btnGoConfirm, #btnConfirm")
    .forEach((el) => {
      // 주문번호 / 장 전환 탭은 잠긴 뒤에도 사용 (다른 주문 확인 / 접수한 시안 보기)
      if (el === orderEl || el.closest("#sheetTabs")) return;
      el.disabled = stickerState.locked;
    });

  syncPaperOptions();
  if (!stickerState.locked) {
    syncEditorControls?.();
    updateStepButtons();
  }
}

let didConfirmedPopup = false;

function applyConfirmedLockIfNeeded(showPopup = false) {
  const locked = isStickerOrderConfirmed(getOrderNo());

  if (!locked) {
    if (stickerState.locked) setAllLocked(false);
    didConfirmedPopup = false;
    return false;
  }

  setAllLocked(true);

  if (showPopup && !didConfirmedPopup) {
    didConfirmedPopup = true;
    openNoticeModal(
      `시안 접수가 완료되었습니다.

이메일을 확인하시면 확정 안내 메일과
접수된 시안을 확인하실 수 있습니다.`,
      "접수 완료 주문",
    );
  }

  return true;
}
