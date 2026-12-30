// Modified by STS Studio - 2026
import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { Toaster } from "sonner";
import { StoreProvider } from "./StoreContext";
import { LogProvider } from "./LogContext";
import { ErrorProvider } from "./ErrorContext";
import { DialogProvider } from "./DialogContext";
import "./i18next";
import { PlatformProvider } from "./PlatformContext";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <PlatformProvider>
      <StoreProvider>
        <ErrorProvider>
          <DialogProvider>
            <LogProvider>
              <App />
            </LogProvider>
          </DialogProvider>
        </ErrorProvider>
      </StoreProvider>
    </PlatformProvider>
    <Toaster
      theme="dark"
      richColors
      position="bottom-right"
      toastOptions={{
        style: {
          background: "#161a22",
          border: "1px solid rgba(255, 255, 255, 0.11)",
          color: "#f2f4f8",
        },
      }}
    />
  </React.StrictMode>,
);
