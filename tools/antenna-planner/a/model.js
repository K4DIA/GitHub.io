// Antenna modelling for the planner: wire geometry, a NEC-2 deck for the
// station's nec2c, reading its results back, the feed line to the radio,
// the charts that show them, and the exports.
// Classic script so the planner stays one offline page. Hangs off window.AntennaModel.
(function () {
'use strict';

const FT = 0.3048;
const C_MHZ_M = 299.792458;

/* ---------- complex helpers ---------- */
const cx = (re, im = 0) => ({ re, im });
const cadd = (a, b) => cx(a.re + b.re, a.im + b.im);
const csub = (a, b) => cx(a.re - b.re, a.im - b.im);
const cmul = (a, b) => cx(a.re * b.re - a.im * b.im, a.re * b.im + a.im * b.re);
const cdiv = (a, b) => {
  const d = b.re * b.re + b.im * b.im || 1e-18;
  return cx((a.re * b.re + a.im * b.im) / d, (a.im * b.re - a.re * b.im) / d);
};
const cabs = (a) => Math.hypot(a.re, a.im);
const cexpj = (t) => cx(Math.cos(t), Math.sin(t));

function gammaOf(z, z0 = 50) { return cdiv(csub(z, cx(z0)), cadd(z, cx(z0))); }
function zOf(g, z0 = 50) { return cmul(cx(z0), cdiv(cadd(cx(1), g), csub(cx(1), g))); }
function swrOf(g) {
  const m = Math.min(cabs(g), 0.999999);
  return (1 + m) / (1 - m);
}

/* Starting value for a loading coil a short way out from the feed of a
   shortened dipole: the coil cancels the reactance of the short whip
   beyond it (transmission-line approximation, average Z0). The model run
   then trims it to the published resonance. Lengths in feet. */
function estimateCoilUh(fMhz, armFt, whipFt) {
  const beta = (2 * Math.PI * fMhz) / 983.571;
  const side = (armFt + whipFt) * 0.3048;
  const z0 = 60 * (Math.log((2 * side) / 0.006) - 1);
  const x = z0 * (1 / Math.tan(beta * whipFt) - Math.tan(beta * armFt));
  return Math.max(0.1, x / (2 * Math.PI * fMhz));
}

/* ---------- geometry ---------- */

/* The antenna as straight wires in feet. x east and y north of the feedpoint,
   z above ground. One wire carries the source. */
function antennaWires(E, plan, result) {
  const f = plan.frequency_mhz;
  const lam = 983.571 / f;                       // wavelength in feet
  const seg = lam / 40;
  const hF = plan.feedpoint_height_ft;
  const hE = plan.endpoint_height_ft;
  const type = plan.antenna_type;
  const T = E.ANTENNA_TYPES;
  const ea = (result.element_azimuth_deg * Math.PI) / 180;
  const ue = [Math.sin(ea), Math.cos(ea)];       // along the wire
  const beamHeading = (plan.wire_azimuth_deg * Math.PI) / 180;
  const fw = E.isBeam(type) ? [Math.sin(beamHeading), Math.cos(beamHeading)] : [Math.cos(ea), -Math.sin(ea)];
  const P = (u, w, z) => ({ x: u * ue[0] + w * fw[0], y: u * ue[1] + w * fw[1], z });
  const wires = [];
  let source = null;   // { wire, end: 'start' | 'mid' }
  const add = (a, b, role, src) => {
    wires.push({ a, b, role });
    if (src) source = { wire: wires.length - 1, end: src };
  };
  const g = Math.min(seg, lam / 60);

  // Two legs hung from a centre (or off-centre) feed, ends at hEnd.
  const legs = (la, lb, hEnd, w = 0, role = 'driven') => {
    const drop = Math.max(0, hF - hEnd);
    const ha = Math.sqrt(Math.max(0, (la - g / 2) ** 2 - drop * drop));
    const hb = Math.sqrt(Math.max(0, (lb - g / 2) ** 2 - drop * drop));
    add(P(-g / 2, w, hF), P(g / 2, w, hF), 'feed', 'mid');
    add(P(g / 2, w, hF), P(g / 2 + ha, w, hEnd), role);
    add(P(-g / 2, w, hF), P(-g / 2 - hb, w, hEnd), role);
  };
  const element = (len, w, role) => add(P(-len / 2, w, hF), P(len / 2, w, hF), role);

  const dk = result.wire_factor || 1;
  const loads = [];
  const lr = result.loaded_row;
  if (type === T.DIPOLE && lr) {
    // Buddipole: arms, a loading coil on each, then the whips.
    const pr = E.PRESETS[plan.preset];
    const arm = lr.coils ? pr.loaded.arm_in / 12 : 0;
    const cl = lr.coils ? pr.loaded.coil_ft : 0;
    add(P(-g / 2, 0, hF), P(g / 2, 0, hF), 'feed', 'mid');
    for (const [sgn, whip] of [[1, lr.wl / 12], [-1, lr.wr / 12]]) {
      let x = sgn * g / 2;
      if (arm > 0) { add(P(x, 0, hF), P(x + sgn * arm, 0, hF), 'driven'); x += sgn * arm; }
      if (cl > 0) {
        add(P(x, 0, hF), P(x + sgn * cl, 0, hF), 'coil');
        loads.push({ wire: wires.length - 1, uH: plan.coil_uH || estimateCoilUh(lr.fc, arm, whip) });
        x += sgn * cl;
      }
      add(P(x, 0, hF), P(x + sgn * whip, 0, hF), 'driven');
    }
  } else if (type === T.DIPOLE || type === T.LINKED) {
    legs(result.leg_a_ft, result.leg_b_ft, type === T.DIPOLE ? hF : hE);
  } else if (type === T.INVERTED_V || type === T.OCF || type === T.DOUBLET) {
    legs(result.leg_a_ft, result.leg_b_ft, hE);
  } else if (type === T.EFHW) {
    const run = result.horizontal_leg_ft;
    const pr = plan.preset && E.PRESETS ? E.PRESETS[plan.preset] : null;
    const cp = pr && pr.type === type && pr.counterpoise_ft ? pr.counterpoise_ft : 0.05 * lam;
    add(P(0, 0, hF), P(-g, 0, hF), 'feed', 'mid');
    add(P(-g, 0, hF), P(-g - cp, 0, hF), 'counterpoise');
    add(P(0, 0, hF), P(run, 0, hE), 'driven');
  } else if (type === T.VERTICAL) {
    const L = result.total_wire_length_ft;
    const fold = Math.min(result.vertical_fold_ft || 0, L / 3);
    const bc = result.base_coil;
    if (hF < 1 && bc) {
      add(P(0, 0, 0), P(0, 0, bc.coil_ft), 'coil', 'start');
      loads.push({ wire: wires.length - 1, uH: plan.coil_uH || estimateCoilUh(f, 0, L) });
      add(P(0, 0, bc.coil_ft), P(0, 0, bc.coil_ft + L), 'driven');
    } else if (hF < 1 && fold > 0) {
      // Up the pole, then back down the fold, a few inches off the first run.
      add(P(0, 0, 0), P(0, 0, L - fold), 'driven', 'start');
      add(P(0, 0, L - fold), P(0.25, 0, L - fold), 'driven');
      add(P(0.25, 0, L - fold), P(0.25, 0, L - 2 * fold), 'driven');
    } else if (hF < 1) {
      add(P(0, 0, 0), P(0, 0, L), 'driven', 'start');
    } else {
      add(P(0, 0, hF), P(0, 0, hF + L), 'driven', 'start');
      const n = Math.max(1, Math.min(result.radial_count || 4, 8));
      for (let i = 0; i < n; i += 1) {
        const t = (2 * Math.PI * i) / n;
        add(P(0, 0, hF), P(Math.cos(t) * result.radial_length_ft, Math.sin(t) * result.radial_length_ft, hF), 'radial');
      }
    }
  } else if (type === T.VERTICAL_DIPOLE) {
    const L = result.total_wire_length_ft;
    const bottom = Math.max(0.5, hF - L / 2);
    const c = bottom + L / 2;
    add(P(0, 0, c - g / 2), P(0, 0, c + g / 2), 'feed', 'mid');
    add(P(0, 0, c + g / 2), P(0, 0, bottom + L), 'driven');
    add(P(0, 0, c - g / 2), P(0, 0, bottom), 'driven');
  } else if (type === T.MOXON) {
    // Cebik's Moxon dimensions for this conductor, in wavelengths.
    const d = Math.log10(Math.max(1e-6, Math.min(1e-2, (E.wireDiameterM(plan) / FT) / lam)));
    const A = (-0.0008571428571 * d * d - 0.009571428571 * d + 0.3398571429) * lam;
    const B = (-0.002142857143 * d * d - 0.02035714286 * d + 0.008285714286) * lam;
    const C = (0.001809523381 * d * d + 0.01780952381 * d + 0.05164285714) * lam;
    const D = (0.001 * d + 0.07178571429) * lam;
    const depth = B + C + D;
    add(P(-g / 2, 0, hF), P(g / 2, 0, hF), 'feed', 'mid');
    add(P(g / 2, 0, hF), P(A / 2, 0, hF), 'driven');
    add(P(-g / 2, 0, hF), P(-A / 2, 0, hF), 'driven');
    add(P(A / 2, 0, hF), P(A / 2, -B, hF), 'driven');
    add(P(-A / 2, 0, hF), P(-A / 2, -B, hF), 'driven');
    add(P(-A / 2, -depth, hF), P(A / 2, -depth, hF), 'reflector');
    add(P(A / 2, -depth, hF), P(A / 2, -depth + D, hF), 'reflector');
    add(P(-A / 2, -depth, hF), P(-A / 2, -depth + D, hF), 'reflector');
  } else if (E.isBeam(type)) {
    const layouts = {
      [T.YAGI_2]: [[-0.15, 0.505, 'reflector']],
      [T.YAGI_3]: [[-0.15, 0.505, 'reflector'], [0.15, 0.445, 'director']],
      [T.YAGI_4]: [[-0.15, 0.505, 'reflector'], [0.10, 0.445, 'director'], [0.27, 0.438, 'director']],
    };
    const driven = 0.470 * lam * dk;
    legs(driven / 2, driven / 2, hF);
    for (const [pos, len, role] of layouts[type] || []) element(len * lam * dk, pos * lam, role);
  } else if (type === T.DELTA && result.shape && result.shape.inverted) {
    // apex down at the hub, fed there; the two sides meet a flat top wire
    const s = result.shape;
    const hub = Math.max(0.5, s.base);
    add(P(-g / 2, 0, hub), P(g / 2, 0, hub), 'feed', 'mid');
    add(P(g / 2, 0, hub), P(s.width / 2, 0, s.top), 'driven');
    add(P(s.width / 2, 0, s.top), P(-s.width / 2, 0, s.top), 'driven');
    add(P(-s.width / 2, 0, s.top), P(-g / 2, 0, hub), 'driven');
  } else if (type === T.DELTA) {
    const s = result.shape;
    const base = Math.max(0.5, s.base);
    add(P(-g / 2, 0, base), P(g / 2, 0, base), 'feed', 'mid');
    add(P(g / 2, 0, base), P(s.width / 2, 0, base), 'driven');
    add(P(s.width / 2, 0, base), P(0, 0, s.top), 'driven');
    add(P(0, 0, s.top), P(-s.width / 2, 0, base), 'driven');
    add(P(-s.width / 2, 0, base), P(-g / 2, 0, base), 'driven');
  } else if (type === T.HLOOP) {
    const h = result.shape.width / 2;
    add(P(-g / 2, -h, hF), P(g / 2, -h, hF), 'feed', 'mid');
    add(P(g / 2, -h, hF), P(h, -h, hF), 'driven');
    add(P(h, -h, hF), P(h, h, hF), 'driven');
    add(P(h, h, hF), P(-h, h, hF), 'driven');
    add(P(-h, h, hF), P(-h, -h, hF), 'driven');
    add(P(-h, -h, hF), P(-g / 2, -h, hF), 'driven');
  } else if (type === T.HALF_SQUARE) {
    const s = result.shape;
    const base = Math.max(0.5, s.base);
    // fed at a top corner: the source sits on the top of one vertical
    add(P(-s.width / 2, 0, hF), P(-s.width / 2, 0, base), 'driven', 'start');
    add(P(-s.width / 2, 0, hF), P(s.width / 2, 0, hF), 'driven');
    add(P(s.width / 2, 0, hF), P(s.width / 2, 0, base), 'driven');
  } else if (type === T.HENTENNA) {
    const s = result.shape;
    const base = Math.max(0.5, s.base);
    const bar = Math.min(s.top - 0.5, base + s.bar_ft);
    const h = s.width / 2;
    add(P(-g / 2, 0, bar), P(g / 2, 0, bar), 'feed', 'mid');
    add(P(g / 2, 0, bar), P(h, 0, bar), 'driven');
    add(P(-g / 2, 0, bar), P(-h, 0, bar), 'driven');
    add(P(-h, 0, base), P(-h, 0, bar), 'driven');
    add(P(-h, 0, bar), P(-h, 0, s.top), 'driven');
    add(P(h, 0, base), P(h, 0, bar), 'driven');
    add(P(h, 0, bar), P(h, 0, s.top), 'driven');
    add(P(-h, 0, s.top), P(h, 0, s.top), 'driven');
    add(P(-h, 0, base), P(h, 0, base), 'driven');
  } else {
    legs(result.leg_a_ft, result.leg_b_ft, hF);
  }
  for (const wire of wires) {
    wire.length_ft = Math.hypot(wire.b.x - wire.a.x, wire.b.y - wire.a.y, wire.b.z - wire.a.z);
    wire.segments = wire.role === 'feed' || wire.role === 'coil' ? 1 : Math.max(1, Math.round(wire.length_ft / seg));
  }
  // Keep the run quick on a small board.
  const total = wires.reduce((sum, wire) => sum + wire.segments, 0);
  if (total > 500) {
    const scale = 500 / total;
    for (const wire of wires) if (wire.role !== 'feed' && wire.role !== 'coil') wire.segments = Math.max(1, Math.round(wire.segments * scale));
  }
  return { wires, loads, source: source || { wire: 0, end: 'mid' }, groundMounted: type === T.VERTICAL && hF < 1 };
}

/* ---------- NEC-2 deck ---------- */

function sweepPlan(f0) {
  const points = 41;
  const start = f0 * 0.92;
  const step = (f0 * 0.16) / (points - 1);
  return { points, start, step };
}

function necDeck(E, plan, result) {
  const geo = antennaWires(E, plan, result);
  const radius = E.wireDiameterM(plan) / 2;
  const ground = E.groundFor(plan);
  const sigma = E.WIRE_MATERIALS[plan.wire_material] || E.WIRE_MATERIALS.Copper;
  const lPerM = E.insulationInductancePerM(plan);
  const f0 = plan.frequency_mhz;
  const m = (v) => (v * FT).toFixed(4);
  const lines = [
    `CM K4DIA antenna planner: ${plan.antenna_type} at ${f0.toFixed(3)} MHz`,
    `CM wire ${plan.wire_gauge || '14 AWG'} ${plan.wire_material || 'Copper'}, ${plan.insulation || 'Bare'}; ground ${plan.ground_type || 'Average soil'}`,
    'CM metres, feedpoint at x=0 y=0, x east, y north, z up',
    'CE',
  ];
  geo.wires.forEach((wire, i) => {
    lines.push(`GW ${i + 1} ${wire.segments} ${m(wire.a.x)} ${m(wire.a.y)} ${m(wire.a.z)} ${m(wire.b.x)} ${m(wire.b.y)} ${m(wire.b.z)} ${radius.toExponential(4)}`);
  });
  const hasGround = !ground.free;
  lines.push(`GE ${hasGround ? 1 : 0}`);
  lines.push(`LD 5 0 0 0 ${sigma.toExponential(3)}`);
  if (lPerM > 0) lines.push(`LD 2 0 0 0 0 ${lPerM.toExponential(4)} 0`);
  for (const ld of geo.loads || []) lines.push(`LD 0 ${ld.wire + 1} 1 1 ${(2 * Math.PI * f0 * ld.uH / 200).toFixed(4)} ${(ld.uH * 1e-6).toExponential(4)} 0`);
  if (ground.perfect) lines.push('GN 1');
  else if (!ground.free) {
    if (geo.groundMounted) {
      const n = Math.max(2, Math.min(120, Math.round(plan.radial_count || 16)));
      lines.push(`GN 0 ${n} 0 0 ${ground.er} ${ground.sigma} ${m(result.radial_length_ft)} 0.001`);
    } else {
      lines.push(`GN 2 0 0 0 ${ground.er} ${ground.sigma}`);
    }
  }
  const src = geo.source;
  const srcWire = geo.wires[src.wire];
  const srcSeg = src.end === 'start' ? 1 : Math.ceil(srcWire.segments / 2);
  lines.push(`EX 0 ${src.wire + 1} ${srcSeg} 0 1 0`);
  const sw = sweepPlan(f0);
  lines.push('PT -1 0 0 0');
  lines.push(`FR 0 ${sw.points} 0 0 ${sw.start.toFixed(5)} ${sw.step.toFixed(6)}`);
  lines.push('XQ');
  lines.push('PT 0 0 0 0');
  lines.push(`FR 0 1 0 0 ${f0.toFixed(5)} 0`);
  if (hasGround) lines.push('RP 0 19 73 1000 0 0 5 5');
  else lines.push('RP 0 37 73 1000 0 0 5 5');
  lines.push('EN');
  return { text: `${lines.join('\n')}\n`, geo, hasGround };
}

/* ---------- reading nec2c output ---------- */

function parseNec(text) {
  const lines = text.split(/\r?\n/);
  const rows = [];
  let freq = null;
  let currents = [];
  const pattern = [];
  let efficiency = null;
  const num = (t) => Number(String(t).replace(/D/i, 'E'));
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const fm = line.match(/FREQUENCY\s*[:=]\s*([-\d.E+]+)\s*MHZ/i);
    if (fm) { freq = num(fm[1]); continue; }
    if (line.includes('ANTENNA INPUT PARAMETERS')) {
      for (let j = i + 1; j < Math.min(i + 8, lines.length); j += 1) {
        const parts = lines[j].trim().split(/\s+/);
        if (parts.length >= 10 && /^\d+$/.test(parts[0]) && /^\d+$/.test(parts[1])) {
          rows.push({ frequency_mhz: freq, r: num(parts[6]), x: num(parts[7]) });
          break;
        }
      }
      continue;
    }
    if (line.includes('CURRENTS AND LOCATION')) {
      currents = [];
      const lam = freq ? C_MHZ_M / freq : 1;
      for (let j = i + 1; j < lines.length; j += 1) {
        const parts = lines[j].trim().split(/\s+/);
        if (parts.length >= 10 && /^\d+$/.test(parts[0])) {
          currents.push({
            seg: Number(parts[0]), tag: Number(parts[1]),
            x: num(parts[2]) * lam, y: num(parts[3]) * lam, z: num(parts[4]) * lam,
            mag: num(parts[8]), phase: num(parts[9]),
          });
        } else if (currents.length && !parts[0]) break;
      }
      continue;
    }
    if (line.includes('RADIATION PATTERNS')) {
      for (let j = i + 1; j < lines.length; j += 1) {
        const parts = lines[j].trim().split(/\s+/);
        if (parts.length >= 5 && /^-?\d+\.\d+$/.test(parts[0]) && /^-?\d+\.\d+$/.test(parts[1])) {
          pattern.push({ theta: num(parts[0]), phi: num(parts[1]), v: num(parts[2]), h: num(parts[3]), total: num(parts[4]) });
        } else if (pattern.length && !parts[0]) break;
      }
      continue;
    }
    const em = line.match(/EFFICIENCY\s*=\s*([-\d.]+)/);
    if (em) efficiency = Number(em[1]);
  }
  if (!rows.length) throw new Error('The NEC output had no feedpoint results.');
  const at = rows[rows.length - 1];
  const sweep = rows.slice(0, -1).filter((row) => Number.isFinite(row.frequency_mhz));
  return { sweep: sweep.length ? sweep : [at], at, currents, pattern, efficiency };
}

/* ---------- the feed line to the radio ---------- */

/* Impedance at the radio end of the coax for a load z at the antenna, after
   a matching transformer of the given impedance ratio. */
function throughLine(E, plan, result, frequencyMhz, zAntenna) {
  const ratio = result.match_ratio || 1;
  const z = cx(zAntenna.re / ratio, zAntenna.im / ratio);
  const g = gammaOf(z);
  const lengthFt = result.required_coax_length_ft;
  const lossDb = E.matchedLossDb(plan.cable_name, frequencyMhz, lengthFt);
  const vf = E.CABLE_VELOCITY[plan.cable_name] || 0.66;
  const theta = (2 * Math.PI * lengthFt * FT) / ((C_MHZ_M / frequencyMhz) * vf);
  const atten = 10 ** (-lossDb / 10);                // round trip in power is atten^2; |gamma| scales by atten
  const gIn = cmul(cmul(g, cx(atten)), cexpj(-2 * theta));
  return { zFeed: z, gFeed: g, swrFeed: swrOf(g), zRadio: zOf(gIn), gRadio: gIn, swrRadio: swrOf(gIn) };
}

function analyse(E, plan, result, parsed) {
  const rows = parsed.sweep.map((row) => {
    const t = throughLine(E, plan, result, row.frequency_mhz, cx(row.r, row.x));
    return { ...row, ...t };
  });
  const atLine = throughLine(E, plan, result, plan.frequency_mhz, cx(parsed.at.r, parsed.at.x));
  // resonance: X crossing zero nearest the planned frequency
  let resonance = null;
  for (let i = 1; i < rows.length; i += 1) {
    const a = rows[i - 1];
    const b = rows[i];
    if ((a.x <= 0 && b.x >= 0) || (a.x >= 0 && b.x <= 0)) {
      const t = a.x === b.x ? 0 : a.x / (a.x - b.x);
      const fr = a.frequency_mhz + t * (b.frequency_mhz - a.frequency_mhz);
      if (!resonance || Math.abs(fr - plan.frequency_mhz) < Math.abs(resonance - plan.frequency_mhz)) resonance = fr;
    }
  }
  // 2:1 bandwidth at the feedpoint (after the match), around the best point
  let best = 0;
  rows.forEach((row, i) => { if (row.swrFeed < rows[best].swrFeed) best = i; });
  let bandwidth = null;
  if (rows.length && rows[best].swrFeed <= 2) {
    let lo = best;
    let hi = best;
    while (lo > 0 && rows[lo - 1].swrFeed <= 2) lo -= 1;
    while (hi < rows.length - 1 && rows[hi + 1].swrFeed <= 2) hi += 1;
    const edge = lo === 0 || hi === rows.length - 1;
    bandwidth = { low: rows[lo].frequency_mhz, high: rows[hi].frequency_mhz, width: rows[hi].frequency_mhz - rows[lo].frequency_mhz, open: edge };
  }
  // pattern
  let peak = null;
  for (const p of parsed.pattern) if (p.total > -900 && (!peak || p.total > peak.total)) peak = p;
  const bearingOf = (phi) => ((90 - phi) % 360 + 360) % 360;
  let frontToBack = null;
  if (peak && E.isBeam(plan.antenna_type)) {
    const backPhi = (peak.phi + 180) % 360;
    const back = parsed.pattern.find((p) => Math.abs(p.theta - peak.theta) < 0.01 && Math.abs(p.phi - backPhi) < 0.01);
    if (back) frontToBack = peak.total - back.total;
  }
  return {
    rows,
    at: { ...parsed.at, ...atLine },
    resonance,
    bandwidth,
    peak: peak ? { gain_dbi: peak.total, elevation_deg: 90 - peak.theta, bearing_deg: bearingOf(peak.phi) } : null,
    frontToBack,
    efficiency: parsed.efficiency,
    pattern: parsed.pattern,
    currents: parsed.currents,
  };
}

/* ---------- measured sweeps ---------- */

function measuredRows(E, plan, result, network) {
  return network.filter((p) => Number.isFinite(p.s11_re)).map((p) => {
    const g = cx(p.s11_re, p.s11_im);
    const z = zOf(g);
    // The sweep is taken at the antenna's own connector, so scale back up through the match.
    const ratio = result.match_ratio || 1;
    const zAnt = cx(z.re * ratio, z.im * ratio);
    return { frequency_mhz: p.frequency_mhz, r: zAnt.re, x: zAnt.im, ...throughLine(E, plan, result, p.frequency_mhz, zAnt) };
  });
}

/* ---------- drawing ---------- */

function frame(ctx, w, h, C) {
  ctx.fillStyle = C.bg; ctx.fillRect(0, 0, w, h);
}

function label(ctx, C, text, x, y, color, align = 'left', size = 11) {
  ctx.font = `${size}px "Source Serif 4", serif`;
  ctx.textAlign = align;
  ctx.fillStyle = color || C.soft;
  ctx.fillText(text, x, y);
  ctx.textAlign = 'left';
}

function drawSwr(ctx, w, h, C, rows, f0, measured) {
  frame(ctx, w, h, C);
  const all = [...rows, ...(measured || [])];
  if (!all.length) { label(ctx, C, 'Run the model to see the SWR curve.', 16, h / 2); return; }
  const fmin = Math.min(...all.map((r) => r.frequency_mhz));
  const fmax = Math.max(...all.map((r) => r.frequency_mhz));
  const L = 40; const R = 14; const Tp = 14; const B = 30;
  const X = (f) => L + ((f - fmin) / Math.max(fmax - fmin, 1e-9)) * (w - L - R);
  const top = 5;
  const Y = (s) => Tp + ((top - Math.min(top, Math.max(1, s))) / (top - 1)) * (h - Tp - B);
  ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
  for (const s of [1, 1.5, 2, 3, 4, 5]) {
    ctx.beginPath(); ctx.moveTo(L, Y(s)); ctx.lineTo(w - R, Y(s)); ctx.stroke();
    label(ctx, C, `${s}`, L - 6, Y(s) + 4, C.mute, 'right', 10);
  }
  for (let i = 0; i <= 4; i += 1) {
    const f = fmin + ((fmax - fmin) * i) / 4;
    label(ctx, C, f.toFixed(3), X(f), h - 12, C.mute, i === 0 ? 'left' : i === 4 ? 'right' : 'center', 10);
  }
  ctx.strokeStyle = C.accent2; ctx.setLineDash([4, 4]);
  ctx.beginPath(); ctx.moveTo(X(f0), Tp); ctx.lineTo(X(f0), h - B); ctx.stroke(); ctx.setLineDash([]);
  const line = (list, key, color, width) => {
    if (!list.length) return;
    ctx.strokeStyle = color; ctx.lineWidth = width;
    ctx.beginPath();
    list.forEach((r, i) => { const px = X(r.frequency_mhz); const py = Y(r[key]); if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
    ctx.stroke();
  };
  line(rows, 'swrFeed', C.ink, 2 * (C.weight || 1));
  line(rows, 'swrRadio', C.accent, 2 * (C.weight || 1));
  line(measured || [], 'swrFeed', C.warn || C.accent2, 2 * (C.weight || 1));
  label(ctx, C, 'antenna', L + 4, Tp + 10, C.ink);
  label(ctx, C, 'radio end', L + 64, Tp + 10, C.accent);
  if (measured && measured.length) label(ctx, C, 'measured', L + 134, Tp + 10, C.warn || C.accent2);
  label(ctx, C, 'MHz', 4, h - 12, C.mute, 'left', 10);
}

function drawSmith(ctx, w, h, C, sets, f0) {
  frame(ctx, w, h, C);
  const r = Math.min(w, h) / 2 - 16;
  const ox = w / 2; const oy = h / 2;
  ctx.save();
  ctx.beginPath(); ctx.arc(ox, oy, r, 0, Math.PI * 2); ctx.clip();
  ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
  for (const rr of [0, 0.2, 0.5, 1, 2, 5]) {        // resistance circles
    const cxp = ox + (rr / (1 + rr)) * r; const rad = r / (1 + rr);
    ctx.beginPath(); ctx.arc(cxp, oy, rad, 0, Math.PI * 2); ctx.stroke();
  }
  for (const xx of [0.2, 0.5, 1, 2, 5]) {           // reactance arcs
    for (const sgn of [1, -1]) {
      const rad = r / xx;
      ctx.beginPath(); ctx.arc(ox + r, oy - sgn * rad, rad, 0, Math.PI * 2); ctx.stroke();
    }
  }
  ctx.beginPath(); ctx.moveTo(ox - r, oy); ctx.lineTo(ox + r, oy); ctx.stroke();
  // 2:1 circle
  ctx.strokeStyle = C.good || C.accent; ctx.setLineDash([3, 3]);
  ctx.beginPath(); ctx.arc(ox, oy, r / 3, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
  ctx.restore();
  ctx.strokeStyle = C.mute; ctx.beginPath(); ctx.arc(ox, oy, r, 0, Math.PI * 2); ctx.stroke();
  let has = false;
  for (const set of sets) {
    if (!set.points.length) continue;
    has = true;
    ctx.strokeStyle = set.color; ctx.lineWidth = 2 * (C.weight || 1);
    ctx.beginPath();
    set.points.forEach((p, i) => {
      const px = ox + p.g.re * r; const py = oy - p.g.im * r;
      if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    });
    ctx.stroke();
    const near = set.points.reduce((a, b) => (Math.abs(b.f - f0) < Math.abs(a.f - f0) ? b : a));
    ctx.fillStyle = set.color;
    ctx.beginPath(); ctx.arc(ox + near.g.re * r, oy - near.g.im * r, 4, 0, Math.PI * 2); ctx.fill();
  }
  sets.forEach((set, i) => label(ctx, C, set.label, 8, 14 + i * 14, set.color));
  label(ctx, C, '50 Ω · dashed circle is 2:1', w - 8, h - 6, C.mute, 'right', 10);
  if (!has) label(ctx, C, 'Run the model or import a Touchstone sweep.', ox, oy + 4, C.soft, 'center');
}

/* Look-up for a pattern sample in dBi; elevation 0..90 above the horizon, bearing compass. */
function patternLookup(pattern) {
  const map = new Map();
  for (const p of pattern) map.set(`${Math.round(p.theta)}:${Math.round(p.phi) % 360}`, p.total);
  return (elevation, bearing) => {
    const theta = Math.round((90 - elevation) / 5) * 5;
    const phi = (((Math.round((90 - bearing) / 5) * 5) % 360) + 360) % 360;
    const v = map.get(`${theta}:${phi}`);
    return v === undefined ? -999 : v;
  };
}

function heat(C, t) {
  // cool to hot through the theme's accent colours
  const a = [60, 110, 200]; const b = [230, 180, 40]; const c = [220, 50, 60];
  const mix = (p, q, u) => p.map((v, i) => Math.round(v + (q[i] - v) * u));
  const col = t < 0.5 ? mix(a, b, t * 2) : mix(b, c, (t - 0.5) * 2);
  return `rgb(${col[0]},${col[1]},${col[2]})`;
}

function draw3D(ctx, w, h, C, model, view) {
  frame(ctx, w, h, C);
  if (!model) { label(ctx, C, 'Run the model to see the antenna and its pattern in 3D.', w / 2, h / 2, C.soft, 'center'); return; }
  const { wires, currents, pattern, hasGround } = model;
  const yaw = view.yaw; const pitch = view.pitch;
  const span = Math.max(10, ...wires.map((wr) => Math.max(Math.abs(wr.a.x), Math.abs(wr.b.x), Math.abs(wr.a.y), Math.abs(wr.b.y), wr.a.z, wr.b.z)));
  const zsAll = wires.flatMap((wr) => [wr.a.z, wr.b.z]);
  const zTop = (Math.min(...zsAll) + Math.max(...zsAll)) / 2 + span * 0.9;
  const scale = Math.min((w * 0.4) / (span * 1.2), (h * 0.42) / Math.max(zTop / 2, span * 0.6));
  const cyw = Math.cos(yaw); const syw = Math.sin(yaw);
  const cp = Math.cos(pitch); const sp = Math.sin(pitch);
  const zs = wires.flatMap((wr) => [wr.a.z, wr.b.z]);
  const zCentre = (Math.min(...zs) + Math.max(...zs)) / 2;
  const zMid = zTop / 2;
  const project = (x, y, z) => {
    const x1 = x * cyw - y * syw;
    const y1 = x * syw + y * cyw;
    const z1 = z - zMid;
    const y2 = y1 * cp - z1 * sp;
    const z2 = y1 * sp + z1 * cp;
    return [w / 2 + x1 * scale, h / 2 - z2 * scale, y2];
  };
  // ground grid
  if (hasGround) {
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
    const g = span * 1.2; const step = g / 4;
    for (let v = -g; v <= g + 1e-6; v += step) {
      let a = project(v, -g, 0); let b = project(v, g, 0);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      a = project(-g, v, 0); b = project(g, v, 0);
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
    }
    const n = project(0, g * 1.08, 0);
    label(ctx, C, 'N', n[0], n[1], C.accent2, 'center', 12);
  }
  // pattern mesh, radius on a 30 dB scale
  if (pattern && pattern.length) {
    const peak = Math.max(...pattern.map((p) => p.total));
    const look = patternLookup(pattern);
    const rOf = (db) => Math.max(0, (db - (peak - 30)) / 30) * span * 0.9;
    const pt = (el, br) => {
      const rr = rOf(look(el, br));
      const e = (el * Math.PI) / 180; const b = (br * Math.PI) / 180;
      return project(rr * Math.cos(e) * Math.sin(b), rr * Math.cos(e) * Math.cos(b), zCentre + rr * Math.sin(e));
    };
    const maxEl = hasGround ? 90 : 90;
    const minEl = hasGround ? 0 : -90;
    ctx.lineWidth = 1;
    ctx.globalAlpha = 0.45;
    for (let el = minEl; el <= maxEl; el += 10) {
      ctx.strokeStyle = C.mute; ctx.beginPath();
      for (let br = 0; br <= 360; br += 10) {
        const p = pt(el, br);
        if (br) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]);
      }
      ctx.stroke();
    }
    for (let br = 0; br < 360; br += 15) {
      ctx.strokeStyle = C.mute; ctx.beginPath();
      for (let el = minEl; el <= maxEl; el += 5) {
        const p = pt(el, br);
        if (el > minEl) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    // slices
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = C.accent; ctx.beginPath();
    for (let br = 0; br <= 360; br += 5) { const p = pt(view.sliceEl, br); if (br) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]); }
    ctx.stroke();
    ctx.strokeStyle = C.accent2; ctx.beginPath();
    for (let el = minEl; el <= 180 - minEl; el += 5) {
      const e = el <= 90 ? el : 180 - el;
      const b = el <= 90 ? view.sliceAz : view.sliceAz + 180;
      const p = pt(e, b);
      if (el > minEl) ctx.lineTo(p[0], p[1]); else ctx.moveTo(p[0], p[1]);
    }
    ctx.stroke();
  }
  // wires coloured by current
  const maxI = Math.max(1e-12, ...(currents || []).map((c) => c.mag));
  const byTag = new Map();
  for (const c of currents || []) { if (!byTag.has(c.tag)) byTag.set(c.tag, []); byTag.get(c.tag).push(c); }
  wires.forEach((wire, i) => {
    const segs = byTag.get(i + 1);
    const a = project(wire.a.x, wire.a.y, wire.a.z);
    const b = project(wire.b.x, wire.b.y, wire.b.z);
    if (!segs || !segs.length) {
      ctx.strokeStyle = C.ink; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      return;
    }
    const n = segs.length;
    segs.forEach((sgm, k) => {
      const t0 = k / n; const t1 = (k + 1) / n;
      ctx.strokeStyle = heat(C, sgm.mag / maxI); ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0);
      ctx.lineTo(a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1);
      ctx.stroke();
    });
  });
  label(ctx, C, 'Drag to turn · wire colour is current, blue low to red high', 8, h - 8, C.mute, 'left', 10);
}

function drawPolar(ctx, w, h, C, values, opts) {
  // values: [{angle (deg, 0 up, clockwise), db}]
  frame(ctx, w, h, C);
  const r = opts.half ? Math.min(w / 2 - 26, h - 64) : Math.min(w, h) / 2 - 30;
  const ox = w / 2; const oy = opts.half ? h - 22 : h / 2 + 10;
  const peak = Math.max(...values.map((v) => v.db), -999);
  const rOf = (db) => Math.max(0, (db - (peak - 30)) / 30) * r;
  ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
  for (const k of [0, 10, 20]) {
    ctx.beginPath();
    if (opts.half) ctx.arc(ox, oy, rOf(peak - k), Math.PI, 2 * Math.PI); else ctx.arc(ox, oy, rOf(peak - k), 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let a = 0; a < 360; a += 30) {
    if (opts.half && (a > 90 && a < 270)) continue;
    const t = (a * Math.PI) / 180;
    ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + Math.sin(t) * r, oy - Math.cos(t) * r); ctx.stroke();
  }
  if (peak <= -900) { label(ctx, C, 'Run the model first.', ox, oy - 10, C.soft, 'center'); return; }
  ctx.strokeStyle = opts.color; ctx.lineWidth = 2 * (C.weight || 1);
  ctx.beginPath();
  values.forEach((v, i) => {
    const t = (v.angle * Math.PI) / 180; const rr = rOf(v.db);
    const px = ox + Math.sin(t) * rr; const py = oy - Math.cos(t) * rr;
    if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py);
  });
  ctx.stroke();
  label(ctx, C, opts.title, 8, 15, opts.color, 'left', 12);
  label(ctx, C, `peak ${peak.toFixed(1)} dBi · rings 10 dB`, 8, 29, C.mute, 'left', 10);
  if (opts.marks) for (const [text, a] of opts.marks) {
    const t = (a * Math.PI) / 180;
    label(ctx, C, text, ox + Math.sin(t) * (r + 11), oy - Math.cos(t) * (r + 11) + 4, C.mute, 'center', 10);
  }
}

function azimuthSlice(pattern, elevation) {
  const look = patternLookup(pattern);
  const out = [];
  for (let b = 0; b <= 360; b += 5) out.push({ angle: b, db: look(elevation, b) });
  return out;
}

function elevationSlice(pattern, bearing, hasGround) {
  const look = patternLookup(pattern);
  const out = [];
  // angle measured from straight up, clockwise: front half is the bearing side
  const start = hasGround ? 0 : -90;
  for (let e = start; e <= 90; e += 5) out.push({ angle: 90 - e, db: look(e, bearing) });
  for (let e = 90; e >= start; e -= 5) out.push({ angle: -(90 - e), db: look(e, bearing + 180) });
  return out;
}

function drawCurrents(ctx, w, h, C, wires, currents) {
  frame(ctx, w, h, C);
  if (!currents || !currents.length) { label(ctx, C, 'Run the model to see the current along each wire.', w / 2, h / 2, C.soft, 'center'); return; }
  const maxI = Math.max(...currents.map((c) => c.mag));
  const L = 34; const R = 10; const Tp = 18; const B = 26;
  const byTag = new Map();
  for (const c of currents) { if (!byTag.has(c.tag)) byTag.set(c.tag, []); byTag.get(c.tag).push(c); }
  const tags = [...byTag.keys()].sort((a, b) => a - b);
  const totalLen = tags.reduce((s, t) => s + (wires[t - 1] ? wires[t - 1].length_ft : 0), 0) || 1;
  let x0 = L;
  ctx.strokeStyle = C.grid; ctx.lineWidth = 1;
  for (const v of [0.25, 0.5, 0.75, 1]) {
    const y = h - B - v * (h - Tp - B);
    ctx.beginPath(); ctx.moveTo(L, y); ctx.lineTo(w - R, y); ctx.stroke();
    label(ctx, C, `${Math.round(v * 100)}%`, L - 4, y + 4, C.mute, 'right', 9);
  }
  tags.forEach((tag, idx) => {
    const wire = wires[tag - 1];
    const width = ((wire ? wire.length_ft : 1) / totalLen) * (w - L - R);
    const segs = byTag.get(tag);
    ctx.strokeStyle = wire && wire.role === 'reflector' ? C.accent2 : wire && wire.role === 'director' ? (C.warn || C.accent) : C.accent;
    ctx.lineWidth = 2 * (C.weight || 1);
    ctx.beginPath();
    segs.forEach((sgm, k) => {
      const px = x0 + ((k + 0.5) / segs.length) * width;
      const py = h - B - (sgm.mag / maxI) * (h - Tp - B);
      if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py);
    });
    ctx.stroke();
    if (width > 26) label(ctx, C, `${idx + 1}${wire && wire.role !== 'driven' ? ` ${wire.role.slice(0, 4)}` : ''}`, x0 + width / 2, h - 8, C.mute, 'center', 9);
    x0 += width;
    if (idx < tags.length - 1) {
      ctx.strokeStyle = C.grid; ctx.beginPath(); ctx.moveTo(x0, Tp); ctx.lineTo(x0, h - B); ctx.stroke();
    }
  });
  label(ctx, C, 'current along each wire, numbered as in the wire list', L, 12, C.mute, 'left', 10);
}

/* ---------- exports ---------- */

function wireCsv(E, plan, result) {
  const geo = antennaWires(E, plan, result);
  const d = E.wireDiameterM(plan) * 1000;
  const rows = ['wire,role,segments,x1_ft,y1_ft,z1_ft,x2_ft,y2_ft,z2_ft,length_ft,x1_m,y1_m,z1_m,x2_m,y2_m,z2_m,length_m,diameter_mm,source'];
  geo.wires.forEach((wire, i) => {
    const f = (v) => v.toFixed(3);
    const m = (v) => (v * FT).toFixed(4);
    rows.push([
      i + 1, wire.role, wire.segments,
      f(wire.a.x), f(wire.a.y), f(wire.a.z), f(wire.b.x), f(wire.b.y), f(wire.b.z), f(wire.length_ft),
      m(wire.a.x), m(wire.a.y), m(wire.a.z), m(wire.b.x), m(wire.b.y), m(wire.b.z), m(wire.length_ft),
      d.toFixed(3), geo.source.wire === i ? 'yes' : '',
    ].join(','));
  });
  return `${rows.join('\n')}\n`;
}

function esc(text) {
  return String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

function reportHtml(title, sections, images) {
  const table = (rows) => `<table>${rows.map((r) => `<tr>${r.map((c, i) => (i ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join('')}</tr>`).join('')}</table>`;
  const body = sections.map((sec) => `<section><h2>${esc(sec.title)}</h2>${sec.note ? `<p>${esc(sec.note)}</p>` : ''}${sec.rows ? table(sec.rows) : ''}${sec.grid ? `<table class="grid"><tr>${sec.grid.head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>${sec.grid.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>` : ''}</section>`).join('');
  const fig = (im) => `<figure${im.wide ? ' class="wide"' : ''}><img src="${im.src}" alt=""><figcaption>${esc(im.caption)}</figcaption></figure>`;
  /* Images may come grouped under their own headings ({ group, items }) or
     as a flat list under one Charts heading. */
  const grouped = images.some((im) => im.group);
  const figs = grouped
    ? images.filter((g) => g.items && g.items.some((im) => im.src)).map((g) => `<section class="figs"><h2>${esc(g.group)}</h2>${g.note ? `<p>${esc(g.note)}</p>` : ''}${g.items.filter((im) => im.src).map(fig).join('')}</section>`).join('')
    : `<h2>Charts</h2>${images.filter((im) => im.src).map(fig).join('')}`;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${esc(title)}</title><style>
  @page{margin:12mm}
  html,body{background:#fff}
  body{font:11pt Georgia,serif;color:#111;margin:6mm 4mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}h1{font-size:18pt;margin:0 0 4mm}h2{font-size:13pt;margin:6mm 0 2mm;border-bottom:1px solid #999}
  table{border-collapse:collapse;width:100%;font-size:10pt}th,td{text-align:left;padding:2px 6px;border-bottom:1px solid #ddd;vertical-align:top}
  table.grid th,table.grid td{text-align:right}table.grid th:first-child,table.grid td:first-child{text-align:left}
  figure{display:inline-block;width:48%;margin:2mm 1%;page-break-inside:avoid;break-inside:avoid;vertical-align:top}figure.wide{width:98%}section.figs{page-break-inside:auto}img{width:100%;border:1px solid #ccc}figcaption{font-size:9pt;color:#444}
  section{page-break-inside:avoid}p{margin:1mm 0 2mm;font-size:10pt;color:#333}.foot{margin-top:6mm;font-size:8.5pt;color:#555}
  </style></head><body><h1>${esc(title)}</h1>${body}${figs}<p class="foot">${esc(arguments[3] || 'Planning figures. Modelled with NEC-2 (nec2c) over the chosen ground; real installations differ, so trim against an analyzer.')}</p></body></html>`;
}

/* A copy of a canvas as a PNG, with the given background colours turned to
   white, so a printout carries the drawing's colours but not the page's. */
function whitePng(canvas, colours) {
  if (!canvas || !canvas.width) return '';
  try {
    const out = document.createElement('canvas');
    out.width = canvas.width; out.height = canvas.height;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, out.width, out.height);
    ctx.drawImage(canvas, 0, 0);
    if (colours && colours.length) {
      const img = ctx.getImageData(0, 0, out.width, out.height);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        for (const c of colours) {
          if (Math.abs(d[i] - c[0]) < 5 && Math.abs(d[i + 1] - c[1]) < 5 && Math.abs(d[i + 2] - c[2]) < 5) {
            d[i] = 255; d[i + 1] = 255; d[i + 2] = 255; break;
          }
        }
      }
      ctx.putImageData(img, 0, 0);
    }
    return out.toDataURL('image/png');
  } catch (error) { return ''; }
}

function printHtml(html) {
  const frameEl = document.createElement('iframe');
  frameEl.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(frameEl);
  const doc = frameEl.contentDocument;
  doc.open(); doc.write(html); doc.close();
  setTimeout(() => {
    try { frameEl.contentWindow.focus(); frameEl.contentWindow.print(); } finally {
      setTimeout(() => frameEl.remove(), 60000);
    }
  }, 400);
}

function download(name, text, type = 'text/plain') {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/* ---------- running nec2c on the station ---------- */

async function runOnStation(deckText) {
  let response;
  try {
    response = await fetch('/api/nec', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ deck: deckText }),
    });
  } catch (error) {
    throw new Error('Modelling runs on a STATIO station. Open the planner from SIGNUM, or save the NEC file and open it in a NEC program.');
  }
  let body = null;
  try { body = await response.json(); } catch (error) { body = null; }
  if (!response.ok || !body || !body.ok) {
    if (response.status === 404 || !body) throw new Error('Modelling runs on a STATIO station. Open the planner from SIGNUM, or save the NEC file and open it in a NEC program.');
    throw new Error(body.error || `The station answered ${response.status}.`);
  }
  return body.output;
}

window.AntennaModel = {
  antennaWires, necDeck, parseNec, analyse, throughLine, measuredRows, sweepPlan,
  drawSwr, drawSmith, draw3D, drawPolar, drawCurrents, azimuthSlice, elevationSlice,
  wireCsv, reportHtml, printHtml, whitePng, download, runOnStation, gammaOf, zOf, swrOf, estimateCoilUh,
};
}());
