import { seedCurriculum } from "../../scripts/seed/curriculum.js";
import { seedApp, seedEmulators, waitForEmulators } from "../../scripts/seed/seed.js";

export default async function globalSetup(): Promise<void> {
  await waitForEmulators(60_000);
  await seedEmulators({ reset: true });
  await seedCurriculum(seedApp(), { preferLocalPdfs: false });
}
