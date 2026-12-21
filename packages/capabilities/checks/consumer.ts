import { operations, type Mailbit } from "@mailbit/capabilities";

export const archiveArgs = operations["email.archive"].args.parse(["email-id"]);
export type Archive = Mailbit["email"]["archive"];

// @ts-expect-error Normal imports do not declare the script global.
void mailbit;
