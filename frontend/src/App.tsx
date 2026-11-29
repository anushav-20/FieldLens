import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { SessionProvider, useSession } from "./lib/session";
import Layout from "./components/Layout";
import { Spinner } from "./components/ui";
import Login from "./pages/Login";
import Home from "./pages/Home";
import Search from "./pages/Search";
import Legislator from "./pages/Legislator";
import MapPage from "./pages/MapPage";
import Saved from "./pages/Saved";
import Settings from "./pages/Settings";

function Routed() {
  const { user, ready } = useSession();
  if (!ready) return <Spinner />;
  if (!user) return <Login />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="search" element={<Search />} />
        <Route path="legislators/:id" element={<Legislator />} />
        <Route path="map" element={<MapPage />} />
        <Route path="saved" element={<Saved />} />
        <Route path="settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return <SessionProvider><BrowserRouter><Routed /></BrowserRouter></SessionProvider>;
}
