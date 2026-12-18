import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const baseDir = path.resolve(__dirname, "..");
const regionsPath = path.join(baseDir, "data", "regions.json");
const activitiesPath = path.join(baseDir, "data", "activities.json");

const requiredFields = [
  "id",
  "title",
  "sido",
  "sigungu",
  "driveMinutes",
  "category",
  "categoryLabel",
  "targetAudience",
  "isKidsFriendly",
  "scheduleType",
  "startDate",
  "endDate",
  "fee",
  "reservationMethod",
  "location",
  "organizer",
  "summary",
  "url",
  "imageKey",
  "updatedAt",
];

const regionsData = JSON.parse(fs.readFileSync(regionsPath, "utf8"));
const activitiesData = JSON.parse(fs.readFileSync(activitiesPath, "utf8"));

const validPairs = new Set();
const regionsBySido = {};
for (const r of regionsData.regions) {
  if (r.driveMinutes > 120) {
    throw new Error(`Region exceeds 120 minutes: ${r.sido} ${r.sigungu}`);
  }
  validPairs.add(`${r.sido}|${r.sigungu}`);
  regionsBySido[r.sido] = (regionsBySido[r.sido] || 0) + 1;
}

const seenIds = new Set();
const activitiesBySido = {};
const activitiesByCategory = {};
for (const [idx, item] of activitiesData.activities.entries()) {
  for (const field of requiredFields) {
    if (!(field in item)) {
      throw new Error(`Activity #${idx} missing field: ${field}`);
    }
  }
  if (seenIds.has(item.id)) {
    throw new Error(`Duplicate activity id: ${item.id}`);
  }
  seenIds.add(item.id);
  const pair = `${item.sido}|${item.sigungu}`;
  if (!validPairs.has(pair)) {
    throw new Error(`Activity ${item.id} has unknown region: ${pair}`);
  }
  if (item.driveMinutes > 120) {
    throw new Error(`Activity ${item.id} exceeds 120 min: ${item.driveMinutes}`);
  }
  activitiesBySido[item.sido] = (activitiesBySido[item.sido] || 0) + 1;
  activitiesByCategory[item.categoryLabel] =
    (activitiesByCategory[item.categoryLabel] || 0) + 1;
}

console.log(`OK: ${regionsData.regions.length}개 지자체 검증 완료 (서초동 기준 120분 이내)`);
console.log("시·도별 지자체 수:", regionsBySido);
console.log(`OK: ${activitiesData.activities.length}개 지자체 서비스 검증 완료`);
console.log("시·도별 서비스 수:", activitiesBySido);
console.log("카테고리별 서비스 수:", activitiesByCategory);
