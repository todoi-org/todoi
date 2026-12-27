import { QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

// Design-system tokens, base styles and theme layers: imported once, here.
import "./design/index.css";
// Applies <html data-theme data-mode …> from the stored preference before the first render.
import "./design/core/appearance";
// Marks <html data-device data-touch> before the first render.
import "./design/core/viewport";
import "./app/app.css";
import { atBase } from "./basePath";
import { queryClient } from "./queryClient";
import { router } from "./router";
import { initializeSync } from "./data/sync";
import { useFeedback } from "./app/feedback";
import { installErrorReporting } from "./errorReporting";
import { installStaleBuildRecovery } from "./staleBuild";
import { setSchemaOrigin } from "../shared/projectDoc/file";
// Keeps the browser's install prompt for Settings › Install app (it fires once, before Settings loads).
import "./install";

// Project files downloaded here name the schema this site serves (/schema/project-v1.json).
setSchemaOrigin(window.location.origin + atBase("/"));
installErrorReporting();
installStaleBuildRecovery();
// A queued change refused after a reload (nothing waits for it any more) is still said once.
initializeSync(queryClient, (message) => useFeedback.getState().notify({ message, icon: "circle-alert" }));

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
