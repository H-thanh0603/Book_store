#!/usr/bin/env tsx
// Static tenant-boundary ratchet. This is intentionally conservative: direct-org
// Prisma queries must carry org evidence in the query itself, and raw SQL touching
// tenant tables must name an org filter. Existing audited exceptions live in the
// checked-in baseline; new exceptions need a nearby `// tenant-ok: <reason>`.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import ts from "typescript";

const root = process.cwd();
const schemaPath = path.join(root, "prisma", "schema.prisma");
const baselinePath = process.env.TENANT_BASELINE
  ? path.resolve(process.env.TENANT_BASELINE)
  : path.join(root, "scripts", "tenant-boundary-baseline.json");
const scanRoots = [path.join(root, "src", "app", "api"), path.join(root, "src", "lib")];

const OPERATIONS = new Set([
  "findMany", "findFirst", "findFirstOrThrow", "findUnique", "findUniqueOrThrow",
  "count", "aggregate", "groupBy", "create", "createMany", "update", "updateMany",
  "upsert", "delete", "deleteMany",
]);
const READ_OR_WRITE_SCOPED_BY_WHERE = new Set([
  "findMany", "findFirst", "findFirstOrThrow", "findUnique", "findUniqueOrThrow",
  "count", "aggregate", "groupBy", "update", "updateMany", "upsert", "delete", "deleteMany",
]);
const CLIENT_ROOTS = new Set(["prisma", "prismaRead", "prismaWrite", "tx", "db", "client"]);
const RAW_SQL_NAMES = ["$queryRaw", "$queryRawUnsafe", "$executeRaw", "$executeRawUnsafe"];

// Raw SQL cannot be made type-aware without a database session. These are the
// tables whose rows are tenant-owned business data, customer PII, money, inventory,
// integration configuration, or webhook payload material. Infrastructure/system
// tables (JobRun, RateLimitBucket, SequenceCounter, SystemConfig, AuditLog) are
// deliberately outside this first ratchet.
const TENANT_TABLES = new Set([
  "Region", "Store", "Warehouse", "StockLocation", "User", "SupportConversation", "SupportMessage",
  "ServerCart", "StockAlert", "ShopperNotification", "AgentFeedback", "AgentChatTurn", "StagedChange",
  "CustomerMemory", "CustomerSession", "WishlistItem", "Category", "AttributeDefinition", "Brand", "Author",
  "Publisher", "Product", "ProductVariant", "ProductReview", "ProductBarcode", "AttributeValue", "PriceList",
  "Price", "InventoryBalance", "InventoryMovement", "InventoryAdjustment", "InventoryAdjustmentItem", "Supplier",
  "SupplierProductPrice", "PurchaseOrder", "PurchaseOrderItem", "GoodsReceipt", "GoodsReceiptItem", "StockTransfer",
  "StockTransferItem", "Customer", "LoyaltyAccount", "LoyaltyTransaction", "Promotion", "PromotionRedemption",
  "PromotionStore", "Bundle", "BundleItem", "Order", "OrderItem", "OrderStatusHistory", "PosTerminal", "PosShift",
  "PosTransaction", "PosTransactionItem", "Payment", "WebPayment", "Shipment", "ReturnPayment", "Return", "ReturnItem",
  "GiftCard", "GiftCardTransaction", "SupplierReturn", "SupplierReturnItem", "InventoryCount", "InventoryCountItem",
  "ReplenishmentSuggestion", "IntegrationJob", "IntegrationProvider", "WarehouseTask", "WarehouseTaskItem", "ExportJob",
  "LossAlert", "LossPreventionRule", "EInvoice", "EInvoiceAttempt", "WebhookEndpoint", "WebhookDelivery",
]);

type Violation = {
  fingerprint: string;
  kind: "prisma-direct-org" | "raw-sql";
  file: string;
  line: number;
  model?: string;
  operation?: string;
  tables?: string[];
  excerpt: string;
  message: string;
};

type Baseline = {
  version: 1;
  violations: Record<string, { kind: Violation["kind"]; file: string; message: string }>;
};

function lowerCamel(name: string): string {
  return name.charAt(0).toLowerCase() + name.slice(1);
}

function directOrgModels(): Map<string, string> {
  const schema = fs.readFileSync(schemaPath, "utf8");
  const out = new Map<string, string>();
  for (const match of schema.matchAll(/^model\s+(\w+)\s*\{([\s\S]*?)^\}/gm)) {
    const [, model, body] = match;
    if (/^\s*orgId\s+String/m.test(body) && model !== "Organization") out.set(lowerCamel(model), model);
  }
  return out;
}

function walk(dir: string, files: string[] = []): string[] {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (["generated", "node_modules", ".next"].includes(entry.name)) continue;
      walk(full, files);
    } else if (/\.tsx?$/.test(entry.name) && !/\.(test|spec)\.tsx?$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

function lineOf(sf: ts.SourceFile, node: ts.Node): number {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

function excerpt(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 220);
}

function makeFingerprint(v: Omit<Violation, "fingerprint">): string {
  const hash = crypto.createHash("sha256");
  hash.update([v.kind, v.file, v.model ?? "", v.operation ?? "", (v.tables ?? []).join(","), v.excerpt].join("|"));
  return hash.digest("hex").slice(0, 20);
}

function hasTenantOk(sf: ts.SourceFile, node: ts.Node): boolean {
  const full = sf.getFullText();
  if (/tenant-ok-file\s*:/.test(full.slice(0, 600))) return true;
  const start = node.getFullStart();
  const prefix = full.slice(Math.max(0, start - 320), start);
  return /tenant-ok\s*:/.test(prefix);
}

type VarDecl = { name: string; expr: ts.Expression; end: number };
type Vars = { declarations: VarDecl[] };

function collectVariables(sf: ts.SourceFile): Vars {
  const declarations: VarDecl[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      declarations.push({ name: node.name.text, expr: node.initializer, end: node.end });
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return { declarations };
}

function unwrap(expr: ts.Expression): ts.Expression {
  let cur = expr;
  for (;;) {
    if (ts.isParenthesizedExpression(cur) || ts.isAsExpression(cur) || ts.isSatisfiesExpression(cur) || ts.isTypeAssertionExpression(cur)) {
      cur = cur.expression;
      continue;
    }
    return cur;
  }
}

function resolveVariable(expr: ts.Expression, vars: Vars, position: number, depth = 0): ts.Expression {
  const unwrapped = unwrap(expr);
  if (depth >= 3 || !ts.isIdentifier(unwrapped)) return unwrapped;
  const candidates = vars.declarations.filter((d) => d.name === unwrapped.text && d.end <= position);
  const nearest = candidates.sort((a, b) => b.end - a.end)[0];
  return nearest ? resolveVariable(nearest.expr, vars, nearest.end, depth + 1) : unwrapped;
}

function objectLiteral(expr: ts.Expression | undefined, vars: Vars): ts.ObjectLiteralExpression | undefined {
  if (!expr) return undefined;
  const resolved = unwrap(resolveVariable(expr, vars, expr.getStart()));
  return ts.isObjectLiteralExpression(resolved) ? resolved : undefined;
}

function property(object: ts.ObjectLiteralExpression | undefined, name: string): ts.Expression | undefined {
  if (!object) return undefined;
  for (const prop of object.properties) {
    if (!ts.isPropertyAssignment(prop)) continue;
    const key = ts.isIdentifier(prop.name) || ts.isStringLiteral(prop.name) ? prop.name.text : undefined;
    if (key === name) return prop.initializer;
  }
  return undefined;
}

function appendResolvedIdentifiers(node: ts.Node, vars: Vars, seed: string): string {
  const parts = [seed];
  const seen = new Set<string>();
  const visit = (cur: ts.Node) => {
    if (ts.isIdentifier(cur) && !seen.has(cur.text)) {
      seen.add(cur.text);
      const init = resolveVariable(cur, vars, cur.getStart());
      if (init !== cur) parts.push(init.getText());
    }
    ts.forEachChild(cur, visit);
  };
  visit(node);
  return parts.join("\n");
}

function hasOrgEvidence(expr: ts.Expression | undefined, vars: Vars): boolean {
  if (!expr) return false;
  const resolved = resolveVariable(expr, vars, expr.getStart());
  const text = appendResolvedIdentifiers(resolved, vars, resolved.getText());
  return /\borgId\b/.test(text) || /\bwithOrg(?:ViaStore)?\s*\(/.test(text) || /\borg\s*:/.test(text) || /\b(?:orgWhere|subjectWhere)\s*\(/.test(text);
}

function callChain(expr: ts.Expression): { root: string; model: string; operation: string } | undefined {
  if (!ts.isPropertyAccessExpression(expr)) return undefined;
  const operation = expr.name.text;
  if (!OPERATIONS.has(operation)) return undefined;
  const target = expr.expression.getText();
  const parts = target.split(".");
  if (parts.length < 2) return undefined;
  const root = parts[0];
  const model = parts[parts.length - 1];
  if (!CLIENT_ROOTS.has(root)) return undefined;
  return { root, model, operation };
}

function scanPrismaCall(sf: ts.SourceFile, node: ts.CallExpression, vars: Vars, directModels: Map<string, string>, relFile: string): Violation | undefined {
  const chain = callChain(node.expression);
  if (!chain || !directModels.has(chain.model)) return undefined;
  const model = directModels.get(chain.model)!;
  const firstArg = node.arguments[0];
  const argObject = objectLiteral(firstArg, vars);
  let evidence = false;
  let missingPart = "where";
  if (chain.operation === "create" || chain.operation === "createMany") {
    missingPart = "data";
    evidence = hasOrgEvidence(property(argObject, "data") ?? firstArg, vars);
  } else if (READ_OR_WRITE_SCOPED_BY_WHERE.has(chain.operation)) {
    evidence = hasOrgEvidence(property(argObject, "where"), vars);
  }
  // If the argument object could not be read structurally, do not guess that it is safe.
  if (!firstArg || (!evidence && !argObject && !ts.isObjectLiteralExpression(unwrap(resolveVariable(firstArg, vars, firstArg.getStart()))))) {
    evidence = false;
  }
  if (evidence) return undefined;
  const base = {
    kind: "prisma-direct-org" as const,
    file: relFile,
    line: lineOf(sf, node),
    model,
    operation: chain.operation,
    excerpt: excerpt(node.getText(sf)),
    message: `${model}.${chain.operation} must carry org evidence in its ${missingPart} (use withOrg/requireOrgId, an org composite key, or add a reviewed tenant-ok exception)`,
  };
  return { ...base, fingerprint: makeFingerprint(base) };
}

function touchedTenantTables(sql: string): string[] {
  const tables: string[] = [];
  for (const table of TENANT_TABLES) {
    const quoted = new RegExp(`"${table}"\\b`);
    const bare = new RegExp(`\\b${table}\\b`);
    if (quoted.test(sql) || bare.test(sql)) tables.push(table);
  }
  return tables;
}

function sqlHasOrgEvidence(sql: string): boolean {
  return /orgId|orgFilter|tenantOrg|withOrg/i.test(sql);
}

function scanRawSql(sf: ts.SourceFile, node: ts.Node, vars: Vars, relFile: string): Violation | undefined {
  let sql = "";
  let rawName = "";
  if (ts.isTaggedTemplateExpression(node)) {
    const tag = node.tag.getText(sf);
    rawName = RAW_SQL_NAMES.find((name) => tag.endsWith(name)) ?? "";
    if (!rawName) return undefined;
    sql = node.template.getText(sf);
  } else if (ts.isCallExpression(node) && node.arguments.length > 0) {
    const expr = node.expression.getText(sf);
    rawName = RAW_SQL_NAMES.find((name) => expr.endsWith(name)) ?? "";
    if (!rawName || !rawName.endsWith("Unsafe")) return undefined;
    sql = node.arguments[0].getText(sf);
  } else {
    return undefined;
  }
  sql = appendResolvedIdentifiers(node, vars, sql);
  const tables = touchedTenantTables(sql);
  if (tables.length === 0 || sqlHasOrgEvidence(sql)) return undefined;
  const base = {
    kind: "raw-sql" as const,
    file: relFile,
    line: lineOf(sf, node),
    tables,
    excerpt: excerpt(sql),
    message: `${rawName} touches tenant table(s) ${tables.join(", ")} without visible org evidence; join/filter the org boundary or add a reviewed tenant-ok exception`,
  };
  return { ...base, fingerprint: makeFingerprint(base) };
}

function scanFile(file: string, directModels: Map<string, string>): Violation[] {
  const text = fs.readFileSync(file, "utf8");
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, path.extname(file) === ".tsx" ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const vars = collectVariables(sf);
  const relFile = path.relative(root, file).replaceAll(path.sep, "/");
  const out: Violation[] = [];
  const visit = (node: ts.Node) => {
    if (!hasTenantOk(sf, node)) {
      if (ts.isCallExpression(node)) {
        const prismaViolation = scanPrismaCall(sf, node, vars, directModels, relFile);
        if (prismaViolation) out.push(prismaViolation);
      }
      const rawViolation = scanRawSql(sf, node, vars, relFile);
      if (rawViolation) out.push(rawViolation);
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return out;
}

function loadBaseline(): Baseline {
  if (!fs.existsSync(baselinePath)) return { version: 1, violations: {} };
  return JSON.parse(fs.readFileSync(baselinePath, "utf8")) as Baseline;
}

function writeBaseline(violations: Violation[]) {
  const entries = violations
    .sort((a, b) => a.fingerprint.localeCompare(b.fingerprint))
    .map((v) => [v.fingerprint, { kind: v.kind, file: v.file, message: v.message }] as const);
  const baseline: Baseline = { version: 1, violations: Object.fromEntries(entries) };
  fs.writeFileSync(baselinePath, `${JSON.stringify(baseline, null, 2)}\n`);
}

const write = process.argv.includes("--write-baseline");
const files = scanRoots.flatMap((dir) => walk(dir)).sort();
const models = directOrgModels();
const scannedViolations = files.flatMap((file) => scanFile(file, models));
// Identical queries can occur more than once in a file (for example the same
// org-resolution helper copied across branches). Keep them distinct without
// using line numbers, which would invalidate the baseline on unrelated edits.
const seenFingerprints = new Map<string, number>();
const violations = scannedViolations.map((v) => {
  const seen = seenFingerprints.get(v.fingerprint) ?? 0;
  seenFingerprints.set(v.fingerprint, seen + 1);
  return seen === 0 ? v : { ...v, fingerprint: `${v.fingerprint}-${seen}` };
});

if (write) {
  writeBaseline(violations);
  console.log(`tenant-boundary baseline written: ${violations.length} checked-in findings`);
  process.exit(0);
}

const baseline = loadBaseline();
const fresh = violations.filter((v) => !baseline.violations[v.fingerprint]);
const fixed = Object.keys(baseline.violations).filter((key) => !violations.some((v) => v.fingerprint === key));

console.log(`tenant-boundary scan: ${files.length} files, ${violations.length} current finding(s), ${fresh.length} new`);
if (fixed.length > 0) console.log(`${fixed.length} baseline finding(s) no longer reproduce; regenerate the baseline in a cleanup PR`);

if (process.argv.includes("--report-all")) {
  console.log("\nAll current findings:");
  for (const v of violations) console.log(`- ${v.file}:${v.line} ${v.kind} ${v.model ?? v.tables?.join("+")} ${v.operation ?? "sql"} :: ${v.excerpt}`);
}

if (fresh.length > 0) {
  console.error("\nNew tenant-boundary findings:");
  for (const v of fresh) {
    console.error(`- ${v.file}:${v.line} ${v.message}`);
    console.error(`  ${v.excerpt}`);
  }
  console.error("\nFix by scoping the query with withOrg/requireOrgId/an org composite key. If the query is intentionally global, add `// tenant-ok: <reason>` immediately before it after review.");
  process.exit(1);
}
