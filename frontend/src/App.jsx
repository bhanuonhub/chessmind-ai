import { useState } from "react";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Navbar from "./components/Navbar";
import LoginPage from "./pages/LoginPage";
import PlayPage from "./pages/PlayPage";
import AnalysisPage from "./pages/AnalysisPage";
import CoachDashboardPage from "./pages/CoachDashboardPage";

export default function App() {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem("chessmind_user");
    return saved ? JSON.parse(saved) : null;
  });
  const [theme, setTheme] = useState(() => localStorage.getItem("chessmind-theme") || "dark");
  const updateUserRating = (rating) => setUser((previous) => { const next = { ...previous, rating }; localStorage.setItem("chessmind_user", JSON.stringify(next)); return next; });

  return (
    <BrowserRouter>
      <div data-theme={theme} className="min-h-screen bg-slate-950 text-slate-100">
        <Navbar user={user} onLogout={() => setUser(null)} theme={theme} onToggleTheme={() => setTheme((current) => { const next = current === "dark" ? "light" : "dark"; localStorage.setItem("chessmind-theme", next); return next; })} />
        <Routes>
          <Route path="/login" element={<LoginPage onLogin={setUser} />} />
          <Route
            path="/play"
            element={user ? <PlayPage /> : <Navigate to="/login" />}
          />
          <Route
            path="/analyze"
            element={user ? <AnalysisPage /> : <Navigate to="/login" />}
          />
          <Route
            path="/coach"
            element={user ? <CoachDashboardPage user={user} onRatingChange={updateUserRating} /> : <Navigate to="/login" />}
          />
          <Route path="*" element={<Navigate to={user ? "/play" : "/login"} />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}
