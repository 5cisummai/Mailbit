import { betterAuth } from "better-auth";
import { bearer } from "better-auth/plugins";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import * as schema from "../db/auth-schema";
import { db } from "../db/client";

const {
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  MICROSOFT_CLIENT_ID,
  MICROSOFT_CLIENT_SECRET,
} = process.env;

export const auth = betterAuth({
  database: drizzleAdapter(db, {
    provider: "pg",
    schema,
  }),
  plugins: [bearer()],
  disabledPaths: [
    "/get-access-token",
    "/refresh-token",
    "/link-social",
    "/sign-up/email",
    "/sign-in/email",
    "/change-password",
    "/request-password-reset",
    "/reset-password",
    "/verify-password",
  ],
  account: {
    encryptOAuthTokens: true,
    updateAccountOnSignIn: false,
    accountLinking: { disableImplicitLinking: true },
    additionalFields: { mailboxEmail: { type: "string", required: false, input: false, returned: false } },
  },
  socialProviders: {
    google: GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
      ? {
          clientId: GOOGLE_CLIENT_ID,
          clientSecret: GOOGLE_CLIENT_SECRET,
          includeGrantedScopes: false,
          prompt: "select_account",
        }
      : undefined,
    microsoft: MICROSOFT_CLIENT_ID && MICROSOFT_CLIENT_SECRET
      ? {
          clientId: MICROSOFT_CLIENT_ID,
          clientSecret: MICROSOFT_CLIENT_SECRET,
          tenantId: "common",
          disableDefaultScope: true,
          prompt: "select_account",
          scope: ["openid", "profile", "email", "User.Read"],
        }
      : undefined,
  },
  trustedOrigins: [
    ...(process.env.CORS_ORIGIN ?? "http://localhost:1420").split(",").map((origin) => origin.trim()),
    "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost",
  ],
});
