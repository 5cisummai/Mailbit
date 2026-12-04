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
  disabledPaths: ["/get-access-token", "/refresh-token"],
  account: { encryptOAuthTokens: true },
  emailAndPassword: {
    enabled: true,
  },
  socialProviders: {
    google: GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
      ? {
          clientId: GOOGLE_CLIENT_ID,
          clientSecret: GOOGLE_CLIENT_SECRET,
          includeGrantedScopes: true,
          accessType: "offline",
          prompt: "select_account consent",
          scope: [
            "https://www.googleapis.com/auth/gmail.modify",
            "https://www.googleapis.com/auth/gmail.send",
            "https://www.googleapis.com/auth/contacts.readonly",
          ],
        }
      : undefined,
    microsoft: MICROSOFT_CLIENT_ID && MICROSOFT_CLIENT_SECRET
      ? {
          clientId: MICROSOFT_CLIENT_ID,
          clientSecret: MICROSOFT_CLIENT_SECRET,
          tenantId: "common",
          disableDefaultScope: true,
          // Azure accepts only one prompt value (not Google's "select_account consent").
          prompt: "consent",
          scope: ["openid", "profile", "email", "offline_access", "User.Read", "Contacts.Read", "Mail.ReadWrite", "Mail.Send"],
        }
      : undefined,
  },
  trustedOrigins: [
    ...(process.env.CORS_ORIGIN ?? "http://localhost:1420").split(",").map((origin) => origin.trim()),
    "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost",
  ],
});
