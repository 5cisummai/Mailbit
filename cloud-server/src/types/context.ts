import { auth } from "../lib/auth";

export type AppEnv = {
  Bindings: { clientIP?: string };
  Variables: {
    session: typeof auth.$Infer.Session | null;
  };
};
