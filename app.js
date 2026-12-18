/* ==========================================================
   은솔이의 우리 동네 나들이 — app.js (바닐라 JS, 빌드 불필요)
   - data/regions.json, data/activities.json 을 fetch 로 불러와 렌더링
   - 매일 아침 activities.json 만 바뀌어도 자동으로 최신화
   ========================================================== */
(() => {
  "use strict";

  /* ───────── 설정 ───────── */
  const DATA_URL = {
    regions: "./data/regions.json",
    activities: "./data/activities.json",
  };
  const LS_KEY = {
    favs: "eunsol.favorites.v1",
    view: "eunsol.view.v1",
  };
  const ORIGIN_LABEL = "서초동";
  const REFRESH_INTERVAL_MS = 15 * 60 * 1000; // 열어 둔 화면도 15분마다 새 소식 확인
  const FALLBACK_IMAGE = "assets/hero-eunsol.jpg";
  const KIDS_PATTERN = /영유아|어린이/;

  /* ───────── 상태 ───────── */
  const DEFAULT_STATE = {
    sido: "",
    sigungu: "", // "시도|시군구"
    time: 0,
    category: "all",
    sort: "near",
    q: "",
    kidsOnly: false,
    favOnly: false,
  };
  const state = {
    ...DEFAULT_STATE,
    view: loadLS(LS_KEY.view, "table") === "card" ? "card" : "table",
    colSort: null, // { key, dir: 'asc' | 'desc' } — 표 머리글 클릭 정렬
    open: new Set(), // 펼쳐진 행 id
  };

  let regions = [];
  let regionMap = new Map(); // "시도|시군구" -> region
  let sidoOrder = [];
  let activities = [];
  let categories = [];
  let catMap = new Map(); // id -> category
  let meta = {};
  let favs = new Set(loadLS(LS_KEY.favs, []));

  /* ───────── DOM ───────── */
  const $ = (sel) => document.querySelector(sel);
  const el = {
    statRegions: $("#statRegions"),
    statActivities: $("#statActivities"),
    statUpdated: $("#statUpdated"),
    updateNote: $("#updateNote"),
    chips: $("#categoryChips"),
    sido: $("#sidoSelect"),
    sigungu: $("#sigunguSelect"),
    time: $("#timeSelect"),
    category: $("#categorySelect"),
    sort: $("#sortSelect"),
    search: $("#searchInput"),
    kids: $("#kidsToggle"),
    fav: $("#favToggle"),
    favCount: $("#favCount"),
    reset: $("#resetBtn"),
    count: $("#resultCount"),
    colSortNote: $("#colSortNote"),
    viewBtns: document.querySelectorAll(".view-toggle__btn"),
    tableView: $("#tableView"),
    tableBody: $("#tableBody"),
    thBtns: document.querySelectorAll(".th-btn"),
    cardView: $("#cardView"),
    empty: $("#emptyState"),
    portalTop: $("#portalTop"),
    portalBottom: $("#portalBottom"),
    toast: $("#toast"),
    footCollector: $("#footCollector"),
    footSchedule: $("#footSchedule"),
  };

  /* ───────── 유틸 ───────── */
  function loadLS(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw == null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  }
  function saveLS(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* 저장 공간을 못 쓰는 환경이면 조용히 넘어가요 */
    }
  }
  const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
  const safeUrl = (u) => (/^https?:\/\//i.test(String(u || "").trim()) ? String(u).trim() : "#");
  const cmpKo = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), "ko");
  const domId = (id) => "d-" + String(id).replace(/[^a-zA-Z0-9_-]/g, "_");

  // 서울 시간 기준 오늘 (YYYY-MM-DD)
  function todaySeoul() {
    return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  }
  function dayNum(ymd) {
    const [y, m, d] = String(ymd).slice(0, 10).split("-").map(Number);
    return Date.UTC(y, (m || 1) - 1, d || 1) / 86400000;
  }
  const daysBetween = (from, to) => Math.round(dayNum(to) - dayNum(from));

  function fmtMinutes(min) {
    const m = Number(min) || 0;
    if (m < 60) return `약 ${m}분`;
    const h = Math.floor(m / 60);
    const r = m % 60;
    return r ? `약 ${h}시간 ${r}분` : `약 ${h}시간`;
  }
  function timeClass(min) {
    if (min <= 30) return "t-30";
    if (min <= 60) return "t-60";
    if (min <= 90) return "t-90";
    return "t-120";
  }
  function fmtShortDate(ymd) {
    const [y, m, d] = String(ymd).slice(0, 10).split("-");
    return `${y.slice(2)}.${m}.${d}`;
  }
  function fmtUpdated(iso) {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso || "–");
    return new Intl.DateTimeFormat("ko-KR", {
      timeZone: "Asia/Seoul",
      month: "long",
      day: "numeric",
      weekday: "short",
      hour: "numeric",
      minute: "2-digit",
    }).format(d);
  }

  function isEnded(a, today = todaySeoul()) {
    return a.endDate && a.endDate < today;
  }
  function statusOf(a) {
    const today = todaySeoul();
    if (isEnded(a, today)) return { cls: "ended", text: "종료됐어요" };
    if (a.startDate && a.startDate > today) {
      return { cls: "upcoming", text: `D-${daysBetween(today, a.startDate)} 시작` };
    }
    if (a.scheduleType === "상시운영") return { cls: "always", text: "상시 운영" };
    const left = daysBetween(today, a.endDate);
    if (left === 0) return { cls: "urgent", text: "오늘 마감!" };
    if (left <= 7) return { cls: "urgent", text: `마감 D-${left}` };
    if (left <= 30) return { cls: "soon", text: `마감 D-${left}` };
    return { cls: "normal", text: `${a.scheduleType || "운영"} 중` };
  }
  function periodText(a) {
    if (a.scheduleType === "상시운영") return "상시 운영";
    return `${fmtShortDate(a.startDate)} ~ ${fmtShortDate(a.endDate)}`;
  }

  const catImage = (key) => catMap.get(key)?.imagePath || FALLBACK_IMAGE;
  const catLabel = (a) => a.categoryLabel || catMap.get(a.category)?.label || "기타";
  const catEmoji = { kids: "🧸", festival: "🎪", library: "📚", nature: "🌳", public: "🏛️", all: "🌈" };

  // 지도에서 찾기 좋은 검색어 만들기 (도로명 주소가 있으면 주소, 없으면 장소 이름)
  function mapQuery(a) {
    const loc = String(a.location || "");
    if (/(로|길)\s*\d/.test(loc)) {
      return loc
        .replace(/\(.*?\)/g, "")
        .split(/\s+및\s+|\s*&\s*/)[0]
        .replace(/\s*(일대|일원|내)\s*$/, "")
        .trim();
    }
    let name = String(a.title || "")
      .split(/[&(《\[]/)[0]
      .replace(/\d{4}\s*/, "")
      .trim();
    if (a.sigungu && !name.includes(a.sigungu.replace(/(시|군|구)$/, ""))) name = `${a.sigungu} ${name}`;
    return name;
  }
  const naverUrl = (q) => `https://map.naver.com/p/search/${encodeURIComponent(q)}`;
  const kakaoUrl = (q) => `https://map.kakao.com/link/search/${encodeURIComponent(q)}`;

  /* ───────── 데이터 로딩 ───────── */
  async function fetchJSON(url) {
    const res = await fetch(`${url}?t=${Date.now()}`, { cache: "no-store" });
    if (!res.ok) throw new Error(`${url} 불러오기 실패 (${res.status})`);
    return res.json();
  }

  function ingestRegions(data) {
    sidoOrder = Array.isArray(data.sidoOrder) ? data.sidoOrder : [];
    regions = (data.regions || []).slice().sort((a, b) => a.driveMinutes - b.driveMinutes || cmpKo(a.sigungu, b.sigungu));
    regionMap = new Map(regions.map((r) => [`${r.sido}|${r.sigungu}`, r]));
    // sidoOrder 에 빠진 시·도가 있어도 보이도록 보완
    regions.forEach((r) => {
      if (!sidoOrder.includes(r.sido)) sidoOrder.push(r.sido);
    });
  }

  function ingestActivities(data) {
    meta = data.meta || {};
    categories = Array.isArray(data.categories) ? data.categories : [];
    catMap = new Map(categories.map((c) => [c.id, c]));
    activities = (data.activities || []).filter((a) => a && a.id);
    // 더 이상 없는 활동은 펼침 상태에서 정리
    const ids = new Set(activities.map((a) => a.id));
    state.open.forEach((id) => ids.has(id) || state.open.delete(id));
  }

  async function init() {
    bindEvents();
    syncViewButtons();
    try {
      const [r, a] = await Promise.all([fetchJSON(DATA_URL.regions), fetchJSON(DATA_URL.activities)]);
      ingestRegions(r);
      ingestActivities(a);
    } catch (err) {
      showLoadError(err);
      return;
    }
    buildStaticControls();
    renderHero();
    render();
    setInterval(checkForUpdate, REFRESH_INTERVAL_MS);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") checkForUpdate();
    });
  }

  async function checkForUpdate() {
    try {
      const a = await fetchJSON(DATA_URL.activities);
      const next = a?.meta?.lastUpdated;
      if (next && next !== meta.lastUpdated) {
        ingestActivities(a);
        buildCategoryControls();
        renderHero();
        render();
        toast("☀️ 새 나들이 소식이 도착했어요!");
      }
    } catch {
      /* 네트워크가 잠깐 끊겨도 다음 확인 때 다시 시도해요 */
    }
  }

  function showLoadError(err) {
    console.error(err);
    const isFile = location.protocol === "file:";
    el.count.textContent = "소식을 불러오지 못했어요 😢";
    el.statUpdated.textContent = "확인 필요";
    el.portalTop.innerHTML = `
      <div class="error-box">
        <h3>데이터 파일을 읽지 못했어요</h3>
        ${
          isFile
            ? `<p>index.html 을 바로 더블클릭하면 브라우저 보안 때문에 데이터를 읽을 수 없어요.<br />
               같은 폴더의 <code>start_eunsol.bat</code> 을 더블클릭해서 열어 주세요. 브라우저가 자동으로 열려요.</p>`
            : `<p><code>data/regions.json</code>, <code>data/activities.json</code> 파일이 있는지, JSON 형식이 올바른지 확인해 주세요.<br />
               (<code>node scripts/validate_data.mjs</code> 로 점검할 수 있어요)</p>`
        }
        <p><small>${esc(err && err.message)}</small></p>
      </div>`;
  }

  /* ───────── 히어로 ───────── */
  function renderHero() {
    el.statRegions.textContent = regions.length.toLocaleString("ko-KR");
    el.statActivities.textContent = activities.length.toLocaleString("ko-KR");
    el.statUpdated.textContent = fmtUpdated(meta.lastUpdated);
    el.statUpdated.parentElement.title = `최근 업데이트: ${meta.lastUpdated || "-"}`;
    const schedule = meta.updateSchedule || "매일 오전 07:00 (KST)";
    el.updateNote.textContent = `🕖 ${schedule}에 새 소식이 자동으로 도착해요.`;
    if (meta.collector) el.footCollector.textContent = meta.collector;
    el.footSchedule.textContent = schedule;
  }

  /* ───────── 컨트롤 구성 ───────── */
  function buildStaticControls() {
    el.sido.innerHTML =
      `<option value="">전체</option>` +
      sidoOrder.map((s) => `<option value="${esc(s)}">${esc(s)}</option>`).join("");
    buildCategoryControls();
    syncControls();
  }

  function buildCategoryControls() {
    el.category.innerHTML =
      `<option value="all">전체</option>` +
      categories.map((c) => `<option value="${esc(c.id)}">${esc(c.label)}</option>`).join("");
    if (state.category !== "all" && !catMap.has(state.category)) state.category = "all";
    el.category.value = state.category;

    const chipHtml = [
      `<button type="button" class="chip" role="radio" data-cat="all" data-value="all" aria-checked="false">
         <span class="chip__all" aria-hidden="true">🌈</span>
         <span class="chip__label"><span>전체 보기</span><span class="chip__count" data-count="all">0</span></span>
       </button>`,
      ...categories.map(
        (c) => `<button type="button" class="chip" role="radio" data-cat="${esc(c.id)}" data-value="${esc(c.id)}" aria-checked="false">
          <img class="chip__img" src="${esc(c.imagePath)}" alt="" loading="lazy" />
          <span class="chip__label"><span>${catEmoji[c.id] || ""} ${esc(c.label)}</span><span class="chip__count" data-count="${esc(c.id)}">0</span></span>
        </button>`
      ),
    ];
    el.chips.innerHTML = chipHtml.join("");
  }

  function buildSigunguOptions() {
    const limit = state.time || Infinity;
    const counts = new Map();
    activities.forEach((a) => {
      const k = `${a.sido}|${a.sigungu}`;
      counts.set(k, (counts.get(k) || 0) + 1);
    });
    const opt = (r) => {
      const key = `${r.sido}|${r.sigungu}`;
      const n = counts.get(key) || 0;
      const over = r.driveMinutes > limit;
      return `<option value="${esc(key)}"${over ? " disabled" : ""}>${esc(r.sigungu)} (${fmtMinutes(r.driveMinutes)})${
        n ? ` · ${n}개` : ""
      }${over ? " · 시간 초과" : ""}</option>`;
    };

    let html = `<option value="">${state.sido ? `${esc(state.sido)} 전체` : "전체 시·군·구"}</option>`;
    if (state.sido) {
      html += regions.filter((r) => r.sido === state.sido).map(opt).join("");
    } else {
      html += sidoOrder
        .map((s) => {
          const list = regions.filter((r) => r.sido === s);
          return list.length ? `<optgroup label="${esc(s)}">${list.map(opt).join("")}</optgroup>` : "";
        })
        .join("");
    }
    el.sigungu.innerHTML = html;

    // 선택했던 지역이 시간 조건을 넘으면 선택 해제
    const cur = regionMap.get(state.sigungu);
    if (state.sigungu && (!cur || cur.driveMinutes > limit || (state.sido && cur.sido !== state.sido))) {
      state.sigungu = "";
    }
    el.sigungu.value = state.sigungu;
  }

  function syncControls() {
    el.sido.value = state.sido;
    buildSigunguOptions();
    el.time.value = String(state.time);
    el.category.value = state.category;
    el.sort.value = state.sort;
    el.search.value = state.q;
    el.kids.checked = state.kidsOnly;
    el.fav.checked = state.favOnly;
    el.sido.classList.toggle("is-active", !!state.sido);
    el.sigungu.classList.toggle("is-active", !!state.sigungu);
    el.time.classList.toggle("is-active", !!state.time);
    el.category.classList.toggle("is-active", state.category !== "all");
  }

  /* ───────── 필터 · 정렬 ───────── */
  function matches(a, { ignoreCategory = false } = {}) {
    if (state.sido && a.sido !== state.sido) return false;
    if (state.sigungu && `${a.sido}|${a.sigungu}` !== state.sigungu) return false;
    if (state.time && Number(a.driveMinutes) > state.time) return false;
    if (!ignoreCategory && state.category !== "all" && a.category !== state.category) return false;
    if (state.kidsOnly && !KIDS_PATTERN.test(a.targetAudience || "")) return false;
    if (state.favOnly && !favs.has(a.id)) return false;
    if (state.q) {
      const hay = [
        a.title, a.summary, a.location, a.organizer, a.sido, a.sigungu, catLabel(a),
        a.targetAudience, a.fee, a.reservationMethod, ...(Array.isArray(a.tags) ? a.tags : []),
      ]
        .join(" ")
        .toLowerCase();
      const hayNoSpace = hay.replace(/\s+/g, "");
      const terms = state.q.toLowerCase().split(/\s+/).filter(Boolean);
      if (!terms.every((t) => hay.includes(t) || hayNoSpace.includes(t))) return false;
    }
    return true;
  }

  const schedulePriority = (a) => (a.scheduleType === "기간한정" ? 0 : a.scheduleType === "정기모집" ? 1 : 2);
  const feeRank = (fee) => (/^무료(?!~)/.test(fee) ? 0 : /무료/.test(fee) ? 1 : 2);
  const catOrder = (a) => {
    const i = categories.findIndex((c) => c.id === a.category);
    return i < 0 ? 99 : i;
  };

  const SORTERS = {
    near: (a, b) => a.driveMinutes - b.driveMinutes || cmpKo(a.sigungu, b.sigungu) || cmpKo(a.title, b.title),
    name: (a, b) => cmpKo(a.sido, b.sido) || cmpKo(a.sigungu, b.sigungu) || cmpKo(a.title, b.title),
    deadline: (a, b) =>
      schedulePriority(a) - schedulePriority(b) ||
      String(a.endDate).localeCompare(String(b.endDate)) ||
      a.driveMinutes - b.driveMinutes,
    recent: (a, b) =>
      String(b.updatedAt).localeCompare(String(a.updatedAt)) || a.driveMinutes - b.driveMinutes,
  };
  const COLUMN_SORTERS = {
    region: SORTERS.name,
    time: (a, b) => a.driveMinutes - b.driveMinutes || cmpKo(a.title, b.title),
    category: (a, b) => catOrder(a) - catOrder(b) || a.driveMinutes - b.driveMinutes,
    title: (a, b) => cmpKo(a.title, b.title),
    period: (a, b) =>
      String(a.endDate).localeCompare(String(b.endDate)) || String(a.startDate).localeCompare(String(b.startDate)),
    fee: (a, b) => feeRank(a.fee) - feeRank(b.fee) || cmpKo(a.fee, b.fee),
    fav: (a, b) => (favs.has(b.id) ? 1 : 0) - (favs.has(a.id) ? 1 : 0) || a.driveMinutes - b.driveMinutes,
  };
  const COLUMN_LABEL = {
    region: "지역", time: "서초동 소요시간", category: "카테고리", title: "프로그램·서비스명",
    period: "운영기간", fee: "요금", fav: "예약/찜",
  };

  function sortList(list) {
    const today = todaySeoul();
    let cmp = SORTERS[state.sort] || SORTERS.near;
    if (state.colSort) {
      const base = COLUMN_SORTERS[state.colSort.key];
      cmp = state.colSort.dir === "desc" ? (a, b) => base(b, a) : base;
      return list.slice().sort(cmp);
    }
    // 끝난 행사는 항상 맨 뒤로
    return list.slice().sort((a, b) => (isEnded(a, today) ? 1 : 0) - (isEnded(b, today) ? 1 : 0) || cmp(a, b));
  }

  /* ───────── 렌더링 ───────── */
  function render() {
    const list = sortList(activities.filter((a) => matches(a)));

    renderChipCounts();
    renderCount(list.length);
    renderPortals(list.length);
    renderColumnHeaders();

    el.empty.hidden = list.length > 0;
    el.tableView.hidden = state.view !== "table" || list.length === 0;
    el.cardView.hidden = state.view !== "card" || list.length === 0;

    if (state.view === "table") {
      el.tableBody.innerHTML = list.map(rowHtml).join("");
      el.cardView.innerHTML = "";
    } else {
      el.cardView.innerHTML = list.map(cardHtml).join("");
      el.tableBody.innerHTML = "";
    }
    el.favCount.textContent = String(favs.size);
  }

  function renderChipCounts() {
    const base = activities.filter((a) => matches(a, { ignoreCategory: true }));
    const counts = { all: base.length };
    base.forEach((a) => (counts[a.category] = (counts[a.category] || 0) + 1));
    el.chips.querySelectorAll(".chip").forEach((chip) => {
      const v = chip.dataset.value;
      chip.setAttribute("aria-checked", String(v === state.category));
      const c = chip.querySelector("[data-count]");
      if (c) c.textContent = String(counts[v] || 0);
    });
  }

  function renderCount(n) {
    const where = state.sigungu
      ? state.sigungu.replace("|", " ")
      : state.sido || "서초동 2시간 나들이권";
    const extra = [];
    if (state.time) el.time.selectedOptions[0] && extra.push(el.time.selectedOptions[0].textContent);
    if (state.category !== "all") extra.push(catMap.get(state.category)?.label);
    if (state.kidsOnly) extra.push("영유아·어린이 추천");
    if (state.favOnly) extra.push("찜 목록");
    if (state.q) extra.push(`“${state.q}”`);
    el.count.innerHTML = `📍 ${esc(where)}${extra.length ? ` · ${esc(extra.join(" · "))}` : ""} — 나들이 <b>${n}</b>개를 찾았어요`;
  }

  function renderColumnHeaders() {
    el.thBtns.forEach((b) => {
      const on = state.colSort && state.colSort.key === b.dataset.sort;
      if (on) b.dataset.dir = state.colSort.dir;
      else delete b.dataset.dir;
      b.closest("th").setAttribute(
        "aria-sort",
        on ? (state.colSort.dir === "asc" ? "ascending" : "descending") : "none"
      );
    });
    if (state.colSort && state.view === "table") {
      el.colSortNote.hidden = false;
      el.colSortNote.innerHTML = `표 머리글 「${esc(COLUMN_LABEL[state.colSort.key])}」 ${
        state.colSort.dir === "asc" ? "오름차순" : "내림차순"
      }으로 정렬 중 <button type="button" data-clear-colsort>해제</button>`;
    } else {
      el.colSortNote.hidden = true;
      el.colSortNote.innerHTML = "";
    }
  }

  function renderPortals(resultCount) {
    el.portalTop.innerHTML = "";
    el.portalBottom.innerHTML = "";

    // ① 시·군·구를 고르면: 공식 통합예약 카드를 항상 위에
    if (state.sigungu) {
      const r = regionMap.get(state.sigungu);
      if (r) {
        const n = activities.filter((a) => `${a.sido}|${a.sigungu}` === state.sigungu).length;
        const desc =
          resultCount === 0
            ? `아직 이곳에 등록된 나들이 소식이 없어요. 공식 포털에서 오늘의 체험·강좌·시설 예약을 바로 확인해 보세요.`
            : n < 3
            ? `등록된 소식이 ${n}개뿐이에요. 공식 포털에 더 많은 체험·강좌·시설 예약이 있을 수 있어요.`
            : `여기 모은 ${n}개 말고도 공식 포털에서 더 많은 프로그램을 찾아볼 수 있어요.`;
        el.portalTop.innerHTML = `
          <aside class="portal">
            <span class="portal__icon" aria-hidden="true">🏛️</span>
            <div class="portal__body">
              <p class="portal__title">${esc(r.sigungu)} 공식 통합예약 바로가기</p>
              <p class="portal__desc">${esc(r.portalName || r.sigungu)} · ${esc(ORIGIN_LABEL)}에서 ${fmtMinutes(r.driveMinutes)} · ${esc(desc)}</p>
            </div>
            <a class="btn btn--mint" href="${esc(safeUrl(r.portalUrl))}" target="_blank" rel="noopener noreferrer">해당 지자체 공식 통합예약 바로가기 ↗</a>
          </aside>`;
      }
      return;
    }

    // ② 시·도만 골랐거나 결과가 비었을 때: 해당 범위 지자체 포털 모음
    const limit = state.time || Infinity;
    const pool = regions.filter((r) => (!state.sido || r.sido === state.sido) && r.driveMinutes <= limit);
    if (!pool.length) return;

    const chipList = (list) =>
      list
        .map(
          (r) =>
            `<a class="portal-chip" href="${esc(safeUrl(r.portalUrl))}" target="_blank" rel="noopener noreferrer" title="${esc(
              r.portalName || ""
            )}">${esc(r.sigungu)} <small>${fmtMinutes(r.driveMinutes)}</small></a>`
        )
        .join("");

    if (state.sido || resultCount === 0) {
      el.portalBottom.innerHTML = `
        <div class="portal-list">
          <p class="portal-list__title">🏛️ ${esc(state.sido || "조건에 맞는 지역")}의 지자체 공식 통합예약 (${pool.length}곳 · 가까운 순)</p>
          <div class="portal-list__chips">${chipList(pool)}</div>
        </div>`;
    } else {
      el.portalBottom.innerHTML = `
        <details class="portal-list">
          <summary class="portal-list__title" style="cursor:pointer">🏛️ ${pool.length}개 지자체 공식 통합예약 한눈에 모아 보기</summary>
          ${sidoOrder
            .map((s) => {
              const list = pool.filter((r) => r.sido === s);
              return list.length
                ? `<p class="portal-list__title" style="margin-top:12px">${esc(s)}</p><div class="portal-list__chips">${chipList(list)}</div>`
                : "";
            })
            .join("")}
        </details>`;
    }
  }

  function heartBtn(a) {
    const on = favs.has(a.id);
    return `<button type="button" class="heart" data-fav="${esc(a.id)}" aria-pressed="${on}" aria-label="${esc(a.title)} ${
      on ? "찜 해제" : "찜하기"
    }" title="${on ? "찜 해제" : "은솔이 찜하기"}">${on ? "💖" : "🤍"}</button>`;
  }

  function linkButtons(a) {
    const q = mapQuery(a);
    return `
      <a class="btn btn--primary" href="${esc(safeUrl(a.url))}" target="_blank" rel="noopener noreferrer">🎟️ 공식 예약 바로가기</a>
      <a class="btn btn--naver" href="${esc(naverUrl(q))}" target="_blank" rel="noopener noreferrer">🧭 네이버지도 길찾기</a>
      <a class="btn btn--kakao" href="${esc(kakaoUrl(q))}" target="_blank" rel="noopener noreferrer">📍 카카오맵 검색</a>`;
  }

  function infoList(a) {
    return `
      <dl class="info">
        <dt>예약 방법</dt><dd>${esc(a.reservationMethod)}</dd>
        <dt>장소</dt><dd>${esc(a.location)}</dd>
        <dt>주최기관</dt><dd>${esc(a.organizer)}</dd>
        <dt>대상</dt><dd>${esc(a.targetAudience)}</dd>
        <dt>운영</dt><dd>${esc(a.scheduleType)} · ${esc(fmtShortDate(a.startDate))} ~ ${esc(fmtShortDate(a.endDate))}</dd>
        <dt>요금</dt><dd>${esc(a.fee)}</dd>
      </dl>`;
  }

  function tagList(a) {
    const tags = Array.isArray(a.tags) ? a.tags : [];
    return tags.length ? `<ul class="tags">${tags.map((t) => `<li class="tag">#${esc(t)}</li>`).join("")}</ul>` : "";
  }

  function rowHtml(a) {
    const st = statusOf(a);
    const open = state.open.has(a.id);
    const did = domId(a.id);
    const img = catImage(a.imageKey);
    const timeHtml = `<span class="time-chip ${timeClass(a.driveMinutes)}">${fmtMinutes(a.driveMinutes)}</span>`;
    const catHtml = `<span class="cat-pill" data-cat="${esc(a.category)}">${catEmoji[a.category] || ""} ${esc(catLabel(a))}</span>`;
    const stHtml = `<span class="status status--${st.cls}">${esc(st.text)}</span>`;
    return `
      <tr class="row${open ? " is-open" : ""}${st.cls === "ended" ? " is-ended" : ""}" data-id="${esc(a.id)}" tabindex="0" aria-expanded="${open}" aria-controls="${did}">
        <td class="c-thumb"><img class="thumb" src="${esc(img)}" alt="" loading="lazy" /></td>
        <td class="c-region"><div class="region"><small>${esc(a.sido)}</small><b>${esc(a.sigungu)}</b></div></td>
        <td class="c-time">${timeHtml}</td>
        <td class="c-cat">${catHtml}</td>
        <td class="c-title">
          <div class="title-cell">
            <div class="title-cell__text">
              <span class="title-cell__name">${esc(a.title)}</span>
              <span class="title-cell__aud">👨‍👩‍👧 ${esc(a.targetAudience)}</span>
            </div>
            <span class="chev" aria-hidden="true">▼</span>
          </div>
        </td>
        <td class="c-period"><div class="period"><span>${esc(periodText(a))}</span>${st.cls === "always" ? "" : stHtml}</div></td>
        <td class="c-fee"><span class="fee">${esc(a.fee)}</span></td>
        <td class="c-act">
          <div class="acts">
            <a class="btn btn--primary btn--sm" href="${esc(safeUrl(a.url))}" target="_blank" rel="noopener noreferrer" title="공식 예약 페이지 열기">예약</a>
            ${heartBtn(a)}
          </div>
        </td>
        <td class="c-mobile-meta" style="display:none">
          <span>${esc(a.sigungu)}</span>${timeHtml}${catHtml}${stHtml}
        </td>
      </tr>
      <tr class="detail${open ? " is-open" : ""}" id="${did}">
        <td colspan="8">
          <div class="detail__wrap"><div class="detail__inner">
            <div class="detail__box">
              <img class="detail__img" src="${esc(img)}" alt="" loading="lazy" />
              <div>
                <p class="detail__summary">${esc(a.summary)}</p>
                ${infoList(a)}
                ${tagList(a)}
                <div class="btn-row">${linkButtons(a)}</div>
              </div>
            </div>
          </div></div>
        </td>
      </tr>`;
  }

  function cardHtml(a, i) {
    const st = statusOf(a);
    return `
      <article class="card${st.cls === "ended" ? " is-ended" : ""}" style="animation-delay:${Math.min(i, 12) * 35}ms">
        <div class="card__media">
          <img class="card__img" src="${esc(catImage(a.imageKey))}" alt="" loading="lazy" />
          <div class="card__ribbon">
            <span class="cat-pill" data-cat="${esc(a.category)}">${catEmoji[a.category] || ""} ${esc(catLabel(a))}</span>
            <span class="status status--${st.cls}">${esc(st.text)}</span>
          </div>
          ${heartBtn(a)}
          <span class="card__time time-chip ${timeClass(a.driveMinutes)}">🚗 ${esc(ORIGIN_LABEL)}에서 ${fmtMinutes(a.driveMinutes)}</span>
        </div>
        <div class="card__body">
          <p class="card__region">${esc(a.sido)} · ${esc(a.sigungu)}</p>
          <h3 class="card__title">${esc(a.title)}</h3>
          <p class="card__summary">${esc(a.summary)}</p>
          <dl class="card__meta">
            <dt>기간</dt><dd>${esc(periodText(a))}</dd>
            <dt>요금</dt><dd>${esc(a.fee)}</dd>
            <dt>대상</dt><dd>${esc(a.targetAudience)}</dd>
          </dl>
          ${tagList(a)}
          <details class="card__more">
            <summary>예약 방법 · 장소 자세히</summary>
            ${infoList(a)}
          </details>
          <div class="card__foot">${linkButtons(a).replace(/class="btn /g, 'class="btn btn--sm ')}</div>
        </div>
      </article>`;
  }

  /* ───────── 상호작용 ───────── */
  function toggleRow(row) {
    const id = row.dataset.id;
    const detail = document.getElementById(row.getAttribute("aria-controls"));
    const open = !state.open.has(id);
    if (open) state.open.add(id);
    else state.open.delete(id);
    row.classList.toggle("is-open", open);
    row.setAttribute("aria-expanded", String(open));
    if (detail) detail.classList.toggle("is-open", open);
  }

  function toggleFav(id, btn) {
    if (favs.has(id)) favs.delete(id);
    else favs.add(id);
    saveLS(LS_KEY.favs, [...favs]);
    const on = favs.has(id);
    const a = activities.find((x) => x.id === id);
    document.querySelectorAll(`[data-fav="${CSS.escape(id)}"]`).forEach((b) => {
      b.setAttribute("aria-pressed", String(on));
      b.textContent = on ? "💖" : "🤍";
      b.title = on ? "찜 해제" : "은솔이 찜하기";
      if (a) b.setAttribute("aria-label", `${a.title} ${on ? "찜 해제" : "찜하기"}`);
    });
    if (btn) {
      btn.classList.remove("pop");
      void btn.offsetWidth;
      btn.classList.add("pop");
    }
    el.favCount.textContent = String(favs.size);
    toast(on ? "💖 은솔이 찜 목록에 담았어요" : "찜 목록에서 뺐어요");
    if (state.favOnly || (state.colSort && state.colSort.key === "fav")) render();
  }

  function setView(view) {
    state.view = view;
    saveLS(LS_KEY.view, view);
    syncViewButtons();
    render();
  }
  function syncViewButtons() {
    el.viewBtns.forEach((b) => b.setAttribute("aria-selected", String(b.dataset.view === state.view)));
  }

  let toastTimer;
  function toast(msg) {
    el.toast.textContent = msg;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("show"), 1800);
  }

  function update(patch, { resetColSort = false } = {}) {
    Object.assign(state, patch);
    if (resetColSort) state.colSort = null;
    syncControls();
    render();
  }

  function bindEvents() {
    el.sido.addEventListener("change", () => update({ sido: el.sido.value, sigungu: "" }));
    el.sigungu.addEventListener("change", () => {
      const key = el.sigungu.value;
      const r = regionMap.get(key);
      update({ sigungu: key, sido: r ? r.sido : state.sido });
    });
    el.time.addEventListener("change", () => update({ time: Number(el.time.value) || 0 }));
    el.category.addEventListener("change", () => update({ category: el.category.value }));
    el.sort.addEventListener("change", () => update({ sort: el.sort.value }, { resetColSort: true }));

    let searchTimer;
    el.search.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.q = el.search.value.trim();
        render();
      }, 120);
    });
    el.kids.addEventListener("change", () => update({ kidsOnly: el.kids.checked }));
    el.fav.addEventListener("change", () => {
      if (el.fav.checked && favs.size === 0) toast("🤍 하트를 눌러 은솔이 찜 목록을 만들어 보세요");
      update({ favOnly: el.fav.checked });
    });
    el.reset.addEventListener("click", () => {
      state.open.clear();
      update({ ...DEFAULT_STATE }, { resetColSort: true });
      toast("처음 상태로 돌아왔어요 ✨");
    });

    el.chips.addEventListener("click", (e) => {
      const chip = e.target.closest(".chip");
      if (chip) update({ category: chip.dataset.value });
    });
    el.chips.addEventListener("keydown", (e) => {
      if (!["ArrowLeft", "ArrowRight"].includes(e.key)) return;
      const chips = [...el.chips.querySelectorAll(".chip")];
      const i = chips.indexOf(document.activeElement);
      if (i < 0) return;
      const next = chips[(i + (e.key === "ArrowRight" ? 1 : chips.length - 1)) % chips.length];
      next.focus();
      update({ category: next.dataset.value });
      e.preventDefault();
    });

    el.viewBtns.forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));

    el.thBtns.forEach((b) =>
      b.addEventListener("click", () => {
        const key = b.dataset.sort;
        const cur = state.colSort;
        state.colSort = !cur || cur.key !== key ? { key, dir: "asc" } : cur.dir === "asc" ? { key, dir: "desc" } : null;
        render();
      })
    );
    el.colSortNote.addEventListener("click", (e) => {
      if (e.target.closest("[data-clear-colsort]")) {
        state.colSort = null;
        render();
      }
    });

    // 표: 행 펼치기 + 찜
    el.tableBody.addEventListener("click", (e) => {
      const fav = e.target.closest("[data-fav]");
      if (fav) {
        toggleFav(fav.dataset.fav, fav);
        return;
      }
      if (e.target.closest("a, button")) return;
      const row = e.target.closest(".row");
      if (row) toggleRow(row);
    });
    el.tableBody.addEventListener("keydown", (e) => {
      const row = e.target.closest(".row");
      if (row && e.target === row && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        toggleRow(row);
      }
    });

    // 카드: 찜
    el.cardView.addEventListener("click", (e) => {
      const fav = e.target.closest("[data-fav]");
      if (fav) toggleFav(fav.dataset.fav, fav);
    });
  }

  document.addEventListener("DOMContentLoaded", init);
})();
