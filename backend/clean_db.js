const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function clean() {
  const delEnergy = await prisma.energyRecord.deleteMany({});
  const delDevices = await prisma.device.deleteMany({
    where: { shellyId: { startsWith: 'shelly-' } }
  });
  console.log(`Supprimé ${delDevices.count} faux équipements et ${delEnergy.count} faux enregistrements d'énergie.`);
}

clean()
  .catch(console.error)
  .finally(() => prisma.$disconnect());
