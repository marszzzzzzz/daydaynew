import { lazy, Suspense, type ComponentType } from "react";
import { Routes, Route } from "react-router";
import { Toaster } from "@/components/ui/sonner";
import { DialogHost } from "@/components/AppDialog";
import { PageLoadFailed, PageLoading } from "@/components/PageStatus";
import { loadPage } from "@/lib/loadPage";
import Home from "./pages/Home";
import DashboardRedirect from "./pages/DashboardRedirect";
import NotFound from "./pages/NotFound";

type PageModule = { default: ComponentType };

/** 首頁訪客唔使下載後台：每個專區行到先載入 */
const lazyPage = (load: () => Promise<PageModule>) =>
  lazy(() =>
    loadPage<PageModule>(load, {
      storage: window.sessionStorage,
      reload: () => window.location.reload(),
      fallback: { default: PageLoadFailed },
    }),
  );

const Login = lazyPage(() => import("./pages/Login"));
const TenantDashboard = lazyPage(() => import("./pages/TenantDashboard"));
const StaffDashboard = lazyPage(() => import("./pages/StaffDashboard"));
const AdminDashboard = lazyPage(() => import("./pages/admin/AdminDashboard"));

export default function App() {
  return (
    <>
      <Suspense fallback={<PageLoading />}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/login" element={<Login />} />
          <Route path="/dashboard" element={<DashboardRedirect />} />
          <Route path="/tenant" element={<TenantDashboard />} />
          <Route path="/staff" element={<StaffDashboard />} />
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </Suspense>
      <Toaster position="top-center" />
      <DialogHost />
    </>
  );
}
