import { PrismaClient, BillingInterval, PlatformRole, WorkspaceRole } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const plans = [
    {
      code: 'FREE',
      name: 'Free Plan',
      description: 'Untuk mencoba platform dengan tim kecil',
      priceIdr: 0,
      billingInterval: BillingInterval.MONTHLY,
      maxMembers: 3,
      features: ['basic_workspace', 'up_to_3_members'],
    },
    {
      code: 'PRO',
      name: 'Pro Plan',
      description: 'Untuk tim berkembang dengan kolaborasi penuh',
      priceIdr: 99000,
      billingInterval: BillingInterval.MONTHLY,
      maxMembers: 15,
      features: ['basic_workspace', 'up_to_15_members', 'audit_logs', 'priority_support'],
    },
    {
      code: 'ENTERPRISE',
      name: 'Enterprise Plan',
      description: 'Untuk organisasi besar dengan kapasitas luas',
      priceIdr: 499000,
      billingInterval: BillingInterval.MONTHLY,
      maxMembers: 100,
      features: [
        'basic_workspace',
        'up_to_100_members',
        'audit_logs',
        'priority_support',
        'sso_ready',
      ],
    },
  ];

  for (const plan of plans) {
    await prisma.plan.upsert({
      where: { code: plan.code },
      update: {
        name: plan.name,
        description: plan.description,
        priceIdr: plan.priceIdr,
        billingInterval: plan.billingInterval,
        maxMembers: plan.maxMembers,
        features: plan.features,
      },
      create: plan,
    });
  }

  console.log(`Seeded ${plans.length} subscription plans.`);

  // Optional demo accounts only created when SEED_DEMO_PASSWORD is explicitly supplied
  const demoPassword = process.env.SEED_DEMO_PASSWORD;
  if (!demoPassword) {
    console.log('Skipping demo users (set SEED_DEMO_PASSWORD in env to seed demo accounts).');
    return;
  }

  if (demoPassword.length < 10) {
    throw new Error('SEED_DEMO_PASSWORD must be at least 10 characters.');
  }

  const passwordHash = await bcrypt.hash(demoPassword, 12);
  const freePlan = await prisma.plan.findUniqueOrThrow({ where: { code: 'FREE' } });

  const admin = await prisma.user.upsert({
    where: { email: 'superadmin@example.com' },
    update: {},
    create: {
      email: 'superadmin@example.com',
      name: 'Platform Super Admin',
      passwordHash,
      platformRole: PlatformRole.SUPER_ADMIN,
    },
  });

  const owner = await prisma.user.upsert({
    where: { email: 'owner@example.com' },
    update: {},
    create: {
      email: 'owner@example.com',
      name: 'Demo Workspace Owner',
      passwordHash,
      platformRole: PlatformRole.USER,
    },
  });

  const member = await prisma.user.upsert({
    where: { email: 'member@example.com' },
    update: {},
    create: {
      email: 'member@example.com',
      name: 'Demo Workspace Member',
      passwordHash,
      platformRole: PlatformRole.USER,
    },
  });

  const workspace = await prisma.workspace.upsert({
    where: { slug: 'demo-workspace' },
    update: {},
    create: {
      name: 'Demo Workspace',
      slug: 'demo-workspace',
    },
  });

  await prisma.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: workspace.id, userId: owner.id } },
    update: {},
    create: { workspaceId: workspace.id, userId: owner.id, role: WorkspaceRole.OWNER },
  });

  await prisma.workspaceMember.upsert({
    where: { workspaceId_userId: { workspaceId: workspace.id, userId: member.id } },
    update: {},
    create: { workspaceId: workspace.id, userId: member.id, role: WorkspaceRole.MEMBER },
  });

  await prisma.subscription.upsert({
    where: { workspaceId: workspace.id },
    update: {},
    create: {
      workspaceId: workspace.id,
      planId: freePlan.id,
      currentPeriodStart: new Date(),
    },
  });

  console.log(`Seeded demo users (${admin.email}, ${owner.email}, ${member.email}) and workspace.`);
}

main()
  .catch((error) => {
    console.error('Seed failed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
