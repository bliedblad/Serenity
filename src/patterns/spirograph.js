import paper from 'paper';
import { SZ } from '../state.js';
import { sty, ringSegment } from './helpers.js';

var MIN_SPAN = 12;
var MIN_AREA = 140;

function gcd(a, b) {
  a = Math.abs(a | 0);
  b = Math.abs(b | 0);
  while (b) {
    var t = b;
    b = a % b;
    a = t;
  }
  return a || 1;
}

function pick(list) {
  return list[Math.floor(Math.random() * list.length)];
}

function dist2(a, b) {
  var dx = a.x - b.x;
  var dy = a.y - b.y;
  return dx * dx + dy * dy;
}

function hypotrochoidPoint(R, r, d, t, invert) {
  if (invert) {
    return {
      x: (R + r) * Math.cos(t) - d * Math.cos(((R + r) / r) * t),
      y: (R + r) * Math.sin(t) - d * Math.sin(((R + r) / r) * t)
    };
  }
  return {
    x: (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t),
    y: (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t)
  };
}

function sampleCurve(R, r, d, invert) {
  var period = 2 * Math.PI * (r / gcd(R, r));
  var lobes = Math.max(3, Math.round(R / gcd(R, r)));
  var samples = Math.max(420, lobes * 56);
  var pts = [];
  for (var i = 0; i < samples; i++) {
    pts.push(hypotrochoidPoint(R, r, d, period * i / samples, invert));
  }
  return pts;
}

function fitPoints(pts, radius) {
  var maxR = 0;
  for (var i = 0; i < pts.length; i++) {
    maxR = Math.max(maxR, Math.hypot(pts[i].x, pts[i].y));
  }
  var scale = maxR > 0 ? radius / maxR : 1;
  var cx = SZ / 2;
  var cy = SZ / 2;
  return pts.map(function (p) {
    return { x: cx + p.x * scale, y: cy + p.y * scale };
  });
}

function segmentIntersection(a, b, c, d) {
  var den = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
  if (Math.abs(den) < 1e-10) return null;
  var t = ((a.x - c.x) * (c.y - d.y) - (a.y - c.y) * (c.x - d.x)) / den;
  var u = ((a.x - c.x) * (a.y - b.y) - (a.y - c.y) * (a.x - b.x)) / den;
  if (t <= 0.001 || t >= 0.999 || u <= 0.001 || u >= 0.999) return null;
  return {
    x: a.x + t * (b.x - a.x),
    y: a.y + t * (b.y - a.y),
    t: t
  };
}

function snapKey(p) {
  return (Math.round(p.x * 20) / 20) + ',' + (Math.round(p.y * 20) / 20);
}

function buildGraph(curves) {
  var segs = [];
  curves.forEach(function (pts) {
    for (var i = 0; i < pts.length; i++) {
      segs.push({ a: pts[i], b: pts[(i + 1) % pts.length], hits: [] });
    }
  });

  for (var i = 0; i < segs.length; i++) {
    for (var j = i + 1; j < segs.length; j++) {
      var s1 = segs[i];
      var s2 = segs[j];
      if (dist2(s1.a, s2.a) < 0.04 || dist2(s1.a, s2.b) < 0.04 || dist2(s1.b, s2.a) < 0.04 || dist2(s1.b, s2.b) < 0.04) {
        continue;
      }
      var hit = segmentIntersection(s1.a, s1.b, s2.a, s2.b);
      if (!hit) continue;
      var u = ((hit.x - s2.a.x) * (s2.b.x - s2.a.x) + (hit.y - s2.a.y) * (s2.b.y - s2.a.y)) /
        Math.max(1e-9, dist2(s2.a, s2.b));
      s1.hits.push({ x: hit.x, y: hit.y, t: hit.t });
      s2.hits.push({ x: hit.x, y: hit.y, t: u });
    }
  }

  var verts = [];
  var indexByKey = {};
  function vid(p) {
    var k = snapKey(p);
    if (indexByKey[k] != null) return indexByKey[k];
    var id = verts.length;
    verts.push({ x: p.x, y: p.y });
    indexByKey[k] = id;
    return id;
  }

  var edges = [];
  var edgeSet = {};
  segs.forEach(function (seg) {
    var pts = [{ x: seg.a.x, y: seg.a.y, t: 0 }].concat(seg.hits).concat([{ x: seg.b.x, y: seg.b.y, t: 1 }]);
    pts.sort(function (p, q) { return p.t - q.t; });
    for (var n = 0; n < pts.length - 1; n++) {
      if (dist2(pts[n], pts[n + 1]) < 0.16) continue;
      var a = vid(pts[n]);
      var b = vid(pts[n + 1]);
      if (a === b) continue;
      var ek = a < b ? a + ':' + b : b + ':' + a;
      if (edgeSet[ek]) continue;
      edgeSet[ek] = true;
      edges.push([a, b]);
    }
  });

  var adj = verts.map(function () { return []; });
  edges.forEach(function (e) {
    adj[e[0]].push(e[1]);
    adj[e[1]].push(e[0]);
  });
  adj.forEach(function (nbrs, i) {
    nbrs.sort(function (a, b) {
      return Math.atan2(verts[a].y - verts[i].y, verts[a].x - verts[i].x) -
        Math.atan2(verts[b].y - verts[i].y, verts[b].x - verts[i].x);
    });
  });
  return { verts: verts, adj: adj };
}

function walkFaces(graph) {
  var verts = graph.verts;
  var adj = graph.adj;
  var used = {};
  var faces = [];

  function dirKey(a, b) { return a + '>' + b; }

  for (var i = 0; i < adj.length; i++) {
    for (var n = 0; n < adj[i].length; n++) {
      var startA = i;
      var startB = adj[i][n];
      if (used[dirKey(startA, startB)]) continue;
      var face = [];
      var a = startA;
      var b = startB;
      var guard = 0;
      while (guard++ < 20000) {
        used[dirKey(a, b)] = true;
        face.push(verts[a]);
        var nbrs = adj[b];
        var idx = nbrs.indexOf(a);
        if (idx < 0 || !nbrs.length) break;
        var next = nbrs[(idx - 1 + nbrs.length) % nbrs.length];
        a = b;
        b = next;
        if (a === startA && b === startB) break;
      }
      if (face.length >= 3) faces.push(face);
    }
  }
  return faces;
}

function faceArea(face) {
  var a = 0;
  for (var i = 0; i < face.length; i++) {
    var p = face[i];
    var q = face[(i + 1) % face.length];
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
}

function faceSpan(face) {
  var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  var peri = 0;
  for (var i = 0; i < face.length; i++) {
    var p = face[i];
    var q = face[(i + 1) % face.length];
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
    peri += Math.hypot(q.x - p.x, q.y - p.y);
  }
  var area = Math.abs(faceArea(face));
  var hydraulic = peri > 0 ? (2 * area) / peri : 0;
  return {
    area: area,
    width: maxX - minX,
    height: maxY - minY,
    hydraulic: hydraulic
  };
}

function interiorFaces(faces) {
  if (!faces.length) return [];
  var ranked = faces.map(function (face) {
    return { face: face, area: faceArea(face) };
  });
  ranked.sort(function (a, b) { return Math.abs(b.area) - Math.abs(a.area); });
  var outer = ranked[0];
  return ranked.slice(1).filter(function (entry) {
    return entry.area * outer.area < 0 || Math.abs(entry.area) < Math.abs(outer.area) * 0.98;
  }).map(function (entry) {
    return entry.area < 0 ? entry.face.slice().reverse() : entry.face;
  }).filter(function (face) {
    var span = faceSpan(face);
    return span.area >= 8;
  });
}

function regionsAreDrawable(faces) {
  if (faces.length < 6) return false;
  for (var i = 0; i < faces.length; i++) {
    var span = faceSpan(faces[i]);
    if (span.area < MIN_AREA) return false;
    if (span.hydraulic < MIN_SPAN * 0.45) return false;
    if (Math.min(span.width, span.height) < MIN_SPAN * 0.7) return false;
  }
  return true;
}

function chooseParams() {
  var rings = [48, 60, 72, 84, 96];
  var discs = [16, 18, 20, 24, 30, 32, 36];
  for (var attempt = 0; attempt < 40; attempt++) {
    var R = pick(rings);
    var r = pick(discs);
    if (r >= R * 0.58) continue;
    var g = gcd(R, r);
    var lobes = R / g;
    if (lobes < 6 || lobes > 12) continue;
    var invert = Math.random() < 0.28;
    var ratio = 0.72 + Math.random() * 0.2;
    var d = r * ratio;
    return { R: R, r: r, d: d, invert: invert, lobes: lobes };
  }
  return { R: 72, r: 30, d: 23.4, invert: false, lobes: 12 };
}

function extractFaces(params, nested) {
  var curves = [fitPoints(sampleCurve(params.R, params.r, params.d, params.invert), 348)];
  if (nested) {
    var innerD = params.d * 0.7;
    curves.push(fitPoints(sampleCurve(params.R, params.r, innerD, params.invert), 348));
  }
  var graph = buildGraph(curves);
  return interiorFaces(walkFaces(graph));
}

function addFace(face) {
  var path = new paper.Path({
    segments: face.map(function (p) { return [p.x, p.y]; }),
    closed: true
  });
  path.reduce(0.8);
  if (path.segments.length < 3) {
    path.remove();
    return;
  }
  sty(path);
}

export function genSpirograph() {
  var cx = SZ / 2;
  var cy = SZ / 2;
  sty(new paper.Path.Rectangle([0, 0], [SZ, SZ]));
  sty(new paper.Path.Circle([cx, cy], 378));

  var faces = [];
  var params = null;
  for (var attempt = 0; attempt < 24; attempt++) {
    params = chooseParams();
    faces = extractFaces(params, false);
    if (!regionsAreDrawable(faces)) continue;
    var nested = extractFaces(params, true);
    if (regionsAreDrawable(nested) && (faces.length < 24 || Math.random() < 0.7)) {
      faces = nested;
    }
    break;
  }

  if (!regionsAreDrawable(faces)) {
    params = { R: 72, r: 30, d: 23.4, invert: false, lobes: 12 };
    faces = extractFaces(params, false);
  }

  faces.sort(function (a, b) { return faceSpan(b).area - faceSpan(a).area; });
  faces.forEach(addFace);

  var ringN = params && params.lobes ? Math.max(12, params.lobes * 2) : 16;
  for (var i = 0; i < ringN; i++) {
    ringSegment(cx, cy, 352, 376, i * 360 / ringN, (i + 1) * 360 / ringN);
  }
  sty(new paper.Path.Circle([cx, cy], 22));
  sty(new paper.Path.Circle([cx, cy], 10));
}
