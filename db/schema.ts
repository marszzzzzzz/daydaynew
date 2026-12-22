import { boolean, index, integer, numeric, pgSchema, serial, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/**
 * Postgres（Supabase）schema。
 * 全部表放喺獨立 schema「gridbox」，唔會同 Supabase public schema 入面其他表撞名，
 * 亦唔會經 Supabase REST API（PostgREST 預設只開放 public）對外暴露。
 * 金額用 numeric(12,2)，Drizzle 讀出嚟係字串（"500.00"），避免浮點誤差。
 * 日期欄用 text「YYYY-MM-DD」、時間欄用 text「HH:MM」（字典序 = 時序）。
 */
export const gridbox = pgSchema("gridbox");

const money = (name: string) => numeric(name, { precision: 12, scale: 2 });
const createdAt = () => timestamp("createdAt", { withTimezone: true, mode: "date" }).notNull().defaultNow();
const updatedAt = () =>
  timestamp("updatedAt", { withTimezone: true, mode: "date" })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());

/** 用戶（用戶名 + 密碼登入） */
export const users = gridbox.table("users", {
  id: serial("id").primaryKey(),
  /** 登入識別：local:<用戶名細楷> */
  unionId: text("unionId").notNull().unique(),
  name: text("name"),
  email: text("email"),
  avatar: text("avatar"),
  passwordHash: text("passwordHash"),
  /** 登入版本：登出、改密碼、重設密碼就加一，之前發出嘅登入即刻失效 */
  sessionVersion: integer("sessionVersion").notNull().default(0),
  /** user=租客（唯讀） staff=店員（上載/改自己記錄/睇報表） admin=店主（全權） */
  role: text("role").$type<"user" | "staff" | "admin">().notNull().default("user"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  lastSignInAt: timestamp("lastSignInAt", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  /** 租戶完成第一次登入引導嘅時間；null = 下次登入會顯示引導 */
  onboardedAt: timestamp("onboardedAt", { withTimezone: true, mode: "date" }),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;
/** 可以安全傳去瀏覽器嘅用戶資料（冇 passwordHash 同 sessionVersion） */
export type PublicUser = Omit<User, "passwordHash" | "sessionVersion">;

/** 租戶檔案（由店主建立；可連結到登入戶口） */
export const tenants = gridbox.table("tenants", {
  id: serial("id").primaryKey(),
  /** 連結到 users.id；未連結為 null */
  userId: integer("userId"),
  name: text("name").notNull(),
  phone: text("phone"),
  email: text("email"),
  note: text("note"),
  /** 銷售分析（走勢圖、熱賣貨品、時段下鑽）：要店主批准先會喺租戶專區顯示 */
  analyticsEnabled: boolean("analyticsEnabled").notNull().default(false),
  analyticsApprovedAt: timestamp("analyticsApprovedAt", { withTimezone: true, mode: "date" }),
  analyticsApprovedBy: integer("analyticsApprovedBy"),
  /** 續約申請：要店主逐個開放，租戶專區先會有「申請續約」 */
  renewalEnabled: boolean("renewalEnabled").notNull().default(false),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type Tenant = typeof tenants.$inferSelect;
export type InsertTenant = typeof tenants.$inferInsert;

/** 格仔 */
export const grids = gridbox.table(
  "grids",
  {
    id: serial("id").primaryKey(),
    /** 格仔編號 001–070 */
    code: text("code").notNull().unique(),
    size: text("size").$type<"M" | "L">().notNull().default("M"),
    /** 月租（港幣） */
    monthlyRent: money("monthlyRent").notNull().default("0"),
    status: text("status").$type<"vacant" | "occupied" | "reserved">().notNull().default("vacant"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("grids_status_idx").on(table.status)],
);

export type Grid = typeof grids.$inferSelect;
export type InsertGrid = typeof grids.$inferInsert;

/** 租約（一格同一時間只應有一份 active 租約） */
export const leases = gridbox.table(
  "leases",
  {
    id: serial("id").primaryKey(),
    gridId: integer("gridId").notNull(),
    tenantId: integer("tenantId").notNull(),
    startDate: text("startDate").notNull(),
    endDate: text("endDate").notNull(),
    /** 免租期日數 */
    rentFreeDays: integer("rentFreeDays").notNull().default(0),
    monthlyRent: money("monthlyRent").notNull(),
    deposit: money("deposit").notNull(),
    status: text("status").$type<"active" | "ended">().notNull().default("active"),
    note: text("note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("leases_grid_idx").on(table.gridId), index("leases_tenant_idx").on(table.tenantId)],
);

export type Lease = typeof leases.$inferSelect;
export type InsertLease = typeof leases.$inferInsert;

/** 每日銷售記錄；gridId/tenantId 為 null = 店舖直銷（唔計入任何格仔） */
export const sales = gridbox.table(
  "sales",
  {
    id: serial("id").primaryKey(),
    gridId: integer("gridId"),
    tenantId: integer("tenantId"),
    /** 日期 YYYY-MM-DD */
    saleDate: text("saleDate").notNull(),
    /** 交易時間 HH:MM（可留空） */
    saleTime: text("saleTime"),
    productName: text("productName").notNull(),
    quantity: integer("quantity").notNull().default(1),
    unitPrice: money("unitPrice").notNull(),
    totalAmount: money("totalAmount").notNull(),
    note: text("note"),
    /** 店主隱藏：租客頁面（貨品明細、合計、走勢）唔顯示；店主／店員報表照常計 */
    hidden: boolean("hidden").notNull().default(false),
    createdBy: integer("createdBy"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [
    index("sales_date_idx").on(table.saleDate),
    index("sales_grid_idx").on(table.gridId),
    index("sales_tenant_idx").on(table.tenantId),
    index("sales_product_idx").on(table.productName),
  ],
);

export type Sale = typeof sales.$inferSelect;
export type InsertSale = typeof sales.$inferInsert;

/** 租金 / 按金記錄（每月每租約一條 rent；簽約時一條 deposit） */
export const rentRecords = gridbox.table(
  "rent_records",
  {
    id: serial("id").primaryKey(),
    leaseId: integer("leaseId").notNull(),
    gridId: integer("gridId").notNull(),
    tenantId: integer("tenantId").notNull(),
    /** 月份 YYYY-MM */
    month: text("month").notNull(),
    type: text("type").$type<"rent" | "deposit">().notNull(),
    amount: money("amount").notNull(),
    status: text("status").$type<"unpaid" | "paid">().notNull().default("unpaid"),
    paidAt: text("paidAt"),
    note: text("note"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("rent_month_idx").on(table.month), index("rent_lease_idx").on(table.leaseId)],
);

export type RentRecord = typeof rentRecords.$inferSelect;
export type InsertRentRecord = typeof rentRecords.$inferInsert;

/** 兼職員工（店主管理；唔一定有登入戶口） */
export const employees = gridbox.table("employees", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  phone: text("phone"),
  /** 考勤機工號（例如 "107"），匯入考勤 CSV 時用嚟對應員工 */
  staffCode: text("staffCode"),
  /** 預設時薪（新增更表時帶入；每更會另外記低當時時薪） */
  hourlyRate: money("hourlyRate").notNull(),
  /** 已停用：店舖兼職員工冇供強積金（保留欄位只為兼容舊資料） */
  mpfEnrolled: boolean("mpfEnrolled").notNull().default(true),
  active: boolean("active").notNull().default(true),
  note: text("note"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export type Employee = typeof employees.$inferSelect;

/** 返工記錄（每更） */
export const shifts = gridbox.table(
  "shifts",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employeeId").notNull(),
    /** YYYY-MM-DD */
    workDate: text("workDate").notNull(),
    /** HH:MM；落更早過返工 = 跨午夜 */
    startTime: text("startTime").notNull(),
    endTime: text("endTime").notNull(),
    breakMinutes: integer("breakMinutes").notNull().default(0),
    /** 呢更嘅時薪（快照，之後加人工唔會改舊記錄） */
    hourlyRate: money("hourlyRate").notNull(),
    note: text("note"),
    createdBy: integer("createdBy"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [index("shifts_emp_date_idx").on(table.employeeId, table.workDate)],
);

export type Shift = typeof shifts.$inferSelect;

/** 已出糧記錄（每人每月一條；出糧後該月更表鎖定，數字凍結） */
export const payrollPayments = gridbox.table(
  "payroll_payments",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employeeId").notNull(),
    /** YYYY-MM */
    month: text("month").notNull(),
    hours: numeric("hours", { precision: 8, scale: 2 }).notNull(),
    basePay: money("basePay").notNull(),
    adjustment: money("adjustment").notNull().default("0"),
    grossPay: money("grossPay").notNull(),
    mpfEmployee: money("mpfEmployee").notNull(),
    mpfEmployer: money("mpfEmployer").notNull(),
    netPay: money("netPay").notNull(),
    paidAt: text("paidAt").notNull(),
    note: text("note"),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("payroll_emp_month_uq").on(table.employeeId, table.month)],
);

export type PayrollPayment = typeof payrollPayments.$inferSelect;

/** 考勤機匯入嘅月度工時（每人每月一條；同月再匯入會覆蓋） */
export const attendance = gridbox.table(
  "attendance",
  {
    id: serial("id").primaryKey(),
    employeeId: integer("employeeId").notNull(),
    /** YYYY-MM */
    month: text("month").notNull(),
    /** 上班次數 */
    shiftCount: integer("shiftCount").notNull().default(0),
    /** 總工作秒數（原始數字） */
    seconds: integer("seconds").notNull(),
    /** 計薪工時（匯入時向下取整到整個鐘頭；店主可以改；人工 = hours × hourlyRate） */
    hours: numeric("hours", { precision: 8, scale: 2 }).notNull(),
    /** 匯入時嘅時薪（快照；店主可以改） */
    hourlyRate: money("hourlyRate").notNull(),
    /** 店主手動改嘅人工；null = 工時 × 時薪 */
    payOverride: money("payOverride"),
    /** 最後手動修改時間；null = 未改過（純匯入數字） */
    editedAt: timestamp("editedAt", { withTimezone: true, mode: "date" }),
    note: text("note"),
    /** 考勤期間，例如 "2026-09-01 至 2026-10-01" */
    period: text("period"),
    createdBy: integer("createdBy"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (table) => [uniqueIndex("attendance_emp_month_uq").on(table.employeeId, table.month)],
);

export type Attendance = typeof attendance.$inferSelect;

/** 網站「最新宣傳」浮動橫幅（全站只有一條，id 固定 = 1） */
export const siteBanner = gridbox.table("site_banner", {
  id: integer("id").primaryKey(),
  enabled: boolean("enabled").notNull().default(false),
  title: text("title").notNull().default(""),
  body: text("body").notNull().default(""),
  linkUrl: text("linkUrl").notNull().default(""),
  linkLabel: text("linkLabel").notNull().default(""),
  /** YYYY-MM-DD（香港時間，包首尾）；"" = 冇限制 */
  startDate: text("startDate").notNull().default(""),
  endDate: text("endDate").notNull().default(""),
  /** 每次儲存加 1；訪客閂咗橫幅會記住呢個數，改咗內容就會再顯示 */
  version: integer("version").notNull().default(0),
  updatedBy: integer("updatedBy"),
  updatedAt: updatedAt(),
});

/** 對外商品資料（首頁輪播 + SEO）；sourceName = POS 貨品名（sales.productName） */
export const products = gridbox.table("products", {
  id: serial("id").primaryKey(),
  sourceName: text("sourceName").notNull().unique(),
  /** 對外顯示名稱（SEO）；"" = 用返 POS 名 */
  displayName: text("displayName").notNull().default(""),
  description: text("description").notNull().default(""),
  /** 逗號分隔 */
  keywords: text("keywords").notNull().default(""),
  category: text("category").notNull().default(""),
  /** 對外售價（例如由 Facebook 帖文帶入）；null = 用 POS 最近售價 */
  listPrice: money("listPrice"),
  /** 首頁「熱銷產品」（店主揀）；DB 欄位沿用舊名 featured */
  bestSeller: boolean("featured").notNull().default(false),
  /** 熱銷排序（細 = 前） */
  bestSellerRank: integer("featuredRank").notNull().default(0),
  /** 首頁「最新商品」：加入時間（Facebook 帖文時間或者店主剔選時間）；null = 唔喺最新 */
  latestAt: timestamp("latestAt", { withTimezone: true, mode: "date" }),
  /** 唔喺首頁出現 */
  hidden: boolean("hidden").notNull().default(false),
  /** data:image/webp;base64,…（經 /api/products/:id/image 派） */
  image: text("image"),
  /** 每次換相加 1，用嚟做相片網址版本（瀏覽器可以長期快取） */
  imageVersion: integer("imageVersion").notNull().default(0),
  updatedBy: integer("updatedBy"),
  updatedAt: updatedAt(),
});

export type Product = typeof products.$inferSelect;

/** Facebook 專頁帖文收件箱；insight = FbInsight JSON（規則或 AI 整理） */
export const fbPosts = gridbox.table(
  "fb_posts",
  {
    id: serial("id").primaryKey(),
    /** Graph API 帖文 id（{page-id}_{post-id}） */
    postId: text("postId").notNull().unique(),
    createdTime: timestamp("createdTime", { withTimezone: true, mode: "date" }).notNull(),
    message: text("message").notNull().default(""),
    permalink: text("permalink").notNull().default(""),
    imageUrl: text("imageUrl").notNull().default(""),
    type: text("type").notNull().default("other"),
    insight: text("insight").notNull().default("{}"),
    /** "rule" | "ai" */
    analyzedBy: text("analyzedBy").notNull().default("rule"),
    /** 有 AI key 但未用 AI 整理（下次同步會補做） */
    aiPending: boolean("aiPending").notNull().default(false),
    /** "new" | "done" | "ignored" */
    status: text("status").notNull().default("new"),
    /** 店主確認時做咗咩（例如「已加入商品：…」） */
    action: text("action").notNull().default(""),
    reviewedBy: integer("reviewedBy"),
    reviewedAt: timestamp("reviewedAt", { withTimezone: true, mode: "date" }),
    fetchedAt: timestamp("fetchedAt", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [index("fb_posts_created_idx").on(table.createdTime)],
);

export type FbPost = typeof fbPosts.$inferSelect;

/** Facebook 同步狀態（全站只有一條，id 固定 = 1） */
export const fbSync = gridbox.table("fb_sync", {
  id: integer("id").primaryKey(),
  lastSyncAt: timestamp("lastSyncAt", { withTimezone: true, mode: "date" }),
  lastOk: boolean("lastOk").notNull().default(true),
  lastMessage: text("lastMessage").notNull().default(""),
  lastNew: integer("lastNew").notNull().default(0),
});

/**
 * 租戶月結單（店主核對後「確認」先存，之後改銷售／租金都唔會郁；每個租戶每月一張）。
 * lines 係 JSON 字串（StatementLine[]，見 contracts/statement.ts），同 fb_posts.insight 一樣用文字欄。
 */
export const tenantStatements = gridbox.table(
  "tenant_statements",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenantId").notNull(),
    /** 確認嗰刻嘅租戶名（租戶之後改名，舊月結單都照舊） */
    tenantName: text("tenantName").notNull(),
    /** YYYY-MM */
    month: text("month").notNull(),
    /** 確認時用嘅 payroll 比例（%） */
    payrollRate: numeric("payrollRate", { precision: 5, scale: 2 }).notNull(),
    lines: text("lines").notNull(),
    totalSales: money("totalSales").notNull(),
    totalPayroll: money("totalPayroll").notNull(),
    totalRent: money("totalRent").notNull(),
    totalPayback: money("totalPayback").notNull(),
    confirmedBy: integer("confirmedBy"),
    confirmedAt: timestamp("confirmedAt", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [uniqueIndex("statement_tenant_month_uq").on(table.tenantId, table.month)],
);

export type TenantStatement = typeof tenantStatements.$inferSelect;

/**
 * 續約申請：租客申請（status pending），店主批准時開新租約（newLeaseId）或者拒絕；租客可以取消。
 * 每份租約同一時間最多一個 pending（lease_renewal_pending_uq）。
 */
export const leaseRenewals = gridbox.table(
  "lease_renewals",
  {
    id: serial("id").primaryKey(),
    leaseId: integer("leaseId").notNull(),
    tenantId: integer("tenantId").notNull(),
    status: text("status").$type<"pending" | "approved" | "rejected" | "cancelled">().notNull().default("pending"),
    /** 租客留言 */
    message: text("message").notNull().default(""),
    /** 店主回覆（租客睇到） */
    reply: text("reply").notNull().default(""),
    newLeaseId: integer("newLeaseId"),
    requestedAt: timestamp("requestedAt", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
    decidedAt: timestamp("decidedAt", { withTimezone: true, mode: "date" }),
    decidedBy: integer("decidedBy"),
  },
  (table) => [index("lease_renewals_lease_idx").on(table.leaseId), index("lease_renewals_tenant_idx").on(table.tenantId)],
);

export type LeaseRenewal = typeof leaseRenewals.$inferSelect;

/** 每月轉賬記錄（店主將租戶嘅銷售收入轉返俾租戶）：每個租戶每月最多一行，有行 = 已轉賬 */
export const tenantPayouts = gridbox.table(
  "tenant_payouts",
  {
    id: serial("id").primaryKey(),
    tenantId: integer("tenantId").notNull(),
    /** 銷售月份 YYYY-MM */
    month: text("month").notNull(),
    /** 記錄嗰刻嘅銷售總額；之後改銷售唔會跟住變 */
    amount: money("amount").notNull(),
    /** 轉賬日期 YYYY-MM-DD */
    paidAt: text("paidAt").notNull(),
    createdBy: integer("createdBy"),
    createdAt: createdAt(),
  },
  (table) => [uniqueIndex("payout_tenant_month_uq").on(table.tenantId, table.month)],
);

export const ALL_TABLES = [
  "users",
  "tenants",
  "grids",
  "leases",
  "sales",
  "rent_records",
  "employees",
  "shifts",
  "payroll_payments",
  "attendance",
  "site_banner",
  "products",
  "fb_posts",
  "fb_sync",
  "tenant_statements",
  "lease_renewals",
  "tenant_payouts",
] as const;
