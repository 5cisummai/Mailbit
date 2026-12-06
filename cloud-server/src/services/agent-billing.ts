import type { LanguageModelMiddleware } from "ai";
import { withAiBilling } from "./billing";

type WrapStream = NonNullable<LanguageModelMiddleware["wrapStream"]>;
type ProviderStream = Awaited<ReturnType<WrapStream>>;
type StreamPart = ProviderStream["stream"] extends ReadableStream<infer Part> ? Part : never;
type Finish = Extract<StreamPart, { type: "finish" }>;

export function agentBilling(userId: string): LanguageModelMiddleware {
  return {
    wrapGenerate: ({ doGenerate }) => withAiBilling(userId, "agent", async () => doGenerate()),
    wrapStream: ({ doStream, params }) => {
      const opened = Promise.withResolvers<ProviderStream>();
      const finished = Promise.withResolvers<Finish>();
      const aborted = () => finished.reject(new Error("Agent model stream was aborted."));
      // The provider or caller can cancel before the billing callback has started.
      void finished.promise.catch(() => {});
      params.abortSignal?.addEventListener("abort", aborted, { once: true });

      const billed = withAiBilling(userId, "agent", async () => {
        params.abortSignal?.throwIfAborted();
        const result = await doStream();
        const reader = result.stream.getReader();
        opened.resolve({
          ...result,
          stream: new ReadableStream<StreamPart>({
            async pull(controller) {
              try {
                const { done, value } = await reader.read();
                if (done) {
                  throw new Error("Agent model stream ended before reporting usage.");
                }
                if (value.type === "finish") {
                  finished.resolve(value);
                  await billed;
                  controller.enqueue(value);
                  controller.close();
                  await reader.cancel().catch(() => {});
                } else if (value.type === "error") {
                  throw value.error;
                } else {
                  controller.enqueue(value);
                }
              } catch (error) {
                finished.reject(error);
                controller.error(error);
                await reader.cancel().catch(() => {});
              }
            },
            cancel(reason) {
              finished.reject(reason ?? new Error("Agent model stream was cancelled."));
              return reader.cancel(reason);
            },
          }),
        });
        return finished.promise;
      });
      void billed.catch((error) => opened.reject(error)).finally(() => {
        params.abortSignal?.removeEventListener("abort", aborted);
      });
      return opened.promise;
    },
  };
}
