// DB-backed async export verification: the worker must re-resolve the
// requester's live org store scope and stream both CSV/XLSX rows to disk.
// Uses real seeded data; artifacts created here are removed in finally.
import "dotenv/config";
import { unlink } from "node:fs/promises";
import { prisma } from "../../src/lib/db";
import { enqueueExportJob, runExportBuilds } from "../../src/lib/exports/async-job";

let failures = 0;
function check(name: string, cond: boolean, detail?: unknown) {
  if (cond) console.log(`✅ ${name}`);
  else { failures++; console.error(`❌ ${name}`, detail ?? ""); }
}

async function main() {
  const owners = await prisma.user.findMany({
    where: { active: true, roles: { some: { role: { name: "owner" } } } },
    select: { id: true, orgId: true, email: true },
    take: 10,
  });
  let selected: { id: string; orgId: string; email: string } | null = null;
  for (const owner of owners) {
    if (!owner.orgId) continue;
    const orgId = owner.orgId;
    const productCount = await prisma.product.count({ where: { orgId, status: "active" } });
    const customerCount = await prisma.customer.count({ where: { orgId } });
    if (productCount > 0 && customerCount > 0) {
      selected = { ...owner, orgId };
      break;
    }
  }
  check("seed has owner org with products and customers", !!selected);
  if (!selected) return;

  const created: string[] = [];
  const otherOrg = await prisma.organization.create({
    data: { name: "Export org mismatch sentinel", slug: `export-mismatch-${Date.now()}` },
    select: { id: true },
  });
  try {
    for (const [type, format] of [["products", "csv"], ["customers", "xlsx"]] as const) {
      const job = await enqueueExportJob({ orgId: selected.orgId, requestedBy: selected.id, type, format });
      created.push(job.id);
    }
    const mismatch = await enqueueExportJob({ orgId: otherOrg.id, requestedBy: selected.id, type: "products", format: "csv" });
    created.push(mismatch.id);
    await runExportBuilds();
    const jobs = await prisma.exportJob.findMany({ where: { id: { in: created } } });
    for (const job of jobs.filter((row) => row.id !== mismatch.id)) {
      check(`${job.type}/${job.format} succeeded`, job.status === "SUCCEEDED", job.error);
      check(`${job.type}/${job.format} has rows`, (job.rowCount ?? 0) > 0, job.rowCount);
      check(`${job.type}/${job.format} has file path`, !!job.filePath, job.filePath);
    }
    const mismatched = jobs.find((row) => row.id === mismatch.id);
    check("org-mismatched export fails closed", mismatched?.status === "FAILED", mismatched);
    check("org-mismatched export has no file", !mismatched?.filePath, mismatched?.filePath);
  } finally {
    const jobs = await prisma.exportJob.findMany({ where: { id: { in: created } }, select: { filePath: true } });
    for (const job of jobs) if (job.filePath) await unlink(job.filePath).catch(() => {});
    await prisma.exportJob.deleteMany({ where: { id: { in: created } } });
    await prisma.organization.delete({ where: { id: otherOrg.id } }).catch(() => {});
  }
}

main()
  .then(() => prisma.$disconnect())
  .then(() => { if (failures) process.exit(1); })
  .catch(async (err) => {
    console.error(err);
    await prisma.$disconnect();
    process.exit(1);
  });
