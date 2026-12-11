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

  return (
    <BrowserRouter>
      <div className="min-h-screen bg-slate-950 text-slate-100">
        <Navbar user={user} onLogout={() => setUser(null)} />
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
            element={user ? <CoachDashboardPage /> : <Navigate to="/login" />}
          />
          <Route path="*" element={<Navigate to={user ? "/play" : "/login"} />} />
        </Routes>
      </div>
    </BrowserRouter>
  );
}
