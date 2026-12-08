// Schema-first boundary validation. Route handlers should parse untrusted JSON
// through these helpers instead of casting `req.json()` results.
import { z } from "zod";
import { fail } from "./api";

function issueMessage(error: z.ZodError): string {
  const issue = error.issues[0];
  if (!issue) return "Invalid request body";
  const path = issue.path.filter((part) => typeof part === "string" || typeof part === "number").join(".");
  return `${path ? `${path}: ` : ""}${issue.message}`.slice(0, 220);
}

export function parseSchema<S extends z.ZodTypeAny>(value: unknown, schema: S): z.output<S> {
  const parsed = schema.safeParse(value);
  if (!parsed.success) fail(400, "VALIDATION", issueMessage(parsed.error));
  return parsed.data;
}

export function parseJsonText<S extends z.ZodTypeAny>(raw: string, schema: S): z.output<S> {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    fail(400, "VALIDATION", "Malformed JSON request");
  }
  return parseSchema(value, schema);
}

export async function parseJsonBody<S extends z.ZodTypeAny>(
  req: { json(): Promise<unknown> },
  schema: S,
): Promise<z.output<S>> {
  let value: unknown;
  try {
    value = await req.json();
  } catch {
    fail(400, "VALIDATION", "Malformed JSON request");
  }
  return parseSchema(value, schema);
}
