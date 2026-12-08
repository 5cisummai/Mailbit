export type AgentModelOption = { id: string; label: string };

/** Models available in the agent composer. Selection is local UI only until chat wiring lands. */
export const AGENT_MODEL_OPTIONS: readonly AgentModelOption[] = [
  { id: "openai/gpt-6-luna", label: "GPT-6 Luna" },
  { id: "openai/gpt-4.1-mini", label: "GPT-4.1 Mini" },
  { id: "anthropic/claude-sonnet-4", label: "Claude Sonnet 4" },
] as const;

export const DEFAULT_AGENT_MODEL_ID = AGENT_MODEL_OPTIONS[0].id;