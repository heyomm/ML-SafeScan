/* SafeScan - runs the exported Random Forest in the browser.
   Data (trees, metrics, previews) comes from data/data.js as window.SAFESCAN. */
(function () {
  "use strict";
  var D = window.SAFESCAN;
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var el = function (tag, attrs, html) {
    var n = document.createElement(tag);
    for (var k in (attrs || {})) n.setAttribute(k, attrs[k]);
    if (html != null) n.innerHTML = html;
    return n;
  };
  var fmt = function (n) { return Number(n).toLocaleString("en-US"); };
  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); };

  /* ------------------------------------------------------------------ model */
  var FEATURES = D.model.features;
  var TREES = D.model.trees;

  // Same as scikit-learn: each tree gives the share of risky accounts in the leaf; the forest averages them.
  function predictProba(x) {
    var sum = 0;
    for (var t = 0; t < TREES.length; t++) {
      var tr = TREES[t], feat = tr[0], thr = tr[1], left = tr[2], right = tr[3], n = 0;
      while (feat[n] !== -1) n = x[feat[n]] <= thr[n] ? left[n] : right[n];
      sum += thr[n];
    }
    return sum / TREES.length;
  }
  function riskLevel(p) { return p >= D.riskyFrom ? "RISKY" : p >= D.safeBelow ? "CAUTION" : "SAFE"; }
  window.SafeScanPredict = predictProba; // handy for testing in the console

  /* ----------------------------------------------------------- 1. dataset */
  var FEATURE_INFO = {
    received_count: { label: "Payments received", meaning: "How many payments the account received", max: 600, group: "received", hint: "Typical accounts receive 20 to 50" },
    unique_senders: { label: "Different senders", meaning: "How many different accounts paid it", max: 100, group: "received", hint: "Many different payers can mean money is being gathered" },
    big_received_count: { label: "Big payments received", meaning: "Received payments of 1,000 or more", max: 60, group: "received", hint: "Payments of 1,000 or more" },
    sent_count: { label: "Payments sent", meaning: "How many payments the account sent", max: 100, group: "sent", hint: "Typical accounts send about 45" },
    unique_receivers: { label: "Different receivers", meaning: "How many different accounts it paid", max: 60, group: "sent", hint: "How widely the account spreads its payments" },
    big_sent_count: { label: "Big payments sent", meaning: "Sent payments of 1,000 or more", max: 15, group: "sent", hint: "Payments of 1,000 or more" },
    distinct_big_sent_amounts: { label: "Different big amounts sent", meaning: "Different amounts among its big sent payments", max: 15, group: "sent", hint: "Repeating one amount over and over scores low" },
    max_sent_in_one_day: { label: "Most payments in one day", meaning: "Most payments sent in a single day", max: 5, group: "sent", hint: "Highest number of payments sent on any one day" }
  };

  var suspPct = (D.counts.suspicious / D.counts.accounts * 100).toFixed(1);
  $("#facts").innerHTML = [
    [fmt(D.counts.accounts), "accounts"],
    [fmt(D.counts.transactions), "transactions"],
    [fmt(D.counts.suspicious), "suspicious accounts (" + suspPct + "%)"],
    ["8 + 1", "inputs + output"]
  ].map(function (f) { return "<div><dd>" + f[0] + "</dd><dt>" + f[1] + "</dt></div>"; }).join("");

  var USED = [
    ["accounts.csv.gz", "acct_id", "Unique account number (the list of all accounts)"],
    ["transactions.csv.gz", "tran_id", "Transaction number, used to remove duplicates"],
    ["transactions.csv.gz", "orig_acct", "Account that <b>sent</b> the money"],
    ["transactions.csv.gz", "bene_acct", "Account that <b>received</b> the money"],
    ["transactions.csv.gz", "base_amt", "Amount of the transfer (1,000 or more counts as a <i>big</i> transfer)"],
    ["transactions.csv.gz", "tran_timestamp", "Date of the transfer, used to count payments per day"],
    ["alert_accounts.csv.gz", "acct_id", "Accounts that appear in a suspicious-activity alert"],
    ["alert_accounts.csv.gz", "is_sar", "<b>Target label.</b> Confirmed suspicious activity becomes <code>is_suspicious</code> = 1"],
    ["alert_accounts.csv.gz", "alert_id", "Fraud-ring id. Keeps ring members together when splitting train and test data"]
  ];
  $("#used-columns tbody").innerHTML = USED.map(function (r) {
    return "<tr><td>" + r[0] + "</td><td><code>" + r[1] + "</code></td><td>" + r[2] + "</td></tr>";
  }).join("");

  var prevHtml = "";
  [["transactions", "transactions.csv.gz"], ["accounts", "accounts.csv.gz"], ["alert_accounts", "alert_accounts.csv.gz"]].forEach(function (p, i) {
    var d = D.previews[p[0]];
    var head = "<tr>" + d.columns.map(function (c) { return "<th>" + esc(c) + "</th>"; }).join("") + "</tr>";
    var body = d.rows.map(function (r) {
      return "<tr>" + r.map(function (v) { return "<td>" + esc(v) + "</td>"; }).join("") + "</tr>";
    }).join("");
    prevHtml += "<details" + (i === 0 ? " open" : "") + "><summary>" + p[1] + " <span>(" + fmt(d.total) + " rows)</span></summary>" +
      '<div class="table-wrap"><table class="plain"><thead>' + head + "</thead><tbody>" + body + "</tbody></table></div></details>";
  });
  $("#previews").innerHTML = prevHtml;

  $("#features-table tbody").innerHTML = FEATURES.map(function (f) {
    var a = D.avg.normal[f], b = D.avg.suspicious[f], mx = Math.max(a, b) || 1;
    return "<tr><td><code>" + f + "</code></td><td>" + FEATURE_INFO[f].meaning + "</td>" +
      '<td class="avg-cell"><span class="bar bar-normal" style="width:' + (a / mx * 100) + '%"></span><span class="v">' + a.toFixed(1) + "</span></td>" +
      '<td class="avg-cell"><span class="bar bar-sus" style="width:' + (b / mx * 100) + '%"></span><span class="v">' + b.toFixed(1) + "</span></td></tr>";
  }).join("");

  /* ------------------------------------------------- 2. model comparison */
  var METRICS = ["Accuracy", "Precision", "Recall", "F1"];
  var SERIES_VAR = ["--s1", "--s2", "--s3", "--s4"];
  var chartEl = $("#chart"), tip = $("#tooltip");
  var axisMode = "zoom";

  $("#legend").innerHTML = METRICS.map(function (m, i) {
    return '<li><i style="background:var(' + SERIES_VAR[i] + ')"></i>' + m + "</li>";
  }).join("");

  $("#compare-table thead").innerHTML = "<tr><th>Model</th>" + METRICS.concat(["ROC_AUC"]).map(function (m) { return "<th>" + m.replace("_", " ") + "</th>"; }).join("") + "</tr>";
  $("#compare-table tbody").innerHTML = D.comparison.map(function (r) {
    return '<tr class="' + (r.Model === "Random Forest" ? "is-rf" : "") + '"><td>' + r.Model + (r.Model === "Random Forest" ? " (used in the test)" : "") + "</td>" +
      METRICS.concat(["ROC_AUC"]).map(function (m) { return "<td>" + r[m].toFixed(4) + "</td>"; }).join("") + "</tr>";
  }).join("");

  function drawChart() {
    var W = Math.max(chartEl.clientWidth - 16, 280);
    var narrow = W < 560;
    var padL = 12, padR = 24, padT = 26, padB = 8;
    var barH = 14, barGap = 4, groupGap = 30, titleH = 26;
    var groupH = titleH + METRICS.length * barH + (METRICS.length - 1) * barGap;
    var H = padT + D.comparison.length * groupH + (D.comparison.length - 1) * groupGap + padB + 22;
    var lo = axisMode === "zoom" ? 0.6 : 0, hi = 1;
    var x0 = padL, x1 = W - padR;
    var sx = function (v) { return x0 + (Math.max(v, lo) - lo) / (hi - lo) * (x1 - x0); };
    var ticks = axisMode === "zoom" ? [0.6, 0.7, 0.8, 0.9, 1.0] : [0, 0.2, 0.4, 0.6, 0.8, 1.0];
    var s = '<svg viewBox="0 0 ' + W + " " + H + '" width="' + W + '" height="' + H + '" aria-hidden="true">';

    ticks.forEach(function (t) {
      s += '<line class="grid" x1="' + sx(t) + '" x2="' + sx(t) + '" y1="' + (padT - 8) + '" y2="' + (H - padB - 22) + '"/>';
      s += '<text x="' + sx(t) + '" y="' + (H - padB - 6) + '" text-anchor="' + (t === lo ? "start" : t === hi ? "end" : "middle") + '">' + t.toFixed(t === 0 || t === 1 ? 1 : 1) + "</text>";
    });

    D.comparison.forEach(function (r, gi) {
      var gy = padT + gi * (groupH + groupGap);
      var isRF = r.Model === "Random Forest";
      if (isRF) s += '<rect class="rf-band" x="0" y="' + (gy - 6) + '" width="' + W + '" height="' + (groupH + 12) + '" rx="8"/>';
      s += '<text class="group" x="' + x0 + '" y="' + (gy + 14) + '">' + r.Model + (isRF ? " (used in the test)" : "") + "</text>";
      METRICS.forEach(function (m, mi) {
        var y = gy + titleH + mi * (barH + barGap), v = r[m], w = Math.max(sx(v) - x0, 1.5), rad = Math.min(4, w);
        // square at the baseline, 4px rounded at the data end
        var d = "M" + x0 + "," + y + "h" + (w - rad) + "a" + rad + "," + rad + " 0 0 1 " + rad + "," + rad + "v" + (barH - 2 * rad) + "a" + rad + "," + rad + " 0 0 1 -" + rad + "," + rad + "h-" + (w - rad) + "z";
        s += '<path class="bar" d="' + d + '" fill="var(' + SERIES_VAR[mi] + ')" data-model="' + r.Model + '" data-metric="' + m + '" data-value="' + v + '"/>';
      });
    });
    s += '<line class="axis" x1="' + x0 + '" x2="' + x0 + '" y1="' + (padT - 8) + '" y2="' + (H - padB - 22) + '"/>';
    s += "</svg>";
    chartEl.innerHTML = s;
    $("#axis-note").textContent = axisMode === "zoom"
      ? "The axis starts at 0.60 so small differences show. Shorter bars look further apart than they are. Switch to the full axis for true proportions."
      : "The axis starts at 0, so bar lengths are true proportions. Most models score above 0.9, so the bars look alike.";
  }

  chartEl.addEventListener("pointerover", function (e) {
    var b = e.target.closest(".bar"); if (!b) return;
    chartEl.classList.add("has-hover");
    chartEl.querySelectorAll(".bar.on").forEach(function (n) { n.classList.remove("on"); });
    b.classList.add("on");
    tip.innerHTML = b.dataset.model + "<br>" + b.dataset.metric + " <b>" + Number(b.dataset.value).toFixed(4) + "</b>";
    tip.hidden = false;
  });
  chartEl.addEventListener("pointermove", function (e) {
    if (tip.hidden) return;
    var tw = tip.offsetWidth, x = Math.min(e.clientX + 14, window.innerWidth - tw - 8);
    tip.style.left = x + "px"; tip.style.top = (e.clientY + 16) + "px";
  });
  chartEl.addEventListener("pointerleave", function () {
    tip.hidden = true; chartEl.classList.remove("has-hover");
    chartEl.querySelectorAll(".bar.on").forEach(function (n) { n.classList.remove("on"); });
  });
  document.querySelectorAll('input[name="axis"]').forEach(function (r) {
    r.addEventListener("change", function () { axisMode = r.value; drawChart(); });
  });
  var lastW = 0;
  new ResizeObserver(function () { if (chartEl.clientWidth !== lastW) { lastW = chartEl.clientWidth; drawChart(); } }).observe(chartEl);
  drawChart();

  /* ------------------------------------------------------ 3. test sliders */
  var EXAMPLES = {
    normal: { received_count: 31, sent_count: 45, unique_senders: 7, unique_receivers: 8, big_received_count: 3, big_sent_count: 4, distinct_big_sent_amounts: 4, max_sent_in_one_day: 1 },
    borderline: { received_count: 41, sent_count: 35, unique_senders: 10, unique_receivers: 8, big_received_count: 1, big_sent_count: 1, distinct_big_sent_amounts: 1, max_sent_in_one_day: 1 },
    suspicious: { received_count: 27, sent_count: 24, unique_senders: 16, unique_receivers: 7, big_received_count: 2, big_sent_count: 1, distinct_big_sent_amounts: 1, max_sent_in_one_day: 1 }
  };
  var ORDER = {
    received: ["received_count", "unique_senders", "big_received_count"],
    sent: ["sent_count", "unique_receivers", "big_sent_count", "distinct_big_sent_amounts", "max_sent_in_one_day"]
  };
  var controls = {};

  Object.keys(ORDER).forEach(function (g) {
    ORDER[g].forEach(function (f) {
      var info = FEATURE_INFO[f];
      var wrap = el("div", { class: "slider" });
      wrap.innerHTML =
        '<div class="slider-top"><label for="r-' + f + '">' + info.label + "</label>" +
        '<input type="number" id="n-' + f + '" min="0" max="' + info.max + '" step="1" value="0" aria-label="' + info.label + ' value"></div>' +
        '<input type="range" id="r-' + f + '" min="0" max="' + info.max + '" step="1" value="0">' +
        '<div class="hint">' + info.hint + "</div>";
      $("#group-" + g).appendChild(wrap);
      var range = $("#r-" + f), num = $("#n-" + f);
      controls[f] = { range: range, num: num };
      range.addEventListener("input", function () { num.value = range.value; markStale(); });
      num.addEventListener("input", function () {
        var v = Math.min(info.max, Math.max(0, Math.round(Number(num.value) || 0)));
        range.value = v; markStale();
      });
      num.addEventListener("blur", function () { num.value = range.value; });
    });
  });

  function setValues(vals) {
    FEATURES.forEach(function (f) { controls[f].range.value = vals[f]; controls[f].num.value = vals[f]; });
  }
  function getValues() { return FEATURES.map(function (f) { return Number(controls[f].range.value); }); }

  document.querySelectorAll("[data-example]").forEach(function (b) {
    b.addEventListener("click", function () { setValues(EXAMPLES[b.dataset.example]); markStale(); });
  });
  setValues(EXAMPLES.normal);

  /* ------------------------------------------------------------- predict */
  var verdict = $("#verdict"), hasResult = false;
  var ICONS = {
    SAFE: '<svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="m7.5 12.5 3 3 6-6.5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    CAUTION: '<svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.5 20h19z" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"/><path d="M12 10v4.5M12 17.2v.1" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
    RISKY: '<svg width="34" height="34" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="m8.5 8.5 7 7m0-7-7 7" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>'
  };
  var WORDS = { SAFE: "Safe", CAUTION: "Caution", RISKY: "Risky" };
  var TEXT = {
    SAFE: "This receiver looks normal. The chance of suspicious activity is low.",
    CAUTION: "The model is unsure about this receiver. Double-check before sending money.",
    RISKY: "This receiver matches the pattern of suspicious accounts. Review it before you proceed."
  };

  function pct(p) {
    var v = p * 100;
    return (v > 0 && v < 0.05 ? "<0.1" : v.toFixed(1)) + "%";
  }
  function markStale() {
    if (!hasResult) return;
    verdict.classList.add("is-stale"); $("#stale-note").hidden = false;
  }
  $("#predict").addEventListener("click", function () {
    var p = predictProba(getValues()), level = riskLevel(p);
    hasResult = true;
    verdict.className = "verdict is-" + level.toLowerCase();
    $("#verdict-empty").hidden = true; $("#verdict-body").hidden = false; $("#stale-note").hidden = true;
    $("#verdict-word").innerHTML = ICONS[level] + "<span>" + WORDS[level] + "</span>";
    $("#verdict-text").textContent = TEXT[level];
    $("#verdict-prob").textContent = pct(p);

    var m = $("#gauge-marker");
    m.hidden = false;
    m.classList.toggle("edge-left", p < 0.06);
    m.classList.toggle("edge-right", p > 0.94);
    m.style.left = "0%";
    void m.offsetWidth;                       // restart the slide from the left each time
    m.style.left = (p * 100) + "%";
    $("#gauge-marker-label").textContent = pct(p);
  });
})();
