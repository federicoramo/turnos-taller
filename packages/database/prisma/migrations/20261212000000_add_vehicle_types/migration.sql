-- Create vehicle_types table
CREATE TABLE "vehicle_types" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "name" VARCHAR(80) NOT NULL,
    "multiplier" DOUBLE PRECISION NOT NULL DEFAULT 1.0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT now(),
    CONSTRAINT "vehicle_types_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "vehicle_types_name_key" ON "vehicle_types"("name");

-- Add vehicle_type_id to appointments
ALTER TABLE "appointments" ADD COLUMN "vehicle_type_id" UUID;

-- Add foreign key
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_vehicle_type_id_fkey" FOREIGN KEY ("vehicle_type_id") REFERENCES "vehicle_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Insert default vehicle types
INSERT INTO "vehicle_types" ("name", "multiplier", "sort_order") VALUES
('Auto', 1.0, 0),
('SUV', 1.25, 1),
('Pickup', 1.4, 2);