/* =========================================================
   DoIt‑X — app.js
   SPA routing, theme switch, tasks (Todoist-like UX),
   robust validation, adaptive charts (donut + bars),
   non-overlapping dashboard, responsive behaviors
   ========================================================= */

const STORAGE_KEY = "dx_tasks_spa_v2";
const THEME_KEY = "dx_theme";
const SETTINGS_KEY = "dx_settings";
const HISTORY_KEY = "dx_history";

/* State */
let tasks = [];
let history = [];
let settings = {
  confirmDelete: true,
  compactCards: false,
  notifications: false,
};
let ui = {
  search: "",
  category: "",
  sort: "created",
  page: "page-tasks",
  selectedTaskId: null,
};

/* Persistence */
function saveTasks() { localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks)); }
function loadTasks() { tasks = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]"); }
function saveTheme(theme) { localStorage.setItem(THEME_KEY, theme); }
function loadTheme() { return localStorage.getItem(THEME_KEY) || "light"; }
function saveSettings() { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); }
function loadSettings() { const raw = localStorage.getItem(SETTINGS_KEY); settings = raw ? JSON.parse(raw) : settings; }
function saveHistory() { localStorage.setItem(HISTORY_KEY, JSON.stringify(history)); }
function loadHistory() { history = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); }

/* Utils */
const getEl = (id) => document.getElementById(id);
const uid = () => "t_" + Math.random().toString(36).slice(2, 10);
const nowISO = () => new Date().toISOString();
function pad2(n) { return String(n).padStart(2, "0"); }
function capitalize(s) { return s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : ""; }

function formatDate(iso) {
  if (!iso) return "No due date";
  const d = new Date(iso + "T00:00:00");
  return d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}
function formatTime(hm) {
  if (!hm) return "";
  const [h, m] = hm.split(":").map(Number);
  const d = new Date(); d.setHours(h, m);
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function isOverdue(task) {
  if (!task.dueDate) return false;
  const due = new Date(task.dueDate + "T" + (task.dueTime || "23:59") + ":59");
  const now = new Date();
  return !task.completed && due < now;
}

/* Alerts (toasts) */
function showAlert(message) {
  const area = getEl("alertArea"); if (!area) return;
  const node = document.createElement("div");
  node.className = "alert";
  node.textContent = message;
  area.appendChild(node);
  setTimeout(() => { node.style.opacity = "0"; node.style.transform = "translateY(6px)"; setTimeout(() => node.remove(), 180); }, 2200);
}

/* Theme switch */
function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  const label = getEl("themeLabel");
  const thumb = getEl("themeThumb");
  if (label) label.textContent = theme === "light" ? "Light" : "Dark";
  if (thumb) {
    thumb.style.left = theme === "light" ? "2px" : "26px";
    // Icon visibility
    const sun = document.getElementById("iconSun");
    const moon = document.getElementById("iconMoon");
    if (sun && moon) {
      sun.style.display = theme === "light" ? "block" : "none";
      moon.style.display = theme === "light" ? "none" : "block";
    }
  }
}
function toggleTheme() {
  const current = document.documentElement.getAttribute("data-theme");
  const next = current === "light" ? "dark" : "light";
  applyTheme(next); saveTheme(next);
  showAlert(`Theme: ${next}`);
}

/* Routing (hash + nav buttons) */
function showPage(id) {
  document.querySelectorAll("main .page").forEach(sec => sec.hidden = true);
  const node = document.getElementById(id); if (node) node.hidden = false;
  document.querySelectorAll(".nav-btn").forEach(btn => {
    const target = btn.dataset.target;
    btn.classList.toggle("active", target === id);
    btn.setAttribute("aria-current", target === id ? "page" : "false");
  });
  ui.page = id;

  // Render dashboard only when visible to avoid heavy painting
  if (id === "page-dashboard") { renderStats(); renderCharts(); renderTodayFocus(); }
  if (id === "page-settings") { renderHistoryList(); }
}
function initRouting() {
  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const target = btn.dataset.target;
      location.hash = target.replace("page-", "");
    });
  });
  window.addEventListener("hashchange", () => {
    const id = "page-" + (location.hash.replace("#", "") || "tasks");
    showPage(id);
  });
  const initial = "page-" + (location.hash.replace("#", "") || "tasks");
  showPage(initial);
}

/* Validation */
function isNameInvalid(name) {
  if (!name || !name.trim()) return true;
  const trimmed = name.trim();
  const digitsRatio = (trimmed.replace(/\D/g, "").length / trimmed.length);
  if (/^\d+$/.test(trimmed) || digitsRatio > 0.7) return true;
  if (trimmed.length < 3) return true;
  return false;
}

/* Natural input parser: @Category, #Priority, dates/times (today, tomorrow, next week, 24h or am/pm) */
function parseNaturalInput(text) {
  let name = text.trim();
  let dueDate = "", dueTime = "", category = "", priority = "", repeat = "", reminder = "";

  const catMatch = name.match(/@(\bWork|\bPersonal|\bHealth|\bFinance|\bStudy|\bProjects)\b/i);
  if (catMatch) { category = capitalize(catMatch[1]); name = name.replace(catMatch[0], "").trim(); }
  const priMatch = name.match(/#(Critical|High|Medium|Low)\b/i);
  if (priMatch) { priority = capitalize(priMatch[1]); name = name.replace(priMatch[0], "").trim(); }

  const remMatch = name.match(/\+remind\s+(at|5m|15m|1h)\b/i);
  if (remMatch) { reminder = remMatch[1].toLowerCase(); name = name.replace(remMatch[0], "").trim(); }
  if (/every day/i.test(name)) { repeat = "Daily"; name = name.replace(/every day/ig, "").trim(); }
  if (/every week/i.test(name)) { repeat = "Weekly"; name = name.replace(/every week/ig, "").trim(); }
  if (/every month/i.test(name)) { repeat = "Monthly"; name = name.replace(/every month/ig, "").trim(); }

  const today = new Date();
  if (/tomorrow\b/i.test(name)) { const d = new Date(today); d.setDate(today.getDate() + 1); dueDate = d.toISOString().slice(0,10); name = name.replace(/tomorrow/ig, "").trim(); }
  else if (/today\b/i.test(name)) { dueDate = today.toISOString().slice(0,10); name = name.replace(/today/ig, "").trim(); }
  else if (/next week\b/i.test(name)) { const d = new Date(today); d.setDate(today.getDate() + 7); dueDate = d.toISOString().slice(0,10); name = name.replace(/next week/ig, "").trim(); }
  else if (/next month\b/i.test(name)) { const d = new Date(today); d.setMonth(today.getMonth() + 1); dueDate = d.toISOString().slice(0,10); name = name.replace(/next month/ig, "").trim(); }

  const timeAtMatch = name.match(/\bat\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i);
  const timeSimpleMatch = name.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  const time24Match = name.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  let h, m, ampm;
  if (timeAtMatch) { h = +timeAtMatch[1]; m = timeAtMatch[2] ? +timeAtMatch[2] : 0; ampm = timeAtMatch[3]; name = name.replace(timeAtMatch[0], "").trim(); }
  else if (timeSimpleMatch) { h = +timeSimpleMatch[1]; m = timeSimpleMatch[2] ? +timeSimpleMatch[2] : 0; ampm = timeSimpleMatch[3]; name = name.replace(timeSimpleMatch[0], "").trim(); }
  else if (time24Match) { h = +time24Match[1]; m = +time24Match[2]; dueTime = pad2(h) + ":" + pad2(m); name = name.replace(time24Match[0], "").trim(); }
  if (ampm) { if (ampm.toLowerCase() === "pm" && h < 12) h += 12; if (ampm.toLowerCase() === "am" && h === 12) h = 0; dueTime = pad2(h) + ":" + pad2(m || 0); }

  return { name: name.trim(), dueDate, dueTime, category, priority, reminder, repeat };
}

/* Sorting/filtering */
function sortTasks(arr) {
  const compare = {
    created: (a, b) => new Date(b.createdAt) - new Date(a.createdAt),
    name: (a, b) => a.name.localeCompare(b.name),
    due: (a, b) => {
      const ad = a.dueDate ? new Date(a.dueDate + "T" + (a.dueTime || "23:59") + ":00") : null;
      const bd = b.dueDate ? new Date(b.dueDate + "T" + (b.dueTime || "23:59") + ":00") : null;
      if (ad && bd) return ad - bd; if (ad && !bd) return -1; if (!ad && bd) return 1; return 0;
    },
    category: (a, b) => (a.category || "").localeCompare(b.category || ""),
    priority: (a, b) => ({ Critical: 4, High: 3, Medium: 2, Low: 1, "": 0, null: 0 }[b.priority || ""] - ({ Critical: 4, High: 3, Medium: 2, Low: 1, "": 0, null: 0 }[a.priority || ""])),
  };
  return arr.slice().sort(compare[ui.sort]);
}
function filteredTasks() {
  return tasks.filter(t => {
    const s = ui.search.trim().toLowerCase();
    const matchesSearch = !s || t.name.toLowerCase().includes(s);
    const matchesCategory = !ui.category || t.category === ui.category;
    return matchesSearch && matchesCategory;
  });
}

/* Task rendering (Todoist‑like) */
function chip(text, extraCls = "") {
  const el = document.createElement("span");
  el.className = "meta-chip" + (extraCls ? " " + extraCls : "");
  el.textContent = text;
  return el;
}
function renderTaskItem(task) {
  const item = document.createElement("div");
  item.className = `task-item ${task.completed ? "completed" : ""}`;
  item.setAttribute("data-id", task.id);

  // Checkbox
  const checkWrap = document.createElement("div"); checkWrap.className = "task-check";
  const checkbox = document.createElement("div"); checkbox.className = `checkbox ${task.completed ? "completed" : ""}`;
  checkbox.innerHTML = `<svg viewBox="0 0 24 24"><path d="M20 6L9 17l-5-5" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/></svg>`;
  checkbox.addEventListener("click", () => toggleComplete(task.id));
  checkWrap.appendChild(checkbox);

  // Main
  const main = document.createElement("div"); main.className = "task-main";
  const title = document.createElement("div"); title.className = "task-title"; title.textContent = task.name;
  title.addEventListener("dblclick", () => { title.setAttribute("contenteditable", "true"); title.focus(); });
  title.addEventListener("blur", () => {
    const newName = title.textContent.trim();
    if (isNameInvalid(newName)) { title.textContent = task.name; title.removeAttribute("contenteditable"); showAlert("Task name must be meaningful."); return; }
    task.name = newName; saveTasks(); title.removeAttribute("contenteditable"); showAlert("Task updated");
    renderStatsIfDashboard();
  });
  title.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); title.blur(); } });

  const meta = document.createElement("div"); meta.className = "task-meta";
  const due = chip(task.dueDate ? `${formatDate(task.dueDate)} ${formatTime(task.dueTime)}` : "No due date", isOverdue(task) ? "overdue" : "");
  const cat = chip(task.category || "No category");
  const prio = chip(task.priority || "No priority");
  const rep = chip(task.repeat || "No repeat");
  const rem = chip(task.reminder ? `Reminder: ${task.reminder}` : "No reminder");
  [due, cat, prio, rep, rem].forEach(c => meta.appendChild(c));

  main.appendChild(title); main.appendChild(meta);

  // Actions
  const actions = document.createElement("div"); actions.className = "task-actions";
  const del = document.createElement("button"); del.className = "icon-action danger"; del.title = "Delete";
  del.innerHTML = `<svg viewBox="0 0 24 24"><path d="M9 3h6l1 2h4v2H4V5h4l1-2zm1 7h2v8h-2v-8zm4 0h2v8h-2v-8zM6 10h2v8H6v-8z" fill="currentColor"/></svg>`;
  del.addEventListener("click", () => deleteTask(task.id));

  actions.appendChild(del);

  item.appendChild(checkWrap);
  item.appendChild(main);
  item.appendChild(actions);

  return item;
}
function renderTasks() {
  const list = getEl("tasksList"); if (!list) return;
  list.innerHTML = "";
  const arr = sortTasks(filteredTasks());
  if (arr.length === 0) {
    const empty = document.createElement("div");
    empty.className = "panel";
    empty.textContent = "No tasks yet. Add one above.";
    list.appendChild(empty);
  } else {
    arr.forEach(t => list.appendChild(renderTaskItem(t)));
  }
  renderCounters();
  renderStatsIfDashboard();
}

/* Counters */
function renderCounters() {
  const total = tasks.length;
  const completed = tasks.filter(t => t.completed).length;
  const pending = total - completed;
  getEl("countTotal").textContent = total;
  getEl("countCompleted").textContent = completed;
  getEl("countPending").textContent = pending;
}

/* Actions: add, quick add, toggle, delete */
function addTaskFromForm(e) {
  e.preventDefault();
  const name = getEl("taskName").value.trim();
  if (isNameInvalid(name)) { showAlert("Enter a clear, meaningful task."); getEl("taskName").focus(); return; }

  const task = {
    id: uid(),
    name,
    dueDate: getEl("taskDue").value || "",
    dueTime: getEl("taskTime").value || "",
    category: getEl("taskCategory").value || "",
    priority: getEl("taskPriority").value || "",
    repeat: getEl("taskRepeat").value || "",
    reminder: getEl("taskReminder").value || "",
    completed: false,
    createdAt: nowISO(),
  };
  tasks.push(task); saveTasks(); renderTasks();
  showAlert("Task added");
  getEl("taskForm").reset();
}
function quickAdd() {
  const raw = getEl("taskName").value.trim();
  if (isNameInvalid(raw)) { showAlert("Provide a clear task sentence for Quick add."); getEl("taskName").focus(); return; }
  const p = parseNaturalInput(raw);
  if (!p.name) { showAlert("Could not parse task name."); return; }
  const task = {
    id: uid(),
    name: p.name,
    dueDate: p.dueDate,
    dueTime: p.dueTime,
    category: p.category,
    priority: p.priority,
    repeat: p.repeat,
    reminder: p.reminder,
    completed: false,
    createdAt: nowISO(),
  };
  tasks.push(task); saveTasks(); renderTasks();
  showAlert("Task added via Quick add");
  getEl("taskForm").reset();
}
function toggleComplete(id) {
  const idx = tasks.findIndex(t => t.id === id); if (idx === -1) return;
  const task = tasks[idx]; task.completed = !task.completed;

  // Auto-schedule next repeat occurrence
  if (task.completed && task.repeat && task.dueDate) {
    const d = new Date(task.dueDate + "T00:00:00");
    if (task.repeat === "Daily") d.setDate(d.getDate() + 1);
    if (task.repeat === "Weekly") d.setDate(d.getDate() + 7);
    if (task.repeat === "Monthly") d.setMonth(d.getMonth() + 1);
    task.dueDate = d.toISOString().slice(0,10);
    task.completed = false;
    showAlert("Next occurrence scheduled");
  } else {
    showAlert(task.completed ? "Marked completed" : "Marked pending");
  }

  saveTasks(); renderTasks();
}
function deleteTask(id) {
  const t = tasks.find(x => x.id === id); if (!t) return;
  if (settings.confirmDelete) { const ok = confirm(`Delete task: "${t.name}"?`); if (!ok) return; }
  tasks = tasks.filter(x => x.id !== id); saveTasks(); renderTasks();
  showAlert("Task deleted");
}

/* Filters & sort bindings */
function bindCategoryTabs() {
  document.querySelectorAll(".category-tabs .tab").forEach(tab => {
    tab.addEventListener("click", () => {
      document.querySelectorAll(".category-tabs .tab").forEach(t => t.classList.remove("active"));
      tab.classList.add("active");
      ui.category = tab.getAttribute("data-cat");
      renderTasks();
    });
  });
}
function bindSort() {
  const sortSelect = getEl("sortSelect");
  if (sortSelect) sortSelect.addEventListener("change", (e) => { ui.sort = e.target.value; renderTasks(); });
}

/* Dashboard stats */
function renderStats() {
  const total = tasks.length;
  const completed = tasks.filter(t => t.completed).length;
  const pending = total - completed;
  const overdue = tasks.filter(t => isOverdue(t)).length;
  const completionPct = total ? Math.round((completed / total) * 100) : 0;

  getEl("statTotal").textContent = total;
  getEl("statCompleted").textContent = completed;
  getEl("statPending").textContent = pending;
  getEl("statOverdue").textContent = overdue;
  getEl("statCompletion").textContent = `${completionPct}%`;
}

/* Charts: donut (category), bars (priority) */
function getComputedColor(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
function renderDonut(canvas, values, colors) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0,0,canvas.width,canvas.height);
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  const radius = Math.min(cx, cy) - 12;
  const inner = radius * 0.62;

  const total = values.reduce((a,b) => a + b, 0) || 1;
  let start = -Math.PI / 2;

  values.forEach((v, i) => {
    const angle = (v / total) * Math.PI * 2;
    const end = start + angle;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.arc(cx, cy, radius, start, end);
    ctx.closePath();
    ctx.fillStyle = colors[i];
    ctx.fill();

    // Inner cutout
    ctx.globalCompositeOperation = "destination-out";
    ctx.beginPath();
    ctx.arc(cx, cy, inner, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = "source-over";

    start = end;
  });

  // Center text
  ctx.fillStyle = getComputedColor("--text");
  ctx.font = "600 16px Inter";
  const sum = values.reduce((a,b)=>a+b,0);
  ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText(`${sum} tasks`, cx, cy);
}
function renderBars(canvas, labels, values, colors) {
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0,0,canvas.width,canvas.height);
  const padding = { left: 40, right: 20, top: 20, bottom: 40 };
  const w = canvas.width - padding.left - padding.right;
  const h = canvas.height - padding.top - padding.bottom;

  const max = Math.max(1, ...values);
  const barW = Math.max(20, Math.floor(w / (values.length * 1.8)));
  const gap = Math.floor((w - barW * values.length) / (values.length - 1 || 1));

  // Axes baseline
  ctx.strokeStyle = getComputedColor("--border");
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(padding.left, padding.top + h);
  ctx.lineTo(padding.left + w, padding.top + h);
  ctx.stroke();

  // Bars
  values.forEach((val, i) => {
    const x = padding.left + i * (barW + gap);
    const bh = Math.round((val / max) * h);
    const y = padding.top + h - bh;

    // Rounded rectangle bar
    const r = 8;
    ctx.fillStyle = colors[i];
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + barW - r, y);
    ctx.quadraticCurveTo(x + barW, y, x + barW, y + r);
    ctx.lineTo(x + barW, y + bh - r);
    ctx.quadraticCurveTo(x + barW, y + bh, x + barW - r, y + bh);
    ctx.lineTo(x + r, y + bh);
    ctx.quadraticCurveTo(x, y + bh, x, y + bh - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
    ctx.fill();

    // Label
    ctx.fillStyle = getComputedColor("--text-dim");
    ctx.font = "600 12px Inter";
    ctx.textAlign = "center";
    ctx.fillText(labels[i], x + barW / 2, padding.top + h + 20);
    ctx.fillText(val.toString(), x + barW / 2, y - 12);
  });
}
function renderCharts() {
  // Category donut
  const cats = ["Work","Personal","Health","Finance","Study","Projects"];
  const catCounts = cats.map(cat => tasks.filter(t => t.category === cat).length);
  const catColors = [
    getComputedColor("--accent-1"),
    getComputedColor("--accent-2"),
    getComputedColor("--accent-3"),
    "#6cc4ff",
    "#a3e1ff",
    "#c5b7ff",
  ];
  const catCanvas = getEl("catDonut");
  if (catCanvas) renderDonut(catCanvas, catCounts, catColors);
  const catLegend = getEl("catLegend");
  if (catLegend) {
    catLegend.innerHTML = "";
    cats.forEach((c, i) => {
      const li = document.createElement("span");
      li.className = "legend-item";
      const dot = document.createElement("span"); dot.className = "legend-dot"; dot.style.background = catColors[i];
      const label = document.createElement("span"); label.textContent = `${c}: ${catCounts[i]}`;
      li.appendChild(dot); li.appendChild(label); catLegend.appendChild(li);
    });
  }

  // Priority bars
  const prios = ["Low","Medium","High","Critical"];
  const prioCounts = prios.map(p => tasks.filter(t => t.priority === p).length);
  const prioColors = [
    getComputedColor("--prio-low"),
    getComputedColor("--prio-medium"),
    getComputedColor("--prio-high"),
    getComputedColor("--prio-critical"),
  ];
  const prioCanvas = getEl("priorityBars");
  if (prioCanvas) renderBars(prioCanvas, prios, prioCounts, prioColors);
  const prioLegend = getEl("prioLegend");
  if (prioLegend) {
    prioLegend.innerHTML = "";
    prios.forEach((p, i) => {
      const li = document.createElement("span");
      li.className = "legend-item";
      const dot = document.createElement("span"); dot.className = "legend-dot"; dot.style.background = prioColors[i];
      const label = document.createElement("span"); label.textContent = `${p}: ${prioCounts[i]}`;
      li.appendChild(dot); li.appendChild(label); prioLegend.appendChild(li);
    });
  }
}

/* Today focus */
function renderTodayFocus() {
  const list = getEl("todayFocusList"); if (!list) return;
  list.innerHTML = "";
  const todayIso = new Date().toISOString().slice(0,10);
  const dueToday = tasks.filter(t => t.dueDate === todayIso && !t.completed);
  const overdue = tasks.filter(t => isOverdue(t));
  const highPriority = tasks.filter(t => (t.priority === "High" || t.priority === "Critical") && !t.completed);

  const groups = [
    { label: "Due today", items: dueToday.slice(0,5) },
    { label: "Overdue", items: overdue.slice(0,5) },
    { label: "High priority", items: highPriority.slice(0,5) },
  ];
  groups.forEach(g => {
    const title = document.createElement("li");
    title.textContent = `${g.label}: ${g.items.length}`;
    list.appendChild(title);
  });
}

/* History (Settings page) */
function addHistory(message) {
  history.unshift({ message, at: new Date().toISOString() });
  history = history.slice(0, 200);
  saveHistory();
}
function renderHistoryList() {
  const histList = getEl("historyList");
  if (histList) {
    histList.innerHTML = "";
    history.forEach(item => {
      const li = document.createElement("li");
      li.className = "history-item";
      const left = document.createElement("span"); left.textContent = item.message;
      const right = document.createElement("small"); right.textContent = new Date(item.at).toLocaleString();
      li.appendChild(left); li.appendChild(right);
      histList.appendChild(li);
    });
  }
}

/* Header bindings */
function bindHeader() {
  const year = getEl("year"); if (year) year.textContent = new Date().getFullYear();

  const searchInput = getEl("searchInput");
  if (searchInput) searchInput.addEventListener("input", (e) => { ui.search = e.target.value; renderTasks(); });

  const searchClearBtn = getEl("searchClearBtn");
  if (searchClearBtn) searchClearBtn.addEventListener("click", () => { if (searchInput) searchInput.value = ""; ui.search = ""; renderTasks(); });

  const themeToggle = getEl("themeToggle");
  if (themeToggle) themeToggle.addEventListener("click", toggleTheme);

  // Keyboard: quick submit from task name
  document.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && document.activeElement && document.activeElement.id === "taskName") {
      e.preventDefault(); const form = getEl("taskForm"); if (form) form.requestSubmit();
    }
    if (e.key === "Delete" && ui.selectedTaskId) { deleteTask(ui.selectedTaskId); ui.selectedTaskId = null; }
  });
}

/* Settings bindings */
function bindSettings() {
  const c = getEl("settingConfirmDelete"); if (c) c.checked = settings.confirmDelete; c && c.addEventListener("change", (e) => { settings.confirmDelete = e.target.checked; saveSettings(); showAlert("Confirm delete updated"); });
  const cc = getEl("settingCompactCards"); if (cc) cc.checked = settings.compactCards; cc && cc.addEventListener("change", (e) => { settings.compactCards = e.target.checked; document.body.classList.toggle("compact", settings.compactCards); saveSettings(); showAlert("Compact mode updated"); });
  const n = getEl("settingNotifications"); if (n) n.checked = settings.notifications; n && n.addEventListener("change", (e) => { settings.notifications = e.target.checked; saveSettings(); showAlert("Notifications updated"); });

  const resetBtn = getEl("resetTasksBtn");
  if (resetBtn) resetBtn.addEventListener("click", () => {
    if (!confirm("This will delete ALL tasks. Continue?")) return;
    tasks = []; saveTasks(); renderTasks(); showAlert("All tasks reset"); addHistory("All tasks reset");
  });

  const exportBtn = getEl("exportBtn");
  if (exportBtn) exportBtn.addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(tasks, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = "doitx-tasks.json"; a.click(); URL.revokeObjectURL(url);
    showAlert("Tasks exported"); addHistory("Tasks exported");
  });

  const importInput = getEl("importInput");
  if (importInput) importInput.addEventListener("change", async (e) => {
    const file = e.target.files?.[0]; if (!file) return;
    try {
      const text = await file.text(); const data = JSON.parse(text);
      if (!Array.isArray(data)) throw new Error("Invalid file format.");
      const validCats = ["Work","Personal","Health","Finance","Study","Projects"];
      const validPri = ["Low","Medium","High","Critical"];
      const validRep = ["Daily","Weekly","Monthly"];
      tasks = data.map(t => ({
        id: t.id || uid(),
        name: String(t.name || "").slice(0, 200),
        dueDate: t.dueDate || "",
        dueTime: t.dueTime || "",
        category: validCats.includes(t.category) ? t.category : "",
        priority: validPri.includes(t.priority) ? t.priority : "",
        repeat: validRep.includes(t.repeat) ? t.repeat : "",
        reminder: ["", "at", "5m", "15m", "1h"].includes(t.reminder) ? t.reminder : "",
        completed: Boolean(t.completed),
        createdAt: t.createdAt || nowISO(),
      }));
      saveTasks(); renderTasks(); showAlert("Tasks imported"); addHistory("Tasks imported");
      e.target.value = "";
    } catch { showAlert("Import failed"); }
  });
}

/* Bind filters/sort */
function bindInteractions() {
  const form = getEl("taskForm"); form && form.addEventListener("submit", addTaskFromForm);
  const q = getEl("quickAddBtn"); q && q.addEventListener("click", quickAdd);
  bindCategoryTabs(); bindSort();
}

/* Dashboard render when visible */
function renderStatsIfDashboard() {
  if (ui.page === "page-dashboard") { renderStats(); renderCharts(); renderTodayFocus(); }
}

/* Init */
function init() {
  loadTasks(); loadSettings(); loadHistory();
  applyTheme(loadTheme());
  document.body.classList.toggle("compact", settings.compactCards);

  bindHeader();
  initRouting();
  bindInteractions();

  renderTasks();
  renderStatsIfDashboard();
  bindSettings();
}

document.addEventListener("DOMContentLoaded", init);