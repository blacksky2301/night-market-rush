/* NIGHT MARKET RUSH
   Original arcade game for the Make.Fun "Make the best arcade game" bounty.
   Runs fully offline from static files, no CDN, no network requests.
   Loop: catch falling ingredients in the EXACT ORDER on the dish card, serve
   customers before their patience runs out. A wrong ingredient costs 1 heart. */
(function () {
  'use strict';

  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');
  var W = canvas.width, H = canvas.height;

  /* ---------------- Dish data ---------------- */
  var INGREDIENTS = {
    mi:    { name: 'Noodles',     emoji: '🍜', color: '#ffd166' },
    tom:   { name: 'Shrimp',      emoji: '🦐', color: '#ff8fa3' },
    rau:   { name: 'Herbs',       emoji: '🌿', color: '#52d273' },
    ot:    { name: 'Chili',       emoji: '🌶️', color: '#ff4d4d' },
    trung: { name: 'Egg',         emoji: '🥚', color: '#fff3c4' },
    hanh:  { name: 'Onion',       emoji: '🧅', color: '#c77dff' },
    gia:   { name: 'Bean Sprouts', emoji: '🌱', color: '#a8e063' }
  };

  var DISHES = [
    { name: 'Shrimp Pho',             recipe: ['mi', 'tom', 'rau'],   customer: '👩' },
    { name: 'Spicy Egg Noodles',      recipe: ['mi', 'trung', 'ot'],  customer: '🧔' },
    { name: 'Egg Rice Paper',         recipe: ['trung', 'hanh', 'ot'], customer: '👵' },
    { name: 'Shrimp Bean Sprout Salad', recipe: ['tom', 'gia', 'rau'],  customer: '👨' },
    { name: 'Stir-Fried Onion Noodles', recipe: ['mi', 'hanh', 'trung'], customer: '👱‍♀️' },
    { name: 'Shrimp Bean Sprout Soup',  recipe: ['gia', 'tom', 'hanh'], customer: '🧓' }
  ];

  function unlockedTypes(wave) {
    if (wave <= 1) return ['mi', 'tom', 'rau'];
    if (wave === 2) return ['mi', 'tom', 'rau', 'ot', 'trung'];
    return ['mi', 'tom', 'rau', 'ot', 'trung', 'hanh', 'gia'];
  }
  function maxOrders(wave) { return wave <= 1 ? 1 : (wave === 2 ? 2 : 3); }
  function waveQuota(wave) { return wave <= 1 ? 2 : (wave === 2 ? 3 : 4); }
  function patienceSecs(wave) { return Math.max(14, 26 - (wave - 1) * 2); }
  function fallSpeed(wave) { return 95 + wave * 24; }
  function spawnInterval(wave) { return Math.max(0.55, 1.15 - wave * 0.09); }

  /* ---------------- State ---------------- */
  var G = {
    state: 'menu', // menu | playing | paused | over
    score: 0, hiScore: 0, wave: 1, lives: 3,
    dishesServed: 0, servedInWave: 0,
    dishesNoMistake: 0, maxCombo: 1,
    vendorX: W / 2, vendorTargetX: W / 2,
    ingredients: [], particles: [], confetti: [], floats: [],
    orders: [], spawnTimer: 0, orderTimer: 0,
    shake: 0, flashRed: 0, time: 0,
    demoMode: false, muted: false
  };
  try { G.hiScore = parseInt(localStorage.getItem('nmr-hiscore') || '0', 10) || 0; } catch (e) {}

  function comboMult() { return Math.min(5, 1 + Math.floor(G.dishesNoMistake / 3)); }

  /* ---------------- Sound (WebAudio, synthesized) ---------------- */
  var actx = null;
  function audio() {
    if (G.muted) return null;
    try {
      if (!actx) actx = new (window.AudioContext || window.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume();
      return actx;
    } catch (e) { return null; }
  }
  function beep(freq, dur, type, vol, when) {
    var ac = audio(); if (!ac) return;
    var t = ac.currentTime + (when || 0);
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(vol || 0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(ac.destination);
    o.start(t); o.stop(t + dur + 0.02);
  }
  function sfx(name) {
    if (name === 'catch') beep(880, 0.12, 'sine', 0.12);
    else if (name === 'wrong') { beep(160, 0.25, 'sawtooth', 0.14); beep(110, 0.3, 'sawtooth', 0.1, 0.05); }
    else if (name === 'order') { beep(523, 0.12, 'sine', 0.12); beep(659, 0.12, 'sine', 0.12, 0.1); beep(784, 0.2, 'sine', 0.12, 0.2); }
    else if (name === 'leave') { beep(330, 0.2, 'triangle', 0.12); beep(220, 0.3, 'triangle', 0.1, 0.12); }
    else if (name === 'wave') { [523, 659, 784, 1047].forEach(function (f, i) { beep(f, 0.16, 'sine', 0.12, i * 0.11); }); }
    else if (name === 'over') { [392, 330, 262, 196].forEach(function (f, i) { beep(f, 0.25, 'triangle', 0.12, i * 0.16); }); }
  }

  /* ---------------- DOM helpers ---------------- */
  function $(id) { return document.getElementById(id); }
  function show(el) { el.classList.remove('hidden'); }
  function hide(el) { el.classList.add('hidden'); }

  function updateHUD() {
    $('score').textContent = G.score;
    $('wave').textContent = G.wave;
    $('hiScore').textContent = Math.max(G.hiScore, G.score);
    $('credits').textContent = G.lives;
    var hearts = '';
    for (var i = 0; i < 3; i++) {
      hearts += '<span class="heart' + (i < G.lives ? '' : ' lost') + '">♥</span>';
    }
    $('lives').innerHTML = hearts;
    var mult = comboMult();
    if (mult >= 2 && G.state === 'playing') {
      show($('comboBadge')); $('comboMult').textContent = mult;
    } else hide($('comboBadge'));
  }

  function renderOrders() {
    var box = $('orders');
    if (!G.orders.length) {
      box.innerHTML = '<div class="orders-empty">🍜 No customers yet - open up to welcome them!</div>';
      return;
    }
    box.innerHTML = G.orders.map(function (o, idx) {
      var dish = DISHES[o.dishIdx];
      var slots = dish.recipe.map(function (key, si) {
        var ing = INGREDIENTS[key];
        var cls = 'slot' + (si < o.progress ? ' done' : (si === o.progress ? ' next' : ''));
        return '<div class="' + cls + '"><span class="ico">' + ing.emoji + '</span>' + ing.name + '</div>';
      }).join('');
      var pct = Math.max(0, Math.round(o.patience / o.patienceMax * 100));
      return '<div class="order-card' + (pct < 30 ? ' urgent' : '') + '" data-idx="' + idx + '">' +
        '<div class="order-head"><span class="order-customer">' + dish.customer + '</span>' +
        '<span class="order-dish">' + dish.name + '<small>Customer is waiting for this dish</small></span></div>' +
        '<div class="patience' + (pct < 30 ? ' low' : '') + '"><div class="fill" style="width:' + pct + '%"></div></div>' +
        '<div class="order-slots">' + slots + '</div></div>';
    }).join('');
  }

  function updatePatienceBars() {
    var cards = document.querySelectorAll('.order-card');
    for (var i = 0; i < cards.length; i++) {
      var o = G.orders[parseInt(cards[i].getAttribute('data-idx'), 10)];
      if (!o) continue;
      var pct = Math.max(0, o.patience / o.patienceMax * 100);
      var fill = cards[i].querySelector('.patience .fill');
      if (fill) fill.style.width = pct + '%';
      cards[i].classList.toggle('urgent', pct < 30);
    }
  }

  function banner(main, sub, ms) {
    var b = $('banner');
    b.innerHTML = main + (sub ? '<small>' + sub + '</small>' : '');
    show(b);
    setTimeout(function () { hide(b); }, ms || 1800);
  }

  function addFloat(x, y, text, color) {
    G.floats.push({ x: x, y: y, text: text, color: color || '#ffd166', life: 1.2 });
  }
  function burst(x, y, color, n) {
    for (var i = 0; i < (n || 14); i++) {
      var a = Math.random() * Math.PI * 2, sp = 60 + Math.random() * 160;
      G.particles.push({ x: x, y: y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, life: 0.6 + Math.random() * 0.4, color: color, size: 3 + Math.random() * 4 });
    }
  }
  function confettiRain() {
    var colors = ['#ff2d55', '#ffd166', '#2ec4b6', '#ff9f1c', '#c77dff', '#52d273'];
    for (var i = 0; i < 70; i++) {
      G.confetti.push({ x: Math.random() * W, y: -20 - Math.random() * 120, vx: (Math.random() - 0.5) * 60, vy: 90 + Math.random() * 140, life: 2.2, color: colors[i % colors.length], w: 6 + Math.random() * 6, h: 4 + Math.random() * 6, rot: Math.random() * Math.PI });
    }
  }

  /* ---------------- Orders ---------------- */
  function spawnOrder() {
    var dishIdx = Math.floor(Math.random() * DISHES.length);
    var max = patienceSecs(G.wave);
    G.orders.push({ dishIdx: dishIdx, progress: 0, patience: max, patienceMax: max });
    renderOrders();
  }

  function loseHeart(reason) {
    G.lives -= 1;
    G.dishesNoMistake = 0;
    G.shake = 10; G.flashRed = 0.35;
    updateHUD();
    if (G.lives <= 0) gameOver();
  }

  function serveDish(orderIdx) {
    var o = G.orders[orderIdx];
    var mult = comboMult();
    var pts = 500 * mult;
    G.score += pts;
    G.dishesServed += 1;
    G.servedInWave += 1;
    G.dishesNoMistake += 1;
    var newMult = comboMult();
    if (newMult > G.maxCombo) G.maxCombo = newMult;
    sfx('order');
    confettiRain();
    burst(G.vendorX, H - 130, '#ffd166', 22);
    addFloat(G.vendorX, H - 170, '+' + pts + (mult > 1 ? '  x' + mult : ''), '#ffd166');
    addFloat(G.vendorX, H - 200, 'SERVED! 🍜', '#2ec4b6');
    G.orders.splice(orderIdx, 1);
    renderOrders();
    updateHUD();
    if (G.servedInWave >= waveQuota(G.wave)) waveComplete();
    else G.orderTimer = 1.0;
  }

  function waveComplete() {
    var bonus = 100 * G.wave;
    G.score += bonus;
    sfx('wave');
    banner('RUSH HOUR ' + G.wave + ' DONE!', 'Bonus +' + bonus + ' - Wave ' + (G.wave + 1) + ' busier, faster!', 2200);
    G.wave += 1;
    G.servedInWave = 0;
    G.ingredients = [];
    G.orders = [];
    G.orderTimer = 1.2;
    updateHUD();
  }

  function resolveCatch(ing) {
    // 1. The next ingredient of a waiting dish (oldest order first)
    for (var i = 0; i < G.orders.length; i++) {
      var o = G.orders[i];
      var dish = DISHES[o.dishIdx];
      if (dish.recipe[o.progress] === ing.key) {
        o.progress += 1;
        var pts = 50 * comboMult();
        G.score += pts;
        sfx('catch');
        burst(ing.x, ing.y, INGREDIENTS[ing.key].color, 14);
        addFloat(ing.x, ing.y - 20, '+' + pts, '#ffd166');
        renderOrders();
        updateHUD();
        if (o.progress >= dish.recipe.length) serveDish(i);
        return 'correct';
      }
    }
    // 2. Right ingredient but wrong order: no points, no heart lost, streak broken
    for (var j = 0; j < G.orders.length; j++) {
      var dish2 = DISHES[G.orders[j].dishIdx];
      if (dish2.recipe.indexOf(ing.key) !== -1) {
        G.dishesNoMistake = 0;
        G.shake = 4;
        addFloat(ing.x, ing.y - 20, 'WRONG ORDER!', '#ff9f1c');
        renderOrders(); updateHUD();
        return 'wrong-order';
      }
    }
    // 3. Totally wrong: no dish needs it -> lose 1 heart, combo broken
    sfx('wrong');
    addFloat(ing.x, ing.y - 20, 'WRONG! -1 HEART', '#ff2d55');
    burst(ing.x, ing.y, '#ff2d55', 12);
    loseHeart('wrong-ingredient');
    return 'wrong';
  }

  /* ---------------- Spawning ingredients ---------------- */
  function spawnIngredient() {
    var types = unlockedTypes(G.wave);
    var key;
    if (G.orders.length && Math.random() < 0.65) {
      // Prefer the next ingredient of a waiting dish
      var o = G.orders[Math.floor(Math.random() * G.orders.length)];
      key = DISHES[o.dishIdx].recipe[o.progress];
    } else {
      key = types[Math.floor(Math.random() * types.length)];
    }
    var speed = fallSpeed(G.wave) * (0.85 + Math.random() * 0.5);
    G.ingredients.push({
      key: key, x: 60 + Math.random() * (W - 120),
      y: -30, vy: speed, r: 30, rot: Math.random() * Math.PI * 2, vrot: (Math.random() - 0.5) * 1.2
    });
  }

  /* ---------------- Drawing ---------------- */
  function drawBackground() {
    var g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#241040'); g.addColorStop(0.6, '#1d0b33'); g.addColorStop(1, '#160a24');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    // Strings of red and yellow lanterns along both sides
    for (var i = 0; i < 7; i++) {
      var x = 30 + i * 34;
      ctx.save(); ctx.globalAlpha = 0.9;
      ctx.strokeStyle = '#3d2358'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, 26 + (i % 3) * 8); ctx.stroke();
      ctx.fillStyle = i % 2 ? '#ff2d55' : '#ff9f1c';
      ctx.shadowColor = i % 2 ? '#ff2d55' : '#ff9f1c'; ctx.shadowBlur = 16;
      ctx.beginPath(); ctx.ellipse(x, 44 + (i % 3) * 8, 13, 17, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffd166'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('🏮', x, 50 + (i % 3) * 8);
      ctx.restore();
    }
    // Distant houses, dimmed
    ctx.fillStyle = 'rgba(10, 4, 22, 0.85)';
    ctx.fillRect(0, H - 150, W, 150);
    ctx.fillStyle = '#ffd166';
    for (var wnd = 0; wnd < 26; wnd++) {
      ctx.globalAlpha = 0.25 + ((wnd * 37) % 10) / 10 * 0.35;
      ctx.fillRect(30 + (wnd * 37) % (W - 60), H - 140 + (wnd % 5) * 22, 8, 10);
    }
    ctx.globalAlpha = 1;
    // Stars / fireflies
    ctx.fillStyle = '#ffe9a8';
    for (var s = 0; s < 40; s++) {
      ctx.globalAlpha = 0.3 + 0.5 * Math.abs(Math.sin(G.time * 0.7 + s));
      ctx.fillRect((s * 173) % W, (s * 97) % 180 + 20, 2, 2);
    }
    ctx.globalAlpha = 1;
  }

  function drawVendor() {
    var x = G.vendorX, baseY = H - 8;
    // The stall: red and yellow striped awning
    ctx.save();
    for (var i = 0; i < 8; i++) {
      ctx.fillStyle = i % 2 ? '#ff2d55' : '#ffd166';
      ctx.fillRect(x - 95 + i * 24, baseY - 96, 24, 18);
    }
    // Stall counter
    ctx.fillStyle = '#7a4a21';
    ctx.fillRect(x - 95, baseY - 78, 190, 70);
    ctx.fillStyle = '#a86a33';
    ctx.fillRect(x - 95, baseY - 78, 190, 8);
    // The cook: face clearly visible above the tray
    ctx.font = '44px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🧑‍🍳', x, baseY - 156);
    // Golden tray in front
    ctx.fillStyle = '#ffd166';
    ctx.shadowColor = '#ff9f1c'; ctx.shadowBlur = 14;
    roundRect(x - 62, baseY - 132, 124, 16, 8); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#b8860b';
    ctx.fillRect(x - 62, baseY - 118, 124, 4);
    ctx.restore();
    // Steam
    ctx.save(); ctx.globalAlpha = 0.25;
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 3;
    for (var s2 = 0; s2 < 3; s2++) {
      ctx.beginPath();
      var sx = x - 40 + s2 * 40;
      ctx.moveTo(sx, baseY - 130);
      ctx.bezierCurveTo(sx + 8, baseY - 155, sx - 8, baseY - 170, sx + 4, baseY - 195);
      ctx.stroke();
    }
    ctx.restore();
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawIngredient(ing) {
    var d = INGREDIENTS[ing.key];
    ctx.save();
    ctx.translate(ing.x, ing.y);
    ctx.rotate(Math.sin(ing.rot) * 0.12);
    ctx.shadowColor = d.color; ctx.shadowBlur = 18;
    ctx.fillStyle = 'rgba(20, 8, 38, 0.92)';
    ctx.beginPath(); ctx.arc(0, 0, ing.r, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 3; ctx.strokeStyle = d.color;
    ctx.beginPath(); ctx.arc(0, 0, ing.r, 0, Math.PI * 2); ctx.stroke();
    ctx.font = '34px serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(d.emoji, 0, 2);
    ctx.font = 'bold 12px sans-serif'; ctx.fillStyle = '#fff';
    ctx.fillText(d.name, 0, ing.r + 14);
    ctx.restore();
  }

  function draw() {
    ctx.save();
    if (G.shake > 0) {
      ctx.translate((Math.random() - 0.5) * G.shake, (Math.random() - 0.5) * G.shake);
    }
    drawBackground();
    // Falling ingredients
    for (var i = 0; i < G.ingredients.length; i++) drawIngredient(G.ingredients[i]);
    drawVendor();
    // Explosion particles
    for (var p = 0; p < G.particles.length; p++) {
      var pt = G.particles[p];
      ctx.globalAlpha = Math.max(0, pt.life);
      ctx.fillStyle = pt.color;
      ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.size, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Confetti
    for (var c = 0; c < G.confetti.length; c++) {
      var cf = G.confetti[c];
      ctx.save(); ctx.translate(cf.x, cf.y); ctx.rotate(cf.rot);
      ctx.globalAlpha = Math.max(0, Math.min(1, cf.life));
      ctx.fillStyle = cf.color; ctx.fillRect(-cf.w / 2, -cf.h / 2, cf.w, cf.h);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
    // Floating text
    ctx.textAlign = 'center';
    for (var f = 0; f < G.floats.length; f++) {
      var fl = G.floats[f];
      ctx.globalAlpha = Math.max(0, Math.min(1, fl.life));
      ctx.font = '900 22px sans-serif';
      ctx.fillStyle = fl.color;
      ctx.shadowColor = fl.color; ctx.shadowBlur = 10;
      ctx.fillText(fl.text, fl.x, fl.y);
      ctx.shadowBlur = 0;
    }
    ctx.globalAlpha = 1;
    ctx.restore();
    // Red flash on a wrong catch
    if (G.flashRed > 0) {
      ctx.fillStyle = 'rgba(255, 45, 85,' + (G.flashRed * 0.5) + ')';
      ctx.fillRect(0, 0, W, H);
    }
  }

  /* ---------------- Update ---------------- */
  function update(dt) {
    G.time += dt;
    if (G.shake > 0) G.shake = Math.max(0, G.shake - dt * 30);
    if (G.flashRed > 0) G.flashRed = Math.max(0, G.flashRed - dt);
    // Particles + confetti + floating text
    for (var i = G.particles.length - 1; i >= 0; i--) {
      var p = G.particles[i];
      p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 220 * dt; p.life -= dt;
      if (p.life <= 0) G.particles.splice(i, 1);
    }
    for (var c = G.confetti.length - 1; c >= 0; c--) {
      var cf = G.confetti[c];
      cf.x += cf.vx * dt; cf.y += cf.vy * dt; cf.rot += dt * 3; cf.life -= dt;
      if (cf.life <= 0 || cf.y > H + 20) G.confetti.splice(c, 1);
    }
    for (var f = G.floats.length - 1; f >= 0; f--) {
      G.floats[f].y -= 55 * dt; G.floats[f].life -= dt;
      if (G.floats[f].life <= 0) G.floats.splice(f, 1);
    }
    if (G.state !== 'playing' || G.demoMode) return;

    // Move the tray: mouse tracks almost instantly, keys are fast
    var speed = 950;
    if (keys.left) G.vendorTargetX -= speed * dt;
    if (keys.right) G.vendorTargetX += speed * dt;
    G.vendorTargetX = Math.max(70, Math.min(W - 70, G.vendorTargetX));
    // Mouse: sticks to the target; keys: same speed
    G.vendorX += (G.vendorTargetX - G.vendorX) * Math.min(1, dt * 22);

    // Spawn ingredients
    G.spawnTimer -= dt;
    if (G.spawnTimer <= 0) { spawnIngredient(); G.spawnTimer = spawnInterval(G.wave); }

    // New orders
    G.orderTimer -= dt;
    if (G.orderTimer <= 0 && G.orders.length < maxOrders(G.wave)) {
      spawnOrder();
      G.orderTimer = 2.5;
    }

    // Customer patience drains
    for (var oi = G.orders.length - 1; oi >= 0; oi--) {
      var o = G.orders[oi];
      o.patience -= dt;
      if (o.patience <= 0) {
        G.orders.splice(oi, 1);
        renderOrders();
        sfx('leave');
        addFloat(W / 2, 130, 'CUSTOMER LEFT! -1 HEART 😤', '#ff2d55');
        loseHeart('customer-left');
        if (G.state !== 'playing') return;
        G.orderTimer = 1.0;
      }
    }
    updatePatienceBars();

    // Falling ingredients + catching
    var trayY = H - 132, trayHalf = 62;
    for (var ii = G.ingredients.length - 1; ii >= 0; ii--) {
      var ing = G.ingredients[ii];
      ing.y += ing.vy * dt;
      ing.rot += ing.vrot * dt;
      if (ing.y + ing.r >= trayY - 6 && ing.y < trayY + 24 && Math.abs(ing.x - G.vendorX) < trayHalf + ing.r * 0.6) {
        G.ingredients.splice(ii, 1);
        resolveCatch(ing);
        if (G.state !== 'playing') return;
        continue;
      }
      if (ing.y - ing.r > H) G.ingredients.splice(ii, 1);
    }
  }

  /* ---------------- Controls ---------------- */
  var keys = { left: false, right: false };
  window.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') { keys.left = true; e.preventDefault(); }
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') { keys.right = true; e.preventDefault(); }
    if (e.key === 'Enter') {
      if (G.state === 'menu' || G.state === 'over') startGame();
      else if (G.state === 'paused') resumeGame();
    }
    if (e.key === 'p' || e.key === 'P') {
      if (G.state === 'playing') pauseGame();
      else if (G.state === 'paused') resumeGame();
    }
    if (e.key === 'm' || e.key === 'M') {
      G.muted = !G.muted;
      $('soundState').textContent = G.muted ? 'OFF' : 'ON';
    }
  });
  window.addEventListener('keyup', function (e) {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = false;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = false;
  });
  canvas.addEventListener('mousemove', function (e) {
    var rect = canvas.getBoundingClientRect();
    var x = (e.clientX - rect.left) * (W / rect.width);
    G.vendorTargetX = Math.max(70, Math.min(W - 70, x));
  });
  canvas.addEventListener('mousedown', function () {
    // Click is also a way to play: the tray jumps to the click position
    G.vendorX = G.vendorTargetX;
  });

  function startGame() {
    G.state = 'playing';
    G.score = 0; G.wave = 1; G.lives = 3;
    G.dishesServed = 0; G.servedInWave = 0;
    G.dishesNoMistake = 0; G.maxCombo = 1;
    G.ingredients = []; G.particles = []; G.confetti = []; G.floats = [];
    G.orders = []; G.spawnTimer = 0.5; G.orderTimer = 0.3;
    G.vendorX = W / 2; G.vendorTargetX = W / 2;
    audio();
    hide($('startScreen')); hide($('overScreen')); hide($('pauseScreen')); hide($('banner'));
    renderOrders(); updateHUD();
    spawnOrder();
  }
  function pauseGame() {
    G.state = 'paused';
    show($('pauseScreen'));
  }
  function resumeGame() {
    G.state = 'playing';
    hide($('pauseScreen'));
  }
  function gameOver() {
    G.state = 'over';
    sfx('over');
    if (G.score > G.hiScore) {
      G.hiScore = G.score;
      try { localStorage.setItem('nmr-hiscore', String(G.hiScore)); } catch (e) {}
    }
    $('finalScore').textContent = G.score;
    $('finalWave').textContent = G.wave;
    $('finalDishes').textContent = G.dishesServed;
    $('finalCombo').textContent = 'x' + G.maxCombo;
    updateHUD();
    show($('overScreen'));
  }

  $('startBtn').addEventListener('click', startGame);
  $('againBtn').addEventListener('click', startGame);
  $('resumeBtn').addEventListener('click', resumeGame);

  /* ---------------- Demo for screenshots / tests ---------------- */
  function demoSetup(mode) {
    G.demoMode = true;
    G.state = 'playing';
    hide($('startScreen')); hide($('overScreen')); hide($('pauseScreen'));
    G.ingredients = []; G.particles = []; G.confetti = []; G.floats = [];
    if (mode === 'mid') {
      G.score = 1350; G.wave = 2; G.lives = 3; G.dishesServed = 3; G.dishesNoMistake = 1; G.maxCombo = 1;
      G.orders = [
        { dishIdx: 0, progress: 1, patience: 18, patienceMax: 24 },
        { dishIdx: 1, progress: 0, patience: 12, patienceMax: 22 }
      ];
      G.ingredients = [
        { key: 'tom', x: 300, y: 200, vy: 0, r: 30, rot: 0.2, vrot: 0 },
        { key: 'rau', x: 480, y: 300, vy: 0, r: 30, rot: -0.3, vrot: 0 },
        { key: 'mi', x: 650, y: 170, vy: 0, r: 30, rot: 0.1, vrot: 0 },
        { key: 'ot', x: 200, y: 350, vy: 0, r: 30, rot: 0, vrot: 0 },
        { key: 'trung', x: 780, y: 290, vy: 0, r: 30, rot: 0.4, vrot: 0 }
      ];
      G.vendorX = 480; G.vendorTargetX = 480;
    } else if (mode === 'combo') {
      G.score = 5010; G.wave = 5; G.lives = 2; G.dishesServed = 11; G.dishesNoMistake = 6; G.maxCombo = 3;
      G.orders = [
        { dishIdx: 3, progress: 2, patience: 10, patienceMax: 16 },
        { dishIdx: 0, progress: 1, patience: 7, patienceMax: 16 },
        { dishIdx: 4, progress: 0, patience: 13, patienceMax: 16 }
      ];
      G.ingredients = [
        { key: 'rau', x: 260, y: 180, vy: 0, r: 30, rot: 0.2, vrot: 0 },
        { key: 'gia', x: 420, y: 280, vy: 0, r: 30, rot: -0.2, vrot: 0 },
        { key: 'tom', x: 600, y: 150, vy: 0, r: 30, rot: 0, vrot: 0 },
        { key: 'hanh', x: 740, y: 250, vy: 0, r: 30, rot: 0.3, vrot: 0 },
        { key: 'ot', x: 150, y: 220, vy: 0, r: 30, rot: 0, vrot: 0 },
        { key: 'mi', x: 850, y: 340, vy: 0, r: 30, rot: 0, vrot: 0 }
      ];
      G.vendorX = 420; G.vendorTargetX = 420;
      confettiRain();
      banner('COMBO x3! 🔥', '6 dishes in a row, no mistakes', 3000);
    } else if (mode === 'over') {
      G.state = 'over';
      G.score = 3250; G.wave = 4; G.lives = 0; G.dishesServed = 12; G.dishesNoMistake = 0; G.maxCombo = 3;
      G.orders = [];
      $('finalScore').textContent = '3250';
      $('finalWave').textContent = '4';
      $('finalDishes').textContent = '12';
      $('finalCombo').textContent = 'x3';
      show($('overScreen'));
    }
    renderOrders();
    updateHUD();
  }

  var params = new URLSearchParams(window.location.search);
  var demo = params.get('demo');
  if (demo) demoSetup(demo);
  else { renderOrders(); updateHUD(); }

  /* ---------------- Vong lap chinh ---------------- */
  var last = performance.now();
  function loop(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);

  /* Expose cho test tu dong */
  window.__game = {
    get state() { return G.state; },
    get score() { return G.score; },
    get wave() { return G.wave; },
    get lives() { return G.lives; },
    get dishesServed() { return G.dishesServed; },
    get comboMult() { return comboMult(); },
    get maxCombo() { return G.maxCombo; },
    get orders() { return G.orders.map(function (o) { return { dish: DISHES[o.dishIdx].name, progress: o.progress, patience: Math.round(o.patience) }; }); },
    get ingredients() { return G.ingredients.length; },
    get vendorX() { return Math.round(G.vendorX); },
    nextNeeded: function () {
      if (!G.orders.length) return null;
      var o = G.orders[0];
      return { key: DISHES[o.dishIdx].recipe[o.progress], dish: DISHES[o.dishIdx].name, progress: o.progress };
    },
    ingredientAt: function (key) {
      for (var i = 0; i < G.ingredients.length; i++) {
        if (G.ingredients[i].key === key) return { x: Math.round(G.ingredients[i].x), y: Math.round(G.ingredients[i].y) };
      }
      return null;
    },
    allIngredients: function () {
      return G.ingredients.map(function (ing) { return { key: ing.key, x: Math.round(ing.x), y: Math.round(ing.y) }; });
    },
    // Test-only hook: call the catch handler (resolveCatch) directly with a
    // given ingredient, to verify the logic branches (correct / wrong order /
    // wrong) without depending on falling physics. The physical catch path
    // (tray collision) calls this same function and was tested live.
    testResolve: function (key) {
      if (G.state !== 'playing') return null;
      return resolveCatch({ key: key, x: G.vendorX, y: H - 140 });
    }
  };
})();
