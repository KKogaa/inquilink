-- Grupos: cada cuenta trabaja en un espacio privado y los edificios cuelgan de un grupo.
-- Solo CREATE TABLE y ADD COLUMN: Property esta referenciada por otras tablas y nunca se reconstruye
-- (DROP TABLE dispararia ON DELETE CASCADE hacia Unit, Lease, Charge y Payment).
-- La columna nueva es nula, asi que las filas existentes siguen siendo validas hasta el relleno (#87).

-- CreateTable
CREATE TABLE "Grupo" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "nombre" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "Membresia" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "userId" TEXT NOT NULL,
    "grupoId" TEXT NOT NULL,
    "rol" TEXT NOT NULL DEFAULT 'OWNER',
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Membresia_grupoId_fkey" FOREIGN KEY ("grupoId") REFERENCES "Grupo" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "Usuario" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "grupoActivoId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- AlterTable
ALTER TABLE "Property" ADD COLUMN "grupoId" TEXT REFERENCES "Grupo" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- CreateIndex
CREATE INDEX "Membresia_grupoId_idx" ON "Membresia"("grupoId");

-- CreateIndex
CREATE UNIQUE INDEX "Membresia_userId_grupoId_key" ON "Membresia"("userId", "grupoId");

-- CreateIndex
CREATE INDEX "Property_grupoId_idx" ON "Property"("grupoId");
