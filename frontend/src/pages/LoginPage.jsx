import { useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../api/client";
import { getApiErrorMessage } from "../api/errors";

export default function LoginPage({ onLogin }) {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [lichessUsername, setLichessUsername] = useState("");
  const [error, setError] = useState("");
  const navigate = useNavigate();

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    try {
      const endpoint = isRegister ? "/auth/register" : "/auth/login";
      const payload = isRegister
        ? { email, username, password, lichessUsername: lichessUsername || undefined }
        : { email, password };

      const { data } = await api.post(endpoint, payload);
      localStorage.setItem("chessmind_token", data.token);
      localStorage.setItem("chessmind_user", JSON.stringify(data.user));
      onLogin(data.user);
      navigate("/play");
    } catch (err) {
      setError(getApiErrorMessage(err, "Authentication failed. Check your details and try again."));
    }
  };

  return (
    <div className="max-w-md mx-auto mt-16 bg-slate-900 border border-slate-800 p-6 rounded-xl">
      <h1 className="text-2xl font-bold text-emerald-400 mb-4">
        {isRegister ? "Create ChessMind Account" : "Sign In to ChessMind AI"}
      </h1>
      {error && <div className="bg-red-900/50 text-red-300 text-sm p-2 rounded mb-3">{error}</div>}
      <form onSubmit={submit} className="space-y-3">
        <input
          type="email"
          placeholder="Email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-sm"
          required
        />
        {isRegister && (
          <>
            <input
              type="text"
              placeholder="Username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-sm"
              required
            />
            <input
              type="text"
              placeholder="Lichess Username (optional)"
              value={lichessUsername}
              onChange={(e) => setLichessUsername(e.target.value)}
              className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-sm"
            />
          </>
        )}
        <input
          type="password"
          placeholder="Password (min 6 chars)"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="w-full bg-slate-950 border border-slate-700 rounded p-2 text-sm"
          required
        />
        <button className="w-full bg-emerald-600 hover:bg-emerald-500 py-2 rounded font-semibold text-sm">
          {isRegister ? "Register" : "Login"}
        </button>
      </form>
      <button
        onClick={() => setIsRegister(!isRegister)}
        className="mt-4 text-xs text-slate-400 hover:text-emerald-400"
      >
        {isRegister ? "Already have an account? Login" : "Need an account? Register"}
      </button>
    </div>
  );
}
