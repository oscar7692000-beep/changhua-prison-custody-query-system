(function () {
  "use strict";

  const data = window.BULLETINS_DATA || { systemInfo: {}, groups: [], categories: [], items: [], quiz: [] };
  const allItems = Array.isArray(data.items) ? data.items : [];
  const categories = Array.isArray(data.categories) ? data.categories : [];
  const groups = Array.isArray(data.groups) && data.groups.length
    ? data.groups
    : [{ id: "all", name: "全部組別" }];
  const quizBank = Array.isArray(data.quiz) ? data.quiz : [];

  const state = {
    group: "all",
    category: "all",
    year: "all",
    month: "all",
    query: "",
    sort: "desc"
  };

  // DOM Elements
  const systemTitleEl = document.getElementById("systemTitle");
  const systemSubtitleEl = document.getElementById("systemSubtitle");
  const totalCountBadgeEl = document.getElementById("totalCountBadge");
  const groupPillsEl = document.getElementById("groupPills");
  const categoryNavEl = document.getElementById("categoryNav");
  const mobileCategoryNavEl = document.getElementById("mobileCategoryNav");
  const yearSelectEl = document.getElementById("yearSelect");
  const monthSelectEl = document.getElementById("monthSelect");
  const sortSelectEl = document.getElementById("sortSelect");
  const searchInputEl = document.getElementById("searchInput");
  const clearSearchBtnEl = document.getElementById("clearSearchBtn");
  const resetFiltersBtnEl = document.getElementById("resetFiltersBtn");
  const resultsSummaryEl = document.getElementById("resultsSummary");
  const resultsContainerEl = document.getElementById("resultsContainer");
  const hotChipsEl = document.getElementById("hotChips");

  // Drawer & Modal
  const mobileMenuBtnEl = document.getElementById("mobileMenuBtn");
  const mobileDrawerEl = document.getElementById("mobileDrawer");
  const closeDrawerBtnEl = document.getElementById("closeDrawerBtn");
  const openQuizBtnEl = document.getElementById("openQuizBtn");
  const mobileQuizBtnEl = document.getElementById("mobileQuizBtn");
  const quizModalEl = document.getElementById("quizModal");
  const closeQuizBtnEl = document.getElementById("closeQuizBtn");
  const quizBodyEl = document.getElementById("quizBody");

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function escapeRegExp(str) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  const categoryNameMap = new Map(categories.map((c) => [c.id, c.name || ""]));

  const SEARCH_EXPANSIONS = {
    "重大通報": ["重大", "通報", "速報", "初報", "重大事件", "重大事故", "重大違常", "重大違規"]
  };

  function getSearchTerms() {
    return state.query
      .trim()
      .split(/\s+/)
      .map((t) => t.trim())
      .filter(Boolean);
  }

  let hlKey = null;
  let hlRegex = null;

  function getHighlightRegex(terms) {
    const key = terms.join("\u0001");
    if (key === hlKey) return hlRegex;
    const expanded = [];
    terms.forEach((t) => {
      expanded.push(t);
      if (SEARCH_EXPANSIONS[t]) expanded.push(...SEARCH_EXPANSIONS[t]);
    });
    const pattern = Array.from(new Set(expanded))
      .filter(Boolean)
      .map((t) => escapeRegExp(t).replace(/[台臺]/g, "[台臺]"))
      .join("|");
    hlKey = key;
    hlRegex = pattern ? new RegExp(`(${pattern})`, "gi") : null;
    return hlRegex;
  }

  // 先在原文上比對、再逐段跳脫，避免搜尋 quot / amp / 39 時打壞 &quot; &amp; &#39; 等字元實體
  function highlightText(text, terms) {
    const raw = String(text || "");
    if (!terms.length) return escapeHtml(raw);
    const regex = getHighlightRegex(terms);
    if (!regex) return escapeHtml(raw);
    regex.lastIndex = 0;
    let out = "";
    let last = 0;
    let m;
    while ((m = regex.exec(raw)) !== null) {
      if (m[0] === "") {
        regex.lastIndex += 1;
        continue;
      }
      out += escapeHtml(raw.slice(last, m.index)) + "<mark>" + escapeHtml(m[0]) + "</mark>";
      last = m.index + m[0].length;
    }
    return out + escapeHtml(raw.slice(last));
  }

  function normalizeForSearch(str) {
    return String(str || "")
      .replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
      .replace(/臺/g, "台")
      .toLowerCase();
  }

  const normTermCache = new Map();
  function normTermOf(term) {
    let v = normTermCache.get(term);
    if (v === undefined) {
      v = normalizeForSearch(term);
      normTermCache.set(term, v);
    }
    return v;
  }

  function matchesSingleTerm(haystack, compactHaystack, term) {
    const normTerm = normTermOf(term);
    if (haystack.includes(normTerm) || compactHaystack.includes(normTerm)) {
      return true;
    }
    if (normTerm === "重大通報") {
      const hasMajor = haystack.includes("重大");
      const hasReport =
        haystack.includes("通報") ||
        haystack.includes("速報") ||
        haystack.includes("初報") ||
        haystack.includes("事件") ||
        haystack.includes("事故") ||
        haystack.includes("違規") ||
        haystack.includes("違常");
      return (hasMajor && hasReport) || haystack.includes("重大事件通報");
    }
    return false;
  }

  // 每筆宣達的搜尋字串只組一次並快取（原本每次按鍵都對 1,971 筆重新組字串、正規化）
  const searchIndex = new Map();

  function getSearchIndex(item) {
    let idx = searchIndex.get(item);
    if (!idx) {
      const catName = categoryNameMap.get(item.category) || "";
      const haystack = normalizeForSearch([
        item.group,
        catName,
        item.ymLabel,
        item.docRef,
        item.title,
        item.content,
        Array.isArray(item.keywords) ? item.keywords.join(" ") : ""
      ].join(" "));
      idx = { haystack, compact: haystack.replace(/\s+/g, "") };
      searchIndex.set(item, idx);
    }
    return idx;
  }

  function matchesSearch(item, terms) {
    if (!terms.length) return true;
    const { haystack, compact } = getSearchIndex(item);
    return terms.every((term) => matchesSingleTerm(haystack, compact, term));
  }

  function getFilteredItems(ignoreGroup = false, ignoreCategory = false) {
    const terms = getSearchTerms();
    return allItems.filter((item) => {
      if (!ignoreGroup && state.group !== "all" && item.group !== state.group) {
        return false;
      }
      if (!ignoreCategory && state.category !== "all" && item.category !== state.category) {
        return false;
      }
      if (state.year !== "all" && String(item.year) !== state.year) {
        return false;
      }
      if (state.month !== "all" && String(item.month) !== state.month) {
        return false;
      }
      return matchesSearch(item, terms);
    });
  }

  function initHeaderAndSelects() {
    if (data.systemInfo && data.systemInfo.title) {
      systemTitleEl.textContent = data.systemInfo.title;
      document.title = data.systemInfo.title;
    }
    totalCountBadgeEl.textContent = String(allItems.length);

    const years = Array.from(new Set(allItems.map((i) => i.year).filter(Boolean))).sort((a, b) => b - a);
    const maxY = years.length ? years[0] : null;
    const minY = years.length ? years[years.length - 1] : null;

    // 年份範圍一律依實際資料動態產生，匯入 116 年起的資料後不需再改文字
    if (data.systemInfo && data.systemInfo.subtitle) {
      let sub = String(data.systemInfo.subtitle);
      if (minY !== null) {
        sub = sub.replace(/\d{2,3}\s*年\s*[～~－-]\s*\d{2,3}\s*年/, `${minY}年～${maxY}年`);
      }
      systemSubtitleEl.textContent = sub;
    } else if (minY !== null) {
      systemSubtitleEl.textContent = `純內網離線版｜收錄 ${minY}年～${maxY}年 各組宣達事項彙整表重點`;
    }
    if (minY !== null) {
      yearSelectEl.options[0].textContent = `全部年度 (${minY}~${maxY})`;
      if (sortSelectEl.options.length >= 2) {
        sortSelectEl.options[0].textContent = `由新到舊（${maxY}年 → ${minY}年）`;
        sortSelectEl.options[1].textContent = `由舊到新（${minY}年 → ${maxY}年）`;
      }
    }
    years.forEach((y) => {
      const opt = document.createElement("option");
      opt.value = String(y);
      opt.textContent = `${y}年`;
      yearSelectEl.appendChild(opt);
    });

    for (let m = 1; m <= 12; m++) {
      const opt = document.createElement("option");
      opt.value = String(m);
      opt.textContent = `${m}月`;
      monthSelectEl.appendChild(opt);
    }
  }

  function renderGroupPills() {
    const baseItems = getFilteredItems(true, false);
    groupPillsEl.innerHTML = "";

    groups.forEach((g) => {
      const count = g.id === "all"
        ? baseItems.length
        : baseItems.filter((item) => item.group === g.id).length;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "group-pill" + (state.group === g.id ? " active" : "");
      btn.innerHTML = `<span>${escapeHtml(g.name)}</span><span class="group-pill-count">${count}</span>`;
      btn.addEventListener("click", () => {
        state.group = g.id;
        renderAll();
      });
      groupPillsEl.appendChild(btn);
    });
  }

  function renderCategoriesInto(targetEl, closeDrawerOnClick) {
    const baseItems = getFilteredItems(false, true);
    targetEl.innerHTML = "";

    categories.forEach((cat) => {
      const count = cat.id === "all"
        ? baseItems.length
        : baseItems.filter((item) => item.category === cat.id).length;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "cat-btn" + (state.category === cat.id ? " active" : "");
      btn.innerHTML = `
        <span class="cat-left">
          <span>${escapeHtml(cat.icon || "📌")}</span>
          <span class="cat-name">${escapeHtml(cat.name)}</span>
        </span>
        <span class="cat-count">${count}</span>
      `;
      btn.addEventListener("click", () => {
        state.category = cat.id;
        if (closeDrawerOnClick) {
          mobileDrawerEl.hidden = true;
        }
        renderAll();
      });
      targetEl.appendChild(btn);
    });
  }

  function getCategoryName(catId) {
    const found = categories.find((c) => c.id === catId);
    return found ? `${found.icon || ""} ${found.name}`.trim() : catId;
  }

  const GROUP_ORDER = ["安全督導組", "矯正醫療組", "綜合規劃組", "後勤資源組", "教化輔導組"];

  function getGroupOrderIndex(groupName) {
    const idx = GROUP_ORDER.indexOf(groupName);
    return idx === -1 ? 99 : idx;
  }

  function renderResults() {
    const terms = getSearchTerms();
    const items = getFilteredItems(false, false).slice();

    items.sort((a, b) => {
      const aYm = (Number(a.year) || 0) * 100 + (Number(a.month) || 0);
      const bYm = (Number(b.year) || 0) * 100 + (Number(b.month) || 0);
      if (aYm !== bYm) {
        return state.sort === "asc" ? aYm - bYm : bYm - aYm;
      }
      const aGrp = getGroupOrderIndex(a.group);
      const bGrp = getGroupOrderIndex(b.group);
      if (aGrp !== bGrp) return aGrp - bGrp;
      return (Number(a.itemNo) || 0) - (Number(b.itemNo) || 0);
    });

    const activeGroupObj = groups.find((g) => g.id === state.group);
    const activeCatObj = categories.find((c) => c.id === state.category);
    const groupLabel = activeGroupObj ? activeGroupObj.name : "全部組別";
    const catLabel = activeCatObj ? activeCatObj.name : "全部宣達事項";

    resultsSummaryEl.innerHTML =
      `目前顯示 <strong>${items.length}</strong> 筆宣達事項（組別：<strong>${escapeHtml(groupLabel)}</strong>｜分類：<strong>${escapeHtml(catLabel)}</strong>）`;

    if (!items.length) {
      resultsContainerEl.innerHTML = `
        <div class="empty-state">
          <h3>查無符合條件的宣達事項</h3>
          <p>請嘗試減少關鍵字、切換「全部組別」或點擊「重設條件」。</p>
        </div>
      `;
      return;
    }

    const sectionCounts = new Map();
    items.forEach((it) => {
      const ym = it.ymLabel || `${it.year}年${it.month}月`;
      const grp = it.group || "安全督導組";
      const key = `${ym}__${grp}`;
      sectionCounts.set(key, (sectionCounts.get(key) || 0) + 1);
    });

    const fragment = document.createDocumentFragment();
    let lastSectionKey = "";
    items.forEach((item) => {
      const ym = item.ymLabel || `${item.year}年${item.month}月`;
      const grp = item.group || "安全督導組";
      const sectionKey = `${ym}__${grp}`;

      if (sectionKey !== lastSectionKey) {
        lastSectionKey = sectionKey;
        const header = document.createElement("div");
        header.className = "ym-group-header";
        header.setAttribute("data-group", grp);
        header.innerHTML = `
          <span class="ym-group-ym">📅 ${escapeHtml(ym)}</span>
          <span class="ym-group-sep">｜</span>
          <span class="ym-group-name">${escapeHtml(grp)}</span>
          <span class="ym-group-count">共 ${sectionCounts.get(sectionKey)} 則</span>
        `;
        fragment.appendChild(header);
      }

      const card = document.createElement("article");
      card.className = "bulletin-card";
      card.setAttribute("data-group", grp);

      const kwHtml = Array.isArray(item.keywords) && item.keywords.length
        ? `<div class="card-keywords">${item.keywords
            .map((kw) => `<span class="kw-tag" data-kw="${escapeHtml(kw)}">#${escapeHtml(kw)}</span>`)
            .join("")}</div>`
        : "";

      card.innerHTML = `
        <div class="card-meta">
          <span class="badge badge-group" data-group="${escapeHtml(item.group || "安全督導組")}">${escapeHtml(item.group || "安全督導組")}</span>
          <span class="badge badge-ym">${escapeHtml(item.ymLabel || `${item.year}年${item.month}月`)}${item.itemNo ? ` 第${item.itemNo}則` : ""}</span>
          <span class="badge badge-cat">${escapeHtml(getCategoryName(item.category))}</span>
          ${item.docRef ? `<span class="badge badge-ref">${highlightText(item.docRef, terms)}</span>` : ""}
        </div>
        <h3 class="card-title">${highlightText(item.title, terms)}</h3>
        <p class="card-content">${highlightText(item.content, terms)}</p>
        ${kwHtml}
      `;

      card.querySelectorAll(".kw-tag").forEach((tag) => {
        tag.addEventListener("click", () => {
          searchInputEl.value = tag.getAttribute("data-kw") || "";
          state.query = searchInputEl.value;
          clearSearchBtnEl.hidden = !state.query;
          renderAll();
        });
      });

      fragment.appendChild(card);
    });

    resultsContainerEl.innerHTML = "";
    resultsContainerEl.appendChild(fragment);
  }

  const CLOUD_WORDS = [
    "重大通報", "戒具", "違禁品", "安檢", "外醫", "接見", "通信", "自殺", "巡查",
    "保護室", "視同作業", "假釋", "移監", "外役監", "保外醫治", "傳染病",
    "跨性別", "督勤", "資安", "合作社", "醫療", "健保", "陳情",
    "器械", "違規", "返家探視", "手機", "毒品", "法矯署安字"
  ];

  const cloudCountCache = new Map();

  function renderWordCloud() {
    if (!hotChipsEl) return;
    const baseItems = state.group === "all"
      ? allItems
      : allItems.filter((it) => it.group === state.group);

    let counts = cloudCountCache.get(state.group);
    if (!counts) {
      counts = CLOUD_WORDS.map((word) => {
        let count = 0;
        for (const it of baseItems) {
          if (matchesSearch(it, [word])) {
            count += 1;
          }
        }
        return { word, count };
      }).filter((x) => x.count > 0);
      cloudCountCache.set(state.group, counts);
    }
    counts = counts.slice();

    counts.sort((a, b) => b.count - a.count);
    const top = counts.slice(0, 22);
    const maxC = top.length ? top[0].count : 1;
    const minC = top.length ? top[top.length - 1].count : 0;

    hotChipsEl.innerHTML = "";
    top.forEach(({ word, count }) => {
      const ratio = maxC === minC ? 0.5 : (count - minC) / (maxC - minC);
      const fontSize = (12.5 + ratio * 7.5).toFixed(1);
      const tier = ratio >= 0.7 ? "tier-high" : ratio >= 0.35 ? "tier-mid" : "tier-low";
      const isActive = state.query.trim() === word;

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `cloud-word ${tier}${isActive ? " active" : ""}`;
      btn.style.fontSize = `${fontSize}px`;
      btn.title = `${word}（相關宣達 ${count} 筆）`;
      btn.innerHTML = `${escapeHtml(word)}<span class="cloud-count">${count}</span>`;
      btn.addEventListener("click", () => {
        const nextKw = isActive ? "" : word;
        searchInputEl.value = nextKw;
        state.query = nextKw;
        clearSearchBtnEl.hidden = !nextKw;
        renderAll();
      });
      hotChipsEl.appendChild(btn);
    });
  }

  function renderAll() {
    renderGroupPills();
    renderCategoriesInto(categoryNavEl, false);
    renderCategoriesInto(mobileCategoryNavEl, true);
    renderWordCloud();
    renderResults();
  }

  // Quiz Logic (True Randomization: Curated Core + Dynamic Generator weighted to 安全督導組)
  let quizState = {
    questions: [],
    index: 0,
    score: 0,
    answered: false,
    focusMode: "security_only"
  };
  const recentQuizKeys = new Set();

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function buildNumericDistractors(numStr, unit) {
    const n = parseInt(numStr, 10);
    if (isNaN(n) || n <= 0) return null;
    const candidatesByUnit = {
      "分鐘": [5, 10, 15, 20, 30, 45, 60],
      "小時": [1, 2, 4, 6, 8, 12, 24, 48, 72],
      "日內": [1, 3, 5, 7, 10, 14, 15, 30],
      "日": [1, 3, 5, 7, 10, 14, 15, 30],
      "天": [1, 3, 5, 7, 10, 14, 15, 30],
      "週": [1, 2, 3, 4, 6, 8],
      "個月": [1, 2, 3, 6, 9, 12],
      "年": [1, 2, 3, 5, 10],
      "次": [1, 2, 3, 4, 5, 6],
      "人": [1, 2, 3, 4, 5, 6]
    };
    const pool = (candidatesByUnit[unit] || [n + 1, n + 2, n * 2, Math.max(1, n - 1)]).filter((x) => x !== n);
    const picked = shuffleArray(pool).slice(0, 3);
    while (picked.length < 3) {
      const extra = n + picked.length + 1;
      if (extra !== n && !picked.includes(extra)) picked.push(extra);
    }
    return picked.map((v) => `${v}${unit}`);
  }

  function makeOppositeAction(action) {
    const swaps = [
      [/不得/g, "得視情形逕行"],
      [/嚴禁/g, "得暫時開放"],
      [/切勿/g, "得自行決定"],
      [/應立即/g, "得於事後補行"],
      [/應確實/g, "無須逐案"],
      [/應先/g, "無須事先"],
      [/應依規定/g, "得免依規定"],
      [/應/g, "無須"],
      [/務必/g, "得視人力斟酌"],
      [/須經/g, "無須經"],
      [/避免/g, "應優先安排"]
    ];
    for (const [re, rep] of swaps) {
      if (re.test(action)) {
        return action.replace(re, rep);
      }
    }
    return null;
  }

  function buildDynamicQuestion(item, distractorPool) {
    const raw = String(item.content || "").replace(/\s+/g, " ").trim();
    const sentences = raw.split(/[。；\n]/).map((s) => s.trim()).filter((s) => s.length >= 16 && s.length <= 95);
    const firstRef = item.docRef ? String(item.docRef).split("、")[0] : "";
    const fullSnippet = raw.length > 145 ? raw.slice(0, 143) + "…" : raw;
    const citation = `${item.ymLabel} ${item.group}${firstRef ? `／${firstRef}` : ""}`;

    // Pattern 1: 情境與實務處置理解題 (Situation -> Action)
    const actRe = /([^。；\n]{8,42})[，、]((?:應|不得|嚴禁|務必|須|切勿|避免)[^。；\n]{10,50})/;
    const actMatch = raw.match(actRe);
    if (actMatch && Math.random() < 0.65) {
      const situation = actMatch[1].replace(/^(重申|查|邇來|按|依|茲就|有關|針對|另|並|且)/, "").trim();
      const correctAct = actMatch[2].trim();
      const opposite = makeOppositeAction(correctAct);
      if (situation.length >= 8 && correctAct.length >= 10 && opposite && opposite !== correctAct) {
        const wrongActs = [opposite];
        const genericWrong = [
          "得由現場人員口頭決定後逕行辦理，無須留存紀錄",
          "得由當班人員視人力狀況自行免予執行",
          "應先交由雜役或視同作業收容人代為登記處理",
          "無須通報督導人員或陳報主管核可即可執行"
        ];
        // Also pull contrasting actions from other items in different categories
        for (const other of shuffleArray(distractorPool)) {
          if (other.id === item.id || other.category === item.category) continue;
          const om = String(other.content || "").replace(/\s+/g, " ").match(actRe);
          if (om && om[2] && om[2].length >= 12 && om[2].length <= 46 && !wrongActs.includes(om[2]) && om[2] !== correctAct) {
            wrongActs.push(om[2].trim());
            if (wrongActs.length >= 3) break;
          }
        }
        for (const gw of shuffleArray(genericWrong)) {
          if (wrongActs.length >= 3) break;
          if (!wrongActs.includes(gw)) wrongActs.push(gw);
        }
        if (wrongActs.length >= 3) {
          return {
            id: `dyn-${item.id}`,
            question: `實務情境理解：針對「${situation}」，依${item.group}宣達規定，下列執勤作法何者正確？`,
            options: [correctAct, wrongActs[0], wrongActs[1], wrongActs[2]],
            correctIndex: 0,
            citation,
            explanation: fullSnippet
          };
        }
      }
    }

    // Pattern 2: 關鍵期限／數值／頻率實務理解題
    const numRe = /(\d+)\s*(分鐘|小時|日內|日|天|週|個月|次|人)/;
    for (const s of shuffleArray(sentences)) {
      // Skip sentences that only match ROC dates or document numbers
      const cleaned = s.replace(/\d{2,3}年\d{1,2}月\d{1,2}日/g, "").replace(/第\d+號/g, "");
      const nm = cleaned.match(numRe);
      if (!nm) continue;
      const targetToken = nm[0];
      const numVal = nm[1];
      const unit = nm[2];
      const distractors = buildNumericDistractors(numVal, unit);
      if (!distractors) continue;
      const masked = s.replace(targetToken, "【　　】");
      if (masked === s) continue;
      return {
        id: `dyn-${item.id}`,
        question: `實務規範理解（${item.group}）：「${masked}」請問【　　】內應填入下列何者？`,
        options: [`${numVal}${unit}`, ...distractors],
        correctIndex: 0,
        citation,
        explanation: fullSnippet
      };
    }

    return null;
  }

  function generateQuizQuestions(count, focusMode) {
    const secItems = allItems.filter((it) => it.group === "安全督導組" && String(it.content || "").length >= 32);
    const otherItems = allItems.filter((it) => it.group !== "安全督導組" && String(it.content || "").length >= 32);
    const distractorPool = secItems.concat(otherItems);

    const curatedPool = shuffleArray(quizBank).map((q) => ({ ...q, _key: `cur-${q.id}` }));
    const secPool = shuffleArray(secItems);
    const otherPool = shuffleArray(otherItems);

    // Prioritize unseen items first so every round feels fresh
    const sortUnseenFirst = (arr, keyFn) => {
      const unseen = arr.filter((x) => !recentQuizKeys.has(keyFn(x)));
      const seen = arr.filter((x) => recentQuizKeys.has(keyFn(x)));
      return unseen.concat(seen);
    };

    const orderedCurated = sortUnseenFirst(curatedPool, (q) => q._key);
    const orderedSec = sortUnseenFirst(secPool, (it) => `dyn-${it.id}`);
    const orderedOther = sortUnseenFirst(otherPool, (it) => `dyn-${it.id}`);

    const picked = [];
    const usedKeys = new Set();

    // Target split:
    // security_only -> 100% 安全督導組 (up to ~20% from curated core, 80%+ dynamic from 531 items)
    // weighted_all  -> ~80% 安全督導組 + ~20% 其他四組
    const otherQuota = focusMode === "weighted_all" ? Math.max(1, Math.round(count * 0.2)) : 0;
    const secQuota = count - otherQuota;
    const curatedQuota = Math.min(orderedCurated.length, Math.max(1, Math.floor(secQuota * 0.2)));

    for (const q of orderedCurated) {
      if (picked.length >= curatedQuota) break;
      if (!usedKeys.has(q._key)) {
        usedKeys.add(q._key);
        recentQuizKeys.add(q._key);
        picked.push(q);
      }
    }

    for (const it of orderedSec) {
      if (picked.length >= secQuota) break;
      const k = `dyn-${it.id}`;
      if (usedKeys.has(k)) continue;
      const q = buildDynamicQuestion(it, distractorPool);
      if (q) {
        usedKeys.add(k);
        recentQuizKeys.add(k);
        picked.push(q);
      }
    }

    for (const it of orderedOther) {
      if (picked.length >= count) break;
      const k = `dyn-${it.id}`;
      if (usedKeys.has(k)) continue;
      const q = buildDynamicQuestion(it, distractorPool);
      if (q) {
        usedKeys.add(k);
        recentQuizKeys.add(k);
        picked.push(q);
      }
    }

    // Reset history if pool is nearly exhausted
    if (recentQuizKeys.size > 450) {
      recentQuizKeys.clear();
    }

    return shuffleArray(picked).map(prepareQuestion);
  }

  function prepareQuestion(q) {
    const indexedOpts = (q.options || []).map((text, idx) => ({
      text,
      isCorrect: idx === q.correctIndex
    }));
    const shuffledOpts = shuffleArray(indexedOpts);
    return {
      ...q,
      shuffledOpts
    };
  }

  function renderQuizStart() {
    const secCount = allItems.filter((it) => it.group === "安全督導組").length;
    quizBodyEl.innerHTML = `
      <p>題庫結合 <strong>${quizBank.length} 題精選核心題</strong> 與 <strong>${secCount} 則安全督導組實務條文</strong>即時動態出題，每次抽選題目與選項皆完全隨機不重複！</p>
      <div style="margin: 12px 0 6px; font-weight: 700; color: var(--navy-800); font-size: 13.5px;">選擇出題範圍：</div>
      <div style="display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px;">
        <button type="button" class="group-pill ${quizState.focusMode === "security_only" ? "active" : ""}" data-focus="security_only">🛡️ 安全督導組專題（100% 安全督導）</button>
        <button type="button" class="group-pill ${quizState.focusMode === "weighted_all" ? "active" : ""}" data-focus="weighted_all">📋 綜合測驗（安全督導 80% ＋ 其他組 20%）</button>
      </div>
      <div class="quiz-mode-grid">
        <button type="button" class="quiz-mode-btn" data-count="5">
          <strong>快速隨堂測驗（5 題）</strong>
          <span>動態隨機抽選 5 題，約 1 分鐘完成</span>
        </button>
        <button type="button" class="quiz-mode-btn" data-count="10">
          <strong>標準實務測驗（10 題）</strong>
          <span>動態隨機抽選 10 題，檢視執勤重點</span>
        </button>
        <button type="button" class="quiz-mode-btn" data-count="15">
          <strong>進階深度測驗（15 題）</strong>
          <span>全面抽選 15 題，強化法規熟稔度</span>
        </button>
      </div>
    `;

    quizBodyEl.querySelectorAll("[data-focus]").forEach((btn) => {
      btn.addEventListener("click", () => {
        quizState.focusMode = btn.getAttribute("data-focus") || "security_only";
        renderQuizStart();
      });
    });

    quizBodyEl.querySelectorAll(".quiz-mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const count = Number(btn.getAttribute("data-count")) || 5;
        startQuiz(count);
      });
    });
  }

  function startQuiz(count) {
    const picked = generateQuizQuestions(count, quizState.focusMode);
    quizState = {
      ...quizState,
      questions: picked,
      index: 0,
      score: 0,
      answered: false
    };
    renderQuizQuestion();
  }

  function renderQuizQuestion() {
    const q = quizState.questions[quizState.index];
    if (!q) {
      renderQuizSummary();
      return;
    }

    quizBodyEl.innerHTML = `
      <div class="quiz-progress">
        <span>第 ${quizState.index + 1} / ${quizState.questions.length} 題</span>
        <span>目前得分：${quizState.score}</span>
      </div>
      <div class="quiz-question">${escapeHtml(q.question)}</div>
      <div class="quiz-options">
        ${q.shuffledOpts
          .map(
            (opt, idx) => `
          <button type="button" class="quiz-opt" data-idx="${idx}">
            ${String.fromCharCode(65 + idx)}. ${escapeHtml(opt.text)}
          </button>
        `
          )
          .join("")}
      </div>
      <div id="quizFeedbackArea"></div>
    `;

    quizBodyEl.querySelectorAll(".quiz-opt").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (quizState.answered) return;
        quizState.answered = true;
        const chosenIdx = Number(btn.getAttribute("data-idx"));
        const chosen = q.shuffledOpts[chosenIdx];
        const isCorrect = Boolean(chosen && chosen.isCorrect);
        if (isCorrect) quizState.score += 1;

        quizBodyEl.querySelectorAll(".quiz-opt").forEach((optBtn, idx) => {
          optBtn.disabled = true;
          if (q.shuffledOpts[idx].isCorrect) {
            optBtn.classList.add("correct");
          } else if (idx === chosenIdx) {
            optBtn.classList.add("wrong");
          }
        });

        const feedbackArea = document.getElementById("quizFeedbackArea");
        const isLast = quizState.index + 1 >= quizState.questions.length;
        feedbackArea.innerHTML = `
          <div class="quiz-feedback">
            <div class="quiz-cite">${isCorrect ? "✅ 答對了！" : "❌ 答錯了"}｜依據：${escapeHtml(q.citation || "宣達事項彙整表")}</div>
            <div>${escapeHtml(q.explanation || "")}</div>
          </div>
          <div class="quiz-actions">
            <button type="button" id="nextQuizBtn" class="primary-btn">${isLast ? "查看測驗結果" : "下一題 →"}</button>
          </div>
        `;

        document.getElementById("nextQuizBtn").addEventListener("click", () => {
          quizState.index += 1;
          quizState.answered = false;
          renderQuizQuestion();
        });
      });
    });
  }

  function renderQuizSummary() {
    const total = quizState.questions.length;
    const rate = total ? Math.round((quizState.score / total) * 100) : 0;
    quizBodyEl.innerHTML = `
      <div class="quiz-summary-box">
        <div>本次測驗完成！</div>
        <div class="quiz-score-big">${quizState.score} / ${total} 題（${rate}%）</div>
        <p>${rate >= 80 ? "表現優異，已熟稔各項宣達重點！" : "建議可再針對錯誤條目回到系統查詢複習。"}</p>
        <div class="quiz-actions" style="justify-content:center;">
          <button type="button" id="retryQuizBtn" class="primary-btn">再抽一輪新題目</button>
        </div>
      </div>
    `;
    document.getElementById("retryQuizBtn").addEventListener("click", renderQuizStart);
  }

  // Event Listeners
  // 搜尋：150ms debounce，且輸入法（注音、倉頡…）組字中不觸發搜尋，選字完成才查詢
  let searchTimer = null;
  let composing = false;

  function applySearchNow() {
    clearTimeout(searchTimer);
    searchTimer = null;
    state.query = searchInputEl.value;
    clearSearchBtnEl.hidden = !state.query;
    renderAll();
  }

  function scheduleSearch() {
    clearSearchBtnEl.hidden = !searchInputEl.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(applySearchNow, 150);
  }

  searchInputEl.addEventListener("compositionstart", () => {
    composing = true;
  });
  searchInputEl.addEventListener("compositionend", () => {
    composing = false;
    scheduleSearch();
  });
  searchInputEl.addEventListener("input", (e) => {
    if (composing || e.isComposing) return;
    scheduleSearch();
  });

  clearSearchBtnEl.addEventListener("click", () => {
    searchInputEl.value = "";
    state.query = "";
    clearSearchBtnEl.hidden = true;
    renderAll();
    searchInputEl.focus();
  });

  yearSelectEl.addEventListener("change", () => {
    state.year = yearSelectEl.value;
    renderAll();
  });

  monthSelectEl.addEventListener("change", () => {
    state.month = monthSelectEl.value;
    renderAll();
  });

  sortSelectEl.addEventListener("change", () => {
    state.sort = sortSelectEl.value;
    renderResults();
  });

  resetFiltersBtnEl.addEventListener("click", () => {
    state.group = "all";
    state.category = "all";
    state.year = "all";
    state.month = "all";
    state.query = "";
    state.sort = "desc";
    searchInputEl.value = "";
    yearSelectEl.value = "all";
    monthSelectEl.value = "all";
    sortSelectEl.value = "desc";
    clearSearchBtnEl.hidden = true;
    renderAll();
  });

  hotChipsEl.querySelectorAll(".hot-chip").forEach((chip) => {
    chip.addEventListener("click", () => {
      const kw = chip.getAttribute("data-kw") || "";
      searchInputEl.value = kw;
      state.query = kw;
      clearSearchBtnEl.hidden = !kw;
      renderAll();
    });
  });

  mobileMenuBtnEl.addEventListener("click", () => {
    mobileDrawerEl.hidden = false;
  });

  closeDrawerBtnEl.addEventListener("click", () => {
    mobileDrawerEl.hidden = true;
  });

  mobileDrawerEl.addEventListener("click", (e) => {
    if (e.target === mobileDrawerEl) mobileDrawerEl.hidden = true;
  });

  function openQuiz() {
    renderQuizStart();
    quizModalEl.hidden = false;
  }

  openQuizBtnEl.addEventListener("click", openQuiz);
  mobileQuizBtnEl.addEventListener("click", openQuiz);
  closeQuizBtnEl.addEventListener("click", () => {
    quizModalEl.hidden = true;
  });
  quizModalEl.addEventListener("click", (e) => {
    if (e.target === quizModalEl) quizModalEl.hidden = true;
  });

  function startLiveClock() {
    const clockEl = document.getElementById("liveClock");
    if (!clockEl) return;
    const pad = (n) => String(n).padStart(2, "0");
    const update = () => {
      const now = new Date();
      const dateStr = `${now.getFullYear()}/${pad(now.getMonth() + 1)}/${pad(now.getDate())}`;
      const timeStr = `${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
      clockEl.innerHTML = `<span class="clock-date">${dateStr}</span><span class="clock-time">${timeStr}</span>`;
    };
    update();
    setInterval(update, 1000);
  }

  // Boot
  const printResultsBtnEl = document.getElementById("printResultsBtn");
  if (printResultsBtnEl) {
    printResultsBtnEl.addEventListener("click", () => {
      window.print();
    });
  }

  initHeaderAndSelects();
  startLiveClock();
  renderAll();
})();
