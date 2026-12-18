import { SEED_PASSWORD, SEED_USERS } from "./seed/data.js";
import { seedCurriculum } from "./seed/curriculum.js";
import { seedApp, seedEmulators, waitForEmulators } from "./seed/seed.js";

const args = new Set(process.argv.slice(2));

if (args.has("--wait")) {
  process.stdout.write("Waiting for Auth, Firestore and Storage emulators...\n");
  await waitForEmulators();
}
await seedEmulators({ reset: args.has("--reset") });
const curriculum = await seedCurriculum(seedApp(), { preferLocalPdfs: args.has("--local-documents") });

process.stdout.write(`\nSeeded synthetic data into the emulators (password for all users: ${SEED_PASSWORD})\n`);
for (const u of SEED_USERS) {
  const roles = u.platformAdmin ? "platform_admin" : [...(u.platformRoles ?? []), ...u.memberships.flatMap((m) => m.roles)].join(", ") || "(no access)";
  process.stdout.write(`  ${u.email.padEnd(36)} ${roles}${u.emailVerified ? "" : "  [email not verified]"}\n`);
}
process.stdout.write("\nCurriculum documents imported through the pipeline:\n");
for (const r of curriculum.imported) process.stdout.write(`  ${r.file.padEnd(48)} ${r.via.padEnd(8)} ${r.outcome}\n`);
process.stdout.write(`  change sets approved: ${curriculum.approved.length}; left for review: ${curriculum.leftForReview.length}\n`);
process.exit(0);
