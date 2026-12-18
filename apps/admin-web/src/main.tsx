import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RouterProvider } from "react-router";
import { Alert, Toaster } from "@learnapy/ui";
import { AuthProvider } from "./auth/auth-context";
import { config, configError } from "./config";
import { getFirebase } from "./lib/firebase";
import { createRouter } from "./routes/router";
import "@fontsource-variable/lexend/wght.css";
import "./index.css";

const root = createRoot(document.getElementById("root")!);

if (!config) {
  root.render(
    <div className="mx-auto max-w-xl p-6 pt-24">
      <Alert variant="danger" title="Content Studio is misconfigured">
        <p>The application configuration is invalid. Contact the platform team.</p>
        <p className="mt-2 font-mono text-xs">{configError}</p>
      </Alert>
    </div>,
  );
} else {
  const { auth } = getFirebase(config);
  const queryClient = new QueryClient({
    defaultOptions: { queries: { refetchOnWindowFocus: false } },
  });
  const router = createRouter();

  root.render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <AuthProvider auth={auth} apiBaseUrl={config.VITE_API_BASE_URL}>
          <RouterProvider router={router} />
          <Toaster />
        </AuthProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
}
