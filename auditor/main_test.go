package main

import (
	"context"
	"crypto/sha256"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

var testToken = strings.Repeat("ab", 32)

func TestHTTPBoundaries(t *testing.T) {
	tests := []struct {
		name, method, path, body string
		headers                  []string
		status                   int
	}{
		{"liveness", "GET", "/healthz", "", nil, 200},
		{"missing", "GET", "/v1/schema", "", nil, 401},
		{"wrong", "GET", "/v1/schema", "", []string{"Bearer " + strings.Repeat("cd", 32)}, 401},
		{"duplicate", "GET", "/v1/schema", "", []string{"Bearer " + testToken, "Bearer " + testToken}, 401},
		{"invalid encoding", "GET", "/v1/schema", "", []string{"Bearer " + strings.Repeat("z", 64)}, 401},
		{"wrong method", "POST", "/v1/schema", "", []string{"Bearer " + testToken}, 405},
		{"SQL query", "GET", "/v1/schema?sql=SELECT", "", []string{"Bearer " + testToken}, 400},
		{"token query", "GET", "/v1/schema?token=" + testToken, "", nil, 400},
		{"GET body", "GET", "/v1/schema", "SELECT", []string{"Bearer " + testToken}, 400},
		{"encoded path", "GET", "/v1/%73chema", "", []string{"Bearer " + testToken}, 404},
		{"SQL path", "GET", "/v1/sql", "", []string{"Bearer " + testToken}, 404},
		{"authorized", "GET", "/v1/schema", "", []string{"Bearer " + testToken}, 200},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			calls := 0
			handler := &auditor{tokenHash: sha256.Sum256([]byte(testToken)), read: func(context.Context) ([]byte, error) {
				calls++
				return []byte(`{"format_version":1}`), nil
			}}
			req := httptest.NewRequest(tt.method, tt.path, strings.NewReader(tt.body))
			for _, value := range tt.headers {
				req.Header.Add("Authorization", value)
			}
			response := httptest.NewRecorder()
			handler.ServeHTTP(response, req)
			if response.Code != tt.status || response.Header().Get("Cache-Control") != "no-store" {
				t.Fatalf("unexpected response: %d, headers %v", response.Code, response.Header())
			}
			wantCalls := 0
			if tt.name == "authorized" {
				wantCalls = 1
			}
			if calls != wantCalls || strings.Contains(response.Body.String(), testToken) {
				t.Fatal("request crossed the authentication boundary or leaked the token")
			}
		})
	}
}

func TestConcurrencyAndRateLimit(t *testing.T) {
	entered, unblock := make(chan struct{}), make(chan struct{})
	handler := &auditor{tokenHash: sha256.Sum256([]byte(testToken)), interval: time.Hour,
		read: func(ctx context.Context) ([]byte, error) {
			if _, ok := ctx.Deadline(); !ok {
				t.Error("snapshot has no deadline")
			}
			close(entered)
			<-unblock
			return []byte("{}"), nil
		},
	}
	request := func() int {
		req := httptest.NewRequest(http.MethodGet, "/v1/schema", nil)
		req.Header.Set("Authorization", "Bearer "+testToken)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, req)
		return response.Code
	}
	var wg sync.WaitGroup
	wg.Go(func() {
		if status := request(); status != 200 {
			t.Errorf("first request: got %d", status)
		}
	})
	<-entered
	if status := request(); status != 429 {
		t.Errorf("concurrent request: got %d", status)
	}
	close(unblock)
	wg.Wait()
	if status := request(); status != 429 {
		t.Errorf("rate-limited request: got %d", status)
	}
}

func TestDatabaseErrorsAreSanitized(t *testing.T) {
	for _, failure := range []error{errPermissions, errors.New("private-connection-string")} {
		handler := &auditor{tokenHash: sha256.Sum256([]byte(testToken)), read: func(context.Context) ([]byte, error) {
			return nil, failure
		}}
		req := httptest.NewRequest("GET", "/v1/schema", nil)
		req.Header.Set("Authorization", "Bearer "+testToken)
		response := httptest.NewRecorder()
		handler.ServeHTTP(response, req)
		if response.Code != 503 || strings.Contains(response.Body.String(), "private-connection-string") {
			t.Fatalf("unexpected response: %d %s", response.Code, response.Body.String())
		}
	}
}

func TestDatabaseConfigRequiresSingleExplicitConnection(t *testing.T) {
	for _, dsn := range []string{
		"",
		"postgres://postgres:test@db/postgres?sslmode=disable",
		"postgres://tiyin_auditor:test@db/postgres",
		"postgres://tiyin_auditor:test@db/postgres?sslmode=require",
		"postgres://tiyin_auditor:test@one,two/postgres?sslmode=disable",
		"postgres://tiyin_auditor:test@db/postgres?sslmode=disable&sslmode=verify-full",
		"postgres://tiyin_auditor:test@db/postgres?sslmode=disable&user=postgres",
	} {
		if _, err := databaseConfig(dsn); err == nil {
			t.Errorf("accepted invalid test connection: %q", dsn)
		}
	}
	for _, mode := range []string{"disable", "verify-full"} {
		config, err := databaseConfig("postgres://tiyin_auditor:test@db/postgres?sslmode=" + mode)
		if err != nil || config.MaxConns != 1 || (mode == "verify-full") != (config.ConnConfig.TLSConfig != nil) {
			t.Errorf("unexpected connection config for %s: %v", mode, err)
		}
	}
}
