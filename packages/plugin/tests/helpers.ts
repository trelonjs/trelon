import { spawn } from "node:child_process";
import { createServer as createNetServer } from "node:net";

async function getFreePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const srv = createNetServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr !== "object") {
        srv.close();
        reject(new Error("expected tcp address"));
        return;
      }
      const { port } = addr;
      srv.close(() => resolvePort(port));
    });
  });
}

/** Spawns a built Nitro node-server bundle on an ephemeral port and waits until it accepts HTTP requests. */
export async function startBuiltServer(
  entryPath: string,
): Promise<{ baseUrl: string; stop: () => void }> {
  const port = await getFreePort();
  const child = spawn("node", [entryPath], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  child.stdout?.on("data", (chunk) => (logs += String(chunk)));
  child.stderr?.on("data", (chunk) => (logs += String(chunk)));

  const baseUrl = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 8000;
  const poll = async (): Promise<{ baseUrl: string; stop: () => void }> => {
    if (child.exitCode !== null) {
      throw new Error(`Nitro server exited early (${child.exitCode}):\n${logs}`);
    }
    try {
      await fetch(`${baseUrl}/`);
      return { baseUrl, stop: () => child.kill() };
    } catch {
      if (Date.now() >= deadline) {
        child.kill();
        throw new Error(`Timed out waiting for Nitro server at ${baseUrl}:\n${logs}`);
      }
      await new Promise((r) => setTimeout(r, 50));
      return poll();
    }
  };
  return poll();
}
