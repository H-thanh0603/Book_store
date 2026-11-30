// Next loads instrumentation in every runtime. Follow the file-convention
// contract and require the Node implementation only inside the nodejs branch —
// otherwise Edge compilation rejects Node-only process handlers even when the
// branch is unreachable at runtime.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  // eslint-disable-next-line @typescript-eslint/no-require-imports -- Next requires a runtime-conditional require so Edge never compiles the Node implementation.
  const node = require("./instrumentation-node") as typeof import("./instrumentation-node");
  return node.registerNode();
}
