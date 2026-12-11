import { useState } from "react";
import { useAuthStore } from "../store/authStore";

export function AuthPage() {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const error = useAuthStore((s) => s.error);
  const clearError = useAuthStore((s) => s.clearError);
  const login = useAuthStore((s) => s.login);
  const register = useAuthStore((s) => s.register);

  const passwordTooShort = mode === "register" && password.length > 0 && password.length < 12;
  const passwordsMismatch = mode === "register" && confirm.length > 0 && confirm !== password;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    clearError();
    if (mode === "register" && (password.length < 12 || password !== confirm)) return;
    setSubmitting(true);
    try {
      if (mode === "login") {
        await login(email, password);
      } else {
        await register(email, password);
      }
    } catch {
      // error is surfaced via the store
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <h1 className="brand">
          <span className="brand-name">
            <span className="brand-md">md</span>
            <span className="brand-ed">ed</span>
          </span>
        </h1>
        <p className="auth-subtitle">Notes markdown chiffrées de bout en bout</p>

        <div className="auth-tabs">
          <button
            className={mode === "login" ? "active" : ""}
            onClick={() => {
              setMode("login");
              clearError();
            }}
            type="button"
          >
            Connexion
          </button>
          <button
            className={mode === "register" ? "active" : ""}
            onClick={() => {
              setMode("register");
              clearError();
            }}
            type="button"
          >
            Créer un compte
          </button>
        </div>

        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Email
            <input
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <label>
            Mot de passe
            <input
              type="password"
              required
              minLength={mode === "register" ? 12 : undefined}
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {mode === "register" && (
            <label>
              Confirmer le mot de passe
              <input
                type="password"
                required
                autoComplete="new-password"
                value={confirm}
                onChange={(e) => setConfirm(e.target.value)}
              />
            </label>
          )}
          {passwordTooShort && <p className="field-hint">12 caractères minimum.</p>}
          {passwordsMismatch && <p className="field-hint">Les mots de passe ne correspondent pas.</p>}
          {error && <p className="field-error">{error}</p>}

          <button className="primary-btn" type="submit" disabled={submitting}>
            {mode === "login" ? "Se connecter" : "Créer mon compte"}
          </button>
        </form>

        <p className="auth-note">
          Votre mot de passe sert aussi à dériver localement la clé de chiffrement de vos
          notes. Il n'est jamais transmis en clair et ne peut pas être récupéré en cas
          d'oubli : vos notes resteraient alors indéchiffrables.
        </p>
      </div>
    </div>
  );
}
