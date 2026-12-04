-- Additive only. No historical records are classified or changed.
CREATE TABLE IF NOT EXISTS billing_reconciliations (
 id varchar PRIMARY KEY DEFAULT gen_random_uuid(), tenant_id varchar NOT NULL REFERENCES tenants(id),
 project_id varchar NOT NULL REFERENCES projects(id), action text NOT NULL, reason text NOT NULL,
 reference text, billed_date date, invoice_id text REFERENCES invoice_batches(batch_id),
 milestone_id varchar REFERENCES project_milestones(id), actor_id varchar NOT NULL REFERENCES users(id),
 created_at timestamp NOT NULL DEFAULT now(), reversed_at timestamp,
 reversed_by varchar REFERENCES users(id), reversal_reason text, request jsonb NOT NULL
);
CREATE INDEX IF NOT EXISTS billing_reconciliation_tenant_idx ON billing_reconciliations(tenant_id,project_id);
CREATE TABLE IF NOT EXISTS billing_reconciliation_allocations (
 id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
 reconciliation_id varchar NOT NULL REFERENCES billing_reconciliations(id),
 tenant_id varchar NOT NULL REFERENCES tenants(id), project_id varchar NOT NULL REFERENCES projects(id),
 kind text NOT NULL, source_id varchar NOT NULL,
 time_entry_id varchar REFERENCES time_entries(id), expense_id varchar REFERENCES expenses(id),
 payment_milestone_id varchar REFERENCES project_milestones(id),
 amount numeric(12,2) NOT NULL, currency varchar(3) NOT NULL, label text NOT NULL,
 before jsonb NOT NULL, after jsonb NOT NULL, active boolean NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX IF NOT EXISTS billing_reconciliation_active_source
 ON billing_reconciliation_allocations(kind,source_id) WHERE active=true;
CREATE INDEX IF NOT EXISTS billing_reconciliation_allocation_tenant_idx
 ON billing_reconciliation_allocations(tenant_id,project_id);
