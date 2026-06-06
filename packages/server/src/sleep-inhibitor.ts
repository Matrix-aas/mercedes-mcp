// packages/server/src/sleep-inhibitor.ts
// Keep the machine awake for the lifetime of a long-running task (the enrich run), so an idle laptop
// doesn't sleep mid-run — which would otherwise suspend codex and trip the wall-clock batch timeout.
//
// macOS only (via the built-in `caffeinate`); a graceful no-op elsewhere or if caffeinate is missing.
// HARD LIMIT: this prevents *idle* sleep only. It CANNOT stop lid-close (clamshell) sleep on battery —
// macOS forces that regardless. For a closed-lid unattended run, use AC power (or leave the lid open).

/** A held wake assertion; call stop() to release it. */
export interface SleepInhibitor { stop(): void; }

/** A spawned inhibitor process, or null if it couldn't start. Injected in tests. */
export type SpawnInhibitor = () => { kill(): void } | null;

/** Real spawn: `caffeinate -i -m -w <pid>` prevents idle system + disk sleep and self-exits when our
 *  process (pid) does — so the assertion is released even on a hard crash, not only via stop(). */
function spawnCaffeinate(): { kill(): void } | null {
  try {
    const proc = Bun.spawn(["caffeinate", "-i", "-m", "-w", String(process.pid)], {
      stdin: "ignore", stdout: "ignore", stderr: "ignore",
    });
    return { kill: () => { try { proc.kill(); } catch { /* already gone */ } } };
  } catch {
    return null; // caffeinate not on PATH → degrade to no-op
  }
}

/** Hold a no-idle-sleep assertion for the current process. Returns a handle whose stop() releases it
 *  (idempotent). Off-darwin, or if the inhibitor can't spawn, this is a no-op. */
export function inhibitSleep(opts?: { platform?: string; spawnImpl?: SpawnInhibitor }): SleepInhibitor {
  const platform = opts?.platform ?? process.platform;
  if (platform !== "darwin") return { stop() {} };

  const child = (opts?.spawnImpl ?? spawnCaffeinate)();
  let stopped = false;
  return {
    stop() {
      if (stopped) return;
      stopped = true;
      child?.kill();
    },
  };
}
