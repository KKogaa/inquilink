-- OwnerSettings y SunatPago: solo columnas nulables e indices (nunca se reconstruyen).
ALTER TABLE "OwnerSettings" ADD COLUMN "grupoId" TEXT REFERENCES "Grupo" ("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "OwnerSettings_grupoId_key" ON "OwnerSettings"("grupoId");

ALTER TABLE "SunatPago" ADD COLUMN "grupoId" TEXT REFERENCES "Grupo" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "SunatPago_grupoId_idx" ON "SunatPago"("grupoId");

-- SunatVencimiento: ninguna tabla la referencia, asi que la reconstruccion no dispara cascadas.
CREATE TABLE "new_SunatVencimiento" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "dueDate" DATETIME NOT NULL,
    "grupoId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "SunatVencimiento_grupoId_fkey" FOREIGN KEY ("grupoId") REFERENCES "Grupo" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);
INSERT INTO "new_SunatVencimiento" ("id", "createdAt", "dueDate", "month", "updatedAt", "year")
  SELECT lower(hex(randomblob(16))), "createdAt", "dueDate", "month", "updatedAt", "year" FROM "SunatVencimiento";
DROP TABLE "SunatVencimiento";
ALTER TABLE "new_SunatVencimiento" RENAME TO "SunatVencimiento";
CREATE UNIQUE INDEX "SunatVencimiento_grupoId_year_month_key" ON "SunatVencimiento"("grupoId", "year", "month");
