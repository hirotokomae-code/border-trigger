import * as THREE from 'three';
import { getTriggerDef } from '../config/triggers.js';

/**
 * オンラインPvP用：他プレイヤー・リモートAIから受信した攻撃・スキル・障害物破壊イベントを
 * ローカル画面へ忠実に再現する専用モジュール。
 */
export function replayRemoteAction(action, fighters, ctx) {
  if (!action || !action.kind) return;
  const { scene, physics, effects, events, deployables, spawnProjectile } = ctx;

  if (action.kind === 'wall_damage') {
    let solid = physics.solids[action.solidIndex];
    if ((!solid || (action.solidId && solid.id !== action.solidId)) && action.solidId) {
      solid = physics.solids.find((s) => s.id === action.solidId);
    }
    if (solid && !solid.destroyed) {
      const collapsed = physics.syncSolidDamage(
        solid,
        Number(action.damage) || 0,
        typeof action.hpAfter === 'number' ? action.hpAfter : undefined,
        Boolean(action.destroyed),
        scene,
        effects
      );
      if (collapsed && events) {
        events.emit('sfx', { type: 'shieldBreak' });
      }
    }
    return;
  }

  const actor = fighters.find((f) => f.id === action.actorId);
  if (!actor || !actor.alive) return;

  if (action.kind === 'slash') {
    actor.model.triggerSwing(action.hand || 'main');
    const o = action.origin ? new THREE.Vector3(...action.origin) : actor.getCenterPosition();
    effects.spawnSlashArc(
      o,
      action.yaw ?? actor.yaw,
      action.pitch ?? actor.pitch,
      action.range || 3.3,
      action.arcDeg || 112,
      action.color || 0x38d9ff,
      Boolean(action.isHeavy)
    );
    if (action.triggerId === 'scorpion') {
      const fwd = new THREE.Vector3(-Math.sin(action.yaw ?? actor.yaw), 0, -Math.cos(action.yaw ?? actor.yaw));
      effects.spawnHitSpark(o.clone().addScaledVector(fwd, 1.3), 0x22ff99, 6);
    }
    return;
  }

  if (action.kind === 'senku') {
    actor.model.triggerSwing(action.hand || 'main');
    actor.model.triggerSenkuExtend();
    const o = action.origin ? new THREE.Vector3(...action.origin) : actor.getCenterPosition();
    effects.spawnSenkuSlash(o, action.yaw ?? actor.yaw, action.pitch ?? actor.pitch, action.range || 14.5, action.arcDeg || 76);
    if (events) events.emit('sfx', { type: 'slash', isHeavy: true, isSenku: true });
    return;
  }

  if (action.kind === 'mantis') {
    actor.model.triggerSwing('main');
    actor.model.triggerSwing('sub');
    actor.model.triggerMantisExtend();
    const o = action.origin ? new THREE.Vector3(...action.origin) : actor.getCenterPosition();
    effects.spawnMantisWhip(
      o,
      action.yaw ?? actor.yaw,
      action.pitch ?? actor.pitch,
      action.range || 9.5,
      action.arcDeg || 108,
      action.swingSign || 1
    );
    if (events) events.emit('sfx', { type: 'slash', isHeavy: true, isSenku: true });
    return;
  }

  if (action.kind === 'sniper') {
    actor.model.triggerRecoil(action.hand || 'main');
    if (action.muzzle && action.endPoint) {
      const m = new THREE.Vector3(...action.muzzle);
      const e = new THREE.Vector3(...action.endPoint);
      effects.spawnMuzzleFlash(m, action.color || 0xf43f5e, 1.5);
      effects.spawnSniperBeam(m, e, action.color || 0xf43f5e);
      effects.spawnHitSpark(e, action.color || 0xf43f5e, 8);
    }
    if (events) events.emit('sfx', { type: 'shoot', triggerId: 'ibis' });
    return;
  }

  if (action.kind === 'grasshopper') {
    const p = action.pos ? new THREE.Vector3(...action.pos) : actor.position.clone();
    effects.spawnGrasshopperPad(p);
    return;
  }

  if (action.kind === 'thruster') {
    actor.model.triggerThrusterFlame((action.duration || 0.28) + 0.12);
    if (action.pos && action.dir) {
      effects.spawnThrusterJet(new THREE.Vector3(...action.pos), new THREE.Vector3(...action.dir));
    }
    return;
  }

  if (action.kind === 'step') {
    if (action.pos) {
      effects.spawnStepBurst(new THREE.Vector3(...action.pos), actor.team);
      effects.spawnAfterimage(actor.position, actor.yaw, actor.team, false);
    }
    return;
  }

  if (action.kind === 'escudo' && action.pos) {
    deployables.spawnEscudoWall(
      actor.id,
      actor.team,
      new THREE.Vector3(...action.pos),
      action.yaw ?? actor.yaw,
      getTriggerDef('escudo'),
      action.modeId || 'vertical'
    );
    return;
  }

  if (action.kind === 'spider' && action.pos) {
    deployables.spawnSpiderZone(actor.id, actor.team, new THREE.Vector3(...action.pos), getTriggerDef('spider'));
    return;
  }

  if (action.kind === 'lead_hit' && action.targetId) {
    const target = fighters.find((f) => f.id === action.targetId);
    if (target && target.alive) {
      target.applyLeadHit(action.stacks || 1, actor, effects, events);
    }
    return;
  }

  if (action.kind === 'shoot' && Array.isArray(action.shots)) {
    actor.model.triggerRecoil(action.hand || 'main');
    if (action.baseOrigin) {
      effects.spawnMuzzleFlash(
        new THREE.Vector3(...action.baseOrigin),
        action.color || 0x38d9ff,
        action.explosive ? 1.35 : 0.95
      );
    }
    const target = action.targetId ? fighters.find((f) => f.id === action.targetId) : null;
    const curveTarget = Array.isArray(action.curveTargetPos) ? new THREE.Vector3(...action.curveTargetPos) : null;
    for (const s of action.shots) {
      if (!s.o || !s.d) continue;
      spawnProjectile({
        owner: actor,
        triggerId: action.triggerId || 'asteroid',
        origin: new THREE.Vector3(...s.o),
        direction: new THREE.Vector3(...s.d),
        speed: action.speed || 48,
        damage: 0,
        lifetime: action.lifetime || 2.2,
        homing: Boolean(action.homing),
        target,
        turnRate: action.turnRate || 3.2,
        curved: Boolean(action.curved),
        curvePattern: action.curvePattern || 'curve_right',
        curveStrength: typeof action.curveStrength === 'number' ? action.curveStrength : 1.0,
        curveTargetPos: curveTarget,
        explosive: Boolean(action.explosive),
        blastRadius: action.blastRadius || 0,
        isLeadBullet: Boolean(action.isLeadBullet),
        leadStacks: action.leadStacks || 1,
        color: action.color || 0x38d9ff,
        isVisualOnly: true,
      });
    }
  }
}
