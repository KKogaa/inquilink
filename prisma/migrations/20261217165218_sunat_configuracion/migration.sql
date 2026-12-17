-- CreateTable
CREATE TABLE "OwnerSettings" (
    "id" TEXT NOT NULL PRIMARY KEY DEFAULT 'owner',
    "ruc" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "SunatVencimiento" (
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "dueDate" DATETIME NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,

    PRIMARY KEY ("year", "month")
);
