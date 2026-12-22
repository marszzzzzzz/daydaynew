-- 格仔鋪 gridbox schema（由 db/ddl.ts 生成，可重複執行）
-- 可以直接貼入 Supabase SQL Editor 執行

CREATE SCHEMA IF NOT EXISTS gridbox;

CREATE TABLE IF NOT EXISTS gridbox.users (
    id serial PRIMARY KEY,
    "unionId" text NOT NULL UNIQUE,
    name text,
    email text,
    avatar text,
    "passwordHash" text,
    role text NOT NULL DEFAULT 'user' CHECK (role IN ('user','staff','admin')),
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now(),
    "lastSignInAt" timestamptz NOT NULL DEFAULT now()
  );

CREATE TABLE IF NOT EXISTS gridbox.tenants (
    id serial PRIMARY KEY,
    "userId" integer REFERENCES gridbox.users(id) ON DELETE SET NULL,
    name text NOT NULL,
    phone text,
    email text,
    note text,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );

ALTER TABLE gridbox.users ADD COLUMN IF NOT EXISTS "onboardedAt" timestamptz;

ALTER TABLE gridbox.users ADD COLUMN IF NOT EXISTS "sessionVersion" integer NOT NULL DEFAULT 0;

ALTER TABLE gridbox.tenants ADD COLUMN IF NOT EXISTS "analyticsEnabled" boolean NOT NULL DEFAULT false;

ALTER TABLE gridbox.tenants ADD COLUMN IF NOT EXISTS "analyticsApprovedAt" timestamptz;

ALTER TABLE gridbox.tenants ADD COLUMN IF NOT EXISTS "analyticsApprovedBy" integer REFERENCES gridbox.users(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS gridbox.grids (
    id serial PRIMARY KEY,
    code text NOT NULL UNIQUE,
    size text NOT NULL DEFAULT 'M' CHECK (size IN ('M','L')),
    "monthlyRent" numeric(12,2) NOT NULL DEFAULT 0,
    status text NOT NULL DEFAULT 'vacant' CHECK (status IN ('vacant','occupied','reserved')),
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS grids_status_idx ON gridbox.grids (status);

CREATE TABLE IF NOT EXISTS gridbox.leases (
    id serial PRIMARY KEY,
    "gridId" integer NOT NULL REFERENCES gridbox.grids(id),
    "tenantId" integer NOT NULL REFERENCES gridbox.tenants(id),
    "startDate" text NOT NULL,
    "endDate" text NOT NULL,
    "rentFreeDays" integer NOT NULL DEFAULT 0,
    "monthlyRent" numeric(12,2) NOT NULL,
    deposit numeric(12,2) NOT NULL,
    status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','ended')),
    note text,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS leases_grid_idx ON gridbox.leases ("gridId");

CREATE INDEX IF NOT EXISTS leases_tenant_idx ON gridbox.leases ("tenantId");

CREATE TABLE IF NOT EXISTS gridbox.sales (
    id serial PRIMARY KEY,
    "gridId" integer REFERENCES gridbox.grids(id),
    "tenantId" integer REFERENCES gridbox.tenants(id),
    "saleDate" text NOT NULL,
    "saleTime" text,
    "productName" text NOT NULL,
    quantity integer NOT NULL DEFAULT 1,
    "unitPrice" numeric(12,2) NOT NULL,
    "totalAmount" numeric(12,2) NOT NULL,
    note text,
    "createdBy" integer REFERENCES gridbox.users(id) ON DELETE SET NULL,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS sales_date_idx ON gridbox.sales ("saleDate");

CREATE INDEX IF NOT EXISTS sales_grid_idx ON gridbox.sales ("gridId");

CREATE INDEX IF NOT EXISTS sales_tenant_idx ON gridbox.sales ("tenantId");

CREATE TABLE IF NOT EXISTS gridbox.rent_records (
    id serial PRIMARY KEY,
    "leaseId" integer NOT NULL REFERENCES gridbox.leases(id),
    "gridId" integer NOT NULL REFERENCES gridbox.grids(id),
    "tenantId" integer NOT NULL REFERENCES gridbox.tenants(id),
    month text NOT NULL,
    type text NOT NULL CHECK (type IN ('rent','deposit')),
    amount numeric(12,2) NOT NULL,
    status text NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','paid')),
    "paidAt" text,
    note text,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS rent_month_idx ON gridbox.rent_records (month);

CREATE INDEX IF NOT EXISTS rent_lease_idx ON gridbox.rent_records ("leaseId");

CREATE TABLE IF NOT EXISTS gridbox.employees (
    id serial PRIMARY KEY,
    name text NOT NULL,
    phone text,
    "hourlyRate" numeric(12,2) NOT NULL CHECK ("hourlyRate" >= 0),
    "mpfEnrolled" boolean NOT NULL DEFAULT true,
    active boolean NOT NULL DEFAULT true,
    note text,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );

CREATE TABLE IF NOT EXISTS gridbox.shifts (
    id serial PRIMARY KEY,
    "employeeId" integer NOT NULL REFERENCES gridbox.employees(id),
    "workDate" text NOT NULL,
    "startTime" text NOT NULL,
    "endTime" text NOT NULL,
    "breakMinutes" integer NOT NULL DEFAULT 0 CHECK ("breakMinutes" >= 0),
    "hourlyRate" numeric(12,2) NOT NULL CHECK ("hourlyRate" >= 0),
    note text,
    "createdBy" integer REFERENCES gridbox.users(id) ON DELETE SET NULL,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS shifts_emp_date_idx ON gridbox.shifts ("employeeId", "workDate");

CREATE TABLE IF NOT EXISTS gridbox.payroll_payments (
    id serial PRIMARY KEY,
    "employeeId" integer NOT NULL REFERENCES gridbox.employees(id),
    month text NOT NULL,
    hours numeric(8,2) NOT NULL,
    "basePay" numeric(12,2) NOT NULL,
    adjustment numeric(12,2) NOT NULL DEFAULT 0,
    "grossPay" numeric(12,2) NOT NULL,
    "mpfEmployee" numeric(12,2) NOT NULL,
    "mpfEmployer" numeric(12,2) NOT NULL,
    "netPay" numeric(12,2) NOT NULL,
    "paidAt" text NOT NULL,
    note text,
    "createdAt" timestamptz NOT NULL DEFAULT now()
  );

CREATE UNIQUE INDEX IF NOT EXISTS payroll_emp_month_uq ON gridbox.payroll_payments ("employeeId", month);

ALTER TABLE gridbox.employees ADD COLUMN IF NOT EXISTS "staffCode" text;

CREATE UNIQUE INDEX IF NOT EXISTS employees_staff_code_uq ON gridbox.employees ("staffCode") WHERE "staffCode" IS NOT NULL;

ALTER TABLE gridbox.payroll_payments ALTER COLUMN "mpfEmployee" SET DEFAULT 0;

ALTER TABLE gridbox.payroll_payments ALTER COLUMN "mpfEmployer" SET DEFAULT 0;

CREATE TABLE IF NOT EXISTS gridbox.attendance (
    id serial PRIMARY KEY,
    "employeeId" integer NOT NULL REFERENCES gridbox.employees(id),
    month text NOT NULL,
    "shiftCount" integer NOT NULL DEFAULT 0 CHECK ("shiftCount" >= 0),
    seconds integer NOT NULL CHECK (seconds >= 0),
    hours numeric(8,2) NOT NULL,
    "hourlyRate" numeric(12,2) NOT NULL CHECK ("hourlyRate" >= 0),
    period text,
    "createdBy" integer REFERENCES gridbox.users(id) ON DELETE SET NULL,
    "createdAt" timestamptz NOT NULL DEFAULT now(),
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );

CREATE UNIQUE INDEX IF NOT EXISTS attendance_emp_month_uq ON gridbox.attendance ("employeeId", month);

ALTER TABLE gridbox.attendance ADD COLUMN IF NOT EXISTS "payOverride" numeric(12,2) CHECK ("payOverride" >= 0);

ALTER TABLE gridbox.attendance ADD COLUMN IF NOT EXISTS "editedAt" timestamptz;

ALTER TABLE gridbox.attendance ADD COLUMN IF NOT EXISTS note text;

CREATE TABLE IF NOT EXISTS gridbox.site_banner (
    id integer PRIMARY KEY CHECK (id = 1),
    enabled boolean NOT NULL DEFAULT false,
    title text NOT NULL DEFAULT '',
    body text NOT NULL DEFAULT '',
    "linkUrl" text NOT NULL DEFAULT '',
    "linkLabel" text NOT NULL DEFAULT '',
    "startDate" text NOT NULL DEFAULT '',
    "endDate" text NOT NULL DEFAULT '',
    version integer NOT NULL DEFAULT 0,
    "updatedBy" integer REFERENCES gridbox.users(id) ON DELETE SET NULL,
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );

CREATE TABLE IF NOT EXISTS gridbox.products (
    id serial PRIMARY KEY,
    "sourceName" text NOT NULL UNIQUE,
    "displayName" text NOT NULL DEFAULT '',
    description text NOT NULL DEFAULT '',
    keywords text NOT NULL DEFAULT '',
    category text NOT NULL DEFAULT '',
    featured boolean NOT NULL DEFAULT false,
    "featuredRank" integer NOT NULL DEFAULT 0,
    hidden boolean NOT NULL DEFAULT false,
    image text,
    "imageVersion" integer NOT NULL DEFAULT 0,
    "updatedBy" integer REFERENCES gridbox.users(id) ON DELETE SET NULL,
    "updatedAt" timestamptz NOT NULL DEFAULT now()
  );

ALTER TABLE gridbox.products ADD COLUMN IF NOT EXISTS "listPrice" numeric(12,2);

ALTER TABLE gridbox.products ADD COLUMN IF NOT EXISTS "latestAt" timestamptz;

CREATE TABLE IF NOT EXISTS gridbox.fb_posts (
    id serial PRIMARY KEY,
    "postId" text NOT NULL UNIQUE,
    "createdTime" timestamptz NOT NULL,
    message text NOT NULL DEFAULT '',
    permalink text NOT NULL DEFAULT '',
    "imageUrl" text NOT NULL DEFAULT '',
    type text NOT NULL DEFAULT 'other',
    insight text NOT NULL DEFAULT '{}',
    "analyzedBy" text NOT NULL DEFAULT 'rule',
    "aiPending" boolean NOT NULL DEFAULT false,
    status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'done', 'ignored')),
    action text NOT NULL DEFAULT '',
    "reviewedBy" integer REFERENCES gridbox.users(id) ON DELETE SET NULL,
    "reviewedAt" timestamptz,
    "fetchedAt" timestamptz NOT NULL DEFAULT now()
  );

CREATE INDEX IF NOT EXISTS fb_posts_created_idx ON gridbox.fb_posts ("createdTime");

CREATE TABLE IF NOT EXISTS gridbox.fb_sync (
    id integer PRIMARY KEY CHECK (id = 1),
    "lastSyncAt" timestamptz,
    "lastOk" boolean NOT NULL DEFAULT true,
    "lastMessage" text NOT NULL DEFAULT '',
    "lastNew" integer NOT NULL DEFAULT 0
  );

CREATE TABLE IF NOT EXISTS gridbox.tenant_statements (
    id serial PRIMARY KEY,
    "tenantId" integer NOT NULL REFERENCES gridbox.tenants(id),
    "tenantName" text NOT NULL,
    month text NOT NULL,
    "payrollRate" numeric(5,2) NOT NULL,
    lines text NOT NULL,
    "totalSales" numeric(12,2) NOT NULL,
    "totalPayroll" numeric(12,2) NOT NULL,
    "totalRent" numeric(12,2) NOT NULL,
    "totalPayback" numeric(12,2) NOT NULL,
    "confirmedBy" integer REFERENCES gridbox.users(id) ON DELETE SET NULL,
    "confirmedAt" timestamptz NOT NULL DEFAULT now()
  );

CREATE UNIQUE INDEX IF NOT EXISTS statement_tenant_month_uq ON gridbox.tenant_statements ("tenantId", month);

ALTER TABLE gridbox.sales ADD COLUMN IF NOT EXISTS hidden boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS sales_product_idx ON gridbox.sales ("productName");

ALTER TABLE gridbox.tenants ADD COLUMN IF NOT EXISTS "renewalEnabled" boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS gridbox.lease_renewals (
    id serial PRIMARY KEY,
    "leaseId" integer NOT NULL REFERENCES gridbox.leases(id) ON DELETE CASCADE,
    "tenantId" integer NOT NULL REFERENCES gridbox.tenants(id) ON DELETE CASCADE,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
    message text NOT NULL DEFAULT '',
    reply text NOT NULL DEFAULT '',
    "newLeaseId" integer REFERENCES gridbox.leases(id) ON DELETE SET NULL,
    "requestedAt" timestamptz NOT NULL DEFAULT now(),
    "decidedAt" timestamptz,
    "decidedBy" integer REFERENCES gridbox.users(id) ON DELETE SET NULL
  );

CREATE INDEX IF NOT EXISTS lease_renewals_lease_idx ON gridbox.lease_renewals ("leaseId");

CREATE INDEX IF NOT EXISTS lease_renewals_tenant_idx ON gridbox.lease_renewals ("tenantId");

CREATE UNIQUE INDEX IF NOT EXISTS lease_renewal_pending_uq ON gridbox.lease_renewals ("leaseId") WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS gridbox.tenant_payouts (
    id serial PRIMARY KEY,
    "tenantId" integer NOT NULL REFERENCES gridbox.tenants(id),
    month text NOT NULL,
    amount numeric(12,2) NOT NULL,
    "paidAt" text NOT NULL,
    "createdBy" integer REFERENCES gridbox.users(id) ON DELETE SET NULL,
    "createdAt" timestamptz NOT NULL DEFAULT now()
  );

CREATE UNIQUE INDEX IF NOT EXISTS payout_tenant_month_uq ON gridbox.tenant_payouts ("tenantId", month);

ALTER TABLE gridbox.users ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.tenants ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.grids ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.leases ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.sales ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.rent_records ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.employees ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.shifts ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.payroll_payments ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.attendance ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.site_banner ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.products ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.fb_posts ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.fb_sync ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.tenant_statements ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.lease_renewals ENABLE ROW LEVEL SECURITY;

ALTER TABLE gridbox.tenant_payouts ENABLE ROW LEVEL SECURITY;

-- 只限 Supabase：確保公開 API 角色（anon / authenticated）完全掂唔到 gridbox
REVOKE ALL ON SCHEMA gridbox FROM anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA gridbox FROM anon, authenticated;
