import { getQuickJS, type QuickJSDeferredPromise } from "quickjs-emscripten";

import { z } from "zod";

const stateSchema = z.record(z.string(), z.json());
type CodeState = z.infer<typeof stateSchema>;

export const maxCodeLength = 8_000;
const maxOutputLength = 16_000;
const maxReads = 10;
const runTimeoutMs = 5_000;
let activeRuns = 0;

type RunOptions = { readMailbox?: boolean; searchEmail?: (query: string) => Promise<unknown>; signal?: AbortSignal };

async function executeMailCode(
  code: string,
  selection: readonly string[],
  readEmail: (id: string) => Promise<unknown>,
  { readMailbox, searchEmail, signal }: RunOptions,
  state: CodeState,
): Promise<{ result: unknown; state: CodeState }> {
  if (code.length > maxCodeLength || signal?.aborted || activeRuns >= 4) {
    throw new Error("Code execution is unavailable.");
  }
  activeRuns++;
  try {
    const quickJS = await getQuickJS();
    using runtime = quickJS.newRuntime();
    runtime.setMemoryLimit(8 * 1024 * 1024);
    runtime.setMaxStackSize(256 * 1024);
    const deadline = performance.now() + runTimeoutMs;
    let sliceDeadline = deadline;
    runtime.setInterruptHandler(() =>
      performance.now() >= Math.min(deadline, sliceDeadline) || signal?.aborted === true,
    );
    function runSlice<T>(operation: () => T): T {
      sliceDeadline = performance.now() + 100;
      return operation();
    }
    using vm = runtime.newContext();
    const pending = new Set<QuickJSDeferredPromise>();
    const selected = new Set(selection.slice(0, maxReads));
    let reads = 0;
    let searches = 0;
    let closed = false;
    const pump = () => runSlice(() => vm.unwrapResult(runtime.executePendingJobs()));
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancel: (() => void) | undefined;

    try {
      const timeout = new Promise<never>((_, reject) => {
        cancel = () => reject(new Error("Code execution ended."));
        timer = setTimeout(cancel, runTimeoutMs);
        signal?.addEventListener("abort", cancel, { once: true });
        if (signal?.aborted) cancel();
      });

      const createBridge = (name: string, call: (input: string) => Promise<unknown>) => vm.newFunction(name, (arg) => {
        if (closed || signal?.aborted || performance.now() >= deadline || ++reads > maxReads) {
          throw new Error("Code execution read limit reached.");
        }
        if (vm.typeof(arg) !== "string") throw new Error("Expected a string.");
        const input = vm.getString(arg);
        const deferred = vm.newPromise();
        pending.add(deferred);
        const finish = (value: unknown, failed: boolean) => {
          if (closed) return;
          try {
            if (failed) {
              using error = vm.newError("The email could not be read.");
              deferred.reject(error);
            } else {
              using output = vm.newString(JSON.stringify(value));
              deferred.resolve(output);
            }
            pump();
          } catch {
            cancel?.();
          } finally {
            pending.delete(deferred);
            deferred.dispose();
          }
        };
        void Promise.resolve().then(() => {
          if (closed || signal?.aborted || performance.now() >= deadline) throw new Error("Code execution ended.");
          return call(input);
        }).then(
          (value) => finish(value, false), () => finish(undefined, true),
        );
        return deferred.handle;
      });
      using readBridge = createBridge("readSelectedEmail", async (id) => {
        if (!readMailbox && !selected.has(id)) throw new Error("Select the email before reading it.");
        return readEmail(id);
      });
      using searchBridge = createBridge("searchMailbox", async (query) => {
        if (!searchEmail || ++searches > 2) throw new Error("Mailbox search is unavailable or its limit was reached.");
        return searchEmail(query);
      });
      vm.setProp(vm.global, "readSelectedEmail", readBridge);
      vm.setProp(vm.global, "searchMailbox", searchBridge);
      runSlice(() => vm.unwrapResult(vm.evalCode(`
        const state = JSON.parse(${JSON.stringify(JSON.stringify(state))});
        const selection = Object.freeze({ emailIds: Object.freeze(${JSON.stringify([...selected])}) });
        const mailbit = (() => {
          const read = globalThis.readSelectedEmail;
          const search = globalThis.searchMailbox;
          const parse = JSON.parse;
          delete globalThis.readSelectedEmail;
          delete globalThis.searchMailbox;
          const get = async id => parse(await read(id));
          return Object.freeze({ email: Object.freeze({
            get,
            read: get,
            search: async query => parse(await search(query)),
          }) });
        })();
        const serializeResult = JSON.stringify;
      `, "setup.js", { type: "global" })).dispose());
      using result = runSlice(() => vm.unwrapResult(vm.evalCode(
        `(async () => serializeResult({ result: (await (${code})()) ?? null, state }))()`, "snippet.js", { type: "global" },
      )));
      const completion = vm.resolvePromise(result);
      const settled = Promise.race([completion, timeout]);
      // Handle sync pump failures without leaving a rejected host promise unobserved.
      void settled.catch(() => {});
      pump();
      using output = vm.unwrapResult(await settled);
      if (vm.typeof(output) !== "string") throw new Error("Return a JSON value.");
      const json = vm.getString(output);
      if (json.length > 2 * maxOutputLength + 24) throw new Error("Code output is too large.");
      const outputValue: unknown = JSON.parse(json);
      const envelope = z.strictObject({ result: z.json(), state: stateSchema }).parse(outputValue);
      if (JSON.stringify(envelope.result).length > maxOutputLength || JSON.stringify(envelope.state).length > maxOutputLength) {
        throw new Error("Code output or state is too large.");
      }
      return envelope;
    } finally {
      closed = true;
      clearTimeout(timer);
      if (cancel) signal?.removeEventListener("abort", cancel);
      for (const deferred of pending) deferred.dispose();
    }
  } finally {
    activeRuns--;
  }
}

export async function runMailCode(
  code: string, selection: readonly string[], readEmail: (id: string) => Promise<unknown>, options: RunOptions = {},
) {
  return (await executeMailCode(code, selection, readEmail, options, {})).result;
}

export function createMailCodeTurn() {
  let state: CodeState = {};
  let tail: Promise<unknown> = Promise.resolve();
  return (
    code: string, selection: readonly string[], readEmail: (id: string) => Promise<unknown>, options: RunOptions = {},
  ) => {
    const next = tail.then(async () => {
      const output = await executeMailCode(code, selection, readEmail, options, state);
      state = output.state;
      return output.result;
    });
    tail = next.catch(() => {});
    return next;
  };
}
