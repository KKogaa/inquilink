-- CreateTable
CREATE TABLE "SunatPago" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "periodYear" INTEGER NOT NULL,
    "periodMonth" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'PEN',
    "amountCents" INTEGER NOT NULL,
    "paidAt" DATETIME NOT NULL,
    "numeroOrden" TEXT NOT NULL,
    "propertyId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SunatPago_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "SunatPago_periodYear_periodMonth_idx" ON "SunatPago"("periodYear", "periodMonth");
