// ==========================================================
//  은솔이의 우리 동네 나들이 — 매일 아침 데이터 합치기 도구
//  (매일 아침 Claude 예약 작업이 웹 검색으로 찾은 후보를 이 스크립트로 반영해요)
//
//  node scripts/merge_activities.mjs --plan
//      → 오늘 조사할 지자체 목록(JSON)을 출력. 88곳을 3일에 걸쳐 돌아가며 조사해요.
//
//  node scripts/merge_activities.mjs --apply candidates.json [--collector "이름"]
//      → 후보를 검사(지역·카테고리·날짜·URL 형식)하고 기존 데이터와 합친 뒤
//        끝난 행사를 정리하고 meta.lastUpdated 를 갱신해서 data/activities.json 에 저장
//
//  node scripts/merge_activities.mjs --cleanup
//      → 새 후보 없이 끝난 행사 정리 + lastUpdated 갱신만
//
//  candidates.json 형식: 아래 항목을 가진 객체의 배열
//    title, sido, sigungu, category(kids|festival|library|nature|public),
//    targetAudience, scheduleType(상시운영|기간한정|정기모집), startDate, endDate (YYYY-MM-DD),
//    fee, reservationMethod, location, organizer, summary, url(https://...), tags[]
// ==========================================================
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE = path.resolve(__dirname, "..");
const REGIONS_PATH = path.join(BASE, "data", "regions.json");
const ACTIVITIES_PATH = path.join(BASE, "data", "activities.json");

const ROTATION_DAYS = 3; // 88곳을 3일에 한 바퀴
const MAX_TOTAL = 220;
const LOOKAHEAD_DAYS = 90;
const CATEGORY_IDS = ["kids", "festival", "library", "nature", "public"];
const SCHEDULE_TYPES = ["상시운영", "기간한정", "정기모집"];

/* ───────── 날짜 ───────── */
const todayKST = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
const nowKSTIso = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 19) + "+09:00";
const addDays = (ymd, n) => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));
const dayIndex = (ymd) => Math.floor(Date.parse(`${ymd}T00:00:00Z`) / 86400000);

/* ───────── 데이터 ───────── */
const regionsData = JSON.parse(fs.readFileSync(REGIONS_PATH, "utf8"));
const activitiesData = JSON.parse(fs.readFileSync(ACTIVITIES_PATH, "utf8"));
const regions = regionsData.regions;
const regionKey = (sido, sigungu) => `${sido}|${sigungu}`;
const regionMap = new Map(regions.map((r) => [regionKey(r.sido, r.sigungu), r]));
const catLabel = Object.fromEntries(activitiesData.categories.map((c) => [c.id, c.label]));

/* ───────── 정리 도구 ───────── */
const clean = (v, max = 200) =>
  String(v ?? "")
    .replace(/\[\d+(?:,\s*\d+)*\]/g, "")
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
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  return short.length >= 8 && long.includes(short);
};
const makeId = (item) =>
  "auto-" +
  crypto
    .createHash("sha1")
    .update(`${item.sido}|${item.sigungu}|${normTitle(item.title)}`)
    .digest("hex")
    .slice(0, 10);

function normalize(raw, today) {
  if (!raw || typeof raw !== "object") return { error: "객체가 아님" };
  const sido = clean(raw.sido, 20);
  const sigungu = clean(raw.sigungu, 20);
  const region = regionMap.get(regionKey(sido, sigungu));
  if (!region) return { error: `regions.json 에 없는 지역 (${sido} ${sigungu})` };
  const category = CATEGORY_IDS.includes(raw.category) ? raw.category : null;
  if (!category) return { error: `카테고리 이상 (${raw.category})` };
  const scheduleType = SCHEDULE_TYPES.includes(raw.scheduleType) ? raw.scheduleType : null;
  if (!scheduleType) return { error: `운영형태 이상 (${raw.scheduleType})` };

  let { startDate, endDate } = raw;
  if (scheduleType === "상시운영") {
    const y = Number(today.slice(0, 4));
    if (!isYmd(startDate)) startDate = `${y}-01-01`;
    if (!isYmd(endDate)) endDate = `${y + 1}-12-31`;
  }
  if (!isYmd(startDate) || !isYmd(endDate)) return { error: "날짜 형식 이상" };
  if (endDate < startDate) return { error: "종료일이 시작일보다 빠름" };
  if (endDate < today) return { error: "이미 끝난 행사" };
  if (startDate > addDays(today, LOOKAHEAD_DAYS)) return { error: "90일보다 먼 행사" };

  const title = clean(raw.title, 90);
  const url = clean(raw.url, 400);
  if (!title) return { error: "제목 없음" };
  if (!/^https?:\/\/[^\s]+\.[^\s]+/i.test(url)) return { error: "URL 형식 이상" };

  return {
    item: {
      id: "",
      title,
      sido,
      sigungu,
      driveMinutes: region.driveMinutes,
      category,
      categoryLabel: catLabel[category],
      targetAudience: clean(raw.targetAudience, 40) || "어린이·가족",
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
      tags: (Array.isArray(raw.tags) ? raw.tags : [])
        .map((t) => clean(t, 14).replace(/^#/, ""))
        .filter(Boolean)
        .slice(0, 4),
      updatedAt: today,
    },
  };
}

/* ───────── 명령 ───────── */
function plan() {
  const today = todayKST();
  const turn = ((dayIndex(today) % ROTATION_DAYS) + ROTATION_DAYS) % ROTATION_DAYS;
  const sorted = regions.slice().sort((a, b) => a.driveMinutes - b.driveMinutes);
  const targets = sorted.filter((_, i) => i % ROTATION_DAYS === turn);
  const known = activitiesData.activities
    .filter((a) => targets.some((r) => r.sido === a.sido && r.sigungu === a.sigungu))
    .map((a) => ({ sido: a.sido, sigungu: a.sigungu, title: a.title, endDate: a.endDate }));
  console.log(
    JSON.stringify(
      {
        today,
        rotation: `${turn + 1}/${ROTATION_DAYS}`,
        lookaheadUntil: addDays(today, LOOKAHEAD_DAYS),
        regions: targets.map((r) => ({
          sido: r.sido,
          sigungu: r.sigungu,
          driveMinutes: r.driveMinutes,
          portalName: r.portalName,
          portalUrl: r.portalUrl,
        })),
        alreadyListed: known,
      },
      null,
      2
    )
  );
}

function merge(candidates, collector) {
  const today = todayKST();
  const before = activitiesData.activities.length;
  let list = activitiesData.activities.filter((a) => !(a.endDate && a.endDate < today));
  const removed = before - list.length;
  let added = 0;
  let updated = 0;
  const rejected = [];

  for (const raw of candidates) {
    const { item, error } = normalize(raw, today);
    if (!item) {
      rejected.push(`${clean(raw?.title, 40) || "?"} — ${error}`);
      continue;
    }
    const idx = list.findIndex((a) => sameEvent(a, item));
    if (idx >= 0) {
      const prev = list[idx];
      const keys = ["startDate", "endDate", "fee", "reservationMethod", "scheduleType", "url"];
      if (keys.some((k) => item[k] && item[k] !== prev[k])) {
        list[idx] = { ...prev, ...Object.fromEntries(keys.map((k) => [k, item[k] || prev[k]])), updatedAt: today };
        updated++;
      }
    } else {
      item.id = makeId(item);
      if (list.some((a) => a.id === item.id)) continue;
      list.push(item);
      added++;
    }
  }

  if (list.length > MAX_TOTAL) {
    const drop = new Set(
      list
        .filter((a) => String(a.id).startsWith("auto-"))
        .sort((a, b) => String(a.updatedAt).localeCompare(String(b.updatedAt)))
        .slice(0, list.length - MAX_TOTAL)
        .map((a) => a.id)
    );
    list = list.filter((a) => !drop.has(a.id));
  }

  const out = {
    ...activitiesData,
    meta: {
      ...activitiesData.meta,
      lastUpdated: nowKSTIso(),
      collector: collector || activitiesData.meta?.collector || "Claude 예약 작업",
      updateSchedule: "매일 오전 07:00 (KST)",
    },
    activities: list,
  };
  fs.writeFileSync(ACTIVITIES_PATH, JSON.stringify(out, null, 2) + "\n", "utf8");

  console.log(`✅ ${today} · 새 소식 ${added}개 · 갱신 ${updated}개 · 끝난 행사 정리 ${removed}개 · 총 ${list.length}개`);
  if (rejected.length) console.log(`🚫 걸러낸 후보 ${rejected.length}개:\n  - ${rejected.join("\n  - ")}`);
  return { added, updated, removed, total: list.length, rejected };
}

/* ───────── 실행 ───────── */
const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};

if (args.includes("--plan")) {
  plan();
} else if (args.includes("--apply")) {
  const file = flag("--apply");
  if (!file) {
    console.error("사용법: node scripts/merge_activities.mjs --apply candidates.json");
    process.exit(1);
  }
  const parsed = JSON.parse(fs.readFileSync(path.resolve(file), "utf8"));
  const candidates = Array.isArray(parsed) ? parsed : parsed.activities || [];
  merge(candidates, flag("--collector"));
} else if (args.includes("--cleanup")) {
  merge([], flag("--collector"));
} else {
  console.log("사용법: --plan | --apply candidates.json [--collector 이름] | --cleanup");
}
