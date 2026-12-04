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
  emailAndPassword: {
    enabled: true,
  },
  socialProviders: {
    google: GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET
      ? {
          clientId: GOOGLE_CLIENT_ID,
          clientSecret: GOOGLE_CLIENT_SECRET,
          includeGrantedScopes: false,
        }
      : undefined,
    microsoft: MICROSOFT_CLIENT_ID && MICROSOFT_CLIENT_SECRET
      ? {
          clientId: MICROSOFT_CLIENT_ID,
          clientSecret: MICROSOFT_CLIENT_SECRET,
          tenantId: "common",
          disableDefaultScope: true,
          disableProfilePhoto: true,
          scope: ["openid", "profile", "email"],
        }
      : undefined,
  },
  trustedOrigins: [
    ...(process.env.CORS_ORIGIN ?? "http://localhost:1420").split(",").map((origin) => origin.trim()),
    "tauri://localhost", "http://tauri.localhost", "https://tauri.localhost",
  ],
});
