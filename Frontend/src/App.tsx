import { useEffect } from "react";
import { Route, Routes } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "@/app/hooks";
import { fetchMeThunk } from "@/app/authSlice";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AppLayout } from "@/components/AppLayout";
import { CustomerLayout } from "@/components/CustomerLayout";
import { NavigateRoleHome } from "@/components/NavigateRoleHome";
import { RootEntryPage } from "@/pages/RootEntryPage";
import { ContactPage } from "@/pages/marketing/ContactPage";
import { LoginPage } from "@/pages/LoginPage";
import { DashboardPage } from "@/pages/DashboardPage";
import { CustomerListPage } from "@/pages/customers/CustomerListPage";
import { CustomerDetailPage } from "@/pages/customers/CustomerDetailPage";
import { CustomerFormPage } from "@/pages/customers/CustomerFormPage";
import { CarrierListPage } from "@/pages/carriers/CarrierListPage";
import { CarrierDetailPage } from "@/pages/carriers/CarrierDetailPage";
import { CarrierFormPage } from "@/pages/carriers/CarrierFormPage";
import { AdminQuoteListPage } from "@/pages/quotes/AdminQuoteListPage";
import { AdminQuoteDetailPage } from "@/pages/quotes/AdminQuoteDetailPage";
import { AdminQuoteRequestsPage } from "@/pages/quotes/AdminQuoteRequestsPage";
import { CustomerDashboardPage } from "@/pages/shipper/CustomerDashboardPage";
import { CustomerQuotesListPage } from "@/pages/shipper/CustomerQuotesListPage";
import { CustomerQuoteFormPage } from "@/pages/shipper/CustomerQuoteFormPage";
import { CustomerQuoteOrchestrationPage } from "@/pages/shipper/CustomerQuoteOrchestrationPage";
import { CustomerQuoteDetailPage } from "@/pages/shipper/CustomerQuoteDetailPage";
import { CustomerProfilePage } from "@/pages/shipper/CustomerProfilePage";
import { CustomerPasswordPage } from "@/pages/shipper/CustomerPasswordPage";
import { CustomerNotificationsPage } from "@/pages/shipper/CustomerNotificationsPage";
import { CustomerDealRequestsPage } from "@/pages/shipper/CustomerDealRequestsPage";
import { CustomerFaqPage } from "@/pages/shipper/CustomerFaqPage";
import { CarrierFaqPage } from "@/pages/carrier/CarrierFaqPage";
import { CustomerAssistantPage } from "@/pages/shipper/CustomerAssistantPage";
import { AdminNotificationsPage } from "@/pages/AdminNotificationsPage";
import { AdminKnowledgePage } from "@/pages/AdminKnowledgePage";
import { AdminProfilePage } from "@/pages/AdminProfilePage";
import { NotificationSocketSync } from "@/components/NotificationSocketSync";
import { NewQuoteToastListener } from "@/components/NewQuoteToastListener";
import { DealOutcomeToastListener } from "@/components/DealOutcomeToastListener";
import { CarrierLayout } from "@/components/CarrierLayout";
import { CarrierDashboardPage } from "@/pages/carrier/CarrierDashboardPage";
import { CarrierQuotesPage } from "@/pages/carrier/CarrierQuotesPage";
import { CarrierQuoteDetailPage } from "@/pages/carrier/CarrierQuoteDetailPage";
import { CarrierShipmentsPage } from "@/pages/carrier/CarrierShipmentsPage";
import { CarrierProfilePage } from "@/pages/carrier/CarrierProfilePage";
import { CarrierNotificationsPage } from "@/pages/carrier/CarrierNotificationsPage";
import { CarrierAssistantPage } from "@/pages/carrier/CarrierAssistantPage";

function AuthBootstrap({ children }: { children: React.ReactNode }) {
  const dispatch = useAppDispatch();
  const { accessToken, user } = useAppSelector((s) => s.auth);

  useEffect(() => {
    if (accessToken && !user) {
      void dispatch(fetchMeThunk());
    }
  }, [dispatch, accessToken, user]);

  return children;
}

export default function App() {
  return (
    <AuthBootstrap>
      <NotificationSocketSync />
      <NewQuoteToastListener />
      <DealOutcomeToastListener />
      <Routes>
        <Route path="/" element={<RootEntryPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route element={<ProtectedRoute roles={["admin"]} />}>
          <Route element={<AppLayout />}>
            <Route path="dashboard" element={<DashboardPage />} />
            <Route path="profile" element={<AdminProfilePage />} />
            <Route path="customers" element={<CustomerListPage />} />
            <Route path="customers/new" element={<CustomerFormPage />} />
            <Route path="customers/:customerId/edit" element={<CustomerFormPage />} />
            <Route path="customers/:customerId" element={<CustomerDetailPage />} />
            <Route path="carriers" element={<CarrierListPage />} />
            <Route path="carriers/new" element={<CarrierFormPage />} />
            <Route path="carriers/:carrierId/edit" element={<CarrierFormPage />} />
            <Route path="carriers/:carrierId" element={<CarrierDetailPage />} />
            <Route path="quotes" element={<AdminQuoteListPage />} />
            <Route path="quotes/:quoteId" element={<AdminQuoteDetailPage />} />
            <Route path="quote-requests" element={<AdminQuoteRequestsPage />} />
            <Route path="notifications" element={<AdminNotificationsPage />} />
            <Route path="ai-knowledge" element={<AdminKnowledgePage />} />
          </Route>
        </Route>
        <Route element={<ProtectedRoute roles={["customer"]} />}>
          <Route path="shipper" element={<CustomerLayout />}>
            <Route index element={<CustomerDashboardPage />} />
            <Route path="quotes" element={<CustomerQuotesListPage />} />
            <Route path="quotes/new" element={<CustomerQuoteFormPage />} />
            <Route path="quotes/orchestrate/:runId" element={<CustomerQuoteOrchestrationPage />} />
            <Route path="quotes/:quoteId" element={<CustomerQuoteDetailPage />} />
            <Route path="profile" element={<CustomerProfilePage />} />
            <Route path="password" element={<CustomerPasswordPage />} />
            <Route path="notifications" element={<CustomerNotificationsPage />} />
            <Route path="deal-requests" element={<CustomerDealRequestsPage />} />
            <Route path="faq" element={<CustomerFaqPage />} />
            <Route path="assistant" element={<CustomerAssistantPage />} />
          </Route>
        </Route>
        <Route element={<ProtectedRoute roles={["carrier"]} />}>
          <Route path="carrier" element={<CarrierLayout />}>
            <Route index element={<CarrierDashboardPage />} />
            <Route path="quotes" element={<CarrierQuotesPage />} />
            <Route path="quotes/:quoteId" element={<CarrierQuoteDetailPage />} />
            <Route path="shipments" element={<CarrierShipmentsPage />} />
            <Route path="profile" element={<CarrierProfilePage />} />
            <Route path="notifications" element={<CarrierNotificationsPage />} />
            <Route path="faq" element={<CarrierFaqPage />} />
            <Route path="assistant" element={<CarrierAssistantPage />} />
          </Route>
        </Route>
        <Route path="*" element={<NavigateRoleHome />} />
      </Routes>
    </AuthBootstrap>
  );
}
