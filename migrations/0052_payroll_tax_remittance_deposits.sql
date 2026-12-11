-- Individual partial tax deposits under a quarterly payroll tax remittance.
CREATE TABLE IF NOT EXISTS payroll_tax_remittance_deposits (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id varchar NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  remittance_id varchar NOT NULL REFERENCES payroll_tax_remittances(id) ON DELETE CASCADE,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  payment_date date NOT NULL,
  confirmation_reference varchar(128),
  notes text,
  recorded_by varchar REFERENCES users(id),
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payroll_tax_dep_remit
  ON payroll_tax_remittance_deposits (remittance_id);

CREATE INDEX IF NOT EXISTS idx_payroll_tax_dep_tenant_remit
  ON payroll_tax_remittance_deposits (tenant_id, remittance_id);

-- Backfill existing single-summary remittances that recorded a positive payment
-- so they appear as an initial deposit entry without losing history.
INSERT INTO payroll_tax_remittance_deposits (
  tenant_id,
  remittance_id,
  amount_cents,
  payment_date,
  confirmation_reference,
  notes,
  recorded_by,
  created_at,
  updated_at
)
SELECT
  r.tenant_id,
  r.id,
  r.amount_paid_cents,
  COALESCE(r.payment_date, r.updated_at::date, CURRENT_DATE),
  r.confirmation_reference,
  r.notes,
  r.recorded_by,
  r.created_at,
  r.updated_at
FROM payroll_tax_remittances r
WHERE r.amount_paid_cents > 0
  AND NOT EXISTS (
    SELECT 1
    FROM payroll_tax_remittance_deposits d
    WHERE d.remittance_id = r.id
  );
