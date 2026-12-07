/* ======================================================================
 * ik.txt — Full-Body IK Engine, 10 Interactive Teaching IK Handles,
 *   Xbot BVH Hand/Per-Phalanx Collision, FBX Goal Blending & Walking Gait
 * ====================================================================== */
(function () {
  const APP = window.APP || (window.APP = {});
  const THREE = APP.THREE;
  if (!THREE || !APP.scene) return;

  if (typeof APP._ikCleanup === 'function') {
    try { APP._ikCleanup(); } catch (_) {}
  }

  const FINGER_NAMES = ['thumb', 'index', 'middle', 'ring', 'pinky'];
  const FINGER_SHAPES = {
    relaxed: [0.25, 0.30, 0.35, 0.40, 0.45],
    open:    [0.04, 0.04, 0.04, 0.04, 0.04],
    fist:    [1.15, 1.35, 1.35, 1.35, 1.35],
    point:   [0.95, 0.03, 1.28, 1.32, 1.32],
    pinch:   [0.85, 0.85, 0.25, 0.30, 0.35],
    peace:   [1.05, 0.04, 0.04, 1.30, 1.30]
  };

  // Pre-allocated zero-GC scratch objects (72 fps Quest safe)
  const _v1 = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3();
  const _q1 = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e1 = new THREE.Euler();
  const _up = new THREE.Vector3(0, 1, 0);

  const _aimLF = new THREE.Vector3(), _aimLR = new THREE.Vector3(), _aimLU = new THREE.Vector3();
  const _aimWF = new THREE.Vector3(), _aimWR = new THREE.Vector3(), _aimWU = new THREE.Vector3();
  const _aimML = new THREE.Matrix4(), _aimMW = new THREE.Matrix4(), _aimQ = new THREE.Quaternion(), _aimInvP = new THREE.Quaternion();

  const _ikS = new THREE.Vector3(), _ikE = new THREE.Vector3(), _ikW = new THREE.Vector3();
  const _ikDir = new THREE.Vector3(), _ikOrtho = new THREE.Vector3(), _ikTargetE = new THREE.Vector3();
  const _ikCurDir = new THREE.Vector3(), _ikDesDir = new THREE.Vector3(), _ikPole = new THREE.Vector3();
  const _ikQ1 = new THREE.Quaternion(), _ikInvParentQ = new THREE.Quaternion(), _ikWorldQ = new THREE.Quaternion();

  const _hWrist = new THREE.Vector3(), _hIdxM = new THREE.Vector3(), _hPkyM = new THREE.Vector3(), _hMidM = new THREE.Vector3();
  const _hFwd = new THREE.Vector3(), _hPalm = new THREE.Vector3();
  const _hTmp1 = new THREE.Vector3(), _hTmp2 = new THREE.Vector3(), _hTmp3 = new THREE.Vector3();
  const _hLTarget = new THREE.Vector3(), _hRTarget = new THREE.Vector3();
  const _hLFwd = new THREE.Vector3(), _hLPalm = new THREE.Vector3(), _hRFwd = new THREE.Vector3(), _hRPalm = new THREE.Vector3();

  const _bodyFwd = new THREE.Vector3(), _bodyRight = new THREE.Vector3();
  const _tgtArmL = new THREE.Vector3(), _tgtArmR = new THREE.Vector3();
  const _tgtFootL = new THREE.Vector3(), _tgtFootR = new THREE.Vector3(), _tmpWorld = new THREE.Vector3();
  const _prevArmWL = new THREE.Vector3(), _prevArmWR = new THREE.Vector3();
  const _handVelL = new THREE.Vector3(), _handVelR = new THREE.Vector3();
  const _robHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), pen: 0 };
  const _tempCurls = [0, 0, 0, 0, 0];

  const robot = {
    root: null, ready: false, bones: {}, boneCal: {},
    hipsRestWorldY: 0.94, ankleRestY: 0.08,
    lengths: { lUpper: 0.28, lFore: 0.25, rUpper: 0.28, rFore: 0.25, lThigh: 0.42, lShin: 0.42, rThigh: 0.42, rShin: 0.42 },
    fingerBones: { left: {}, right: {} },

    worldPos: new THREE.Vector3(0, 0, -1.5),
    bodyYaw: 0,
    walkTarget: { active: false, x: 0, z: -1.5, faceYaw: 0, onArrive: null },

    feet: {
      left:  { cur: new THREE.Vector3(0.11, 0.08, -1.5), start: new THREE.Vector3(0.11, 0.08, -1.5), target: new THREE.Vector3(0.11, 0.08, -1.5), stepping: false, t: 0, pitch: 0, toe: 0 },
      right: { cur: new THREE.Vector3(-0.11, 0.08, -1.5), start: new THREE.Vector3(-0.11, 0.08, -1.5), target: new THREE.Vector3(-0.11, 0.08, -1.5), stepping: false, t: 0, pitch: 0, toe: 0 },
      lastMoved: 'right'
    },

    lookTargetName: 'teacher',
    lookTargetPos: new THREE.Vector3(0, 1.55, 0),
    curYaw: 0, curPitch: 0, curRoll: 0,
    isSpeaking: false, audioLevel: 0,

    // Modes: 'idle' | 'imitate' | 'play_clip' | 'improvise' | 'physics_action' | 'reflex_dodge' | 'fbx_inspired' | 'ik_edit'
    mode: 'idle',
    imitateClipName: '', imitateStartMs: 0, imitateFrames: [], lastSampleMs: 0, imitateTouchedObj: null,
    clipName: '', clipData: null, clipTime: 0, clipSpeed: 1, clipAmp: 1, clipOffsets: {},

    improvKeyframes: [], improvIdx: 0, improvElapsed: 0, improvLoop: false, improvHold: false, improvHoldingFinal: false, improvPrev: null,

    // FBX-inspired goal-blended action state
    fbxName: '', fbxTracks: null, fbxTime: 0, fbxSpeed: 1, fbxGoal: null, fbxSide: 'right', fbxGrabbedAtPeak: false,

    physAction: 'none', physPhase: 'approach', physTimer: 0, physSide: 'left',
    physTargetObj: null, physRopeIdx: -1, physDestPos: new THREE.Vector3(), physSpeed: 4.5,

    heldObj: null, heldRopeIdx: -1, heldSide: 'left',
    heldRelPos: new THREE.Vector3(0, 0.02, 0.05),
    heldRelQuat: new THREE.Quaternion(),
    heldFingerAngles: {
      left:  [[1,1,1],[1,1,1],[1,1,1],[1,1,1],[1,1,1]],
      right: [[1,1,1],[1,1,1],[1,1,1],[1,1,1],[1,1,1]]
    },
    heldHistory: [],

    reflexTimer: 0, reflexDirX: 0,
    curHipCrouch: 0, curHipLateral: 0, curHipFore: 0,
    curTorsoLean: new THREE.Vector3(),
    curLArmLocal: new THREE.Vector3(0.24, 0.94, 0.12),
    curRArmLocal: new THREE.Vector3(-0.24, 0.94, 0.12),
    curLFwdLocal: new THREE.Vector3(0, -0.85, 0.52).normalize(), curLPalmLocal: new THREE.Vector3(-0.85, 0, 0.52).normalize(),
    curRFwdLocal: new THREE.Vector3(0, -0.85, 0.52).normalize(), curRPalmLocal: new THREE.Vector3(0.85, 0, 0.52).normalize(),
    curFingerAngles: {
      left:  [[0.25,0.25,0.25],[0.3,0.3,0.3],[0.35,0.35,0.35],[0.4,0.4,0.4],[0.45,0.45,0.45]],
      right: [[0.25,0.25,0.25],[0.3,0.3,0.3],[0.35,0.35,0.35],[0.4,0.4,0.4],[0.45,0.45,0.45]]
    }
  };

  /* =========================================================================
     1. INTERACTIVE 3D IK HANDLES (TEACH, CORRECT GESTURES, EDIT ANIMATIONS)
     ========================================================================= */
  const handlesGroup = new THREE.Group();
  handlesGroup.visible = false;
  APP.scene.add(handlesGroup);

  const HANDLE_SPECS = [
    { id: 'head',        color: 0x38bdf8, radius: 0.042 },
    { id: 'hips',        color: 0xfacc15, radius: 0.048 },
    { id: 'left_hand',   color: 0x34d399, radius: 0.040 },
    { id: 'right_hand',  color: 0x34d399, radius: 0.040 },
    { id: 'left_elbow',  color: 0xfb923c, radius: 0.032 },
    { id: 'right_elbow', color: 0xfb923c, radius: 0.032 },
    { id: 'left_foot',   color: 0xa78bfa, radius: 0.040 },
    { id: 'right_foot',  color: 0xa78bfa, radius: 0.040 },
    { id: 'left_knee',   color: 0xf472b6, radius: 0.032 },
    { id: 'right_knee',  color: 0xf472b6, radius: 0.032 }
  ];

  const ikHandles = {};
  const ikHandleMeshes = [];
  HANDLE_SPECS.forEach((spec) => {
    const mat = new THREE.MeshStandardMaterial({
      color: spec.color, emissive: spec.color, emissiveIntensity: 0.55,
      transparent: true, opacity: 0.85, roughness: 0.25
    });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(spec.radius, 14, 12), mat);
    mesh.renderOrder = 15;
    handlesGroup.add(mesh);
    ikHandleMeshes.push(mesh);
    ikHandles[spec.id] = {
      id: spec.id, mesh, mat, baseColor: spec.color,
      grabbed: false, overrideActive: false,
      worldPos: new THREE.Vector3(), hasQuat: false, worldQuat: new THREE.Quaternion()
    };
  });

  function setHandlesVisible(vis) {
    handlesGroup.visible = !!vis;
    if (vis) syncHandlesToBones();
    APP.appendLog?.('System', `IK Handles: ${vis ? 'VISIBLE (pinch/drag to teach poses!)' : 'HIDDEN'}`);
  }
  function toggleHandles() { setHandlesVisible(!handlesGroup.visible); return handlesGroup.visible; }

  function syncHandlesToBones() {
    if (!robot.ready || !handlesGroup.visible) return;
    const b = robot.bones;
    const snap = (id, bone, ox = 0, oy = 0, oz = 0) => {
      const h = ikHandles[id];
      if (!h || h.grabbed || !bone) return;
      bone.getWorldPosition(_v1);
      h.mesh.position.set(_v1.x + ox, _v1.y + oy, _v1.z + oz);
      if (!h.overrideActive) h.worldPos.copy(h.mesh.position);
    };
    snap('head', b.head, 0, 0.14, 0.06);
    snap('hips', b.hips);
    snap('left_hand', b.lefthand);
    snap('right_hand', b.righthand);
    snap('left_elbow', b.leftforearm);
    snap('right_elbow', b.rightforearm);
    snap('left_foot', b.leftfoot);
    snap('right_foot', b.rightfoot);
    snap('left_knee', b.leftleg);
    snap('right_knee', b.rightleg);
  }

  function tryGrabHandle(worldPos, handQuat) {
    if (!handlesGroup.visible) return null;
    let best = null, bestDist = 0.11;
    for (const h of Object.values(ikHandles)) {
      const d = worldPos.distanceTo(h.mesh.position);
      if (d < bestDist) { bestDist = d; best = h; }
    }
    if (best) {
      best.grabbed = true; best.overrideActive = true;
      best.mat.emissiveIntensity = 1.4;
      best.worldPos.copy(best.mesh.position);
      if (handQuat) { best.hasQuat = true; best.worldQuat.copy(handQuat); }
      robot.mode = 'ik_edit';
    }
    return best;
  }

  function raycastHandles(raycaster) {
    if (!handlesGroup.visible) return null;
    const hits = raycaster.intersectObjects(ikHandleMeshes, false);
    if (!hits.length) return null;
    const h = Object.values(ikHandles).find((item) => item.mesh === hits[0].object) || null;
    if (h) { h.grabbed = true; h.overrideActive = true; h.mat.emissiveIntensity = 1.4; robot.mode = 'ik_edit'; }
    return h;
  }

  function moveHandle(handle, worldPos, optQuat) {
    if (!handle) return;
    handle.worldPos.copy(worldPos);
    handle.mesh.position.copy(worldPos);
    if (optQuat) { handle.hasQuat = true; handle.worldQuat.copy(optQuat); }
    robot.mode = 'ik_edit';
  }

  function releaseHandle(handle) {
    if (!handle) return;
    handle.grabbed = false;
    handle.mat.emissiveIntensity = 0.55;
    const lp = worldToRobotLocal(handle.worldPos.x, handle.worldPos.y, handle.worldPos.z, _v1);
    const msg = `Teacher dragged IK handle [${handle.id}] to robot-local (${lp.x.toFixed(2)}, ${lp.y.toFixed(2)}, ${lp.z.toFixed(2)}).`;
    APP.drawSubtitleBanner(`Adjusted ${handle.id}`, 'IK Teaching Edit', '#facc15');
    APP.notifyWorldEvent?.(msg);
  }

  function clearHandleOverrides() {
    for (const h of Object.values(ikHandles)) {
      h.grabbed = false; h.overrideActive = false; h.hasQuat = false; h.mat.emissiveIntensity = 0.55;
    }
  }

  /* =========================================================================
     2. RIG CALIBRATION, WORLD-SPACE AIMBONE & 2-BONE IK
     ========================================================================= */
  function canonKey(name) { return name.toLowerCase().replace(/^mixamorig[:_]?/, '').replace(/[^a-z0-9]/g, ''); }

  function aimBoneWorld(bone, localDir, localUp, targetDirW, targetUpW) {
    if (!bone || !bone.parent || !localDir || !localUp) return;
    _aimLF.copy(localDir).normalize();
    _aimLR.crossVectors(localUp, _aimLF); if (_aimLR.lengthSq() < 1e-6) _aimLR.set(1, 0, 0); _aimLR.normalize();
    _aimLU.crossVectors(_aimLF, _aimLR).normalize();

    _aimWF.copy(targetDirW).normalize();
    _aimWR.crossVectors(targetUpW, _aimWF);
    if (_aimWR.lengthSq() < 1e-6) { _v4.set(0, Math.abs(_aimWF.y) < 0.9 ? 1 : 0, Math.abs(_aimWF.y) < 0.9 ? 0 : 1); _aimWR.crossVectors(_v4, _aimWF); }
    _aimWR.normalize(); _aimWU.crossVectors(_aimWF, _aimWR).normalize();

    _aimMW.makeBasis(_aimWR, _aimWU, _aimWF);
    _aimML.makeBasis(_aimLR, _aimLU, _aimLF).transpose();
    _aimMW.multiply(_aimML);
    _aimQ.setFromRotationMatrix(_aimMW);

    bone.parent.updateMatrixWorld(true);
    bone.parent.getWorldQuaternion(_aimInvP).invert();
    bone.quaternion.copy(_aimInvP).multiply(_aimQ);
    bone.updateMatrixWorld(true);
  }

  function calibrateBoneAim(bone, dirW, upW) {
    if (!bone) return;
    bone.updateMatrixWorld(true);
    bone.getWorldQuaternion(_q1).invert();
    const d = dirW.clone().normalize().applyQuaternion(_q1).normalize();
    const u = upW.clone().addScaledVector(dirW, -upW.dot(dirW));
    if (u.lengthSq() < 1e-5) u.set(0, 0, 1);
    u.normalize().applyQuaternion(_q1).normalize();
    robot.boneCal[canonKey(bone.name)] = { dirLocal: d, upLocal: u };
  }

  function initRobot(model) {
    if (!model || robot.root === model) return;
    robot.root = model;
    robot.root.position.set(0, 0, 0); // Xbot root stays at origin; worldPos moves hips accurately in world space!
    robot.bones = {}; robot.boneCal = {};

    const reg = (bone) => {
      const k = canonKey(bone.name);
      if (!robot.bones[k]) { bone.userData.restQuat = bone.quaternion.clone(); robot.bones[k] = bone; }
    };
    model.traverse((n) => {
      if (n.isMesh) { n.castShadow = true; n.receiveShadow = true; n.frustumCulled = false; }
      if (n.isBone || n.type === 'Bone') reg(n);
      if (n.isSkinnedMesh && n.skeleton) n.skeleton.bones.forEach(reg);
    });

    model.updateMatrixWorld(true);
    const b = robot.bones;
    const wp = (bone, out) => { if (bone) bone.getWorldPosition(out); return out; };
    const dist = (bA, bB) => { if (!bA || !bB) return 0.26; bA.getWorldPosition(_v1); bB.getWorldPosition(_v2); return Math.max(0.05, _v1.distanceTo(_v2)); };

    robot.lengths.lUpper = dist(b.leftarm, b.leftforearm); robot.lengths.lFore = dist(b.leftforearm, b.lefthand);
    robot.lengths.rUpper = dist(b.rightarm, b.rightforearm); robot.lengths.rFore = dist(b.rightforearm, b.righthand);
    robot.lengths.lThigh = dist(b.leftupleg, b.leftleg); robot.lengths.lShin = dist(b.leftleg, b.leftfoot);
    robot.lengths.rThigh = dist(b.rightupleg, b.rightleg); robot.lengths.rShin = dist(b.rightleg, b.rightfoot);

    if (b.hips) { b.hips.getWorldPosition(_v1); robot.hipsRestWorldY = _v1.y; }
    if (b.leftfoot) { b.leftfoot.getWorldPosition(_v1); robot.ankleRestY = _v1.y; robot.feet.left.cur.set(_v1.x, robot.ankleRestY, robot.worldPos.z); robot.feet.left.start.copy(robot.feet.left.cur); robot.feet.left.target.copy(robot.feet.left.cur); }
    if (b.rightfoot) { b.rightfoot.getWorldPosition(_v1); robot.feet.right.cur.set(_v1.x, robot.ankleRestY, robot.worldPos.z); robot.feet.right.start.copy(robot.feet.right.cur); robot.feet.right.target.copy(robot.feet.right.cur); }

    const fwdZ = new THREE.Vector3(0, 0, 1), upY = new THREE.Vector3(0, 1, 0);
    const dirBetween = (a, c, fb) => (a && c ? wp(c, new THREE.Vector3()).sub(wp(a, new THREE.Vector3())).normalize() : fb.clone());
    if (b.hips) calibrateBoneAim(b.hips, upY, fwdZ);
    if (b.spine) calibrateBoneAim(b.spine, dirBetween(b.spine, b.spine1, upY), fwdZ);
    if (b.spine1) calibrateBoneAim(b.spine1, dirBetween(b.spine1, b.spine2, upY), fwdZ);
    if (b.spine2) calibrateBoneAim(b.spine2, dirBetween(b.spine2, b.neck, upY), fwdZ);
    if (b.neck) calibrateBoneAim(b.neck, dirBetween(b.neck, b.head, upY), fwdZ);
    if (b.head) calibrateBoneAim(b.head, upY, fwdZ);
    if (b.leftshoulder) calibrateBoneAim(b.leftshoulder, dirBetween(b.leftshoulder, b.leftarm, new THREE.Vector3(1, 0, 0)), upY);
    if (b.rightshoulder) calibrateBoneAim(b.rightshoulder, dirBetween(b.rightshoulder, b.rightarm, new THREE.Vector3(-1, 0, 0)), upY);
    if (b.leftfoot) calibrateBoneAim(b.leftfoot, dirBetween(b.leftfoot, b.lefttoebase, fwdZ), upY);
    if (b.rightfoot) calibrateBoneAim(b.rightfoot, dirBetween(b.rightfoot, b.righttoebase, fwdZ), upY);
    if (b.lefttoebase) calibrateBoneAim(b.lefttoebase, fwdZ, upY);
    if (b.righttoebase) calibrateBoneAim(b.righttoebase, fwdZ, upY);

    ['left', 'right'].forEach((side) => {
      const handBone = b[`${side}hand`], idx1 = b[`${side}handindex1`], mid1 = b[`${side}handmiddle1`], pky1 = b[`${side}handpinky1`];
      let dorsalWorld = new THREE.Vector3(0, 1, 0);
      if (handBone && idx1 && mid1 && pky1) {
        handBone.getWorldPosition(_v1); mid1.getWorldPosition(_v2); idx1.getWorldPosition(_v3); pky1.getWorldPosition(_v4);
        const fwd = _v2.clone().sub(_v1).normalize(), across = _v4.clone().sub(_v3).normalize();
        dorsalWorld.crossVectors(fwd, across).normalize();
        if (dorsalWorld.y < 0) dorsalWorld.negate();
        calibrateBoneAim(handBone, fwd, dorsalWorld);
      }
      const palmInward = dorsalWorld.clone().negate();
      robot.fingerBones[side] = {};
      FINGER_NAMES.forEach((fName) => {
        const list = [];
        for (let j = 1; j <= 3; j++) {
          const fBone = b[`${side}hand${fName}${j}`]; if (!fBone) continue;
          const childBone = b[`${side}hand${fName}${j + 1}`] || fBone.children[0]; if (!childBone) continue;
          fBone.getWorldPosition(_v1); childBone.getWorldPosition(_v2);
          const boneDir = _v2.clone().sub(_v1).normalize();
          let curlAxisWorld = new THREE.Vector3().crossVectors(boneDir, palmInward);
          if (fName === 'thumb') curlAxisWorld.addScaledVector(palmInward, 0.35);
          if (curlAxisWorld.lengthSq() < 1e-5) curlAxisWorld.set(0, 0, 1);
          curlAxisWorld.normalize();
          fBone.getWorldQuaternion(_q1);
          const localAxis = curlAxisWorld.clone().applyQuaternion(_q1.clone().invert()).normalize();
          const origQ = fBone.quaternion.clone();
          _q2.setFromAxisAngle(localAxis, 0.4); fBone.quaternion.copy(origQ).multiply(_q2); fBone.updateMatrixWorld(true);
          fBone.getWorldPosition(_v1); childBone.getWorldPosition(_v2);
          const sign = _v2.sub(_v1).normalize().dot(palmInward) >= 0 ? 1 : -1;
          fBone.quaternion.copy(origQ); fBone.updateMatrixWorld(true);
          list.push({ bone: fBone, child: childBone, restQuat: origQ, curlAxis: localAxis, curlSign: sign });
        }
        robot.fingerBones[side][fName] = list;
      });
    });

    robot.ready = true;
    APP.drawSubtitleBanner?.('Full-Body IK + BVH Grasping + IK Handles Ready!', 'Xbot Ready');
  }

  function solveTwoBoneIK(rootBone, midBone, endBone, targetWorldPos, poleWorldDir, l1, l2) {
    if (!rootBone || !midBone || !endBone) return;
    rootBone.quaternion.copy(rootBone.userData.restQuat); midBone.quaternion.copy(midBone.userData.restQuat);
    rootBone.parent.updateMatrixWorld(true);
    rootBone.getWorldPosition(_ikS); midBone.getWorldPosition(_ikE); endBone.getWorldPosition(_ikW);
    _ikDir.subVectors(targetWorldPos, _ikS);
    let dist = _ikDir.length();
    dist = Math.max(Math.abs(l1 - l2) + 0.012, Math.min(l1 + l2 - 0.004, dist));
    if (dist < 1e-5) return;
    _ikDir.normalize();
    _ikOrtho.copy(poleWorldDir).addScaledVector(_ikDir, -poleWorldDir.dot(_ikDir));
    if (_ikOrtho.lengthSq() < 1e-5) _ikOrtho.set(0, 1, 0).addScaledVector(_ikDir, -_ikDir.y);
    _ikOrtho.normalize();
    const cosA = THREE.MathUtils.clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    _ikTargetE.copy(_ikS).addScaledVector(_ikDir, l1 * cosA).addScaledVector(_ikOrtho, l1 * sinA);

    _ikCurDir.subVectors(_ikE, _ikS).normalize(); _ikDesDir.subVectors(_ikTargetE, _ikS).normalize();
    _ikQ1.setFromUnitVectors(_ikCurDir, _ikDesDir);
    rootBone.parent.getWorldQuaternion(_ikInvParentQ).invert();
    rootBone.getWorldQuaternion(_ikWorldQ).premultiply(_ikQ1);
    rootBone.quaternion.copy(_ikInvParentQ).multiply(_ikWorldQ);
    rootBone.updateMatrixWorld(true);

    midBone.getWorldPosition(_ikE); endBone.getWorldPosition(_ikW);
    _ikCurDir.subVectors(_ikW, _ikE).normalize(); _ikDesDir.subVectors(targetWorldPos, _ikE).normalize();
    if (_ikDesDir.lengthSq() < 1e-5) return;
    _ikQ1.setFromUnitVectors(_ikCurDir, _ikDesDir);
    midBone.parent.getWorldQuaternion(_ikInvParentQ).invert();
    midBone.getWorldQuaternion(_ikWorldQ).premultiply(_ikQ1);
    midBone.quaternion.copy(_ikInvParentQ).multiply(_ikWorldQ);
    midBone.updateMatrixWorld(true);
  }

  /* =========================================================================
     3. PER-PHALANX INDIVIDUAL FINGER BVH COLLISION & WRAPPING FOR XBOT
     ========================================================================= */
  function setFingerTargetsFromUniform(side, curls) {
    const arr = robot.curFingerAngles[side];
    for (let f = 0; f < 5; f++) {
      const c = curls[f];
      arr[f][0] = c * 0.80;
      arr[f][1] = c * 1.05;
      arr[f][2] = c * 0.75;
    }
  }

  function parseFingerShapeToTargets(val, side) {
    if (Array.isArray(val) && val.length >= 5) {
      for (let i = 0; i < 5; i++) _tempCurls[i] = THREE.MathUtils.clamp(Number(val[i]) || 0, 0, 1.45);
    } else {
      const p = FINGER_SHAPES[String(val || 'relaxed').toLowerCase()] || FINGER_SHAPES.relaxed;
      for (let i = 0; i < 5; i++) _tempCurls[i] = p[i];
    }
    setFingerTargetsFromUniform(side, _tempCurls);
  }

  function applyFingerBoneAngles(side, angleMatrix) {
    const fMap = robot.fingerBones[side];
    for (let f = 0; f < FINGER_NAMES.length; f++) {
      const list = fMap[FINGER_NAMES[f]]; if (!list) continue;
      for (let j = 0; j < list.length; j++) {
        const item = list[j], ang = angleMatrix[f][j] || 0;
        _ikQ1.setFromAxisAngle(item.curlAxis, ang * item.curlSign);
        item.bone.quaternion.copy(item.restQuat).multiply(_ikQ1);
      }
    }
  }

  // Fit EVERY phalanx independently to the object's BVH surface!
  function fitPerPhalanxToBVH(side, targetEnt) {
    const out = [[1.0,1.0,0.8],[1.1,1.1,0.9],[1.1,1.1,0.9],[1.1,1.1,0.9],[1.1,1.1,0.9]];
    if (!APP.bvh || !targetEnt) return out;
    const fMap = robot.fingerBones[side];

    for (let f = 0; f < FINGER_NAMES.length; f++) {
      const list = fMap[FINGER_NAMES[f]]; if (!list || !list.length) continue;
      let parentStopped = false;
      for (let j = 0; j < list.length; j++) {
        const item = list[j];
        let bestAng = parentStopped ? 0.35 : 1.15;
        for (let a = 0.08; a <= 1.38; a += 0.14) {
          _ikQ1.setFromAxisAngle(item.curlAxis, a * item.curlSign);
          item.bone.quaternion.copy(item.restQuat).multiply(_ikQ1);
          item.bone.updateMatrixWorld(true);
          item.child.getWorldPosition(_v1);
          if (APP.bvh.testMeshContactFast(_v1, 0.0095, targetEnt, _robHit, true)) {
            bestAng = Math.max(0.08, a - 0.04);
            parentStopped = true;
            break;
          }
        }
        _ikQ1.setFromAxisAngle(item.curlAxis, bestAng * item.curlSign);
        item.bone.quaternion.copy(item.restQuat).multiply(_ikQ1);
        item.bone.updateMatrixWorld(true);
        out[f][j] = bestAng;
      }
    }
    return out;
  }

  // Real BVH wrist + palm surface collision for Xbot's free hands (never clips through table, balls, or cubes!)
  function collideRobotHandWithBVH(side, handWorldPos, handVel, dt) {
    if (!APP.bvh) return;
    const allEnts = APP.bvh.getInteractiveEntities();
    for (let i = 0; i < allEnts.length; i++) {
      const ent = allEnts[i];
      if (ent === robot.heldObj) continue; // Don't collide against the object we're already holding
      const col = APP.bvh.getEntityCollider(ent);
      if (!col.parts.length) continue;

      if (APP.bvh.testMeshContactFast(handWorldPos, 0.036, ent, _robHit, true)) {
        const isMovable = ent.grabbable !== false && !ent.meta?.isStatic && !ent.isHeld;
        if (isMovable && robot.mode !== 'physics_action') {
          // Real physical push + spin torque when Xbot's hand bumps a ball or cube!
          const intoObj = _robHit.normal.clone().negate();
          const comp = THREE.MathUtils.clamp(1.5 / (1.5 + col.mass), 0.12, 0.85);
          ent.group.position.addScaledVector(intoObj, _robHit.pen * comp);
          APP.bvh.resolveEntityWorldCollisions(ent, allEnts, 0);
          if (ent.physics?.enabled && ent.physics.vel) {
            const vInto = handVel.dot(intoObj);
            if (vInto > ent.physics.vel.dot(intoObj)) {
              const dv = Math.min(6.0, (vInto - ent.physics.vel.dot(intoObj)) * comp);
              if (dv > 0.02) {
                ent.physics.vel.addScaledVector(intoObj, dv);
                APP.bvh.addEntitySpin(ent, _robHit.point, intoObj.clone().multiplyScalar(dv));
              }
            }
          }
          handWorldPos.addScaledVector(_robHit.normal, _robHit.pen * (1 - comp) + 0.002);
        } else {
          // Stop cleanly on table/object surface!
          handWorldPos.addScaledVector(_robHit.normal, Math.min(0.06, _robHit.pen + 0.003));
        }
      }
    }
    if (handWorldPos.y < 0.04) handWorldPos.y = 0.04;
  }

  /* =========================================================================
     4. COORDINATE HELPERS, WALKING, ACTIONS & FBX INSPIRATION BLENDING
     ========================================================================= */
  function robotLocalToWorld(lx, ly, lz, outVec) {
    const s = Math.sin(robot.bodyYaw), c = Math.cos(robot.bodyYaw);
    return outVec.set(robot.worldPos.x + lx * c + lz * s, ly, robot.worldPos.z - lx * s + lz * c);
  }
  function robotDirToWorld(lx, ly, lz, outVec) {
    const s = Math.sin(robot.bodyYaw), c = Math.cos(robot.bodyYaw);
    return outVec.set(lx * c + lz * s, ly, -lx * s + lz * c).normalize();
  }
  function worldToRobotLocal(wx, wy, wz, outVec) {
    const dx = wx - robot.worldPos.x, dz = wz - robot.worldPos.z, s = Math.sin(robot.bodyYaw), c = Math.cos(robot.bodyYaw);
    return outVec.set(dx * c - dz * s, wy, dx * s + dz * c);
  }

  function applyPalmPresetLocal(palmName, side, outFwdLocal, outPalmLocal) {
    const p = String(palmName || 'inward').toLowerCase(), s = side === 'left' ? 1 : -1;
    if (p === 'up') { outFwdLocal.set(0, 0.1, 0.99).normalize(); outPalmLocal.set(0, 1, 0); }
    else if (p === 'down') { outFwdLocal.set(0, -0.25, 0.96).normalize(); outPalmLocal.set(0, -1, 0); }
    else if (p === 'forward') { outFwdLocal.set(0, 0.95, 0.3).normalize(); outPalmLocal.set(0, -0.2, 0.98).normalize(); }
    else if (p === 'outward') { outFwdLocal.set(s * 0.3, 0.85, 0.4).normalize(); outPalmLocal.set(s, 0, 0.2).normalize(); }
    else { outFwdLocal.set(0, -0.5, 0.86).normalize(); outPalmLocal.set(-s, 0, 0.2).normalize(); }
  }

  function resolveArmTargetLocal(targetSpec, defaultSide, outVec) {
    if (Array.isArray(targetSpec) && targetSpec.length >= 3) {
      return outVec.set(
        THREE.MathUtils.clamp(Number(targetSpec[0]) || 0, -0.65, 0.65),
        THREE.MathUtils.clamp(Number(targetSpec[1]) || 1.0, 0.15, 2.15),
        THREE.MathUtils.clamp(Number(targetSpec[2]) || 0.2, -0.45, 0.72)
      );
    }
    const key = String(targetSpec || 'rest').toLowerCase(), s = defaultSide === 'left' ? 1 : -1;
    if (key === 'wave_high') return outVec.set(s * 0.34, 1.66, 0.24);
    if (key === 'wave_mid')  return outVec.set(s * 0.36, 1.38, 0.28);
    if (key === 'chest')     return outVec.set(s * 0.12, 1.25, 0.24);
    if (key === 'head')      return outVec.set(s * 0.22, 1.68, 0.14);
    if (key === 'out_side')  return outVec.set(s * 0.56, 1.32, 0.08);
    if (key === 'reach_forward') return outVec.set(s * 0.18, 1.18, 0.52);
    if (key === 'sky')       return outVec.set(s * 0.28, 1.92, 0.14);
    if (key === 'teacher_hand') {
      const hR = APP.getHandStateBySide?.('right'), hL = APP.getHandStateBySide?.('left'), h = hR?.isTracked ? hR : hL?.isTracked ? hL : null;
      if (h) return worldToRobotLocal(h.activePinchPos.x, h.activePinchPos.y, h.activePinchPos.z, outVec);
      return outVec.set(s * 0.15, 1.15, 0.52);
    }
    if (key === 'rope') return worldToRobotLocal(APP.rope.pos[7].x, APP.rope.pos[7].y, APP.rope.pos[7].z, outVec);
    const obj = APP.rigidObjects.find((o) => o.id === key || o.id.includes(key));
    if (obj) return worldToRobotLocal(obj.mesh.position.x, obj.mesh.position.y, obj.mesh.position.z, outVec);
    return outVec.set(s * 0.24, 0.94, 0.12);
  }

  function walkTo(targetOrX, optZ = null, onArrive = null) {
    const TABLE = APP.TABLE;
    let tx = 0, tz = -1.5, faceAfter = null;
    if (typeof targetOrX === 'number' && optZ !== null) {
      tx = THREE.MathUtils.clamp(targetOrX, -2.8, 2.8); tz = THREE.MathUtils.clamp(optZ, -3.0, 1.5);
    } else {
      const key = String(targetOrX || 'teacher').toLowerCase();
      if (key === 'teacher' || key === 'user') {
        tx = THREE.MathUtils.clamp(APP.headPos.x + (APP.headPos.x >= 0 ? -0.55 : 0.55), -2.4, 2.4);
        tz = THREE.MathUtils.clamp(APP.headPos.z - 0.85, -2.5, 0.8);
      } else if (key === 'home' || key === 'start') { tx = 0; tz = -1.5; faceAfter = 0; }
      else if (key === 'table_left') { tx = 0.88; tz = -0.65; }
      else if (key === 'table_right') { tx = -0.88; tz = -0.65; }
      else {
        const obj = APP.rigidObjects.find((o) => o.id === key || o.id.includes(key));
        const p = obj ? obj.mesh.position : (key.includes('rope') ? APP.rope.pos[7] : null);
        if (p) {
          const dx = p.x - TABLE.x, dz = p.z - TABLE.z, len = Math.max(0.1, Math.hypot(dx, dz));
          tx = p.x + (dx / len) * 0.48; tz = p.z + (dz / len) * 0.48;
          if (tx > TABLE.minX - 0.18 && tx < TABLE.maxX + 0.18 && tz > TABLE.minZ - 0.18 && tz < TABLE.maxZ + 0.18) {
            tz = p.z <= TABLE.z ? TABLE.minZ - 0.42 : TABLE.maxZ + 0.42; tx = p.x;
          }
          faceAfter = Math.atan2(p.x - tx, p.z - tz);
        }
      }
    }
    if (faceAfter === null) faceAfter = Math.atan2(APP.headPos.x - tx, APP.headPos.z - tz);
    clearHandleOverrides();
    robot.walkTarget.active = true; robot.walkTarget.x = tx; robot.walkTarget.z = tz;
    robot.walkTarget.faceYaw = faceAfter; robot.walkTarget.onArrive = onArrive;
    robot.improvHoldingFinal = false;
    return { status: 'walking', destination: { x: Number(tx.toFixed(2)), z: Number(tz.toFixed(2)) } };
  }

  function releaseRobotHeldItem(applyMomentum = true) {
    if (robot.heldObj) {
      const obj = robot.heldObj;
      obj.isHeld = false; obj.heldBy = null; obj.physics.enabled = true; obj.physics.gravity = true;
      if (applyMomentum && robot.heldHistory.length >= 2) {
        const first = robot.heldHistory[0], last = robot.heldHistory[robot.heldHistory.length - 1];
        const dtSpan = Math.max(0.02, (last.t - first.t) * 0.001);
        obj.physics.vel.copy(last.p).sub(first.p).divideScalar(dtSpan);
        if (obj.physics.vel.length() > 9.0) obj.physics.vel.setLength(9.0);
      } else obj.physics.vel.set(0, -0.05, 0);
      robot.heldObj = null;
    }
    if (robot.heldRopeIdx !== -1) { APP.rope.pinnedBy[robot.heldRopeIdx] = null; robot.heldRopeIdx = -1; }
    robot.heldHistory.length = 0;
  }

  function graspTargetObjectNow(side, targetObj, targetRopeIdx) {
    const b = robot.bones, isLeft = side === 'left';
    if (targetObj) {
      if (targetObj.isHeld && targetObj.heldBy !== 'robot') {
        APP.forceReleaseEntity?.(targetObj);
      }
      targetObj.isHeld = true; targetObj.heldBy = 'robot';
      targetObj.physics.enabled = false; targetObj.physics.vel.set(0, 0, 0);
      robot.heldObj = targetObj;
      robot.heldFingerAngles[side] = fitPerPhalanxToBVH(side, targetObj);
      const handBone = isLeft ? b.lefthand : b.righthand;
      if (handBone) {
        handBone.getWorldQuaternion(_q1).invert(); handBone.getWorldPosition(_v1);
        robot.heldRelPos.copy(targetObj.mesh.position).sub(_v1).applyQuaternion(_q1);
        if (robot.heldRelPos.length() > 0.09) robot.heldRelPos.set(0, 0.02, 0.05);
        robot.heldRelQuat.copy(_q1).multiply(targetObj.mesh.quaternion);
      }
    } else if (targetRopeIdx !== -1) {
      for (let ri = 0; ri < APP.rope.nodes; ri++) { if (APP.rope.pinnedBy[ri] && APP.rope.pinnedBy[ri] !== 'robot') APP.rope.pinnedBy[ri] = null; }
      APP.rope.pinnedBy[targetRopeIdx] = 'robot';
      robot.heldRopeIdx = targetRopeIdx;
      robot.heldFingerAngles[side] = [[1.1,1.2,0.9],[1.2,1.2,1.0],[1.2,1.2,1.0],[1.2,1.2,1.0],[1.2,1.2,1.0]];
    }
    robot.heldSide = side;
    robot.heldHistory = [];
  }

  function startInspiredAction(fbxName, tracks, goalSpec = {}) {
    clearHandleOverrides();
    const objId = String(goalSpec.objectId || '').toLowerCase();
    let targetObj = null, targetRopeIdx = -1, targetWorldPos = null;
    if (objId.includes('rope')) { targetRopeIdx = 7; targetWorldPos = APP.rope.pos[7]; }
    else if (objId) {
      targetObj = APP.rigidObjects.find((o) => o.id === objId || o.id.includes(objId)) || null;
      if (targetObj) targetWorldPos = targetObj.mesh.position;
    }

    const launch = () => {
      robot.fbxName = fbxName;
      robot.fbxTracks = tracks;
      robot.fbxTime = 0;
      robot.fbxSpeed = Number(goalSpec.speed) || 1.0;
      robot.fbxGoal = { objectId: objId || null, targetObj, targetRopeIdx };
      robot.fbxGrabbedAtPeak = false;
      if (targetWorldPos) {
        worldToRobotLocal(targetWorldPos.x, targetWorldPos.y, targetWorldPos.z, _v1);
        robot.fbxSide = _v1.x >= 0 ? 'left' : 'right';
        robot.lookTargetName = objId;
      } else robot.fbxSide = 'right';
      robot.mode = 'fbx_inspired';
      APP.drawSubtitleBanner?.(`Inspired by ${fbxName}${objId ? ` -> ${objId}` : ''}`, 'FBX + IK Goal', '#38bdf8');
    };

    if (targetWorldPos && Math.hypot(targetWorldPos.x - robot.worldPos.x, targetWorldPos.z - robot.worldPos.z) > 0.72) {
      walkTo(objId, null, launch);
    } else launch();
  }

  function snapshotImprovPose() {
    return {
      crouch: robot.curHipCrouch, hipShift: [robot.curHipLateral, robot.curHipFore],
      leanF: robot.curTorsoLean.x, twist: robot.curTorsoLean.y, leanS: robot.curTorsoLean.z,
      yaw: robot.curYaw, pitch: robot.curPitch, roll: robot.curRoll,
      lPos: robot.curLArmLocal.clone(), rPos: robot.curRArmLocal.clone(),
      lFwd: robot.curLFwdLocal.clone(), lPalm: robot.curLPalmLocal.clone(),
      rFwd: robot.curRFwdLocal.clone(), rPalm: robot.curRPalmLocal.clone()
    };
  }

  function improviseMotion(intent, keyframes, loop = false, hold = false) {
    let arr = keyframes;
    if (typeof arr === 'string') { try { arr = JSON.parse(arr); } catch { return { status: 'invalid_keyframes' }; } }
    if (!Array.isArray(arr) || !arr.length) return { status: 'invalid_keyframes' };
    clearHandleOverrides();
    robot.improvKeyframes = arr; robot.improvIdx = 0; robot.improvElapsed = 0;
    robot.improvLoop = !!loop; robot.improvHold = !!hold; robot.improvHoldingFinal = false;
    robot.improvPrev = snapshotImprovPose(); robot.mode = 'improvise';
    APP.appendLog?.('System', `Improvising: ${intent}`);
    return { status: 'performing', intent };
  }

  function relaxPose() {
    clearHandleOverrides();
    robot.improvHoldingFinal = false;
    robot.mode = 'idle';
  }

  function interactPhysics(action, objectId, target, speed = 4.5) {
    clearHandleOverrides();
    const act = String(action || 'pick_up').toLowerCase();
    if (act === 'release') { releaseRobotHeldItem(true); robot.mode = 'idle'; return { status: 'released' }; }

    if (act === 'pick_up' || act === 'push') {
      const id = String(objectId || '').toLowerCase();
      let targetPos = null;
      if (id.includes('rope')) { robot.physRopeIdx = 7; robot.physTargetObj = null; targetPos = APP.rope.pos[7]; }
      else {
        const obj = APP.rigidObjects.find((o) => o.id === id || o.id.includes(id)) || APP.rigidObjects[0];
        if (!obj) return { status: 'error', error: 'Object not found' };
        robot.physTargetObj = obj; robot.physRopeIdx = -1; targetPos = obj.mesh.position;
      }
      const dist = Math.hypot(targetPos.x - robot.worldPos.x, targetPos.z - robot.worldPos.z);
      const beginReach = () => {
        const p = robot.physTargetObj ? robot.physTargetObj.mesh.position : APP.rope.pos[robot.physRopeIdx];
        worldToRobotLocal(p.x, p.y, p.z, _v1);
        robot.physSide = _v1.x >= 0 ? 'left' : 'right';
        robot.physAction = act; robot.physPhase = 'approach'; robot.physTimer = 0;
        robot.mode = 'physics_action'; robot.lookTargetName = id || 'table';
      };
      if (dist > 0.72) { walkTo(id || 'table', null, beginReach); return { status: 'walking_to_object', target: id }; }
      beginReach();
      return { status: act, target: id };
    }

    if (act === 'shake') {
      if (!robot.heldObj && robot.heldRopeIdx === -1 && objectId) {
        interactPhysics('pick_up', objectId);
        const wait = setInterval(() => {
          if (robot.heldObj || robot.heldRopeIdx !== -1) {
            clearInterval(wait); robot.physAction = 'shake'; robot.physPhase = 'shake'; robot.physTimer = 0;
            robot.physSide = robot.heldSide; robot.mode = 'physics_action';
          } else if (robot.mode === 'idle' && !robot.walkTarget.active) clearInterval(wait);
        }, 120);
        return { status: 'picking_up_then_shaking', object_id: objectId };
      }
      if (!robot.heldObj && robot.heldRopeIdx === -1) return { status: 'error', error: 'Not holding anything to shake' };
      robot.physAction = 'shake'; robot.physPhase = 'shake'; robot.physTimer = 0; robot.physSide = robot.heldSide; robot.mode = 'physics_action';
      return { status: 'shaking' };
    }

    if (!robot.heldObj && robot.heldRopeIdx === -1) return { status: 'error', error: 'Not holding any object. Call pick_up first.' };
    robot.physAction = act; robot.physPhase = 'windup'; robot.physTimer = 0;
    robot.physSide = robot.heldSide; robot.physSpeed = THREE.MathUtils.clamp(Number(speed) || 4.5, 2.0, 7.5);
    robot.mode = 'physics_action';

    if (act === 'place_on_object' && target) {
      const dstObj = APP.rigidObjects.find((o) => o.id === target || o.id.includes(target));
      if (dstObj) robot.physDestPos.copy(dstObj.mesh.position).add(_v1.set(0, dstObj.halfExtent * 2 + 0.01, 0));
      else robot.physDestPos.set(0, APP.TABLE.topY + 0.05, APP.TABLE.z);
    } else if (act === 'place_on_table') {
      robot.physDestPos.set(robot.physSide === 'left' ? 0.18 : -0.18, APP.TABLE.topY + 0.05, -0.72);
    } else if (act === 'toss_to_teacher' || act === 'hand_to_teacher') {
      const hR = APP.getHandStateBySide?.('right'), hL = APP.getHandStateBySide?.('left'), h = hR?.isTracked ? hR : hL?.isTracked ? hL : null;
      if (h) robot.physDestPos.copy(h.activePinchPos);
      else robot.physDestPos.copy(APP.headPos).add(_v1.set(0, -0.35, 0));
      robot.lookTargetName = 'teacher';
    }
    return { status: act };
  }

  /* =========================================================================
     5. ANATOMICAL IMITATION (RIGHT=RIGHT, LEFT=LEFT) & GOAL-ORIENTED REPLAY
     ========================================================================= */
  const FINGER_CHAINS = [
    ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
    ['index-finger-metacarpal', 'index-finger-phalanx-proximal', 'index-finger-phalanx-intermediate', 'index-finger-phalanx-distal'],
    ['middle-finger-metacarpal', 'middle-finger-phalanx-proximal', 'middle-finger-phalanx-intermediate', 'middle-finger-phalanx-distal'],
    ['ring-finger-metacarpal', 'ring-finger-phalanx-proximal', 'ring-finger-phalanx-intermediate', 'ring-finger-phalanx-distal'],
    ['pinky-finger-metacarpal', 'pinky-finger-phalanx-proximal', 'pinky-finger-phalanx-intermediate', 'pinky-finger-phalanx-distal']
  ];

  function extractAnatomicalHand(hand, side, outPos, outFwd, outPalm, outCurls) {
    const j = hand.joints, w = j['wrist'], idxM = j['index-finger-metacarpal'], midM = j['middle-finger-metacarpal'], pkyM = j['pinky-finger-metacarpal'];
    if (!w?.visible || !idxM?.visible || !midM?.visible || !pkyM?.visible) return false;
    _hWrist.copy(w.position); _hIdxM.copy(idxM.position); _hMidM.copy(midM.position); _hPkyM.copy(pkyM.position);
    outPos.set(-(_hWrist.x - APP.headPos.x), _hWrist.y, Math.max(-0.25, APP.headPos.z - _hWrist.z));
    _hFwd.subVectors(_hMidM, _hWrist).normalize(); _hTmp2.subVectors(_hPkyM, _hIdxM).normalize();
    if (side === 'right') _hPalm.crossVectors(_hFwd, _hTmp2).normalize(); else _hPalm.crossVectors(_hTmp2, _hFwd).normalize();
    outFwd.set(-_hFwd.x, _hFwd.y, -_hFwd.z).normalize();
    outPalm.set(-_hPalm.x, _hPalm.y, -_hPalm.z).normalize();

    for (let f = 0; f < 5; f++) {
      const ch = FINGER_CHAINS[f], j0 = j[ch[0]], j1 = j[ch[1]], j2 = j[ch[2]], j3 = j[ch[3]];
      if (j0 && j1 && j2 && j3 && j1.visible && j2.visible && j3.visible) {
        _hTmp1.subVectors(j1.position, j0.position).normalize(); _hTmp2.subVectors(j2.position, j1.position).normalize(); _hTmp3.subVectors(j3.position, j2.position).normalize();
        const a1 = Math.acos(THREE.MathUtils.clamp(_hTmp1.dot(_hTmp2), -1, 1)), a2 = Math.acos(THREE.MathUtils.clamp(_hTmp2.dot(_hTmp3), -1, 1));
        outCurls[f] = THREE.MathUtils.clamp((a1 + a2) * 0.72, 0.02, 1.45);
      }
    }
    return true;
  }

  function startImitation(clipName) {
    clearHandleOverrides();
    robot.mode = 'imitate'; robot.improvHoldingFinal = false;
    robot.imitateClipName = (clipName || `skill_${Date.now()}`).trim().replace(/\s+/g, '_');
    robot.imitateFrames = []; robot.imitateStartMs = performance.now(); robot.lastSampleMs = 0;
    robot.imitateTouchedObj = APP.getTeacherHeldItem?.() || null;
    APP.drawSubtitleBanner?.(`Anatomical matching ("${robot.imitateClipName}")... Say "stop"!`, 'Learning Skill', '#34d399');
  }

  async function stopImitation() {
    if (robot.mode !== 'imitate') return { status: 'not_imitating' };
    const name = robot.imitateClipName, frames = robot.imitateFrames, usedObj = robot.imitateTouchedObj;
    robot.mode = 'idle';
    if (frames.length < 2) return { name, duration: 0, analysis: 'Too few frames recorded.' };
    const duration = frames[frames.length - 1].t;
    const interaction = usedObj ? { objectId: usedObj } : null;
    APP.repoState.clips[name] = { duration, interaction, frames };
    await APP.saveClipsToRepo?.(name);
    APP.drawSubtitleBanner?.(`Learned "${name}"${usedObj ? ` (with ${usedObj})` : ''}!`, 'Skill Saved', '#34d399');
    return { status: 'understood_and_saved', name, duration: Number(duration.toFixed(2)), object_used_by_teacher: usedObj || 'none' };
  }

  function playClip(name, speed = 1, amplitude = 1, jointOffsets = null) {
    const clip = APP.repoState.clips[name];
    if (!clip || !clip.frames?.length) return { status: 'clip_not_found', available: Object.keys(APP.repoState.clips) };
    const runNow = () => {
      clearHandleOverrides();
      robot.mode = 'play_clip'; robot.improvHoldingFinal = false;
      robot.clipName = name; robot.clipData = clip; robot.clipTime = 0;
      robot.clipSpeed = Number(speed) || 1; robot.clipAmp = Number(amplitude) || 1;
      let parsed = {};
      if (typeof jointOffsets === 'string') { try { parsed = JSON.parse(jointOffsets); } catch (_) {} }
      else if (jointOffsets && typeof jointOffsets === 'object') parsed = jointOffsets;
      robot.clipOffsets = parsed;
    };
    const reqObj = clip.interaction?.objectId;
    const nowHolding = robot.heldObj?.id || (robot.heldRopeIdx !== -1 ? 'rope' : null);
    if (reqObj && nowHolding !== reqObj) {
      interactPhysics('pick_up', reqObj);
      const waitHold = setInterval(() => {
        const cur = robot.heldObj?.id || (robot.heldRopeIdx !== -1 ? 'rope' : null);
        if (cur === reqObj) { clearInterval(waitHold); runNow(); }
        else if (robot.mode === 'idle' && !robot.walkTarget.active) { clearInterval(waitHold); runNow(); }
      }, 120);
      return { status: 'grabbing_object_then_playing', name, object: reqObj };
    }
    runNow();
    return { status: 'playing', name };
  }

  /* =========================================================================
     6. MAIN PER-FRAME FULL-BODY SOLVER + GAIT + IK HANDLE OVERRIDES
     ========================================================================= */
  function resolveLookTarget() {
    const t = robot.lookTargetName;
    if (t === 'table') robot.lookTargetPos.set(APP.TABLE.x, APP.TABLE.topY + 0.05, APP.TABLE.z);
    else if (t === 'sky') robot.lookTargetPos.set(robot.worldPos.x, 3.5, robot.worldPos.z + 1.0);
    else if (t === 'floor') robot.lookTargetPos.set(robot.worldPos.x, 0.0, robot.worldPos.z + 0.7);
    else if (t === 'rope') robot.lookTargetPos.copy(APP.rope.pos[7]);
    else if (t === 'teacher_hand') {
      const h = APP.getHandStateBySide?.('right')?.isTracked ? APP.getHandStateBySide('right') : APP.getHandStateBySide?.('left');
      if (h?.isTracked) robot.lookTargetPos.copy(h.activePinchPos); else robot.lookTargetPos.set(0, 1.2, -0.3);
    } else {
      const obj = APP.rigidObjects.find((o) => o.id === t || o.id.includes(t));
      if (obj) robot.lookTargetPos.copy(obj.mesh.position);
      else robot.lookTargetPos.copy(APP.headPos);
    }
  }

  function updateWalkingAndFeet(dt, moveSpeed, moveDirX, moveDirZ, customLFoot, customRFoot) {
    const fL = robot.feet.left, fR = robot.feet.right, strideLead = THREE.MathUtils.clamp(moveSpeed * 0.24, 0, 0.22);
    if (ikHandles.left_foot.overrideActive) { fL.cur.lerp(ikHandles.left_foot.worldPos, 1 - Math.exp(-14 * dt)); fL.stepping = false; }
    else if (customLFoot) { robotLocalToWorld(customLFoot[0], robot.ankleRestY + (customLFoot[1] || 0), customLFoot[2], _tgtFootL); fL.cur.lerp(_tgtFootL, 1 - Math.exp(-10 * dt)); fL.stepping = false; }
    if (ikHandles.right_foot.overrideActive) { fR.cur.lerp(ikHandles.right_foot.worldPos, 1 - Math.exp(-14 * dt)); fR.stepping = false; }
    else if (customRFoot) { robotLocalToWorld(customRFoot[0], robot.ankleRestY + (customRFoot[1] || 0), customRFoot[2], _tgtFootR); fR.cur.lerp(_tgtFootR, 1 - Math.exp(-10 * dt)); fR.stepping = false; }
    if (ikHandles.left_foot.overrideActive || ikHandles.right_foot.overrideActive || customLFoot || customRFoot) return;

    robotLocalToWorld(0.11, robot.ankleRestY, 0, _tgtFootL); _tgtFootL.x += moveDirX * strideLead; _tgtFootL.z += moveDirZ * strideLead;
    robotLocalToWorld(-0.11, robot.ankleRestY, 0, _tgtFootR); _tgtFootR.x += moveDirX * strideLead; _tgtFootR.z += moveDirZ * strideLead;
    const dL = Math.hypot(_tgtFootL.x - fL.cur.x, _tgtFootL.z - fL.cur.z), dR = Math.hypot(_tgtFootR.x - fR.cur.x, _tgtFootR.z - fR.cur.z);
    const trig = moveSpeed > 0.05 ? 0.14 : 0.18;
    if (!fL.stepping && !fR.stepping) {
      if (dL > trig && (robot.feet.lastMoved === 'right' || dL >= dR)) { fL.stepping = true; fL.t = 0; fL.start.copy(fL.cur); fL.target.copy(_tgtFootL); robot.feet.lastMoved = 'left'; }
      else if (dR > trig) { fR.stepping = true; fR.t = 0; fR.start.copy(fR.cur); fR.target.copy(_tgtFootR); robot.feet.lastMoved = 'right'; }
    }
    const stepDur = moveSpeed > 0.2 ? 0.30 : 0.34;
    [fL, fR].forEach((f) => {
      if (f.stepping) {
        f.t += dt / stepDur;
        if (f.t >= 1) { f.cur.copy(f.target); f.stepping = false; f.t = 0; f.pitch = 0; f.toe = 0; }
        else {
          const p = f.t * f.t * (3 - 2 * f.t);
          f.cur.x = THREE.MathUtils.lerp(f.start.x, f.target.x, p); f.cur.z = THREE.MathUtils.lerp(f.start.z, f.target.z, p);
          f.cur.y = robot.ankleRestY + Math.sin(f.t * Math.PI) * 0.11;
          f.pitch = Math.sin(f.t * Math.PI * 2) * 0.26; f.toe = f.t < 0.35 ? 0.35 * (1 - f.t / 0.35) : 0;
        }
      } else { f.cur.y = robot.ankleRestY; f.pitch = 0; f.toe = 0; }
    });
  }

  function updateIKFrame(dt, nowMs) {
    if (!robot.ready) return;
    const b = robot.bones, elapsedSec = nowMs * 0.001, TABLE = APP.TABLE;
    APP.subMesh.position.set(robot.worldPos.x, 2.15 - robot.curHipCrouch, robot.worldPos.z);

    let moveSpeed = 0, moveDirX = 0, moveDirZ = 0;
    if (robot.walkTarget.active) {
      const dx = robot.walkTarget.x - robot.worldPos.x, dz = robot.walkTarget.z - robot.worldPos.z, dist = Math.hypot(dx, dz);
      if (dist > 0.06) {
        moveDirX = dx / dist; moveDirZ = dz / dist;
        let dYaw = Math.atan2(moveDirX, moveDirZ) - robot.bodyYaw; while (dYaw > Math.PI) dYaw -= Math.PI * 2; while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        robot.bodyYaw += dYaw * Math.min(1, dt * 6.0); moveSpeed = Math.min(0.95, dist * 2.2);
        const nx = robot.worldPos.x + moveDirX * moveSpeed * dt, nz = robot.worldPos.z + moveDirZ * moveSpeed * dt;
        if (nx > TABLE.minX - 0.22 && nx < TABLE.maxX + 0.22 && nz > TABLE.minZ - 0.22 && nz < TABLE.maxZ + 0.22) robot.worldPos.x += (nx >= 0 ? 1 : -1) * 0.8 * dt;
        else { robot.worldPos.x = nx; robot.worldPos.z = nz; }
      } else {
        let dYaw = robot.walkTarget.faceYaw - robot.bodyYaw; while (dYaw > Math.PI) dYaw -= Math.PI * 2; while (dYaw < -Math.PI) dYaw += Math.PI * 2;
        robot.bodyYaw += dYaw * Math.min(1, dt * 6.0);
        if (Math.abs(dYaw) < 0.08 && !robot.feet.left.stepping && !robot.feet.right.stepping) {
          robot.walkTarget.active = false; const cb = robot.walkTarget.onArrive; robot.walkTarget.onArrive = null; if (cb) cb();
        }
      }
    }

    _bodyFwd.set(Math.sin(robot.bodyYaw), 0, Math.cos(robot.bodyYaw));
    _bodyRight.set(Math.cos(robot.bodyYaw), 0, -Math.sin(robot.bodyYaw));

    let tgtCrouch = moveSpeed > 0.05 ? 0.03 + Math.abs(Math.sin(elapsedSec * 7.5)) * 0.025 : 0.015;
    let tgtHipLat = robot.feet.left.stepping ? -0.035 : robot.feet.right.stepping ? 0.035 : Math.sin(elapsedSec * 0.6) * 0.015;
    let tgtHipFore = moveSpeed * 0.04, tgtLeanX = moveSpeed * 0.10 + Math.sin(elapsedSec * 1.4) * 0.015;
    let tgtLeanYaw = robot.feet.left.stepping ? -0.06 : robot.feet.right.stepping ? 0.06 : 0, tgtLeanZ = 0;

    const talkAmt = robot.isSpeaking ? (0.04 + robot.audioLevel * 0.12) : 0;
    const walkSwing = moveSpeed * 0.16 * (robot.feet.left.stepping ? 1 : robot.feet.right.stepping ? -1 : 0);
    _tgtArmL.set(0.24, 0.94 + Math.sin(elapsedSec * 2.6) * talkAmt * 0.5, 0.12 - walkSwing + talkAmt * 0.3);
    _tgtArmR.set(-0.24, 0.94 + Math.cos(elapsedSec * 2.3) * talkAmt * 0.5, 0.12 + walkSwing + talkAmt * 0.3);
    applyPalmPresetLocal('inward', 'left', _hLFwd, _hLPalm); applyPalmPresetLocal('inward', 'right', _hRFwd, _hRPalm);

    if (robot.mode !== 'ik_edit') {
      for (let f = 0; f < 5; f++) {
        _tempCurls[f] = 0.30 + Math.sin(elapsedSec * (robot.isSpeaking ? 3.0 : 1.2) + f * 0.4) * (robot.isSpeaking ? 0.12 : 0.04);
      }
      setFingerTargetsFromUniform('left', _tempCurls);
      setFingerTargetsFromUniform('right', _tempCurls);
    }

    if ((robot.heldObj || robot.heldRopeIdx !== -1) && robot.mode === 'idle') {
      const isL = robot.heldSide === 'left';
      (isL ? _tgtArmL : _tgtArmR).set(isL ? 0.20 : -0.20, 1.12, 0.34);
      applyPalmPresetLocal('inward', robot.heldSide, isL ? _hLFwd : _hRFwd, isL ? _hLPalm : _hRPalm);
    }

    resolveLookTarget();
    const ldx = robot.lookTargetPos.x - robot.worldPos.x, ldy = robot.lookTargetPos.y - (1.62 - robot.curHipCrouch), ldz = robot.lookTargetPos.z - robot.worldPos.z;
    let relYaw = Math.atan2(ldx, ldz) - robot.bodyYaw; while (relYaw > Math.PI) relYaw -= Math.PI * 2; while (relYaw < -Math.PI) relYaw += Math.PI * 2;
    let tgtYaw = THREE.MathUtils.clamp(relYaw, -0.85, 0.85), tgtPitch = THREE.MathUtils.clamp(-Math.atan2(ldy, Math.max(0.25, Math.hypot(ldx, ldz))), -0.55, 0.6), tgtRoll = 0;
    let customLFoot = null, customRFoot = null;

    if (robot.mode === 'reflex_dodge') {
      robot.reflexTimer -= dt; tgtHipLat = robot.reflexDirX * 0.18; tgtCrouch = 0.20; tgtHipFore = -0.10; tgtLeanX = -0.20; tgtLeanZ = -robot.reflexDirX * 0.20;
      _tgtArmL.set(0.22, 1.38, 0.34); _tgtArmR.set(-0.22, 1.38, 0.34);
      applyPalmPresetLocal('forward', 'left', _hLFwd, _hLPalm); applyPalmPresetLocal('forward', 'right', _hRFwd, _hRPalm);
      parseFingerShapeToTargets('open', 'left'); parseFingerShapeToTargets('open', 'right');
      if (robot.reflexTimer <= 0) robot.mode = 'idle';
    } else if (robot.mode === 'fbx_inspired' && robot.fbxTracks) {
      robot.fbxTime += dt * robot.fbxSpeed;
      const frames = robot.fbxTracks.frames, dur = robot.fbxTracks.duration || 1;
      const prog = Math.min(1, robot.fbxTime / dur);
      if (prog >= 1) {
        robot.mode = 'idle';
      } else {
        let idx = 0; while (idx < frames.length - 2 && frames[idx + 1].t < robot.fbxTime) idx++;
        const fA = frames[idx], fB = frames[Math.min(idx + 1, frames.length - 1)];
        const alpha = THREE.MathUtils.clamp((robot.fbxTime - fA.t) / Math.max(1e-4, fB.t - fA.t), 0, 1);

        // 1. Body weight, hips, torso, counterbalance arm & feet come from FBX inspiration!
        tgtCrouch = THREE.MathUtils.lerp(fA.crouch, fB.crouch, alpha);
        tgtLeanX = THREE.MathUtils.lerp(fA.leanF, fB.leanF, alpha);
        tgtLeanZ = THREE.MathUtils.lerp(fA.leanS, fB.leanS, alpha);
        tgtHipLat = THREE.MathUtils.lerp(fA.hipX, fB.hipX, alpha);
        tgtHipFore = THREE.MathUtils.lerp(fA.hipZ, fB.hipZ, alpha);
        _tgtArmL.set(THREE.MathUtils.lerp(fA.lArm[0], fB.lArm[0], alpha), THREE.MathUtils.lerp(fA.lArm[1], fB.lArm[1], alpha), THREE.MathUtils.lerp(fA.lArm[2], fB.lArm[2], alpha));
        _tgtArmR.set(THREE.MathUtils.lerp(fA.rArm[0], fB.rArm[0], alpha), THREE.MathUtils.lerp(fA.rArm[1], fB.rArm[1], alpha), THREE.MathUtils.lerp(fA.rArm[2], fB.rArm[2], alpha));
        customLFoot = [THREE.MathUtils.lerp(fA.lFoot[0], fB.lFoot[0], alpha), THREE.MathUtils.lerp(fA.lFoot[1], fB.lFoot[1], alpha), THREE.MathUtils.lerp(fA.lFoot[2], fB.lFoot[2], alpha)];
        customRFoot = [THREE.MathUtils.lerp(fA.rFoot[0], fB.rFoot[0], alpha), THREE.MathUtils.lerp(fA.rFoot[1], fB.rFoot[1], alpha), THREE.MathUtils.lerp(fA.rFoot[2], fB.rFoot[2], alpha)];

        // 2. Goal-Blending: steer reaching arm smoothly to the REAL physical object!
        const goal = robot.fbxGoal;
        if (goal && (goal.targetObj || goal.targetRopeIdx !== -1)) {
          const objW = goal.targetObj ? goal.targetObj.mesh.position : APP.rope.pos[goal.targetRopeIdx];
          worldToRobotLocal(objW.x, objW.y, objW.z, _v4);
          const armLocal = robot.fbxSide === 'left' ? _tgtArmL : _tgtArmR;
          const reachBlend = Math.sin(prog * Math.PI); // Peaks smoothly at 1.0 mid-motion!
          if (!robot.fbxGrabbedAtPeak) {
            armLocal.lerp(_v4, reachBlend);
            if (objW.y < 0.25) tgtCrouch = Math.max(tgtCrouch, 0.40 * reachBlend);
            else if (objW.y < 0.70) tgtCrouch = Math.max(tgtCrouch, 0.14 * reachBlend);
            parseFingerShapeToTargets('open', robot.fbxSide);
            if (prog >= 0.52) {
              robot.fbxGrabbedAtPeak = true;
              graspTargetObjectNow(robot.fbxSide, goal.targetObj, goal.targetRopeIdx);
            }
          } else {
            // Lift the real grasped object smoothly with the follow-through!
            armLocal.set(robot.fbxSide === 'left' ? 0.20 : -0.20, 1.12, 0.34);
          }
        }
      }
    } else if (robot.mode === 'improvise' && robot.improvKeyframes.length > 0) {
      const idx = Math.min(robot.improvIdx, robot.improvKeyframes.length - 1), kf = robot.improvKeyframes[idx], prev = robot.improvPrev;
      const dur = Math.max(0.25, Number(kf.duration) || 0.70);
      if (!robot.improvHoldingFinal) robot.improvElapsed += dt;
      const ease = robot.improvHoldingFinal ? 1 : (() => { const t = Math.min(1, robot.improvElapsed / dur); return t * t * (3 - 2 * t); })();

      tgtCrouch = THREE.MathUtils.lerp(prev.crouch, THREE.MathUtils.clamp(Number(kf.crouch) || 0, 0, 0.44), ease);
      tgtHipLat = THREE.MathUtils.lerp(prev.hipShift[0], THREE.MathUtils.clamp(Number(kf.hip_shift?.[0]) || 0, -0.22, 0.22), ease);
      tgtHipFore = THREE.MathUtils.lerp(prev.hipShift[1], THREE.MathUtils.clamp(Number(kf.hip_shift?.[1]) || 0, -0.20, 0.25), ease);
      tgtLeanX = THREE.MathUtils.lerp(prev.leanF, THREE.MathUtils.clamp(Number(kf.lean_forward) || 0, -0.35, 0.55), ease);
      tgtLeanYaw = THREE.MathUtils.lerp(prev.twist, THREE.MathUtils.clamp(Number(kf.twist) || 0, -0.6, 0.6), ease);
      tgtLeanZ = THREE.MathUtils.lerp(prev.leanS, THREE.MathUtils.clamp(Number(kf.lean_side) || 0, -0.35, 0.35), ease);
      if (kf.head) {
        if (kf.head.look_at) robot.lookTargetName = String(kf.head.look_at).toLowerCase();
        else {
          if (kf.head.yaw !== undefined) tgtYaw = THREE.MathUtils.lerp(prev.yaw, THREE.MathUtils.clamp(Number(kf.head.yaw), -0.85, 0.85), ease);
          if (kf.head.pitch !== undefined) tgtPitch = THREE.MathUtils.lerp(prev.pitch, THREE.MathUtils.clamp(Number(kf.head.pitch), -0.55, 0.6), ease);
          if (kf.head.roll !== undefined) tgtRoll = THREE.MathUtils.lerp(prev.roll, THREE.MathUtils.clamp(Number(kf.head.roll), -0.45, 0.45), ease);
        }
      }
      if (kf.left_arm) {
        resolveArmTargetLocal(kf.left_arm.target, 'left', _v4); _tgtArmL.lerpVectors(prev.lPos, _v4, ease);
        applyPalmPresetLocal(kf.left_arm.palm, 'left', _hTmp1, _hTmp2);
        _hLFwd.lerpVectors(prev.lFwd, _hTmp1, ease).normalize(); _hLPalm.lerpVectors(prev.lPalm, _hTmp2, ease).normalize();
        if (!(robot.heldObj && robot.heldSide === 'left')) parseFingerShapeToTargets(kf.left_arm.fingers, 'left');
      }
      if (kf.right_arm) {
        resolveArmTargetLocal(kf.right_arm.target, 'right', _v4); _tgtArmR.lerpVectors(prev.rPos, _v4, ease);
        applyPalmPresetLocal(kf.right_arm.palm, 'right', _hTmp1, _hTmp2);
        _hRFwd.lerpVectors(prev.rFwd, _hTmp1, ease).normalize(); _hRPalm.lerpVectors(prev.rPalm, _hTmp2, ease).normalize();
        if (!(robot.heldObj && robot.heldSide === 'right')) parseFingerShapeToTargets(kf.right_arm.fingers, 'right');
      }
      if (kf.left_foot) customLFoot = kf.left_foot;
      if (kf.right_foot) customRFoot = kf.right_foot;

      if (!robot.improvHoldingFinal && robot.improvElapsed >= dur) {
        if (robot.improvIdx < robot.improvKeyframes.length - 1) { robot.improvPrev = snapshotImprovPose(); robot.improvIdx++; robot.improvElapsed = 0; }
        else if (robot.improvLoop) { robot.improvPrev = snapshotImprovPose(); robot.improvIdx = 0; robot.improvElapsed = 0; }
        else if (robot.improvHold) robot.improvHoldingFinal = true;
        else robot.mode = 'idle';
      }
    } else if (robot.mode === 'physics_action') {
      robot.physTimer += dt;
      const isLeft = robot.physSide === 'left', act = robot.physAction;
      if (act === 'pick_up' || act === 'push') {
        const objWorld = robot.physTargetObj ? robot.physTargetObj.mesh.position : APP.rope.pos[robot.physRopeIdx];
        worldToRobotLocal(objWorld.x, objWorld.y, objWorld.z, _v4);
        const isFloorObj = objWorld.y < 0.25;
        if (robot.physPhase === 'approach') {
          tgtHipLat = THREE.MathUtils.clamp(_v4.x * 0.35, -0.18, 0.18);
          tgtHipFore = THREE.MathUtils.clamp(_v4.z - 0.44, 0, 0.24);
          tgtCrouch = isFloorObj ? 0.42 : 0.14; tgtLeanX = isFloorObj ? 0.50 : 0.32;
          // Approach surface offset (not center!) + open fingers
          (isLeft ? _tgtArmL : _tgtArmR).copy(_v4).add(_v3.set(act === 'push' ? (isLeft ? 0.12 : -0.12) : 0, 0.055, -0.025));
          applyPalmPresetLocal('down', robot.physSide, isLeft ? _hLFwd : _hRFwd, isLeft ? _hLPalm : _hRPalm);
          parseFingerShapeToTargets('open', robot.physSide);
          if (robot.physTimer > 0.62) {
            robot.physPhase = 'execute'; robot.physTimer = 0;
            if (act === 'pick_up') graspTargetObjectNow(robot.physSide, robot.physTargetObj, robot.physRopeIdx);
            else if (act === 'push' && robot.physTargetObj) robot.physTargetObj.physics.vel.set(_bodyFwd.x * 1.8, 0.2, _bodyFwd.z * 1.8);
          }
        } else {
          tgtCrouch = 0.02; tgtLeanX = 0.04; tgtHipFore = 0.04;
          if (act === 'pick_up') {
            (isLeft ? _tgtArmL : _tgtArmR).set(isLeft ? 0.20 : -0.20, 1.12, 0.34);
            applyPalmPresetLocal('inward', robot.physSide, isLeft ? _hLFwd : _hRFwd, isLeft ? _hLPalm : _hRPalm);
          }
          if (robot.physTimer > 0.45) robot.mode = 'idle';
        }
      } else if (act === 'shake') {
        const waveY = Math.sin(robot.physTimer * 13.0) * 0.16, waveX = Math.cos(robot.physTimer * 6.5) * 0.08;
        (isLeft ? _tgtArmL : _tgtArmR).set((isLeft ? 0.24 : -0.24) + waveX, 1.18 + waveY, 0.42);
        applyPalmPresetLocal(waveY > 0 ? 'up' : 'down', robot.physSide, isLeft ? _hLFwd : _hRFwd, isLeft ? _hLPalm : _hRPalm);
        tgtLeanZ = waveX * 0.4; tgtCrouch = 0.04 + Math.abs(waveY) * 0.15;
        if (robot.physTimer > 2.2) robot.mode = 'idle';
      } else if (act === 'place_on_table' || act === 'place_on_object') {
        tgtHipFore = 0.14; tgtCrouch = 0.12; tgtLeanX = 0.28;
        worldToRobotLocal(robot.physDestPos.x, robot.physDestPos.y, robot.physDestPos.z, _v4);
        (isLeft ? _tgtArmL : _tgtArmR).copy(_v4).add(_v3.set(0, 0.055, 0));
        applyPalmPresetLocal('down', robot.physSide, isLeft ? _hLFwd : _hRFwd, isLeft ? _hLPalm : _hRPalm);
        if (robot.physTimer >= 0.65) {
          parseFingerShapeToTargets('open', robot.physSide);
          if (robot.heldObj) { robot.heldObj.mesh.position.copy(robot.physDestPos); releaseRobotHeldItem(false); }
          if (robot.heldRopeIdx !== -1) releaseRobotHeldItem(false);
          if (robot.physTimer > 1.0) robot.mode = 'idle';
        }
      } else if (act === 'hand_to_teacher') {
        tgtHipFore = 0.14; tgtCrouch = 0.04; tgtLeanX = 0.14;
        const hR = APP.getHandStateBySide?.('right'), hL = APP.getHandStateBySide?.('left'), tH = hR?.isTracked ? hR : hL?.isTracked ? hL : null;
        const armT = isLeft ? _tgtArmL : _tgtArmR;
        if (tH) { worldToRobotLocal(tH.activePinchPos.x, tH.activePinchPos.y, tH.activePinchPos.z, armT); armT.z = THREE.MathUtils.clamp(armT.z, 0.2, 0.65); }
        else armT.set(isLeft ? 0.14 : -0.14, 1.15, 0.56);
        applyPalmPresetLocal('up', robot.physSide, isLeft ? _hLFwd : _hRFwd, isLeft ? _hLPalm : _hRPalm);
        if (tH && tH.isPinching && robot.heldObj && tH.activePinchPos.distanceTo(robot.heldObj.mesh.position) < 0.18) {
          releaseRobotHeldItem(false); robot.mode = 'idle'; APP.drawSubtitleBanner?.('Here you go!', 'Handed Over', '#34d399');
        } else if (robot.physTimer > 6.0) robot.mode = 'idle';
      } else if (act === 'toss_to_teacher') {
        const armT = isLeft ? _tgtArmL : _tgtArmR, oppT = isLeft ? _tgtArmR : _tgtArmL;
        if (robot.physPhase === 'windup') {
          tgtCrouch = 0.14; tgtHipFore = -0.08; tgtLeanYaw = isLeft ? 0.45 : -0.45; tgtLeanX = -0.15;
          armT.set(isLeft ? 0.36 : -0.36, 1.38, -0.26); oppT.set(isLeft ? -0.26 : 0.26, 1.15, 0.34);
          if (robot.physTimer > 0.38) { robot.physPhase = 'throw'; robot.physTimer = 0; }
        } else if (robot.physPhase === 'throw') {
          tgtCrouch = 0.04; tgtHipFore = 0.14; tgtLeanYaw = isLeft ? -0.25 : 0.25; tgtLeanX = 0.22;
          armT.set(isLeft ? 0.14 : -0.14, 1.48, 0.52);
          applyPalmPresetLocal('forward', robot.physSide, isLeft ? _hLFwd : _hRFwd, isLeft ? _hLPalm : _hRPalm);
          if (robot.physTimer > 0.16 && (robot.heldObj || robot.heldRopeIdx !== -1)) {
            if (robot.heldObj) {
              const obj = robot.heldObj, p0 = obj.mesh.position, pt = robot.physDestPos;
              const flightT = THREE.MathUtils.clamp(p0.distanceTo(pt) / robot.physSpeed, 0.42, 0.90);
              obj.physics.enabled = true; obj.physics.gravity = true;
              obj.physics.vel.set((pt.x - p0.x) / flightT, (pt.y - p0.y + 0.5 * 9.81 * flightT * flightT) / flightT, (pt.z - p0.z) / flightT);
              obj.isHeld = false; obj.heldBy = null; robot.heldObj = null;
            }
            if (robot.heldRopeIdx !== -1) {
              const idx = robot.heldRopeIdx; APP.rope.pinnedBy[idx] = null;
              APP.rope.prev[idx].copy(APP.rope.pos[idx]).sub(_bodyFwd.clone().multiplyScalar(0.05));
              robot.heldRopeIdx = -1;
            }
            robot.physPhase = 'follow'; robot.physTimer = 0;
          }
        } else {
          tgtLeanX = 0.18; tgtLeanYaw = isLeft ? -0.35 : 0.35; armT.set(isLeft ? -0.10 : 0.10, 1.15, 0.50);
          if (robot.physTimer > 0.42) robot.mode = 'idle';
        }
      }
    } else if (robot.mode === 'imitate') {
      const cam = APP.renderer?.xr.isPresenting ? APP.renderer.xr.getCamera() : APP.camera;
      cam.getWorldPosition(_hTmp1); cam.getWorldQuaternion(_q1);
      _hTmp2.set(0, 0, -1).applyQuaternion(_q1);
      tgtYaw = THREE.MathUtils.clamp(Math.atan2(-_hTmp2.x, -_hTmp2.z), -0.85, 0.85);
      tgtPitch = THREE.MathUtils.clamp(-Math.asin(THREE.MathUtils.clamp(_hTmp2.y, -0.9, 0.9)), -0.55, 0.55);
      tgtCrouch = THREE.MathUtils.clamp(1.62 - _hTmp1.y, 0, 0.42);
      tgtHipLat = THREE.MathUtils.clamp(-_hTmp1.x, -0.25, 0.25);
      tgtLeanX = tgtCrouch * 0.45; tgtLeanZ = THREE.MathUtils.clamp(_hTmp1.x * 0.25, -0.2, 0.2);

      const hRight = APP.getHandStateBySide?.('right'), hLeft = APP.getHandStateBySide?.('left');
      let lTracked = false, rTracked = false;
      if (hLeft?.isTracked) { lTracked = extractAnatomicalHand(hLeft.hand, 'left', _hLTarget, _hLFwd, _hLPalm, _tempCurls); if (lTracked) { _tgtArmL.copy(_hLTarget); setFingerTargetsFromUniform('left', _tempCurls); } }
      if (hRight?.isTracked) { rTracked = extractAnatomicalHand(hRight.hand, 'right', _hRTarget, _hRFwd, _hRPalm, _tempCurls); if (rTracked) { _tgtArmR.copy(_hRTarget); setFingerTargetsFromUniform('right', _tempCurls); } }

      if (nowMs - robot.lastSampleMs >= 50) {
        robot.lastSampleMs = nowMs;
        const tSec = Number(((nowMs - robot.imitateStartMs) * 0.001).toFixed(3));
        const r3 = (x, y, z) => [Number(x.toFixed(3)), Number(y.toFixed(3)), Number(z.toFixed(3))];
        const frame = { t: tSec, crouch: Number(tgtCrouch.toFixed(3)), lean: [Number(tgtLeanX.toFixed(3)), Number(tgtLeanZ.toFixed(3))], yaw: Number(tgtYaw.toFixed(3)), pitch: Number(tgtPitch.toFixed(3)) };
        if (lTracked) frame.l = { p: r3(_tgtArmL.x, _tgtArmL.y, _tgtArmL.z), f: r3(_hLFwd.x, _hLFwd.y, _hLFwd.z), n: r3(_hLPalm.x, _hLPalm.y, _hLPalm.z), c: robot.curFingerAngles.left.map((a) => Number(a[1].toFixed(2))) };
        if (rTracked) frame.r = { p: r3(_tgtArmR.x, _tgtArmR.y, _tgtArmR.z), f: r3(_hRFwd.x, _hRFwd.y, _hRFwd.z), n: r3(_hRPalm.x, _hRPalm.y, _hRPalm.z), c: robot.curFingerAngles.right.map((a) => Number(a[1].toFixed(2))) };
        robot.imitateFrames.push(frame);
      }
    } else if (robot.mode === 'play_clip' && robot.clipData) {
      robot.clipTime += dt * robot.clipSpeed;
      const frames = robot.clipData.frames, dur = robot.clipData.duration || frames[frames.length - 1].t || 1;
      if (robot.clipTime >= dur) robot.mode = 'idle';
      else {
        let idx = 0; while (idx < frames.length - 2 && frames[idx + 1].t < robot.clipTime) idx++;
        const fA = frames[idx], fB = frames[Math.min(idx + 1, frames.length - 1)];
        const alpha = THREE.MathUtils.clamp((robot.clipTime - fA.t) / Math.max(1e-4, fB.t - fA.t), 0, 1);
        const amp = robot.clipAmp, off = robot.clipOffsets || {};
        tgtCrouch = THREE.MathUtils.lerp(fA.crouch || 0, fB.crouch || 0, alpha) * amp;
        tgtLeanX = THREE.MathUtils.lerp(fA.lean?.[0] || 0, fB.lean?.[0] || 0, alpha) * amp;
        tgtLeanZ = THREE.MathUtils.lerp(fA.lean?.[1] || 0, fB.lean?.[1] || 0, alpha) * amp;
        tgtYaw = THREE.MathUtils.lerp(fA.yaw || 0, fB.yaw || 0, alpha) * amp + (off.headYaw || 0);
        tgtPitch = THREE.MathUtils.lerp(fA.pitch || 0, fB.pitch || 0, alpha) * amp + (off.headPitch || 0);
        if (fA.l && fB.l) {
          _tgtArmL.set(THREE.MathUtils.lerp(fA.l.p[0], fB.l.p[0], alpha), THREE.MathUtils.lerp(fA.l.p[1], fB.l.p[1], alpha) + (off.leftArmY || 0), THREE.MathUtils.lerp(fA.l.p[2], fB.l.p[2], alpha));
          _hLFwd.set(THREE.MathUtils.lerp(fA.l.f[0], fB.l.f[0], alpha), THREE.MathUtils.lerp(fA.l.f[1], fB.l.f[1], alpha), THREE.MathUtils.lerp(fA.l.f[2], fB.l.f[2], alpha)).normalize();
          _hLPalm.set(THREE.MathUtils.lerp(fA.l.n[0], fB.l.n[0], alpha), THREE.MathUtils.lerp(fA.l.n[1], fB.l.n[1], alpha), THREE.MathUtils.lerp(fA.l.n[2], fB.l.n[2], alpha)).normalize();
          for (let f = 0; f < 5; f++) _tempCurls[f] = THREE.MathUtils.lerp(fA.l.c[f], fB.l.c[f], alpha);
          setFingerTargetsFromUniform('left', _tempCurls);
        }
        if (fA.r && fB.r) {
          _tgtArmR.set(THREE.MathUtils.lerp(fA.r.p[0], fB.r.p[0], alpha), THREE.MathUtils.lerp(fA.r.p[1], fB.r.p[1], alpha) + (off.rightArmY || 0), THREE.MathUtils.lerp(fA.r.p[2], fB.r.p[2], alpha));
          _hRFwd.set(THREE.MathUtils.lerp(fA.r.f[0], fB.r.f[0], alpha), THREE.MathUtils.lerp(fA.r.f[1], fB.r.f[1], alpha), THREE.MathUtils.lerp(fA.r.f[2], fB.r.f[2], alpha)).normalize();
          _hRPalm.set(THREE.MathUtils.lerp(fA.r.n[0], fB.r.n[0], alpha), THREE.MathUtils.lerp(fA.r.n[1], fB.r.n[1], alpha), THREE.MathUtils.lerp(fA.r.n[2], fB.r.n[2], alpha)).normalize();
          for (let f = 0; f < 5; f++) _tempCurls[f] = THREE.MathUtils.lerp(fA.r.c[f], fB.r.c[f], alpha);
          setFingerTargetsFromUniform('right', _tempCurls);
        }
      }
    }

    // Apply IK Handle overrides on top when teacher is posing/editing Xbot!
    if (ikHandles.hips.overrideActive) {
      worldToRobotLocal(ikHandles.hips.worldPos.x, ikHandles.hips.worldPos.y, ikHandles.hips.worldPos.z, _v4);
      tgtCrouch = THREE.MathUtils.clamp(robot.hipsRestWorldY - _v4.y, -0.05, 0.45);
      tgtHipLat = THREE.MathUtils.clamp(_v4.x, -0.28, 0.28);
      tgtHipFore = THREE.MathUtils.clamp(_v4.z, -0.25, 0.30);
    }
    if (ikHandles.head.overrideActive) {
      const hdx = ikHandles.head.worldPos.x - robot.worldPos.x, hdy = ikHandles.head.worldPos.y - (1.62 - robot.curHipCrouch), hdz = ikHandles.head.worldPos.z - robot.worldPos.z;
      let yw = Math.atan2(hdx, hdz) - robot.bodyYaw; while (yw > Math.PI) yw -= Math.PI * 2; while (yw < -Math.PI) yw += Math.PI * 2;
      tgtYaw = THREE.MathUtils.clamp(yw, -0.85, 0.85);
      tgtPitch = THREE.MathUtils.clamp(-Math.atan2(hdy, Math.max(0.15, Math.hypot(hdx, hdz))), -0.55, 0.6);
    }
    if (ikHandles.left_hand.overrideActive) {
      worldToRobotLocal(ikHandles.left_hand.worldPos.x, ikHandles.left_hand.worldPos.y, ikHandles.left_hand.worldPos.z, _tgtArmL);
      if (ikHandles.left_hand.hasQuat) {
        _v4.set(0, 0, -1).applyQuaternion(ikHandles.left_hand.worldQuat);
        _hLFwd.set(_v4.x * Math.cos(robot.bodyYaw) - _v4.z * Math.sin(robot.bodyYaw), _v4.y, _v4.x * Math.sin(robot.bodyYaw) + _v4.z * Math.cos(robot.bodyYaw)).normalize();
      }
    }
    if (ikHandles.right_hand.overrideActive) {
      worldToRobotLocal(ikHandles.right_hand.worldPos.x, ikHandles.right_hand.worldPos.y, ikHandles.right_hand.worldPos.z, _tgtArmR);
      if (ikHandles.right_hand.hasQuat) {
        _v4.set(0, 0, -1).applyQuaternion(ikHandles.right_hand.worldQuat);
        _hRFwd.set(_v4.x * Math.cos(robot.bodyYaw) - _v4.z * Math.sin(robot.bodyYaw), _v4.y, _v4.x * Math.sin(robot.bodyYaw) + _v4.z * Math.cos(robot.bodyYaw)).normalize();
      }
    }

    // Keep exact BVH-fitted per-phalanx curls on the holding hand
    if ((robot.heldObj || robot.heldRopeIdx !== -1) && !(robot.mode === 'physics_action' && (robot.physAction === 'place_on_table' || robot.physAction === 'place_on_object') && robot.physTimer >= 0.65)) {
      const src = robot.heldFingerAngles[robot.heldSide], dst = robot.curFingerAngles[robot.heldSide];
      for (let f = 0; f < 5; f++) for (let j = 0; j < 3; j++) dst[f][j] = src[f][j];
    }

    const smoothRate = (robot.mode === 'ik_edit' || robot.mode === 'reflex_dodge' || (robot.mode === 'physics_action' && (robot.physPhase === 'throw' || robot.physAction === 'shake'))) ? 22 : 10;
    const smooth = 1 - Math.exp(-smoothRate * dt);

    robot.curHipCrouch = THREE.MathUtils.lerp(robot.curHipCrouch, tgtCrouch, smooth);
    robot.curHipLateral = THREE.MathUtils.lerp(robot.curHipLateral, tgtHipLat, smooth);
    robot.curHipFore = THREE.MathUtils.lerp(robot.curHipFore, tgtHipFore, smooth);
    robot.curTorsoLean.x = THREE.MathUtils.lerp(robot.curTorsoLean.x, tgtLeanX, smooth);
    robot.curTorsoLean.y = THREE.MathUtils.lerp(robot.curTorsoLean.y, tgtLeanYaw, smooth);
    robot.curTorsoLean.z = THREE.MathUtils.lerp(robot.curTorsoLean.z, tgtLeanZ, smooth);

    robot.curLArmLocal.lerp(_tgtArmL, smooth); robot.curRArmLocal.lerp(_tgtArmR, smooth);
    robot.curLFwdLocal.lerp(_hLFwd, smooth).normalize(); robot.curLPalmLocal.lerp(_hLPalm, smooth).normalize();
    robot.curRFwdLocal.lerp(_hRFwd, smooth).normalize(); robot.curRPalmLocal.lerp(_hRPalm, smooth).normalize();
    robot.curYaw = THREE.MathUtils.lerp(robot.curYaw, tgtYaw, smooth);
    robot.curPitch = THREE.MathUtils.lerp(robot.curPitch, tgtPitch, smooth);
    robot.curRoll = THREE.MathUtils.lerp(robot.curRoll, tgtRoll, smooth);

    updateWalkingAndFeet(dt, moveSpeed, moveDirX, moveDirZ, customLFoot, customRFoot);

    if (b.hips && b.hips.parent) {
      b.hips.parent.updateMatrixWorld(true);
      robotLocalToWorld(robot.curHipLateral, robot.hipsRestWorldY - robot.curHipCrouch, robot.curHipFore, _tmpWorld);
      b.hips.parent.worldToLocal(_tmpWorld); b.hips.position.copy(_tmpWorld);
      _e1.set(0, robot.bodyYaw + robot.curTorsoLean.y * 0.25, 0); _q1.setFromEuler(_e1);
      _v1.set(0, 1, 0).applyQuaternion(_q1); _v2.set(0, 0, 1).applyQuaternion(_q1);
      if (robot.boneCal.hips) aimBoneWorld(b.hips, robot.boneCal.hips.dirLocal, robot.boneCal.hips.upLocal, _v1, _v2);
    }

    const breath = Math.sin(elapsedSec * 1.5) * 0.015;
    const aimChainBone = (k, p, y, r) => {
      const bone = b[k], cal = robot.boneCal[k]; if (!bone || !cal) return;
      _e1.set(p, robot.bodyYaw + y, r, 'YXZ'); _q1.setFromEuler(_e1);
      _v1.set(0, 1, 0).applyQuaternion(_q1); _v2.set(0, 0, 1).applyQuaternion(_q1);
      aimBoneWorld(bone, cal.dirLocal, cal.upLocal, _v1, _v2);
    };
    aimChainBone('spine',  robot.curTorsoLean.x * 0.35, robot.curTorsoLean.y * 0.30, robot.curTorsoLean.z * 0.35);
    aimChainBone('spine1', robot.curTorsoLean.x * 0.70 + breath, robot.curTorsoLean.y * 0.65, robot.curTorsoLean.z * 0.70);
    aimChainBone('spine2', robot.curTorsoLean.x + breath, robot.curTorsoLean.y + robot.curYaw * 0.12, robot.curTorsoLean.z);
    const speakNod = robot.isSpeaking ? Math.sin(elapsedSec * 11) * (0.02 + robot.audioLevel * 0.06) : 0;
    aimChainBone('neck', robot.curTorsoLean.x * 0.4 + robot.curPitch * 0.35 + speakNod * 0.3, robot.curTorsoLean.y * 0.4 + robot.curYaw * 0.35, robot.curRoll * 0.35);
    aimChainBone('head', robot.curPitch + speakNod, robot.curYaw, robot.curRoll);

    // Legs & Knees (with optional Knee IK Handle pole override!)
    const solveLegWithKneeHandle = (side, poleX) => {
      const kh = ikHandles[`${side}_knee`], uB = b[`${side}upleg`], lB = b[`${side}leg`], fB = b[`${side}foot`];
      if (kh.overrideActive && uB) { uB.getWorldPosition(_v1); _ikPole.copy(kh.worldPos).sub(_v1).normalize(); }
      else _ikPole.copy(_bodyFwd).multiplyScalar(1.0).addScaledVector(_bodyRight, poleX).setY(0.2).normalize();
      solveTwoBoneIK(uB, lB, fB, robot.feet[side].cur, _ikPole, side === 'left' ? robot.lengths.lThigh : robot.lengths.rThigh, side === 'left' ? robot.lengths.lShin : robot.lengths.rShin);
    };
    solveLegWithKneeHandle('left', 0.08);
    solveLegWithKneeHandle('right', -0.08);

    const orientFoot = (footBone, toeBone, fKey, tKey, fs) => {
      const fc = robot.boneCal[fKey], tc = robot.boneCal[tKey];
      if (footBone && fc) { _e1.set(fs.pitch, robot.bodyYaw, 0, 'YXZ'); _q1.setFromEuler(_e1); _v1.set(0, -0.2, 0.98).applyQuaternion(_q1).normalize(); _v2.set(0, 1, 0).applyQuaternion(_q1); aimBoneWorld(footBone, fc.dirLocal, fc.upLocal, _v1, _v2); }
      if (toeBone && tc) { _e1.set(fs.toe, robot.bodyYaw, 0, 'YXZ'); _q1.setFromEuler(_e1); _v1.set(0, 0, 1).applyQuaternion(_q1); _v2.set(0, 1, 0).applyQuaternion(_q1); aimBoneWorld(toeBone, tc.dirLocal, tc.upLocal, _v1, _v2); }
    };
    orientFoot(b.leftfoot, b.lefttoebase, 'leftfoot', 'lefttoebase', robot.feet.left);
    orientFoot(b.rightfoot, b.righttoebase, 'rightfoot', 'righttoebase', robot.feet.right);

    // Clavicles
    const aimClavicle = (side, armLocal) => {
      const bone = b[`${side}shoulder`], cal = robot.boneCal[`${side}shoulder`]; if (!bone || !cal) return;
      const s = side === 'left' ? 1 : -1;
      robotDirToWorld(s * 0.95, THREE.MathUtils.clamp((armLocal.y - 1.25) * 0.45, -0.08, 0.35), THREE.MathUtils.clamp((armLocal.z - 0.15) * 0.35, -0.1, 0.28), _v1);
      aimBoneWorld(bone, cal.dirLocal, cal.upLocal, _v1, _up);
    };
    aimClavicle('left', robot.curLArmLocal); aimClavicle('right', robot.curRArmLocal);

    // Arms with BVH Surface Collision + Elbow IK Handle Pole Override
    const solveArmWithBVHAndElbowHandle = (side, armLocal, fwdLocal, palmLocal, prevW, handVel, poleX) => {
      robotLocalToWorld(armLocal.x, armLocal.y, armLocal.z, _v1);
      if (dt > 1e-4) handVel.subVectors(_v1, prevW).divideScalar(dt);
      prevW.copy(_v1);

      if (robot.mode !== 'physics_action') collideRobotHandWithBVH(side, _v1, handVel, dt);
      else if (APP.bvh && APP.entities[0]) {
        if (APP.bvh.testMeshContactFast(_v1, 0.032, APP.entities[0], _robHit, true)) _v1.addScaledVector(_robHit.normal, _robHit.pen + 0.004);
      }

      const eh = ikHandles[`${side}_elbow`], aB = b[`${side}arm`], fB = b[`${side}forearm`], hB = b[`${side}hand`];
      if (eh.overrideActive && aB) { aB.getWorldPosition(_v2); _ikPole.copy(eh.worldPos).sub(_v2).normalize(); }
      else robotDirToWorld(poleX, -0.55, -0.74, _ikPole);

      solveTwoBoneIK(aB, fB, hB, _v1, _ikPole, side === 'left' ? robot.lengths.lUpper : robot.lengths.rUpper, side === 'left' ? robot.lengths.lFore : robot.lengths.rFore);
      if (hB && robot.boneCal[`${side}hand`]) {
        robotDirToWorld(fwdLocal.x, fwdLocal.y, fwdLocal.z, _v2);
        robotDirToWorld(-palmLocal.x, -palmLocal.y, -palmLocal.z, _v3);
        aimBoneWorld(hB, robot.boneCal[`${side}hand`].dirLocal, robot.boneCal[`${side}hand`].upLocal, _v2, _v3);
      }
    };
    solveArmWithBVHAndElbowHandle('left',  robot.curLArmLocal, robot.curLFwdLocal, robot.curLPalmLocal, _prevArmWL, _handVelL,  0.38);
    solveArmWithBVHAndElbowHandle('right', robot.curRArmLocal, robot.curRFwdLocal, robot.curRPalmLocal, _prevArmWR, _handVelR, -0.38);

    applyFingerBoneAngles('left', robot.curFingerAngles.left);
    applyFingerBoneAngles('right', robot.curFingerAngles.right);

    if (robot.heldObj) {
      const handBone = robot.heldSide === 'left' ? b.lefthand : b.righthand;
      if (handBone) {
        handBone.getWorldPosition(_v1); handBone.getWorldQuaternion(_q1);
        robot.heldObj.mesh.position.copy(robot.heldRelPos).applyQuaternion(_q1).add(_v1);
        robot.heldObj.mesh.quaternion.copy(_q1).multiply(robot.heldRelQuat);
        if (APP.bvh) APP.bvh.resolveEntityWorldCollisions(robot.heldObj, APP.bvh.getInteractiveEntities(), 0);
        robot.heldHistory.push({ p: robot.heldObj.mesh.position.clone(), t: nowMs });
        if (robot.heldHistory.length > 6) robot.heldHistory.shift();
      }
    }
    if (robot.heldRopeIdx !== -1) {
      const handBone = robot.heldSide === 'left' ? b.lefthand : b.righthand;
      if (handBone) {
        handBone.getWorldPosition(_v1);
        APP.rope.pos[robot.heldRopeIdx].copy(_v1).addScaledVector(_bodyFwd, 0.04);
        APP.rope.prev[robot.heldRopeIdx].copy(APP.rope.pos[robot.heldRopeIdx]);
      }
    }

    syncHandlesToBones();
  }

  const unsubUpdate = APP.onUpdate(updateIKFrame);

  APP.ik = {
    initRobot,
    getRobotPos: () => robot.worldPos,
    getEyeTransform: (outPos, outLookAt) => {
      if (!robot.ready || !robot.bones.head) return false;
      robot.bones.head.getWorldPosition(_v1);
      outPos.set(_v1.x + _bodyFwd.x * 0.08, _v1.y + 0.04, _v1.z + _bodyFwd.z * 0.08);
      outLookAt.copy(robot.lookTargetPos);
      return true;
    },
    setLookTarget: (t) => { robot.lookTargetName = String(t || 'teacher').toLowerCase(); },
    setSpeaking: (sp, lvl) => { robot.isSpeaking = !!sp; robot.audioLevel = Number(lvl) || 0; },
    getStatus: () => ({
      world_pos: [Number(robot.worldPos.x.toFixed(2)), 0, Number(robot.worldPos.z.toFixed(2))],
      body_yaw_deg: Math.round(THREE.MathUtils.radToDeg(robot.bodyYaw)),
      walking: robot.walkTarget.active, mode: robot.mode,
      holding_object: robot.heldObj?.id || (robot.heldRopeIdx !== -1 ? 'rope' : null),
      looking_at: robot.lookTargetName, handles_visible: handlesGroup.visible
    }),
    onObjectFlying: (obj) => {
      const p = obj.mesh.position, dX = p.x - robot.worldPos.x, dZ = p.z - robot.worldPos.z;
      if (Math.hypot(dX, dZ) < 0.85 && p.y > 0.75 && p.y < 1.95 && robot.mode !== 'imitate') {
        robot.mode = 'reflex_dodge'; robot.reflexTimer = 0.75; robot.reflexDirX = dX >= 0 ? -1 : 1;
        robot.lookTargetName = obj.id;
        APP.notifyWorldEvent?.(`Teacher threw ${obj.id} fast toward you and you dodged!`);
        return true;
      }
      return false;
    },
    walkTo, improviseMotion, relaxPose, interactPhysics, startImitation, stopImitation, playClip, startInspiredAction,
    setHandlesVisible, toggleHandles, areHandlesVisible: () => handlesGroup.visible,
    tryGrabHandle, raycastHandles, moveHandle, releaseHandle
  };

  APP._ikCleanup = function () {
    unsubUpdate();
    if (handlesGroup.parent) handlesGroup.parent.remove(handlesGroup);
    delete APP.ik;
  };

  // If Xbot.glb already finished loading before ik.txt arrived, initialize immediately!
  if (APP.robotModel) initRobot(APP.robotModel);
})();