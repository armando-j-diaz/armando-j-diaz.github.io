/* Sunny Coast instant price tool (/price/): one question per screen, progress bar, fade between screens.
   All prices come from /assets/pricing.json (the one settings file). */
(function () {
  "use strict";
  var S = null;
  var st = { units: [], unitIndex: 0, preciseStep: 0, contact: null, screen: "size", history: [] };
  var unit = blankUnit();

  function blankUnit() {
    return { size: null, tonsPick: null, system: null, budget: null, tier: null, addons: {}, precise: {} };
  }
  var loadedAt = Date.now();
  var PREVIEW = true; // review copy: always preview, never sends
  // CLEAN (Armando 2026-11-17): the review copy for Javier looks exactly like the live page (no yellow banner,
  // no version buttons, no yellow blanks) but still never sends anything and still shows every home question.
  var CLEAN = true; // review copy looks like the live page (Armando 2026-11-17)
  var UI = PREVIEW && !CLEAN;   // show the preview-only helpers
  var REDUCED = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var BRANDS = ["goodman", "carrier", "rheem", "lennox"];   // 2026-12-10: Trane off the "we install" list, for now
  var PRODUCT_BRANDS = ["carrier", "goodman"];
  var PRODUCT_PHOTOS = {
    standard: { trane: "trane-standard.webp", carrier: "carrier-standard.webp", goodman: "goodman.webp" },
    comfort: { trane: "trane-comfort.webp", carrier: "carrier.webp", goodman: "goodman-comfort.webp" },
    premium: { trane: "trane.webp", carrier: "carrier-premium.webp", goodman: "goodman-premium.webp?v=gsxc16" }
  };
  var HCP_BOOK = "https://book.housecallpro.com/book/Sunny-Coast-AC/7ded0123547b443a8700ed0e6487db37?v2=true";   // "book online" = Housecall Pro (site rule 12/6)
  var TOUCH = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  // FLOW = the order of the screens (set "flow" in pricing.json; ?flow= overrides it in preview only)
  //   "after": prices on the 3 cards first, then upgrades, then the estimate (the original)
  //   "before": upgrades first, then the 3 cards with prices that already include them
  //   "last": the 3 cards without prices, then upgrades, and the first price shows on the estimate
  //   "combined": optional upgrades, then system tiers, then the first price on the estimate
  var FLOWS = { after: "Prices first", before: "Upgrades first", last: "Price at the end", combined: "Final preview" };
  var FLOW = "after";
  var UPGRADES_FIRST = false;
  var PRICE_ON_ESTIMATE = false;
  var STEPS = ["size", "system", "budget", "prices", "addons", "estimate", "contact", "done"];
  var STEP_LABEL = { size: "AC size", system: "Your system", budget: "Your budget", prices: "Your prices", addons: "Upgrades", notice: "Before your price", estimate: "Your estimate", contact: "Contact", special: "Contact", done: "Done" };
  function setFlow(f) {
    FLOW = FLOWS[f] ? f : "after";
    UPGRADES_FIRST = FLOW === "before" || FLOW === "combined";
    PRICE_ON_ESTIMATE = FLOW === "last" || FLOW === "combined";
    STEPS = UPGRADES_FIRST ? ["size", "system", "budget", "addons", "prices", "notice", "estimate", "contact", "done"] : ["size", "system", "budget", "prices", "addons", "notice", "estimate", "contact", "done"];
    STEP_LABEL.prices = PRICE_ON_ESTIMATE ? "Pick a system" : "Your prices";
  }
  function joinAnd(l) { return l.length < 2 ? l.join("") : l.slice(0, -1).join(", ") + " and " + l[l.length - 1]; }
  function chosenAddons() { return S.addons.filter(function (a) { return unit.addons[a.id]; }); }

  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function ga(n, p) { try { if (window.gtag) window.gtag("event", n, p || {}); } catch (e) {} }
  function money(n) { return "$" + Math.round(n).toLocaleString("en-US"); }
  function missing(t) { return UI ? '<span class="pt-missing">' + (t || "$ —") + "</span>" : ""; }

  // ---------- price math ----------
  function sizeObj(unit) { return S.sizes.filter(function (x) { return x.id === unit.size; })[0]; }
  function sysObj(unit) { return S.systems.filter(function (x) { return x.id === unit.system; })[0]; }
  function sysKey(unit) { var s = sysObj(unit); return s ? (s.use || s.id) : null; }
  function tons(unit) { if (unit.tonsPick) return Number(unit.tonsPick); var z = sizeObj(unit); return z ? z.tons : null; }
  var TONS = ["2", "2.5", "3", "3.5", "4", "5"];
  function recCount() { var n = S.addons.filter(function (a) { return a.active && a.recommended; }).length; return n === 2 ? "2" : String(n); }
  function tierObj(id) { return S.tiers.filter(function (t) { return t.id === id; })[0]; }
  function add(a, b) { if (!a || !b) return null; return [a[0] + b[0], a[1] + b[1]]; }
  function adjustments(unit) {
    var out = [0, 0], ok = true, lines = [];
    (S.adjustments || []).forEach(function (a) {
      var qx = (S.questions || []).filter(function (x) { return x.id === a.question; })[0];
      if (qx && qx.only_for && qx.only_for.indexOf(sysKey(unit)) < 0) return;
      if (unit.precise[a.question] === a.answer) {
        if (a.price) { out = add(out, a.price); lines.push([a.label, a.price]); } else { ok = false; lines.push([a.label, null]); }
      }
    });
    return { sum: ok ? out : null, lines: lines };
  }
  function preciseQuestions(anySystem) {
    // a question shows if it fits this system type, and (live site) one of its answers adds cost.
    // anySystem: before the system is picked, count every question so "Step x of y" doesn't jump.
    return (S.questions || []).filter(function (x) {
      if (!anySystem && x.only_for && x.only_for.indexOf(sysKey(unit)) < 0) return false;
      return PREVIEW || (S.adjustments || []).some(function (a) { return a.question === x.id && a.price; });
    });
  }
  function basePrice(t, unit) { return t.prices && t.prices[sysKey(unit)] && t.prices[sysKey(unit)][String(tons(unit))]; }
  function tierRange(t, unit) { var p = basePrice(t, unit); return p ? add(p, adjustments(unit).sum) : null; }
  function addonRange(unit) {
    var out = [0, 0], ok = true;
    S.addons.forEach(function (a) { if (unit.addons[a.id]) { if (a.price) out = add(out, a.price); else ok = false; } });
    return ok ? out : null;
  }
  function rangeText(r) { return r ? money(r[0]) + " to " + money(r[1]) : null; }
  function unitTotal(unit) {
    return add(tierRange(tierObj(unit.tier), unit), addonRange(unit));
  }
  function estimateTotals() {
    var subtotal = st.units.map(unitTotal).reduce(add, [0, 0]);
    var percent = Number((S.multi_ac || {}).discount_percent) || 0;
    var savings = subtotal && st.units.length > 1 && percent ? subtotal.map(function (price) {
      return Math.round(price * percent / 100);
    }) : null;
    var total = savings ? [subtotal[0] - savings[0], subtotal[1] - savings[1]] : subtotal;
    return { percent: percent, savings: savings, total: total };
  }
  function monthly(low) {
    var f = S.financing || {};
    if (!f.available || !f.months || f.apr_percent == null || !low) return null;
    var n = f.months, r = f.apr_percent / 1200;
    return "or about " + money(r ? low * r / (1 - Math.pow(1 + r, -n)) : low / n) + "/month with financing";
  }
  function monthlyLine(r) {
    var m = r ? monthly(r[0]) : null;
    if (m) return '<p class="pt-monthly">' + m + "*</p>";
    if (S.financing && S.financing.available) return '<p class="pt-monthly">Financing available on qualifying installs</p>';
    return "";
  }

  // ---------- budget (Armando 2026-12-11) ----------
  // One question before "Pick a system". 5 ranges built from this home's tier prices: 2 fit Standard, 2 fit Comfort,
  // 1 fits Premium. It only tags the tier that fits ("Fits your budget"); all three stay on screen.
  // Monthly ranges show only once the lender's APR and term are in pricing.json "financing"; until then, "Financing available".
  function r500(n) { return Math.round(n / 500) * 500; }
  function monthlyAmt(low) {
    var f = S.financing || {};
    if (!f.available || !f.months || f.apr_percent == null || !low) return null;
    var n = f.months, r = f.apr_percent / 1200;
    return r ? low * r / (1 - Math.pow(1 + r, -n)) : low / n;
  }
  function budgetBands(u) {
    var p = {}; var ok = ["standard", "comfort", "premium"].every(function (id) { var t = tierObj(id); p[id] = t && tierRange(t, u); return !!p[id]; });
    if (!ok) return null;
    var a = r500((p.standard[0] + p.standard[1]) / 2), b = r500(p.comfort[0]), c = r500((p.comfort[0] + p.comfort[1]) / 2), d = r500(p.premium[0]);
    var bands = (a < b && b < c && c < d) ? [
      { id: "b1", max: a, tier: "standard" }, { id: "b2", min: a, max: b, tier: "standard" },
      { id: "b3", min: b, max: c, tier: "comfort" }, { id: "b4", min: c, max: d, tier: "comfort" }, { id: "b5", min: d, tier: "premium" }
    ] : [   // prices too close together for 5 clean ranges: fall back to one range per tier
      { id: "b1", max: r500(p.comfort[0]), tier: "standard" }, { id: "b3", min: r500(p.comfort[0]), max: r500(p.premium[0]), tier: "comfort" }, { id: "b5", min: r500(p.premium[0]), tier: "premium" }
    ];
    bands.forEach(function (x) {
      x.label = x.min == null ? "Under " + money(x.max) : x.max == null ? money(x.min) + " or more" : money(x.min) + " to " + money(x.max);
      var lo = monthlyAmt(x.min || x.max * 0.8), hi = x.max ? monthlyAmt(x.max) : null;
      x.monthly = lo ? (hi ? "About " + money(lo) + " to " + money(hi) + "/month*" : "About " + money(lo) + "/month or more*") : "";
    });
    return bands;
  }
  function budgetBand(u) { var b = budgetBands(u); return b ? b.filter(function (x) { return x.id === u.budget; })[0] : null; }
  var BAND_TIER = { b1: "standard", b2: "standard", b3: "comfort", b4: "comfort", b5: "premium" };   // same split as the ranges
  function budgetTier(u) { var x = budgetBand(u); return x ? x.tier : (u.budget && BAND_TIER[u.budget]) || null; }
  // "Our team's pick": the tier that fits their budget; with no budget answer, the default pick from pricing.json (Armando 12/11)
  function pickFor(t) { var bt = budgetTier(unit); return bt ? t.id === bt : !!t.pick; }
  function showBudget() { return !!budgetBands(unit) || PREVIEW; }   // live site: only once Javier's prices are in (preview + review copy show placeholders)
  function afterSystem() { return showBudget() ? "budget" : (UPGRADES_FIRST ? "addons" : "prices"); }
  function afterBudget() { return UPGRADES_FIRST ? "addons" : "prices"; }

  // ---------- screen engine ----------
  function progress(screen) {
    var bar = $("pt-progress"); if (!bar) return;
    if (screen === "intro") { bar.hidden = true; return; }
    bar.hidden = false;
    var key = screen === "precise" ? st.history[st.history.length - 1] : screen === "special" ? "contact" : screen;
    var steps = showBudget() ? STEPS : STEPS.filter(function (x) { return x !== "budget"; });
    var i = steps.indexOf(key); if (i < 0) return;
    var count = preciseQuestions(!unit.system).length;
    if (i > steps.indexOf("system")) i += count;
    if (screen === "precise" && key === "system") i += st.preciseStep + 1;
    var pct = Math.round(((i + 1) / (steps.length + count)) * 100);
    $("pt-progress-fill").style.width = pct + "%";
    bar.setAttribute("aria-valuenow", String(pct));
    var total = steps.indexOf("estimate") + count;   // question screens before the estimate
    var label = screen === "precise" ? "Home details" : STEP_LABEL[screen] || "";
    var unitLabel = st.units.length && i + 1 <= total ? "AC " + (st.unitIndex + 1) + " · " : "";
    $("pt-progress-label").textContent = unitLabel + (i + 1 <= total ? "Step " + (i + 1) + " of " + total + " · " : "") + label;
  }
  function go(screen, opts) {
    opts = opts || {};
    if (!opts.back && st.screen !== screen) st.history.push(st.screen);
    st.screen = screen;
    var stage = $("pt-stage");
    var swap = function () {
      stage.innerHTML = SCREENS[screen]();
      BIND[screen] && BIND[screen]();
      progress(screen);
      startProductFade(stage);
      if (!opts.noScroll) {
        var h = stage.querySelector("h1, h2");
        if (h) { h.setAttribute("tabindex", "-1"); try { h.focus({ preventScroll: true }); } catch (e) {} }
        var app = $("pt-app"), top = app.getBoundingClientRect().top;
        if (top < 0 || top > 110) app.scrollIntoView({ behavior: REDUCED ? "auto" : "smooth", block: "start" });
      }
      requestAnimationFrame(function () { stage.classList.remove("is-out"); });
      if (screen === "prices") startBrandFade();
    };
    if (REDUCED || opts.instant) { stage.classList.remove("is-out"); swap(); return; }
    stage.classList.add("is-out");
    setTimeout(swap, 260);
  }
  function back() {
    if ($("pt-stage").classList.contains("is-out")) return;
    var prev = st.history.pop() || "size";
    if (prev === "precise") st.preciseStep = preciseQuestions().length - 1;
    go(prev, { back: true });
  }
  function startUnit(index) {
    var saved = st.units[index];
    unit = saved ? Object.assign({}, saved, {
      addons: Object.assign({}, saved.addons),
      precise: Object.assign({}, saved.precise)
    }) : blankUnit();
    st.unitIndex = index;
    st.preciseStep = 0;
    st.history = [];
    go("size", { back: true });
  }
  function returnToEstimate() {
    if ($("pt-stage").classList.contains("is-out")) return;
    st.history = [];
    go("estimate", { back: true });
  }
  function openPrecise() {
    if ($("pt-stage").classList.contains("is-out")) return;
    st.preciseStep = 0;
    go("precise");
  }
  function nav(backLabel, nextLabel, nextId, disabled) {
    return '<div class="pt-nav">' +
      (backLabel ? '<button type="button" class="pt-back" data-back>&larr; ' + backLabel + "</button>" : "<span></span>") +
      (nextLabel ? '<button type="button" class="btn btn-primary pt-next" id="' + nextId + '"' + (disabled ? " disabled" : "") + ">" + nextLabel + "</button>" : "") + "</div>";
  }
  function bindBack() { var b = document.querySelector("#pt-stage [data-back]"); if (b) b.addEventListener("click", back); }
  function tiles(name, items, wide, labelFn, current) {
    return '<div class="pt-tiles' + (wide ? " pt-tiles--wide" : "") + '" role="radiogroup">' + items.map(function (x) {
      return '<label class="pt-tile"><input type="radio" name="' + name + '" value="' + esc(x.id) + '"' + (current === x.id ? " checked" : "") + "><span>" + labelFn(x) + "</span></label>";
    }).join("") + "</div>";
  }
  function bindTiles(name, nextId, onPick) {
    document.querySelectorAll('#pt-stage input[name="' + name + '"]').forEach(function (i) {
      i.addEventListener("change", function () { onPick(i.value); var n = $(nextId); if (n) n.disabled = false; });
    });
  }

  // ---------- screens ----------
  var SCREENS = {
    size: function () {
      var ac = st.units.length ? "AC " + (st.unitIndex + 1) : "this AC";
      return '<div class="pt-screen"><h2 class="pt-h">How much space does ' + ac + ' cool?</h2><p class="pt-help">Use the square feet cooled by this AC. A good guess is fine.</p>' +
        tiles("size", S.sizes, false, function (x) { return esc(x.label); }, unit.size) +
        '<p class="pt-or"><span>or</span></p><h3 class="pt-h3">Know the size of this AC?</h3><p class="pt-help">It\'s in "tons" on the label of the outside unit. Skip this if you\'re not sure.</p>' +
        tiles("tons", TONS.map(function (t) { return { id: t, label: t + " tons" }; }), false, function (x) { return esc(x.label); }, unit.tonsPick) +
        nav(st.units.length ? "Back to estimate" : null, "Continue", "pt-next", !(unit.size || unit.tonsPick)) + "</div>";
    },
    system: function () {
      return '<div class="pt-screen"><h2 class="pt-h">What kind of system do you have now?</h2>' +
        tiles("system", S.systems, true, function (x) { return esc(x.short || x.label) + (x.desc ? "<small>" + esc(x.desc) + "</small>" : ""); }, unit.system) + nav("Back", "Continue", "pt-next", !unit.system) + "</div>";
    },
    budget: function () {
      var bands = budgetBands(unit), t = tons(unit);
      var items = bands ? bands.map(function (x) { return { id: x.id, label: x.label, small: x.monthly }; })
        : ["b1", "b2", "b3", "b4", "b5"].map(function (id, i) { return { id: id, label: "Range " + (i + 1) + " (from Javier\'s prices)", small: ["Fits Standard", "Fits Standard", "Fits Comfort", "Fits Comfort", "Fits Premium"][i] }; });
      items.push({ id: "none", label: "Not sure yet", small: "Show me all three" });
      var fin = S.financing && S.financing.available;
      var anyMonthly = bands && bands.some(function (x) { return x.monthly; });
      return '<div class="pt-screen"><h2 class="pt-h">What budget are you working with?</h2>' +
        '<p class="pt-help">For a ' + t + '-ton system. Pick what feels right. We\'ll point you to the system that fits, and you\'ll still see all three.</p>' +
        tiles("budget", items, true, function (x) { return esc(x.label) + (x.small ? "<small>" + esc(x.small) + "</small>" : ""); }, unit.budget) +
        (anyMonthly ? '<p class="pt-help pt-foot">*Monthly payments are an estimate. They depend on approval by the lender.</p>'
          : fin ? '<p class="pt-help">Financing is available. Ask us about monthly payments.</p>' : "") +
        nav("Back", "Continue", "pt-next", !unit.budget) + "</div>";
    },
    prices: function () {
      var t = tons(unit), sz = "For a " + t + "-ton system" + (unit.system === "unsure" ? ", inside and outside unit" : "");
      var head, sub, teaser;
      if (FLOW === "combined") {
        head = "Pick your system"; sub = sz + ". Choose an option to see your estimate.";
      } else if (FLOW === "last") {
        head = "Pick your system"; sub = sz + ". Your price comes after the next step.";
        teaser = "Pick one to see the upgrades we recommend in Miami, and your price.";
      } else if (FLOW === "before") {
        var ch = chosenAddons();
        head = "Your price ranges"; sub = sz + (ch.length ? ", with " + joinAnd(ch.map(function (a) { return esc(a.short || a.name); })) + "." : ", no upgrades.");
        teaser = "Pick the one that fits your home.";
      } else {
        head = "Your price ranges"; sub = sz + ".";
        teaser = (TOUCH ? "Tap" : "Click") + " <strong>Customize</strong> to see our recommendations.";
      }
      var bt = budgetTier(unit), bto = bt && tierObj(bt);
      return '<div class="pt-screen pt-screen--wide"><h2 class="pt-h">' + head + "</h2>" +
        '<p class="pt-sub">' + sub + "</p>" +
        (bto ? '<p class="pt-fit-line">For your budget, we\'d look at <strong>' + esc(bto.name) + "</strong>. You can pick any of the three.</p>" : "") +
        (teaser ? '<p class="pt-teaser">' + teaser + "</p>" : "") +
        (PRICE_ON_ESTIMATE ? '<p class="pt-help">Photos show examples. We confirm the exact brand and model before you decide.</p>' : "") +
        '<div class="pt-tiers">' + S.tiers.map(tierCard).join("") + "</div>" + brandStrip() +
        (preciseQuestions().length ? '<button type="button" class="pt-link" id="pt-precise-open">Change my home details</button>' : "") +
        (!PRICE_ON_ESTIMATE && monthly(1) ? '<p class="pt-help pt-foot">*Monthly payments are an estimate. They depend on approval by the lender.</p>' : "") +
        nav(UPGRADES_FIRST ? "Change my upgrades" : "Change my answers", null) + "</div>";
    },
    precise: function () {
      var question = preciseQuestions()[st.preciseStep];
      var answer = unit.precise[question.id];
      var options = question.options.map(function (o) { return { id: o[0], label: o[1] }; });
      return '<div class="pt-screen"><h2 class="pt-h">' + esc(question.label) + '</h2>' +
        '<p class="pt-help">' + esc(question.help || "Not sure? Skip it.") + "</p>" +
        tiles("pt-detail", options, false, function (o) { return esc(o.label); }, answer) +
        '<button type="button" class="pt-link" id="pt-skip" ' + (answer ? "" : "hidden") + '>Skip this question</button>' +
        nav("Back", answer ? "Continue" : "Skip", "pt-next", false) + "</div>";
    },
    addons: function () {
      var t = tierObj(unit.tier), act = S.addons.filter(function (a) { return a.active; });
      var price = function (a) {
        if (FLOW === "combined") return "";
        return '<span class="pt-addon-price">' + (a.price ? "+" + rangeText(a.price) : UI ? missing("+$ —") : "Ask us") + "</span>";
      };
      var rec = act.filter(function (a) { return a.recommended; }).map(function (a) {
        var ph = a.photos && a.photos.length ? '<div class="pt-insight-pair">' + a.photos.map(function (f) {
            return '<figure class="pt-pair-' + (f.tag === "With" ? "good" : "bad") + '"><img src="' + "/sc-price/assets/price/addons/" + esc(f.src) + '" alt="' + esc(f.alt || "") + '" loading="lazy" decoding="async"><figcaption>' + esc(f.tag) + "</figcaption></figure>";
          }).join("") + "</div>"
          : a.photo ? '<img class="pt-insight-img" src="' + "/sc-price/assets/price/addons/" + esc(a.photo) + '" alt="' + esc(a.photo_alt || a.name) + '" loading="lazy" decoding="async">'
          : (UI && "photo" in a ? '<div class="pt-insight-img pt-insight-img--none">' + missing("Photo coming") + "</div>" : "");
        return '<article class="pt-insight">' + ph + '<h3>' + esc(a.name) + '</h3>' +
          (a.problem ? '<p class="pt-insight-k">The problem</p><p>' + esc(a.problem) + "</p>" : "") +
          '<p class="pt-insight-k">What it does</p><p>' + esc(a.fix || a.why) + "</p>" +
          '<label class="pt-insight-add"><input type="checkbox" value="' + a.id + '"' + (unit.addons[a.id] ? " checked" : "") + '><span>Add to my system</span>' + price(a) + "</label></article>";
      }).join("");
      var more = act.filter(function (a) { return !a.recommended; }).map(function (a) {
        return '<li><label class="pt-addon"><input type="checkbox" value="' + a.id + '"' + (unit.addons[a.id] ? " checked" : "") + '><span><span class="pt-addon-name">' + esc(a.name) + '</span><span class="pt-addon-why">' + esc(a.why) + '</span></span>' + price(a) + "</label></li>";
      }).join("");
      var help = FLOW === "combined" ? "Choose any upgrades you’d like to include in your estimate."
        : FLOW === "before" ? "Here's what we'd add in a Miami home, and why. Check the ones you want and we'll add them to your prices on the next screen."
        : "Here's what we'd add in a Miami home, and why. Nothing is added unless you check it.";
      return '<div class="pt-screen">' + (t && !UPGRADES_FIRST ? '<p class="pt-chosen">Your system: <strong>' + esc(t.name) + "</strong></p>" : "") +
        '<h2 class="pt-h">' + (FLOW === "combined" ? "Optional upgrades" : FLOW === "before" ? "First, " + recCount() + " upgrades we recommend in Miami" : "What we\'d add in a Miami home") + '</h2><p class="pt-help">' + help + "</p>" +
        (FLOW === "combined" ? '<button type="button" class="pt-link pt-skip-upgrades" id="pt-skip-upgrades">Skip upgrades</button>' : "") +
        '<div class="pt-insights">' + rec + "</div>" +
        (more ? '<details class="pt-more"><summary>More options</summary><ul class="pt-addons">' + more + "</ul></details>" : "") +
        nav("Back", FLOW === "combined" ? "Choose a system" : FLOW === "before" ? "See my prices" : FLOW === "last" ? "See my price" : "See my estimate", "pt-next", false) + "</div>";
    },
    notice: function () {
      // 2026-11-17 (Armando): make sure people know it's only an estimate before they see a number
      var pf = S.proof || {};
      return '<div class="pt-screen pt-notice"><h2 class="pt-h">Before you see your price</h2>' +
        '<p class="pt-sub"><strong>This is an online estimate.</strong></p><ul class="pt-notice-list">' +
        "<li><strong>Every home is different.</strong> Things we can't see online, like your ducts or wiring, can change the price.</li>" +
        '<li>For a real price, book a <strong>free estimate</strong>: <a href="' + S.phone_href + '">call us</a> or <a href="' + HCP_BOOK + '" target="_blank" rel="noopener">book online</a>.</li></ul>' +
        nav("Back", "Got it, show my estimate", "pt-next", false) + "</div>";
    },
    estimate: function () {
      var t = tierObj(st.units[0].tier), totals = estimateTotals();
      var offer = totals.percent && st.units.length === 1 ? 'Get ' + totals.percent + '% off when we install 2 or more ACs.' : "";
      return '<div class="pt-screen"><h2 class="pt-h">Your estimate</h2>' +
        (PRICE_ON_ESTIMATE ? '<div class="pt-estimate-photo">' + productPhotos(t.id) + '</div>' : "") +
        '<div class="pt-sum">' + st.units.map(estimateUnit).join("") +
        (totals.percent && st.units.length > 1 ? '<p class="pt-savings"><strong>' + totals.percent + '% off for 2 or more ACs</strong>' +
          (totals.savings ? '<span>Save ' + rangeText(totals.savings) + '</span>' : '') + '</p>' : "") +
        '<div class="pt-total"><span>Estimated total</span><strong>' + (totals.total ? rangeText(totals.total) : (UI ? missing("$ — to $ —") : "At your free estimate")) + "</strong></div>" + monthlyLine(totals.total) +
        '<div class="pt-add-ac">' + (offer ? '<strong>' + offer + '</strong>' : "") +
        '<button type="button" class="btn btn-outline" id="pt-add-ac">+ Add another AC</button></div>' +
        '<div class="pt-ask"><h3>Want us to call you about these options?</h3><p class="pt-sub">No pressure. We answer your questions and set up your free estimate if you want one.</p>' +
        '<div class="pt-ask-btns"><button type="button" class="btn btn-primary" id="pt-yes">Yes, call me</button><button type="button" class="btn btn-outline" id="pt-no">No thanks</button></div></div>' +
        estimateVideo() +
        '<p class="pt-note">This is an estimate. We confirm your final price when we come out for your free estimate, before any work starts. If something at your home changes the price, we explain why and give you the new price in writing first.</p>' +
        (S.proof ? '<p class="pt-proof-est">Based on ' + esc(S.proof.installs) + ' new AC systems our team installed in ' + esc(S.proof.area) + ' this past year.</p>' : "") + "</div></div>";
    },
    contact: function () { return '<div class="pt-screen">' + leadForm(st.contact) + nav("Back", null) + "</div>"; },
    special: function () {
      var z = sizeObj(unit), s = sysObj(unit), why = !s.priced ? s.note : (z && z.note) || "";
      return '<div class="pt-screen"><h2 class="pt-h">Let\'s get you a real price</h2><p class="pt-sub">' + esc(why) + "</p>" +
        leadForm("call", true) +
        (st.units.length ? '<button type="button" class="pt-link" id="pt-keep-estimate">Back to my estimate</button>' : "") +
        nav("Back", null) + "</div>";
    },
    done: function () {
      var call = st.contact === "call";
      return '<div class="pt-screen pt-done"><div class="pt-check" aria-hidden="true"></div><h2 class="pt-h">' + (UI ? "Preview: nothing was sent" : "Thank you, you're all set") + "</h2>" +
        '<p class="pt-sub">' + (UI ? "On the live site this " + (call ? "sends your request to our team." : "emails the customer this estimate.") :
          (call ? "We got your request and will call you as soon as we can." : "We'll email your estimate shortly. Look it over whenever you're ready.")) + "</p>" +
        '<p>Questions now? Call or text <a href="' + S.phone_href + '">' + esc(S.phone) + "</a>.</p>" +
        '<button type="button" class="pt-link" id="pt-restart">Start over</button></div>';
    }
  };

  var BIND = {
    notice: function () {
      bindBack();
      $("pt-next").addEventListener("click", function () {
        if ($("pt-stage").classList.contains("is-out")) return;
        ga("price_tool_notice_ok");
        st.units[st.unitIndex] = unit;
        returnToEstimate();
      });
    },
    size: function () {
      function started() { if (!st.started) { st.started = true; ga("price_tool_start"); } }
      function clear(name) { document.querySelectorAll('#pt-stage input[name="' + name + '"]').forEach(function (i) { i.checked = false; }); }
      bindTiles("size", "pt-next", function (v) { started(); unit.size = v; unit.tonsPick = null; clear("tons"); });
      bindTiles("tons", "pt-next", function (v) { started(); unit.tonsPick = v; unit.size = null; clear("size"); });
      var cancel = document.querySelector("#pt-stage [data-back]");
      if (cancel) cancel.addEventListener("click", returnToEstimate);
      $("pt-next").addEventListener("click", function () { go("system"); });
    },
    system: function () {
      bindBack(); bindTiles("system", "pt-next", function (v) { unit.system = v; });
      $("pt-next").addEventListener("click", function () {
        if ($("pt-stage").classList.contains("is-out")) return;
        ga("price_tool_result", { size: unit.size, system: unit.system });
        var questions = preciseQuestions();
        Object.keys(unit.precise).forEach(function (id) {
          if (!questions.some(function (q) { return q.id === id; })) delete unit.precise[id];
        });
        if (!sysObj(unit).priced || !tons(unit)) go("special");
        else if (questions.length) openPrecise();
        else go(afterSystem());
      });
    },
    budget: function () {
      bindBack();
      bindTiles("budget", "pt-next", function (v) { unit.budget = v; });
      $("pt-next").addEventListener("click", function () {
        if ($("pt-stage").classList.contains("is-out")) return;
        var x = budgetBand(unit);
        ga("price_tool_budget", { band: unit.budget, tier: x ? x.tier : "none" });
        go(afterBudget());
      });
    },
    prices: function () {
      bindBack();
      document.querySelectorAll(".pt-tier").forEach(function (card) {
        var b = card.querySelector(".pt-choose");
        card.addEventListener("click", function (e) { if (e.target.closest("a") || $("pt-stage").classList.contains("is-out")) return; unit.tier = b.getAttribute("data-tier"); ga("price_tool_tier", { tier: unit.tier, flow: FLOW }); go(UPGRADES_FIRST ? "notice" : "addons"); });
      });
      var po = $("pt-precise-open"); if (po) po.addEventListener("click", openPrecise);
    },
    precise: function () {
      var stage = $("pt-stage");
      var questions = preciseQuestions();
      var question = questions[st.preciseStep];
      var next = $("pt-next");
      var skip = $("pt-skip");
      stage.querySelector("[data-back]").addEventListener("click", function () {
        if (stage.classList.contains("is-out")) return;
        if (st.preciseStep === 0) { back(); return; }
        st.preciseStep--;
        go("precise");
      });
      function advance(clearAnswer) {
        if (stage.classList.contains("is-out")) return;
        if (clearAnswer) delete unit.precise[question.id];
        if (st.preciseStep === questions.length - 1) {
          if (st.history[st.history.length - 1] === "system") go(afterSystem());
          else back();
          return;
        }
        st.preciseStep++;
        go("precise");
      }
      bindTiles("pt-detail", "pt-next", function (value) {
        unit.precise[question.id] = value;
        ga("price_tool_precise", { q: question.id });
        next.textContent = "Continue";
        skip.hidden = false;
      });
      skip.addEventListener("click", function () { advance(true); });
      next.addEventListener("click", function () { advance(false); });
    },
    addons: function () {
      bindBack();
      document.querySelectorAll('#pt-stage input[type="checkbox"]').forEach(function (c) {
        c.addEventListener("change", function () { unit.addons[c.value] = c.checked; ga("price_tool_addon", { addon: c.value, on: c.checked }); });
      });
      var skip = $("pt-skip-upgrades");
      if (skip) skip.addEventListener("click", function () {
        if ($("pt-stage").classList.contains("is-out")) return;
        unit.addons = {};
        go("prices");
      });
      $("pt-next").addEventListener("click", function () {
        if ($("pt-stage").classList.contains("is-out")) return;
        go(UPGRADES_FIRST ? "prices" : "notice");
      });
    },
    estimate: function () {
      bounceAsk();
      $("pt-add-ac").addEventListener("click", function () {
        if ($("pt-stage").classList.contains("is-out")) return;
        ga("price_tool_add_ac", { n: st.units.length + 1 });
        startUnit(st.units.length);
      });
      document.querySelectorAll("#pt-stage [data-edit-ac]").forEach(function (b) {
        b.addEventListener("click", function () {
          if (!$("pt-stage").classList.contains("is-out")) startUnit(Number(b.dataset.editAc));
        });
      });
      document.querySelectorAll("#pt-stage [data-remove-ac]").forEach(function (b) {
        b.addEventListener("click", function () {
          if ($("pt-stage").classList.contains("is-out")) return;
          st.units.splice(Number(b.dataset.removeAc), 1);
          go("estimate", { back: true });
        });
      });
      $("pt-yes").addEventListener("click", function () { st.contact = "call"; ga("price_tool_call_yes"); go("contact"); });
      $("pt-no").addEventListener("click", function () { st.contact = "email"; ga("price_tool_call_no"); showBar(); go("contact"); });
    },
    contact: function () { bindBack(); bindLead(); },
    special: function () {
      st.contact = "call";
      bindBack();
      bindLead();
      var keep = $("pt-keep-estimate");
      if (keep) keep.addEventListener("click", returnToEstimate);
    },
    done: function () {
      $("pt-restart").addEventListener("click", function () {
        st.units = [];
        st.contact = null;
        st.started = false;
        var bar = $("pt-bar"); if (bar) { bar.remove(); document.body.classList.remove("pt-has-bar"); }
        startUnit(0);
      });
    }
  };

  // ---------- pieces ----------
  function estimateUnit(ac, index) {
    var number = index + 1, t = tierObj(ac.tier), system = sysObj(ac);
    var base = basePrice(t, ac);
    var detail = system.use ? "Split system assumed" : system.label;
    var rows = [[t.name + ", " + tons(ac) + " tons", base ? rangeText(base) : null]];
    adjustments(ac).lines.forEach(function (line) { rows.push([line[0], line[1] ? "+" + rangeText(line[1]) : null]); });
    S.addons.filter(function (a) { return ac.addons[a.id]; }).forEach(function (a) {
      rows.push([a.name, a.price ? "+" + rangeText(a.price) : null]);
    });
    return '<section class="pt-ac"><div class="pt-ac-heading"><h3>AC ' + number + '</h3><div class="pt-ac-actions">' +
      '<button type="button" class="pt-back" data-edit-ac="' + index + '" aria-label="Edit AC ' + number + '">Edit</button>' +
      (st.units.length > 1 ? '<button type="button" class="pt-back" data-remove-ac="' + index + '" aria-label="Remove AC ' + number + '">Remove</button>' : "") +
      '</div></div><p class="pt-help">' + esc(detail) + '</p><ul class="pt-sum-rows">' +
      rows.map(function (r) {
        return "<li><span>" + esc(r[0]) + "</span><span>" + (r[1] || (UI ? missing() : "At your visit")) + "</span></li>";
      }).join("") + "</ul></section>";
  }
  function estimateVideo() {
    // 2026-12-11 (Armando): a short "how to pick an AC company when quotes are close" video under the estimate.
    // Off until it's recorded: set estimate_video.on + url in pricing.json. Below the call question so it never competes with it.
    var v = S.estimate_video || {};
    if (!v.on || !v.url) return UI ? '<div class="pt-video-card">' + missing("Video card (off until the video is recorded)") + "</div>" : "";
    return '<a class="pt-video-card" href="' + esc(v.url) + '" data-ga="price_tool_video"><span class="pt-video-play" aria-hidden="true"></span><span><strong>' +
      esc(v.title || "Getting other quotes?") + "</strong><small>" + esc(v.sub || "") + "</small></span></a>";
  }
  function brandStrip() {
    return '<div class="pt-brands"><div class="pt-brand-photos" id="pt-brand-photos">' +
      BRANDS.map(function (b, i) { return '<img src="/sc-price/assets/price/brands/' + b + '.jpg" alt="A ' + b.charAt(0).toUpperCase() + b.slice(1) + ' unit from one of our team\'s jobs" class="b-' + b + (i === 0 ? " on" : "") + '">'; }).join("") +
      '</div><p class="pt-brands-text"><strong>We install Carrier, Goodman, Rheem and Lennox</strong>Today’s major brands have more in common than they used to, and most give 10+ years on parts. Tell us if you have a favorite.</p></div>';
  }
  function startBrandFade() {
    clearInterval(startBrandFade.t);
    var w = $("pt-brand-photos"); if (!w || REDUCED) return;
    var imgs = w.querySelectorAll("img"), i = 0;
    startBrandFade.t = setInterval(function () { if (!document.body.contains(w)) return clearInterval(startBrandFade.t); imgs[i].classList.remove("on"); i = (i + 1) % imgs.length; imgs[i].classList.add("on"); }, 2600);
  }
  function productPhotos(tier) {
    var photos = PRODUCT_PHOTOS[tier];
    if (!photos) return "";
    return '<div class="pt-product-rotator" aria-hidden="true">' + PRODUCT_BRANDS.map(function (brand) {
      return '<img class="pt-product-photo pt-product-photo--' + brand + '" src="/sc-price/assets/price/products/' + photos[brand] + '" alt="">';
    }).join("") + "</div>";
  }
  function startProductFade(stage) {
    clearTimeout(startProductFade.timer);
    var frame = 0;
    stage.dataset.productBrand = PRODUCT_BRANDS[frame];
    if (REDUCED || !stage.querySelector(".pt-product-rotator")) return;
    var hold = 3000;
    var fade = 350; // Matches the opacity transition in price.css.
    function fadeOut() {
      stage.dataset.productBrand = "";
      startProductFade.timer = setTimeout(function () {
        frame = (frame + 1) % PRODUCT_BRANDS.length;
        stage.dataset.productBrand = PRODUCT_BRANDS[frame];
        startProductFade.timer = setTimeout(fadeOut, hold + fade);
      }, fade);
    }
    startProductFade.timer = setTimeout(fadeOut, hold + 260);
  }
  function tierCard(t) {
    var r = tierRange(t, unit), feats = [];
    feats.push(esc(t.speed) + (t.id === "standard" ? ": on or off" : ""));
    feats.push(t.seer2 ? "Efficiency rating: " + esc(t.seer2) + " SEER2 (higher saves more on your bill)" : (UI ? "Efficiency rating: " + missing("SEER2") : ""));
    feats.push(t.parts_years ? esc(t.parts_years) + "-year parts warranty" : (UI ? missing("parts warranty years") : ""));
    S.warranty_lines.forEach(function (w) { feats.push(esc(w)); });
    if (FLOW === "before") r = add(r, addonRange(unit));
    var price = r ? rangeText(r) : (UI ? missing("$ — to $ —") : "Price at your free estimate");
    var label = FLOW === "after" ? "Customize " : "Pick ";
    var pick = pickFor(t), fit = pick && !!budgetTier(unit);
    return '<article class="pt-tier' + (pick ? " is-pick" : "") + (fit ? " is-fit" : "") + (t.id === unit.tier ? " is-chosen" : "") + '">' +
      (pick ? '<span class="pt-tag' + (fit ? " pt-tag--fit" : "") + '">' + (fit ? "Our team\'s pick for your budget" : "Our team\'s pick") + "</span>" : "") +
      (PRICE_ON_ESTIMATE ? productPhotos(t.id) : "") +
      "<h3>" + esc(t.name) + '</h3><p class="pt-speed">' + esc(t.speed) + '</p><p class="pt-hook">' + esc(t.hook) + '</p><p class="pt-body">' + esc(t.body) + "</p>" +
      (PRICE_ON_ESTIMATE ? "" : '<p class="pt-price">' + price + "</p>" + monthlyLine(r)) +
      '<ul class="pt-feat">' + feats.filter(Boolean).map(function (f) { return "<li>" + f + "</li>"; }).join("") + "</ul>" +
      '<button type="button" class="btn ' + (pick ? "btn-primary" : "btn-outline") + ' pt-choose" data-tier="' + t.id + '">' + label + esc(t.name) + ' <span aria-hidden="true">&rarr;</span></button></article>';
  }
  function leadForm(kind, noTitle) {
    var call = kind === "call";
    var emailLabel = "Email me this estimate";
    return '<form class="pt-lead" id="pt-lead" data-kind="' + kind + '" novalidate>' + (noTitle ? "" : '<h2 class="pt-h">' + (call ? "We'll call you" : emailLabel) + "</h2>") +
      '<p class="pt-sub">' + (call ? "We call as soon as we can during business hours: Monday to Friday 7 AM to 9 PM, Saturday 7 AM to 7 PM." : "We'll email you this estimate so you can look it over. No calls unless you ask.") + "</p>" +
      '<div class="pt-fields"><label>First name<input name="first_name" autocomplete="given-name" required></label><label>Last name<input name="last_name" autocomplete="family-name" required></label>' +
      (call ? '<label>Phone<input name="phone" type="tel" autocomplete="tel" inputmode="tel" required></label><label>Best time to call<select name="best_time"><option>Anytime</option><option>Morning</option><option>Afternoon</option><option>Evening</option></select></label>'
            : '<label class="full">Email<input name="email" type="email" autocomplete="email" required></label>') +
      '<label class="full">Anything we should know? (optional)<textarea name="notes" rows="2"></textarea></label></div>' +
      // 2026-12-11 (Armando): the checkbox is only for the call form. The email form gets no phone number, so no checkbox.
      (call ? '<label class="pt-consent"><input type="checkbox" name="consent_contact" required><span>I agree to be contacted about my estimate. Calls may be recorded or handled by AI-assisted systems for quality and scheduling. See our <a href="https://sunnycoastac.com/legal/">Terms &amp; Privacy</a>.</span></label>'
            : '<p class="pt-consent-note">We only use your email to send this estimate. See our <a href="https://sunnycoastac.com/legal/">Terms &amp; Privacy</a>.</p>') +
      '<div class="pt-hp" aria-hidden="true"><label>Company website<input name="company_website" tabindex="-1" autocomplete="off"></label></div>' +
      '<button class="btn btn-primary pt-send" type="submit">' + (call ? "Call me" : emailLabel) + "</button>" +
      '<p class="pt-status" role="status" hidden></p>' +
      (noTitle ? "" : '<button type="button" class="pt-link" data-swap="' + (call ? "email" : "call") + '">' + (call ? "Rather get it by email?" : "Rather we call you?") + "</button>") + "</form>";
  }
  function unitSummary(ac, index) {
    var z = sizeObj(ac), s = sysObj(ac), t = s.priced && tons(ac) ? tierObj(ac.tier) : null, parts = [];
    parts.push("AC " + (index + 1) + ": " + (z ? z.label : "AC size picked by customer") + ", " + s.label + (tons(ac) ? ", " + tons(ac) + " tons" : ""));
    if (!t) return parts[0];
    var total = unitTotal(ac);
    var bb = budgetBand(ac);
    if (ac.budget) parts.push("Budget: " + (bb ? bb.label : ac.budget === "none" ? "not sure yet" : ac.budget));
    parts.push("Tier: " + t.name + (total ? " (" + rangeText(total) + ")" : ""));
    var ad = S.addons.filter(function (a) { return ac.addons[a.id]; }).map(function (a) { return a.name; });
    if (ad.length) parts.push("Add-ons: " + ad.join(", "));
    Object.keys(ac.precise).forEach(function (k) { parts.push(k.replace("_", " ") + ": " + ac.precise[k]); });
    return parts.join(" | ");
  }
  function summaryText() {
    var units = st.units.slice();
    if (st.screen === "special") {
      units[st.unitIndex] = unit;
      return "Price tool | " + units.map(unitSummary).join(" | ") + " | Final price needs an in-home estimate";
    }
    var parts = ["Price tool"].concat(units.map(unitSummary));
    var totals = estimateTotals();
    if (units.length > 1 && totals.percent) parts.push("Multi-AC discount: " + totals.percent + "%" + (totals.savings ? " (save " + rangeText(totals.savings) + ")" : ""));
    parts.push("Estimated total: " + (totals.total ? rangeText(totals.total) : "At your free estimate"));
    return parts.join(" | ");
  }
  function bindLead() {
    var f = $("pt-lead"); if (!f) return;
    var sw = f.querySelector("[data-swap]");
    if (sw) sw.addEventListener("click", function () { st.contact = sw.getAttribute("data-swap"); if (st.contact === "email") showBar(); st.history.pop(); go("contact"); });
    f.addEventListener("submit", function (e) {
      e.preventDefault();
      var kind = f.getAttribute("data-kind"), out = f.querySelector(".pt-status");
      var v = function (n) { var el = f.elements[n]; return el ? (el.value || "").trim() : ""; };
      var need = kind === "call" ? ["first_name", "last_name", "phone"] : ["first_name", "last_name", "email"];
      if (need.some(function (n) { return !v(n); })) return say(out, "Please fill in your name and " + (kind === "call" ? "phone number." : "email."), true);
      if (f.elements.consent_contact && !f.elements.consent_contact.checked) return say(out, "Please check the box to agree to be contacted.", true);
      var payload = {
        phone: v("phone"), first_name: v("first_name"), last_name: v("last_name"), email: v("email"),
        project_info: summaryText() + (v("best_time") ? " | Best time: " + v("best_time") : "") + (v("notes") ? " | Notes: " + v("notes") : ""),
        service_type: "new_unit", consent_sms: false, consent_contact: !!f.elements.consent_contact,   // email-only leads: false (no calls)
        source: "sunnycoastac.com/price", flow: FLOW, intent: kind === "call" ? "price_tool_call" : "price_tool_email",
        company_website: v("company_website"), form_loaded_at: String(loadedAt)
      };
      st.contact = kind;
      if (PREVIEW) { try { console.log("[price tool preview] would send", payload); } catch (er) {} return go("done"); }
      var btn = f.querySelector('[type="submit"]'); btn.disabled = true; say(out, "Sending…", false);
      fetch(S.lead_endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) })
        .then(function (r) { if (!r.ok) throw new Error("bad"); try { if (window.scLead) window.scLead(f, payload); } catch (er) {} go("done"); })
        .catch(function () { btn.disabled = false; say(out, "Something went wrong. Please call or text us at " + S.phone + ".", true); });
    });
  }
  function say(el, msg, err) { el.hidden = false; el.textContent = msg; el.className = "pt-status " + (err ? "err" : "ok"); }
  function showBar() {
    // phones already have the site's own Call / Text bar at the bottom (under 900px)
    if ($("pt-bar") || window.innerWidth < 900) return;
    var b = document.createElement("div"); b.className = "pt-bar"; b.id = "pt-bar";
    b.innerHTML = '<span>Questions?</span><a class="btn btn-primary" href="' + S.phone_href + '">Call ' + esc(S.phone) + '</a><a href="' + S.sms_href + '">or text us</a><button type="button" class="pt-bar-x" aria-label="Close">&times;</button>';
    document.body.appendChild(b); document.body.classList.add("pt-has-bar");
    b.querySelector(".pt-bar-x").addEventListener("click", function () { b.remove(); document.body.classList.remove("pt-has-bar"); });
  }
  function previewBanner() {
    if (!UI) return;
    var need = [];
    var anyPrice = S.tiers.some(function (t) { return Object.keys(t.prices).some(function (k) { return Object.keys(t.prices[k]).some(function (n) { return t.prices[k][n]; }); }); });
    if (!anyPrice) need.push("Prices for each tier, size and system type");
    if (S.tiers.some(function (t) { return !t.seer2 || !t.parts_years; })) need.push("SEER2 and parts warranty years for each tier");
    if (S.addons.some(function (a) { return a.active && !a.price; })) need.push("Add-on prices");
    if ((S.adjustments || []).some(function (a) { return !a.price; })) need.push("Extra costs for the home details questions: attic, roof, condo, older system and more (or none)");
    var c = (S.included || []).filter(function (i) { return i.confirm; }).map(function (i) { return i.text; });
    if (c.length) need.push("OK these 'what's included' lines: " + c.join("; "));
    need.push("Which tier gets the 'Our team's pick' tag (now: Comfort)");
    need.push("Square feet to size guide (in pricing.json)");
    var b = $("pt-preview-banner");
    b.innerHTML = "<summary>Preview only, nothing is sent. Still needed from Javier (" + need.length + ")</summary><ul>" + need.map(function (n) { return "<li>" + esc(n) + "</li>"; }).join("") + "</ul>";
    b.hidden = false;
  }
  function flowSwitch() {
    // Preview only: keep the earlier screen orders available for comparison.
    if (!UI) return;
    var app = $("pt-app"); if (!app || $("pt-flows")) return;
    var d = document.createElement("div"); d.className = "pt-flows"; d.id = "pt-flows";
    d.innerHTML = '<span>Version:</span>' + Object.keys(FLOWS).map(function (k, i) {
      var q = location.search.replace(/[?&]flow=\w+/, "").replace(/^&/, "?");
      q = (q && q !== "?" ? q + "&" : "?") + "flow=" + k;
      return '<a href="' + q + '"' + (k === FLOW ? ' aria-current="true"' : "") + ">" + (k === "combined" ? "" : (i + 1) + ". ") + FLOWS[k] + "</a>";
    }).join("");
    app.parentNode.insertBefore(d, app);
  }
  function renderFaqIncluded() {
    var ul = $("pt-included"); if (!ul) return;
    ul.innerHTML = (S.included || []).map(function (i) { return "<li>" + esc(i.text) + (UI && i.confirm ? " " + missing("Javier to OK") : "") + "</li>"; }).join("");
  }

  // ---------- focus mode (Armando 2026-12-11) ----------
  // Once someone taps "See my price", starts the tool, or scrolls down to it, the rest of the page hides and only the tool
  // shows (site header + footer stay). A small link under the tool brings the page back.
  var focused = false;
  function focusMode(why) {
    if (focused) return; focused = true;
    var main = $("main"), app = $("pt-app"); if (!main || !app) return;
    Array.prototype.forEach.call(main.children, function (c) { if (!c.classList.contains("pt-app-wrap")) { c.hidden = true; c.setAttribute("data-pt-hidden", ""); } });
    document.body.classList.add("pt-focus");
    var wrap = app.parentNode, back = document.createElement("button");
    back.type = "button"; back.className = "pt-link pt-unfocus"; back.textContent = "See how we price, reviews and questions";
    back.addEventListener("click", function () {
      document.querySelectorAll("[data-pt-hidden]").forEach(function (c) { c.hidden = false; c.removeAttribute("data-pt-hidden"); });
      document.body.classList.remove("pt-focus"); back.remove();
    });
    wrap.appendChild(back);
    app.scrollIntoView({ behavior: "auto", block: "start" });
    ga("price_tool_focus", { via: why });
  }
  function watchFocus() {
    var go = $("pt-go");
    if (go) go.addEventListener("click", function (e) { e.preventDefault(); focusMode("button"); });
    var app = $("pt-app"); if (!app) return;
    app.addEventListener("change", function () { focusMode("answer"); }, true);
    var onScroll = function () {
      if (focused) { window.removeEventListener("scroll", onScroll); return; }
      var hh = parseInt(getComputedStyle(document.documentElement).getPropertyValue("--header-h"), 10) || 70;
      if (app.getBoundingClientRect().top <= hh + 24) focusMode("scroll");
    };
    window.addEventListener("scroll", onScroll, { passive: true });
  }
  // ---------- "Want us to call you?" bounce (Armando 2026-12-11) ----------
  // The first time the box scrolls into view on the estimate, it pops out a little and its words flash orange, then settle.
  function bounceAsk() {
    var box = document.querySelector("#pt-stage .pt-ask"); if (!box || REDUCED) return;
    var play = function () { box.classList.remove("pt-bounce"); void box.offsetWidth; box.classList.add("pt-bounce"); };
    if (!("IntersectionObserver" in window)) { setTimeout(play, 600); return; }
    var io = new IntersectionObserver(function (es) {
      es.forEach(function (e) { if (e.isIntersecting && e.intersectionRatio >= 0.6) { io.disconnect(); setTimeout(play, 250); } });
    }, { threshold: [0.6] });
    io.observe(box);
  }

  fetch("/sc-price/assets/pricing.json", { cache: "no-store" }).then(function (r) { return r.json(); }).then(function (data) {
    S = data;
    var qf = (location.search.match(/[?&]flow=(\w+)/) || [])[1];
    setFlow(PREVIEW && qf ? qf : S.flow);
    previewBanner(); flowSwitch(); renderFaqIncluded(); watchFocus(); go("size", { instant: true, back: true, noScroll: true });
  }).catch(function () {
    var e = $("pt-stage"); if (e) e.insertAdjacentHTML("beforeend", '<p class="pt-err">The price tool didn\'t load. Please call or text us at (786) 822-6861.</p>');
  });
})();
