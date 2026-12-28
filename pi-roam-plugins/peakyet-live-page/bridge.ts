// The script the live route injects into every HTML page it serves: in the frame it offers "Ask agent" for a text
// selection or for a picked area, asks the question in a small panel and posts it to Pi's page, with a snapshot of the
// rendered page. Plain JavaScript, no imports: it runs inside the sandboxed frame.

import { BRIDGE_SOURCE } from "./own.ts";
import { READER_SCRIPT } from "./reader.ts";

/** The injected script's source. */
export const BRIDGE_SCRIPT = `(function () {
  "use strict";
  if (window.__peakyetBridge) return;
  window.__peakyetBridge = true;
  var SOURCE = "${BRIDGE_SOURCE}";
  var SNAP_MAX = 14000;
  var QUOTE_MAX = 4000;

  function ready(fn) {
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", fn);
    else fn();
  }

  function normalize(s) {
    return String(s || "").replace(/\\s+/g, " ").trim();
  }

  function cap(s, n) {
    s = String(s || "");
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }

  ready(function () {
    var CSS = [
      "#plp-host{all:initial;display:block;height:48px}",
      "#plp-host *{box-sizing:border-box}",
      "#plp-host .plp-dock{position:fixed;inset:auto 0 0;z-index:2147483000;display:flex;align-items:center;gap:6px;height:48px;padding:6px 10px;color:#21384a;background:#fff;border-top:1px solid #d6dee3;font:600 13px/1 system-ui,sans-serif;overflow-x:auto}",
      "#plp-host .plp-dock :is(button,select){display:inline-flex;align-items:center;justify-content:center;gap:6px;flex:none;height:34px;min-width:32px;padding:0 9px;white-space:nowrap;font:inherit;color:inherit;background:transparent;border:0;border-radius:7px;cursor:pointer}",
      "#plp-host .plp-dock select{flex:1;min-width:60px;max-width:310px;margin-right:auto;background:#f1f5f7;text-overflow:ellipsis}",
      "#plp-host .plp-zoom{display:flex;align-items:center;background:#f1f5f7;border-radius:8px}",
      "#plp-host .plp-zoom button:not(:nth-child(2)){font-size:18px}",
      "#plp-host .plp-zoom button:nth-child(2){width:52px;padding:0;font-variant-numeric:tabular-nums}",
      "#plp-host .plp-dock svg{width:17px;height:17px;flex:none;margin:0;background:none}",
      "#plp-host .plp-dock button:hover:enabled,#plp-host .plp-dock button[aria-expanded=true]{background:#e2ecf3;box-shadow:none}",
      "#plp-host .plp-dock .plp-add{color:#09675f}",
      "#plp-host .plp-add .plp-caption{min-width:76px}",
      "#plp-host .plp-dock .plp-add[data-done]{background:#d7f5e9}",
      "#plp-host .plp-add[data-done] svg{fill:currentColor}",
      "#plp-host .plp-dock .plp-launch{color:#fff;background:#1f5fd1;padding:0 12px}",
      "#plp-host .plp-dock .plp-launch:hover:enabled{background:#1b53b8}",
      "#plp-host .plp-dock .plp-launch[data-on='1']{background:#b45309}",
      "@media(max-width:610px){#plp-host .plp-dock{gap:3px;padding:6px}#plp-host .plp-caption{display:none}#plp-host .plp-dock button{padding:0 6px}}",
      "@media(max-width:420px){#plp-host .plp-dock{gap:1px;padding:6px 3px}#plp-host .plp-dock .plp-launch{padding:0 6px}#plp-host .plp-long{display:none}#plp-host .plp-dock select{padding:0 2px}#plp-host .plp-zoom button:nth-child(2){width:42px;font-size:12px}}",
      "#plp-host .plp-pill{position:fixed;z-index:2147483001;font:600 12px/1 system-ui,-apple-system,'Segoe UI',sans-serif;color:#fff;background:#111827;border:0;border-radius:8px;padding:7px 10px;cursor:pointer;box-shadow:0 4px 14px rgba(15,23,42,.32);display:none}",
      "#plp-host .plp-pill:hover{background:#1f2937}",
      "#plp-host .plp-card{position:fixed;right:14px;bottom:64px;z-index:2147483002;width:min(360px,calc(100vw - 28px));background:#ffffff;color:#111827;border:1px solid #cbd5e1;border-radius:12px;box-shadow:0 12px 34px rgba(15,23,42,.3);padding:12px;font:13px/1.45 system-ui,-apple-system,'Segoe UI',sans-serif;display:none}",
      "#plp-host .plp-card[data-open='1']{display:block}",
      "#plp-host .plp-quote{max-height:88px;overflow:auto;background:#f1f5f9;border-left:3px solid #93c5fd;border-radius:4px;padding:6px 8px;margin-bottom:8px;color:#334155;white-space:pre-wrap}",
      "#plp-host .plp-card textarea{width:100%;min-height:64px;resize:vertical;font:inherit;color:#111827;background:#fff;border:1px solid #cbd5e1;border-radius:8px;padding:8px}",
      "#plp-host .plp-card textarea:focus{outline:2px solid #93c5fd;outline-offset:0}",
      "#plp-host .plp-row{display:flex;gap:8px;justify-content:flex-end;align-items:center;margin-top:8px}",
      "#plp-host .plp-hint{margin-right:auto;color:#64748b;font-size:11px}",
      "#plp-host .plp-btn{font:600 12px/1 system-ui,-apple-system,'Segoe UI',sans-serif;border:0;border-radius:8px;padding:8px 12px;cursor:pointer}",
      "#plp-host .plp-send{color:#fff;background:#1f5fd1}",
      "#plp-host .plp-send:hover{background:#1b53b8}",
      "#plp-host .plp-cancel{color:#334155;background:#e2e8f0}",
      "#plp-host .plp-card{max-height:calc(100dvh - 78px);overflow:auto;overflow-wrap:anywhere}",
      "#plp-host .plp-tools{width:min(300px,calc(100vw - 28px))}",
      "#plp-host .plp-tools button{min-height:36px;color:#1e293b;background:#e2e8f0}",
      "#plp-host .plp-tools button:disabled{opacity:.45;cursor:default}",
      "#plp-host .plp-progress{position:fixed;inset:0 0 auto;height:3px;background:#1f5fd1;transform-origin:left;transform:scaleX(0);pointer-events:none;z-index:2147483000}",
      "@media print{#plp-host{display:none}}",
      "#plp-host .plp-bar{position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:2147483003;font:600 12px/1 system-ui,-apple-system,'Segoe UI',sans-serif;color:#fff;background:#b45309;border-radius:999px;padding:8px 14px;box-shadow:0 4px 14px rgba(15,23,42,.3);display:none}",
    ].join("\\n");
    var style = document.createElement("style");
    style.id = "plp-style";
    style.textContent = CSS;
    document.head.appendChild(style);

    var host = document.createElement("div");
    host.id = "plp-host";
    document.body.appendChild(host);

    var launch = document.createElement("button");
    launch.type = "button";
    launch.className = "plp-launch";
    launch.innerHTML = 'Ask<span class="plp-long">agent</span>';
    launch.setAttribute("aria-label", "Ask agent");
    launch.title = "Pick an area of the page to ask the agent about, or select text first";


    var bar = document.createElement("div");
    bar.className = "plp-bar";
    bar.textContent = "Click an area to ask about it — Esc cancels";
    host.appendChild(bar);

    var pill = document.createElement("button");
    pill.type = "button";
    pill.className = "plp-pill";
    pill.textContent = "Ask agent";
    host.appendChild(pill);

    var card = document.createElement("div");
    card.className = "plp-card";
    card.setAttribute("role", "dialog");
    card.setAttribute("aria-label", "Ask the agent about this page");
    var quoteBox = document.createElement("div");
    quoteBox.className = "plp-quote";
    card.appendChild(quoteBox);
    var input = document.createElement("textarea");
    input.maxLength = 4000;
    input.placeholder = "What do you want to know?";
    input.setAttribute("aria-label", "Your question");
    card.appendChild(input);
    var row = document.createElement("div");
    row.className = "plp-row";
    var hint = document.createElement("span");
    hint.className = "plp-hint";
    hint.textContent = "Ctrl+Enter sends";
    row.appendChild(hint);
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "plp-btn plp-cancel";
    cancel.textContent = "Cancel";
    row.appendChild(cancel);
    var send = document.createElement("button");
    send.type = "button";
    send.className = "plp-btn plp-send";
    send.textContent = "Send";
    row.appendChild(send);
    card.appendChild(row);
    host.appendChild(card);

    var dock = document.createElement("div");
    dock.className = "plp-dock";
    dock.setAttribute("role", "group");
    dock.setAttribute("aria-label", "Reading controls");
    dock.innerHTML = '<select aria-label="Jump to section" title="Jump to section"></select>' +
      '<div class="plp-zoom">' +
      '<button type="button" title="Zoom out" aria-label="Zoom out">−</button>' +
      '<button type="button" title="Reset zoom">100%</button>' +
      '<button type="button" title="Zoom in" aria-label="Zoom in">+</button></div>';
    var jump = dock.querySelector("select");
    var zoomButtons = dock.querySelectorAll("button");
    function iconButton(button, title, label, path) {
      button.title = title;
      button.setAttribute("aria-label", title);
      button.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="' + path + '"></path></svg><span class="plp-caption">' + label + '</span>';
    }
    var reader = document.createElement("button");
    reader.type = "button";
    reader.className = "plp-reader";
    iconButton(reader,"Saved bookmarks and highlights","Saved","M4 6h1m4 0h11M4 12h1m4 0h11M4 18h1m4 0h11");
    reader.setAttribute("aria-expanded", "false");
    reader.setAttribute("aria-controls", "plp-tools");
    var tools = document.createElement("div");
    tools.id = "plp-tools";
    tools.className = "plp-card plp-tools";
    var zoom = 100;
    var originalZoom = document.body.style.zoom;
    var headings;
    var progress = document.createElement("div");
    progress.className = "plp-progress";
    host.append(dock, tools, progress);

    var pending = false;
    function updateProgress() {
      if (pending) return;
      pending = true;
      requestAnimationFrame(function () {
        pending = false;
        var page = document.scrollingElement || document.documentElement;
        var span = page.scrollHeight - page.clientHeight;
        var fraction = span > 0 ? Math.max(0, Math.min(1, page.scrollTop / span)) : 0;
        progress.style.transform = "scaleX(" + fraction + ")";
      });
    }
    window.addEventListener("scroll", updateProgress, { passive: true });
    window.addEventListener("resize", updateProgress);
    new ResizeObserver(updateProgress).observe(document.body);
    updateProgress();

    function closeReader() {
      tools.removeAttribute("data-open");
      reader.setAttribute("aria-expanded", "false");
    }
    reader.addEventListener("click", function () {
      if (tools.hasAttribute("data-open")) { closeReader(); return; }
      exitPicking();
      hidePill();
      tools.setAttribute("data-open", "1");
      reader.setAttribute("aria-expanded", "true");
    });
    function refreshSections() {
      headings = Array.from(document.querySelectorAll("h1,h2,h3")).filter(function (h) {
        return h.getClientRects().length > 0;
      });
      jump.replaceChildren(new Option(innerWidth <= 420 ? "Jump" : "Sections", ""), new Option("Top of page", "top"));
      headings.forEach(function (h, i) {
        jump.add(new Option((h.tagName === "H3" ? "— " : "") + normalize(readText(h, 120)), String(i)));
      });
    }
    jump.add(new Option("Sections", ""));
    jump.addEventListener("pointerdown", refreshSections);
    jump.addEventListener("focus", function(){ if (!headings || !headings.length) refreshSections(); closeReader(); exitPicking(); });
    window.addEventListener("load", refreshSections, { once: true });
    jump.addEventListener("change", function () {
      if (!jump.value) return;
      var target = headings && headings[jump.value];
      closeReader();
      jump.value = "";
      if (target) target.scrollIntoView({ behavior: "instant", block: "start" });
      else window.scrollTo({ top: 0, behavior: "instant" });
    });
    document.addEventListener("pointerdown", function (e) {
      if (tools.hasAttribute("data-open") && !tools.contains(e.target) && !reader.contains(e.target)) closeReader();
    }, true);
    zoomButtons.forEach(function (button, i) {
      button.addEventListener("click", function () {
        var anchor = document.elementFromPoint(innerWidth / 2, innerHeight / 4);
        var before = anchor ? anchor.getBoundingClientRect().top : 0;
        zoom = i === 1 ? 100 : zoom + (i - 1) * 10;
        document.body.style.zoom = zoom === 100 ? originalZoom : String(zoom / 100);
        host.style.zoom = String(100 / zoom);
        zoomButtons[0].disabled = zoom <= 80;
        zoomButtons[1].textContent = zoom + "%";
        zoomButtons[2].disabled = zoom >= 160;
        if (anchor && !inHost(anchor)) window.scrollBy({ top: anchor.getBoundingClientRect().top - before, behavior: "instant" });
        updateProgress();
      });
    });

    var chosen = null;
    var picking = false;
    var highlighted = null;
    var selectionTimer;


    function inHost(node) {
      return node !== null && node !== undefined && (node === host || host.contains(node));
    }

    function elementOf(node) {
      if (!node) return null;
      if (node.nodeType === 1) return node;
      return node.parentElement || null;
    }

    function sectionOf(node) {
      var el = elementOf(node);
      while (el && el !== document.body) {
        if (el.id || el.matches && el.matches("section,article,[data-section]")) {
          var head = el.querySelector && el.querySelector("h1,h2,h3,h4");
          var title = head ? normalize(head.textContent) : "";
          var id = el.id ? "#" + el.id : el.tagName.toLowerCase();
          return cap(title ? id + " — " + title : id, 300);
        }
        el = el.parentElement;
      }
      return "";
    }

    function sectionRootOf(node) {
      var el = elementOf(node);
      while (el && el !== document.body) {
        if ((el.id || (el.matches && el.matches("section,article,[data-section]"))) && !inHost(el)) return el;
        el = el.parentElement;
      }
      return document.body;
    }

    // Read only the requested portion. Never detach live KaTeX nodes or clone a selected subtree.
    function readText(root, limit, range) {
      var text = "";
      function visit(node) {
        if (text.length > limit || node === host || (range && !range.intersectsNode(node))) return;
        if (node.nodeType === 3) {
          var start = range && node === range.startContainer ? range.startOffset : 0;
          var end = range && node === range.endContainer ? range.endOffset : node.length;
          text += node.data.slice(start, Math.min(end, start + limit + 1 - text.length));
          return;
        }
        if (node.nodeType !== 1 || node.matches("script,style,template,noscript,[hidden]") || getComputedStyle(node).display === "none") return;
        if (node.classList.contains("katex")) {
          var ann = node.querySelector("annotation");
          if (ann && ann.textContent.trim()) {
            var display = node.closest(".katex-display");
            text += (display ? "\\\\[" : "\\\\(") + ann.textContent.trim() + (display ? "\\\\]" : "\\\\)");
            return;
          }
        }
        var block = node.matches("p,div,section,article,h1,h2,h3,h4,h5,h6,li,br,pre,blockquote,td,th,figure,summary");
        if (block && text) text += "\\n";
        for (var child = node.firstChild; child && text.length <= limit; child = child.nextSibling) visit(child);
        if (block) text += "\\n";
      }
      visit(root);
      return cap(text.replace(/[ \\t]+\\n/g, "\\n").replace(/\\n{3,}/g, "\\n\\n").trim(), limit);
    }

    ${READER_SCRIPT}

    function hidePill() {
      pill.style.display = paint.style.display = "none";
    }

    function positionPill(rect) {
      var left = Math.min(window.innerWidth - 194, Math.max(8, rect.left + rect.width / 2 - 93));
      var top = rect.bottom + 8;
      if (top > window.innerHeight - 92) top = Math.max(8, rect.top - 40);
      pill.style.left = left + "px";
      pill.style.top = top + "px";
      paint.style.left = (left + 94) + "px";
      paint.style.top = pill.style.top;
      pill.style.display = paint.style.display = "block";
    }

    function openPanel(kind, quote, section, root) {
      hidePill();
      closeReader();
      reader.disabled = launch.disabled = true;
      chosen = { kind: kind, quote: cap(quote, QUOTE_MAX), section: section || "", root: root || document.body };
      quoteBox.textContent = (kind === "area" ? "Area: " : "Selected: ") + chosen.quote;
      input.value = "";
      card.setAttribute("data-open", "1");
      setTimeout(function () { input.focus(); }, 0);
    }

    function closePanel() {
      if (!chosen) return;
      card.removeAttribute("data-open");
      reader.disabled = launch.disabled = false;
      chosen = null;
      launch.focus({ preventScroll: true });
    }

    function submit() {
      if (!chosen) return;
      var question = normalize(input.value);
      if (!question) { input.focus(); return; }
      var payload = {
        title: cap(document.title || "", 300),
        askKind: chosen.kind,
        question: cap(question, 4000),
        quote: chosen.quote,
        section: chosen.section,
        snapshot: readText(chosen.root, SNAP_MAX),
      };
      parent.postMessage({ source: SOURCE, kind: "ask", ask: payload }, "*");
      closePanel();
    }

    function setHighlight(el) {
      if (highlighted === el) return;
      if (highlighted) {
        highlighted.style.outline = highlighted.__plpOutline || "";
        highlighted.style.outlineOffset = highlighted.__plpOffset || "";
      }
      highlighted = el;
      if (el && el !== document.body && el !== document.documentElement) {
        highlighted.__plpOutline = el.style.outline;
        highlighted.__plpOffset = el.style.outlineOffset;
        el.style.outline = "2px solid #1f5fd1";
        el.style.outlineOffset = "2px";
      }
    }

    function areaElement(target) {
      var el = elementOf(target);
      if (!el || inHost(el)) return null;
      var math = el.closest && el.closest(".katex-display, .katex");
      if (math) return math;
      var block = el.closest && el.closest("p,li,pre,blockquote,td,th,figcaption,table,figure,svg[role='img'],div.lab,.lab,details,h1,h2,h3,h4,h5,h6");
      return block || el;
    }

    function quoteOfArea(el) {
      var tag = el.tagName ? el.tagName.toLowerCase() : "";
      if (tag === "svg") {
        var label = el.getAttribute("aria-label") || el.getAttribute("title") || "";
        return "[diagram" + (label ? ": " + label : "") + "]";
      }
      return normalize(readText(el, QUOTE_MAX));
    }

    function exitPicking() {
      if (!picking) return;
      picking = false;
      launch.setAttribute("data-on", "0");
      bar.style.display = "none";
      setHighlight(null);
      document.removeEventListener("mouseover", onPickMove, true);
      document.removeEventListener("click", onPickClick, true);
    }

    function enterPicking() {
      if (picking) return;
      closeReader();
      picking = true;
      launch.setAttribute("data-on", "1");
      bar.style.display = "block";
      hidePill();
      document.addEventListener("mouseover", onPickMove, true);
      document.addEventListener("click", onPickClick, true);
    }

    function onPickMove(e) {
      var el = areaElement(e.target);
      setHighlight(el);
    }

    function onPickClick(e) {
      if (inHost(e.target)) return;
      e.preventDefault();
      e.stopPropagation();
      var el = areaElement(e.target);
      exitPicking();
      if (el) openPanel("area", quoteOfArea(el), sectionOf(el), sectionRootOf(el));
    }

    launch.addEventListener("click", function (e) {
      e.preventDefault();
      if (picking) exitPicking();
      else enterPicking();
    });

    // Touch and keyboard selections too. Only extract text when the reader actually asks.

    document.addEventListener("selectionchange", function () {
      clearTimeout(selectionTimer);
      hidePill();
      if (picking || chosen) return;
      selectionTimer = setTimeout(function () {
        var sel = window.getSelection();
        if (picking || chosen || !sel || sel.isCollapsed || !sel.rangeCount || inHost(sel.anchorNode)) return;
        if (document.activeElement.matches("input,textarea")) return;
        positionPill(sel.getRangeAt(0).getBoundingClientRect());
      }, 120);
    });
    pill.addEventListener("mousedown", function (e) { e.preventDefault(); });
    pill.addEventListener("click", function (e) {
      e.preventDefault();
      var sel = window.getSelection();
      if (!sel || !sel.rangeCount || sel.isCollapsed) return;
      var range = sel.getRangeAt(0);
      var root = elementOf(range.commonAncestorContainer);
      var text = normalize(readText(root.closest(".katex") || root, QUOTE_MAX, range));
      if (!text) return;
      openPanel("text", text, sectionOf(range.startContainer), sectionRootOf(range.startContainer));
      sel.removeAllRanges();
    });

    cancel.addEventListener("click", function (e) { e.preventDefault(); closePanel(); });
    send.addEventListener("click", function (e) { e.preventDefault(); submit(); });
    input.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key !== "Escape") return;
      if (tools.hasAttribute("data-open")) { closeReader(); reader.focus(); }
      closePanel();
      exitPicking();
      hidePill();
    });
    window.addEventListener("scroll", hidePill, true);
    window.addEventListener("resize", hidePill);
  });
})();`;
