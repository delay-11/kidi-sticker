/* =========================================================
 * 키디키디 스티커 시안 접수 메일 (Google Apps Script 웹앱)
 * - 회사 메일: 시안 원본 파일 첨부 (사이트가 만든 본문 사용)
 * - 고객 메일: 첨부 없이 미리보기만 (본문은 여기서 고정 양식으로 생성)
 * - 코드 수정 후에는 배포 → 배포 관리 → 연필 → 버전: 새 버전 → 배포
 *
 * 이 파일은 실제 배포본의 사본입니다. 여기를 고치면 Apps Script 편집기에도
 * 똑같이 붙여넣고 새 버전으로 다시 배포해야 사이트에 반영됩니다.
========================================================= */

// ---------- 설정 ----------
const COMPANY_EMAIL = "bbolcat@naver.com";
const SENDER_NAME = "키디키디";
const SECRET_KEY = "kidi-sticker-2026"; // 사이트 코드와 같은 값이어야 함
const MAX_TOTAL_BYTES = 18 * 1024 * 1024; // 회사 메일 1통 첨부 합계 (Gmail 25MB 한도 이내)
const MAX_FILES = 30;
const MAX_INLINE_IMAGES = 30;
const MAX_INLINE_BYTES = 150 * 1024; // 미리보기 1장 상한
const RATE_LIMIT_PER_10MIN = 60; // 10분 동안 최대 요청 수 (스팸 방지)
const ALLOWED_FILE_TYPES = ["image/png", "image/webp", "image/jpeg"];

/* ---------- 최초 1회 권한 허용용 (편집기에서 실행) ---------- */
function authorize() {
  Logger.log("오늘 남은 발송 가능 수: " + MailApp.getRemainingDailyQuota());
}

/* ---------- 주소 확인용 (브라우저로 열면 상태 표시) ---------- */
function doGet() {
  return json({ ok: true, service: "kidi-sticker-mail", remainingToday: MailApp.getRemainingDailyQuota() });
}

/* ---------- 사이트에서 호출 ---------- */
function doPost(e) {
  try {
    const data = JSON.parse((e && e.postData && e.postData.contents) || "{}");

    if (data.key !== SECRET_KEY) return json({ ok: false, error: "invalid_key" });
    if (!checkRateLimit()) return json({ ok: false, error: "rate_limited" });
    if (MailApp.getRemainingDailyQuota() < 1) return json({ ok: false, error: "daily_quota_exceeded" });

    const info = readInfo(data);

    if (data.action === "company") return json(sendCompany(data, info));
    if (data.action === "customer") return json(sendCustomer(data, info));
    return json({ ok: false, error: "bad_action" });
  } catch (err) {
    console.error(err);
    return json({ ok: false, error: String((err && err.message) || err).slice(0, 200) });
  }
}

/* ---------- 회사 메일 ---------- */
function sendCompany(data, info) {
  const files = readFiles(data.files);
  if (!files.ok) return files;

  const inline = readInlineImages(data.inlineImages);
  if (!inline.ok) return inline;

  const part = data.part && Number(data.part.total) > 1
    ? ` (${Number(data.part.index)}/${Number(data.part.total)})`
    : "";

  const html = String(data.html || "").slice(0, 200000) || buildFallbackHtml(info, files.list);

  MailApp.sendEmail({
    to: COMPANY_EMAIL,
    replyTo: info.emailOk ? info.customerEmail : COMPANY_EMAIL,
    name: SENDER_NAME,
    subject: `[스티커 시안 접수] ${info.customerName} / 주문번호 ${info.orderNo}${part}`,
    htmlBody: html,
    body: buildText(info, files.list),
    attachments: files.list.map((f) => f.blob),
    inlineImages: inline.map,
  });

  return { ok: true };
}

/* ---------- 고객 확인 메일 (첨부 없음, 고정 양식) ---------- */
function sendCustomer(data, info) {
  if (!info.emailOk) return { ok: false, error: "bad_customer_email" };

  const inline = readInlineImages(data.inlineImages);
  if (!inline.ok) return inline;

  const previews = Object.keys(inline.map)
    .map((cid, i) => {
      const label = clean(inline.labels[cid], 60);
      return `
        <div style="display:inline-block;vertical-align:top;margin:0 8px 12px 0;text-align:center;">
          <img src="cid:${cid}" style="display:block;width:220px;max-width:100%;height:auto;border:1px solid #e5e7eb;border-radius:8px;">
          ${label ? `<div style="font-size:12px;color:#667085;margin-top:4px;">${esc(label)}</div>` : ""}
        </div>`;
    })
    .join("");

  const html = `
    <div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.7;color:#111;">
      <p>${esc(info.customerName)}님, UV DTF 스티커 시안이 정상 접수되었습니다.</p>
      <table style="border-collapse:collapse;margin-bottom:12px;">
        ${row("주문번호", info.orderNo)}
        ${row("용지", info.paperText)}
        ${row("총 수량", info.totalQty)}
      </table>
      ${previews ? `<div style="padding:14px;border:1px solid #e5e7eb;border-radius:12px;background:#fafafa;">${previews}</div>` : ""}
      <p style="color:#667085;font-size:13px;">문의는 이 메일에 답장해주세요.</p>
    </div>`;

  MailApp.sendEmail({
    to: info.customerEmail,
    replyTo: COMPANY_EMAIL,
    name: SENDER_NAME,
    subject: `[${SENDER_NAME}] 스티커 시안 접수 완료 (주문번호 ${info.orderNo})`,
    htmlBody: html,
    body: `${info.customerName}님, 스티커 시안이 정상 접수되었습니다.\n주문번호: ${info.orderNo}\n용지: ${info.paperText}\n총 수량: ${info.totalQty}`,
    inlineImages: inline.map,
  });

  return { ok: true };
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

function row(k, v) {
  return `<tr><td style="padding:4px 12px 4px 0;color:#667085;">${k}</td><td style="padding:4px 0;">${esc(v)}</td></tr>`;
}

function readInfo(data) {
  const customerEmail = clean(data.customerEmail, 120);
  return {
    orderNo: clean(data.orderNo, 60) || "-",
    customerName: clean(data.customerName, 40) || "고객",
    customerEmail,
    customerPhone: clean(data.customerPhone, 40) || "-",
    paperText: clean(data.paperText, 200) || "-",
    totalQty: clean(data.totalQty, 20) || "-",
    emailOk: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail),
  };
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

function readFiles(rawFiles) {
  if (!Array.isArray(rawFiles) || !rawFiles.length) return { ok: false, error: "no_files" };
  if (rawFiles.length > MAX_FILES) return { ok: false, error: "too_many_files" };

  let total = 0;
  const list = [];
  for (const f of rawFiles) {
    const type = String(f.mimeType || "");
    if (ALLOWED_FILE_TYPES.indexOf(type) === -1) return { ok: false, error: "bad_type" };
    const bytes = Utilities.base64Decode(String(f.base64 || ""));
    total += bytes.length;
    if (total > MAX_TOTAL_BYTES) return { ok: false, error: "too_large" };
    const name = clean(f.filename, 120).replace(/[\\/:*?"<>|]/g, "_") || "design";
    list.push({ name, size: bytes.length, blob: Utilities.newBlob(bytes, type, name) });
  }
  return { ok: true, list };
}

function readInlineImages(raw) {
  const map = {};
  const labels = {};
  if (!Array.isArray(raw)) return { ok: true, map, labels };
  if (raw.length > MAX_INLINE_IMAGES) return { ok: false, error: "too_many_images" };

  for (const img of raw) {
    const cid = clean(img.cid, 40);
    if (!/^[a-zA-Z0-9_-]+$/.test(cid)) return { ok: false, error: "bad_cid" };
    const type = String(img.mimeType || "image/jpeg");
    if (type !== "image/jpeg" && type !== "image/png") return { ok: false, error: "bad_image_type" };
    const bytes = Utilities.base64Decode(String(img.base64 || ""));
    if (bytes.length > MAX_INLINE_BYTES) return { ok: false, error: "image_too_large" };
    map[cid] = Utilities.newBlob(bytes, type, cid + (type === "image/png" ? ".png" : ".jpg"));
    labels[cid] = img.label;
  }
  return { ok: true, map, labels };
}

function buildFallbackHtml(info, files) {
  return `
    <div style="font-family:Arial,sans-serif;font-size:14px;line-height:1.7;color:#111;">
      <table style="border-collapse:collapse;">
        ${row("주문번호", info.orderNo)}
        ${row("주문자", info.customerName)}
        ${row("이메일", info.customerEmail || "-")}
        ${row("연락처", info.customerPhone)}
        ${row("용지", info.paperText)}
        ${row("총 수량", info.totalQty)}
      </table>
      <div style="margin-top:12px;"><b>첨부파일</b>${files.map((f) => `<div>${esc(f.name)}</div>`).join("")}</div>
    </div>`;
}

function buildText(info, files) {
  return [
    `주문번호: ${info.orderNo}`,
    `주문자: ${info.customerName}`,
    `이메일: ${info.customerEmail || "-"}`,
    `연락처: ${info.customerPhone}`,
    `용지: ${info.paperText}`,
    `총 수량: ${info.totalQty}`,
    `첨부: ${files.map((f) => f.name).join(", ")}`,
  ].join("\n");
}
