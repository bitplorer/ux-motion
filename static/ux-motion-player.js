/* ux-motion web.v1.4.0 player — vanilla JS, no framework.
   Schedule contract: same as ux_motion.interpret.
   Supports: presence, share (FLIP), move and leave (across a paint), bind (scroll/drag), score (multi-hop),
   spring, offset-path, path d morph, reduce_tree swap. */
(function (global) {
  "use strict";

  var running = new Map();
  var playing = new Map();
  var queued = [];
  var scores = new Map(); // scoreId -> { nodes: Element[], resolve: fn }
  var shares = new Map(); // shareId -> first rect
  var tapes = new Map(); // planId -> live bind tape (Soft 1 scroll/progress)
  var looks = new WeakMap(); // move or leave node -> what was there before the paint
  var ghosts = new Map(); // a box over the page -> the copies in it of what left
  var held = new WeakSet(); // elements that keep the end of an animation as inline style

  function prefersReduced() {
    return !!(global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }

  // "#id" takes the id as it is: "#a.b", "#a:b" and "#1x" are other selectors for CSS, or none.
  // Only if there is no such element, CSS decides.
  function css(sel) {
    var id = /^#\S+$/.test(sel) && sel.slice(1);
    return id && document.getElementById(id) ? "#" + CSS.escape(id) : sel;
  }

  function q(sel, root) {
    try {
      return (root || document).querySelector(css(sel));
    } catch (e) {
      return null;
    }
  }

  function qa(sel, root) {
    try {
      return Array.prototype.slice.call((root || document).querySelectorAll(css(sel)));
    } catch (e) {
      return [];
    }
  }

  // In a <form>, a field named "children" hides form.children: read and write
  // through the prototype, for elements that wire HTML may have made.
  function nativeRead(type, name, node) {
    return Object.getOwnPropertyDescriptor(type.prototype, name).get.call(node);
  }

  function setAttr(el, name, value) {
    global.Element.prototype.setAttribute.call(el, name, value);
  }

  function removeAttr(el, name) {
    global.Element.prototype.removeAttribute.call(el, name);
  }

  function setChildren(el, nodeOrText) {
    global.Element.prototype.replaceChildren.call(el, nodeOrText);
  }

  function morphD(recipe, side) {
    var block = recipe && recipe.morph && recipe.morph.d;
    if (!block) return null;
    var raw = block[side];
    if (typeof raw !== "string" || !raw) return null;
    return 'path("' + raw + '")';
  }

  function commitMorphD(el, recipe) {
    var block = recipe && recipe.morph && recipe.morph.d;
    if (!el || !block || typeof block.to !== "string") return;
    try {
      setAttr(el, "d", block.to);
    } catch (e) {}
  }

  function kf(side, recipe, which) {
    side = side || {};
    var x = side.x || 0;
    var y = side.y || 0;
    var s = side.scale == null ? 1 : side.scale;
    var r = side.rotate || 0;
    var blur = side.blur;
    var t = "translate(" + x + "px," + y + "px) rotate(" + r + "deg) scale(" + s + ")";
    var out = {
      opacity: side.opacity == null ? 1 : String(side.opacity),
      transform: t,
    };
    if (blur != null) out.filter = "blur(" + blur + "px)";
    if (side.offset != null) out.offsetDistance = Math.round(side.offset * 100) + "%";
    var d = morphD(recipe, which);
    if (d) out.d = d;
    return out;
  }

  function cancelTarget(sel) {
    var a = running.get(sel);
    if (a && a.cancel) {
      try {
        a.cancel();
      } catch (e) {}
    }
    running.delete(sel);
  }

  function cancelAll() {
    queued = [];
    running.forEach(function (_a, key) {
      cancelTarget(key);
    });
    playing.clear();
    var tapeIds = [];
    tapes.forEach(function (_tape, planId) {
      tapeIds.push(planId);
    });
    tapeIds.forEach(releaseTape);
    Array.from(ghosts.keys()).forEach(dropGhost);
  }

  function clamp01(n) {
    n = Number(n);
    if (!(n > 0)) return 0;
    if (n > 1) return 1;
    return n;
  }

  function recipeDuration(recipe, reducedPolicy) {
    recipe = recipe || {};
    var reduced = prefersReduced();
    var skip = reduced && reducedPolicy === "skip";
    var simplify = reduced && reducedPolicy === "simplify";
    if (recipe.spring || recipe.engine === "spring") {
      return skip ? 0 : simplify ? 80 : springDuration(recipe.spring);
    }
    var dur = recipe.duration == null ? 240 : recipe.duration;
    return skip ? 0 : simplify ? Math.min(dur, 80) : dur;
  }

  function measureScrollProgress(host, axis) {
    var x = axis === "x";
    if (host && host !== document.documentElement && host !== document.body) {
      if (x && host.scrollWidth > host.clientWidth + 1) {
        var maxX = host.scrollWidth - host.clientWidth;
        return maxX <= 0 ? 0 : clamp01(host.scrollLeft / maxX);
      }
      if (!x && host.scrollHeight > host.clientHeight + 1) {
        var maxY = host.scrollHeight - host.clientHeight;
        return maxY <= 0 ? 0 : clamp01(host.scrollTop / maxY);
      }
    }
    var rect = host && host.getBoundingClientRect ? host.getBoundingClientRect() : { top: 0, left: 0, height: 1, width: 1 };
    if (x) {
      var vw = global.innerWidth || 1;
      var w = rect.width || 1;
      return 1 - clamp01((rect.left + w) / (vw + w));
    }
    var vh = global.innerHeight || 1;
    var h = rect.height || 1;
    return 1 - clamp01((rect.top + h) / (vh + h));
  }

  function partitionWait(kids) {
    // Soft 3: frozen bags exits/stays/enters/nested. Missing role is enter.
    var bags = { exits: [], stays: [], enters: [], nested: [] };
    (kids || []).forEach(function (n) {
      if (!n) return;
      if (n.kind === "track" || n.kind === "stagger") {
        var role = n.role || "enter";
        if (role === "exit") bags.exits.push(n);
        else if (role === "enter") bags.enters.push(n);
        else bags.stays.push(n);
      } else {
        bags.nested.push(n);
      }
    });
    return bags;
  }

  function collectTape(node, t0, items, reduced) {
    if (!node) return t0;
    var kind = node.kind;
    if (kind === "track") {
      var rec = node.recipe || {};
      var start = t0 + (rec.delay || 0);
      var duration = recipeDuration(rec, reduced);
      items.push({
        kind: "track",
        target: node.target,
        role: node.role || "enter",
        after: node.after,
        html: node.html,
        recipe: rec,
        start: start,
        duration: duration,
      });
      return start + duration;
    }
    if (kind === "stagger") {
      var recs = node.recipe || {};
      var durationS = recipeDuration(recs, reduced);
      var gap = node.gap_ms == null ? 40 : node.gap_ms;
      var n = qa(node.selector).length || 3;
      var endS = t0;
      for (var i = 0; i < n; i++) {
        var startS = t0 + (recs.delay || 0) + i * gap;
        items.push({
          kind: "stagger",
          selector: node.selector,
          index: i,
          role: node.role || "enter",
          after: node.after,
          recipe: recs,
          start: startS,
          duration: durationS,
        });
        endS = Math.max(endS, startS + durationS);
      }
      return endS;
    }
    if (kind === "share") {
      var recShare = node.recipe || {};
      return t0 + recipeDuration(recShare, reduced) + (recShare.delay || 0);
    }
    if (kind === "group") {
      return collectPhase(
        { kind: "phase", mode: node.mode || "wait", children: node.tracks || [] },
        t0,
        items,
        reduced
      );
    }
    if (kind === "phase") return collectPhase(node, t0, items, reduced);
    if (kind === "bind" || kind === "score" || kind === "cue") {
      return collectTape(node.child, t0, items, reduced);
    }
    return t0;
  }

  function collectPhase(phase, t0, items, reduced) {
    var kids = phase.children || [];
    var mode = phase.mode || "parallel";
    var staggerMs = phase.stagger_ms || 0;
    if (!kids.length) return t0;
    if (mode === "sequence") {
      var t = t0;
      kids.forEach(function (child, i) {
        var start = t;
        if (i && staggerMs) start = t + staggerMs;
        t = collectTape(child, start, items, reduced);
      });
      return t;
    }
    if (mode === "wait") {
      var bags = partitionWait(kids);
      var exitEnd = t0;
      bags.exits.forEach(function (child) {
        exitEnd = Math.max(exitEnd, collectTape(child, t0, items, reduced));
      });
      var stayEnd = exitEnd;
      bags.stays.forEach(function (child) {
        stayEnd = Math.max(stayEnd, collectTape(child, exitEnd, items, reduced));
      });
      var nestedEnd = t0;
      bags.nested.forEach(function (child) {
        nestedEnd = Math.max(nestedEnd, collectTape(child, t0, items, reduced));
      });
      var enterT = bags.exits.length || bags.stays.length ? stayEnd : t0;
      var enterEnd = enterT;
      bags.enters.forEach(function (child) {
        enterEnd = Math.max(enterEnd, collectTape(child, enterT, items, reduced));
      });
      return Math.max(stayEnd, nestedEnd, enterEnd);
    }
    var endP = t0;
    kids.forEach(function (child, i) {
      endP = Math.max(endP, collectTape(child, t0 + i * staggerMs, items, reduced));
    });
    return endP;
  }

  function armEl(el, recipe, key, reducedPolicy) {
    if (!el) return null;
    var duration = recipeDuration(recipe, reducedPolicy);
    if (recipe && recipe.path && recipe.path.d) {
      try {
        el.style.offsetPath = 'path("' + recipe.path.d + '")';
        el.style.offsetRotate = recipe.path.rotate || "auto";
      } catch (e) {}
    }
    if (!el.animate) {
      return { el: el, anim: null, duration: duration, key: key };
    }
    cancelTarget(key);
    try {
      var anim = el.animate([kf(recipe && recipe.from, recipe, "from"), kf(recipe && recipe.to, recipe, "to")], {
        // 1ms floor: a paused scrub tape seeks currentTime, and a 0ms effect
        // is already finished (not seekable). Logical duration from
        // recipeDuration is unchanged. animateEl passes 0 through.
        duration: duration || 1,
        delay: 0,
        easing: recipe && recipe.spring ? "cubic-bezier(0.22, 1, 0.36, 1)" : (recipe && recipe.easing) || "ease-out",
        fill: (recipe && recipe.fill) || "both",
      });
      anim.pause();
      running.set(key, anim);
      return { el: el, anim: anim, duration: duration, key: key };
    } catch (e) {
      return { el: el, anim: null, duration: duration, key: key };
    }
  }

  function armTape(items, reduced) {
    var armed = [];
    items.forEach(function (item) {
      var el;
      var key;
      if (item.kind === "stagger") {
        var els = qa(item.selector);
        el = els[item.index];
        key = item.selector + "#" + item.index;
      } else {
        el = q(item.target);
        key = item.target;
        if (item.role === "enter" && item.html) {
          if (el) cancelTarget(item.target);
          if (el) el = injectHtml(el, item.html);
        }
      }
      if (!el) return;
      if (item.role === "enter") {
        removeAttr(el, "hidden");
        removeAttr(el, "aria-hidden");
      }
      mark(el, item.role, item.role !== "exit");
      var armedItem = armEl(el, item.recipe, key, reduced);
      if (!armedItem) return;
      armedItem.start = item.start;
      armedItem.role = item.role;
      armedItem.after = item.after || (item.role === "exit" ? "remove" : "keep");
      armed.push(armedItem);
    });
    return armed;
  }

  function applyTape(tape, progress) {
    var p = clamp01(progress);
    var span = tape.span || 0;
    var t = span ? p * span : 0;
    if (tape.host) {
      setAttr(tape.host, "data-uxm-progress", p.toFixed(3));
    }
    (tape.items || []).forEach(function (item) {
      if (item.anim) {
        var local = t - (item.start || 0);
        if (local < 0) local = 0;
        var cap = item.duration || 0;
        if (local > cap) local = cap;
        try {
          item.anim.currentTime = local;
        } catch (e) {}
      }
      if (item.role === "exit" && p >= 1 && item.el) {
        applyAfter(item.el, item.after || "keep");
      }
    });
    tape.progress = p;
  }

  function releaseTape(planId) {
    var tape = tapes.get(planId);
    if (!tape) return;
    if (tape.onScroll) {
      try {
        global.removeEventListener("scroll", tape.onScroll);
      } catch (e) {}
      if (tape.host && tape.host.removeEventListener) {
        try {
          tape.host.removeEventListener("scroll", tape.onScroll);
        } catch (e) {}
      }
    }
    (tape.items || []).forEach(function (item) {
      if (item.key) cancelTarget(item.key);
    });
    tapes.delete(planId);
  }

  function attachScrollLoop(tape) {
    var ticking = false;
    var raf = global.requestAnimationFrame || function (fn) {
      return setTimeout(fn, 16);
    };
    function measure() {
      ticking = false;
      if (!tapes.has(tape.planId)) return;
      applyTape(tape, measureScrollProgress(tape.host, tape.axis));
    }
    function onScroll() {
      if (ticking) return;
      ticking = true;
      raf(measure);
    }
    tape.onScroll = onScroll;
    global.addEventListener("scroll", onScroll, { passive: true });
    if (tape.host && tape.host !== document.documentElement && tape.host.addEventListener) {
      tape.host.addEventListener("scroll", onScroll, { passive: true });
    }
    measure();
  }

  function scrub(planId, progress) {
    var tape = tapes.get(planId);
    if (!tape) return;
    applyTape(tape, progress);
  }

  function springDuration(spring) {
    if (!spring) return 480;
    var mass = spring.mass || 1;
    var stiffness = spring.stiffness || 280;
    var damping = spring.damping || 24;
    var omega = Math.sqrt(stiffness / mass);
    var zeta = damping / (2 * Math.sqrt(stiffness * mass));
    var t = zeta < 1 ? 4 / (zeta * omega) : 4 / omega;
    return Math.min(Math.max(t * 1000, 120), 2000);
  }

  function animateEl(el, recipe, key, reducedPolicy) {
    if (!el || !el.animate) return Promise.resolve();
    var reduced = prefersReduced();
    var skip = reduced && reducedPolicy === "skip";
    var simplify = reduced && reducedPolicy === "simplify";
    var duration;
    if (recipe.spring || recipe.engine === "spring") {
      duration = skip ? 0 : simplify ? 80 : springDuration(recipe.spring);
    } else {
      var dur = recipe.duration == null ? 240 : recipe.duration;
      duration = skip ? 0 : simplify ? Math.min(dur, 80) : dur;
    }
    var delay = skip ? 0 : recipe.delay || 0;
    cancelTarget(key);

    if (recipe.path && recipe.path.d) {
      try {
        el.style.offsetPath = 'path("' + recipe.path.d + '")';
        el.style.offsetRotate = recipe.path.rotate || "auto";
      } catch (e) {}
    }

    try {
      var anim = el.animate([kf(recipe.from, recipe, "from"), kf(recipe.to, recipe, "to")], {
        duration: duration,
        delay: delay,
        easing: recipe.spring ? "cubic-bezier(0.22, 1, 0.36, 1)" : recipe.easing || "ease-out",
        fill: recipe.fill || "both",
      });
      running.set(key, anim);
      // This comes after a newer animation took the key, if that one cancelled this.
      var release = function () {
        if (running.get(key) === anim) running.delete(key);
      };
      return anim.finished.then(
        function () {
          release();
          try {
            settle(el, anim, recipe);
          } catch (e) {}
          commitMorphD(el, recipe);
        },
        release
      );
    } catch (e) {
      commitMorphD(el, recipe);
      return Promise.resolve();
    }
  }

  // At rest nothing stays on the element: even translate(0) would hold its position: fixed children.
  function settle(el, anim, recipe) {
    var to = recipe.to || {};
    var rest = !recipe.path && !to.x && !to.y && !to.rotate && !to.blur && !to.offset;
    if (rest && (to.opacity == null || to.opacity === 1) && (to.scale == null || to.scale === 1)) {
      anim.cancel();
      if (held.delete(el)) {
        el.style.opacity = el.style.transform = el.style.filter = "";
      }
      return;
    }
    anim.commitStyles();
    held.add(el);
    anim.cancel();
  }

  function mark(el, role, present) {
    if (!el) return;
    setAttr(el, "data-uxm-role", role === "layout" ? "stay" : role);
    setAttr(el, "data-uxm-present", present ? "1" : "0");
  }

  function applyAfter(el, after) {
    if (!el) return;
    if (after === "remove") {
      global.Element.prototype.remove.call(el);
      return;
    }
    if (after === "hide") {
      setAttr(el, "hidden", "");
      setAttr(el, "aria-hidden", "true");
    }
  }

  // Wire HTML and set_attr values are server data: drop what would run script.
  var UNSAFE_TAGS = { SCRIPT: 1, IFRAME: 1, FRAME: 1, OBJECT: 1, EMBED: 1, BASE: 1, META: 1, LINK: 1, TEMPLATE: 1, ANIMATE: 1, SET: 1 };
  var URL_ATTRS = { href: 1, src: 1, "xlink:href": 1, action: 1, formaction: 1, data: 1 };

  function allowAttr(name, value, el) {
    name = String(name).toLowerCase();
    if (name.indexOf("on") === 0 || name === "srcdoc") return false;
    // <img name="createElement"> would shadow document.createElement (DOM clobbering).
    // document exposes only name on form/img and id on an img that has a name
    // (embed/iframe/object are stripped).
    var tag = nativeRead(global.Element, "tagName", el).toUpperCase();
    var named = name === "name" ? tag === "FORM" || tag === "IMG" : name === "id" && tag === "IMG" && global.Element.prototype.hasAttribute.call(el, "name");
    if (named && String(value) in document) return false;
    // Browsers skip whitespace and control characters inside a scheme ("java\tscript:").
    var v = String(value).replace(/[\u0000- ]/g, "");
    // Raster data: images cannot run script; svg+xml and other data: types can.
    if (name === "style") return !/(javascript|vbscript):|expression\(|data:(?!image\/(png|gif|jpe?g|webp|avif)[;,])/i.test(v);
    if (!URL_ATTRS[name]) return true;
    if (/^data:image\/(png|gif|jpe?g|webp|avif)[;,]/i.test(v)) return name === "src";
    return !/^(javascript|vbscript|data):/i.test(v);
  }

  // The words of true and false. On any other attribute, being there is what counts.
  // A test compares this table (JSON) with the one of ux-dom.
  var BOOLEAN_WORDS = {
    "autocapitalize": ["on", "off"],
    "autocomplete": ["on", "off"],
    "autocorrect": ["on", "off"],
    "contenteditable": ["true", "false"],
    "draggable": ["true", "false"],
    "focusable": ["true", "false"],
    "hx-boost": ["true", "false"],
    "hx-history": ["true", "false"],
    "hx-push-url": ["true", "false"],
    "hx-replace-url": ["true", "false"],
    "hx-validate": ["true", "false"],
    "spellcheck": ["true", "false"],
    "translate": ["yes", "no"],
    "writingsuggestions": ["true", "false"]
  };

  // The text to write, or null to remove the attribute.
  function attrText(name, value) {
    if (value == null) return null;
    if (typeof value !== "boolean") return String(value);
    if (/^(aria|data)-/i.test(name)) return String(value);
    name = name.toLowerCase();
    if (BOOLEAN_WORDS.hasOwnProperty(name)) return BOOLEAN_WORDS[name][value ? 0 : 1];
    return value ? "" : null;
  }

  function stripUnsafe(fragment) {
    fragment.querySelectorAll("*").forEach(function (el) {
      if (UNSAFE_TAGS[nativeRead(global.Element, "tagName", el).toUpperCase()]) {
        global.Element.prototype.remove.call(el);
        return;
      }
      var attrs = nativeRead(global.Element, "attributes", el);
      for (var j = attrs.length - 1; j >= 0; j--) {
        if (!allowAttr(attrs[j].name, attrs[j].value, el)) removeAttr(el, attrs[j].name);
      }
    });
  }

  function replaceHost(host, incoming) {
    if (nativeRead(global.Node, "parentNode", host)) global.Element.prototype.replaceWith.call(host, incoming);
    else setChildren(host, incoming);
  }

  function injectHtml(host, html) {
    if (!host) return null;
    // <template> parses inert: no handler fires and nothing loads before stripUnsafe.
    var tpl = document.createElement("template");
    tpl.innerHTML = String(html);
    stripUnsafe(tpl.content);
    var incoming = tpl.content.firstElementChild;
    if (!incoming) {
      setChildren(host, tpl.content.textContent);
      return host;
    }
    setAttr(incoming, "data-uxm-incoming", "1");
    var hostId = nativeRead(global.Element, "id", host);
    var sameId = hostId && nativeRead(global.Element, "id", incoming) === hostId;
    // Prefer Idiomorph so matching ids (img-{sku}) keep decoded bitmaps.
    // Scope: only when the incoming root is the same node as the live host.
    // Idiomorph's id map is the old host + its pantry — it does not steal
    // nodes from the rest of the document.
    if (
      global.Idiomorph &&
      typeof global.Idiomorph.morph === "function" &&
      sameId
    ) {
      try {
        global.Idiomorph.morph(host, incoming, {
          morphStyle: "outerHTML",
          restoreFocus: false,
        });
      } catch (err) {
        // Never swallow. A focused host (or one that contains the focused
        // element) stays put: replaceChild would drop the caret and the
        // typed value. Unfocused hosts keep the replaceChild fallback.
        if (typeof console !== "undefined" && console.error) {
          console.error("[ux-motion] injectHtml", err);
        }
        var active = document.activeElement;
        var focusInside =
          active &&
          active !== document.body &&
          active !== document.documentElement &&
          global.Node.prototype.contains.call(host, active);
        if (focusInside) return host;
        replaceHost(host, incoming);
        return incoming;
      }
      // Tag-name change replaces the node. Never animate a detached host.
      if (nativeRead(global.Node, "isConnected", host)) return host;
      return document.getElementById(hostId) || incoming;
    }
    if (sameId) replaceHost(host, incoming);
    else setChildren(host, incoming);
    return incoming;
  }

  function rectOf(el) {
    var r = global.Element.prototype.getBoundingClientRect.call(el);
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  }

  function playShare(node, reduced) {
    var leave = q(node.leave);
    var arrive = q(node.arrive);
    if (!leave || !arrive) return Promise.resolve();
    var first = rectOf(leave);
    var last = rectOf(arrive);
    var dx = first.left - last.left;
    var dy = first.top - last.top;
    var sx = first.width / (last.width || 1);
    var sy = first.height / (last.height || 1);
    var recipe = node.recipe || { duration: 320, easing: "cubic-bezier(0.16, 1, 0.3, 1)", fill: "both" };
    mark(leave, "share-leave", false);
    mark(arrive, "share-arrive", true);
    removeAttr(arrive, "hidden");
    var inv = {
      from: { x: dx, y: dy, scale: (sx + sy) / 2, opacity: 1 },
      to: { x: 0, y: 0, scale: 1, opacity: 1 },
      duration: recipe.duration == null ? 320 : recipe.duration,
      delay: recipe.delay || 0,
      easing: recipe.easing || "cubic-bezier(0.16, 1, 0.3, 1)",
      fill: "both",
    };
    return animateEl(arrive, inv, "share:" + node.id, reduced).then(function () {
      applyAfter(leave, "hide");
    });
  }

  function idOf(el) {
    return nativeRead(global.Element, "id", el);
  }

  function eachNode(node, visit) {
    if (!node) return;
    visit(node);
    (node.children || node.tracks || [node.child]).forEach(function (child) {
      eachNode(child, visit);
    });
  }

  // Before the paint, for "move" and "leave": it reads, and changes nothing.
  function look(ops) {
    (ops || []).forEach(function (op) {
      var plan = op && String(op.op).indexOf("transition.") === 0 && op.plan;
      if (!plan || (prefersReduced() && plan.reduced !== "honor")) return;
      eachNode(plan.root, function (node) {
        if ((node.kind !== "move" && node.kind !== "leave") || looks.has(node)) return;
        // An older browser cannot say what is over the page: there, what leaves just goes.
        if (node.kind === "leave" && !global.CSS.supports("selector(:popover-open)")) return;
        var rows = [];
        var clips = new Map();
        qa(node.selector).forEach(function (el) {
          if (!idOf(el)) return;
          var row = { id: idOf(el), el: el, rect: rectOf(el) };
          if (node.kind === "leave") {
            row.shown = overlap(row.rect, clipOf(el, clips));
            if (!row.shown || isHidden(el)) return;
            row.hidden = new Set(Array.from(global.Element.prototype.querySelectorAll.call(el, "*")).filter(isHidden));
            row.scroll = el.scrollTop;
            row.top = !!global.Element.prototype.closest.call(el, ":modal, :popover-open");
          }
          rows.push(row);
        });
        looks.set(node, { rows: rows, style: node.kind === "leave" && rows.length ? inherited(rows[0].el) : {} });
      });
    });
  }

  // A plan that does not start with its answer would show something that is long gone.
  function forget(ops) {
    (ops || []).forEach(function (op) {
      if (op && op.plan) eachNode(op.plan.root, function (node) {
        looks.delete(node);
      });
    });
  }

  // What the page did not show, a copy must not show. Without checkVisibility (before 2024) there is no copy.
  function isHidden(el) {
    if (el instanceof global.SVGElement && el.ownerSVGElement) return false; // a gradient has no box of its own
    var check = global.Element.prototype.checkVisibility;
    if (check && check.call(el, { opacityProperty: true, visibilityProperty: true })) return false;
    return global.getComputedStyle(el).display !== "contents";
  }

  function overlap(a, b) {
    var left = Math.max(a.left, b.left);
    var top = Math.max(a.top, b.top);
    var width = Math.min(a.left + a.width, b.left + b.width) - left;
    var height = Math.min(a.top + a.height, b.top + b.height) - top;
    return width > 0 && height > 0 ? { left: left, top: top, width: width, height: height } : null;
  }

  // Where an element can be seen: in the window, and in each parent that cuts off or scrolls what is in it.
  function clipOf(el, clips) {
    var parent = nativeRead(global.Node, "parentElement", el);
    var free = global.getComputedStyle(el).position === "fixed" || global.Element.prototype.matches.call(el, ":modal, :popover-open");
    if (free || !parent) return { left: 0, top: 0, width: global.innerWidth, height: global.innerHeight };
    if (!clips.has(parent)) {
      var clip = clipOf(parent, clips);
      if (global.getComputedStyle(parent).overflow !== "visible" && parent !== document.body && parent !== document.documentElement) {
        clip = overlap(rectOf(parent), clip) || { left: 0, top: 0, width: 0, height: 0 };
      }
      clips.set(parent, clip);
    }
    return clips.get(parent);
  }

  function lookedAt(node) {
    var seen = looks.get(node);
    looks.delete(node);
    return seen || { rows: [] };
  }

  function inherited(el) {
    var parent = nativeRead(global.Node, "parentElement", el);
    var from = parent ? global.getComputedStyle(parent) : {};
    var out = {};
    ["color", "colorScheme", "direction", "fontFamily", "fontSize", "fontStyle", "fontWeight", "letterSpacing", "lineHeight", "listStyleType", "textAlign"].forEach(function (name) {
      out[name] = from[name];
    });
    return out;
  }

  function inView(r) {
    return r.width > 0 && r.height > 0 && r.top < global.innerHeight && r.top + r.height > 0 && r.left < global.innerWidth && r.left + r.width > 0;
  }

  // An element that is there before and after the paint, by its id, glides to its new place.
  function playMove(node, reduced) {
    var rows = [];
    lookedAt(node).rows.forEach(function (row) {
      row.now = document.getElementById(row.id);
      row.key = "move:" + row.id;
      if (row.now && row.rect.width) rows.push(row);
    });
    // Write, then read, then write: one layout, however many rows.
    rows.forEach(function (row) {
      cancelTarget(row.key);
    });
    rows.forEach(function (row) {
      row.to = rectOf(row.now);
    });
    return Promise.all(rows.map(function (row) {
      var x = row.rect.left - row.to.left;
      var y = row.rect.top - row.to.top;
      if (Math.abs(x) < 1 && Math.abs(y) < 1) return null;
      if (!inView(row.to) && !inView(row.rect)) return null;
      return animateEl(row.now, Object.assign({}, node.recipe, { from: { x: x, y: y }, to: {} }), row.key, reduced);
    }));
  }

  var TABLE_PARTS = /^(TR|TD|TH|TBODY|THEAD|TFOOT|CAPTION|COL|COLGROUP)$/; // nothing outside of a table
  var NOT_COPIED = /^(SCRIPT|STYLE|LINK|META|BASE|TEMPLATE|IFRAME|FRAME|OBJECT|EMBED|VIDEO|AUDIO|SOURCE|ANIMATE\w*|SET)$/;
  // What an element looks like. All else stays behind: identity, wiring, and what a visitor typed or chose.
  var KEPT = /^(class|dir|lang|role|type|size|rows|cols|wrap|multiple|open|hidden|disabled|readonly|required|placeholder|label|src|srcset|sizes|alt|width|height|colspan|rowspan|span|start|reversed|aria-(busy|checked|current|disabled|expanded|hidden|invalid|orientation|pressed|readonly|required|selected|sort))$/;
  var KEPT_SVG = /^(class|viewBox|preserveAspectRatio|width|height|d|x|y|x1|y1|x2|y2|cx|cy|r|rx|ry|dx|dy|points|pathLength|transform|color|opacity|fill(-\w+)?|stroke(-\w+)?|vector-effect|paint-order|text-anchor|dominant-baseline|font-\w+)$/;

  // Only the look of an element, built anew: a clone would also be the same custom element, with its shadow root.
  function deadCopy(el, hidden) {
    var name = nativeRead(global.Element, "localName", el);
    var tag = name.toUpperCase();
    if (NOT_COPIED.test(tag) || hidden.has(el)) return null;
    var space = nativeRead(global.Element, "namespaceURI", el);
    var svg = space === "http://www.w3.org/2000/svg";
    // Only a plain name makes the same element again: createElementNS reads others in its own way.
    var copy = document.createElementNS(space, /^[a-z][a-z0-9]*$/i.test(name) ? name : "div");
    if (NOT_COPIED.test(copy.localName.toUpperCase())) return null;
    var typed = tag === "TEXTAREA";
    Array.from(nativeRead(global.Element, "attributes", el)).forEach(function (attr) {
      if (attr.name === "contenteditable") typed = true;
      if (attr.name === "style") copy.style.cssText = attr.value; // not as an attribute, which a CSP can refuse
      if ((svg ? KEPT_SVG : KEPT).test(attr.name)) copy.setAttribute(attr.name, attr.value);
      // The icon of a sprite, the filled part of a bar, the label of a button.
      if (tag === "USE" && /href$/.test(attr.name) && attr.value[0] === "#") copy.setAttribute("href", attr.value);
      if (attr.name === "value" && (/^(PROGRESS|METER|LI)$/.test(tag) || (tag === "INPUT" && /^(submit|button|reset)$/.test(copy.type)))) {
        copy.setAttribute("value", attr.value);
      }
      if (attr.name === "max" && /^(PROGRESS|METER)$/.test(tag)) copy.setAttribute("max", attr.value);
    });
    if (typed) return copy;
    nativeRead(global.Node, "childNodes", el).forEach(function (child) {
      var part = child.nodeType === 3 ? document.createTextNode(child.data) : child.nodeType === 1 && deadCopy(child, hidden);
      if (part) copy.appendChild(part);
    });
    if (tag === "SELECT") copy.selectedIndex = -1;
    return copy;
  }

  // What the paint took away plays its exit as a dead copy over the page.
  function playLeave(node, reduced) {
    var seen = lookedAt(node);
    var copies = [];
    seen.rows.forEach(function (row) {
      if (document.getElementById(row.id)) return;
      // Connected, or with another id: the paint used the element for something else.
      if (nativeRead(global.Node, "isConnected", row.el) || idOf(row.el) !== row.id) return;
      if (TABLE_PARTS.test(nativeRead(global.Element, "tagName", row.el))) return;
      // Its parent left as well, and the copy of that has it in it.
      if (copies.some(function (one) { return global.Node.prototype.contains.call(one.row.el, row.el); })) return;
      var copy = deadCopy(row.el, row.hidden);
      if (!copy) return;
      Object.assign(copy.style, {
        position: "fixed", inset: "auto", left: row.rect.left + "px", top: row.rect.top + "px", margin: "0",
        width: row.rect.width + "px", height: row.rect.height + "px", boxSizing: "border-box",
        minWidth: "0", minHeight: "0", maxWidth: "none", maxHeight: "none",
        translate: "none", animation: "none", transition: "none",
      });
      var cut = row.shown;
      if (cut.width < row.rect.width || cut.height < row.rect.height) {
        copy.style.clipPath = "inset(" + [
          cut.top - row.rect.top,
          row.rect.left + row.rect.width - cut.left - cut.width,
          row.rect.top + row.rect.height - cut.top - cut.height,
          cut.left - row.rect.left,
        ].join("px ") + "px)";
      }
      copies.push({ el: copy, row: row });
    });
    // What was over the page in an open dialog stays there. Anything else must not come over that dialog.
    return Promise.all([false, true].map(function (top) {
      return showCopies(node, reduced, seen.style, copies.filter(function (one) { return one.row.top === top; }), top);
    }));
  }

  function showCopies(node, reduced, style, copies, top) {
    if (!copies.length) return Promise.resolve();
    var box = document.createElement("div");
    copies.forEach(function (one) { box.appendChild(one.el); });
    setAttr(box, "inert", "");
    setAttr(box, "aria-hidden", "true");
    if (top) setAttr(box, "popover", "manual");
    Object.assign(box.style, {
      position: "fixed", inset: "0 auto auto 0", width: "0", height: "0", margin: "0", padding: "0", border: "0",
      overflow: "visible", background: "none", pointerEvents: "none", zIndex: "2147483647",
    }, style);
    // By a timer: a hidden tab does not finish its animations.
    var gone = new Promise(function (done) {
      setTimeout(function () {
        dropGhost(box);
        done();
      }, recipeDuration(node.recipe, reduced) + (node.recipe.delay || 0) + 50);
    });
    document.documentElement.appendChild(box); // not in the body, which a paint can morph
    ghosts.set(box, copies);
    if (top) box.showPopover();
    copies.forEach(function (copy) {
      if (copy.row.scroll) copy.el.scrollTop = copy.row.scroll;
      animateEl(copy.el, node.recipe, copy.el, reduced);
    });
    return gone;
  }

  function dropGhost(box) {
    ghosts.delete(box);
    box.remove();
  }

  function playTrack(node, reduced) {
    if (node.kind === "stagger") {
      var els = qa(node.selector);
      return Promise.all(
        els.map(function (el, i) {
          var rec = Object.assign({}, node.recipe, {
            delay: (node.recipe.delay || 0) + i * (node.gap_ms == null ? 40 : node.gap_ms),
          });
          mark(el, node.role, node.role !== "exit");
          return animateEl(el, rec, node.selector + "#" + i, reduced).then(function () {
            if (node.role === "exit") applyAfter(el, node.after || "keep");
          });
        })
      );
    }
    if (node.kind === "share") return playShare(node, reduced);

    var el = q(node.target);
    if (node.role === "enter" && node.html) {
      // Drop any fill:both leftover on the live host *before* morph.
      // replaceChild used to do this by throwing the node away.
      if (el) cancelTarget(node.target);
      if (el) el = injectHtml(el, node.html);
    }
    if (!el) return Promise.resolve();
    if (node.role === "enter") {
      removeAttr(el, "hidden");
      removeAttr(el, "aria-hidden");
    }
    mark(el, node.role, node.role !== "exit");
    return animateEl(el, node.recipe, node.target, reduced).then(function () {
      if (node.role === "exit") applyAfter(el, node.after || "remove");
      else {
        removeAttr(el, "data-uxm-incoming");
        mark(el, node.role, true);
      }
    });
  }

  function playNode(node, reduced, ctx) {
    if (!node) return Promise.resolve();
    if (node.kind === "track" || node.kind === "stagger" || node.kind === "share") {
      return playTrack(node, reduced);
    }
    if (node.kind === "move") return playMove(node, reduced);
    if (node.kind === "leave") return playLeave(node, reduced);
    if (node.kind === "group") {
      return playPhase(
        { kind: "phase", mode: node.mode || "wait", children: node.tracks || [] },
        reduced,
        ctx
      );
    }
    if (node.kind === "phase") return playPhase(node, reduced, ctx);
    if (node.kind === "bind") return playBind(node, reduced, ctx);
    if (node.kind === "score") return playScore(node, reduced, ctx);
    if (node.kind === "cue") return playCue(node, reduced, ctx);
    return Promise.resolve();
  }

  function playPhase(phase, reduced, ctx) {
    var kids = phase.children || [];
    var mode = phase.mode || "parallel";
    var staggerMs = phase.stagger_ms || 0;
    if (mode === "sequence") {
      return kids.reduce(function (p, child, i) {
        return p.then(function () {
          if (i && staggerMs) {
            return new Promise(function (res) {
              setTimeout(res, staggerMs);
            }).then(function () {
              return playNode(child, reduced, ctx);
            });
          }
          return playNode(child, reduced, ctx);
        });
      }, Promise.resolve());
    }
    if (mode === "wait") {
      var waitBags = partitionWait(kids);
      return Promise.all([
        Promise.all(waitBags.exits.map(function (n) {
          return playTrack(n, reduced);
        }))
          .then(function () {
            return Promise.all(waitBags.stays.map(function (n) {
              return playTrack(n, reduced);
            }));
          })
          .then(function () {
            return Promise.all(waitBags.enters.map(function (n) {
              return playTrack(n, reduced);
            }));
          }),
        Promise.all(waitBags.nested.map(function (n) {
          return playNode(n, reduced, ctx);
        })),
      ]);
    }
    return Promise.all(
      kids.map(function (c, i) {
        if (!staggerMs) return playNode(c, reduced, ctx);
        return new Promise(function (res) {
          setTimeout(res, i * staggerMs);
        }).then(function () {
          return playNode(c, reduced, ctx);
        });
      })
    );
  }

  function playBind(node, reduced, ctx) {
    // Soft 1: scroll/progress arm a live 0..1 tape. drag leftover = one-shot child.
    // Hosts seek with UxMotion.scrub(planId, progress). No gesture listeners.
    var child = node.child;
    if (!child) return Promise.resolve();
    var host = q(node.target) || document.documentElement;
    var planId = (ctx && ctx.planId) || ("bind:" + node.target);
    setAttr(host, "data-uxm-bind", node.input || "scroll");
    if (node.input === "scroll" || node.input === "progress") {
      releaseTape(planId);
      var items = [];
      var span = collectTape(child, 0, items, reduced);
      var tape = {
        planId: planId,
        host: host,
        input: node.input,
        axis: node.axis || "y",
        span: span,
        items: armTape(items, reduced),
      };
      tapes.set(planId, tape);
      if (node.input === "scroll") attachScrollLoop(tape);
      else applyTape(tape, 0);
      return Promise.resolve();
    }
    return playNode(child, reduced, ctx);
  }

  function playScore(node, reduced, ctx) {
    var child = node.child;
    if (!child) return Promise.resolve();
    if (node.phase === "hold") {
      return playNode(child, reduced, ctx).then(function () {
        // Keep exiting nodes in the map until cue
        scores.set(node.id, { held: true, at: Date.now() });
        document.dispatchEvent(
          new CustomEvent("ux-motion:score-hold", { detail: { id: node.id } })
        );
      });
    }
    return playNode(child, reduced, ctx);
  }

  function playCue(node, reduced, ctx) {
    var held = scores.get(node.score);
    if (held) {
      scores.delete(node.score);
      document.dispatchEvent(
        new CustomEvent("ux-motion:score-resolve", { detail: { id: node.score } })
      );
    }
    if (node.child) return playNode(node.child, reduced, ctx);
    return Promise.resolve();
  }

  function collectTargets(node, acc) {
    if (!node) return;
    if (node.target) acc.push(node.target);
    if (node.selector) acc.push(node.selector);
    if (node.leave) acc.push(node.leave);
    if (node.arrive) acc.push(node.arrive);
    (node.tracks || []).forEach(function (c) {
      collectTargets(c, acc);
    });
    (node.children || []).forEach(function (c) {
      collectTargets(c, acc);
    });
    if (node.child) collectTargets(node.child, acc);
  }

  function drain() {
    if (playing.size) return;
    var next = queued.shift();
    if (next) next();
  }

  function runPlan(plan) {
    var reduced = plan.reduced || "skip";
    var ctx = { planId: plan.id };
    if (reduced === "swap" && plan.reduce_tree && prefersReduced()) {
      return playNode(plan.reduce_tree, "skip", ctx);
    }
    var body = function () {
      return playNode(plan.root, reduced, ctx);
    };
    if (plan.engine === "view" && document.startViewTransition && !prefersReduced()) {
      try {
        var vt = document.startViewTransition(function () {
          return body();
        });
        return vt.finished.catch(function () {});
      } catch (e) {
        return body();
      }
    }
    return body();
  }

  function playPlan(plan) {
    if (!plan || plan.kind !== "plan") return Promise.resolve();
    if (plan.interrupt === "ignore" && playing.has(plan.id)) {
      return playing.get(plan.id);
    }
    if (plan.interrupt === "queue" && playing.size) {
      return new Promise(function (resolve) {
        queued.push(function () {
          resolve(playPlan(Object.assign({}, plan, { interrupt: "replace" })));
        });
      });
    }
    if (plan.interrupt === "replace") {
      releaseTape(plan.id);
      var acc = [];
      collectTargets(plan.root, acc);
      acc.forEach(cancelTarget);
    }
    document.dispatchEvent(
      new CustomEvent("ux-motion:start", { detail: { id: plan.id, complete: plan.complete || null } })
    );
    var p = runPlan(plan).then(function () {
      playing.delete(plan.id);
      document.dispatchEvent(
        new CustomEvent("ux-motion:complete", {
          detail: { id: plan.id, action: plan.complete || null },
        })
      );
      drain();
    });
    playing.set(plan.id, p);
    return p;
  }

  function applyAll(sel, fn) {
    qa(sel).forEach(fn);
  }

  function applyOp(op) {
    if (!op || !op.op) return Promise.resolve();
    if (op.op === "transition.play" && op.plan) return playPlan(op.plan);
    if (op.op === "transition.rewind" && op.plan) return playPlan(op.plan);
    if (op.op === "transition.cancel") {
      cancelAll();
      document.dispatchEvent(new CustomEvent("ux-motion:interrupt", { detail: { id: op.id || null } }));
      return Promise.resolve();
    }
    if (op.op === "seq" && op.ops) {
      return op.ops.reduce(function (p, child) {
        return p.then(function () {
          return applyOp(child);
        });
      }, Promise.resolve());
    }
    if (op.op === "morph" && op.target && op.html != null) {
      var el = q(op.target);
      if (el) injectHtml(el, op.html);
      return Promise.resolve();
    }
    if (op.op === "remove" && op.target) {
      applyAll(op.target, function (rm) {
        global.Element.prototype.remove.call(rm);
      });
      return Promise.resolve();
    }
    if (op.op === "set_attr" && op.target && op.attrs) {
      applyAll(op.target, function (sa) {
        // An existing <animate> / <object> turns any attribute into a script URL.
        if (UNSAFE_TAGS[nativeRead(global.Element, "tagName", sa).toUpperCase()]) return;
        Object.keys(op.attrs).forEach(function (k) {
          var v = attrText(k, op.attrs[k]);
          if (!allowAttr(k, v === null ? "" : v, sa)) return;
          if (v === null) removeAttr(sa, k);
          else setAttr(sa, k, v);
        });
      });
    }
    if (op.op === "set_text" && op.target) {
      applyAll(op.target, function (st) {
        setChildren(st, op.text || "");
      });
    }
    return Promise.resolve();
  }

  function applyOps(ops) {
    look(ops); // for a host whose list has the paint in it. MotionChannel has looked before Channel's paint
    setTimeout(forget, 0, ops);
    ghosts.forEach(function (copies) {
      copies.forEach(function (one) {
        if (document.getElementById(one.row.id)) one.el.remove(); // it is back
      });
    });
    return (ops || []).reduce(function (p, op) {
      return p.then(function () {
        return applyOp(op);
      });
    }, Promise.resolve());
  }

  function bootEmbedded() {
    if (!document || !document.querySelectorAll) return;
    var nodes = document.querySelectorAll('script[type="application/ux-motion+json"]');
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.getAttribute("data-play") === "false") continue;
      try {
        var plan = JSON.parse(el.textContent || "{}");
        if (plan && plan.kind === "plan") playPlan(plan);
      } catch (err) {}
    }
  }

  global.UxMotion = {
    play: playPlan,
    applyOps: applyOps,
    applyOp: applyOp,
    look: look,
    cancel: cancelAll,
    boot: bootEmbedded,
    scrub: scrub,
    version: "1.4.0",
  };

  if (typeof document !== "undefined" && document.addEventListener) {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", bootEmbedded);
    } else {
      bootEmbedded();
    }
  }
})(typeof window !== "undefined" ? window : this);
