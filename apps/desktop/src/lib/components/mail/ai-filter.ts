import {
  applyCategories, categoryCreationVersion, categorizationRequest, isValidProposal, proposeCategories, proposalError,
  type CategorizationProgress, type CategoryProposal,
} from "../../settings/categorization";
import { validTaxonomy } from "./category-snapshot";

type Request = <T>(path: string, options?: RequestInit) => Promise<T>;

export type AiFilterState = {
  prompt: string;
  progress?: CategorizationProgress;
  review?: CategoryProposal;
  reviewVersion?: number;
  busy?: "loading" | "generating" | "applying";
  requiresRefresh: boolean;
  error: string;
  notice: string;
};

export function initialAiFilterState(): AiFilterState {
  return { prompt: "", requiresRefresh: false, error: "", notice: "" };
}

export function createAiFilter(
  request: Request,
  mailboxId: string,
  get: () => AiFilterState,
  set: (state: AiFilterState) => void,
  onChanged: (mailboxId: string, previousVersion: number, confirmed: boolean) => void,
) {
  const lifetime = new AbortController();
  const signal = (timeout = 30_000) => AbortSignal.any([lifetime.signal, AbortSignal.timeout(timeout)]);
  const update = (patch: Partial<AiFilterState>) => {
    if (!lifetime.signal.aborted) set({ ...get(), ...patch });
  };
  const detail = (error: unknown) => error instanceof Error ? error.message : "Try again.";

  async function refresh() {
    if (get().busy) return;
    update({ busy: "loading", error: "" });
    try {
      const progress = await categorizationRequest(request, mailboxId, "GET", signal());
      if (!validTaxonomy(progress?.taxonomy)) {
        throw new Error("Custom categories are unavailable on this server.");
      }
      update({ progress, requiresRefresh: false });
    } catch (error) {
      update({ progress: undefined, requiresRefresh: true, error: `Could not load category status. ${detail(error)}` });
    } finally {
      update({ busy: undefined });
    }
  }

  async function generate() {
    const state = get();
    if (state.busy || state.review || state.requiresRefresh || !state.prompt.trim() || !state.progress?.taxonomy) return;
    const version = categoryCreationVersion(state.progress);
    update({ busy: "generating", error: "", notice: "" });
    try {
      const review = await proposeCategories(request, mailboxId, state.prompt.trim(), signal(120_000));
      if (!isValidProposal(review)) throw new Error("The server returned an invalid proposal.");
      update({ review, reviewVersion: version });
    } catch (error) {
      update({ error: `Could not generate categories. ${detail(error)}` });
    } finally {
      update({ busy: undefined });
    }
  }

  async function apply() {
    const state = get();
    if (state.busy || state.requiresRefresh || !state.review || state.reviewVersion === undefined ||
      state.reviewVersion !== categoryCreationVersion(state.progress) || proposalError(state.review)) return;
    const version = state.reviewVersion;
    update({ busy: "applying", error: "", notice: "" });
    try {
      await applyCategories(request, mailboxId, state.review, version, signal(120_000));
      if (lifetime.signal.aborted) return;
      onChanged(mailboxId, version, true);
      update({ review: undefined, reviewVersion: undefined, progress: undefined, requiresRefresh: true,
        notice: "View saved. Mailbit is categorizing recent messages." });
    } catch (error) {
      if (!lifetime.signal.aborted) onChanged(mailboxId, version, false);
      update({ requiresRefresh: true,
        error: `Could not confirm categories were applied. Refresh status before retrying; your preview is preserved. ${detail(error)}` });
    } finally {
      update({ busy: undefined });
    }
  }

  return { refresh, generate, apply, dispose: () => lifetime.abort() };
}
