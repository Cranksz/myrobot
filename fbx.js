/* ======================================================================
 * fbx.txt — GitHub /assets/*.fbx Discovery, Retargeted Inspiration Extractor,
 *   & Goal-Blended Action Helper (Never blindly grabs empty air!)
 * ====================================================================== */
(function () {
  const APP = window.APP || (window.APP = {});
  const THREE = APP.THREE;
  if (!THREE || !APP.fbxLoader) return;

  const fbxState = {
    catalog: [],       // [{ name, url, tags }]
    clipCache: new Map(), // name -> { duration, frames }
    spawned: [],
    scanned: false
  };

  const INTENT_SYNONYMS = {
    grab:   ['grab', 'pickup', 'pick', 'take', 'grasp', 'reach', 'catch', 'hold'],
    wave:   ['wave', 'hello', 'hi', 'greet', 'salute'],
    walk:   ['walk', 'step', 'stroll', 'march', 'run', 'jog'],
    kick:   ['kick', 'foot', 'punt'],
    dance:  ['dance', 'boogie', 'groove', 'party'],
    jump:   ['jump', 'cheer', 'celebrate', 'victory', 'happy'],
    bow:    ['bow', 'nod', 'agree', 'polite'],
    throw:  ['throw', 'toss', 'pitch', 'fling'],
    push:   ['push', 'shove', 'poke', 'hit', 'punch'],
    sit:    ['sit', 'crouch', 'squat', 'kneel']
  };

  function inferTags(filename) {
    const base = filename.toLowerCase().replace(/\.fbx$/i, '');
    const tokens = base.split(/[^a-z0-9]+/).filter(Boolean);
    const tags = new Set(tokens);
    for (const [group, words] of Object.entries(INTENT_SYNONYMS)) {
      if (words.some((w) => base.includes(w))) {
        tags.add(group);
        words.forEach((w) => tags.add(w));
      }
    }
    return Array.from(tags);
  }

  async function scanAssetsFolder() {
    const cfg = APP.getConfig ? APP.getConfig() : {};
    const repo = cfg.ghRepo;
    const found = [];

    if (repo && repo.includes('/')) {
      try {
        const headers = { Accept: 'application/vnd.github+json' };
        if (cfg.ghToken) headers.Authorization = `Bearer ${cfg.ghToken}`;
        const res = await fetch(`https://api.github.com/repos/${repo}/contents/assets`, { headers });
        if (res.ok) {
          const items = await res.json();
          if (Array.isArray(items)) {
            for (const item of items) {
              if (item.type === 'file' && /\.fbx$/i.test(item.name)) {
                found.push({
                  name: item.name,
                  url: `./assets/${encodeURIComponent(item.name)}`,
                  tags: inferTags(item.name)
                });
              }
            }
          }
        }
      } catch (e) {
        console.warn('[fbx.txt] GitHub assets scan failed:', e.message);
      }
    }

    fbxState.catalog = found;
    fbxState.scanned = true;
    console.log(`[fbx.txt] Discovered ${found.length} FBX animation(s):`, found.map((f) => f.name));
    return found;
  }

  function findBestMatch(query) {
    const q = String(query || '').toLowerCase();
    const qTokens = q.split(/[^a-z0-9]+/).filter(Boolean);
    const expanded = new Set(qTokens);
    for (const [group, words] of Object.entries(INTENT_SYNONYMS)) {
      if (words.some((w) => q.includes(w))) words.forEach((w) => expanded.add(w));
    }

    let best = null, bestScore = 0;
    for (const entry of fbxState.catalog) {
      let score = 0;
      const base = entry.name.toLowerCase().replace(/\.fbx$/i, '');
      if (q.includes(base) || base.includes(q)) score += 5;
      for (const tag of entry.tags) {
        if (expanded.has(tag)) score += 2;
        if (qTokens.includes(tag)) score += 2;
      }
      if (score > bestScore) { bestScore = score; best = entry; }
    }
    return bestScore >= 2 ? best : null;
  }

  function canonBone(name) {
    return String(name || '').toLowerCase().replace(/^mixamorig[:_]?/, '').replace(/[^a-z0-9]/g, '');
  }

  // Sample an FBX AnimationClip into scale-normalized, robot-local effector tracks at 20 Hz
  function extractInspirationTracks(fbxObj, clip) {
    fbxObj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(fbxObj);
    const size = new THREE.Vector3(); box.getSize(size);
    const scale = size.y > 0.05 ? (1.68 / size.y) : 1.0;
    fbxObj.scale.multiplyScalar(scale);
    fbxObj.updateMatrixWorld(true);
    box.setFromObject(fbxObj);
    fbxObj.position.y -= box.min.y;
    fbxObj.updateMatrixWorld(true);

    const bones = {};
    fbxObj.traverse((n) => {
      if (n.isBone || n.type === 'Bone') {
        const k = canonBone(n.name);
        if (!bones[k]) bones[k] = n;
      }
    });

    const mixer = new THREE.AnimationMixer(fbxObj);
    const action = mixer.clipAction(clip);
    action.play();

    const duration = Math.max(0.2, Math.min(8.0, clip.duration || 1.5));
    const step = 0.05;
    const frames = [];
    const vHips = new THREE.Vector3(), vSpine = new THREE.Vector3(), vHead = new THREE.Vector3();
    const vLHand = new THREE.Vector3(), vRHand = new THREE.Vector3();
    const vLFoot = new THREE.Vector3(), vRFoot = new THREE.Vector3();
    let restHipsY = 0.94;

    for (let t = 0; t <= duration + 1e-4; t += step) {
      mixer.setTime(Math.min(t, duration));
      fbxObj.updateMatrixWorld(true);

      if (bones.hips) bones.hips.getWorldPosition(vHips); else vHips.set(0, 0.94, 0);
      if (t === 0) restHipsY = Math.max(0.5, vHips.y);
      if (bones.spine2 || bones.spine1 || bones.spine) (bones.spine2 || bones.spine1 || bones.spine).getWorldPosition(vSpine);
      else vSpine.set(0, 1.35, 0);
      if (bones.head) bones.head.getWorldPosition(vHead); else vHead.set(0, 1.65, 0);
      if (bones.lefthand) bones.lefthand.getWorldPosition(vLHand); else vLHand.set(0.24, 0.94, 0.12);
      if (bones.righthand) bones.righthand.getWorldPosition(vRHand); else vRHand.set(-0.24, 0.94, 0.12);
      if (bones.leftfoot) bones.leftfoot.getWorldPosition(vLFoot); else vLFoot.set(0.11, 0.08, 0);
      if (bones.rightfoot) bones.rightfoot.getWorldPosition(vRFoot); else vRFoot.set(-0.11, 0.08, 0);

      // Torso forward & side lean inferred from hips->spine vector
      const sdx = vSpine.x - vHips.x, sdy = Math.max(0.15, vSpine.y - vHips.y), sdz = vSpine.z - vHips.z;
      const leanF = THREE.MathUtils.clamp(Math.atan2(sdz, sdy), -0.4, 0.65);
      const leanS = THREE.MathUtils.clamp(-Math.atan2(sdx, sdy), -0.35, 0.35);
      const crouch = THREE.MathUtils.clamp(restHipsY - vHips.y, -0.05, 0.45);

      const r3 = (v) => [Number(v.x.toFixed(3)), Number(v.y.toFixed(3)), Number(v.z.toFixed(3))];
      frames.push({
        t: Number(t.toFixed(3)),
        crouch: Number(crouch.toFixed(3)),
        leanF: Number(leanF.toFixed(3)),
        leanS: Number(leanS.toFixed(3)),
        hipX: Number(THREE.MathUtils.clamp(vHips.x, -0.28, 0.28).toFixed(3)),
        hipZ: Number(THREE.MathUtils.clamp(vHips.z, -0.25, 0.35).toFixed(3)),
        lArm: r3(vLHand),
        rArm: r3(vRHand),
        lFoot: [Number(vLFoot.x.toFixed(3)), Number(Math.max(0, vLFoot.y - 0.08).toFixed(3)), Number(vLFoot.z.toFixed(3))],
        rFoot: [Number(vRFoot.x.toFixed(3)), Number(Math.max(0, vRFoot.y - 0.08).toFixed(3)), Number(vRFoot.z.toFixed(3))]
      });
    }

    APP.disposeObject3D?.(fbxObj);
    return { duration, frames };
  }

  async function loadAnimationEntry(entry) {
    if (fbxState.clipCache.has(entry.name)) return fbxState.clipCache.get(entry.name);
    const fbxObj = await new Promise((resolve, reject) => {
      APP.fbxLoader.load(entry.url, resolve, undefined, reject);
    });
    const clip = fbxObj.animations && fbxObj.animations[0];
    if (!clip) throw new Error(`${entry.name} contains no animation tracks`);
    const extracted = extractInspirationTracks(fbxObj, clip);
    fbxState.clipCache.set(entry.name, extracted);
    return extracted;
  }

  async function playAsInspiration(intent, goalSpec = {}) {
    if (!fbxState.scanned) await scanAssetsFolder();
    let match = findBestMatch(intent);
    // Also try matching exact filename if user named an fbx directly
    if (!match && /\.fbx$/i.test(intent || '')) {
      match = { name: intent, url: `./assets/${encodeURIComponent(intent)}`, tags: inferTags(intent) };
    }
    if (!match) {
      return {
        found: false,
        available: fbxState.catalog.map((c) => c.name),
        instruction: 'No matching .fbx in /assets/. Improvise this movement directly using improvise_motion and interact_physics!'
      };
    }

    try {
      const tracks = await loadAnimationEntry(match);
      if (APP.ik?.startInspiredAction) {
        APP.ik.startInspiredAction(match.name, tracks, goalSpec);
      }
      APP.appendLog?.('System', `Using ${match.name} as inspiration -> goal: ${goalSpec.objectId || 'expressive'}`);
      return {
        found: true,
        fbx_used: match.name,
        duration: Number(tracks.duration.toFixed(2)),
        blended_with_goal: goalSpec.objectId || 'none'
      };
    } catch (err) {
      console.warn('[fbx.txt] Load failed:', err);
      return {
        found: false,
        error: err.message,
        instruction: 'FBX failed to load; improvise directly using improvise_motion and interact_physics!'
      };
    }
  }

  async function spawnFBX(filename, x = 0.6, y = 0, z = -1.2) {
    const clean = String(filename || '').trim();
    if (!clean) return { ok: false, error: 'Missing filename' };
    const url = clean.startsWith('./') || clean.startsWith('http') ? clean : `./assets/${encodeURIComponent(clean)}`;
    try {
      const obj = await new Promise((resolve, reject) => APP.fbxLoader.load(url, resolve, undefined, reject));
      const box = new THREE.Box3().setFromObject(obj), size = new THREE.Vector3(); box.getSize(size);
      if (size.y > 2.5 || (size.y > 0.01 && size.y < 0.25)) {
        obj.scale.multiplyScalar(1.2 / size.y);
        obj.updateMatrixWorld(true);
        box.setFromObject(obj);
      }
      obj.position.set(Number(x) || 0.6, (Number(y) || 0) - box.min.y, Number(z) || -1.2);
      obj.traverse((c) => { if (c.isMesh) { c.castShadow = true; c.receiveShadow = true; } });
      APP.scene.add(obj);
      let mixer = null;
      if (obj.animations?.length) {
        mixer = new THREE.AnimationMixer(obj);
        mixer.clipAction(obj.animations[0]).play();
      }
      fbxState.spawned.push({ obj, mixer });
      APP.appendLog?.('System', `Spawned ${clean} at (${obj.position.x.toFixed(2)}, ${obj.position.z.toFixed(2)})`);
      return { ok: true, spawned: clean, animated: !!mixer };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  APP.onUpdate((dt) => {
    for (let i = 0; i < fbxState.spawned.length; i++) {
      if (fbxState.spawned[i].mixer) fbxState.spawned[i].mixer.update(dt);
    }
  });

  APP.fbx = {
    scanAssetsFolder,
    listAnimations: () => fbxState.catalog.map((c) => c.name),
    findBestMatch,
    playAsInspiration,
    spawnFBX
  };

  scanAssetsFolder();
})();