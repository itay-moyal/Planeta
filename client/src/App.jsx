import { useEffect } from 'react';
import { Route, Routes, useNavigate } from 'react-router-dom';
import NavBar from './components/NavBar.jsx';
import RequireAuth from './components/RequireAuth.jsx';
import IdentifyPage from './pages/IdentifyPage.jsx';
import AuthPage from './pages/AuthPage.jsx';
import SettingsPage from './pages/SettingsPage.jsx';
import PlantsPage from './pages/PlantsPage.jsx';
import DuePage from './pages/DuePage.jsx';

export default function App() {
  const navigate = useNavigate();

  // Tapping a notification while the app is open: the service worker (public/sw.js) asks us to change screens.
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return undefined;
    const onMessage = (event) => {
      const { type, path } = event.data ?? {};
      if (type === 'open' && typeof path === 'string' && path.startsWith('/') && !path.startsWith('//')) navigate(path);
    };
    navigator.serviceWorker.addEventListener('message', onMessage);
    navigator.serviceWorker.startMessages(); // delivers anything sent before we started listening
    return () => navigator.serviceWorker.removeEventListener('message', onMessage);
  }, [navigate]);

  return (
    <>
      <NavBar />
      <Routes>
        <Route path="/" element={<IdentifyPage />} />
        <Route path="/login" element={<AuthPage />} />
        <Route path="/plants" element={<RequireAuth><PlantsPage /></RequireAuth>} />
        <Route path="/due" element={<RequireAuth><DuePage /></RequireAuth>} />
        <Route path="/settings" element={<RequireAuth><SettingsPage /></RequireAuth>} />
      </Routes>
    </>
  );
}
