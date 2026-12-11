import { useState } from "react";
import { useAuthStore } from "../store/authStore";

export function UnlockScreen() {
  const email = useAuthStore((s) => s.email);
  const unlock = useAuthStore((s) => s.unlock);
  const logout = useAuthStore((s) => s.logout);
  const error = useAuthStore((s) => s.error);
  const clearError = useAuthStore((s) => s.clearError);
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    clearError();
    setSubmitting(true);
    try {
      await unlock(password);
    } catch {
      // surfaced via store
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
        <p className="auth-subtitle">Session active pour {email}</p>
        <form onSubmit={handleSubmit} className="auth-form">
          <label>
            Mot de passe
            <input
              type="password"
              required
              autoFocus
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          {error && <p className="field-error">{error}</p>}
          <button className="primary-btn" type="submit" disabled={submitting}>
            Déverrouiller
          </button>
        </form>
        <button className="link-btn" onClick={() => logout()}>
          Se déconnecter
        </button>
        <p className="auth-note">
          Votre session est valide, mais la clé de déchiffrement n'est conservée qu'en
          mémoire et a été effacée. Ressaisissez votre mot de passe pour accéder à vos
          notes en clair.
        </p>
      </div>
    </div>
  );
}
