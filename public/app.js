import { prepareAudio, playAudio, stopAudio, getAccent, setAccent } from "./voice.js?v=8";
const BASE = location.pathname.includes("/review") ? "/review" : "";
const API = `${BASE}/api`;

const state = {
  role: null,
  authDisabled: false,
  page: "home",
  loginRole: "child",
  dashboard: null,
  review: null,
  reviewIndex: 0,
  reviewPhase: "write",
  reviewRatings: {},
  reviewAudioUsed: {},
  reviewResult: null,
  submittingReview: false,
  completed: 0,
  initialTotal: 0,
  items: [],
  history: [],
  editing: null
};

const RATING_LABELS = {
  again: "没写出来",
  hard: "有小错误",
  good: "全部写对",
  easy: "又快又准"
};

const app = document.querySelector("#app");
const toast = document.querySelector("#toast");

function escapeHtml(value = "") {
  return String(value).replace(/[&<>'"]/g, (char) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  })[char]);
}

function icon(name, className = "icon") {
  return `<i data-lucide="${name}" class="${className}"></i>`;
}

function hydrateIcons() {
  window.lucide?.createIcons({ attrs: { "aria-hidden": "true" } });
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(showToast.timer);
  showToast.timer = setTimeout(() => toast.classList.remove("show"), 2200);
}

async function request(path, options = {}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: { "Content-Type": "application/json", ...(options.headers || {}) }
  });
  if (response.status === 401 && path !== "/auth/login") {
    state.role = null;
    renderLogin();
    throw new Error("登录已过期");
  }
  const body = response.status === 204 ? null : await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body?.error || "请求失败");
  return body;
}

function renderLogin() {
  const parent = state.loginRole === "parent";
  app.innerHTML = `
    <main class="login-page">
      <section class="login-story">
        <div class="login-story-content">
          <div class="brand"><span class="brand-mark">${icon("sparkles")}</span><span>小小复习家</span></div>
          <h1>每天一点，<br>记得更久。</h1>
          <p>把学过的单词和句子，在刚刚要忘记的时候再想起来。</p>
        </div>
      </section>
      <section class="login-panel">
        <form class="login-form" id="login-form">
          <h2>${parent ? "家长登录" : "开始今天的复习"}</h2>
          <p>${parent ? "管理学习内容和查看进度" : "准备好了就输入家庭口令"}</p>
          <div class="segmented" role="tablist">
            <button class="segment ${parent ? "" : "active"}" type="button" data-login-role="child">孩子模式</button>
            <button class="segment ${parent ? "active" : ""}" type="button" data-login-role="parent">家长模式</button>
          </div>
          <div class="field">
            <label for="pin">${parent ? "家长口令" : "家庭口令"}</label>
            <input id="pin" name="pin" type="password" inputmode="numeric" autocomplete="current-password" required autofocus />
          </div>
          <p class="error-text" id="login-error"></p>
          <button class="button wide" type="submit">${icon("arrow-right")}${parent ? "进入管理" : "出发"}</button>
        </form>
      </section>
    </main>`;

  document.querySelectorAll("[data-login-role]").forEach((button) => {
    button.addEventListener("click", () => {
      state.loginRole = button.dataset.loginRole;
      renderLogin();
    });
  });
  document.querySelector("#login-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const error = document.querySelector("#login-error");
    error.textContent = "";
    try {
      const result = await request("/auth/login", {
        method: "POST",
        body: JSON.stringify({ role: state.loginRole, pin: new FormData(event.currentTarget).get("pin") })
      });
      state.role = result.role;
      state.page = result.role === "parent" ? "admin" : "home";
      await navigate(state.page);
    } catch (err) {
      error.textContent = err.message;
    }
  });
  hydrateIcons();
}

function shell(content, active = state.page, hideNav = false) {
  const parentNav = state.role === "parent";
  return `
    <div class="shell">
      <header class="topbar">
        <div class="brand"><span class="brand-mark">${icon("sparkles")}</span><span>小小复习家</span></div>
        <div class="top-actions"><span class="role-pill">${state.authDisabled ? "家庭试用版" : (parentNav ? "家长模式" : "孩子模式")}</span>${state.authDisabled ? "" : `<button class="icon-button" id="logout" title="退出登录" aria-label="退出登录">${icon("log-out")}</button>`}</div>
      </header>
      <main class="content">${content}</main>
      ${hideNav ? "" : `<nav class="bottom-nav" aria-label="主导航">
        <button class="nav-button ${active === "home" ? "active" : ""}" data-page="home" aria-label="首页">${icon("home")}<span>首页</span></button>
        <button class="nav-button ${active === "review" ? "active" : ""}" data-review="daily" aria-label="复习">${icon("book-open-check")}<span>复习</span></button>
        <button class="nav-button ${active === "history" ? "active" : ""}" data-page="history" aria-label="记录">${icon("history")}<span>记录</span></button>
        <button class="nav-button ${active === "admin" ? "active" : ""}" data-page="admin" aria-label="${parentNav ? "内容" : "进度"}">${icon(parentNav ? "settings-2" : "bar-chart-3")}<span>${parentNav ? "内容" : "进度"}</span></button>
      </nav>`}
    </div>`;
}

function bindShell() {
  document.querySelector("#logout")?.addEventListener("click", async () => {
    await request("/auth/logout", { method: "POST" });
    state.role = null;
    renderLogin();
  });
  document.querySelectorAll("[data-page]").forEach((button) => button.addEventListener("click", () => navigate(button.dataset.page)));
  document.querySelectorAll("[data-review]").forEach((button) => button.addEventListener("click", () => startReview(button.dataset.review)));
  document.querySelectorAll("[data-progress]").forEach((button) => button.addEventListener("click", () => renderProgress(button.dataset.progress)));
  hydrateIcons();
}

async function renderHome() {
  state.dashboard = await request("/dashboard");
  const d = state.dashboard;
  const todayDone = d.daily_remaining === 0;
  const todayMode = todayDone ? "extra" : "daily";
  const backlogText = Number(d.due) > 0
    ? "其余已到期内容由系统分批安排，不需要今天全部完成。"
    : "目前没有积压，按今天的安排完成即可。";
  app.innerHTML = shell(`
    <section class="welcome-band">
      <div>
        <h1>${todayDone ? "今天的任务完成了" : "准备好唤醒记忆了吗？"}</h1>
        <p>${todayDone ? `今天已经完成 ${d.reviewed_today} 题。${backlogText}` : `今天还需完成 ${d.daily_remaining} 题，每天最多 ${d.daily_limit} 题。${backlogText}`}</p>
      </div>
      <div class="progress-orbit"><div><strong>${d.reviewed_today}</strong><span>今日完成</span></div></div>
    </section>
    <section class="stats-grid" aria-label="学习统计">
      <button class="stat" data-review="${todayMode}" aria-label="${todayDone ? "再复习一组" : "开始今日默写"}">${icon("calendar-clock")}<strong>${d.daily_remaining}</strong><span>${todayDone ? "规定任务已完成，可加练" : "今日还需完成"}</span></button>
      <button class="stat" data-progress="mastered" aria-label="查看稳定掌握内容">${icon("badge-check")}<strong>${d.mastered}</strong><span>稳定掌握</span></button>
      <button class="stat" data-progress="needs_practice" aria-label="查看需要加强内容">${icon("rotate-ccw")}<strong>${d.needs_practice}</strong><span>需要加强</span></button>
      <button class="stat" data-page="history" aria-label="查看本周复习记录">${icon("chart-no-axes-column-increasing")}<strong>${d.reviewed_week}</strong><span>本周已复习</span></button>
    </section>
    <section class="action-list">
      <article class="action-panel primary">
        <div><h2>今日默写</h2><p>每天最多 ${d.daily_limit} 题，看中文写英文，全部写完后再一起批改。</p></div>
        <button class="button" data-review="${todayMode}">${icon(todayDone ? "refresh-cw" : "play")}${todayDone ? "再复习一组" : "开始"}</button>
      </article>
      <article class="action-panel">
        <div><h2>周末复习</h2><p>优先复习本周错题、薄弱项和到期内容。</p></div>
        <button class="button secondary" data-review="weekend">${icon("trophy")}进入</button>
      </article>
    </section>
  `, "home");
  bindShell();
}

async function startReview(mode) {
  stopAudio();
  state.page = "review";
  state.review = await request(`/review/session?mode=${mode}`);
  await prepareAudio(state.review.items);
  state.reviewIndex = 0;
  state.reviewPhase = "write";
  state.reviewRatings = {};
  state.reviewAudioUsed = {};
  state.reviewResult = null;
  state.submittingReview = false;
  state.completed = 0;
  state.initialTotal = state.review.items.length;
  renderReview();
}

function renderReview() {
  stopAudio();
  const items = state.review?.items || [];
  if (!items.length) return renderReviewDone();
  if (state.reviewPhase === "mark") return renderMarking();
  const item = items[state.reviewIndex];
  const current = state.reviewIndex + 1;
  const progress = Math.round((current / Math.max(state.initialTotal, 1)) * 100);
  const typeName = item.item_type === "sentence" ? "句子" : "单词";
  const isLast = state.reviewIndex === items.length - 1;
  app.innerHTML = shell(`
    <section class="review-wrap">
      <div class="review-toolbar"><div class="review-toolbar-main"><button class="icon-button" id="exit-review" title="返回主页" aria-label="返回主页">${icon("house")}</button><span class="review-count">${reviewModeLabel(state.review.mode)} · ${current}/${state.initialTotal}</span></div><span class="phase-pill">先写，暂不看答案</span></div>
      <div class="progress-track"><span style="width:${progress}%"></span></div>
      <article class="study-card ${item.item_type}">
        <div class="study-tag">${typeName} · 看中文写英文${item.unit_name ? ` · ${escapeHtml(item.unit_name)}` : ""}</div>
        <h1 class="study-prompt">${escapeHtml(item.prompt)}</h1>
        <div class="voice-panel">${accentPicker()}${audioButtons(state.reviewIndex, true)}</div>
        <p class="audio-rule"><b id="heard">${state.reviewAudioUsed[item.id] ? "已听提示 · " : ""}</b>听过后，本题最高按“全部写对”记录。</p>
        <p class="write-instruction">把英文写在本子上，全部写完后再一起对答案。</p>
      </article>
      <div class="write-nav">
        <button class="button secondary" id="previous" ${state.reviewIndex === 0 ? "disabled" : ""}>${icon("arrow-left")}上一题</button>
        <button class="button" id="next">${isLast ? `${icon("clipboard-check")}全部写完，开始批改` : `下一题${icon("arrow-right")}`}</button>
      </div>
    </section>
  `, "review");
  bindShell();
  bindReviewExit();
  bindAudio(true);
  document.querySelector("#previous")?.addEventListener("click", () => {
    state.reviewIndex = Math.max(0, state.reviewIndex - 1);
    renderReview();
  });
  document.querySelector("#next")?.addEventListener("click", () => {
    if (isLast) {
      state.reviewPhase = "mark";
      window.scrollTo({ top: 0, behavior: "instant" });
    } else {
      state.reviewIndex += 1;
    }
    renderReview();
  });
}

function accentPicker() {
  return `<div class="accent-picker" role="group" aria-label="英语口音">
    ${[["en-GB", "英式"], ["en-US", "美式"]].map(([lang, label]) =>
      `<button type="button" data-accent="${lang}" aria-pressed="${getAccent() === lang}">${label}</button>`).join("")}
  </div>`;
}

function audioButtons(index, hint = false) {
  return `<div class="listen-pair" role="group" aria-label="第 ${index+1} 题发音">
    <button type="button" ${hint ? 'id="audio-hint"' : ''} data-speak="${index}" aria-label="常速播放第 ${index+1} 题${hint ? '提示' : ''}">${icon('volume-2')}${hint ? '听提示' : '常速'}</button>
    <button type="button" data-speak="${index}" data-slow aria-label="慢速播放第 ${index+1} 题${hint ? '提示' : ''}">${icon('turtle')}慢速</button>
  </div>`;
}

function bindAudio(hint) {
  const choices = app.querySelectorAll('[data-accent]');
  choices.forEach(button => button.onclick = () => {
    setAccent(button.dataset.accent);
    choices.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.accent === getAccent())));
  });
  app.querySelectorAll('[data-speak]').forEach(button => button.onclick = () => {
    const item = state.review.items[Number(button.dataset.speak)];
    playAudio(item, button, showToast, () => {
      if (!hint) return;
      state.reviewAudioUsed[item.id] = true;
      document.querySelector('#heard').textContent = '已听提示 · ';
    });
  });
}

function renderMarking() {
  const items = state.review.items;
  const selected = Object.keys(state.reviewRatings).length;
  app.innerHTML = shell(`
    <section class="marking-wrap">
      <div class="page-head marking-head">
        <div><h1>一起批改</h1><p>对照本子检查。有错误时先认真订正一遍，再选择结果。</p></div>
        <div class="marking-head-actions"><span class="marking-count" id="marking-count">已评 ${selected}/${items.length}</span><button class="icon-button" id="exit-review" title="返回主页" aria-label="返回主页">${icon("house")}</button></div>
      </div>
      <div class="marking-voice">${accentPicker()}<small>批改时重听不影响评分</small></div>
      <div class="marking-list">
        ${items.map((item, index) => `
          <article class="marking-item" data-marking-item="${item.id}">
            <div class="marking-answer">
              <span class="marking-number">${index + 1}</span>
              <div><span>${escapeHtml(item.prompt)}</span><strong>${escapeHtml(item.answer)}</strong>${item.notes ? `<small>${escapeHtml(item.notes)}</small>` : ""}</div>
              ${audioButtons(index)}
            </div>
            ${state.reviewAudioUsed[item.id] ? `<div class="audio-used-note">${icon("ear")}默写时使用过发音提示，本题不能选择“又快又准”。</div>` : ""}
            <div class="rating-grid compact" role="group" aria-label="第 ${index + 1} 题掌握情况">
              <button class="rating again ${state.reviewRatings[item.id] === "again" ? "selected" : ""}" data-item-id="${item.id}" data-rating="again" aria-pressed="${state.reviewRatings[item.id] === "again"}">没写出来<small>明天再练</small></button>
              <button class="rating hard ${state.reviewRatings[item.id] === "hard" ? "selected" : ""}" data-item-id="${item.id}" data-rating="hard" aria-pressed="${state.reviewRatings[item.id] === "hard"}">有小错误<small>订正一遍</small></button>
              <button class="rating good ${state.reviewRatings[item.id] === "good" ? "selected" : ""}" data-item-id="${item.id}" data-rating="good" aria-pressed="${state.reviewRatings[item.id] === "good"}">全部写对<small>正常推进</small></button>
              <button class="rating easy ${state.reviewRatings[item.id] === "easy" ? "selected" : ""}" data-item-id="${item.id}" data-rating="easy" aria-pressed="${state.reviewRatings[item.id] === "easy"}" ${state.reviewAudioUsed[item.id] ? "disabled" : ""}>又快又准<small>${state.reviewAudioUsed[item.id] ? "已使用提示" : "延长间隔"}</small></button>
            </div>
          </article>
        `).join("")}
      </div>
      <div class="marking-submit">
        <span id="marking-help">${selected === items.length ? "全部批改完成，可以提交了。" : `还有 ${items.length - selected} 题没有选择。`}</span>
        <button class="button" id="submit-marking" ${selected !== items.length || state.submittingReview ? "disabled" : ""}>${icon("check-check")}提交全部结果</button>
      </div>
    </section>
  `, "review", true);
  bindShell();
  bindReviewExit();
  bindAudio(false);
  document.querySelectorAll("[data-item-id]").forEach((button) => button.addEventListener("click", () => selectRating(button)));
  document.querySelector("#submit-marking")?.addEventListener("click", submitAllRatings);
}

function bindReviewExit() {
  document.querySelector("#exit-review")?.addEventListener("click", async () => {
    if (!confirm("本轮结果还没有提交，确定返回主页吗？")) return;
    await navigate("home");
  });
}

function selectRating(button) {
  if (button.disabled) return;
  const itemId = button.dataset.itemId;
  state.reviewRatings[itemId] = button.dataset.rating;
  const group = button.closest(".rating-grid");
  group.querySelectorAll("[data-rating]").forEach((choice) => {
    const selected = choice === button;
    choice.classList.toggle("selected", selected);
    choice.setAttribute("aria-pressed", String(selected));
  });
  const count = Object.keys(state.reviewRatings).length;
  document.querySelector("#marking-count").textContent = `已评 ${count}/${state.initialTotal}`;
  document.querySelector("#marking-help").textContent = count === state.initialTotal ? "全部批改完成，可以提交了。" : `还有 ${state.initialTotal - count} 题没有选择。`;
  document.querySelector("#submit-marking").disabled = count !== state.initialTotal;
}

async function submitAllRatings() {
  if (state.submittingReview || Object.keys(state.reviewRatings).length !== state.initialTotal) return;
  state.submittingReview = true;
  document.querySelector("#submit-marking").disabled = true;
  try {
    const reviews = state.review.items.map((item) => ({
      id: item.id,
      rating: state.reviewRatings[item.id],
      audioUsed: Boolean(state.reviewAudioUsed[item.id])
    }));
    state.reviewResult = await request("/review/batch", {
      method: "POST",
      body: JSON.stringify({ reviews, mode: state.review.mode })
    });
    state.completed = state.reviewResult.count;
    renderReviewDone();
  } catch (error) {
    state.submittingReview = false;
    showToast(error.message);
    renderMarking();
  }
}

function renderReviewDone() {
  stopAudio();
  const corrections = state.reviewResult?.corrections || 0;
  app.innerHTML = shell(`
    <section class="empty-state">
      <div class="empty-visual">${icon("party-popper", "icon icon-lg")}</div>
      <h2>${state.initialTotal ? "这轮默写和批改完成了" : "今天已经复习完了"}</h2>
      <p>${state.initialTotal ? `完成 ${state.completed} 题${corrections ? `，其中 ${corrections} 题已经订正，系统会优先安排再练。` : "，全部掌握得很好。"}` : "去玩一会儿吧，记忆也需要休息。"}</p>
      <button class="button" data-page="home">${icon("home")}返回首页</button>
    </section>
  `, "review");
  bindShell();
}

function reviewModeLabel(mode) {
  if (mode === "weekend") return "周末复习";
  if (mode === "extra") return "自主加练";
  return "今日默写";
}

async function renderProgress(filter) {
  const result = await request(`/progress/items?filter=${filter}`);
  const mastered = result.filter === "mastered";
  const title = mastered ? "稳定掌握" : "需要加强";
  const description = mastered ? "已进入较长复习间隔的内容。" : "曾经没写出来或需要重新巩固的内容。";
  app.innerHTML = shell(`
    <div class="page-head detail-head"><button class="icon-button" data-page="home" title="返回主页" aria-label="返回主页">${icon("arrow-left")}</button><div><h1>${title}</h1><p>${description} 共 ${result.items.length} 项。</p></div></div>
    <section class="progress-list">
      ${result.items.length ? result.items.map((item) => `<div class="progress-item">
        <div><strong>${escapeHtml(item.content)}</strong><span>${escapeHtml(item.translation)}${item.unit_name ? ` · ${escapeHtml(item.unit_name)}` : ""}</span></div>
        <div class="progress-meta"><span class="badge">阶段 ${Number(item.stage) + 1}</span><span class="badge">下次 ${escapeHtml(item.next_review)}</span>${item.last_rating ? `<span class="history-rating ${item.last_rating}">${RATING_LABELS[item.last_rating]}</span>` : ""}${item.last_audio_used ? `<span class="audio-mini">${icon("ear")}用过发音</span>` : ""}</div>
      </div>`).join("") : `<div class="empty-state"><div class="empty-visual">${icon(mastered ? "badge-check" : "rotate-ccw", "icon icon-lg")}</div><h2>目前没有${title}的内容</h2><p>完成更多复习后，这里会自动更新。</p></div>`}
    </section>
  `, "home");
  bindShell();
}

function formatReviewTime(value) {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "Asia/Shanghai",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date(value));
}

async function renderHistory() {
  const result = await request("/review/history");
  state.history = result.sessions || [];
  app.innerHTML = shell(`
    <div class="page-head"><h1>复习记录</h1><p>查看最近20次统一提交的批改结果。</p></div>
    <section class="history-list">
      ${state.history.length ? state.history.map((session, sessionIndex) => {
        const counts = Object.fromEntries(Object.keys(RATING_LABELS).map((rating) => [rating, session.items.filter((item) => item.rating === rating).length]));
        return `<details class="history-session" ${sessionIndex === 0 ? "open" : ""}>
          <summary>
            <div><strong>${formatReviewTime(session.reviewedAt)}</strong><span>${reviewModeLabel(session.mode)} · ${session.items.length}题</span></div>
            <div class="history-totals"><span class="history-total good">写对 ${counts.good + counts.easy}</span><span class="history-total hard">需加强 ${counts.again + counts.hard}</span>${icon("chevron-down")}</div>
          </summary>
          <div class="history-items">
            ${session.items.map((item, index) => `<div class="history-item">
              <span class="history-number">${index + 1}</span>
              <div class="history-content"><strong>${escapeHtml(item.content)}</strong><span>${escapeHtml(item.translation)}</span></div>
              <div class="history-result">
                <label class="sr-only" for="history-rating-${item.id}">调整 ${escapeHtml(item.content)} 的掌握情况</label>
                <select class="history-rating-select ${item.rating}" id="history-rating-${item.id}" data-history-rating="${item.id}" data-current-rating="${item.rating}" aria-label="调整 ${escapeHtml(item.content)} 的掌握情况">
                  ${Object.entries(RATING_LABELS).map(([rating, label]) => `<option value="${rating}" ${item.rating === rating ? "selected" : ""} ${item.audioUsed && rating === "easy" ? "disabled" : ""}>${label}</option>`).join("")}
                </select>
                ${item.adjustedAt ? `<small class="adjusted-note">${icon("pencil")}已手动修正</small>` : ""}
                ${item.audioUsed ? `<small>${icon("ear")}用过发音</small>` : ""}
              </div>
            </div>`).join("")}
          </div>
        </details>`;
      }).join("") : `<div class="empty-state"><div class="empty-visual">${icon("history", "icon icon-lg")}</div><h2>还没有复习记录</h2><p>完成一次统一批改后，结果会保存在这里。</p></div>`}
    </section>
  `, "history");
  bindShell();
  document.querySelectorAll("[data-history-rating]").forEach((select) => {
    select.addEventListener("change", () => updateHistoryRating(select));
  });
}

async function updateHistoryRating(select) {
  const previous = select.dataset.currentRating;
  const rating = select.value;
  if (rating === previous) return;
  select.disabled = true;
  try {
    const result = await request(`/review/history/${select.dataset.historyRating}`, {
      method: "PUT",
      body: JSON.stringify({ rating })
    });
    showToast(`已改为“${RATING_LABELS[result.rating]}”，复习计划已重新计算`);
    await renderHistory();
  } catch (error) {
    select.value = previous;
    select.disabled = false;
    showToast(error.message);
  }
}

async function renderAdmin() {
  if (state.role !== "parent") {
    app.innerHTML = shell(`
      <section class="empty-state"><div class="empty-visual">${icon("lock-keyhole", "icon icon-lg")}</div><h2>这里由家长管理</h2><p>退出孩子模式后，使用家长口令登录即可查看。</p></section>
    `, "admin");
    return bindShell();
  }
  state.items = await request("/items");
  const edit = state.editing;
  app.innerHTML = shell(`
    <div class="page-head"><h1>学习内容</h1><p>把当天学过的内容放进来，系统会从明天开始安排。</p></div>
    <section class="admin-layout">
      <form class="form-panel" id="item-form">
        <h2>${edit ? "编辑内容" : "新增内容"}</h2>
        <p class="panel-note">英文和中文解释是必填项。</p>
        <div class="inline-fields">
          <div class="field"><label for="item-type">类型</label><select id="item-type" name="itemType"><option value="word" ${edit?.item_type === "word" ? "selected" : ""}>单词</option><option value="sentence" ${edit?.item_type === "sentence" ? "selected" : ""}>句子</option></select></div>
          <div class="field"><label for="unit-name">单元</label><input id="unit-name" name="unitName" value="${escapeHtml(edit?.unit_name || "")}" placeholder="例如 Unit 2" /></div>
        </div>
        <div class="field"><label for="content">英文内容</label><input id="content" name="content" value="${escapeHtml(edit?.content || "")}" required /></div>
        <div class="field"><label for="translation">中文解释</label><input id="translation" name="translation" value="${escapeHtml(edit?.translation || "")}" required /></div>
        <div class="field"><label for="notes">提示或例句</label><textarea id="notes" name="notes">${escapeHtml(edit?.notes || "")}</textarea></div>
        <div class="form-actions"><button class="button" type="submit">${icon(edit ? "save" : "plus")}${edit ? "保存" : "添加"}</button>${edit ? `<button class="button secondary" id="cancel-edit" type="button">取消</button>` : ""}</div>
        <details class="import-box">
          <summary>批量导入</summary>
          <div class="field"><label for="batch">每行：英文 | 中文 | 提示</label><textarea id="batch" placeholder="apple | 苹果 | an apple\nHow are you? | 你好吗？"></textarea></div>
          <button class="button secondary small" id="batch-import" type="button">${icon("file-up")}导入这些内容</button>
        </details>
      </form>
      <section class="list-panel">
        <div class="list-head"><div><h2>内容库</h2><p class="panel-note">共 ${state.items.length} 项</p></div><input class="search-input" id="search" type="search" placeholder="搜索英文、中文或单元" /></div>
        <div class="item-list" id="item-list">${renderItemRows(state.items)}</div>
      </section>
    </section>
  `, "admin");
  bindShell();
  bindAdmin();
}

function renderItemRows(items) {
  if (!items.length) return `<div class="empty-state"><h2>还没有内容</h2><p>先添加今天学过的第一个单词吧。</p></div>`;
  return items.map((item) => `
    <article class="item-row">
      <div class="item-main"><strong>${escapeHtml(item.content)}</strong><span>${escapeHtml(item.translation)}${item.notes ? ` · ${escapeHtml(item.notes)}` : ""}</span><div class="item-meta"><span class="badge">${item.item_type === "sentence" ? "句子" : "单词"}</span><span class="badge">阶段 ${Number(item.stage) + 1}</span>${item.unit_name ? `<span class="badge">${escapeHtml(item.unit_name)}</span>` : ""}</div></div>
      <div class="row-actions"><button class="icon-button" data-edit="${item.id}" title="编辑" aria-label="编辑">${icon("pencil")}</button><button class="icon-button danger" data-delete="${item.id}" title="删除" aria-label="删除">${icon("trash-2")}</button></div>
    </article>`).join("");
}

function bindAdmin() {
  hydrateIcons();
  document.querySelector("#item-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (state.editing) {
        await request(`/items/${state.editing.id}`, { method: "PUT", body: JSON.stringify(data) });
        showToast("已保存修改");
      } else {
        await request("/items", { method: "POST", body: JSON.stringify(data) });
        showToast("已加入复习计划");
      }
      state.editing = null;
      await renderAdmin();
    } catch (error) { showToast(error.message); }
  });
  document.querySelector("#cancel-edit")?.addEventListener("click", () => { state.editing = null; renderAdmin(); });
  document.querySelector("#batch-import")?.addEventListener("click", importBatch);
  document.querySelector("#search").addEventListener("input", (event) => {
    const value = event.target.value.trim().toLowerCase();
    const filtered = state.items.filter((item) => [item.content, item.translation, item.unit_name].some((text) => text.toLowerCase().includes(value)));
    document.querySelector("#item-list").innerHTML = renderItemRows(filtered);
    bindRowActions();
    hydrateIcons();
  });
  bindRowActions();
}

function bindRowActions() {
  document.querySelectorAll("[data-edit]").forEach((button) => button.addEventListener("click", () => {
    state.editing = state.items.find((item) => String(item.id) === button.dataset.edit);
    renderAdmin();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }));
  document.querySelectorAll("[data-delete]").forEach((button) => button.addEventListener("click", async () => {
    const item = state.items.find((row) => String(row.id) === button.dataset.delete);
    if (!confirm(`确定删除“${item.content}”吗？`)) return;
    try {
      await request(`/items/${item.id}`, { method: "DELETE" });
      showToast("已删除");
      await renderAdmin();
    } catch (error) { showToast(error.message); }
  }));
}

async function importBatch() {
  const lines = document.querySelector("#batch").value.split("\n").map((line) => line.trim()).filter(Boolean);
  const items = lines.map((line) => {
    const [content, translation, notes = ""] = line.split("|").map((part) => part.trim());
    return { itemType: /[.!?]$/.test(content) || content.includes(" ") ? "sentence" : "word", content, translation, notes };
  }).filter((item) => item.content && item.translation);
  try {
    const result = await request("/items/import", { method: "POST", body: JSON.stringify({ items }) });
    showToast(`已导入 ${result.count} 项内容`);
    state.editing = null;
    await renderAdmin();
  } catch (error) { showToast(error.message); }
}

async function navigate(page) {
  stopAudio();
  state.page = page;
  state.editing = null;
  try {
    if (page === "admin") return await renderAdmin();
    if (page === "history") return await renderHistory();
    if (page === "review") return await startReview("daily");
    return await renderHome();
  } catch (error) { showToast(error.message); }
}

async function boot() {
  try {
    const me = await request("/me");
    state.role = me.role;
    state.authDisabled = Boolean(me.authDisabled);
    await navigate("home");
  } catch {
    renderLogin();
  }
  if ("serviceWorker" in navigator) {
    let refreshing = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (refreshing || state.page === 'review') return;
      refreshing = true;
      location.reload();
    });
    navigator.serviceWorker.register(`${BASE}/sw.js`, { updateViaCache: "none" })
      .then((registration) => registration.update())
      .catch(() => {});
  }
}

boot();
