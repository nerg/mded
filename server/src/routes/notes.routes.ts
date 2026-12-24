import { Router } from "express";
import { v4 as uuid } from "uuid";
import { pool } from "../db/pool.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { requireAuth } from "../middleware/auth.js";
import { requireCsrf } from "../middleware/csrf.js";
import { noteUpsertSchema } from "../utils/validation.js";

export const notesRouter = Router();

notesRouter.use(requireAuth);

// GET /api/notes - list all encrypted notes for the current user.
// Decryption happens entirely client-side; the server never sees plaintext.
notesRouter.get("/", asyncHandler(async (req, res) => {
  const [rows] = await pool.query(
    "SELECT id, ciphertext, iv, created_at, updated_at FROM notes WHERE user_id = ? ORDER BY updated_at DESC",
    [req.user!.id]
  );
  res.json(rows);
}));

// POST /api/notes - create a new encrypted note.
notesRouter.post("/", requireCsrf, asyncHandler(async (req, res) => {
  const parsed = noteUpsertSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid note payload." });
    return;
  }
  const id = uuid();
  const { ciphertext, iv } = parsed.data;
  await pool.query(
    "INSERT INTO notes (id, user_id, ciphertext, iv) VALUES (?, ?, ?, ?)",
    [id, req.user!.id, ciphertext, iv]
  );
  const [rows] = await pool.query(
    "SELECT id, ciphertext, iv, created_at, updated_at FROM notes WHERE id = ?",
    [id]
  );
  res.status(201).json(Array.isArray(rows) ? rows[0] : null);
}));

// PUT /api/notes/:id - update an existing note (must belong to the user).
notesRouter.put("/:id", requireCsrf, asyncHandler(async (req, res) => {
  const parsed = noteUpsertSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Invalid note payload." });
    return;
  }
  const { ciphertext, iv, touch = true } = parsed.data;
  const [result] = await pool.query(
    touch
      ? "UPDATE notes SET ciphertext = ?, iv = ? WHERE id = ? AND user_id = ?"
      : "UPDATE notes SET ciphertext = ?, iv = ?, updated_at = updated_at WHERE id = ? AND user_id = ?",
    [ciphertext, iv, req.params.id, req.user!.id]
  );
  if ((result as any).affectedRows === 0) {
    res.status(404).json({ error: "Note not found." });
    return;
  }
  const [rows] = await pool.query(
    "SELECT id, ciphertext, iv, created_at, updated_at FROM notes WHERE id = ?",
    [req.params.id]
  );
  res.json(Array.isArray(rows) ? rows[0] : null);
}));

// DELETE /api/notes/:id
notesRouter.delete("/:id", requireCsrf, asyncHandler(async (req, res) => {
  const [result] = await pool.query(
    "DELETE FROM notes WHERE id = ? AND user_id = ?",
    [req.params.id, req.user!.id]
  );
  if ((result as any).affectedRows === 0) {
    res.status(404).json({ error: "Note not found." });
    return;
  }
  res.status(204).send();
}));
