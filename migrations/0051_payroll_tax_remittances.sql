-- Quarterly payroll tax payment confirmation ledger (tenant-scoped).
CREATE TABLE IF NOT EXISTS payroll_tax_remittances (
  id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id varchar NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  tax_year integer NOT NULL,
  quarter integer NOT NULL CHECK (quarter BETWEEN 1 AND 4),
  agency_bucket varchar(32) NOT NULL,
  status varchar(16) NOT NULL DEFAULT 'unpaid',
  amount_paid_cents integer NOT NULL DEFAULT 0,
  payment_date date,
  confirmation_reference varchar(128),
  notes text,
  recorded_by varchar REFERENCES users(id),
  verified_by varchar REFERENCES users(id),
  verified_at timestamp,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_payroll_tax_remit_tenant_yr_q_agency
  ON payroll_tax_remittances (tenant_id, tax_year, quarter, agency_bucket);

CREATE INDEX IF NOT EXISTS idx_payroll_tax_remit_tenant_yr
  ON payroll_tax_remittances (tenant_id, tax_year);
