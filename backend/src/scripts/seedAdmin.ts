import { z } from "zod";
import { connectDatabase, disconnectDatabase } from "../config/database.js";
import { ensureAdminExistsForSeed } from "../services/auth.service.js";

const seedSchema = z.object({
  SEED_ADMIN_EMAIL: z.string().email(),
  SEED_ADMIN_PASSWORD: z.string().min(12),
});

async function run(): Promise<void> {
  const parsed = seedSchema.safeParse(process.env);
  if (!parsed.success) {
    throw new Error(`Invalid seed environment: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`);
  }
  const { SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD } = parsed.data;
  await connectDatabase();
  await ensureAdminExistsForSeed(SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD);
  // eslint-disable-next-line no-console
  console.log("Seed complete (admin created if missing).");
}

run()
  .then(() => disconnectDatabase())
  .catch((err) => {
    // eslint-disable-next-line no-console
    console.error(err);
    process.exit(1);
  });
