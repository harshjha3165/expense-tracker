(function () {
  "use strict";

  var CATEGORIES = [
    "Food", "Chai & Snacks", "Groceries", "Travel", "Ghoomna",
    "Rent / PG", "Bills & Recharge", "Shopping", "Subscriptions",
    "Study", "Health", "Family", "Other",
  ];

  var ICONS = {
    "Food": "🍛", "Chai & Snacks": "☕", "Groceries": "🛒", "Travel": "🚕", "Ghoomna": "🎉",
    "Rent / PG": "🏠", "Bills & Recharge": "📱", "Shopping": "🛍️", "Subscriptions": "📺",
    "Study": "📚", "Health": "💊", "Family": "💝", "Other": "✨",
  };
  function icon(name) { return ICONS[name] || "•"; }

  var $ = function (id) { return document.getElementById(id); };
  var cfg = window.APP_CONFIG || {};
  var demo = !(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);

  // ---------- dates and money ----------
  function pad(n) { return String(n).padStart(2, "0"); }
  function ymd(d) { return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function monthRange(year, month) {
    return { from: ymd(new Date(year, month, 1)), to: ymd(new Date(year, month + 1, 1)) };
  }
  function rupees(n) {
    return "₹" + Number(n).toLocaleString("en-IN", { maximumFractionDigits: 2 });
  }

  // ---------- storage: this device (demo) or Supabase ----------
  var localStore = {
    key: "kharcha-demo",
    all: function () {
      try { return JSON.parse(localStorage.getItem(this.key)) || []; } catch (e) { return []; }
    },
    save: function (rows) { localStorage.setItem(this.key, JSON.stringify(rows)); },
    init: async function () { return { email: "demo" }; },
    signIn: async function () {},
    signOut: async function () {},
    add: async function (exp) {
      var rows = this.all();
      exp.id = Date.now() + "-" + Math.random().toString(36).slice(2);
      exp.created_at = new Date().toISOString();
      rows.push(exp);
      this.save(rows);
    },
    list: async function (from, to) {
      return this.all().filter(function (r) { return r.spent_on >= from && r.spent_on < to; });
    },
    remove: async function (id) {
      this.save(this.all().filter(function (r) { return r.id !== id; }));
    },
  };

  var db = null;
  function check(res) {
    if (res.error) throw new Error(res.error.message);
    return res.data;
  }
  var remoteStore = {
    init: async function () {
      var mod = await import("https://esm.sh/@supabase/supabase-js@2");
      db = mod.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);
      var session = check(await db.auth.getSession()).session;
      return session ? session.user : null;
    },
    signIn: async function (email, password) {
      return check(await db.auth.signInWithPassword({ email: email, password: password })).user;
    },
    signOut: async function () { await db.auth.signOut(); },
    add: async function (exp) { check(await db.from("expenses").insert(exp)); },
    list: async function (from, to) {
      return check(await db.from("expenses")
        .select("id, amount, category, note, spent_on, created_at")
        .gte("spent_on", from).lt("spent_on", to));
    },
    remove: async function (id) { check(await db.from("expenses").delete().eq("id", id)); },
  };

  var store = demo ? localStore : remoteStore;

  // ---------- state ----------
  var now = new Date();
  var view = { mode: "week", anchor: now };
  var category = null;

  function show(name) {
    ["login", "add", "insights"].forEach(function (id) { $(id).hidden = id !== name; });
    $("tabs").hidden = name === "login";
    $("topbar").hidden = name === "login";
    document.addEventListener("click", function (e) {
      if (!$("profile").contains(e.target)) $("profile").open = false;
    });
    document.querySelectorAll("#tabs button").forEach(function (b) {
      b.classList.toggle("active", b.dataset.tab === name);
    });
  }
  function say(el, text, isError) {
    el.textContent = text;
    el.classList.toggle("error", !!isError);
  }

  // ---------- add tab ----------
  function renderCats() {
    var box = $("cats");
    CATEGORIES.forEach(function (name) {
      var b = document.createElement("button");
      b.type = "button";
      b.textContent = icon(name) + " " + name;
      b.setAttribute("role", "radio");
      b.setAttribute("aria-checked", "false");
      b.addEventListener("click", function () {
        category = name;
        box.querySelectorAll("button").forEach(function (x) {
          x.setAttribute("aria-checked", String(x === b));
        });
      });
      box.appendChild(b);
    });
  }

  async function refreshTotals() {
    var today = new Date();
    var r = monthRange(today.getFullYear(), today.getMonth());
    var rows = await store.list(r.from, r.to);
    var t = ymd(today), day = 0, mon = 0;
    rows.forEach(function (x) {
      mon += Number(x.amount);
      if (x.spent_on === t) day += Number(x.amount);
    });
    $("today-total").textContent = rupees(day);
    $("month-total").textContent = rupees(mon);
  }

  async function onAdd(e) {
    e.preventDefault();
    var msg = $("add-msg");
    var amount = Number($("amount").value.replace(/,/g, "").trim());
    if (!isFinite(amount) || amount <= 0) return say(msg, "Enter an amount", true);
    if (!category) return say(msg, "Pick a category", true);
    var btn = e.target.querySelector("button[type=submit]");
    btn.disabled = true;
    try {
      await store.add({
        amount: Math.round(amount * 100) / 100,
        category: category,
        note: $("note").value.trim() || null,
        spent_on: $("date").value || ymd(new Date()),
      });
      say(msg, "Saved " + rupees(amount) + " · " + category);
      $("amount").value = "";
      $("note").value = "";
      await refreshTotals();
    } catch (err) {
      say(msg, "Could not save: " + err.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- insights tab ----------
  var DAY = 86400000;
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function parseYmd(s) {
    var p = s.split("-");
    return new Date(+p[0], +p[1] - 1, +p[2]);
  }
  function dayDiff(a, b) { return Math.round((a - b) / DAY); }
  function shortDate(d) { return d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }); }
  function compact(n) {
    if (n >= 100000) return "₹" + +(n / 100000).toFixed(1) + "L";
    if (n >= 1000) return "₹" + +(n / 1000).toFixed(1) + "k";
    return "₹" + Math.round(n);
  }

  // Start, end (exclusive) and previous start of the week or month around the anchor date.
  function period() {
    var a = view.anchor, y = a.getFullYear(), m = a.getMonth();
    if (view.mode === "week") {
      var start = new Date(y, m, a.getDate() - (a.getDay() + 6) % 7); // Monday
      var end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
      var last = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
      return {
        start: start, end: end,
        prev: new Date(start.getFullYear(), start.getMonth(), start.getDate() - 7),
        label: shortDate(start) + " – " + shortDate(last),
        word: "week",
      };
    }
    return {
      start: new Date(y, m, 1), end: new Date(y, m + 1, 1), prev: new Date(y, m - 1, 1),
      label: new Date(y, m, 1).toLocaleString("en-IN", { month: "long", year: "numeric" }),
      word: "month",
    };
  }

  // Week view: one bar per day. Month view: one bar per 7-day block, to compare weeks.
  function buckets(p) {
    if (view.mode === "week") {
      return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(function (l) { return { label: l, total: 0 }; });
    }
    var days = dayDiff(p.end, p.start), out = [];
    for (var d = 1; d <= days; d += 7) {
      var to = Math.min(d + 6, days);
      out.push({ label: d === to ? String(d) : d + "–" + to, total: 0 });
    }
    return out;
  }

  async function renderInsights() {
    var p = period();
    var today = new Date();
    var isCurrent = today >= p.start && today < p.end;
    $("period-label").textContent = p.label;
    $("next").disabled = isCurrent;
    document.querySelectorAll(".seg button").forEach(function (b) {
      b.setAttribute("aria-selected", String(b.dataset.mode === view.mode));
    });

    var bars = $("bars"), list = $("list"), chart = $("chart"), top = $("top");
    var all;
    try {
      all = await store.list(ymd(p.prev), ymd(p.end));
    } catch (err) {
      bars.replaceChildren(el("div", "empty", "Could not load: " + err.message));
      list.replaceChildren(); chart.replaceChildren(); top.hidden = true;
      return;
    }
    var startStr = ymd(p.start);
    var rows = all.filter(function (x) { return x.spent_on >= startStr; });
    var prevTotal = 0;
    all.forEach(function (x) { if (x.spent_on < startStr) prevTotal += Number(x.amount); });

    var total = 0, byCat = {}, bk = buckets(p);
    rows.forEach(function (x) {
      var a = Number(x.amount);
      total += a;
      byCat[x.category] = (byCat[x.category] || 0) + a;
      var i = dayDiff(parseYmd(x.spent_on), p.start);
      bk[view.mode === "week" ? i : Math.floor(i / 7)].total += a;
    });

    $("sum").textContent = rupees(total);
    var cmp = $("compare");
    cmp.className = "pill";
    if (!prevTotal) {
      cmp.textContent = "No spending the " + p.word + " before";
      cmp.classList.add("muted");
    } else if (total === prevTotal) {
      cmp.textContent = "Same as last " + p.word;
      cmp.classList.add("muted");
    } else {
      var pct = Math.round(Math.abs(total - prevTotal) / prevTotal * 100);
      var more = total > prevTotal;
      cmp.textContent = (more ? "▲ " : "▼ ") + pct + "% " + (more ? "more" : "less") +
        " than last " + p.word + " (" + rupees(prevTotal) + ")";
      cmp.classList.add(more ? "up" : "down");
    }
    var days = isCurrent ? dayDiff(new Date(today.getFullYear(), today.getMonth(), today.getDate()), p.start) + 1
                         : dayDiff(p.end, p.start);
    $("sum-sub").textContent = rows.length
      ? rows.length + (rows.length === 1 ? " expense · " : " expenses · ") + rupees(Math.round(total / days)) + " per day"
      : "";

    // Bar chart
    chart.replaceChildren();
    var maxB = Math.max.apply(null, bk.map(function (b) { return b.total; }));
    bk.forEach(function (b) {
      var col = el("div", "col");
      col.appendChild(el("div", "val", b.total ? compact(b.total) : ""));
      var area = el("div", "area"), fill = el("div", "fill" + (b.total && b.total === maxB ? " peak" : ""));
      fill.style.height = (maxB ? Math.max(b.total ? 3 : 0, b.total / maxB * 100) : 0) + "%";
      area.appendChild(fill);
      col.appendChild(area);
      col.appendChild(el("div", "lab", b.label));
      col.setAttribute("aria-label", b.label + ": " + rupees(b.total));
      chart.appendChild(col);
    });

    bars.replaceChildren();
    list.replaceChildren();
    top.hidden = true;
    if (!rows.length) {
      bars.appendChild(el("div", "empty", "Nothing spent this " + p.word + "."));
      return;
    }

    var cats = Object.keys(byCat).sort(function (a, b) { return byCat[b] - byCat[a]; });
    var max = byCat[cats[0]];
    top.hidden = false;
    top.textContent = "Most spent on " + cats[0] + ": " + rupees(max) + " (" + Math.round(max / total * 100) + "% of this " + p.word + ")";
    cats.forEach(function (name) {
      var bar = el("div", "bar"), row = el("div", "row");
      row.appendChild(el("span", "", icon(name) + "  " + name));
      row.appendChild(el("span", "", rupees(byCat[name]) + " · " + Math.round(byCat[name] / total * 100) + "%"));
      var track = el("div", "track"), fill = el("div", "fill");
      fill.style.width = Math.max(2, byCat[name] / max * 100) + "%";
      track.appendChild(fill);
      bar.appendChild(row);
      bar.appendChild(track);
      bars.appendChild(bar);
    });

    rows.sort(function (a, b) {
      return b.spent_on.localeCompare(a.spent_on) || String(b.created_at).localeCompare(String(a.created_at));
    });
    var lastDay = null;
    rows.forEach(function (x) {
      if (x.spent_on !== lastDay) {
        lastDay = x.spent_on;
        list.appendChild(el("div", "day", parseYmd(x.spent_on).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short" })));
      }
      var item = el("div", "item"), what = el("div", "what");
      what.appendChild(el("div", "", x.category));
      if (x.note) what.appendChild(el("div", "muted small", x.note));
      var del = el("button", "del", "×");
      del.type = "button";
      del.setAttribute("aria-label", "Delete " + x.category + " " + rupees(x.amount));
      del.addEventListener("click", async function () {
        if (!confirm("Delete " + rupees(x.amount) + " · " + x.category + "?")) return;
        try { await store.remove(x.id); } catch (err) { alert("Could not delete: " + err.message); }
        renderInsights();
        refreshTotals().catch(function () {});
      });
      item.appendChild(el("div", "ico", icon(x.category)));
      item.appendChild(what);
      item.appendChild(el("div", "amt", rupees(x.amount)));
      item.appendChild(del);
      list.appendChild(item);
    });
  }

  function shift(by) {
    var a = view.anchor;
    view.anchor = view.mode === "week"
      ? new Date(a.getFullYear(), a.getMonth(), a.getDate() + 7 * by)
      : new Date(a.getFullYear(), a.getMonth() + by, 1);
    renderInsights();
  }

  // ---------- login ----------
  var users = cfg.USERS || [];
  async function enter(user) {
    var known = users.filter(function (u) {
      return user && user.email && u.email.toLowerCase() === user.email.toLowerCase();
    })[0];
    var name = demo ? "Demo" : known ? known.name : "You";
    var hr = new Date().getHours();
    $("greet").textContent = hr < 12 ? "Good morning" : hr < 17 ? "Good afternoon" : "Good evening";
    $("hello").textContent = demo ? "Kharcha" : name;
    $("pname").textContent = name;
    $("avatar").textContent = name.charAt(0).toUpperCase();
    $("pinfo").textContent = demo ? "Demo mode: saved only on this device" : "Signed in as " + (known ? known.id : user.email);
    $("profile").open = false;
    $("date").value = ymd(new Date());
    $("demo-banner").hidden = !demo;
    $("logout").hidden = demo;
    view = { mode: "week", anchor: new Date() };
    show("add");
    try { await refreshTotals(); } catch (err) { say($("add-msg"), "Could not load: " + err.message, true); }
  }

  async function onLogin(e) {
    e.preventDefault();
    var msg = $("login-msg");
    var id = $("userid").value.trim().toLowerCase();
    var password = $("password").value;
    var who = users.filter(function (u) { return u.id === id; })[0];
    if (!who) return say(msg, "Unknown user ID", true);
    if (!password) return say(msg, "Enter your password", true);
    say(msg, "Please wait…");
    try {
      var user = await store.signIn(who.email, password);
      say(msg, "");
      $("password").value = "";
      await enter(user);
    } catch (err) {
      say(msg, /invalid login/i.test(err.message) ? "Wrong password" : err.message, true);
    }
  }

  // ---------- start ----------
  async function start() {
    renderCats();
    $("add-form").addEventListener("submit", onAdd);
    $("login-form").addEventListener("submit", onLogin);
    $("prev").addEventListener("click", function () { shift(-1); });
    $("next").addEventListener("click", function () { shift(1); });
    document.querySelectorAll(".seg button").forEach(function (b) {
      b.addEventListener("click", function () {
        view = { mode: b.dataset.mode, anchor: new Date() };
        renderInsights();
      });
    });
    $("logout").addEventListener("click", async function () {
      await store.signOut();
      $("add-msg").textContent = "";
      $("profile").open = false;
      show("login");
    });
    document.querySelectorAll("#tabs button").forEach(function (b) {
      b.addEventListener("click", function () {
        show(b.dataset.tab);
        if (b.dataset.tab === "insights") renderInsights();
      });
    });

    try {
      var user = await store.init();
      if (user) await enter(user); else show("login");
    } catch (err) {
      show("login");
      say($("login-msg"), "Could not connect: " + err.message, true);
    }
  }

  start();
})();
