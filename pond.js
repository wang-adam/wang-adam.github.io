// Top-Down ASCII Pond Simulation (Home View)
let pondController = null;

function initPondSimulation() {
  const coverEl = document.getElementById('view-cover');
  const canvas = document.getElementById('pondCanvas');
  if (!coverEl || !canvas) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const FONT = '400 10.5px ui-monospace, "SF Mono", Menlo, Monaco, Consolas, "Liberation Mono", monospace';

  let width = 0;
  let height = 0;
  let dpr = 1;
  let rafId = null;
  let lastTime = 0;
  let elapsed = 0;
  let safeRect = null;

  const pointer = {
    x: 0,
    y: 0,
    smoothX: 0,
    smoothY: 0,
    active: false,
    lastMoveTime: 0,
    lastRippleX: 0,
    lastRippleY: 0
  };

  const touchGesture = {
    downX: 0,
    downY: 0,
    downTime: 0,
    moved: false,
    lastTapX: 0,
    lastTapY: 0,
    lastTapTime: 0
  };

  const ripples = [];
  const crumbs = [];
  const fishes = [];
  const glints = [];

  function normalizeAngle(a) {
    while (a > Math.PI) a -= Math.PI * 2;
    while (a < -Math.PI) a += Math.PI * 2;
    return a;
  }

  function updateSafeZone() {
    const contentEl = coverEl.querySelector('.cover-text-group') || coverEl.querySelector('.cover-content');
    if (!contentEl) {
      safeRect = null;
      return;
    }
    const coverBox = coverEl.getBoundingClientRect();
    const box = contentEl.getBoundingClientRect();
    safeRect = {
      left: box.left - coverBox.left - 12,
      top: box.top - coverBox.top + 32,
      right: Math.min(coverBox.width, box.left - coverBox.left + 520),
      bottom: box.bottom - coverBox.top - 44
    };
  }

  function getSafeZoneMultiplier(px, py) {
    if (!safeRect) return 1;
    const dx = Math.max(safeRect.left - px, 0, px - safeRect.right);
    const dy = Math.max(safeRect.top - py, 0, py - safeRect.bottom);
    const dist = Math.hypot(dx, dy);
    const feather = 44;
    if (dist >= feather) return 1;
    const t = dist / feather;
    const smooth = t * t * (3 - 2 * t);
    return 0.34 + 0.66 * smooth;
  }

  function resize() {
    const rect = coverEl.getBoundingClientRect();
    width = Math.max(1, Math.floor(rect.width));
    height = Math.max(1, Math.floor(rect.height));
    dpr = Math.min(window.devicePixelRatio || 1, 2);

    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.font = FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    updateSafeZone();

    if (fishes.length === 0) {
      spawnSchool();
    }
  }

  function createFish(index, total) {
    // Mix of small patterned koi and sleek minnows
    const isLarge = index < Math.ceil(total * 0.45);
    const depth = isLarge
      ? 0.65 + (index / Math.max(1, total)) * 0.35
      : 0.25 + ((index * 0.37) % 0.45);

    const segCount = isLarge ? 6 : 5;
    const segSpacing = isLarge ? 6.2 : 5.2;
    const startX = width * (0.18 + ((index * 0.618) % 0.68));
    const startY = height * (0.16 + ((index * 0.414) % 0.70));
    const angle = (index / total) * Math.PI * 2;

    const spine = [];
    for (let i = 0; i < segCount; i++) {
      spine.push({
        x: startX - Math.cos(angle) * i * segSpacing,
        y: startY - Math.sin(angle) * i * segSpacing
      });
    }

    return {
      spine,
      segCount,
      segSpacing,
      isLarge,
      depth,
      dorsalSpot: index % 2 === 0 ? 'o' : '*',
      angle,
      angularVel: 0,
      speed: isLarge ? 54 + (index % 3) * 8 : 46 + (index % 4) * 7,
      baseSpeed: isLarge ? 56 + (index % 3) * 7 : 48 + (index % 4) * 7,
      maxSpeed: isLarge ? 132 : 116,
      turnStiffness: isLarge ? 14.0 : 18.0,
      turnDamping: isLarge ? 6.2 : 7.0,
      phase: index * 1.4,
      swimFreq: isLarge ? 5.8 : 7.4,
      orbitAngle: (index / total) * Math.PI * 2,
      orbitRadius: isLarge ? 38 + (index % 3) * 20 : 28 + (index % 4) * 16,
      orbitDir: index % 2 === 0 ? 1 : -1,
      wanderSeed: index * 2.37,
      sepVx: 0,
      sepVy: 0
    };
  }

  function spawnSchool() {
    fishes.length = 0;
    const count = width < 640 ? 7 : 11;
    for (let i = 0; i < count; i++) {
      fishes.push(createFish(i, count));
    }

    glints.length = 0;
    const glintCount = width < 640 ? 10 : 18;
    for (let i = 0; i < glintCount; i++) {
      glints.push({
        x: ((i * 173.3) % 1) * width,
        y: ((i * 293.7) % 1) * height,
        phase: i * 0.9,
        ch: i % 3 === 0 ? '~' : '·'
      });
    }
  }

  function addRipple(x, y, maxRadius = 46, life = 1.2) {
    if (ripples.length > 14) ripples.shift();
    ripples.push({ x, y, radius: 4, maxRadius, age: 0, life });
  }

  function addCrumb(x, y) {
    if (crumbs.length > 5) crumbs.shift();
    crumbs.push({ x, y, age: 0, life: 7.5 });
    addRipple(x, y, 64, 1.4);
  }

  function step(dt) {
    elapsed += dt;

    // Smooth pointer motion so fish glide toward cursor currents naturally
    if (pointer.active) {
      const ptrBlend = 1 - Math.exp(-dt * 10);
      pointer.smoothX += (pointer.x - pointer.smoothX) * ptrBlend;
      pointer.smoothY += (pointer.y - pointer.smoothY) * ptrBlend;

      if (elapsed - pointer.lastMoveTime > 8.0) {
        pointer.active = false;
      }
    }

    // Update ripples with ease-out expansion
    for (let i = ripples.length - 1; i >= 0; i--) {
      const r = ripples[i];
      r.age += dt;
      const t = Math.min(1, r.age / r.life);
      const easeOut = 1 - Math.pow(1 - t, 2.1);
      r.radius = 4 + easeOut * (r.maxRadius - 4);
      if (r.age >= r.life) ripples.splice(i, 1);
    }

    // Update food crumbs
    for (let i = crumbs.length - 1; i >= 0; i--) {
      crumbs[i].age += dt;
      if (crumbs[i].age >= crumbs[i].life) crumbs.splice(i, 1);
    }

    // Update fish kinematics
    for (let i = 0; i < fishes.length; i++) {
      const fish = fishes[i];
      const head = fish.spine[0];

      fish.orbitAngle += fish.orbitDir * dt * (fish.isLarge ? 0.68 : 0.98);

      // Check if a food crumb is nearby
      let targetX = null;
      let targetY = null;
      let chasingCrumb = false;

      let nearestCrumbDist = 260;
      for (let c = 0; c < crumbs.length; c++) {
        const dx = crumbs[c].x - head.x;
        const dy = crumbs[c].y - head.y;
        const d = Math.hypot(dx, dy);
        if (d < nearestCrumbDist) {
          nearestCrumbDist = d;
          targetX = crumbs[c].x + Math.cos(fish.orbitAngle) * 10;
          targetY = crumbs[c].y + Math.sin(fish.orbitAngle) * 10;
          chasingCrumb = true;
          if (d < 12) {
            crumbs[c].age += dt * 2.5;
          }
        }
      }

      if (!chasingCrumb) {
        if (pointer.active) {
          // Orbit smoothly around the cursor so fish school without stacking
          targetX = pointer.smoothX + Math.cos(fish.orbitAngle) * fish.orbitRadius;
          targetY = pointer.smoothY + Math.sin(fish.orbitAngle) * fish.orbitRadius;
        } else {
          // Continuous organic meandering + soft edge steering (no abrupt angle jumps)
          const driftAngle =
            fish.angle +
            Math.sin(elapsed * 0.55 + fish.wanderSeed) * 0.55 +
            Math.cos(elapsed * 0.27 + fish.wanderSeed * 1.7) * 0.35;

          let steerX = Math.cos(driftAngle) * 90;
          let steerY = Math.sin(driftAngle) * 90;

          const margin = 85;
          if (head.x < margin) steerX += ((margin - head.x) / margin) * 140;
          else if (head.x > width - margin) steerX -= ((head.x - (width - margin)) / margin) * 140;
          if (head.y < margin) steerY += ((margin - head.y) / margin) * 140;
          else if (head.y > height - margin) steerY -= ((head.y - (height - margin)) / margin) * 140;

          targetX = head.x + steerX;
          targetY = head.y + steerY;
        }
      }

      // Smoothly damped boid separation from neighboring fish
      let rawSepX = 0;
      let rawSepY = 0;
      for (let j = 0; j < fishes.length; j++) {
        if (i === j) continue;
        const otherHead = fishes[j].spine[0];
        const dx = head.x - otherHead.x;
        const dy = head.y - otherHead.y;
        const dist = Math.hypot(dx, dy);
        const minSep = 36;
        if (dist > 0.01 && dist < minSep) {
          const ratio = (minSep - dist) / minSep;
          const push = ratio * ratio * 58;
          rawSepX += (dx / dist) * push;
          rawSepY += (dy / dist) * push;
        }
      }
      const sepBlend = 1 - Math.exp(-dt * 7);
      fish.sepVx += (rawSepX - fish.sepVx) * sepBlend;
      fish.sepVy += (rawSepY - fish.sepVy) * sepBlend;

      const desiredX = targetX + fish.sepVx - head.x;
      const desiredY = targetY + fish.sepVy - head.y;
      const distToTarget = Math.hypot(desiredX, desiredY);
      const desiredAngle = Math.atan2(desiredY, desiredX);

      // Spring-damped angular steering for fluid, inertia-driven turns
      const angleDiff = normalizeAngle(desiredAngle - fish.angle);
      const angularAcc = angleDiff * fish.turnStiffness - fish.angularVel * fish.turnDamping;
      fish.angularVel += angularAcc * dt;
      const maxAngVel = fish.isLarge ? 3.2 : 3.9;
      fish.angularVel = Math.max(-maxAngVel, Math.min(maxAngVel, fish.angularVel));
      fish.angle = normalizeAngle(fish.angle + fish.angularVel * dt);

      // Smooth cruising speed modulation
      let targetSpeed = fish.baseSpeed;
      if (chasingCrumb) {
        targetSpeed = Math.min(fish.maxSpeed, fish.baseSpeed + distToTarget * 0.42);
      } else if (pointer.active) {
        targetSpeed = distToTarget > 75
          ? Math.min(fish.maxSpeed, fish.baseSpeed + (distToTarget - 75) * 0.30)
          : fish.baseSpeed * 0.86;
      }
      fish.speed += (targetSpeed - fish.speed) * (1 - Math.exp(-dt * 3.2));

      // Advance head
      head.x += Math.cos(fish.angle) * fish.speed * dt;
      head.y += Math.sin(fish.angle) * fish.speed * dt;

      // Keep softly within pond bounds
      const pad = 26;
      if (head.x < -pad) head.x = width + pad;
      else if (head.x > width + pad) head.x = -pad;
      if (head.y < -pad) head.y = height + pad;
      else if (head.y > height + pad) head.y = -pad;

      // Continuous swim tail phase proportional to speed + turn effort
      const turnEffort = Math.min(1.6, Math.abs(fish.angularVel));
      fish.phase += dt * (fish.swimFreq + (fish.speed / fish.baseSpeed) * 2.0 + turnEffort * 1.4);

      // Kinematic follow for trailing spine segments
      for (let s = 1; s < fish.segCount; s++) {
        const prev = fish.spine[s - 1];
        const curr = fish.spine[s];
        const dx = curr.x - prev.x;
        const dy = curr.y - prev.y;
        const segAngle = Math.atan2(dy, dx);
        curr.x = prev.x + Math.cos(segAngle) * fish.segSpacing;
        curr.y = prev.y + Math.sin(segAngle) * fish.segSpacing;
      }
    }
  }

  function drawGlyph(ch, x, y, angle, alpha) {
    const finalAlpha = alpha * getSafeZoneMultiplier(x, y);
    if (finalAlpha <= 0.015) return;

    ctx.fillStyle = `rgba(243, 243, 244, ${finalAlpha.toFixed(3)})`;
    if (angle === 0) {
      ctx.fillText(ch, x, y);
    } else {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle);
      ctx.fillText(ch, 0, 0);
      ctx.restore();
    }
  }

  function render() {
    ctx.clearRect(0, 0, width, height);
    if (width <= 0 || height <= 0) return;

    ctx.font = FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 1. Subtle ambient water surface glints
    for (let i = 0; i < glints.length; i++) {
      const g = glints[i];
      const gx = (g.x + Math.sin(elapsed * 0.25 + g.phase) * 14 + width) % width;
      const gy = (g.y + Math.cos(elapsed * 0.2 + g.phase) * 8 + height) % height;
      const twinkle = 0.05 + 0.06 * Math.max(0, Math.sin(elapsed * 1.1 + g.phase * 2));
      drawGlyph(g.ch, gx, gy, 0, twinkle);
    }

    // 2. Expanding concentric ASCII pond ripples
    for (let i = 0; i < ripples.length; i++) {
      const r = ripples[i];
      const progress = r.age / r.life;
      const fade = Math.pow(1 - progress, 1.35) * 0.28;
      if (fade <= 0.02) continue;

      const rippleChar = progress < 0.3 ? '·' : progress < 0.65 ? 'o' : '.';
      const circumference = Math.max(12, Math.floor((2 * Math.PI * r.radius) / 8));
      for (let s = 0; s < circumference; s++) {
        const theta = (s / circumference) * Math.PI * 2;
        const rx = r.x + Math.cos(theta) * r.radius;
        const ry = r.y + Math.sin(theta) * r.radius;
        drawGlyph(rippleChar, rx, ry, 0, fade);
      }
    }

    // 3. Dropped food crumbs
    for (let i = 0; i < crumbs.length; i++) {
      const c = crumbs[i];
      const lifeRatio = 1 - c.age / c.life;
      const ch = lifeRatio > 0.6 ? '*' : lifeRatio > 0.3 ? '+' : '·';
      drawGlyph(ch, c.x, c.y, 0, 0.25 + lifeRatio * 0.45);
    }

    // 4. Top-down anatomical ASCII fish (sorted deeper-first so surface fish draw on top)
    const sortedFish = fishes.slice().sort((a, b) => a.depth - b.depth);

    for (let f = 0; f < sortedFish.length; f++) {
      const fish = sortedFish[f];
      const baseAlpha = 0.22 + fish.depth * 0.44;
      const waveAmp = fish.isLarge ? 2.8 : 1.9;

      // Compute smooth spine positions with travelling sinusoidal swim wave
      const rawPts = new Array(fish.segCount);
      for (let s = 0; s < fish.segCount; s++) {
        const t = s / Math.max(1, fish.segCount - 1);
        let baseAngle = fish.angle;
        if (s > 0) {
          const prev = fish.spine[s - 1];
          const curr = fish.spine[s];
          baseAngle = Math.atan2(prev.y - curr.y, prev.x - curr.x);
        }
        const perpAngle = baseAngle + Math.PI * 0.5;
        const ampEnv = s === 0 ? 0 : (s === 1 ? 0.14 : Math.pow(t, 1.3));
        const offset = Math.sin(fish.phase - s * 0.85) * waveAmp * ampEnv;

        rawPts[s] = {
          x: fish.spine[s].x + Math.cos(perpAngle) * offset,
          y: fish.spine[s].y + Math.sin(perpAngle) * offset
        };
      }

      // Derive smooth tangent angle along the waved spine for each segment
      const pts = new Array(fish.segCount);
      for (let s = 0; s < fish.segCount; s++) {
        let tangent = fish.angle;
        if (s === 0 && fish.segCount > 1) {
          tangent = Math.atan2(rawPts[0].y - rawPts[1].y, rawPts[0].x - rawPts[1].x);
        } else if (s > 0 && s < fish.segCount - 1) {
          tangent = Math.atan2(rawPts[s - 1].y - rawPts[s + 1].y, rawPts[s - 1].x - rawPts[s + 1].x);
        } else if (s > 0) {
          tangent = Math.atan2(rawPts[s - 1].y - rawPts[s].y, rawPts[s - 1].x - rawPts[s].x);
        }
        pts[s] = { x: rawPts[s].x, y: rawPts[s].y, angle: tangent };
      }

      if (fish.isLarge) {
        // --- KOI SILHOUETTE ---
        // s=0: Pointed snout
        const p0 = pts[0];
        drawGlyph('>', p0.x, p0.y, p0.angle, baseAlpha);

        // s=1: Tapered head edges ('' & '/') + bilateral eyes ('·')
        const p1 = pts[1];
        const perp1 = p1.angle + Math.PI * 0.5;
        const headW = 5.2;
        drawGlyph('\\', p1.x - Math.cos(perp1) * headW, p1.y - Math.sin(perp1) * headW, p1.angle, baseAlpha * 0.86);
        drawGlyph('/', p1.x + Math.cos(perp1) * headW, p1.y + Math.sin(perp1) * headW, p1.angle, baseAlpha * 0.86);
        drawGlyph('·', p1.x + Math.cos(p1.angle) * 1.0 - Math.cos(perp1) * 2.1, p1.y + Math.sin(p1.angle) * 1.0 - Math.sin(perp1) * 2.1, p1.angle, baseAlpha * 0.98);
        drawGlyph('·', p1.x + Math.cos(p1.angle) * 1.0 + Math.cos(perp1) * 2.1, p1.y + Math.sin(p1.angle) * 1.0 + Math.sin(perp1) * 2.1, p1.angle, baseAlpha * 0.98);

        // s=2: Widest torso flanks ('~'), dorsal ridge ('='), and swept pectoral fins
        const p2 = pts[2];
        const perp2 = p2.angle + Math.PI * 0.5;
        const torsoW = 6.2;
        drawGlyph('~', p2.x - Math.cos(perp2) * torsoW, p2.y - Math.sin(perp2) * torsoW, p2.angle, baseAlpha * 0.85);
        drawGlyph('~', p2.x + Math.cos(perp2) * torsoW, p2.y + Math.sin(perp2) * torsoW, p2.angle, baseAlpha * 0.85);
        drawGlyph('=', p2.x, p2.y, p2.angle, baseAlpha * 0.95);

        const rowWave = Math.sin(fish.phase - 0.9);
        const pecReach = 10.6 + rowWave * 0.8;
        const pecBack = 1.6 - rowWave * 0.5;
        const finSwing = rowWave * 0.22;
        drawGlyph(
          '\\',
          p2.x - Math.cos(p2.angle) * pecBack - Math.cos(perp2) * pecReach,
          p2.y - Math.sin(p2.angle) * pecBack - Math.sin(perp2) * pecReach,
          p2.angle - finSwing,
          baseAlpha * 0.88
        );
        drawGlyph(
          '/',
          p2.x - Math.cos(p2.angle) * pecBack + Math.cos(perp2) * pecReach,
          p2.y - Math.sin(p2.angle) * pecBack + Math.sin(perp2) * pecReach,
          p2.angle + finSwing,
          baseAlpha * 0.88
        );

        // s=3: Tapering waist ('/' & '') + dorsal koi marking
        const p3 = pts[3];
        const perp3 = p3.angle + Math.PI * 0.5;
        const waistW = 4.6;
        drawGlyph('/', p3.x - Math.cos(perp3) * waistW, p3.y - Math.sin(perp3) * waistW, p3.angle, baseAlpha * 0.78);
        drawGlyph('\\', p3.x + Math.cos(perp3) * waistW, p3.y + Math.sin(perp3) * waistW, p3.angle, baseAlpha * 0.78);
        drawGlyph(fish.dorsalSpot, p3.x, p3.y, p3.angle, baseAlpha * 0.88);

        // s=4: Slender caudal peduncle
        const p4 = pts[4];
        drawGlyph('-', p4.x, p4.y, p4.angle, baseAlpha * 0.82);

        // s=5: Forked caudal tail fin
        const p5 = pts[5];
        const perp5 = p5.angle + Math.PI * 0.5;
        const tailWhip = Math.sin(fish.phase - 2.3) * 0.20;
        drawGlyph('<', p5.x, p5.y, p5.angle + tailWhip, baseAlpha * 0.88);
        drawGlyph(
          '\\',
          p5.x - Math.cos(p5.angle) * 3.8 - Math.cos(perp5) * 4.6,
          p5.y - Math.sin(p5.angle) * 3.8 - Math.sin(perp5) * 4.6,
          p5.angle + tailWhip,
          baseAlpha * 0.82
        );
        drawGlyph(
          '/',
          p5.x - Math.cos(p5.angle) * 3.8 + Math.cos(perp5) * 4.6,
          p5.y - Math.sin(p5.angle) * 3.8 + Math.sin(perp5) * 4.6,
          p5.angle + tailWhip,
          baseAlpha * 0.82
        );
      } else {
        // --- SLEEK MINNOW SILHOUETTE ---
        const p0 = pts[0];
        drawGlyph('>', p0.x, p0.y, p0.angle, baseAlpha);

        const p1 = pts[1];
        const perp1 = p1.angle + Math.PI * 0.5;
        const headW = 4.4;
        drawGlyph('\\', p1.x - Math.cos(perp1) * headW, p1.y - Math.sin(perp1) * headW, p1.angle, baseAlpha * 0.82);
        drawGlyph('/', p1.x + Math.cos(perp1) * headW, p1.y + Math.sin(perp1) * headW, p1.angle, baseAlpha * 0.82);
        drawGlyph('·', p1.x + Math.cos(p1.angle) * 0.6 - Math.cos(perp1) * 1.7, p1.y + Math.sin(p1.angle) * 0.6 - Math.sin(perp1) * 1.7, p1.angle, baseAlpha * 0.94);
        drawGlyph('·', p1.x + Math.cos(p1.angle) * 0.6 + Math.cos(perp1) * 1.7, p1.y + Math.sin(p1.angle) * 0.6 + Math.sin(perp1) * 1.7, p1.angle, baseAlpha * 0.94);

        const rowWave = Math.sin(fish.phase - 0.9);
        const pecReach = 8.2 + rowWave * 0.6;
        const pecBack = 1.4 - rowWave * 0.4;
        const finSwing = rowWave * 0.20;
        drawGlyph(
          '\\',
          p1.x - Math.cos(p1.angle) * pecBack - Math.cos(perp1) * pecReach,
          p1.y - Math.sin(p1.angle) * pecBack - Math.sin(perp1) * pecReach,
          p1.angle - finSwing,
          baseAlpha * 0.84
        );
        drawGlyph(
          '/',
          p1.x - Math.cos(p1.angle) * pecBack + Math.cos(perp1) * pecReach,
          p1.y - Math.sin(p1.angle) * pecBack + Math.sin(perp1) * pecReach,
          p1.angle + finSwing,
          baseAlpha * 0.84
        );

        const p2 = pts[2];
        const perp2 = p2.angle + Math.PI * 0.5;
        const waistW = 3.8;
        drawGlyph('/', p2.x - Math.cos(perp2) * waistW, p2.y - Math.sin(perp2) * waistW, p2.angle, baseAlpha * 0.72);
        drawGlyph('\\', p2.x + Math.cos(perp2) * waistW, p2.y + Math.sin(perp2) * waistW, p2.angle, baseAlpha * 0.72);
        drawGlyph('=', p2.x, p2.y, p2.angle, baseAlpha * 0.86);

        const p3 = pts[3];
        drawGlyph('-', p3.x, p3.y, p3.angle, baseAlpha * 0.78);

        const p4 = pts[4];
        const perp4 = p4.angle + Math.PI * 0.5;
        const tailWhip = Math.sin(fish.phase - 2.0) * 0.20;
        drawGlyph('<', p4.x, p4.y, p4.angle + tailWhip, baseAlpha * 0.84);
        drawGlyph(
          '\\',
          p4.x - Math.cos(p4.angle) * 3.0 - Math.cos(perp4) * 3.6,
          p4.y - Math.sin(p4.angle) * 3.0 - Math.sin(perp4) * 3.6,
          p4.angle + tailWhip,
          baseAlpha * 0.75
        );
        drawGlyph(
          '/',
          p4.x - Math.cos(p4.angle) * 3.0 + Math.cos(perp4) * 3.6,
          p4.y - Math.sin(p4.angle) * 3.0 + Math.sin(perp4) * 3.6,
          p4.angle + tailWhip,
          baseAlpha * 0.75
        );
      }
    }
  }

  function loop(now) {
    if (!lastTime) lastTime = now;
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    step(dt);
    render();
    rafId = requestAnimationFrame(loop);
  }

  function updatePointerPosition(clientX, clientY, spawnTrailRipple = true) {
    const rect = coverEl.getBoundingClientRect();
    const x = clientX - rect.left;
    const y = clientY - rect.top;
    if (!pointer.active) {
      pointer.smoothX = x;
      pointer.smoothY = y;
    }
    pointer.x = x;
    pointer.y = y;
    pointer.active = true;
    pointer.lastMoveTime = elapsed;

    if (
      spawnTrailRipple &&
      Math.hypot(x - pointer.lastRippleX, y - pointer.lastRippleY) > 78
    ) {
      pointer.lastRippleX = x;
      pointer.lastRippleY = y;
      addRipple(x, y, 32, 0.95);
    }
  }

  coverEl.addEventListener('pointermove', (e) => {
    if (currentView !== 'cover') return;
    updatePointerPosition(e.clientX, e.clientY, true);
    if (e.pointerType === 'touch' && !touchGesture.moved) {
      if (Math.hypot(pointer.x - touchGesture.downX, pointer.y - touchGesture.downY) > 16) {
        touchGesture.moved = true;
      }
    }
  }, { passive: true });

  coverEl.addEventListener('pointerdown', (e) => {
    if (currentView !== 'cover') return;
    updatePointerPosition(e.clientX, e.clientY, false);
    if (e.target.closest('a, button')) return;

    if (e.pointerType === 'touch') {
      touchGesture.downX = pointer.x;
      touchGesture.downY = pointer.y;
      touchGesture.downTime = performance.now();
      touchGesture.moved = false;
      pointer.lastRippleX = pointer.x;
      pointer.lastRippleY = pointer.y;
      addRipple(pointer.x, pointer.y, 28, 0.85);
    } else {
      // Desktop click drops a food pellet + ripple immediately
      addCrumb(pointer.x, pointer.y);
    }
  }, { passive: true });

  coverEl.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'touch') return;
    pointer.active = false;
    if (currentView !== 'cover' || e.target.closest('a, button')) return;

    const now = performance.now();
    const isCleanTap = !touchGesture.moved && (now - touchGesture.downTime) < 280;
    if (isCleanTap) {
      const isDoubleTap =
        touchGesture.lastTapTime > 0 &&
        (now - touchGesture.lastTapTime) < 340 &&
        Math.hypot(pointer.x - touchGesture.lastTapX, pointer.y - touchGesture.lastTapY) < 38;

      if (isDoubleTap) {
        addCrumb(pointer.x, pointer.y);
        touchGesture.lastTapTime = 0;
      } else {
        touchGesture.lastTapX = pointer.x;
        touchGesture.lastTapY = pointer.y;
        touchGesture.lastTapTime = now;
      }
    } else {
      touchGesture.lastTapTime = 0;
    }
  }, { passive: true });

  coverEl.addEventListener('pointercancel', (e) => {
    if (e.pointerType === 'touch') {
      pointer.active = false;
      touchGesture.lastTapTime = 0;
    }
  }, { passive: true });

  document.addEventListener('mouseleave', () => {
    pointer.active = false;
  });

  window.addEventListener('resize', () => {
    if (currentView === 'cover') {
      resize();
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        render();
      }
    }
  });

  pondController = {
    start() {
      resize();
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        render();
        return;
      }
      if (!rafId) {
        lastTime = 0;
        rafId = requestAnimationFrame(loop);
      }
    },
    stop() {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }
  };

  pondController.start();
}
