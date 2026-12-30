"use strict";

/* Node DOM shim for the packaged player. No dependencies.
   stdin: {"probe":"duration","plans":{...}}, {"probe":"morph"}, {"probe":"xss"},
   {"probe":"form","forms":[[field name, ...], ...]}
   or {"probe":"set_attr","before":{...},"attrs":{...}}
   stdout: one JSON object. */

const fs = require("fs");

const VOID = { input: 1, img: 1, br: 1, hr: 1, meta: 1, link: 1, source: 1 };
const animCalls = [];
const currentTimes = [];
const errors = [];

function Element(tag) {
  this._tag = String(tag || "div").toUpperCase();
  this.attrs = {};
  this._kids = [];
  this._parent = null;
  this.style = {};
  this.hidden = false;
  this._value = "";
}

Element.prototype.setAttribute = function (name, value) {
  this.attrs[name] = String(value);
  if (name === "value") this._value = String(value);
};

Element.prototype.getAttribute = function (name) {
  return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
};

Element.prototype.hasAttribute = function (name) {
  return Object.prototype.hasOwnProperty.call(this.attrs, name);
};

Element.prototype.removeAttribute = function (name) {
  delete this.attrs[name];
};

// Getters on the prototype, as in a browser. The shim itself reads _tag, _kids and _parent.
[["tagName", "_tag"], ["children", "_kids"], ["parentNode", "_parent"]].forEach(function (pair) {
  Object.defineProperty(Element.prototype, pair[0], {
    get: function () {
      return this[pair[1]];
    },
  });
});

// A field of a <form> hides the property of the form that has its name.
function exposeFields(form) {
  walk(form, function (field) {
    var name = field.attrs.name;
    if (name) Object.defineProperty(form, name, { value: field, configurable: true });
  });
}

Object.defineProperty(Element.prototype, "id", {
  get: function () {
    return this.attrs.id || "";
  },
  set: function (value) {
    this.setAttribute("id", value);
  },
});

Object.defineProperty(Element.prototype, "value", {
  get: function () {
    return this._value;
  },
  set: function (value) {
    this._value = String(value);
  },
});

Element.prototype.contains = function (node) {
  var current = node;
  while (current) {
    if (current === this) return true;
    current = current._parent;
  }
  return false;
};

Element.prototype.closest = function (sel) {
  var current = this;
  while (current && current._tag) {
    if (sel.charAt(0) === "#" && current.id === sel.slice(1)) return current;
    if (current._tag.toLowerCase() === sel.toLowerCase()) return current;
    current = current._parent;
  }
  return null;
};

function dropFocusUnder(node) {
  if (document.activeElement && node.contains(document.activeElement)) {
    document.activeElement = document.body;
  }
}

Element.prototype.appendChild = function (child) {
  if (child._parent) Element.prototype.removeChild.call(child._parent, child);
  this._kids.push(child);
  child._parent = this;
  return child;
};

Element.prototype.removeChild = function (child) {
  var index = this._kids.indexOf(child);
  if (index < 0) throw new Error("removeChild: not a child");
  this._kids.splice(index, 1);
  dropFocusUnder(child);
  child._parent = null;
  return child;
};

Element.prototype.replaceChild = function (next, old) {
  var index = this._kids.indexOf(old);
  if (index < 0) throw new Error("replaceChild: not a child");
  if (next._parent) Element.prototype.removeChild.call(next._parent, next);
  this._kids[index] = next;
  next._parent = this;
  dropFocusUnder(old);
  old._parent = null;
  return old;
};

Element.prototype.remove = function () {
  if (this._parent) Element.prototype.removeChild.call(this._parent, this);
};

Element.prototype.replaceWith = function (next) {
  Element.prototype.replaceChild.call(this._parent, next, this);
};

Element.prototype.replaceChildren = function (next) {
  while (this._kids.length) Element.prototype.removeChild.call(this, this._kids[0]);
  if (next instanceof Element) Element.prototype.appendChild.call(this, next);
};

Element.prototype.querySelectorAll = function () {
  var all = [];
  walk(this, function (node) {
    all.push(node);
  });
  return all;
};

Object.defineProperty(Element.prototype, "firstElementChild", {
  get: function () {
    return this._kids[0] || null;
  },
});

Object.defineProperty(Element.prototype, "isConnected", {
  get: function () {
    var current = this;
    while (current) {
      if (current === document.documentElement || current === document.body) return true;
      current = current._parent;
    }
    return false;
  },
});

Element.prototype.getBoundingClientRect = function () {
  if (this.id === "leave") return { left: 0, top: 0, width: 50, height: 50 };
  if (this.id === "arrive") return { left: 200, top: 0, width: 100, height: 100 };
  return { left: 0, top: 0, width: 10, height: 10 };
};

Element.prototype.focus = function () {
  document.activeElement = this;
};

Element.prototype.animate = function (keyframes, opts) {
  var duration = opts && typeof opts === "object" ? opts.duration : opts;
  var delay = opts && typeof opts === "object" && opts.delay != null ? opts.delay : 0;
  var call = { id: this.id, className: this.attrs.class || "", duration: duration, delay: delay };
  animCalls.push(call);
  var clock = { t: 0 };
  var anim = {
    finished: Promise.resolve(),
    pause: function () {},
    cancel: function () {},
    commitStyles: function () {},
  };
  Object.defineProperty(anim, "currentTime", {
    get: function () {
      return clock.t;
    },
    set: function (value) {
      clock.t = value;
      currentTimes.push({ id: call.id, t: value });
    },
  });
  return anim;
};

function parseAttrs(raw, el) {
  var re = /([^\s=/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|(\S+)))?/g;
  var match;
  while ((match = re.exec(raw))) {
    var value = match[2];
    if (value == null) value = match[3];
    if (value == null) value = match[4];
    if (value == null) value = "";
    el.setAttribute(match[1], value);
  }
}

function parseHTML(html) {
  var roots = [];
  var stack = [{ _kids: roots, _tag: "" }];
  var re = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9]+)\s*>|<([a-zA-Z0-9]+)([^>]*?)(\/?)>|([^<]+)/g;
  var match;
  while ((match = re.exec(String(html)))) {
    if (match[0].indexOf("<!--") === 0) continue;
    if (match[1]) {
      var close = match[1].toLowerCase();
      while (stack.length > 1 && stack[stack.length - 1]._tag.toLowerCase() !== close) stack.pop();
      if (stack.length > 1) stack.pop();
      continue;
    }
    if (match[2]) {
      var el = new Element(match[2]);
      parseAttrs(match[3] || "", el);
      var parent = stack[stack.length - 1];
      parent._kids.push(el);
      el._parent = parent._tag ? parent : null;
      var selfClose = !!match[4] || !!VOID[match[2].toLowerCase()];
      if (!selfClose) stack.push(el);
      continue;
    }
  }
  return roots;
}

Object.defineProperty(Element.prototype, "innerHTML", {
  get: function () {
    return this._kids
      .map(function (child) {
        return "<" + child._tag.toLowerCase() + ">";
      })
      .join("");
  },
  set: function (html) {
    this._kids.forEach(function (child) {
      child._parent = null;
    });
    dropFocusUnder(this);
    this._kids = [];
    var parsed = parseHTML(html);
    for (var i = 0; i < parsed.length; i++) this.appendChild(parsed[i]);
    walk(this, function (node) {
      if (node._tag === "FORM") exposeFields(node);
    });
    // A live-document parse fires handlers (img onerror) even when detached;
    // a <template> parse is inert.
    if (this._tag !== "TEMPLATE") walk(this, recordLiveScript);
  },
});

Object.defineProperty(Element.prototype, "attributes", {
  get: function () {
    var attrs = this.attrs;
    return Object.keys(attrs).map(function (name) {
      return { name: name, value: attrs[name] };
    });
  },
});

// Stand-in DocumentFragment: a template's content is the template itself here.
Object.defineProperty(Element.prototype, "content", {
  get: function () {
    return this._tag === "TEMPLATE" ? this : undefined;
  },
});

const ranScript = [];

function scriptRisk(node) {
  if (node._tag === "SCRIPT") return "<script>";
  return Object.getOwnPropertyDescriptor(Element.prototype, "attributes").get.call(node)
    .filter(function (a) {
      return /^on/i.test(a.name) || /^\s*javascript:/i.test(a.value);
    })
    .map(function (a) {
      return a.name + "=" + a.value;
    })
    .join(" ");
}

function recordLiveScript(node) {
  // innerHTML never runs <script>; handlers on parsed elements do. A
  // javascript: href only runs on click, so counting it over-reports (safe side).
  var risk = node._tag === "SCRIPT" ? "" : scriptRisk(node);
  if (risk) ranScript.push(risk);
}

function walk(node, visit) {
  if (!node || !node._kids) return;
  for (var i = 0; i < node._kids.length; i++) {
    visit(node._kids[i]);
    walk(node._kids[i], visit);
  }
}

function queryAll(root, sel) {
  var found = [];
  var id = sel.charAt(0) === "#" ? sel.slice(1) : null;
  var cls = sel.charAt(0) === "." ? sel.slice(1) : null;
  walk(root, function (node) {
    if (id) {
      if (node.attrs.id === id) found.push(node);
      return;
    }
    if (cls) {
      if ((node.attrs.class || "") === cls) found.push(node);
      return;
    }
    if (node._tag.toLowerCase() === sel.toLowerCase()) found.push(node);
  });
  return found;
}

const document = {
  readyState: "complete",
  title: "",
  documentElement: null,
  body: null,
  activeElement: null,
  addEventListener: function () {},
  removeEventListener: function () {},
  dispatchEvent: function () {},
  createElement: function (tag) {
    return new Element(tag);
  },
  getElementById: function (id) {
    return queryAll(document.documentElement, "#" + id)[0] || null;
  },
  querySelector: function (sel) {
    return queryAll(document.documentElement, sel)[0] || null;
  },
  querySelectorAll: function (sel) {
    return queryAll(document.documentElement, sel);
  },
};

const html = new Element("html");
const body = new Element("body");
html.appendChild(body);
document.documentElement = html;
document.body = body;
document.activeElement = body;

function mount(tag, id, className) {
  var node = new Element(tag);
  if (id) node.id = id;
  if (className) node.setAttribute("class", className);
  body.appendChild(node);
  return node;
}

mount("div", "a");
mount("div", "leave");
mount("div", "arrive");
var card = mount("div", "card");
var input = new Element("input");
input.id = "q";
input.value = "typed";
card.appendChild(input);
mount("div", "x");
mount("div", "item0", "item");
mount("div", "item1", "item");
mount("div", "item2", "item");

const realError = console.error;
console.error = function () {
  var parts = [];
  for (var i = 0; i < arguments.length; i++) parts.push(String(arguments[i]));
  errors.push(parts.join(" "));
  realError.apply(console, arguments);
};

global.window = global;
global.document = document;
global.CSS = { escape: String }; // queryAll takes an id as it is
global.Node = global.Element = Element;
global.CustomEvent = function CustomEvent(type, init) {
  this.type = type;
  this.detail = init && init.detail;
};

const playerPath = process.argv[2];
eval(fs.readFileSync(playerPath, "utf8"));

function callsFor(sel) {
  return animCalls.filter(function (call) {
    if (sel.charAt(0) === "#") return call.id === sel.slice(1);
    if (sel.charAt(0) === ".") return call.className === sel.slice(1);
    return call.id === sel;
  });
}

function durationsFor(sel) {
  return callsFor(sel).map(function (call) {
    return call.duration;
  });
}

function delaysFor(sel) {
  return callsFor(sel).map(function (call) {
    return call.delay;
  });
}

async function playLabeled(plans) {
  var out = {};
  var labels = Object.keys(plans);
  for (var i = 0; i < labels.length; i++) {
    var label = labels[i];
    var entry = plans[label];
    animCalls.length = 0;
    currentTimes.length = 0;
    try {
      UxMotion.cancel();
    } catch (err) {}
    await UxMotion.play(entry.plan);
    out[label] = durationsFor(entry.sel);
    if (entry.delays) out[label + "Delays"] = delaysFor(entry.sel);
    if (entry.scrub != null) {
      currentTimes.length = 0;
      UxMotion.scrub(entry.plan.id, entry.scrub);
      out[label + "Times"] = currentTimes.map(function (row) {
        return row.t;
      });
    }
  }
  return out;
}

function morphOnce(focused) {
  errors.length = 0;
  global.Idiomorph = {
    morph: function () {
      throw new Error("idiomorph failed");
    },
  };
  var before = document.getElementById("card");
  var field = document.getElementById("q");
  field.value = "typed";
  if (focused) field.focus();
  else document.activeElement = document.body;
  var thrown = null;
  try {
    UxMotion.applyOp({
      op: "morph",
      target: "#card",
      html: '<div id="card"><input id="q" value="server"></div>',
    });
  } catch (err) {
    thrown = String(err && err.message ? err.message : err);
  }
  var after = document.getElementById("card");
  var active = document.activeElement;
  return {
    same_node: before === after,
    focus_kept: !!(
      active &&
      active.id === "q" &&
      active.closest("#card") === before
    ),
    input_value: document.getElementById("q").value,
    errors_surfaced: errors.slice(),
    thrown: thrown,
  };
}

function snapshot(node) {
  var out = [];
  walk({ _kids: [node] }, function (n) {
    out.push({ tag: n._tag.toLowerCase(), attrs: n.attrs });
  });
  return out;
}

function xssOnce() {
  ranScript.length = 0;
  global.Idiomorph = undefined;
  UxMotion.applyOp({
    op: "morph",
    target: "#x",
    html:
      '<div id="x"><img src="x.png" onerror="alert(1)"><a href=" java\tscript:alert(2)">a</a>' +
      '<a href="data:text/html;base64,PHNjcmlwdD4=">b</a><script>alert(3)</script>' +
      '<p class="ok" style="color: red">ok</p></div>',
  });
  UxMotion.applyOp({
    op: "set_attr",
    target: "#a",
    attrs: {
      onclick: "alert(4)",
      ONMOUSEOVER: "alert(5)",
      href: "javascript:alert(6)",
      style: "background:url(javascript:alert(7))",
      "data-uxm-present": "1",
    },
  });
  mount("animate", "anim");
  UxMotion.applyOp({
    op: "set_attr",
    target: "#anim",
    attrs: { attributeName: "href", values: "javascript:alert(8)" },
  });
  mount("div", "y");
  UxMotion.applyOp({
    op: "morph",
    target: "#y",
    html:
      '<div id="y"><img name="createElement" src="data:image/png;base64,iVBORw0KGgo=">' +
      '<img src="data:image/svg+xml;base64,PHN2Zz4="><p ' +
      'style="background:url(data:image/jpeg;base64,AAAA)">p</p>' +
      '<i style="background:url(data:image/svg+xml,x)">i</i>' +
      '<a href="data:image/png;base64,AAAA">a</a><div id="title">t</div></div>',
  });
  var live = [];
  walk(document.documentElement, function (n) {
    var risk = scriptRisk(n);
    if (risk) live.push(risk);
  });
  return {
    ran: ranScript.slice(),
    live: live,
    x: snapshot(document.getElementById("x")),
    a: document.getElementById("a").attrs,
    anim: document.getElementById("anim").attrs,
    y: snapshot(document.getElementById("y")),
  };
}

// A form whose fields have the names of the properties that the player reads.
function formOnce(names) {
  global.Idiomorph = undefined;
  var fields = names.map(function (name) {
    return '<input name="' + name + '">';
  });
  var form =
    '<form id="f" class="new" onclick="alert(1)">' + fields.join("") +
    '<script>alert(2)</script><img src="x.png" onerror="alert(3)"></form>';
  mount("form", "f");
  UxMotion.applyOp({ op: "morph", target: "#f", html: form });
  UxMotion.applyOp({ op: "morph", target: "#f", html: form });
  UxMotion.applyOp({ op: "set_attr", target: "#f", attrs: { title: "t", onclick: "alert(4)" } });
  var got = snapshot(queryAll(body, "form")[0]);
  UxMotion.applyOp({ op: "remove", target: "#f" });
  return { form: got, left: queryAll(body, "form").length };
}

function setAttrOnce(before, attrs) {
  var el = mount("button", "b");
  Object.keys(before).forEach(function (name) {
    el.setAttribute(name, before[name]);
  });
  UxMotion.applyOp({ op: "set_attr", target: "#b", attrs: attrs });
  return document.getElementById("b").attrs;
}

async function main() {
  var raw = fs.readFileSync(0, "utf8");
  var req = JSON.parse(raw);
  if (req.reducedMotion) {
    global.matchMedia = function (query) {
      return { matches: String(query).indexOf("prefers-reduced-motion") !== -1 };
    };
  }
  var result;
  if (req.probe === "duration") {
    result = await playLabeled(req.plans);
  } else if (req.probe === "morph") {
    result = { focused: morphOnce(true), unfocused: morphOnce(false) };
  } else if (req.probe === "xss") {
    result = xssOnce();
  } else if (req.probe === "form") {
    result = req.forms.map(formOnce);
  } else if (req.probe === "set_attr") {
    result = setAttrOnce(req.before, req.attrs);
  } else {
    throw new Error("unknown probe " + req.probe);
  }
  process.stdout.write(JSON.stringify(result));
}

main().catch(function (err) {
  process.stderr.write(String(err && err.stack ? err.stack : err) + "\n");
  process.exit(2);
});
