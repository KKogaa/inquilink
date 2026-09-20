-- Los inquilinos pasan a pertenecer a un edificio.
-- El relleno toma el edificio del primer contrato del inquilino; si no tiene
-- contratos, cae al edificio mas antiguo. Un inquilino con contratos en dos
-- edificios queda asignado al primero: hay que separarlo a mano despues.
-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_Tenant" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "propertyId" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "docType" TEXT NOT NULL DEFAULT 'DNI',
    "docNumber" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "notes" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "Tenant_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_Tenant" ("createdAt", "docNumber", "docType", "email", "fullName", "id", "notes", "phone", "updatedAt", "propertyId")
SELECT t."createdAt", t."docNumber", t."docType", t."email", t."fullName", t."id", t."notes", t."phone", t."updatedAt",
  COALESCE(
    (SELECT u."propertyId"
       FROM "Lease" l
       JOIN "Unit" u ON u."id" = l."unitId"
      WHERE l."tenantId" = t."id"
      ORDER BY l."startDate" ASC
      LIMIT 1),
    (SELECT p."id" FROM "Property" p ORDER BY p."createdAt" ASC LIMIT 1)
  )
FROM "Tenant" t;
DROP TABLE "Tenant";
ALTER TABLE "new_Tenant" RENAME TO "Tenant";
CREATE INDEX "Tenant_propertyId_idx" ON "Tenant"("propertyId");
CREATE UNIQUE INDEX "Tenant_propertyId_docType_docNumber_key" ON "Tenant"("propertyId", "docType", "docNumber");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
