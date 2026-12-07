/* サイドバー: モバイルドロワー + ページ内目次スクロールスパイ */
(function () {
  "use strict";

  var body = document.body;
  var toggle = document.querySelector(".nav-toggle");
  var overlay = document.querySelector(".nav-overlay");
  var sidebar = document.getElementById("sidebar");

  /* 印刷時は専門家向け・まとめの折りたたみを開いて出し、終わったら元に戻す */
  var openedForPrint = [];
  window.addEventListener("beforeprint", function () {
    openedForPrint = Array.prototype.filter.call(
      document.querySelectorAll("details.expert:not([open]), details.takeaway:not([open])"),
      function (d) { d.open = true; return true; }
    );
  });
  window.addEventListener("afterprint", function () {
    openedForPrint.forEach(function (d) { d.open = false; });
    openedForPrint = [];
  });

  function setOpen(open) {
    body.classList.toggle("nav-open", open);
    if (toggle) {
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.setAttribute("aria-label", open ? "ナビゲーションを閉じる" : "ナビゲーションを開く");
    }
    if (overlay) { overlay.hidden = !open; }
    if (open && sidebar) {
      var first = sidebar.querySelector("a");
      if (first) { first.focus(); }
    }
  }

  if (toggle) {
    toggle.addEventListener("click", function () {
      setOpen(!body.classList.contains("nav-open"));
    });
  }
  if (overlay) {
    overlay.addEventListener("click", function () { setOpen(false); });
  }
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape" && body.classList.contains("nav-open")) {
      setOpen(false);
      if (toggle) { toggle.focus(); }
    }
  });
  // ドロワー内のリンクを踏んだら閉じる
  if (sidebar) {
    sidebar.addEventListener("click", function (e) {
      var a = e.target.closest ? e.target.closest("a") : null;
      if (a && body.classList.contains("nav-open")) { setOpen(false); }
    });
  }
  // 900px 以上へ戻ったら状態をリセット
  if (window.matchMedia) {
    var mq = window.matchMedia("(min-width: 900px)");
    var onChange = function (ev) { if (ev.matches) { setOpen(false); } };
    if (mq.addEventListener) { mq.addEventListener("change", onChange); }
    else if (mq.addListener) { mq.addListener(onChange); }
  }

  /* --- スクロールスパイ --- */
  var tocLinks = Array.prototype.slice.call(
    document.querySelectorAll(".sb-toc a[href^='#']")
  );
  if (!tocLinks.length || !("IntersectionObserver" in window)) { return; }

  var byId = {};
  var targets = [];
  tocLinks.forEach(function (link) {
    var id = decodeURIComponent(link.getAttribute("href").slice(1));
    var el = document.getElementById(id);
    if (el) { byId[id] = link; targets.push(el); }
  });
  if (!targets.length) { return; }

  var visible = new Set();

  function highlight(id) {
    tocLinks.forEach(function (l) { l.classList.remove("is-current"); });
    var link = byId[id];
    if (link) {
      link.classList.add("is-current");
      // サイドバー内で見切れていたらスクロールして見せる
      var box = link.getBoundingClientRect();
      var host = sidebar ? sidebar.getBoundingClientRect() : null;
      if (host && (box.top < host.top || box.bottom > host.bottom)) {
        link.scrollIntoView({ block: "nearest" });
      }
    }
  }

  function pickTop() {
    var best = null;
    targets.forEach(function (el) {
      if (!visible.has(el.id)) { return; }
      if (!best || el.getBoundingClientRect().top < best.getBoundingClientRect().top) {
        best = el;
      }
    });
    return best;
  }

  var observer = new IntersectionObserver(function (entries) {
    entries.forEach(function (entry) {
      if (entry.isIntersecting) { visible.add(entry.target.id); }
      else { visible.delete(entry.target.id); }
    });
    var top = pickTop();
    if (top) { highlight(top.id); }
  }, { rootMargin: "-20% 0px -70% 0px", threshold: 0 });

  targets.forEach(function (el) { observer.observe(el); });

  // どのセクションも帯に入っていない位置（最上部・最下部）向けのフォールバック
  function fallback() {
    if (visible.size) { return; }
    var current = targets[0];
    for (var i = 0; i < targets.length; i++) {
      if (targets[i].getBoundingClientRect().top - window.innerHeight * 0.25 <= 0) {
        current = targets[i];
      }
    }
    if (current) { highlight(current.id); }
  }
  window.addEventListener("scroll", fallback, { passive: true });
  fallback();
}());

/* 長い文字列の KPI 値に印を付け、CSS で一段小さく表示する（1文字だけ次の行に落ちるのを防ぐ） */
(function () {
  function textWidth(s) {
    var w = 0;
    for (var i = 0; i < s.length; i++) { w += s.charCodeAt(i) > 0xff ? 1 : 0.6; }
    return w;
  }
  var nodes = document.querySelectorAll(".kpi .value");
  for (var i = 0; i < nodes.length; i++) {
    var w = textWidth((nodes[i].textContent || "").trim());
    nodes[i].classList.toggle("is-xlong", w > 10);
    nodes[i].classList.toggle("is-long", w > 6.5 && w <= 10);
  }
}());

(function () {
  document.querySelectorAll("[data-print]").forEach(function (btn) {
    btn.addEventListener("click", function () { window.print(); });
  });
  try {
    var boxes = document.querySelectorAll("input[data-todo]");
    for (var i = 0; i < boxes.length; i++) {
      var key = "kutsuki-todo-" + boxes[i].getAttribute("data-todo");
      boxes[i].checked = localStorage.getItem(key) === "1";
      boxes[i].addEventListener("change", function (ev) {
        localStorage.setItem("kutsuki-todo-" + ev.target.getAttribute("data-todo"), ev.target.checked ? "1" : "0");
      });
    }
  } catch (_e) {}
}());

/* U-4: section.takeaway を details に包み直し、「結果を見る」で開く */
(function () {
  "use strict";
  var TONE_LABEL = { good: "良い", caution: "注意", bad: "危ない", chance: "チャンス" };

  function wrapTakeaway(sec) {
    if (!sec || sec.tagName === "DETAILS" || sec.closest("#main > .exec-summary, .exec-summary")) return;
    var tone = "caution";
    var toneRow = sec.querySelector(".tk-row[class*='tone-']");
    if (toneRow) {
      var m = toneRow.className.match(/tone-(\w+)/);
      if (m) tone = m[1];
    }
    var details = document.createElement("details");
    details.className = sec.className;
    var aria = sec.getAttribute("aria-label");
    if (aria) details.setAttribute("aria-label", aria);
    var summary = document.createElement("summary");
    summary.className = "tk-summary";
    summary.innerHTML =
      '<span class="tk-summary-label">結果を見る</span>' +
      '<span class="tk-tone-chip tone-' + tone + '">' + (TONE_LABEL[tone] || tone) + "</span>";
    var body = document.createElement("div");
    body.className = "tk-body";
    while (sec.firstChild) body.appendChild(sec.firstChild);
    details.appendChild(summary);
    details.appendChild(body);
    sec.parentNode.replaceChild(details, sec);
  }

  document.querySelectorAll("section.takeaway").forEach(wrapTakeaway);
}());

/* U-5: .fig-explain をインフォマーク＋吹き出しに変換（地図の示唆文は除外） */
(function () {
  "use strict";
  var tipId = 0;

  function isMapInsight(el) {
    if (el.hasAttribute("data-keep-body") || el.classList.contains("map-insight")) return true;
    var h = el.previousElementSibling;
    while (h && h.tagName !== "H2" && h.tagName !== "H3") h = h.previousElementSibling;
    if (h && /近いのに来局が少ない|この地図から言えること/.test(h.textContent || "")) return true;
    return false;
  }

  function placeButton(explain) {
    var host = explain.previousElementSibling;
    while (host && (host.classList.contains("caption") || host.tagName === "P")) {
      host = host.previousElementSibling;
    }
    var anchor = null;
    if (host && (host.classList.contains("figure") || host.classList.contains("chart-wrap") || host.hasAttribute("data-chart"))) {
      anchor = host;
      if (!anchor.classList.contains("fig-with-tip")) {
        anchor.classList.add("fig-with-tip");
        if (getComputedStyle(anchor).position === "static") anchor.style.position = "relative";
      }
    } else {
      var point = explain.previousElementSibling;
      while (point && !point.classList.contains("fig-point") && point.tagName !== "H2" && point.tagName !== "H3") {
        point = point.previousElementSibling;
      }
      if (point && (point.classList.contains("fig-point") || point.tagName === "H2" || point.tagName === "H3")) {
        anchor = point;
        anchor.classList.add("fig-heading-with-tip");
      }
    }
    return anchor;
  }

  function closeAll(except) {
    document.querySelectorAll(".info-tip.is-open").forEach(function (b) {
      if (b !== except) {
        b.classList.remove("is-open");
        b.setAttribute("aria-expanded", "false");
      }
    });
  }

  document.querySelectorAll(".fig-explain").forEach(function (explain) {
    if (isMapInsight(explain) || explain.dataset.tipReady) return;
    explain.dataset.tipReady = "1";
    tipId += 1;
    var id = "fig-tip-" + tipId;
    var strong = explain.querySelector("strong");
    var bodyText = explain.textContent || "";
    if (strong) bodyText = bodyText.replace(strong.textContent, "").trim();
    explain.id = id;
    explain.hidden = true;
    explain.classList.add("fig-explain-tip");

    var btn = document.createElement("button");
    btn.type = "button";
    btn.className = "info-tip";
    btn.setAttribute("aria-label", "この図の読み方");
    btn.setAttribute("aria-describedby", id);
    btn.setAttribute("aria-expanded", "false");
    btn.innerHTML = '<span aria-hidden="true">ⓘ</span>';

    var pop = document.createElement("div");
    pop.className = "info-tip-pop";
    pop.setAttribute("role", "tooltip");
    pop.innerHTML = "<strong>この図の読み方</strong>" + bodyText;
    btn.appendChild(pop);

    var anchor = placeButton(explain);
    if (anchor) anchor.appendChild(btn);
    else explain.parentNode.insertBefore(btn, explain);

    function open() {
      closeAll(btn);
      btn.classList.add("is-open");
      btn.setAttribute("aria-expanded", "true");
    }
    function close() {
      btn.classList.remove("is-open");
      btn.setAttribute("aria-expanded", "false");
    }
    function toggle() {
      if (btn.classList.contains("is-open")) close();
      else open();
    }

    btn.addEventListener("mouseenter", open);
    btn.addEventListener("mouseleave", close);
    btn.addEventListener("focus", open);
    btn.addEventListener("blur", function () {
      window.setTimeout(function () {
        if (!btn.contains(document.activeElement)) close();
      }, 0);
    });
    btn.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      toggle();
    });
  });

  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeAll(null);
  });
  document.addEventListener("click", function (e) {
    if (!e.target.closest || e.target.closest(".info-tip")) return;
    closeAll(null);
  });
}());
