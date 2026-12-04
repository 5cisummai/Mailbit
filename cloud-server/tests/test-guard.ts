const databaseUrl = process.env.DATABASE_URL;

if (process.env.MAILBIT_TEST_RUNNER !== "1" || !databaseUrl) {
  throw new Error(
    "Server tests require `bun run test:integration`, which creates an isolated disposable database.",
  );
}

let databaseName = "";
try {
  databaseName = new URL(databaseUrl).pathname.slice(1);
} catch {
  // Report the same actionable guard error for malformed connection strings.
}

if (databaseName !== "mailbit_test") {
  throw new Error(
    "Refusing to run server tests unless DATABASE_URL targets the disposable mailbit_test database.",
  );
}
