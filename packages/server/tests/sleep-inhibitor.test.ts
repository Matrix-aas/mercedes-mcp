// packages/server/tests/sleep-inhibitor.test.ts
import { expect, test } from "bun:test";
import { inhibitSleep } from "../src/sleep-inhibitor";

test("on non-darwin it is a no-op: never spawns, stop() is safe", () => {
  let spawned = 0;
  const inh = inhibitSleep({ platform: "linux", spawnImpl: () => { spawned++; return { kill() {} }; } });
  expect(spawned).toBe(0);     // no caffeinate spawned off-darwin
  expect(() => inh.stop()).not.toThrow();
});

test("on darwin it spawns the inhibitor once and stop() kills it", () => {
  let spawned = 0, killed = 0;
  const inh = inhibitSleep({ platform: "darwin", spawnImpl: () => { spawned++; return { kill() { killed++; } }; } });
  expect(spawned).toBe(1);     // assertion held for the run
  expect(killed).toBe(0);
  inh.stop();
  expect(killed).toBe(1);      // released on stop
});

test("stop() is idempotent — the inhibitor is killed at most once", () => {
  let killed = 0;
  const inh = inhibitSleep({ platform: "darwin", spawnImpl: () => ({ kill() { killed++; } }) });
  inh.stop();
  inh.stop();
  inh.stop();
  expect(killed).toBe(1);
});

test("if the inhibitor can't be spawned (caffeinate missing → null), stop() is still safe", () => {
  const inh = inhibitSleep({ platform: "darwin", spawnImpl: () => null });
  expect(() => inh.stop()).not.toThrow();
});
