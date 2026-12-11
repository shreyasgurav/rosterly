import { PrismaClient } from "@prisma/client";
import { seedDemo } from "../src/lib/seed";

const prisma = new PrismaClient();

seedDemo(prisma)
  .then((counts) => console.log("Seeded demo data:", counts))
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
