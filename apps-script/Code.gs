/* =========================================================
 * 키디키디 스티커 시안 접수 메일 (Google Apps Script 웹앱)
 * - 사이트에서 시안 파일(base64)을 보내면 회사/고객에게 첨부 메일 발송
 * - EmailJS 2MB 한도 대신 메일 1통당 최대 MAX_TOTAL_BYTES까지 첨부
 *
 * 설치 방법
 *   1) script.google.com → 새 프로젝트 → 이 코드를 전부 붙여넣기
 *   2) 아래 설정값(COMPANY_EMAIL, SECRET_KEY) 확인
 *   3) 위쪽 함수 선택에서 authorize → 실행 → 권한 허용
 *   4) 배포 → 새 배포 → 유형: 웹 앱
 *      실행 사용자: 나 / 액세스 권한: 모든 사용자 → 배포
 *   5) 나온 웹 앱 URL(…/exec)을 사이트 설정에 넣기
 *   ※ 코드를 고친 뒤에는 배포 → 배포 관리 → 수정(연필) → 버전: 새 버전 → 배포
 *     (그냥 저장만 하면 사이트에는 반영되지 않음)
========================================================= */

// ---------- 설정 ----------
const COMPANY_EMAIL = "bbolcat@naver.com";
const SENDER_NAME = "키디키디";
// 사이트 코드에도 같은 값을 넣음 (봇/장난 요청 걸러내기용, 아무 문자열로 바꿔도 됨)
const SECRET_KEY = "kidi-sticker-2026";
// 메일 1통 첨부 합계 상한 (Gmail 한도 25MB, 받는 쪽 네이버 메일 여유 고려)
const MAX_TOTAL_BYTES = 10 * 1024 * 1024;
const MAX_FILES = 20;
// 스팸 방지: 10분 동안 최대 요청 수
const RATE_LIMIT_PER_10MIN = 30;
const ALLOWED_TYPES = ["image/png", "image/webp", "image/jpeg", "application/zip"];

/* ---------- 최초 1회 권한 허용용 (편집기에서 실행) ---------- */
function authorize() {
  Logger.log("오늘 남은 발송 가능 수: " + MailApp.getRemainingDailyQuota());
}

/* ---------- 사이트에서 호출 ---------- */
function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || "{}");

    if (data.key !== SECRET_KEY) return json({ ok: false, error: "invalid_key" });
    if (!checkRateLimit()) return json({ ok: false, error: "rate_limited" });

    const files = buildAttachments(data.files);
    if (!files.ok) return json({ ok: false, error: files.error });

    if (MailApp.getRemainingDailyQuota() < 1) return json({ ok: false, error: "daily_quota_exceeded" });

    const info = {
      orderNo: clean(data.orderNo, 60) || "-",
      customerName: clean(data.customerName, 40) || "고객",
      customerEmail: clean(data.customerEmail, 120),
      customerPhone: clean(data.customerPhone, 40) || "-",
      productType: clean(data.productType, 60) || "스티커",
      paperText: clean(data.paperText, 200) || "-",
      totalQty: clean(data.totalQty, 20) || "-",
      memo: clean(data.memo, 1000),
    };
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(info.customerEmail);
    const preview = parsePreview(data.previewDataUrl);

    // 회사 메일 (실패하면 접수 실패)
    MailApp.sendEmail({
      to: COMPANY_EMAIL,
      replyTo: emailOk ? info.customerEmail : COMPANY_EMAIL,
      name: SENDER_NAME,
      subject: `[시안 접수] ${info.productType} / ${info.customerName} / 주문번호 ${info.orderNo}`,
      htmlBody: buildHtml(info, files.list, preview, "company"),
      body: buildText(info, files.list),
      attachments: files.list.map((f) => f.blob),
      inlineImages: preview ? { preview } : undefined,
    });

    // 고객 확인 메일 (실패해도 접수는 성공 처리)
    let customerSent = false;
    if (emailOk && data.sendCustomer !== false) {
      try {
        MailApp.sendEmail({
          to: info.customerEmail,
          replyTo: COMPANY_EMAIL,
          name: SENDER_NAME,
          subject: `[${SENDER_NAME}] 시안 접수 완료 (주문번호 ${info.orderNo})`,
          htmlBody: buildHtml(info, files.list, preview, "customer"),
          body: buildText(info, files.list),
          attachments: files.list.map((f) => f.blob),
          inlineImages: preview ? { preview } : undefined,
        });
        customerSent = true;
      } catch (err) {
        console.error("고객 메일 실패", err);
      }
    }

    return json({ ok: true, customerSent });
  } catch (err) {
    console.error(err);
    return json({ ok: false, error: String((err && err.message) || err).slice(0, 200) });
  }
}

/* ---------- 도우미 ---------- */
function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function clean(v, max) {
  return String(v == null ? "" : v).replace(/[\r\n]+/g, " ").trim().slice(0, max);
}

function esc(v) {
  return String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

function checkRateLimit() {
  const lock = LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    const cache = CacheService.getScriptCache();
    const count = Number(cache.get("req_count") || 0);
    if (count >= RATE_LIMIT_PER_10MIN) return false;
    cache.put("req_count", String(count + 1), 600);
    return true;
  } finally {
    lock.releaseLock();
  }
}

function buildAttachments(rawFiles) {
  if (!Array.isArray(rawFiles) || !rawFiles.length) return { ok: false, error: "no_files" };
  if (rawFiles.length > MAX_FILES) return { ok: false, error: "too_many_files" };

  let total = 0;
  const list = [];
  for (const f of rawFiles) {
    const type = String(f.mimeType || "");
    if (ALLOWED_TYPES.indexOf(type) === -1) return { ok: false, error: "bad_type" };
    const bytes = Utilities.base64Decode(String(f.base64 || ""));
    total += bytes.length;
    if (total > MAX_TOTAL_BYTES) return { ok: false, error: "too_large" };
    const name = clean(f.filename, 120).replace(/[\\/:*?"<>|]/g, "_") || "design";
    list.push({ name, size: bytes.length, label: clean(f.label, 100), blob: Utilities.newBlob(bytes, type, name) });
  }
  return { ok: true, list };
}

function parsePreview(dataUrl) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ""));
  if (!m || m[1].length > 200000) return null;
  return Utilities.newBlob(Utilities.base64Decode(m[1]), "image/jpeg", "preview.jpg");
}

function buildHtml(info, files, preview, audience) {
  const row = (k, v) => `<tr><td style="padding:4px 12px 4px 0;color:#667085;">${k}</td><td style="padding:4px 0;">${esc(v)}</td></tr>`;
  const fileRows = files
    .map((f) => `<div>${esc(f.name)} (${(f.size / 1024 / 1024).toFixed(2)}MB)${f.label ? " · " + esc(f.label) : ""}</div>`)
    .join("");
  const intro =
    audience === "customer"
      ? `<p>${esc(info.customerName)}님, 시안이 정상 접수되었습니다. 접수된 시안 파일을 첨부해 드립니다.</p>`
      : `<p>새 시안이 접수되었습니다.</p>`;

  return `
    <div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.7;color:#111;">
      ${intro}
      <table style="border-collapse:collapse;">
        ${row("상품", info.productType)}
        ${row("주문번호", info.orderNo)}
        ${row("주문자", info.customerName)}
        ${audience === "company" ? row("이메일", info.customerEmail || "-") + row("연락처", info.customerPhone) : ""}
        ${row("용지", info.paperText)}
        ${row("총 수량", info.totalQty)}
        ${info.memo ? row("메모", info.memo) : ""}
      </table>
      ${preview ? `<div style="margin:16px 0;"><img src="cid:preview" style="max-width:360px;width:100%;border:1px solid #e5e7eb;border-radius:8px;"></div>` : ""}
      <div style="margin-top:12px;"><b>첨부파일</b>${fileRows}</div>
    </div>`;
}

function buildText(info, files) {
  return [
    `상품: ${info.productType}`,
    `주문번호: ${info.orderNo}`,
    `주문자: ${info.customerName}`,
    `용지: ${info.paperText}`,
    `총 수량: ${info.totalQty}`,
    `첨부: ${files.map((f) => f.name).join(", ")}`,
  ].join("\n");
}
