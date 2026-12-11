import { Link, useNavigate } from "react-router-dom";

export default function Navbar({ user, onLogout }) {
  const navigate = useNavigate();

  const handleLogout = () => {
    localStorage.removeItem("chessmind_token");
    localStorage.removeItem("chessmind_user");
    onLogout();
    navigate("/login");
  };

  return (
    <nav className="bg-slate-900 border-b border-slate-800 px-6 py-3 flex items-center justify-between">
      <div className="flex items-center gap-6">
        <span className="text-xl font-bold text-emerald-400">♞ ChessMind AI</span>
        {user && (
          <div className="flex gap-4 text-sm">
            <Link to="/play" className="hover:text-emerald-400">Play vs AI</Link>
            <Link to="/analyze" className="hover:text-emerald-400">PGN Analysis</Link>
            <Link to="/coach" className="hover:text-emerald-400">AI Coach & Traces</Link>
          </div>
        )}
      </div>
      {user && (
        <div className="flex items-center gap-4 text-sm">
          <span className="text-slate-400">Player: <strong className="text-white">{user.username}</strong></span>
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
