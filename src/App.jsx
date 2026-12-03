import { useEffect } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { useSystem } from "./lib/queries.js";
import { LiveEventsProvider } from "./lib/liveEvents.jsx";
import { APP_NAME, MODE_META } from "./nav.js";
import { Shell } from "./components/shell/Shell.jsx";
import { BootScreen } from "./components/shell/BootScreen.jsx";
import { StudioDashboard } from "./pages/studio/StudioDashboard.jsx";
import { AutomationPage } from "./pages/studio/AutomationPage.jsx";
import { ProductsPage } from "./pages/studio/ProductsPage.jsx";
import { ProductPage } from "./pages/studio/ProductPage.jsx";
import { RemixPage } from "./pages/studio/RemixPage.jsx";
import { LibraryPage } from "./pages/studio/LibraryPage.jsx";
import { PublisherDashboard } from "./pages/publisher/PublisherDashboard.jsx";
import { LaunchPage } from "./pages/publisher/LaunchPage.jsx";
import { EtsyConfigPage } from "./pages/publisher/EtsyConfigPage.jsx";
import { SystemPage } from "./pages/SystemPage.jsx";

// Each mode only ever mounts its own pages: the studio has no Etsy screens,
// the publisher has no production screens.
const ROUTES = {
  studio: [
    { path: "/pano", element: <StudioDashboard /> },
    { path: "/otomasyon", element: <AutomationPage /> },
    { path: "/otomasyon/:batchId", element: <AutomationPage /> },
    { path: "/urunler", element: <ProductsPage /> },
    { path: "/urunler/:code", element: <ProductPage /> },
    { path: "/remix", element: <RemixPage /> },
    { path: "/kutuphane", element: <LibraryPage /> },
    { path: "/sistem", element: <SystemPage /> }
  ],
  publisher: [
    { path: "/pano", element: <PublisherDashboard /> },
    { path: "/urunler", element: <LaunchPage /> },
    { path: "/etsy", element: <EtsyConfigPage /> },
    { path: "/sistem", element: <SystemPage /> }
  ]
};

export function App() {
  const { data: system, error, refetch } = useSystem();
  const mode = system?.mode;

  useEffect(() => {
    if (!mode) return;
    document.documentElement.dataset.mode = mode;
    document.title = `${APP_NAME} · ${MODE_META[mode].name}`;
  }, [mode]);

  if (!system) return <BootScreen error={error} onRetry={refetch} />;

  return (
    <LiveEventsProvider>
      <Routes>
        <Route element={<Shell system={system} />}>
          {ROUTES[mode].map((route) => (
            <Route key={route.path} path={route.path} element={route.element} />
          ))}
          <Route path="*" element={<Navigate to="/pano" replace />} />
        </Route>
      </Routes>
    </LiveEventsProvider>
  );
}
