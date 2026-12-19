// ==========================================================
//  은솔이의 우리 동네 나들이 — 매일 아침 자동 수집 스크립트
//  GitHub Actions 가 매일 07:00(KST)에 실행해요.
//
//  1) data/regions.json 의 88개 지자체를 권역별로 나눠
//  2) Gemini API (+ Google 검색 연동) 에 최신 어린이·가족 행사를 물어보고
//  3) 형식·지역·날짜·링크를 검사한 뒤
//  4) 기존 data/activities.json 과 합쳐서(끝난 행사는 정리) 저장해요.
//
//  필요한 환경변수
//    GEMINI_API_KEY  (필수)  Google AI Studio 에서 발급한 키 — GitHub Secrets 에 저장
//    GEMINI_MODEL    (선택)  기본값 gemini-2.5-flash
//    DRY_RUN=1       (선택)  파일을 저장하지 않고 결과만 출력
// ==========================================================
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = path.resolve(__dirname, "..");
const REGIONS_PATH = path.join(BASE, "data", "regions.json");
const ACTIVITIES_PATH = path.join(BASE, "data", "activities.json");

const API_KEY = process.env.GEMINI_API_KEY;
let MODELS = []; // 실행할 때 사용 가능한 모델을 직접 조회해서 정해요 (pickModels)
const DRY_RUN = process.env.DRY_RUN === "1";
const CALL_GAP_MS = 7000; // 무료 등급 분당 호출 제한을 넉넉히 피하기
const MAX_PER_BATCH = 8;
const MAX_TOTAL = 220;
const LOOKAHEAD_DAYS = 75;

const CATEGORY_IDS = ["kids", "festival", "library", "nature", "public"];
const SCHEDULE_TYPES = ["상시운영", "기간한정", "정기모집"];

/* ───────── 날짜 ───────── */
const todayKST = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const nowKSTIso = () => {
  const d = new Date(Date.now() + 9 * 3600 * 1000);
  return d.toISOString().slice(0, 19) + "+09:00";
};
const addDays = (ymd, n) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(...a);

/* ───────── 데이터 읽기 ───────── */
const regionsData = JSON.parse(fs.readFileSync(REGIONS_PATH, "utf8"));
const activitiesData = JSON.parse(fs.readFileSync(ACTIVITIES_PATH, "utf8"));
const regions = regionsData.regions;
const regionKey = (sido, sigungu) => `${sido}|${sigungu}`;
const regionMap = new Map(regions.map((r) => [regionKey(r.sido, r.sigungu), r]));
const categories = activitiesData.categories;
const catLabel = Object.fromEntries(categories.map((c) => [c.id, c.label]));

/* ───────── 권역 나누기 (호출 1번에 10곳 안팎) ───────── */
function makeBatches() {
  const bySido = new Map();
  for (const r of regions) {
    if (!bySido.has(r.sido)) bySido.set(r.sido, []);
    bySido.get(r.sido).push(r);
  }
  const order = regionsData.sidoOrder || [...bySido.keys()];
  const batches = [];
  let small = [];
  for (const sido of order) {
    const list = (bySido.get(sido) || []).slice().sort((a, b) => a.driveMinutes - b.driveMinutes);
    if (list.length >= 9) {
      const chunks = Math.ceil(list.length / 11);
      const size = Math.ceil(list.length / chunks);
      for (let i = 0; i < list.length; i += size) batches.push(list.slice(i, i + size));
    } else {
      small.push(...list);
      if (small.length >= 9) {
        batches.push(small);
        small = [];
      }
    }
  }
  if (small.length) batches.push(small);
  return batches;
}

/* ───────── Gemini 호출 ───────── */
function buildPrompt(batch, today, knownTitles) {
  const regionLines = batch
    .map((r) => `- ${r.sido} ${r.sigungu} (서초동에서 자가용 약 ${r.driveMinutes}분, 공식 포털: ${r.portalUrl})`)
    .join("\n");
  const until = addDays(today, LOOKAHEAD_DAYS);
  return `오늘은 ${today}(한국시간)입니다. 서울 서초동에 사는 초등학생 아이와 부모가 주말·방학에 가 볼 만한
지자체·공공기관 운영 어린이/가족 프로그램을 Google 검색으로 찾아 주세요.

[대상 지역]
${regionLines}

[찾을 것]
- 오늘 진행 중이거나 ${until} 이전에 시작하는 어린이 체험, 계절 축제·행사, 도서관 방학 프로그램, 공원·자연 체험, 공공시설 예약 프로그램
- 지자체·공공기관(시청, 구청, 군청, 도서관, 공립 박물관·과학관·수목원, 문화재단 등)이 운영하거나 주최하는 것 우선
- 실제 공식 페이지에서 확인되는 것만. 확인이 안 되면 넣지 마세요. 날짜·요금을 지어내지 마세요.
- 이미 등록된 아래 제목과 같은 행사는 내용이 바뀌었을 때만 같은 제목으로 다시 넣어 주세요:
${knownTitles.length ? knownTitles.map((t) => `  · ${t}`).join("\n") : "  (없음)"}
- 지역당 최대 2개, 전체 최대 ${MAX_PER_BATCH}개. 마땅한 것이 없으면 빈 배열 [] 을 주세요.

[출력 형식] 설명 없이 아래 JSON 배열 하나만 \`\`\`json 코드블록으로 주세요.
[
  {
    "title": "프로그램·행사 이름",
    "sido": "대상 지역 목록의 시·도 이름 그대로",
    "sigungu": "대상 지역 목록의 시·군·구 이름 그대로",
    "category": "kids | festival | library | nature | public 중 하나",
    "targetAudience": "예: 영유아·어린이·가족 / 어린이 / 전 연령",
    "scheduleType": "상시운영 | 기간한정 | 정기모집 중 하나",
    "startDate": "YYYY-MM-DD",
    "endDate": "YYYY-MM-DD",
    "fee": "예: 무료 / 어른 3,000원·어린이 2,000원",
    "reservationMethod": "예약·참여 방법 한 줄",
    "location": "장소 (가능하면 도로명 주소)",
    "organizer": "주최·운영 기관",
    "summary": "부모가 읽기 좋은 다정한 한두 문장 요약",
    "url": "공식 안내·예약 페이지 주소 (https://...)",
    "tags": ["짧은 태그", "최대 4개"]
  }
]`;
}

// 이 API 키로 쓸 수 있는 Gemini 모델을 조회해서 최신 Flash → Flash-Lite 순으로 고르기
async function pickModels() {
  const wanted = process.env.GEMINI_MODEL ? [process.env.GEMINI_MODEL.replace(/^models\//, "")] : [];
  let available = [];
  try {
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000", {
      headers: { "x-goog-api-key": API_KEY },
      signal: AbortSignal.timeout(30_000),
    });
    const body = await res.text();
    if (!res.ok) throw new Error(`모델 목록 조회 실패 HTTP ${res.status}: ${body.slice(0, 300)}`);
    const json = JSON.parse(body);
    available = (json.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map((m) => String(m.name).replace(/^models\//, ""));
  } catch (err) {
    log(`⚠️  ${err.message}`);
  }
  const ver = (n) => Number((n.match(/^gemini-(\d+(?:\.\d+)?)/) || [])[1] || 0);
  const stable = (re) =>
    available.filter((n) => re.test(n)).sort((a, b) => ver(b) - ver(a));
  const flash = stable(/^gemini-\d+(\.\d+)?-flash$/);
  const lite = stable(/^gemini-\d+(\.\d+)?-flash-lite$/);
  const picked = [...wanted, ...flash.slice(0, 2), ...lite.slice(0, 1)].filter((m, i, a) => m && a.indexOf(m) === i);
  log(`🧠 사용 가능한 Flash 모델: ${[...flash, ...lite].join(", ") || "(조회 실패)"}`);
  return picked.length ? picked : ["gemini-flash-latest", "gemini-flash-lite-latest"];
}

async function callGemini(prompt) {
  let lastErr;
  const errors = [];
  for (const model of MODELS) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json", "x-goog-api-key": API_KEY },
            body: JSON.stringify({
              contents: [{ role: "user", parts: [{ text: prompt }] }],
              tools: [{ google_search: {} }],
              generationConfig: { temperature: 1.0 },
            }),
            signal: AbortSignal.timeout(180_000),
          }
        );
        const body = await res.text();
        if (!res.ok) {
          const retryable = res.status === 429 || res.status >= 500;
          lastErr = new Error(`${model} HTTP ${res.status}: ${body.replace(/\s+/g, " ").slice(0, 400)}`);
          if (!retryable || attempt === 3) errors.push(lastErr.message);
          if (retryable && attempt < 3) {
            await sleep(15000 * attempt);
            continue;
          }
          break; // 다음 모델로
        }
        const json = JSON.parse(body);
        const text = (json.candidates?.[0]?.content?.parts || []).map((p) => p.text || "").join("\n");
        if (!text.trim()) throw new Error(`${model}: 빈 응답 (${json.candidates?.[0]?.finishReason || "?"})`);
        return { model, text };
      } catch (err) {
        lastErr = err;
        if (attempt < 3) await sleep(10000 * attempt);
      }
    }
  }
  throw new Error(errors.length ? errors.join("\n      ↳ ") : lastErr?.message || "Gemini 호출 실패");
}

function extractJsonArray(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidates = [fenced?.[1], text];
  for (const c of candidates) {
    if (!c) continue;
    const start = c.indexOf("[");
    const end = c.lastIndexOf("]");
    if (start < 0 || end <= start) continue;
    try {
      const arr = JSON.parse(c.slice(start, end + 1));
      if (Array.isArray(arr)) return arr;
    } catch {
      /* 다음 후보 */
    }
  }
  return [];
}

/* ───────── 검사 · 정리 ───────── */
const clean = (v, max = 200) =>
  String(v ?? "")
    .replace(/\[\d+(?:,\s*\d+)*\]/g, "") // 인용 번호 [1] 제거
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
const normTitle = (t) => String(t).toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
const sameEvent = (a, b) => {
  if (a.sido !== b.sido || a.sigungu !== b.sigungu) return false;
  const x = normTitle(a.title);
  const y = normTitle(b.title);
  if (!x || !y) return false;
  if (x === y) return true;
  const short = x.length < y.length ? x : y;
  const long = x.length < y.length ? y : x;
  return short.length >= 8 && long.includes(short);
};

function normalize(raw, batchKeys, today) {
  if (!raw || typeof raw !== "object") return { error: "객체 아님" };
  const sido = clean(raw.sido, 20);
  const sigungu = clean(raw.sigungu, 20);
  const key = regionKey(sido, sigungu);
  const region = regionMap.get(key);
  if (!region) return { error: `모르는 지역 ${key}` };
  if (!batchKeys.has(key)) return { error: `이번 권역 밖 지역 ${key}` };

  const category = CATEGORY_IDS.includes(raw.category) ? raw.category : null;
  if (!category) return { error: `카테고리 이상 ${raw.category}` };
  const scheduleType = SCHEDULE_TYPES.includes(raw.scheduleType) ? raw.scheduleType : null;
  if (!scheduleType) return { error: `운영형태 이상 ${raw.scheduleType}` };

  let { startDate, endDate } = raw;
  if (scheduleType === "상시운영") {
    const y = Number(today.slice(0, 4));
    if (!isYmd(startDate)) startDate = `${y}-01-01`;
    if (!isYmd(endDate)) endDate = `${y + 1}-12-31`;
  }
  if (!isYmd(startDate) || !isYmd(endDate)) return { error: "날짜 형식 이상" };
  if (endDate < startDate) return { error: "종료일이 시작일보다 빠름" };
  if (endDate < today) return { error: "이미 끝난 행사" };
  if (startDate > addDays(today, LOOKAHEAD_DAYS + 15)) return { error: "너무 먼 미래 행사" };

  const title = clean(raw.title, 90);
  const url = clean(raw.url, 400);
  if (!title) return { error: "제목 없음" };
  if (!/^https:\/\/|^http:\/\//i.test(url)) return { error: "URL 이상" };

  const targetAudience = clean(raw.targetAudience, 40) || "어린이·가족";
  const tags = (Array.isArray(raw.tags) ? raw.tags : [])
    .map((t) => clean(t, 14).replace(/^#/, ""))
    .filter(Boolean)
    .slice(0, 4);

  return {
    item: {
      id: "", // 나중에 정함
      title,
      sido,
      sigungu,
      driveMinutes: region.driveMinutes,
      category,
      categoryLabel: catLabel[category],
      targetAudience,
      isKidsFriendly: true,
      scheduleType,
      startDate,
      endDate,
      fee: clean(raw.fee, 80) || "공식 페이지에서 확인",
      reservationMethod: clean(raw.reservationMethod, 120) || "공식 페이지에서 확인",
      location: clean(raw.location, 120) || `${sido} ${sigungu}`,
      organizer: clean(raw.organizer, 60) || sigungu,
      summary: clean(raw.summary, 260),
      url,
      imageKey: category,
      tags,
      updatedAt: today,
    },
  };
}

// 링크가 실제로 열리는지 확인 — 없는 주소면 지자체 공식 포털로 바꿔요
async function verifyUrl(url) {
  for (const method of ["HEAD", "GET"]) {
    try {
      const res = await fetch(url, {
        method,
        redirect: "follow",
        signal: AbortSignal.timeout(12000),
        headers: { "User-Agent": "Mozilla/5.0 (eunsol-local-guide link check)" },
      });
      if (res.status === 404 || res.status === 410) return "dead";
      if (res.status < 400) return "ok";
      if (method === "GET") return "unknown"; // 403/5xx — 해외 접속 차단일 수 있어 그대로 둠
    } catch (err) {
      const code = err?.cause?.code || err?.code || "";
      if (/ENOTFOUND|EAI_AGAIN|ERR_INVALID_URL|CERT_/.test(code)) return "dead";
      if (method === "GET") return "unknown";
    }
  }
  return "unknown";
}

function makeId(item) {
  const h = crypto.createHash("sha1").update(`${item.sido}|${item.sigungu}|${normTitle(item.title)}`).digest("hex");
  return `auto-${h.slice(0, 10)}`;
}

/* ───────── 실행 ───────── */
async function main() {
  if (!API_KEY) {
    console.error("GEMINI_API_KEY 가 없어요. GitHub 저장소 Settings → Secrets and variables → Actions 에 등록해 주세요.");
    process.exit(1);
  }
  const today = todayKST();
  MODELS = await pickModels();
  log(`📅 ${today} 업데이트 시작 · 모델: ${MODELS.join(" → ")}`);

  // 1) 기존 데이터: 끝난 행사 정리
  const before = activitiesData.activities.length;
  let list = activitiesData.activities.filter((a) => !(a.endDate && a.endDate < today));
  log(`🧹 끝난 행사 ${before - list.length}개 정리 → ${list.length}개 유지`);

  // 2) 권역별로 새 소식 수집
  const batches = makeBatches();
  let okCalls = 0;
  const usedModels = new Set();
  let added = 0;
  let updated = 0;
  const rejected = [];

  for (const [i, batch] of batches.entries()) {
    const batchKeys = new Set(batch.map((r) => regionKey(r.sido, r.sigungu)));
    const known = list.filter((a) => batchKeys.has(regionKey(a.sido, a.sigungu))).map((a) => a.title);
    const label = `${batch[0].sido} ${batch[0].sigungu} 외 ${batch.length - 1}곳`;
    if (i > 0) await sleep(CALL_GAP_MS);
    let raw;
    try {
      const { model, text } = await callGemini(buildPrompt(batch, today, known));
      raw = extractJsonArray(text);
      okCalls++;
      usedModels.add(model);
      log(`🔎 [${i + 1}/${batches.length}] ${label} — ${model} 응답 ${raw.length}건`);
    } catch (err) {
      log(`⚠️  [${i + 1}/${batches.length}] ${label} — 실패:\n      ↳ ${err.message}`);
      if (okCalls === 0 && i >= 1) {
        log("⛔ 처음 두 권역이 모두 실패해서 나머지는 건너뛸게요. (설정·요금제 문제일 가능성이 커요)");
        break;
      }
      continue;
    }

    for (const r of raw.slice(0, MAX_PER_BATCH)) {
      const { item, error } = normalize(r, batchKeys, today);
      if (!item) {
        rejected.push(`${clean(r?.title, 40) || "?"} — ${error}`);
        continue;
      }
      const linkState = await verifyUrl(item.url);
      if (linkState === "dead") {
        const region = regionMap.get(regionKey(item.sido, item.sigungu));
        rejected.push(`${item.title} — 링크가 열리지 않아 지자체 포털로 대체`);
        item.url = region.portalUrl;
      }
      const idx = list.findIndex((a) => sameEvent(a, item));
      if (idx >= 0) {
        // 같은 행사: 날짜·요금 등 바뀐 정보만 갱신 (id·직접 다듬은 문구는 유지)
        const prev = list[idx];
        const changed = ["startDate", "endDate", "fee", "reservationMethod", "scheduleType"].some(
          (k) => item[k] && item[k] !== prev[k]
        );
        if (changed) {
          list[idx] = {
            ...prev,
            startDate: item.startDate,
            endDate: item.endDate,
            fee: item.fee,
            reservationMethod: item.reservationMethod,
            scheduleType: item.scheduleType,
            updatedAt: today,
          };
          updated++;
        }
      } else {
        item.id = makeId(item);
        if (list.some((a) => a.id === item.id)) continue;
        list.push(item);
        added++;
      }
    }
  }

  if (okCalls === 0) {
    console.error("❌ Gemini 호출이 모두 실패했어요. 어제 데이터를 그대로 둡니다.");
    process.exit(1);
  }

  // 3) 너무 많아지면 오래된 자동 수집 항목부터 정리
  if (list.length > MAX_TOTAL) {
    const auto = list
      .filter((a) => String(a.id).startsWith("auto-"))
      .sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)));
    const drop = new Set(auto.slice(0, list.length - MAX_TOTAL).map((a) => a.id));
    list = list.filter((a) => !drop.has(a.id));
  }

  // 4) 저장
  const out = {
    ...activitiesData,
    meta: {
      ...activitiesData.meta,
      lastUpdated: nowKSTIso(),
      collector: `Gemini API (${[...usedModels].join(", ")}) · GitHub Actions`,
      updateSchedule: "매일 오전 07:00 (KST)",
    },
    activities: list,
  };

  log(`✅ 새 소식 ${added}개 · 갱신 ${updated}개 · 총 ${list.length}개 (성공 호출 ${okCalls}/${batches.length})`);
  if (rejected.length) log(`📝 걸러내거나 고친 항목 ${rejected.length}개:\n  - ${rejected.join("\n  - ")}`);

  if (DRY_RUN) {
    log("(DRY_RUN — 파일은 저장하지 않았어요)");
    return;
  }
  fs.writeFileSync(ACTIVITIES_PATH, JSON.stringify(out, null, 2) + "\n", "utf8");

  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `### 🎈 ${today} 나들이 소식 업데이트\n- 새 소식 **${added}**개 · 갱신 **${updated}**개 · 총 **${list.length}**개\n- 성공 호출 ${okCalls}/${batches.length}\n${
        rejected.length ? `\n<details><summary>걸러내거나 고친 항목 ${rejected.length}개</summary>\n\n- ${rejected.join("\n- ")}\n</details>\n` : ""
      }`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
