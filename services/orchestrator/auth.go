package main

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

var emailPattern = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)

type authInput struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

func authError(w http.ResponseWriter, status int, message string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": message})
}

func randomToken(bytes int) (string, error) {
	value := make([]byte, bytes)
	if _, err := rand.Read(value); err != nil {
		return "", err
	}
	return hex.EncodeToString(value), nil
}

func hashToken(value string) string {
	digest := sha256.Sum256([]byte(value))
	return hex.EncodeToString(digest[:])
}

func decodeAuthInput(w http.ResponseWriter, r *http.Request) (authInput, bool) {
	if r.Method != http.MethodPost {
		authError(w, http.StatusMethodNotAllowed, "POST required")
		return authInput{}, false
	}
	r.Body = http.MaxBytesReader(w, r.Body, 4096)
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	var input authInput
	if err := decoder.Decode(&input); err != nil {
		authError(w, http.StatusBadRequest, "invalid JSON request")
		return authInput{}, false
	}
	if err := decoder.Decode(new(any)); !errors.Is(err, io.EOF) {
		authError(w, http.StatusBadRequest, "request must contain one JSON object")
		return authInput{}, false
	}
	input.Email = strings.ToLower(strings.TrimSpace(input.Email))
	if len(input.Email) > 254 || !emailPattern.MatchString(input.Email) || len(input.Password) < 12 || len(input.Password) > 72 {
		authError(w, http.StatusBadRequest, "enter a valid email and a password between 12 and 72 bytes")
		return authInput{}, false
	}
	return input, true
}

func (s *Server) controlPool(ctx context.Context) error {
	s.dbMu.Lock()
	defer s.dbMu.Unlock()
	if s.pool == nil {
		config, err := pgxpool.ParseConfig(s.dbURL)
		if err != nil {
			return err
		}
		config.ConnConfig.DefaultQueryExecMode = pgx.QueryExecModeSimpleProtocol
		pool, err := pgxpool.NewWithConfig(ctx, config)
		if err != nil {
			return err
		}
		if err := pool.Ping(ctx); err != nil {
			pool.Close()
			return err
		}
		s.pool = pool
	}
	if s.dbReady {
		return nil
	}
	statements := []string{
		`CREATE SCHEMA IF NOT EXISTS verifyplane`,
		`CREATE TABLE IF NOT EXISTS verifyplane.users (id text PRIMARY KEY, email text NOT NULL UNIQUE, password_hash bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now())`,
		`CREATE TABLE IF NOT EXISTS verifyplane.sessions (token_hash text PRIMARY KEY, user_id text NOT NULL REFERENCES verifyplane.users(id) ON DELETE CASCADE, expires_at timestamptz NOT NULL)`,
		`CREATE INDEX IF NOT EXISTS sessions_user_id_idx ON verifyplane.sessions(user_id)`,
		`CREATE TABLE IF NOT EXISTS verifyplane.api_keys (id text PRIMARY KEY, user_id text NOT NULL REFERENCES verifyplane.users(id) ON DELETE CASCADE, key_hash text NOT NULL UNIQUE, key_prefix text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), revoked_at timestamptz)`,
		`CREATE INDEX IF NOT EXISTS api_keys_user_id_idx ON verifyplane.api_keys(user_id)`,
	}
	for _, statement := range statements {
		if _, err := s.pool.Exec(ctx, statement); err != nil {
			return err
		}
	}
	s.dbReady = true
	return nil
}

func (s *Server) signup(w http.ResponseWriter, r *http.Request) {
	input, ok := decodeAuthInput(w, r)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	if err := s.controlPool(ctx); err != nil {
		s.respond(w, map[string]string{"error": "account store unavailable"}, http.StatusServiceUnavailable)
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(input.Password), bcrypt.DefaultCost)
	if err != nil {
		s.respond(w, map[string]string{"error": "could not hash password"}, http.StatusInternalServerError)
		return
	}
	id, err := randomToken(16)
	if err != nil {
		s.respond(w, map[string]string{"error": "could not create account"}, http.StatusInternalServerError)
		return
	}
	if _, err = s.pool.Exec(ctx, `INSERT INTO verifyplane.users(id,email,password_hash) VALUES($1,$2,$3)`, id, input.Email, hash); err != nil {
		if strings.Contains(strings.ToLower(err.Error()), "unique") {
			s.respond(w, map[string]string{"error": "account already exists"}, http.StatusConflict)
			return
		}
		s.respond(w, map[string]string{"error": "could not create account"}, http.StatusInternalServerError)
		return
	}
	s.issueSession(w, ctx, id, input.Email, http.StatusCreated)
}

func (s *Server) login(w http.ResponseWriter, r *http.Request) {
	input, ok := decodeAuthInput(w, r)
	if !ok {
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	if err := s.controlPool(ctx); err != nil {
		s.respond(w, map[string]string{"error": "account store unavailable"}, http.StatusServiceUnavailable)
		return
	}
	var id, email string
	var hash []byte
	err := s.pool.QueryRow(ctx, `SELECT id,email,password_hash FROM verifyplane.users WHERE email=$1`, input.Email).Scan(&id, &email, &hash)
	if err != nil || bcrypt.CompareHashAndPassword(hash, []byte(input.Password)) != nil {
		s.respond(w, map[string]string{"error": "email or password is incorrect"}, http.StatusUnauthorized)
		return
	}
	s.issueSession(w, ctx, id, email, http.StatusOK)
}

func (s *Server) issueSession(w http.ResponseWriter, ctx context.Context, id, email string, status int) {
	token, err := randomToken(32)
	if err != nil {
		s.respond(w, map[string]string{"error": "could not create session"}, http.StatusInternalServerError)
		return
	}
	expires := time.Now().Add(30 * 24 * time.Hour)
	if _, err := s.pool.Exec(ctx, `INSERT INTO verifyplane.sessions(token_hash,user_id,expires_at) VALUES($1,$2,$3)`, hashToken(token), id, expires); err != nil {
		s.respond(w, map[string]string{"error": "could not create session"}, http.StatusInternalServerError)
		return
	}
	s.respond(w, map[string]any{"token": token, "expires_at": expires, "user": map[string]string{"id": id, "email": email}}, status)
}

func bearer(r *http.Request) string {
	value := r.Header.Get("Authorization")
	if !strings.HasPrefix(value, "Bearer ") {
		return ""
	}
	return strings.TrimSpace(strings.TrimPrefix(value, "Bearer "))
}

func (s *Server) sessionUser(ctx context.Context, r *http.Request) (string, string, error) {
	token := bearer(r)
	if token == "" {
		return "", "", pgx.ErrNoRows
	}
	if err := s.controlPool(ctx); err != nil {
		return "", "", err
	}
	var id, email string
	err := s.pool.QueryRow(ctx, `SELECT u.id,u.email FROM verifyplane.sessions ss JOIN verifyplane.users u ON u.id=ss.user_id WHERE ss.token_hash=$1 AND ss.expires_at>now()`, hashToken(token)).Scan(&id, &email)
	return id, email, err
}

func (s *Server) me(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "GET required", http.StatusMethodNotAllowed)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	id, email, err := s.sessionUser(ctx, r)
	if err != nil {
		status := http.StatusUnauthorized
		if !errors.Is(err, pgx.ErrNoRows) {
			status = http.StatusServiceUnavailable
		}
		s.respond(w, map[string]string{"error": "not authenticated"}, status)
		return
	}
	s.respond(w, map[string]any{"user": map[string]string{"id": id, "email": email}}, http.StatusOK)
}

func (s *Server) logout(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "POST required", http.StatusMethodNotAllowed)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	if err := s.controlPool(ctx); err != nil {
		s.respond(w, map[string]string{"error": "account store unavailable"}, http.StatusServiceUnavailable)
		return
	}
	if token := bearer(r); token != "" {
		_, _ = s.pool.Exec(ctx, `DELETE FROM verifyplane.sessions WHERE token_hash=$1`, hashToken(token))
	}
	s.respond(w, map[string]bool{"ok": true}, http.StatusOK)
}

func (s *Server) createAPIKey(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "POST required", http.StatusMethodNotAllowed)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()
	userID, _, err := s.sessionUser(ctx, r)
	if err != nil {
		status := http.StatusUnauthorized
		if !errors.Is(err, pgx.ErrNoRows) {
			status = http.StatusServiceUnavailable
		}
		s.respond(w, map[string]string{"error": "not authenticated"}, status)
		return
	}
	raw, err := randomToken(32)
	if err != nil {
		s.respond(w, map[string]string{"error": "could not create API key"}, http.StatusInternalServerError)
		return
	}
	key := "vp_live_" + raw
	id, err := randomToken(12)
	if err != nil {
		s.respond(w, map[string]string{"error": "could not create API key"}, http.StatusInternalServerError)
		return
	}
	if _, err = s.pool.Exec(ctx, `INSERT INTO verifyplane.api_keys(id,user_id,key_hash,key_prefix) VALUES($1,$2,$3,$4)`, id, userID, hashToken(key), key[:16]); err != nil {
		s.respond(w, map[string]string{"error": "could not store API key"}, http.StatusInternalServerError)
		return
	}
	s.respond(w, map[string]any{"api_key": key, "key_id": id, "key_prefix": key[:16], "created_at": time.Now().UTC()}, http.StatusCreated)
}

func (s *Server) verifyAPIKey(ctx context.Context, key string) (bool, error) {
	if err := s.controlPool(ctx); err != nil {
		return false, err
	}
	var exists bool
	err := s.pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM verifyplane.api_keys WHERE key_hash=$1 AND revoked_at IS NULL)`, hashToken(key)).Scan(&exists)
	return exists, err
}
