import { AssistantChatPanel } from "@/components/AssistantChatPanel";
import * as carrierApi from "@/api/carrierApi";

export function CarrierAssistantPage() {
  return (
    <AssistantChatPanel
      accent="orange"
      title="Carrier logistics advisor"
      subtitle="Get guidance for bidding, tracking, and delivery operations."
      listThreads={carrierApi.listCarrierAssistantThreads}
      createThread={carrierApi.createCarrierAssistantThread}
      deleteThread={carrierApi.deleteCarrierAssistantThread}
      updateThreadTitle={carrierApi.updateCarrierAssistantThreadTitle}
      listMessages={carrierApi.listCarrierAssistantMessages}
      sendMessage={carrierApi.sendCarrierAssistantMessage}
      streamMessage={carrierApi.streamCarrierAssistantMessage}
      startNewThreadOnOpen
      draftThreadStorageKey="fsm_carrier_advisor_draft_thread_id"
      activeThreadStorageKey="fsm_carrier_advisor_active_thread_id"
    />
  );
}
