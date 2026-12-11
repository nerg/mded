-- mded database schema (MariaDB)
-- Zero-knowledge note storage: the server only ever stores ciphertext.
-- Password hashing (argon2) is independent from the client-side master key
-- derivation (PBKDF2 in the browser), so the server can never decrypt notes.

CREATE TABLE IF NOT EXISTS users (
  id              CHAR(36)      PRIMARY KEY,
  email           VARCHAR(255)  NOT NULL UNIQUE,
  auth_hash       VARCHAR(255)  NOT NULL,       -- argon2id hash used ONLY for login
  mk_salt         VARCHAR(64)   NOT NULL,       -- hex salt for client-side PBKDF2 master key
  wrapped_dek     TEXT          NOT NULL,       -- base64 AES-GCM ciphertext of the Data Encryption Key
  wrapped_dek_iv  VARCHAR(32)   NOT NULL,       -- hex IV used to wrap the DEK
  totp_secret     VARCHAR(255)  NULL,           -- optional TOTP 2FA secret (encrypted at rest by app)
  totp_enabled    TINYINT(1)    NOT NULL DEFAULT 0,
  failed_attempts INT           NOT NULL DEFAULT 0,
  locked_until    DATETIME      NULL,
  created_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS notes (
  id              CHAR(36)      PRIMARY KEY,
  user_id         CHAR(36)      NOT NULL,
  ciphertext      LONGTEXT      NOT NULL,       -- base64 AES-GCM ciphertext of {title, content}
  iv              VARCHAR(32)   NOT NULL,       -- hex IV, unique per encryption
  created_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_notes_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_notes_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id              CHAR(36)      PRIMARY KEY,
  user_id         CHAR(36)      NOT NULL,
  token_hash      VARCHAR(128)  NOT NULL,       -- sha256 of the refresh token (never store raw)
  expires_at      DATETIME      NOT NULL,
  revoked         TINYINT(1)    NOT NULL DEFAULT 0,
  created_at      TIMESTAMP     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_tokens_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_tokens_user (user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
