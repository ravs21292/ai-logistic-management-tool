import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Provider } from "react-redux";
import { BrowserRouter } from "react-router-dom";
import { Toaster } from "sonner";
import "./index.css";
import App from "./App.tsx";
import { store } from "./app/store.ts";
import { injectHttpStore } from "./api/http.ts";
import { registerTokenSync } from "./api/tokenBridge.ts";
import { setTokens } from "./app/authSlice.ts";

injectHttpStore(store);
registerTokenSync((accessToken, refreshToken) => {
  store.dispatch(setTokens({ accessToken, refreshToken }));
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Provider store={store}>
      <BrowserRouter>
        <Toaster position="top-right" richColors closeButton />
        <App />
      </BrowserRouter>
    </Provider>
  </StrictMode>
);
