import { auth } from "../lib/auth";

export type AppEnv = {
  Variables: {
    session: typeof auth.$Infer.Session | null;
  };
};
