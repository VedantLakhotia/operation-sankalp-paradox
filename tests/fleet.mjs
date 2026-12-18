// Run with node --test tests/fleet.mjs. Load the game's TS through its existing Vite toolchain.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { Group, Ray, Scene, Vector3 } from 'three';

const server = await createServer({
  configFile: false, server: { middlewareMode: true, hmr: false, watch: null },
  optimizeDeps: { noDiscovery: true },
});
after(() => server.close());
const { hull, separation } = await server.ssrLoadModule('/src/engine/hulls.ts');
const { ThreatDirector } = await server.ssrLoadModule('/src/engine/threats.ts');

test('bow, stern, crossing and coincident hull contacts resolve without residual overlap', () => {
  for (const angle of [0, 0.5, Math.PI / 2, Math.PI]) {
    for (const z of [-66, -22, 0, 22, 66]) {
      const a = hull(0, 0, 0, { length: 135, beam: 20 });
      const b = hull(0, z, angle, { length: 28, beam: 7 });
      const push = separation(a, b);
      assert.ok(push);
      a.x += push.x;
      a.z += push.z;
      assert.equal(separation(a, b), null);
    }
  }
});

const noop = () => {};
// Stub only rendering assets and audio. Simulate the director with actual shell damage.
function simulation(stage) {
  const assets = {
    instantiateNormalized(key, { targetLength: length }) {
      const root = new Group();
      const beam = key === 'patrol' ? 7 : 20;
      root.userData.bounds = { length, beam };
      return { root, length, beam };
    },
  };
  const director = new ThreatDirector(new Scene(), assets, new Proxy({}, { get: () => noop }));
  const target = (id, targetLength) => ({
    id, mesh: assets.instantiateNormalized(id, { targetLength }).root,
    integrity: 100, destroyed: false, worldPos: new Vector3(), damagePoints: [],
  });
  const player = target('player', 135);
  const targets = [player];
  if (stage === 2) targets.push(target('tanker', 118));
  director.reset(0, stage);
  let elapsed = 0;
  function tick() {
    const pos = player.worldPos;
    return director.update(0.05, elapsed += 0.05, pos.z, pos, 0, targets, noop, noop,
      noop, noop, noop, (x, z) => pos.add(new Vector3(x, 0, z)));
  }
  return { director, targets, tick };
}

test('both patrol waves, relays, boss phase B and BrahMos victory', () => {
  const { director, targets, tick } = simulation(1);
  function shoot(entity, count) {
    for (let i = 0; i < count; i++) {
      const point = new Vector3(entity.x, 4, entity.z);
      director.firePlayerShell(point.clone().add(new Vector3(0, 0, 16)), point);
      tick();
    }
  }
  for (let i = 0; i < 5; i++) shoot(director.usvs[0], 6);
  assert.equal(tick().missionStep, 2);
  assert.equal(director.buoys.length, 3);
  for (const buoy of [...director.buoys]) shoot(buoy, buoy.hp / 12);
  assert.equal(tick().missionStep, 3);
  const boss = director.bossCorvette;
  assert.equal(boss.shieldMesh.visible, false);
  targets[0].worldPos.set(0, 0, boss.z + 240);
  shoot(boss, 25);
  assert.ok(tick().brahmosReady);
  const launch = targets[0].worldPos.clone();
  const aim = new Vector3(boss.x, 8, boss.z);
  director.launchBrahMos(launch, new Ray(launch, aim.clone().sub(launch).normalize()), aim);
  for (let i = 0; i < 130; i++) tick();
  assert.ok(tick().missionComplete);
  director.dispose();
});

test('convoy pushes an overlapping escort clear and continues through extraction', () => {
  const { director, targets: [player, tanker], tick } = simulation(2);
  tanker.worldPos.x = 8;
  for (let i = 0; i < 1750; i++) {
    tanker.worldPos.z -= 18 * 0.05;
    tick();
    const box = t => hull(t.worldPos.x, t.worldPos.z, 0, t.mesh.userData.bounds);
    assert.equal(separation(box(player), box(tanker)), null);
    for (const boat of director.usvs) {
      assert.ok(Number.isFinite(boat.x + boat.z));
      assert.equal(boat.x, boat.group.position.x);
    }
  }
  assert.ok(tanker.worldPos.z <= -1550);
  director.dispose();
});

test('patrol contact, jammer tracking and mission reset', () => {
  const { director, targets: [player], tick } = simulation(1);
  player.worldPos.set(80, 0, -250);
  const boat = director.usvs[0];
  boat.x = 80;
  boat.z = -228;
  director.triggerCountermeasure('ew', player.worldPos, player.worldPos.z);
  tick();
  assert.equal(separation(
    hull(80, -250, 0, player.mesh.userData.bounds),
    hull(boat.x, boat.z, boat.group.rotation.y, boat.group.userData.bounds)
  ), null);
  assert.ok(director.ewDome.position.equals(player.worldPos));
  assert.equal(director.ewDome.material.depthWrite, false);
  assert.equal(boat.wake.mesh.material.depthWrite, false);
  const size = director.root.children.length;
  for (let i = 0; i < 4; i++) {
    director.reset(0, 1);
    assert.equal(director.root.children.length, size);
    assert.equal(director.ewDome.visible, false);
    assert.equal(tick().patrolKills, 0);
  }
  director.dispose();
});
