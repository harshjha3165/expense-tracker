(function () {
  "use strict";

  const cfg = window.APP_CONFIG || {};
  const USERS = cfg.USERS || [];
  const demo = !(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  const $ = (id) => document.getElementById(id);
  const DAY = 86400000;

  // ---------- helpers ----------
  const pad = (n) => String(n).padStart(2, "0");
  const ymd = (d) => d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  const parseYmd = (s) => { const p = s.split("-"); return new Date(+p[0], +p[1] - 1, +p[2]); };
  const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const monthStart = (d, shift) => new Date(d.getFullYear(), d.getMonth() + (shift || 0), 1);
  const weekStart = (d) => addDays(d, -((d.getDay() + 6) % 7)); // Monday
  const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
  const dayDiff = (a, b) => Math.round((a - b) / DAY);
  const rupees = (n) => "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  const rupees0 = (n) => "₹" + Math.round(n).toLocaleString("en-IN");
  const shortDate = (d) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  function compact(n) {
    if (n >= 100000) return "₹" + +(n / 100000).toFixed(1) + "L";
    if (n >= 1000) return "₹" + +(n / 1000).toFixed(1) + "k";
    return "₹" + Math.round(n);
  }
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    if (tag === "button") n.type = "button";
    return n;
  }
  const local = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full or blocked */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } },
  };

  // ---------- categories ----------
  const ICON_RULES = [
    [/quick|blinkit|zepto|instamart/i, "⚡"], [/chai|coffee|snack/i, "☕"], [/grocer|kirana/i, "🛒"],
    [/food|dining|lunch|dinner|khana/i, "🍔"], [/travel|transport|cab|auto|metro|fuel|petrol/i, "🚕"],
    [/gift/i, "🎁"], [/bill|recharge/i, "🧾"], [/shop/i, "🛍️"],
    [/ghoom|outing|trip|movie|entertain|party/i, "🎉"], [/subscri/i, "📺"],
    [/health|medic|gym|doctor/i, "💊"], [/study|book|course|college/i, "📚"],
    [/rent|pg|hostel/i, "🏠"], [/family|home/i, "💝"], [/other|misc/i, "✨"],
  ];
  function icon(name) {
    for (const r of ICON_RULES) if (r[0].test(name)) return r[1];
    return "🏷️";
  }
  const COLORS = ["#ffd24a", "#4ade80", "#a78bfa", "#fb7185", "#38bdf8", "#fb923c",
                  "#f472b6", "#2dd4bf", "#c4b5fd", "#bef264", "#fca5a5", "#93c5fd"];
  function color(name) {
    const i = S.settings.categories.indexOf(name);
    return i < 0 ? "#8e8e93" : COLORS[i % COLORS.length];
  }
  function defaultCategories() {
    return ["Food", "Travel", "Quick Commerce", "Groceries", "Chai & Snacks", "Shopping",
            "Bills & Recharge", "Ghoomna", "Subscriptions", "Health",
            S.partner ? "Gift to " + S.partner.name : "Gifts", "Other"];
  }

  // ---------- storage: this device (demo) or Supabase ----------
  const COLS = "id, amount, category, note, spent_on, created_at";
  const demoStore = {
    async init() { return { id: "demo", email: "" }; },
    async signIn() {},
    async signOut() {},
    async loadAll() { return local.get("kharcha-demo", []); },
    async add(e) {
      const rows = local.get("kharcha-demo", []);
      const row = Object.assign({ id: Date.now() + "-" + Math.random().toString(36).slice(2), created_at: new Date().toISOString() }, e);
      rows.push(row);
      local.set("kharcha-demo", rows);
      return row;
    },
    async update(id, f) {
      const rows = local.get("kharcha-demo", []);
      const row = rows.find((r) => r.id === id);
      Object.assign(row, f);
      local.set("kharcha-demo", rows);
      return row;
    },
    async remove(id) { local.set("kharcha-demo", local.get("kharcha-demo", []).filter((r) => r.id !== id)); },
    async getSettings() { return local.get("kharcha-demo-settings", null); },
    async saveSettings(s) { local.set("kharcha-demo-settings", s); },
    async totals() { return null; },
  };

  let db = null;
  function check(res) {
    if (res.error) throw new Error(res.error.message);
    return res.data;
  }
  const remoteStore = {
    async init() {
      const mod = await import("https://esm.sh/@supabase/supabase-js@2");
      db = mod.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
      const session = check(await db.auth.getSession()).session;
      return session ? session.user : null;
    },
    async signIn(email, password) {
      return check(await db.auth.signInWithPassword({ email: email, password: password })).user;
    },
    async signOut() { await db.auth.signOut(); },
    async loadAll() {
      let out = [];
      for (let from = 0; ; from += 1000) {
        const data = check(await db.from("expenses").select(COLS).order("created_at").range(from, from + 999));
        out = out.concat(data);
        if (data.length < 1000) return out;
      }
    },
    async add(e) { return check(await db.from("expenses").insert(e).select(COLS).single()); },
    async update(id, f) {
      const data = check(await db.from("expenses").update(f).eq("id", id).select(COLS));
      if (!data.length) throw new Error("Editing is not switched on yet. Run schema.sql in Supabase once.");
      return data[0];
    },
    async remove(id) { check(await db.from("expenses").delete().eq("id", id)); },
    async getSettings() { return check(await db.from("settings").select("budget, categories").maybeSingle()); },
    async saveSettings(s) {
      check(await db.from("settings").upsert({
        user_id: S.user.id, budget: s.budget, categories: s.categories, updated_at: new Date().toISOString(),
      }));
    },
    async totals(from, to) { return check(await db.rpc("spend_totals", { from_date: from, to_date: to })); },
  };
  const store = demo ? demoStore : remoteStore;

  // ---------- state ----------
  const S = {
    user: null, me: null, partner: null, name: "You",
    rows: [],
    settings: { budget: null, categories: [] },
    partnerTotal: null,
  };
  const view = { mode: "week", anchor: today() };
  const H = { q: "", range: "month", limit: 200 };
  const E = { id: null, amount: "", category: null };

  const cacheKey = () => "kharcha-rows-" + S.user.id;
  const setKey = () => "kharcha-settings-" + S.user.id;

  function normaliseRows(rows) {
    rows.forEach((r) => { r.amount = Number(r.amount); });
    rows.sort((a, b) => b.spent_on.localeCompare(a.spent_on) || String(b.created_at).localeCompare(String(a.created_at)));
    return rows;
  }
  function normaliseSettings(s) {
    const cats = s && Array.isArray(s.categories) ? s.categories.filter((c) => typeof c === "string" && c.trim()) : [];
    return {
      budget: s && Number(s.budget) > 0 ? Number(s.budget) : null,
      categories: cats.length ? cats : defaultCategories(),
    };
  }
  function sum(from, to) {
    const a = ymd(from), b = ymd(to);
    let t = 0;
    for (const r of S.rows) if (r.spent_on >= a && r.spent_on < b) t += r.amount;
    return t;
  }
  function rowsChanged() {
    normaliseRows(S.rows);
    local.set(cacheKey(), S.rows);
    renderAll();
  }

  // ---------- small UI pieces ----------
  let toastTimer = null;
  function toast(text, isError) {
    const t = $("toast");
    t.textContent = text;
    t.classList.toggle("error", !!isError);
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 4500 : 2200);
  }
  function say(node, text, isError) {
    node.textContent = text;
    node.classList.toggle("error", !!isError);
  }
  function show(name) {
    ["login", "home", "insights", "history"].forEach((id) => { $(id).hidden = id !== name; });
    $("tabs").hidden = name === "login";
    $("topbar").hidden = name === "login";
    document.querySelectorAll("#tabs [data-tab]").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
    window.scrollTo(0, 0);
  }
  function currentTab() {
    return ["home", "insights", "history"].find((id) => !$(id).hidden);
  }
  function renderAll() {
    renderHome();
    if (!$("insights").hidden) renderInsights();
    if (!$("history").hidden) renderHistory();
  }
  function itemEl(r) {
    const b = el("button", "item");
    const ico = el("span", "ico", icon(r.category));
    ico.style.background = color(r.category) + "2e";
    const what = el("span", "what");
    what.appendChild(el("span", "name", r.category));
    if (r.note) what.appendChild(el("span", "note", r.note));
    b.appendChild(ico);
    b.appendChild(what);
    b.appendChild(el("span", "amt", rupees(r.amount)));
    b.setAttribute("aria-label", "Edit " + r.category + " " + rupees(r.amount));
    b.addEventListener("click", () => openSheet(r));
    return b;
  }
  function dayLabel(s) {
    const t = today();
    if (s === ymd(t)) return "Today";
    if (s === ymd(addDays(t, -1))) return "Yesterday";
    return parseYmd(s).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" });
  }

  // ---------- home ----------
  function renderHome() {
    const t = today(), d = t.getDate();
    const ws = weekStart(t), ms = monthStart(t), next = monthStart(t, 1), lastMs = monthStart(t, -1);
    const dim = dayDiff(next, ms);
    const dayT = sum(t, addDays(t, 1));
    const weekT = sum(ws, addDays(ws, 7));
    const monT = sum(ms, next);
    const lastM = sum(lastMs, ms);

    $("t-day").textContent = rupees0(dayT);
    $("t-day-sub").textContent = "Yesterday " + rupees0(sum(addDays(t, -1), t));
    $("t-week").textContent = rupees0(weekT);
    $("t-week-sub").textContent = "Last week " + rupees0(sum(addDays(ws, -7), ws));
    $("t-month").textContent = rupees0(monT);
    $("t-month-sub").textContent = "Last month " + rupees0(lastM);

    // Budget
    const budget = S.settings.budget;
    $("budget-card").hidden = !budget;
    $("budget-set").hidden = !!budget;
    if (budget) {
      const left = budget - monT, daysLeft = dim - d + 1;
      const fill = $("b-fill");
      $("b-main").textContent = left >= 0 ? rupees0(left) + " left" : rupees0(-left) + " over";
      $("b-main").classList.toggle("bad", left < 0);
      fill.style.width = Math.min(100, monT / budget * 100) + "%";
      fill.className = "fill" + (left < 0 ? " bad" : monT / budget > 0.85 ? " warn" : "");
      $("b-spent").textContent = rupees0(monT) + " of " + rupees0(budget);
      $("b-safe").textContent = left > 0 ? rupees0(left / daysLeft) + " a day for " + daysLeft + (daysLeft === 1 ? " day" : " days") : "";
    }

    // Projection for this month, and how it compares
    const toDate = sum(ms, addDays(t, 1)); // ignore anything dated in the future
    const proj = Math.max(monT, toDate / d * dim);
    const first = S.rows.length ? S.rows[S.rows.length - 1].spent_on : null;
    const past = [];
    for (let i = 1; i <= 3; i++) {
      const a = monthStart(t, -i);
      if (first && first < ymd(monthStart(t, -i + 1))) past.push(sum(a, monthStart(t, -i + 1)));
    }
    const avg = past.length ? past.reduce((x, y) => x + y, 0) / past.length : 0;
    const pills = $("p-pills");
    pills.replaceChildren();
    if (!monT) {
      $("p-main").textContent = "₹0";
      $("p-sub").textContent = "Add an expense to see where this month is heading.";
    } else {
      $("p-main").textContent = rupees0(proj);
      $("p-sub").textContent = "At " + rupees0(toDate / d) + " a day over " + d + (d === 1 ? " day" : " days") + " so far";
      const pill = (text, cls) => pills.appendChild(el("span", "pill " + cls, text));
      if (avg > 0) {
        const pct = Math.round(Math.abs(proj - avg) / avg * 100);
        if (pct === 0) pill("In line with your average (" + rupees0(avg) + ")", "");
        else pill((proj > avg ? "▲ " : "▼ ") + pct + "% " + (proj > avg ? "higher" : "lower") + " than your average (" + rupees0(avg) + ")", proj > avg ? "up" : "down");
      }
      if (past.length) {
        const samePoint = sum(lastMs, addDays(lastMs, Math.min(d, dayDiff(ms, lastMs))));
        const diff = toDate - samePoint;
        if (Math.round(diff) !== 0) {
          pill((diff > 0 ? "▲ " : "▼ ") + rupees0(Math.abs(diff)) + (diff > 0 ? " more" : " less") + " than by day " + d + " last month", diff > 0 ? "up" : "down");
        }
      }
      if (budget) {
        const over = proj - budget;
        pill(over > 0 ? "Heading " + rupees0(over) + " over budget" : "Heading " + rupees0(-over) + " under budget", over > 0 ? "up" : "down");
      }
    }
    const months = [];
    for (let i = 5; i >= 0; i--) {
      const a = monthStart(t, -i);
      months.push({ date: a, total: i === 0 ? monT : sum(a, monthStart(t, -i + 1)), current: i === 0 });
    }
    renderTrend(months, monT ? proj : 0, avg, budget);

    // You and the other person
    const vs = $("vs-card");
    vs.hidden = !(S.partner && S.partnerTotal != null);
    if (!vs.hidden) {
      const other = S.partnerTotal, max = Math.max(monT, other, 1);
      $("vs-name").textContent = S.partner.name;
      const box = $("vs-rows");
      box.replaceChildren();
      [["You", monT, true], [S.partner.name, other, false]].forEach((p) => {
        const row = el("div", "vs");
        row.appendChild(el("span", "who", p[0]));
        const track = el("span", "track"), fill = el("span", "fill" + (p[2] ? "" : " other"));
        fill.style.width = Math.max(p[1] ? 2 : 0, p[1] / max * 100) + "%";
        track.appendChild(fill);
        row.appendChild(track);
        row.appendChild(el("span", "amt", rupees0(p[1])));
        box.appendChild(row);
      });
      const diff = Math.round(Math.abs(monT - other));
      $("vs-text").textContent = !diff ? "You are level so far."
        : monT < other ? "You are spending " + rupees0(diff) + " less than " + S.partner.name + "."
        : S.partner.name + " is spending " + rupees0(diff) + " less than you.";
    }

    // Recent
    const recent = $("recent");
    recent.replaceChildren();
    if (!S.rows.length) recent.appendChild(el("div", "empty", "No expenses yet. Tap + to add your first one."));
    S.rows.slice(0, 5).forEach((r) => recent.appendChild(itemEl(r)));
  }

  function renderTrend(months, proj, avg, budget) {
    const box = $("trend"), HGT = 112;
    box.replaceChildren();
    const max = Math.max(1, proj, avg, budget || 0, ...months.map((m) => m.total));
    const plot = el("div", "plot");
    months.forEach((m) => {
      const name = m.date.toLocaleString("en-IN", { month: "short" });
      const col = el("button", "tcol");
      const ghost = m.current && proj > m.total;
      col.appendChild(el("span", "val" + (ghost ? " est" : ""), ghost ? "~" + compact(proj) : m.total ? compact(m.total) : ""));
      if (ghost) {
        const g = el("span", "ghost");
        g.style.height = (proj - m.total) / max * HGT + "px";
        col.appendChild(g);
      }
      const bar = el("span", "tbar" + (m.current ? " now" : ""));
      bar.style.height = Math.max(m.total ? 3 : 0, m.total / max * HGT) + "px";
      col.appendChild(bar);
      col.setAttribute("aria-label", name + ": " + rupees0(m.total) + (ghost ? ", projected " + rupees0(proj) : ""));
      col.addEventListener("click", () => {
        view.mode = "month";
        view.anchor = m.date;
        show("insights");
        renderInsights();
      });
      plot.appendChild(col);
    });
    const line = (v, cls, text) => {
      if (!v) return;
      const l = el("div", "line " + cls);
      l.style.bottom = v / max * HGT + "px";
      l.appendChild(el("span", "", text));
      plot.appendChild(l);
    };
    line(avg, "avg", "avg");
    line(budget, "bud", "budget");
    box.appendChild(plot);
    const labs = el("div", "labs");
    months.forEach((m) => labs.appendChild(el("span", m.current ? "now" : "", m.date.toLocaleString("en-IN", { month: "short" }))));
    box.appendChild(labs);
  }

  async function refreshPartner() {
    if (demo || !S.partner) return;
    try {
      const t = today();
      const data = await store.totals(ymd(monthStart(t)), ymd(monthStart(t, 1)));
      const row = (data || []).find((x) => x.email && x.email.toLowerCase() === S.partner.email.toLowerCase());
      S.partnerTotal = row ? Number(row.total) : 0;
    } catch (e) {
      S.partnerTotal = null; // comparison not set up in the database yet
    }
    renderHome();
  }

  // ---------- insights ----------
  function period() {
    const a = view.anchor;
    if (view.mode === "week") {
      const start = weekStart(a);
      return { start: start, end: addDays(start, 7), prev: addDays(start, -7), word: "week",
               label: shortDate(start) + " – " + shortDate(addDays(start, 6)) };
    }
    return { start: monthStart(a), end: monthStart(a, 1), prev: monthStart(a, -1), word: "month",
             label: monthStart(a).toLocaleString("en-IN", { month: "long", year: "numeric" }) };
  }
  function buckets(p) {
    if (view.mode === "week") return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((l) => ({ label: l, total: 0 }));
    const days = dayDiff(p.end, p.start), out = [];
    for (let d = 1; d <= days; d += 7) {
      const to = Math.min(d + 6, days);
      out.push({ label: d === to ? String(d) : d + "–" + to, total: 0 });
    }
    return out;
  }
  function renderInsights() {
    const p = period(), t = today();
    const isCurrent = t >= p.start && t < p.end;
    $("period-label").textContent = p.label;
    $("next").disabled = isCurrent;
    document.querySelectorAll(".seg button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === view.mode)));

    const a = ymd(p.start), b = ymd(p.end);
    const rows = S.rows.filter((r) => r.spent_on >= a && r.spent_on < b);
    const prevTotal = sum(p.prev, p.start);
    let total = 0;
    const byCat = {}, bk = buckets(p);
    rows.forEach((r) => {
      total += r.amount;
      byCat[r.category] = (byCat[r.category] || 0) + r.amount;
      const i = dayDiff(parseYmd(r.spent_on), p.start);
      const slot = bk[view.mode === "week" ? i : Math.floor(i / 7)];
      if (slot) slot.total += r.amount;
    });

    $("sum").textContent = rupees0(total);
    const cmp = $("compare");
    cmp.className = "pill";
    if (!prevTotal) cmp.textContent = "No spending the " + p.word + " before";
    else if (Math.round(total) === Math.round(prevTotal)) cmp.textContent = "Same as the " + p.word + " before";
    else {
      const pct = Math.round(Math.abs(total - prevTotal) / prevTotal * 100), more = total > prevTotal;
      cmp.textContent = (more ? "▲ " : "▼ ") + pct + "% " + (more ? "more" : "less") + " than the " + p.word + " before (" + rupees0(prevTotal) + ")";
      cmp.classList.add(more ? "up" : "down");
    }
    const days = isCurrent ? dayDiff(t, p.start) + 1 : dayDiff(p.end, p.start);
    $("sum-sub").textContent = rows.length
      ? rows.length + (rows.length === 1 ? " expense · " : " expenses · ") + rupees0(total / days) + " a day" : "";

    const chart = $("chart");
    chart.replaceChildren();
    const maxB = Math.max(...bk.map((x) => x.total));
    bk.forEach((x) => {
      const col = el("div", "col");
      col.appendChild(el("div", "val", x.total ? compact(x.total) : ""));
      const area = el("div", "area"), fill = el("div", "fill" + (x.total && x.total === maxB ? " peak" : ""));
      fill.style.height = (maxB ? Math.max(x.total ? 3 : 0, x.total / maxB * 100) : 0) + "%";
      area.appendChild(fill);
      col.appendChild(area);
      col.appendChild(el("div", "lab", x.label));
      col.setAttribute("aria-label", x.label + ": " + rupees0(x.total));
      chart.appendChild(col);
    });

    const bars = $("bars"), top = $("top");
    bars.replaceChildren();
    top.hidden = !rows.length;
    if (!rows.length) {
      bars.appendChild(el("div", "empty", "Nothing spent this " + p.word + "."));
      return;
    }
    const cats = Object.keys(byCat).sort((x, y) => byCat[y] - byCat[x]);
    const max = byCat[cats[0]];
    top.textContent = "Most of it went to " + cats[0] + ": " + rupees0(max) + ", " + Math.round(max / total * 100) + "% of this " + p.word + ".";
    cats.forEach((name) => {
      const row = el("button", "cat");
      row.style.setProperty("--c", color(name));
      const head = el("span", "row");
      head.appendChild(el("span", "name", icon(name) + "  " + name));
      head.appendChild(el("span", "amt", rupees0(byCat[name])));
      const foot = el("span", "row");
      const track = el("span", "track"), fill = el("span", "fill");
      fill.style.width = Math.max(2, byCat[name] / total * 100) + "%";
      track.appendChild(fill);
      foot.appendChild(track);
      foot.appendChild(el("span", "pct", Math.round(byCat[name] / total * 100) + "%"));
      row.appendChild(head);
      row.appendChild(foot);
      row.setAttribute("aria-label", "Show " + name + " expenses");
      row.addEventListener("click", () => {
        H.q = name;
        H.range = "all";
        $("search").value = name;
        show("history");
        renderHistory();
      });
      bars.appendChild(row);
    });
  }
  function shift(by) {
    const a = view.anchor;
    view.anchor = view.mode === "week" ? addDays(a, 7 * by) : monthStart(a, by);
    renderInsights();
  }

  // ---------- history ----------
  function historyRows() {
    const t = today();
    const from = H.range === "today" ? ymd(t) : H.range === "week" ? ymd(weekStart(t)) : H.range === "month" ? ymd(monthStart(t)) : null;
    const q = H.q.trim().toLowerCase();
    return S.rows.filter((r) =>
      (!from || r.spent_on >= from) &&
      (!q || (r.category + " " + (r.note || "") + " " + r.amount).toLowerCase().includes(q)));
  }
  function renderHistory() {
    document.querySelectorAll("#h-range button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.range === H.range)));
    const rows = historyRows();
    const total = rows.reduce((x, r) => x + r.amount, 0);
    $("h-summary").textContent = rows.length + (rows.length === 1 ? " expense · " : " expenses · ") + rupees0(total);
    $("h-export").hidden = !rows.length;
    const list = $("h-list");
    list.replaceChildren();
    if (!rows.length) list.appendChild(el("div", "empty", H.q ? "Nothing matches your search." : "No expenses here yet."));
    const dayTotals = {};
    rows.forEach((r) => { dayTotals[r.spent_on] = (dayTotals[r.spent_on] || 0) + r.amount; });
    let last = null;
    rows.slice(0, H.limit).forEach((r) => {
      if (r.spent_on !== last) {
        last = r.spent_on;
        const d = el("div", "day");
        d.appendChild(el("span", "", dayLabel(r.spent_on)));
        d.appendChild(el("span", "", rupees0(dayTotals[r.spent_on])));
        list.appendChild(d);
      }
      list.appendChild(itemEl(r));
    });
    $("h-more").hidden = rows.length <= H.limit;
  }

  // ---------- export ----------
  function exportCsv(rows, label) {
    if (!rows.length) return toast("Nothing to export", true);
    const cell = (v) => {
      let s = v == null ? "" : String(v);
      if (/^[=+\-@]/.test(s)) s = "'" + s; // stop spreadsheets treating notes as formulas
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const lines = ["Date,Amount,Category,Note"];
    rows.slice().reverse().forEach((r) => lines.push([r.spent_on, r.amount, cell(r.category), cell(r.note)].join(",")));
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = "kharcha-" + label + "-" + ymd(today()) + ".csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }

  // ---------- add / edit sheet ----------
  function openOverlay(id) { $(id).hidden = false; document.body.classList.add("lock"); }
  function closeOverlay(id) {
    $(id).hidden = true;
    if ($("sheet").hidden && $("settings").hidden) document.body.classList.remove("lock");
  }
  function showAmount() {
    const p = E.amount.split(".");
    const whole = Number(p[0] || 0).toLocaleString("en-IN");
    $("s-amount").textContent = "₹" + whole + (p.length > 1 ? "." + p[1] : "");
    $("s-amount").classList.toggle("zero", !E.amount);
  }
  function press(k) {
    let a = E.amount;
    if (k === "back") a = a.slice(0, -1);
    else if (k === ".") { if (!a.includes(".")) a = (a || "0") + "."; }
    else {
      const dot = a.indexOf(".");
      if (dot >= 0 ? a.length - dot > 2 : a.length >= 7) return;
      a = a === "0" ? k : a + k;
    }
    E.amount = a;
    showAmount();
  }
  function renderSheetCats() {
    const box = $("s-cats");
    box.replaceChildren();
    const cats = S.settings.categories.slice();
    if (E.category && !cats.includes(E.category)) cats.unshift(E.category);
    cats.forEach((name) => {
      const b = el("button", "", icon(name) + " " + name);
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", String(name === E.category));
      b.style.setProperty("--c", color(name));
      b.addEventListener("click", () => {
        E.category = name;
        box.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b)));
      });
      box.appendChild(b);
    });
    const sel = box.querySelector('[aria-checked="true"]');
    if (sel) sel.scrollIntoView({ block: "nearest", inline: "center" });
  }
  function openSheet(row) {
    E.id = row ? row.id : null;
    E.amount = row ? String(row.amount) : "";
    const lastCat = local.get("kharcha-lastcat", null);
    E.category = row ? row.category : S.settings.categories.includes(lastCat) ? lastCat : S.settings.categories[0];
    $("sheet-title").textContent = row ? "Edit expense" : "How much?";
    $("s-delete").hidden = !row;
    $("s-note").value = row && row.note ? row.note : "";
    $("s-date").value = row ? row.spent_on : ymd(today());
    $("s-save").textContent = row ? "Save changes" : "Save";
    showAmount();
    openOverlay("sheet");
    renderSheetCats();
  }
  async function saveSheet() {
    const amount = Math.round(Number(E.amount) * 100) / 100;
    if (!(amount > 0)) return toast("Enter an amount", true);
    if (!E.category) return toast("Pick a category", true);
    const fields = { amount: amount, category: E.category, note: $("s-note").value.trim() || null, spent_on: $("s-date").value || ymd(today()) };
    const btn = $("s-save");
    btn.disabled = true;
    try {
      if (E.id) {
        const row = await store.update(E.id, fields);
        S.rows = S.rows.map((r) => (r.id === E.id ? row : r));
      } else {
        S.rows.push(await store.add(fields));
        local.set("kharcha-lastcat", E.category);
      }
      closeOverlay("sheet");
      rowsChanged();
      toast((E.id ? "Updated " : "Saved ") + rupees(amount) + " · " + E.category);
    } catch (err) {
      toast("Could not save: " + err.message, true);
    } finally {
      btn.disabled = false;
    }
  }
  async function deleteSheet() {
    const row = S.rows.find((r) => r.id === E.id);
    if (!row || !confirm("Delete " + rupees(row.amount) + " · " + row.category + "?")) return;
    try {
      await store.remove(E.id);
      S.rows = S.rows.filter((r) => r.id !== E.id);
      closeOverlay("sheet");
      rowsChanged();
      toast("Deleted");
    } catch (err) {
      toast("Could not delete: " + err.message, true);
    }
  }

  // ---------- settings ----------
  async function saveSettings() {
    local.set(setKey(), S.settings);
    renderAll();
    try {
      await store.saveSettings(S.settings);
      return true;
    } catch (err) {
      toast("Saved on this phone only. Run schema.sql in Supabase to sync settings.", true);
      return false;
    }
  }
  function renderSettings() {
    $("set-budget").value = S.settings.budget ? String(S.settings.budget) : "";
    $("set-who").textContent = demo ? "Demo mode: saved only on this device" : "Signed in as " + (S.me ? S.me.id : S.user.email);
    $("logout").hidden = demo;
    const box = $("set-cats");
    box.replaceChildren();
    S.settings.categories.forEach((name) => {
      const row = el("div", "item static");
      const ico = el("span", "ico", icon(name));
      ico.style.background = color(name) + "2e";
      row.appendChild(ico);
      row.appendChild(el("span", "what", name));
      const x = el("button", "x", "✕");
      x.setAttribute("aria-label", "Remove " + name);
      x.addEventListener("click", () => {
        if (S.settings.categories.length === 1) return toast("Keep at least one category", true);
        S.settings.categories = S.settings.categories.filter((c) => c !== name);
        renderSettings();
        saveSettings();
      });
      row.appendChild(x);
      box.appendChild(row);
    });
  }
  async function saveBudget() {
    const raw = $("set-budget").value.replace(/[₹,\s]/g, "");
    const n = raw === "" ? null : Number(raw);
    if (n !== null && !(n > 0)) return toast("Enter a budget amount, or leave it empty for none", true);
    S.settings.budget = n;
    if (await saveSettings()) toast(n ? "Budget set to " + rupees0(n) : "Budget removed");
  }
  function addCategory() {
    const name = $("set-newcat").value.trim().replace(/\s+/g, " ");
    if (!name) return;
    if (S.settings.categories.some((c) => c.toLowerCase() === name.toLowerCase())) return toast("That category already exists", true);
    S.settings.categories.push(name);
    $("set-newcat").value = "";
    renderSettings();
    saveSettings();
  }

  // ---------- login and loading ----------
  async function refreshData() {
    const [rows, settings] = await Promise.allSettled([store.loadAll(), store.getSettings()]);
    if (rows.status === "fulfilled") {
      S.rows = normaliseRows(rows.value);
      local.set(cacheKey(), S.rows);
    } else {
      toast("Could not refresh: " + rows.reason.message, true);
    }
    if (settings.status === "fulfilled" && settings.value) {
      S.settings = normaliseSettings(settings.value);
      local.set(setKey(), S.settings);
    }
    renderAll();
    refreshPartner();
  }
  async function enter(user) {
    S.user = user;
    S.me = USERS.find((u) => user.email && u.email.toLowerCase() === user.email.toLowerCase()) || null;
    S.partner = S.me ? USERS.find((u) => u !== S.me) || null : null;
    S.name = demo ? "Kharcha" : S.me ? S.me.name : "You";
    S.partnerTotal = null;
    // Show what this phone already knows straight away, then refresh from the database.
    S.rows = normaliseRows(local.get(cacheKey(), []));
    S.settings = normaliseSettings(local.get(setKey(), null));
    const hr = new Date().getHours();
    $("greet").textContent = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
    $("hello").textContent = S.name;
    $("avatar").textContent = demo ? "⚙" : S.name.charAt(0).toUpperCase();
    $("demo-banner").hidden = !demo;
    show("home");
    renderAll();
    await refreshData();
  }
  async function onLogin(e) {
    e.preventDefault();
    const msg = $("login-msg");
    const id = $("userid").value.trim().toLowerCase();
    const password = $("password").value;
    const who = USERS.find((u) => u.id === id);
    if (!who) return say(msg, "Unknown user ID", true);
    if (!password) return say(msg, "Enter your password", true);
    say(msg, "Please wait…");
    try {
      const user = await store.signIn(who.email, password);
      say(msg, "");
      $("password").value = "";
      await enter(user);
    } catch (err) {
      say(msg, /invalid login/i.test(err.message) ? "Wrong password" : err.message, true);
    }
  }
  async function logout() {
    await store.signOut();
    local.del(cacheKey());
    local.del(setKey());
    S.rows = [];
    closeOverlay("settings");
    show("login");
  }

  // ---------- start ----------
  async function start() {
    $("login-form").addEventListener("submit", onLogin);
    document.querySelectorAll("#tabs [data-tab]").forEach((b) => b.addEventListener("click", () => {
      show(b.dataset.tab);
      if (b.dataset.tab === "insights") renderInsights();
      if (b.dataset.tab === "history") renderHistory();
      if (b.dataset.tab === "home") { renderHome(); refreshPartner(); }
    }));
    $("fab").addEventListener("click", () => openSheet(null));
    $("profile-btn").addEventListener("click", () => { renderSettings(); openOverlay("settings"); });
    $("budget-edit").addEventListener("click", () => { renderSettings(); openOverlay("settings"); $("set-budget").focus(); });
    $("budget-set").addEventListener("click", () => { renderSettings(); openOverlay("settings"); $("set-budget").focus(); });
    $("see-all").addEventListener("click", () => { H.q = ""; $("search").value = ""; H.range = "all"; show("history"); renderHistory(); });

    $("prev").addEventListener("click", () => shift(-1));
    $("next").addEventListener("click", () => shift(1));
    document.querySelectorAll(".seg button").forEach((b) => b.addEventListener("click", () => {
      view.mode = b.dataset.mode;
      view.anchor = today();
      renderInsights();
    }));

    $("search").addEventListener("input", (e) => { H.q = e.target.value; H.limit = 200; renderHistory(); });
    document.querySelectorAll("#h-range button").forEach((b) => b.addEventListener("click", () => { H.range = b.dataset.range; H.limit = 200; renderHistory(); }));
    $("h-more").addEventListener("click", () => { H.limit += 200; renderHistory(); });
    $("h-export").addEventListener("click", () => exportCsv(historyRows(), H.q.trim() ? "search" : H.range));

    $("keypad").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) press(b.dataset.k); });
    $("s-save").addEventListener("click", saveSheet);
    $("s-delete").addEventListener("click", deleteSheet);
    $("s-close").addEventListener("click", () => closeOverlay("sheet"));
    $("set-close").addEventListener("click", () => closeOverlay("settings"));
    $("set-budget-save").addEventListener("click", saveBudget);
    $("set-budget").addEventListener("keydown", (e) => { if (e.key === "Enter") saveBudget(); });
    $("set-addcat").addEventListener("click", addCategory);
    $("set-newcat").addEventListener("keydown", (e) => { if (e.key === "Enter") addCategory(); });
    $("set-export").addEventListener("click", () => exportCsv(S.rows, "all"));
    $("logout").addEventListener("click", logout);
    ["sheet", "settings"].forEach((id) => $(id).addEventListener("click", (e) => { if (e.target === $(id)) closeOverlay(id); }));

    // Typing on a real keyboard also works in the add sheet.
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") { closeOverlay("sheet"); closeOverlay("settings"); return; }
      if ($("sheet").hidden || /INPUT/.test(e.target.tagName)) return;
      if (/^[0-9.]$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("back");
      else if (e.key === "Enter") saveSheet();
    });
    // Pick up changes made on another device when the app comes back into view.
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden && S.user && currentTab()) refreshData();
    });

    try {
      const user = await store.init();
      if (user) await enter(user); else show("login");
    } catch (err) {
      show("login");
      say($("login-msg"), "Could not connect: " + err.message, true);
    }
  }

  start();
})();
