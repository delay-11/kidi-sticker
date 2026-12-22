/* =========================================================
 * UV DTF 스티커 시안 - 상수
 * - 시안 접수 메일은 Google Apps Script 웹앱으로 발송 (apps-script/Code.gs)
========================================================= */

/* =========================================================
 * 주문 확정 저장 키 (키캡 시안과 겹치지 않도록 별도 prefix)
========================================================= */
const STICKER_CONFIRM_KEY_PREFIX = "sticker_confirmed_";

/* =========================================================
 * 시안 접수 메일 (Google Apps Script 웹앱)
 * - 수정 이유: EmailJS 첨부 한도(2MB) 때문에 사진이 많은 시안이 72~100dpi로
 *   뭉개지고 장마다 메일이 나뉘었음. Apps Script는 메일 1통에 약 18MB까지 첨부 가능
 * - URL: Apps Script 편집기 → 배포 → 배포 관리에서 확인 (새 버전으로 재배포해도 그대로)
 * - KEY: apps-script/Code.gs의 SECRET_KEY와 같은 값
========================================================= */
const STICKER_MAIL_URL =
  "https://script.google.com/macros/s/AKfycbxqV8w5M7zlt22fHhNDZjOTnGhE8ySsr0TkmTmp2m_evcFL13hynHkwNyVdNYTngZigWQ/exec";
const STICKER_MAIL_KEY = "kidi-sticker-2026";

/* =========================================================
 * 이메일 입력 시 추천하는 도메인 (아이디를 입력하면 아래에 목록 표시)
========================================================= */
const STICKER_EMAIL_DOMAINS = ["naver.com", "hanmail.net", "daum.net", "gmail.com", "kakao.com", "nate.com"];

/* =========================================================
 * 상품 사이즈 (mm) - 스티커 용지 + 카드 상품(마그넷 / 포토카드)
 * - group: 시안 방식(같은 시안 / 다른 시안)을 함께 고르는 묶음
 * - pack: 1개 주문하면 제작되는 개수 (마그넷 / 포토카드는 4개가 1세트)
 * - card: 그림 1장을 가장자리까지 꽉 채워 넣는 상품
 *   (인쇄 안전선 / 스티커 사이 1cm 간격 / 자동 배치는 쓰지 않음)
 * - frame: 인쇄영역(w/h)보다 상품이 클 때 상품 전체 크기 (top: 상품 위쪽 끝에서 인쇄영역까지 거리)
 *   화면 / 메일 미리보기에는 상품 전체를 보여주고, 접수되는 시안 파일은 인쇄영역만 만듦
 * - safe: 안전선 여백 (mm) - 카드 상품은 선 표시 없이, 새 스티커 / 텍스트를 처음 놓는 자리에만 사용
========================================================= */
const STICKER_PAPERS = {
  A3: { key: "A3", name: "A3", group: "sticker", w: 297, h: 420, pack: 1, safe: 10 },
  A4: { key: "A4", name: "A4", group: "sticker", w: 210, h: 297, pack: 1, safe: 10 },
  A5: { key: "A5", name: "A5", group: "sticker", w: 148, h: 210, pack: 1, safe: 10 },
  MAGNET: { key: "MAGNET", name: "포토마그넷", group: "magnet", w: 51, h: 81, pack: 4, safe: 3, card: true },
  PHOTOCARD: {
    key: "PHOTOCARD", name: "포토카드", group: "photocard", w: 57.6, h: 60.5, pack: 4, safe: 3, card: true,
    frame: { w: 57.5, h: 88, top: 11.8 },
  },
};

const STICKER_GROUPS = [...new Set(Object.values(STICKER_PAPERS).map((p) => p.group))];

/* =========================================================
 * 한 주문 최대 장 수
 * - 전체 다른 시안: 메일이 장마다 1통씩이라 최대 9장
 * - 전체 같은 시안: 시안(메일) 1개라 수량 제한 없음
========================================================= */
const STICKER_MAX_SHEETS = 9;
// 마그넷 / 포토카드를 서로 다른 시안으로 만들 때 최대 개수 (합계 5세트)
// 메일 1통 첨부 / 미리보기 상한(apps-script/Code.gs 30개) 안에 들어가는 값
const STICKER_MAX_CARD_DESIGNS = 20;
// 모바일에서 시안이 이보다 많으면 탭 대신 이전 / 목록 / 다음으로 표시
const STICKER_MOBILE_TAB_LIMIT = 4;

/* =========================================================
 * 스티커 크기 / 간격 기본값 (mm)
========================================================= */
const STICKER_DEFAULT_SIZE_MM = 50;
// 마그넷 / 포토카드에 추가하는 기본 스티커 크기, 새 텍스트 글자 높이
const STICKER_CARD_ITEM_MM = 20;
const STICKER_CARD_TEXT_HEIGHT_MM = 7;
const STICKER_MIN_SIZE_MM = 5;
const STICKER_DEFAULT_GAP_MM = 10;
// 스티커끼리 최소 간격 (제작상 필수) - 이보다 가까우면 빨간 표시 + 시안 확정 불가
// 자동 배치 여백도 이보다 작게 입력할 수 없음
const STICKER_MIN_GAP_MM = 10;
// 직접 옮길 때 다른 스티커와의 간격이 1cm ~ 1cm+이 값 사이면 정확히 1cm로 붙음
const STICKER_GAP_SNAP_MM = 3;

/* =========================================================
 * 업로드 제한
========================================================= */
const STICKER_MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const STICKER_MAX_OBJECTS = 400;
const STICKER_HISTORY_LIMIT = 50;

/* =========================================================
 * 인쇄 해상도 안내 기준 (이보다 낮으면 흐릴 수 있다고 안내)
========================================================= */
const STICKER_LOW_DPI = 150;

// 업로드 이미지에 DPI 정보가 없을 때 실제 크기 계산에 쓰는 기준
const STICKER_UPLOAD_FALLBACK_DPI = 300;

/* =========================================================
 * 기본 스티커 카테고리 (스티커 탭 위 버튼 순서)
========================================================= */
const STICKER_LIBRARY_CATEGORIES = [
  { id: "all", label: "전체" },
  { id: "heart", label: "하트·표정" },
  { id: "animal", label: "동물" },
  { id: "fruit", label: "과일" },
  { id: "nature", label: "꽃·자연" },
  { id: "sports", label: "스포츠" },
  { id: "etc", label: "축하·기타" },
  { id: "shape", label: "선·도형" },
];

/* =========================================================
 * 기본 스티커 그림
 * - image/stickers/ 폴더에 파일을 넣고 여기 한 줄 추가하면 메뉴에 표시됨
 * - category: STICKER_LIBRARY_CATEGORIES의 id
 * - sizeMm: 메뉴에서 눌렀을 때 배치되는 기본 가로 크기 (생략 시 STICKER_DEFAULT_SIZE_MM)
 * - icons/ 폴더 PNG(512px)는 Flaticon 아이콘 - 출처/라이선스는 푸터와 files/flaticon-license.pdf
========================================================= */
const STICKER_LIBRARY = [
  { id: "hearts-pink", name: "하트 셋", category: "heart", src: "./image/stickers/icons/hearts-pink.png" },
  { id: "hearts-double", name: "겹하트", category: "heart", src: "./image/stickers/icons/hearts-double.png" },
  { id: "heart", name: "하트", category: "heart", src: "./image/stickers/icons/heart.png" },
  { id: "face-smile", name: "미소", category: "heart", src: "./image/stickers/icons/face-smile.png" },
  { id: "face-wink", name: "윙크", category: "heart", src: "./image/stickers/icons/face-wink.png" },
  { id: "face-delight", name: "신남", category: "heart", src: "./image/stickers/icons/face-delight.png" },
  { id: "face-happy", name: "활짝", category: "heart", src: "./image/stickers/icons/face-happy.png" },
  { id: "face-love", name: "하트 눈", category: "heart", src: "./image/stickers/icons/face-love.png" },
  { id: "like", name: "좋아요", category: "heart", src: "./image/stickers/icons/like.png" },
  { id: "dino-pink", name: "분홍 공룡", category: "animal", src: "./image/stickers/icons/dino-pink.png" },
  { id: "dino-longneck", name: "목긴 공룡", category: "animal", src: "./image/stickers/icons/dino-longneck.png" },
  { id: "elasmosaurus", name: "수장룡", category: "animal", src: "./image/stickers/icons/elasmosaurus.png" },
  { id: "giraffe", name: "기린", category: "animal", src: "./image/stickers/icons/giraffe.png" },
  { id: "dolphin", name: "돌고래", category: "animal", src: "./image/stickers/icons/dolphin.png" },
  { id: "monkey", name: "원숭이", category: "animal", src: "./image/stickers/icons/monkey.png" },
  { id: "sheep", name: "양", category: "animal", src: "./image/stickers/icons/sheep.png" },
  { id: "elephant", name: "코끼리", category: "animal", src: "./image/stickers/icons/elephant.png" },
  { id: "paw", name: "발바닥", category: "animal", src: "./image/stickers/icons/paw.png" },
  { id: "bear", name: "곰", category: "animal", src: "./image/stickers/icons/bear.png" },
  { id: "rabbit", name: "토끼", category: "animal", src: "./image/stickers/icons/rabbit.png" },
  { id: "corgi", name: "강아지", category: "animal", src: "./image/stickers/icons/corgi.png" },
  { id: "penguin", name: "펭귄", category: "animal", src: "./image/stickers/icons/penguin.png" },
  { id: "cat", name: "고양이", category: "animal", src: "./image/stickers/icons/cat.png" },
  { id: "orange", name: "오렌지", category: "fruit", src: "./image/stickers/icons/orange.png" },
  { id: "cherry", name: "체리", category: "fruit", src: "./image/stickers/icons/cherry.png" },
  { id: "grapes", name: "포도", category: "fruit", src: "./image/stickers/icons/grapes.png" },
  { id: "tomato", name: "토마토", category: "fruit", src: "./image/stickers/icons/tomato.png" },
  { id: "apple", name: "사과", category: "fruit", src: "./image/stickers/icons/apple.png" },
  { id: "blueberry", name: "블루베리", category: "fruit", src: "./image/stickers/icons/blueberry.png" },
  { id: "lemon", name: "레몬", category: "fruit", src: "./image/stickers/icons/lemon.png" },
  { id: "banana", name: "바나나", category: "fruit", src: "./image/stickers/icons/banana.png" },
  { id: "strawberry", name: "딸기", category: "fruit", src: "./image/stickers/icons/strawberry.png" },
  { id: "moon-cloud", name: "달과 구름", category: "nature", src: "./image/stickers/icons/moon-cloud.png" },
  { id: "mountain", name: "산", category: "nature", src: "./image/stickers/icons/mountain.png" },
  { id: "flower-yellow", name: "노란 꽃", category: "nature", src: "./image/stickers/icons/flower-yellow.png" },
  { id: "flower-pink", name: "분홍 꽃", category: "nature", src: "./image/stickers/icons/flower-pink.png" },
  { id: "daisy", name: "데이지", category: "nature", src: "./image/stickers/icons/daisy.png" },
  { id: "sprout", name: "새싹", category: "nature", src: "./image/stickers/icons/sprout.png" },
  { id: "cloud", name: "구름", category: "nature", src: "./image/stickers/icons/cloud.png" },
  { id: "moon", name: "달", category: "nature", src: "./image/stickers/icons/moon.png" },
  { id: "sun", name: "해", category: "nature", src: "./image/stickers/icons/sun.png" },
  { id: "star", name: "별", category: "nature", src: "./image/stickers/icons/star.png" },
  { id: "shooting-star", name: "별똥별", category: "nature", src: "./image/stickers/icons/shooting-star.png" },
  { id: "clover", name: "네잎클로버", category: "nature", src: "./image/stickers/icons/clover.png" },
  { id: "clover-green", name: "초록 클로버", category: "nature", src: "./image/stickers/icons/clover-green.png" },
  { id: "tulip", name: "튤립", category: "nature", src: "./image/stickers/icons/tulip.png" },
  { id: "soccer", name: "축구", category: "sports", src: "./image/stickers/icons/soccer.png" },
  { id: "basketball", name: "농구", category: "sports", src: "./image/stickers/icons/basketball.png" },
  { id: "baseball", name: "야구", category: "sports", src: "./image/stickers/icons/baseball.png" },
  { id: "badminton", name: "배드민턴", category: "sports", src: "./image/stickers/icons/badminton.png" },
  { id: "tennis", name: "테니스", category: "sports", src: "./image/stickers/icons/tennis.png" },
  { id: "volleyball", name: "배구", category: "sports", src: "./image/stickers/icons/volleyball.png" },
  { id: "running", name: "달리기", category: "sports", src: "./image/stickers/icons/running.png" },
  { id: "dumbbell", name: "아령", category: "sports", src: "./image/stickers/icons/dumbbell.png" },
  { id: "yoga", name: "요가", category: "sports", src: "./image/stickers/icons/yoga.png" },
  { id: "swimming", name: "수영", category: "sports", src: "./image/stickers/icons/swimming.png" },
  { id: "pingpong", name: "탁구", category: "sports", src: "./image/stickers/icons/pingpong.png" },
  { id: "boxing", name: "복싱 글러브", category: "sports", src: "./image/stickers/icons/boxing.png" },
  { id: "ski", name: "스키", category: "sports", src: "./image/stickers/icons/ski.png" },
  { id: "billiards", name: "당구", category: "sports", src: "./image/stickers/icons/billiards.png" },
  { id: "golf", name: "골프", category: "sports", src: "./image/stickers/icons/golf.png" },
  { id: "car-red", name: "빨간 자동차", category: "etc", src: "./image/stickers/icons/car-red.png" },
  { id: "car-blue", name: "파란 자동차", category: "etc", src: "./image/stickers/icons/car-blue.png" },
  { id: "fireworks", name: "불꽃놀이", category: "etc", src: "./image/stickers/icons/fireworks.png" },
  { id: "confetti", name: "컨페티", category: "etc", src: "./image/stickers/icons/confetti.png" },
  { id: "party-popper", name: "폭죽", category: "etc", src: "./image/stickers/icons/party-popper.png" },
  { id: "sparkles", name: "반짝이", category: "etc", src: "./image/stickers/icons/sparkles.png" },
  { id: "flag-korea", name: "태극기", category: "etc", src: "./image/stickers/icons/flag-korea.png" },
  { id: "ribbon-red", name: "빨간 리본", category: "etc", src: "./image/stickers/icons/ribbon-red.png" },
  { id: "ribbon-pink", name: "분홍 리본", category: "etc", src: "./image/stickers/icons/ribbon-pink.png" },
  { id: "line-solid", name: "실선", category: "shape", src: "./image/stickers/line-solid.svg", sizeMm: 100 },
  { id: "line-dashed", name: "점선", category: "shape", src: "./image/stickers/line-dashed.svg", sizeMm: 100 },
  { id: "line-dotted", name: "도트 점선", category: "shape", src: "./image/stickers/line-dotted.svg", sizeMm: 100 },
  { id: "arrow", name: "화살표", category: "shape", src: "./image/stickers/arrow.svg", sizeMm: 100 },
  { id: "circle", name: "원", category: "shape", src: "./image/stickers/circle.svg" },
  { id: "square", name: "네모", category: "shape", src: "./image/stickers/square.svg" },
];

/* =========================================================
 * 텍스트 폰트
 * - 폰트를 추가하려면 css/sticker.css에 @font-face를 넣고 여기 한 줄 추가
========================================================= */
const STICKER_TEXT_FONTS = [
  { id: "basic", label: "기본", family: "StkPretendardMedium", weight: 400 },
  { id: "bold", label: "굵게", family: "KOHIBaeum", weight: 400 },
  { id: "round", label: "둥근", family: "BMJUA", weight: 400 },
  { id: "hand", label: "손글씨", family: "GriunCocochoitoon", weight: 400 },
];

/* =========================================================
 * 새 텍스트 기본 글자 높이 (mm) - 추가한 뒤에는 캔버스에서 크기 조절
========================================================= */
const STICKER_TEXT_HEIGHT_MM = 15;

/* =========================================================
 * 텍스트 색상 (스포이드 없이 고르는 기본 팔레트)
========================================================= */
// 한 줄에 다 들어가도록 9가지만 (검정 / 흰색 / 회색 / 빨강 / 주황 / 노랑 / 초록 / 파랑 / 분홍)
// CMYK 원색 기준 (C, M, Y, K %) → 화면용 HEX는 단순 변환값
//   검정 K100 / 흰색 0 / 회색 K50 / 빨강 M100 Y100 / 주황 M50 Y100
//   노랑 Y100 / 초록 C100 Y100 / 파랑 C100 M100 / 분홍 M100
const STICKER_TEXT_COLORS = [
  "#000000", "#ffffff", "#808080", "#ff0000", "#ff8000", "#ffff00", "#00ff00", "#0000ff", "#ff00ff",
];

// 예전 팔레트로 저장된 시안을 불러올 때 새 색으로 바꿔줌
const STICKER_TEXT_COLOR_MIGRATION = {
  "#111827": "#000000",
  "#6b7280": "#808080",
  "#e5484d": "#ff0000",
  "#ff8a3d": "#ff8000",
  "#fdcc63": "#ffff00",
  "#30a46c": "#00ff00",
  "#00b000": "#00ff00",
  "#2563eb": "#0000ff",
  "#ff5c9a": "#ff00ff",
  "#ff69b4": "#ff00ff",
};

/* =========================================================
 * 메일 첨부 기준
 * - 시안 1장 / 회사 메일 1통의 첨부 합계 상한 (base64 글자 수 기준)
 *   Apps Script 쪽 상한(apps-script/Code.gs MAX_TOTAL_BYTES 18MB, 실제 파일 기준)보다
 *   여유 있게 약 12MB(실제 파일)로 잡음. 받는 네이버 메일 한도에 따라 조정
 * - 미리보기(메일 본문 이미지)는 Apps Script 상한(1장 150KB) 안으로
========================================================= */
const STICKER_MAIL_MAX_BASE64 = 16_000_000;
// 장 1개를 무손실 PNG로 보낼 최대 크기 (base64 약 4.5MB). 이보다 큰 장은 WebP 95%로 보내
// 여러 장이 메일 1통에 들어가게 함 (WebP를 못 만드는 브라우저는 위 메일 상한까지 PNG)
const STICKER_SHEET_PNG_MAX_BASE64 = 6_000_000;
const STICKER_PREVIEW_MAX_BYTES = 120_000;
const STICKER_EXPORT_DPI_STEPS = [300, 240, 200, 150, 120, 100, 72, 50];
// A3 300dpi(약 1,740만 픽셀)까지 허용. 이보다 큰 캔버스를 못 만드는 브라우저(아이폰 Safari 등)는
// renderSheetImage()에서 실패를 잡아 다음 해상도로 넘어감
const STICKER_EXPORT_MAX_PIXELS = 18_000_000;
// PNG가 용량을 넘을 때 같은 해상도에서 시도할 WebP 화질 (0.9 밑으로는 낮추지 않고 해상도를 낮춤)
const STICKER_EXPORT_WEBP_QUALITIES = [0.95, 0.92, 0.9];
