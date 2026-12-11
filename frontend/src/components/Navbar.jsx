import { Link, useNavigate } from "react-router-dom";

export default function Navbar({ user, onLogout, theme, onToggleTheme }) {
  const navigate = useNavigate();

  const handleLogout = () => {
    localStorage.removeItem("chessmind_token");
    localStorage.removeItem("chessmind_user");
    onLogout();
    navigate("/login");
  };

  return (
    <nav className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-900 px-4 py-3 sm:px-6">
      <div className="flex min-w-0 flex-wrap items-center gap-x-6 gap-y-2">
        <span className="text-xl font-bold text-emerald-400">♞ ChessMind AI</span>
        {user && (
          <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
            <Link to="/play" className="hover:text-emerald-400">Play vs AI</Link>
            <Link to="/analyze" className="hover:text-emerald-400">PGN Analysis</Link>
            <Link to="/coach" className="hover:text-emerald-400">Dashboard & Coach</Link>
          </div>
        )}
      </div>
      {user && (
        <div className="flex items-center gap-2 text-sm sm:gap-4">
          <span className="hidden text-slate-400 sm:inline">Player: <strong className="text-white">{user.username}</strong></span>
          <button onClick={onToggleTheme} className="rounded border border-slate-700 px-3 py-1 text-slate-200 hover:bg-slate-800" aria-label="Toggle color theme">{theme === "dark" ? "Light mode" : "Dark mode"}</button>
          <button
            onClick={handleLogout}
            className="bg-slate-800 hover:bg-slate-700 px-3 py-1 rounded text-slate-200"
          >
            Logout
          </button>
        </div>
      )}
    </nav>
  );
}
