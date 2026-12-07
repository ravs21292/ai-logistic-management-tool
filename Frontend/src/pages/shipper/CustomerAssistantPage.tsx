import { useEffect } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { AssistantChatPanel } from "@/components/AssistantChatPanel";
import * as customerApi from "@/api/customerApi";

export function CustomerAssistantPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state ?? {}) as {
    advisorThreadId?: string;
    advisorPostMessage?: string;
  };
  const shownToastKey = `fsm_advisor_post_toast:${state.advisorPostMessage ?? ""}`;
  useEffect(() => {
    if (state.advisorPostMessage) {
      if (sessionStorage.getItem(shownToastKey) !== "1") {
        toast.success(state.advisorPostMessage);
        sessionStorage.setItem(shownToastKey, "1");
      }
      navigate(location.pathname, {
        replace: true,
        state: state.advisorThreadId ? { advisorThreadId: state.advisorThreadId } : null,
      });
    }
  }, [state.advisorPostMessage, state.advisorThreadId, navigate, location.pathname, shownToastKey]);
  return (
    <AssistantChatPanel
      accent="teal"
      title="Shipper logistics advisor"
      subtitle="Get guidance for quotes, approvals, and shipment operations."
      listThreads={customerApi.listCustomerAssistantThreads}
      createThread={customerApi.createCustomerAssistantThread}
      deleteThread={customerApi.deleteCustomerAssistantThread}
      updateThreadTitle={customerApi.updateCustomerAssistantThreadTitle}
      listMessages={customerApi.listCustomerAssistantMessages}
      sendMessage={customerApi.sendCustomerAssistantMessage}
      streamMessage={customerApi.streamCustomerAssistantMessage}
      initialThreadId={state.advisorThreadId}
      enableVoice
    />
  );
}
