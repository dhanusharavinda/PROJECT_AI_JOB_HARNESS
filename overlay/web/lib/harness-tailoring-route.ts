import { spawn } from "node:child_process";
import { realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { acquireTrackerWrite, releaseTrackerWrite } from "@/lib/core/run-registry";

type TailoringRequest = {
  input: string;
  signal: AbortSignal;
  root: string;
  findReportFile: (number: string) => string | null;
};

type Receipt = {
  ok?: boolean;
  pdfPath?: string;
  reportNumber?: string | number;
  error?: string;
  public?: boolean;
};

const receiptLimit = 16 * 1024;
const overallTimeoutMs = 780_000;
const cancelGraceMs = 3_000;
const genericFailure = "The tailored CV could not be generated. Check the CV tailoring provider in Config and try again.";
const stages = {
  codex: "Tailoring with Codex",
  ollama: "Tailoring with local Ollama",
  deepseek: "Tailoring with DeepSeek",
  validate: "Checking CV structure and job titles",
  render: "Checking CV facts and rendering PDF",
};

function badRequest(error: string, status = 400) {
  return Response.json({ error }, { status });
}

async function privateFile(file: string, root: string, folder: string, extension: RegExp) {
  if (!isAbsolute(file)) return null;
  const [path, base, workspace] = await Promise.all([realpath(file), realpath(join(root, folder)), realpath(root)]);
  const local = relative(base, path);
  if (relative(join(workspace, folder), base) || !local || local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local)
    || !extension.test(path) || !(await stat(path)).isFile()) return null;
  return path;
}

function readReceipt(text: string): Receipt | null {
  try {
    const last = text.trim().split(/\r?\n/).at(-1);
    const result = JSON.parse(last || "");
    return typeof result === "object" && result !== null && !Array.isArray(result) ? result : null;
  } catch {
    return null;
  }
}

function publicError(receipt: Receipt | null) {
  if (receipt?.ok === false && receipt.public === true && typeof receipt.error === "string") {
    return receipt.error.replace(/[\p{Cc}\p{Cf}]/gu, " ").replaceAll("\u2014", ",").trim().slice(0, 300) || genericFailure;
  }
  return genericFailure;
}

export async function runHarnessTailoring({ input, signal, root, findReportFile }: TailoringRequest) {
  if (!/^\d{1,10}$/.test(input)) return badRequest("Choose an evaluated report before tailoring a CV.");
  const harness = process.env.CAREER_OPS_HARNESS_ROOT;
  if (!harness || !isAbsolute(harness)) return badRequest("Start the dashboard through the job harness to tailor a CV.", 503);
  let report: string | null;
  let script: string | null;
  try {
    const found = findReportFile(input);
    report = found ? await privateFile(found, root, "reports", /\.md$/i) : null;
    script = await privateFile(join(harness, "scripts", "tailor-cv.mjs"), harness, "scripts", /\.mjs$/i);
  } catch {
    return badRequest("The saved report or tailoring runner is unavailable. Check the job harness setup.");
  }
  if (!report) return badRequest("No saved report was found. Evaluate the posting before tailoring your CV.", 404);
  if (!script) return badRequest("The job harness tailoring runner is unavailable.", 503);
  if (signal.aborted) return badRequest("The tailoring request was cancelled.", 499);

  const token = acquireTrackerWrite();
  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(process.execPath, [script, input, report, root], {
      cwd: harness,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe", "ipc"],
      windowsHide: true,
    });
  } catch {
    releaseTrackerWrite(token);
    return badRequest("Could not start the job harness tailoring runner.", 503);
  }

  let closed = false;
  let cancelled = false;
  let failure: string | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined;
  let kill: ReturnType<typeof setTimeout> | undefined;
  const encoder = new TextEncoder();

  function stop() {
    if (cancelled) return;
    cancelled = true;
    if (heartbeat) clearInterval(heartbeat);
    if (child.connected) {
      try { child.send("cancel", () => {}); } catch { /* The process may have finished. */ }
    }
    kill = setTimeout(() => child.kill(), cancelGraceMs);
  }

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let stdout = "";

      function send(event: { type: string; label?: string; msg?: string; tokens?: number; costUsd?: null }) {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
        } catch {
          closed = true;
          stop();
        }
      }

      function finish() {
        signal.removeEventListener("abort", stop);
        if (timer) clearTimeout(timer);
        if (heartbeat) clearInterval(heartbeat);
        if (kill) clearTimeout(kill);
        releaseTrackerWrite(token);
        if (!closed) {
          closed = true;
          try { controller.close(); } catch { /* Client transport is gone. */ }
        }
      }

      send({ type: "status", label: "Tailoring CV and preparing PDF" });
      heartbeat = setInterval(() => send({ type: "keepalive" }), 10_000);
      timer = setTimeout(() => {
        failure = "The tailoring run timed out. Check the selected model and try again.";
        stop();
      }, overallTimeoutMs);
      child.stdout?.setEncoding("utf8").on("data", (chunk: string) => {
        if (cancelled) return;
        stdout += chunk;
        if (stdout.length > receiptLimit) {
          stdout = "";
          failure = genericFailure;
          stop();
        }
      });
      child.stderr?.resume();
      child.on("message", message => {
        if (message && typeof message === "object" && "stage" in message && typeof message.stage === "string"
          && Object.hasOwn(stages, message.stage)) {
          send({ type: "status", label: stages[message.stage as keyof typeof stages] });
        }
      });
      child.once("error", () => {
        failure = "Could not start the job harness tailoring runner.";
      });
      child.once("close", async code => {
        try {
          if (closed || signal.aborted) return;
          const receipt = readReceipt(stdout);
          if (failure) {
            send({ type: "error", msg: failure });
          } else if (code === 0 && receipt?.ok === true && typeof receipt.pdfPath === "string"
            && await privateFile(receipt.pdfPath, root, "output", /\.pdf$/i)) {
            send({ type: "done", tokens: 0, costUsd: null });
          } else {
            send({ type: "error", msg: publicError(receipt) });
          }
        } catch {
          send({ type: "error", msg: genericFailure });
        } finally {
          finish();
        }
      });
      signal.addEventListener("abort", stop, { once: true });
      if (signal.aborted) stop();
    },
    cancel() {
      closed = true;
      stop();
    }
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      "X-Accel-Buffering": "no",
    },
  });
}
