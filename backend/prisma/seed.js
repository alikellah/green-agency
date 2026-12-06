/**
 * Seed v2 — Green Agency Multi-Tenant
 * Crée : AZURE_ADMIN, Agence Pilote, MANAGER lié au tenant, IloqConfig, 2 Scénarios par défaut.
 */

const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

const prisma = new PrismaClient();

async function main() {
  console.log('🌱 Seed v2.0 — Mode Multi-Tenant...\n');

  // ── 1. Compte Azure Group (Super Admin) ──────────────────
  const adminHash = await bcrypt.hash('admin1234', 10);
  const azureAdmin = await prisma.user.upsert({
    where:  { email: 'admin@greenagency.ma' },
    update: {},
    create: {
      email:        'admin@greenagency.ma',
      passwordHash: adminHash,
      name:         'Administrateur Azure Group',
      role:         'AZURE_ADMIN',
      agencyId:     null,
    }
  });
  console.log('✓ AZURE_ADMIN :', azureAdmin.email);

  // ── 2. Agence Pilote (Tenant 1) ──────────────────────────
  const agency = await prisma.agency.upsert({
    where:  { id: 'agency-pilote-001' },
    update: {},
    create: {
      id:          'agency-pilote-001',
      name:        'Agence Centre – Casablanca',
      address:     'Bd Hassan II, Casablanca 20000',
      timezone:    'Africa/Casablanca',
      networkCidr: '192.168.1.0/24',
      isActive:    true,
    }
  });
  console.log('✓ Tenant :', agency.name);

  // ── 3. Compte Manager lié au tenant ──────────────────────
  const managerHash = await bcrypt.hash('manager1234', 10);
  const manager = await prisma.user.upsert({
    where:  { email: 'manager@banque.ma' },
    update: {},
    create: {
      email:        'manager@banque.ma',
      passwordHash: managerHash,
      name:         'Directeur d\'Agence',
      role:         'MANAGER',
      agencyId:     agency.id,
    }
  });
  console.log('✓ MANAGER :', manager.email, '→ tenant', agency.name);

  // ── 4. Config iLOQ pour ce tenant ────────────────────────
  const webhookToken = crypto.randomBytes(24).toString('hex');
  await prisma.iloqConfig.upsert({
    where:  { agencyId: agency.id },
    update: {},
    create: {
      agencyId:     agency.id,
      webhookToken,
      apiUrl:       process.env.ILOQ_API_URL || null,
    }
  });
  console.log('✓ IloqConfig créée — Webhook Token :', webhookToken);
  console.log('  → URL Webhook iLOQ à configurer : POST /api/webhooks/iloq/' + webhookToken);

  // ── 5. Scénarios par défaut ───────────────────────────────
  const s1 = await prisma.scenario.upsert({
    where:  { id: 'scenario-fermeture-001' },
    update: {},
    create: {
      id:          'scenario-fermeture-001',
      agencyId:    agency.id,
      name:        'Fermeture agence → Extinction automatique',
      description: 'Se déclenche quand toutes les serrures sont fermées. Éteint tous les équipements.',
      isActive:    false,
    }
  });

  const s2 = await prisma.scenario.upsert({
    where:  { id: 'scenario-ouverture-001' },
    update: {},
    create: {
      id:          'scenario-ouverture-001',
      agencyId:    agency.id,
      name:        'Première ouverture → Éclairage Hall',
      description: 'Se déclenche dès la première serrure ouverte le matin.',
      isActive:    false,
    }
  });

  console.log('✓ Scénarios créés :', s1.name);
  console.log('✓ Scénarios créés :', s2.name);

  console.log('\n✅ Seed v2.0 terminé !\n');
  console.log('─────────────────────────────────────────────');
  console.log('Comptes disponibles :');
  console.log('  AZURE_ADMIN  admin@greenagency.ma  / admin1234');
  console.log('  MANAGER      manager@banque.ma      / manager1234');
  console.log('─────────────────────────────────────────────');
}

main()
  .catch(e => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
