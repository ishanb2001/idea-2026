import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const categories = [
  { id: "visual", name: "Visual arts", description: "Illustration, photography, gallery, craft" },
  { id: "words", name: "Writing & story", description: "Fiction, poetry, scripts, essays" },
  { id: "sound", name: "Music & sound", description: "Scores, production, performance" },
  { id: "motion", name: "Film & motion", description: "Video, animation, motion design" },
  { id: "design", name: "Design & product", description: "UX, brand, systems, strategy" },
  { id: "open", name: "Open studio", description: "Cross-discipline, meta, community ops" },
];

async function main() {
  for (const c of categories) {
    await prisma.category.upsert({
      where: { id: c.id },
      create: c,
      update: { name: c.name, description: c.description },
    });
  }

  const existingIdeas = await prisma.idea.count();
  if (existingIdeas === 0) {
    await prisma.idea.create({
      data: {
        body: "A tiny podcast recorded only on walks—episodes capped at 8 minutes.",
        author: "Walktape",
      },
    });
  }

  const threadCount = await prisma.thread.count();
  if (threadCount === 0) {
    await prisma.thread.create({
      data: {
        categoryId: "design",
        title: "How do you share WIP without losing momentum?",
        author: "Studio mentor",
        posts: {
          create: {
            body:
              "Curious how folks here balance feedback loops vs. endless polishing. Do you time-box critiques?",
            author: "Studio mentor",
          },
        },
      },
    });
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch((e) => {
    console.error(e);
    prisma.$disconnect();
    process.exit(1);
  });
