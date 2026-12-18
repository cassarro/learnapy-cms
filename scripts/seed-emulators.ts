import { SEED_PASSWORD, SEED_USERS } from "./seed/data.js";
import { seedEmulators, waitForEmulators } from "./seed/seed.js";

const args = new Set(process.argv.slice(2));

if (args.has("--wait")) {
  process.stdout.write("Waiting for Auth and Firestore emulators...\n");
  await waitForEmulators();
}
await seedEmulators({ reset: args.has("--reset") });

process.stdout.write(`\nSeeded synthetic data into the emulators (password for all users: ${SEED_PASSWORD})\n`);
for (const u of SEED_USERS) {
  const roles = u.platformAdmin ? "platform_admin" : u.memberships.flatMap((m) => m.roles).join(", ") || "(no access)";
  process.stdout.write(`  ${u.email.padEnd(28)} ${roles}${u.emailVerified ? "" : "  [email not verified]"}\n`);
}
process.exit(0);
