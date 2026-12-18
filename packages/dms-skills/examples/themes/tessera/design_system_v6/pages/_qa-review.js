/* ═══════════════════════════════════════════════════════════════════════
   QA design pass — review scaffolding (never ships). Linked by qa-*.html.
   - [data-ctl] segmented controls: skin (html[data-qa-skin]), map
     (html.qa-map), or any other name → html[data-<name>] (page states).
   - [data-toggle="<id>"] flips the hidden state of a [data-popover] element
     (menus); a click elsewhere closes open popovers.
   - [data-theme-toggle] flips light/dark, stored the way the v6 pages do.
   Storage is a convenience only; every read/write is guarded.
   ═══════════════════════════════════════════════════════════════════════ */
(function () {
  var root = document.documentElement;
  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  document.querySelectorAll("[data-ctl]").forEach(function (seg) {
    var ctl = seg.getAttribute("data-ctl");
    var first = seg.querySelector("button[data-v]");
    var cur =
      ctl === "skin" ? root.getAttribute("data-qa-skin") || "tessera" :
      ctl === "map" ? (root.classList.contains("qa-map") ? "1" : "0") :
      root.getAttribute("data-" + ctl) || (first && first.getAttribute("data-v"));
    function set(v) {
      seg.querySelectorAll("button[data-v]").forEach(function (b) {
        b.setAttribute("aria-pressed", String(b.getAttribute("data-v") === v));
      });
      if (ctl === "skin") {
        if (v === "tny") root.setAttribute("data-qa-skin", "tny"); else root.removeAttribute("data-qa-skin");
        store("qa-skin", v);
      } else if (ctl === "map") {
        root.classList.toggle("qa-map", v === "1");
        store("qa-map", v);
      } else {
        root.setAttribute("data-" + ctl, v);
      }
    }
    set(cur);
    seg.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-v]");
      if (b) set(b.getAttribute("data-v"));
    });
  });

  // a [data-set="name:value"] element sets a page state from inside the mockup
  document.addEventListener("click", function (e) {
    var s = e.target.closest("[data-set]");
    if (s) {
      var parts = s.getAttribute("data-set").split(":");
      var seg = document.querySelector('[data-ctl="' + parts[0] + '"] button[data-v="' + parts[1] + '"]');
      if (seg) seg.click(); else root.setAttribute("data-" + parts[0], parts[1]);
    }
  });

  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-toggle]");
    document.querySelectorAll("[data-popover]:not([hidden])").forEach(function (p) {
      if (t && p.id === t.getAttribute("data-toggle")) return;
      if (!p.contains(e.target)) {
        p.hidden = true;
        var opener = document.querySelector('[data-toggle="' + p.id + '"]');
        if (opener) opener.setAttribute("aria-expanded", "false");
      }
    });
    if (t) {
      var p = document.getElementById(t.getAttribute("data-toggle"));
      if (p) { p.hidden = !p.hidden; t.setAttribute("aria-expanded", String(!p.hidden)); }
    }
  });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    document.querySelectorAll("[data-popover]:not([hidden])").forEach(function (p) { p.hidden = true; });
  });

  document.querySelectorAll("[data-theme-toggle]").forEach(function (b) {
    b.addEventListener("click", function () {
      var dark = root.getAttribute("data-theme") === "dark";
      root.setAttribute("data-theme", dark ? "light" : "dark");
      store("t6-theme", dark ? "light" : "dark");
    });
  });
})();
