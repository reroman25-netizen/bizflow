package main

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	_ "embed"
	"encoding/hex"
	"errors"
	"log"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed sql/permission-check.sql
var permissionSQL string

//go:embed sql/snapshot.sql
var snapshotSQL string

const maxSnapshotBytes = 4 << 20

var errPermissions = errors.New("database permissions check failed")

type snapshotReader func(context.Context) ([]byte, error)

type auditor struct {
	tokenHash [sha256.Size]byte
	read      snapshotReader
	interval  time.Duration

	mu      sync.Mutex
	busy    bool
	nextRun time.Time
}

func (a *auditor) reserve() bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	now := time.Now()
	if a.busy || now.Before(a.nextRun) {
		return false
	}
	a.busy = true
	a.nextRun = now.Add(a.interval)
	return true
}

func (a *auditor) release() {
	a.mu.Lock()
	defer a.mu.Unlock()
	a.busy = false
}

func reply(w http.ResponseWriter, status int, body []byte) {
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

func (a *auditor) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	if (r.URL.Path != "/healthz" && r.URL.Path != "/v1/schema") || r.URL.EscapedPath() != r.URL.Path {
		reply(w, http.StatusNotFound, []byte(`{"error":"not_found"}`))
		return
	}
	if r.Method != http.MethodGet {
		w.Header().Set("Allow", http.MethodGet)
		reply(w, http.StatusMethodNotAllowed, []byte(`{"error":"method_not_allowed"}`))
		return
	}
	if r.URL.ForceQuery || r.URL.RawQuery != "" || r.ContentLength != 0 || len(r.TransferEncoding) > 0 {
		reply(w, http.StatusBadRequest, []byte(`{"error":"unexpected_input"}`))
		return
	}
	if r.URL.Path == "/healthz" {
		reply(w, http.StatusOK, []byte(`{"status":"ok"}`))
		return
	}
	headers := r.Header.Values("Authorization")
	if len(headers) != 1 || !a.authorized(headers[0]) {
		w.Header().Set("WWW-Authenticate", `Bearer realm="TIYIN Database Auditor"`)
		reply(w, http.StatusUnauthorized, []byte(`{"error":"unauthorized"}`))
		return
	}
	if !a.reserve() {
		w.Header().Set("Retry-After", "5")
		reply(w, http.StatusTooManyRequests, []byte(`{"error":"retry_later"}`))
		return
	}
	defer a.release()

	ctx, cancel := context.WithTimeout(r.Context(), 4*time.Second)
	defer cancel()
	snapshot, err := a.read(ctx)
	if err != nil {
		message := `{"error":"snapshot_unavailable"}`
		if errors.Is(err, errPermissions) {
			message = `{"error":"database_permission_check_failed"}`
		}
		log.Print(message)
		reply(w, http.StatusServiceUnavailable, []byte(message))
		return
	}
	reply(w, http.StatusOK, snapshot)
}

func (a *auditor) authorized(header string) bool {
	scheme, token, ok := strings.Cut(header, " ")
	if !ok || !strings.EqualFold(scheme, "Bearer") || len(token) != 64 {
		return false
	}
	if _, err := hex.DecodeString(token); err != nil {
		return false
	}
	hash := sha256.Sum256([]byte(token))
	return subtle.ConstantTimeCompare(hash[:], a.tokenHash[:]) == 1
}

func readDatabase(pool *pgxpool.Pool) snapshotReader {
	return func(ctx context.Context) ([]byte, error) {
		tx, err := pool.BeginTx(ctx, pgx.TxOptions{IsoLevel: pgx.RepeatableRead, AccessMode: pgx.ReadOnly})
		if err != nil {
			return nil, err
		}
		defer tx.Rollback(ctx)
		_, err = tx.Exec(ctx, `SET LOCAL search_path = pg_catalog;
SET LOCAL statement_timeout = '2500ms';
SET LOCAL lock_timeout = '300ms';`, pgx.QueryExecModeSimpleProtocol)
		if err != nil {
			return nil, err
		}
		var violation bool
		guard := "SELECT EXISTS (" + strings.TrimSuffix(strings.TrimSpace(permissionSQL), ";") + ")"
		if err := tx.QueryRow(ctx, guard).Scan(&violation); err != nil {
			return nil, err
		}
		if violation {
			return nil, errPermissions
		}

		// Keep the size cap on the database side so oversize snapshots never cross the network.
		query := "WITH snapshot(data) AS MATERIALIZED (" + strings.TrimSuffix(strings.TrimSpace(snapshotSQL), ";") +
			") SELECT CASE WHEN pg_catalog.octet_length(data::text) <= $1 THEN data ELSE NULL END FROM snapshot"
		var data []byte
		if err := tx.QueryRow(ctx, query, maxSnapshotBytes).Scan(&data); err != nil {
			return nil, err
		}
		if len(data) == 0 {
			return nil, errors.New("snapshot exceeds size limit")
		}
		return data, tx.Commit(ctx)
	}
}

func run() error {
	hash, err := hex.DecodeString(os.Getenv("AUDITOR_TOKEN_SHA256"))
	if err != nil || len(hash) != sha256.Size {
		return errors.New("configure AUDITOR_TOKEN_SHA256 with a SHA-256 hex digest")
	}
	cfg, err := databaseConfig(os.Getenv("AUDITOR_DATABASE_URL"))
	if err != nil {
		return err
	}

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	pool, err := pgxpool.NewWithConfig(ctx, cfg)
	if err != nil {
		return errors.New("database pool configuration invalid")
	}
	defer pool.Close()

	handler := &auditor{read: readDatabase(pool), interval: 3 * time.Second}
	copy(handler.tokenHash[:], hash)
	addr := os.Getenv("AUDITOR_LISTEN_ADDR")
	if addr == "" {
		addr = ":8090"
	}
	server := &http.Server{
		Addr: addr, Handler: handler, MaxHeaderBytes: 8 << 10,
		ReadHeaderTimeout: 2 * time.Second, ReadTimeout: 4 * time.Second,
		WriteTimeout: 6 * time.Second, IdleTimeout: 15 * time.Second,
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 7*time.Second)
		defer cancel()
		_ = server.Shutdown(shutdown)
	}()
	log.Print("TIYIN Database Auditor listening")
	err = server.ListenAndServe()
	stop()
	<-done
	if err != nil && !errors.Is(err, http.ErrServerClosed) {
		return errors.New("HTTP listener failed")
	}
	return nil
}

func databaseConfig(dsn string) (*pgxpool.Config, error) {
	uri, err := url.Parse(dsn)
	if err != nil || uri.Scheme != "postgres" || uri.Host == "" {
		return nil, errors.New("configure AUDITOR_DATABASE_URL as a postgres URI")
	}
	options, err := url.ParseQuery(uri.RawQuery)
	if err != nil {
		return nil, errors.New("invalid AUDITOR_DATABASE_URL options")
	}
	for option, values := range options {
		if len(values) != 1 || (option != "sslmode" && option != "sslrootcert") {
			return nil, errors.New("unsupported AUDITOR_DATABASE_URL option")
		}
	}
	mode := options.Get("sslmode")
	if mode != "verify-full" && mode != "disable" {
		return nil, errors.New("set sslmode=verify-full, or disable only on an approved private network")
	}
	cfg, err := pgxpool.ParseConfig(dsn)
	if err != nil || cfg.ConnConfig.User != "tiyin_auditor" || cfg.ConnConfig.Password == "" ||
		len(cfg.ConnConfig.Fallbacks) != 0 || !strings.HasPrefix(uri.Path, "/") || cfg.ConnConfig.Database == "" {
		return nil, errors.New("configure one password-authenticated tiyin_auditor database target")
	}
	cfg.ConnConfig.ConnectTimeout = 2 * time.Second
	cfg.MaxConns = 1
	cfg.MinConns = 0
	cfg.MinIdleConns = 0
	return cfg, nil
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
