// The demo seed is the shared one in lib/fakes/seed.ts (the 7 sample people, their intro links,
// tasks and notes). createMemoryDb() seeds every new user from it, so there is no second copy
// here. Import the demo data from this module so the demo pages have one place to look.

export { SEED_INTROS, SEED_NOTES, SEED_PEOPLE, SEED_TASKS, SEED_WRITTEN_ON } from "@/lib/fakes/seed";
export type { SeedPerson } from "@/lib/fakes/seed";
