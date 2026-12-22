/* =========================================================
 * UV DTF 스티커 시안 - 메일 첨부 생성 / 발송 (Google Apps Script 웹앱)
 * - 회사 메일: 장마다 배치한 용지 그대로의 투명 배경 PNG(크면 WebP) 첨부
 *   여러 장이면 들어가는 만큼 한 메일에 묶음 (보통 1통)
 * - 고객 메일: 첨부 없이 장별 미리보기만 1통
 * - 발송 서버 코드: apps-script/Code.gs
========================================================= */

/* =========================================================
 * 바이너리 / base64 변환
========================================================= */
function bytesToBase64(bytes) {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("캔버스 이미지 생성에 실패했습니다."))),
      type,
      quality,
    );
  });
}

/* =========================================================
 * PNG에 인쇄 해상도(DPI) 정보 기록 (pHYs 청크)
 * - 포토샵 등에서 열었을 때 실제 용지 크기(cm)로 바로 열리도록 함
========================================================= */
const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function withPngDpi(pngBytes, dpi) {
  // PNG 시그니처(8) + IHDR 청크(25) 바로 뒤에 pHYs 청크를 끼워 넣음
  const insertAt = 33;
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21);
  const view = new DataView(chunk.buffer);

  view.setUint32(0, 9);
  chunk.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  view.setUint32(8, ppm);
  view.setUint32(12, ppm);
  chunk[16] = 1; // 단위: 미터
  view.setUint32(17, crc32(chunk.subarray(4, 17)));

  const out = new Uint8Array(pngBytes.length + chunk.length);
  out.set(pngBytes.subarray(0, insertAt), 0);
  out.set(chunk, insertAt);
  out.set(pngBytes.subarray(insertAt), insertAt + chunk.length);
  return out;
}

/* =========================================================
 * 인쇄용 시안 이미지 (투명 배경, 안내선 없음)
 * - 해상도마다 PNG(무손실) → 안 들어가면 같은 해상도로 WebP(투명 유지)
 *   → 그래도 안 들어가면 그때 해상도를 한 단계 낮춤
 * - 수정 이유: 사진 스티커가 많은 장은 300dpi PNG가 10~25MB라, 예전 EmailJS
 *   한도(2MB)에서는 72~100dpi까지 떨어져 전부 뭉개졌음. 지금은 메일 1통에
 *   약 12MB까지 넣을 수 있고, 그래도 넘치는 장은 WebP 95%(육안상 원본과 같음)로 보냄
 * - WebP로 저장할 수 없는 브라우저(아이폰 Safari 등)는 toBlob이 PNG를
 *   돌려주므로 blob.type으로 확인하고, 그때는 PNG만 사용
 * - 큰 캔버스를 못 만드는 브라우저(아이폰 Safari는 약 1,670만 픽셀까지)는
 *   생성/인코딩 실패를 잡아서 다음 해상도로 넘어감 (A3 300dpi → 240dpi)
========================================================= */
let stickerWebpSupported = null;

async function renderSheetImage(maxBytes, target = getAllSheets()[stickerState.sheetIndex]) {
  const paper = getPaper(target.paper);
  let lastError = null;

  for (const dpi of STICKER_EXPORT_DPI_STEPS) {
    const pxPerMm = dpi / 25.4;
    const w = Math.round(paper.w * pxPerMm);
    const h = Math.round(paper.h * pxPerMm);
    if (w * h > STICKER_EXPORT_MAX_PIXELS) continue;

    const canvas = document.createElement("canvas");

    try {
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error(`${w}×${h}px 캔버스를 만들 수 없습니다.`);
      withSheet(target, () => renderStickerSheet(ctx, pxPerMm));

      const pngBlob = await canvasToBlob(canvas, "image/png");
      const pngBase64 = bytesToBase64(withPngDpi(new Uint8Array(await pngBlob.arrayBuffer()), dpi));
      const png = { base64: pngBase64, format: "png", mimeType: "image/png", dpi, w, h };
      if (pngBase64.length <= STICKER_SHEET_PNG_MAX_BASE64) return png;

      // PNG가 크면 같은 해상도의 WebP 95%로 (육안상 원본과 같고 1/5~1/10 크기)
      if (stickerWebpSupported !== false) {
        for (const quality of STICKER_EXPORT_WEBP_QUALITIES) {
          const webpBlob = await canvasToBlob(canvas, "image/webp", quality);
          stickerWebpSupported = webpBlob.type === "image/webp";
          if (!stickerWebpSupported) break;

          const webpBase64 = bytesToBase64(new Uint8Array(await webpBlob.arrayBuffer()));
          if (webpBase64.length <= maxBytes) {
            return { base64: webpBase64, format: "webp", mimeType: "image/webp", dpi, w, h };
          }
        }
      }

      // WebP를 못 만드는 브라우저는 메일 상한까지 PNG 그대로
      if (pngBase64.length <= maxBytes) return png;
    } catch (err) {
      // 이 해상도에서 캔버스를 만들거나 저장하지 못함 - 한 단계 낮춰서 다시 시도
      console.warn(`[시안 이미지 ${dpi}dpi 생성 실패, 해상도를 낮춰 재시도]`, err);
      lastError = err;
    } finally {
      canvas.width = 0;
      canvas.height = 0;
    }
  }

  throw lastError || new Error("시안 이미지 용량이 너무 커서 첨부할 수 없습니다.");
}

/* =========================================================
 * 메일 본문용 미리보기 (JPEG)
 * - 시안 확정 화면 캔버스와 같은 모습 (투명 영역 체크무늬 + 인쇄 안전선)
 * - Apps Script 본문 이미지 상한(1장 150KB) 안으로
========================================================= */
async function renderSheetPreviewDataUrl(target) {
  const view = getViewRect(getPaper(target.paper));

  for (const longSide of [800, 640, 520, 400]) {
    const pxPerMm = longSide / Math.max(view.w, view.h);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(view.w * pxPerMm);
    canvas.height = Math.round(view.h * pxPerMm);
    // JPEG는 투명을 못 담으므로 흰 바탕 (둥근 모서리 바깥이 검게 나오지 않게)
    const previewCtx = canvas.getContext("2d");
    withSheet(target, () => renderStickerSheet(previewCtx, pxPerMm, { checker: true, guides: true }));
    previewCtx.globalCompositeOperation = "destination-over";
    previewCtx.fillStyle = "#ffffff";
    previewCtx.fillRect(0, 0, canvas.width, canvas.height);

    for (const quality of [0.85, 0.75, 0.65]) {
      const dataUrl = canvas.toDataURL("image/jpeg", quality);
      if (dataUrl.length <= STICKER_PREVIEW_MAX_BYTES) return dataUrl;
    }
  }

  return "";
}

/* =========================================================
 * 장 1개의 첨부 파일 + 미리보기 만들기
========================================================= */
// index: 몇 번째 시안인지 / total: 시안 수 (장마다 다른 시안일 때)
async function buildStickerMailData(target, index = 0, total = 1) {
  const orderNo = getOrderNo() || "order";
  const paper = getPaper(target.paper);
  const copies = getSheetCopies(index);

  const sheet = await renderSheetImage(STICKER_MAIL_MAX_BASE64, target);

  const part = `${total > 1 ? `_${index + 1}of${total}` : ""}${copies > 1 ? `_x${copies}` : ""}`;
  const file = {
    // WebP에는 PNG처럼 DPI 정보를 넣을 수 없어 파일명에 dpi를 적어 둠 (인쇄 배율 확인용)
    filename: `${safeFilePart(orderNo)}_UVDTF_${paper.key}${part}_${sheet.dpi}dpi.${sheet.format}`,
    mimeType: sheet.mimeType,
    base64: sheet.base64,
  };

  const previewDataUrl = await renderSheetPreviewDataUrl(target);

  return {
    orderNo,
    paper,
    index,
    total,
    copies,
    stickerCount: target.objects.length,
    sheet,
    file,
    cid: `sheet${index + 1}`,
    previewBase64: previewDataUrl ? previewDataUrl.split(",")[1] : "",
  };
}

// 장 표시 (예: "2/3장 · A4", "A4 × 3장 (모두 같은 시안)", 카드 상품이 있으면 "2/5 · 마그넷 × 4개 (모두 같은 시안)")
function getMailSheetLabel(data) {
  const { name, key } = data.paper;
  const item = data.copies > 1 ? `${name} × ${data.copies}${getPieceUnit(key)} (모두 같은 시안)` : name;
  if (data.total > 1) return `${data.index + 1}/${data.total}${hasCardOrder() ? "" : "장"} · ${item}`;
  return item;
}

// 메일의 용지 칸 (예: "A4 (21.0 × 29.7cm)", "A4 × 2장, A5 × 1장 (장마다 다른 시안)")
function getMailPaperText(sheetData) {
  const first = sheetData[0];
  if (hasCardOrder()) return `${getQtySummary()} - ${getDesignModeText()}`;
  if (first.total > 1) return `${getQtySummary()} (장마다 다른 시안)`;
  if (first.copies > 1) return `${getPaperLabel(first.paper.key)} × ${first.copies}장 (모두 같은 시안)`;
  return getPaperLabel(first.paper.key);
}

/* =========================================================
 * 회사 메일 본문 HTML (회사로만 가므로 사이트에서 만들어 보냄)
 * - 미리보기 이미지는 cid로 참조 (Apps Script가 inlineImages로 붙임)
========================================================= */
function formatMb(base64Length) {
  return `${((base64Length * 3) / 4 / 1024 / 1024).toFixed(1)}MB`;
}

function buildCompanyMailHtml(sheetData, partItems, partIndex, partTotal) {
  const esc = (v) => escapeHtml(String(v ?? "-"));
  const row = (k, v) => `<tr><td style="padding:4px 12px 4px 0;color:#667085;white-space:nowrap;">${k}</td><td style="padding:4px 0;">${esc(v)}</td></tr>`;

  const notice =
    partTotal > 1
      ? `<div style="margin:0 0 14px;padding:12px 14px;border:1px solid #fdcc63;border-radius:12px;background:#fffaeb;font-size:13px;">
          📦 첨부 용량이 커서 이 주문의 시안 메일이 총 <b>${partTotal}통</b>으로 나뉘었습니다. 이 메일은 <b>${partIndex}번째</b>이며, 나머지 메일도 함께 확인해주세요.
        </div>`
      : "";

  const cards = partItems
    .map((d) => {
      const s = d.sheet;
      const image = d.previewBase64
        ? `<img src="cid:${d.cid}" alt="${esc(getMailSheetLabel(d))} 미리보기" style="display:block;width:360px;max-width:100%;height:auto;margin:0 auto 8px;border:1px solid #e5e7eb;border-radius:8px;" />`
        : "";
      return `
        <div style="margin:0 0 14px;padding:14px;border:1px solid #e5e7eb;border-radius:12px;background:#fafafa;text-align:center;">
          <div style="font-weight:bold;margin-bottom:8px;">${esc(getMailSheetLabel(d))} · 스티커 ${esc(d.stickerCount)}개</div>
          ${image}
          <div style="font-size:13px;">${esc(d.file.filename)} (${formatMb(d.file.base64.length)})</div>
          <div style="font-size:12px;color:#667085;">${s.format === "webp" ? "WebP" : "PNG"} · ${esc(getPaperSizeText(d.paper))} · ${esc(s.dpi)}dpi (${esc(s.w)}×${esc(s.h)}px) · 투명 배경</div>
        </div>`;
    })
    .join("");

  return `
    <div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.7;color:#111;">
      <h2 style="margin:0 0 12px;">UV DTF 스티커 시안 접수${partTotal > 1 ? ` (${partIndex}/${partTotal})` : ""}</h2>
      ${notice}
      <table style="border-collapse:collapse;margin-bottom:14px;">
        ${row("주문번호", sheetData[0].orderNo)}
        ${row("주문자", safeTrim(nameEl?.value) || "고객")}
        ${row("이메일", safeTrim(emailEl?.value) || "-")}
        ${row("연락처", safeTrim(phoneEl?.value) || "-")}
        ${row("용지", getMailPaperText(sheetData))}
        ${row("총 수량", getTotalQtyText())}
      </table>
      ${cards}
    </div>
  `;
}

/* =========================================================
 * 회사 메일 나누기 - 첨부 합계가 STICKER_MAIL_MAX_BASE64를 넘지 않게
 * 장 순서대로 들어가는 만큼 한 메일에 묶음 (화질은 낮추지 않음)
========================================================= */
function groupSheetsIntoParts(sheetData, maxBase64) {
  const parts = [];
  let current = [];
  let weight = 0;

  for (const d of sheetData) {
    const size = d.file.base64.length;
    if (current.length && weight + size > maxBase64) {
      parts.push(current);
      current = [];
      weight = 0;
    }
    current.push(d);
    weight += size;
  }
  if (current.length) parts.push(current);
  return parts;
}

/* =========================================================
 * Apps Script 호출
 * - text/plain으로 보내야 브라우저 사전 요청(CORS preflight) 없이 바로 전송됨
 * - 재시도는 하지 않음: 메일은 이미 나갔는데 응답만 못 받은 경우
 *   다시 보내면 같은 시안 메일이 중복으로 감
========================================================= */
async function sendViaAppsScript(payload) {
  let res;
  try {
    res = await fetch(STICKER_MAIL_URL, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ ...payload, key: STICKER_MAIL_KEY }),
      redirect: "follow",
    });
  } catch (err) {
    throw new Error(`network: ${err?.message || err}`);
  }

  let data = null;
  try {
    data = await res.json();
  } catch {
    // Apps Script가 JSON 대신 오류 페이지를 돌려준 경우
  }

  if (!res.ok || !data?.ok) {
    const err = new Error(data?.error || `HTTP ${res.status}`);
    err.status = data?.error || res.status;
    throw err;
  }
  return data;
}

function getCustomerFields(sheetData) {
  return {
    orderNo: sheetData[0].orderNo,
    customerName: safeTrim(nameEl?.value) || "고객",
    customerEmail: safeTrim(emailEl?.value),
    customerPhone: safeTrim(phoneEl?.value) || "-",
    paperText: getMailPaperText(sheetData),
    totalQty: getTotalQtyText(),
  };
}

function toInlineImages(items) {
  return items
    .filter((d) => d.previewBase64)
    .map((d) => ({ cid: d.cid, mimeType: "image/jpeg", base64: d.previewBase64, label: getMailSheetLabel(d) }));
}

/* =========================================================
 * 발송 실패 문구 (오류 상세 포함)
========================================================= */
function getStickerSubmitFailMessage(err) {
  console.error("[스티커 시안 접수 상세 오류]", err);

  const joined = `${err?.message || ""} ${err?.status || ""}`.toLowerCase();
  const detail = safeTrim(err?.message || "");
  const withDetail = (guide) => (detail && detail !== "[object Object]" ? `${guide} (오류 상세: ${detail.slice(0, 160)})` : guide);

  if (isStickerEmailSystemIssue(err)) {
    return withDetail("사이트 시스템 오류로 시안 접수가 되지 않았습니다. 관리자에게 문의해주세요.");
  }
  if (/network|failed to fetch|timeout|load failed|네트워크/.test(joined)) {
    return withDetail("네트워크 연결 문제로 시안 접수에 실패했습니다. 인터넷 연결을 확인한 뒤 다시 시도해주세요.");
  }
  if (/too_large|too_many|too large|payload|413|용량/.test(joined)) {
    return withDetail("첨부 용량이 너무 커서 접수에 실패했습니다. 관리자에게 문의해주세요.");
  }
  return withDetail("시안 접수 중 오류가 발생했습니다. 잠시 후 다시 시도해주세요.");
}

// 고객이 스스로 해결할 수 없는 문제 (발송 계정 한도 / 설정 오류) - 시스템 오류 팝업으로 안내
function isStickerEmailSystemIssue(err) {
  const joined = `${err?.message || ""} ${err?.status || ""}`.toLowerCase();
  return /invalid_key|rate_limited|daily_quota_exceeded|bad_action|quota|service invoked too many times|http 40[13]|http 5\d\d/.test(joined);
}

/* =========================================================
 * 시안 접수 메일 발송 (회사 + 고객)
 * - 회사: 시안 원본 파일 첨부, 용량이 크면 여러 통으로 나눔
 * - 고객: 첨부 없이 장별 미리보기만 1통 (실패해도 접수는 성공 처리)
 * - 반환: { ok, message, systemIssue, warning } (sticker-app.js에서 사용)
========================================================= */
// onProgress({ percent, text, count }) - 확정 모달 진행 링 갱신용
const STICKER_MAIL_GAP_MS = 800;

async function sendStickerOrderEmails(onProgress = null) {
  const sheets = getAllSheets();
  const total = sheets.length;
  const needsCustomer = EMAIL_RE.test(safeTrim(emailEl?.value));
  const sheetData = [];

  // 1) 장마다 첨부 파일 + 미리보기 만들기 (진행률 0~60%)
  for (let i = 0; i < total; i += 1) {
    onProgress?.({
      percent: (i / total) * 60,
      text: "메일에 첨부할 시안 준비 중",
      count: total > 1 ? `${i + 1} / ${total}` : "",
    });
    try {
      sheetData.push(await buildStickerMailData(sheets[i], i, total));
    } catch (err) {
      const failWhere = total > 1 ? `${i + 1}/${total}장 ` : "";
      return { ok: false, message: `${failWhere}${getStickerSubmitFailMessage(err)}`, systemIssue: false };
    }
  }

  // 2) 회사 메일 (들어가는 만큼 묶어서, 순서대로) (진행률 60~100%)
  const parts = groupSheetsIntoParts(sheetData, STICKER_MAIL_MAX_BASE64);
  const totalSends = parts.length + (needsCustomer ? 1 : 0);
  const fields = getCustomerFields(sheetData);
  let sent = 0;
  const report = () =>
    onProgress?.({
      percent: 60 + (sent / totalSends) * 40,
      text: "메일 보내는 중",
      count: totalSends > 1 ? `${Math.min(sent + 1, totalSends)} / ${totalSends}` : "",
    });

  for (let p = 0; p < parts.length; p += 1) {
    report();
    try {
      await sendViaAppsScript({
        action: "company",
        ...fields,
        html: buildCompanyMailHtml(sheetData, parts[p], p + 1, parts.length),
        files: parts[p].map((d) => d.file),
        inlineImages: toInlineImages(parts[p]),
        part: { index: p + 1, total: parts.length },
      });
    } catch (err) {
      // 앞 메일은 이미 나갔을 수 있으니 몇 번째에서 실패했는지 함께 안내
      const failWhere = parts.length > 1 ? `회사 메일 ${parts.length}통 중 ${p + 1}번째 발송 실패: ` : "";
      return { ok: false, message: `${failWhere}${getStickerSubmitFailMessage(err)}`, systemIssue: isStickerEmailSystemIssue(err) };
    }
    sent += 1;
    if (p < parts.length - 1) await wait(STICKER_MAIL_GAP_MS);
  }

  // 3) 고객 확인 메일 (미리보기만)
  let warning = "";
  if (needsCustomer) {
    report();
    try {
      await wait(STICKER_MAIL_GAP_MS);
      await sendViaAppsScript({
        action: "customer",
        ...fields,
        inlineImages: toInlineImages(sheetData),
      });
    } catch (err) {
      console.error("[고객 메일 발송 실패]", err);
      warning = "시안은 정상 접수되었지만 고객 확인 메일 발송은 실패했습니다.";
    }
    sent += 1;
  }

  return { ok: true, warning };
}
